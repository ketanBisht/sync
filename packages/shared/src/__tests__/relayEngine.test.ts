import { describe, test, expect } from '@jest/globals';
import {
  createSummaryVectorFrame,
  isSummaryVectorFrame,
  shouldAcceptForRelay,
  prepareForRelay,
  purgeExpired,
  enforceQueueCap,
  computeSummaryVectorDiff,
  EpidemicForwardingPolicy,
  type Message,
  type RelayQueueItem,
} from '../index';

function makeMessage(overrides: Partial<Message> = {}): Message {
  const now = Date.now();
  return {
    messageId: '11111111-1111-4111-8111-111111111111',
    incidentId: null,
    senderId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    recipientId: null,
    payload: JSON.stringify({ type: 'SOS', description: 'Test' }),
    priority: 'normal',
    createdAt: new Date(now - 10_000).toISOString(),
    expiresAt: new Date(now + 60_000).toISOString(),
    hopCount: 0,
    maxHops: 5,
    messageStatus: 'sent',
    ...overrides,
  };
}

describe('Relay Engine (Phase 1)', () => {
  const localNodeId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

  test('deduplicates messages arriving via multiple paths', () => {
    const msg = makeMessage();
    const known = new Set<string>();

    const first = shouldAcceptForRelay(msg, localNodeId, known);
    expect(first.accept).toBe(true);
    known.add(msg.messageId);

    const secondPath = shouldAcceptForRelay(msg, localNodeId, known);
    expect(secondPath.accept).toBe(false);
    expect(secondPath.reason).toBe('duplicate');
  });

  test('rejects messages addressed exclusively to local node', () => {
    const msg = makeMessage({ recipientId: localNodeId });
    const result = shouldAcceptForRelay(msg, localNodeId, new Set());
    expect(result.accept).toBe(false);
    expect(result.reason).toBe('addressed_to_self');
  });

  test('enforces TTL expiry and maxHops limit and purges expired items', () => {
    const now = Date.now();
    const expiredTtl = makeMessage({
      messageId: '22222222-2222-4222-8222-222222222222',
      expiresAt: new Date(now - 1000).toISOString(),
    });
    const hopExhausted = makeMessage({
      messageId: '33333333-3333-4333-8333-333333333333',
      hopCount: 5,
      maxHops: 5,
    });
    const valid = makeMessage({
      messageId: '44444444-4444-4444-8444-444444444444',
      hopCount: 2,
      maxHops: 5,
    });

    expect(shouldAcceptForRelay(expiredTtl, localNodeId, new Set(), now).reason).toBe('ttl_expired');
    expect(shouldAcceptForRelay(hopExhausted, localNodeId, new Set(), now).reason).toBe('hop_limit_reached');
    expect(shouldAcceptForRelay(valid, localNodeId, new Set(), now).accept).toBe(true);

    const queue: RelayQueueItem[] = [
      prepareForRelay(expiredTtl, 'peer-a'),
      prepareForRelay(hopExhausted, 'peer-a', false),
      prepareForRelay(valid, 'peer-a'),
    ];
    const { active, purgedIds } = purgeExpired(queue, now);
    expect(active.map((i) => i.messageId)).toEqual([valid.messageId]);
    expect(purgedIds).toEqual([expiredTtl.messageId, hopExhausted.messageId]);
  });

  test('summary-vector frame & diffing returns only messages peer lacks', () => {
    const frame = createSummaryVectorFrame(localNodeId, ['m1', 'm2', 'm3', 'm2']);
    expect(isSummaryVectorFrame(frame)).toBe(true);
    expect(frame.messageIds).toEqual(['m1', 'm2', 'm3']);

    const diff = computeSummaryVectorDiff(['m1', 'm2', 'm3', 'm4'], ['m2', 'm4']);
    expect(diff).toEqual(['m1', 'm3']);
  });

  test('orders forwarded messages by priority then oldest createdAt', () => {
    const now = Date.now();
    const policy = new EpidemicForwardingPolicy();

    const lowOld = prepareForRelay(
      makeMessage({ messageId: 'm-low', priority: 'low', createdAt: new Date(now - 50_000).toISOString() }),
      'peer-a'
    );
    const critNew = prepareForRelay(
      makeMessage({ messageId: 'm-crit-new', priority: 'critical', createdAt: new Date(now - 5_000).toISOString() }),
      'peer-a'
    );
    const critOld = prepareForRelay(
      makeMessage({ messageId: 'm-crit-old', priority: 'critical', createdAt: new Date(now - 20_000).toISOString() }),
      'peer-a'
    );
    const high = prepareForRelay(
      makeMessage({ messageId: 'm-high', priority: 'high', createdAt: new Date(now - 30_000).toISOString() }),
      'peer-a'
    );

    const selected = policy.selectMessagesToForward(
      { nodeId: 'peer-c', knownMessageIds: new Set() },
      { localNodeId, queue: [lowOld, critNew, high, critOld], nowMs: now }
    );

    expect(selected.map((i) => i.messageId)).toEqual([
      'm-crit-old',
      'm-crit-new',
      'm-high',
      'm-low',
    ]);
  });

  test('evicts oldest lowest-priority messages when queue exceeds cap', () => {
    const now = Date.now();
    const items: RelayQueueItem[] = [
      prepareForRelay(makeMessage({ messageId: 'low-old', priority: 'low', createdAt: new Date(now - 50_000).toISOString() }), 'p'),
      prepareForRelay(makeMessage({ messageId: 'low-new', priority: 'low', createdAt: new Date(now - 10_000).toISOString() }), 'p'),
      prepareForRelay(makeMessage({ messageId: 'high-old', priority: 'high', createdAt: new Date(now - 60_000).toISOString() }), 'p'),
      prepareForRelay(makeMessage({ messageId: 'crit', priority: 'critical', createdAt: new Date(now - 5_000).toISOString() }), 'p'),
    ];

    const { kept, evictedIds } = enforceQueueCap(items, 2);
    expect(kept.map((i) => i.messageId).sort()).toEqual(['crit', 'high-old']);
    expect(evictedIds.sort()).toEqual(['low-new', 'low-old']);
  });

  test('policy excludes messages received from peer, already known by peer, or already relayed to peer', () => {
    const now = Date.now();
    const policy = new EpidemicForwardingPolicy();

    const fromPeer = prepareForRelay(makeMessage({ messageId: 'from-peer' }), 'peer-c');
    const knownByPeer = prepareForRelay(makeMessage({ messageId: 'known-by-peer' }), 'peer-a');
    const alreadyRelayed: RelayQueueItem = {
      ...prepareForRelay(makeMessage({ messageId: 'already-relayed' }), 'peer-a'),
      relayedToPeers: ['peer-c'],
    };
    const shouldSend = prepareForRelay(makeMessage({ messageId: 'should-send' }), 'peer-a');

    const selected = policy.selectMessagesToForward(
      { nodeId: 'peer-c', knownMessageIds: new Set(['known-by-peer']) },
      {
        localNodeId,
        queue: [fromPeer, knownByPeer, alreadyRelayed, shouldSend],
        nowMs: now,
      }
    );

    expect(selected.map((i) => i.messageId)).toEqual(['should-send']);
  });
});
