import type { MessagePriority } from '../types/message';

/**
 * Represents a message stored in the local node's relay queue
 * for store-carry-forward multi-hop propagation.
 */
export interface RelayQueueItem {
  messageId: string;
  incidentId: string | null;
  senderId: string;
  recipientId: string | null;
  payload: string;
  priority: MessagePriority;
  createdAt: string;
  expiresAt: string;
  hopCount: number;
  maxHops: number;
  /** Peer node ID (or address) from which this node received the message */
  receivedFrom: string;
  /** Peer node IDs to which this message has already been forwarded */
  relayedToPeers: string[];
}

export interface PeerRelayState {
  /** Peer node UUID (or address if UUID not yet known) */
  nodeId: string;
  /** Message IDs the peer advertised in its summary vector */
  knownMessageIds: Set<string>;
}

export interface LocalRelayState {
  localNodeId: string;
  queue: RelayQueueItem[];
  nowMs?: number;
}

/**
 * Pluggable forwarding policy interface.
 * Epidemic flooding is the default; smart/ML policies can implement this later.
 */
export interface ForwardingPolicy {
  readonly name: string;
  selectMessagesToForward(
    peer: PeerRelayState,
    localState: LocalRelayState
  ): RelayQueueItem[];
}
