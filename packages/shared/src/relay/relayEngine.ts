import {
  DEFAULT_RELAY_QUEUE_CAP,
  PRIORITY_WEIGHTS,
} from '../constants/protocol';
import type { Message, MessagePriority } from '../types/message';
import type {
  ForwardingPolicy,
  LocalRelayState,
  PeerRelayState,
  RelayQueueItem,
} from './types';

function priorityWeight(priority: MessagePriority): number {
  return PRIORITY_WEIGHTS[priority] ?? 1;
}

/**
 * Returns true if the message has exceeded its wall-clock TTL or hop limit.
 */
export function isMessageExpired(
  msg: Pick<Message, 'expiresAt' | 'hopCount' | 'maxHops'>,
  nowMs: number = Date.now()
): boolean {
  const expiresMs = Date.parse(msg.expiresAt);
  if (Number.isNaN(expiresMs) || expiresMs <= nowMs) {
    return true;
  }
  return msg.hopCount >= msg.maxHops;
}

/**
 * Determines whether an incoming message should be queued for relay to other peers.
 * Rejects duplicates, expired messages, messages at hop limit, and messages
 * addressed exclusively to this node.
 */
export function shouldAcceptForRelay(
  message: Message,
  localNodeId: string,
  knownRelayIds: Set<string>,
  nowMs: number = Date.now()
): { accept: boolean; reason?: string } {
  if (knownRelayIds.has(message.messageId)) {
    return { accept: false, reason: 'duplicate' };
  }

  if (message.recipientId !== null && message.recipientId === localNodeId) {
    return { accept: false, reason: 'addressed_to_self' };
  }

  if (isMessageExpired(message, nowMs)) {
    const expiresMs = Date.parse(message.expiresAt);
    if (Number.isNaN(expiresMs) || expiresMs <= nowMs) {
      return { accept: false, reason: 'ttl_expired' };
    }
    return { accept: false, reason: 'hop_limit_reached' };
  }

  return { accept: true };
}

/**
 * Creates a RelayQueueItem from an incoming or locally originated Message.
 * When `incrementHop` is true (received from a peer), hopCount is incremented by 1.
 */
export function prepareForRelay(
  message: Message,
  receivedFrom: string,
  incrementHop: boolean = true
): RelayQueueItem {
  return {
    messageId: message.messageId,
    incidentId: message.incidentId,
    senderId: message.senderId,
    recipientId: message.recipientId,
    payload: message.payload,
    priority: message.priority,
    createdAt: message.createdAt,
    expiresAt: message.expiresAt,
    hopCount: incrementHop ? message.hopCount + 1 : message.hopCount,
    maxHops: message.maxHops,
    receivedFrom,
    relayedToPeers: [],
  };
}

/**
 * Converts a RelayQueueItem back into a wire Message for transmission.
 */
export function relayItemToMessage(item: RelayQueueItem): Message {
  return {
    messageId: item.messageId,
    incidentId: item.incidentId,
    senderId: item.senderId,
    recipientId: item.recipientId,
    payload: item.payload,
    priority: item.priority,
    createdAt: item.createdAt,
    expiresAt: item.expiresAt,
    hopCount: item.hopCount,
    maxHops: item.maxHops,
    messageStatus: 'sent',
  };
}

/**
 * Filters out expired or hop-exhausted items from a relay queue.
 */
export function purgeExpired(
  items: RelayQueueItem[],
  nowMs: number = Date.now()
): { active: RelayQueueItem[]; purgedIds: string[] } {
  const active: RelayQueueItem[] = [];
  const purgedIds: string[] = [];

  for (const item of items) {
    if (isMessageExpired(item, nowMs)) {
      purgedIds.push(item.messageId);
    } else {
      active.push(item);
    }
  }

  return { active, purgedIds };
}

/**
 * Sorts items by forwarding priority: highest priority first, then oldest createdAt first.
 */
export function sortByForwardingPriority(items: RelayQueueItem[]): RelayQueueItem[] {
  return [...items].sort((a, b) => {
    const pDiff = priorityWeight(b.priority) - priorityWeight(a.priority);
    if (pDiff !== 0) return pDiff;
    return Date.parse(a.createdAt) - Date.parse(b.createdAt);
  });
}

/**
 * Enforces the maximum relay queue size by evicting lowest-priority, oldest items first.
 */
export function enforceQueueCap(
  items: RelayQueueItem[],
  maxSize: number = DEFAULT_RELAY_QUEUE_CAP
): { kept: RelayQueueItem[]; evictedIds: string[] } {
  if (maxSize <= 0) {
    return { kept: [], evictedIds: items.map((i) => i.messageId) };
  }
  if (items.length <= maxSize) {
    return { kept: [...items], evictedIds: [] };
  }

  // Keep highest priority, newest when tied on priority
  const rankedForKeep = [...items].sort((a, b) => {
    const pDiff = priorityWeight(b.priority) - priorityWeight(a.priority);
    if (pDiff !== 0) return pDiff;
    return Date.parse(b.createdAt) - Date.parse(a.createdAt);
  });

  const kept = rankedForKeep.slice(0, maxSize);
  const evictedIds = rankedForKeep.slice(maxSize).map((i) => i.messageId);
  return { kept, evictedIds };
}

/**
 * Computes the list of message IDs that the local node has and the peer lacks.
 */
export function computeSummaryVectorDiff(
  localMessageIds: Iterable<string>,
  peerMessageIds: Iterable<string>
): string[] {
  const peerSet = new Set(peerMessageIds);
  const missing: string[] = [];
  for (const id of localMessageIds) {
    if (!peerSet.has(id)) {
      missing.push(id);
    }
  }
  return missing;
}

/**
 * Default epidemic flooding policy:
 * Forwards every unexpired, within-hop-limit message that the peer does not
 * already have (via summary vector or local relayedToPeers record) and did not
 * send to us, ordered by priority then age.
 */
export class EpidemicForwardingPolicy implements ForwardingPolicy {
  public readonly name = 'epidemic';

  public selectMessagesToForward(
    peer: PeerRelayState,
    localState: LocalRelayState
  ): RelayQueueItem[] {
    const nowMs = localState.nowMs ?? Date.now();
    const candidates: RelayQueueItem[] = [];

    for (const item of localState.queue) {
      if (isMessageExpired(item, nowMs)) continue;
      if (item.receivedFrom === peer.nodeId) continue;
      if (item.senderId === peer.nodeId) continue;
      if (item.relayedToPeers.includes(peer.nodeId)) continue;
      if (peer.knownMessageIds.has(item.messageId)) continue;
      candidates.push(item);
    }

    return sortByForwardingPriority(candidates);
  }
}

export const defaultForwardingPolicy: ForwardingPolicy = new EpidemicForwardingPolicy();
