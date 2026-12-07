import { AppState, PermissionsAndroid, Platform, Vibration } from 'react-native';
import {
  Message,
  MessageReceipt,
  MessageSchema,
  MessagePriority,
  DEFAULT_TTL_SECONDS,
  MAX_HOP_COUNT,
  AUTO_CONNECT_COOLDOWN_MS,
  Device,
  createSummaryVectorFrame,
  isSummaryVectorFrame,
  isValidChunkFrame,
  shouldAcceptForRelay,
  prepareForRelay,
  relayItemToMessage,
  defaultForwardingPolicy,
  computeBackoffMs,
  SyncPayloadSchema,
  type SyncPayload,
  type BleSummaryVectorFrame,
  type RelayQueueItem,
} from '@sync/shared';
import {
  SyncBle,
  BleEvents,
  type BleDiscoveredDevice,
  type BleConnectionEvent,
  type BleLogEvent,
  type BlePermissionsStatus,
} from '../../modules/sync-ble';
import { createFrames, MessageReassembler, BleChunkFrame } from './bleFramer';
import { messageRepository } from '../db/repositories/messageRepository';
import { deviceRepository } from '../db/repositories/deviceRepository';
import { relayRepository } from '../db/repositories/relayRepository';
import { incidentRepository } from '../db/repositories/incidentRepository';
import { resourceRepository } from '../db/repositories/resourceRepository';
import { outboxRepository } from '../db/repositories/outboxRepository';
import { eventLogRepository, type MeshEventType } from '../db/repositories/eventLogRepository';

export type {
  BleDiscoveredDevice,
  BleLogEvent,
  BlePermissionsStatus,
  BleConnectionEvent,
} from '../../modules/sync-ble';

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export interface BleServiceDiagnostics {
  sentCount: number;
  receivedCount: number;
  persistedCount: number;
  duplicatesRejectedCount: number;
  failedCount: number;
  ackReceivedCount: number;
  relayedCount: number;
  relayQueueCount: number;
  logs: BleLogEvent[];
}

export interface PeerConnectionInfo {
  address: string;
  nodeId?: string;
  role: 'client' | 'server';
  mtu: number;
  connectedAt: number;
}

export class BleService {
  private localDevice: Device | null = null;
  private isAdvertising = false;
  private isScanning = false;
  private permissions: BlePermissionsStatus = {};
  private bluetoothEnabled = false;
  private lastError: string | null = null;

  private discoveredDevices = new Map<string, BleDiscoveredDevice>();
  private connectedPeers = new Map<string, PeerConnectionInfo>();
  private autoConnectEnabled = true;
  private lastAutoConnectAttempt = new Map<string, number>();
  private summarySyncInFlight = new Set<string>();
  private manualDisconnects = new Set<string>();
  private reconnectAttempts = new Map<string, number>();
  private reconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private isFlushingOutbox = false;
  private sirenActive = false;
  private sirenTimeout: ReturnType<typeof setTimeout> | null = null;

  private reassembler = new MessageReassembler(30000);

  // In-flight message ACK resolvers: messageId -> resolver
  private pendingAcks = new Map<
    string,
    {
      resolve: (receipt: MessageReceipt) => void;
      reject: (err: Error) => void;
      timeoutId: ReturnType<typeof setTimeout>;
    }
  >();

  private diagnostics: BleServiceDiagnostics = {
    sentCount: 0,
    receivedCount: 0,
    persistedCount: 0,
    duplicatesRejectedCount: 0,
    failedCount: 0,
    ackReceivedCount: 0,
    relayedCount: 0,
    relayQueueCount: 0,
    logs: [],
  };

  private listeners = new Set<() => void>();
  private isInitialized = false;

  public async init(): Promise<void> {
    if (this.isInitialized) return;

    try {
      this.localDevice = await deviceRepository.getOrCreateLocalDevice();
      this.diagnostics.relayQueueCount = await relayRepository.getQueueCount();
      this.bluetoothEnabled = SyncBle.isBluetoothEnabled();
      this.permissions = SyncBle.getPermissionsStatus();
      this.setupEventListeners();
      this.startMaintenanceLoop();
      this.isInitialized = true;
      this.addLog('info', `BLE Service initialized for local device: ${this.localDevice.deviceId.substring(0, 8)}... (${this.localDevice.deviceName})`);
      this.notifyListeners();
      void this.flushOutbox();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.addLog('error', `Failed to initialize BLE Service: ${msg}`);
    }
  }

  private setupEventListeners(): void {
    BleEvents.addLogListener((log) => {
      this.addLog(log.level, `[Native] ${log.message}`);
    });

    BleEvents.addDeviceDiscoveredListener((device) => {
      this.discoveredDevices.set(device.address, device);
      this.maybeAutoConnect(device);
      this.notifyListeners();
    });

    BleEvents.addConnectionStateListener((event: BleConnectionEvent) => {
      if (event.state === 'connected') {
        const discovered = this.discoveredDevices.get(event.address);
        this.connectedPeers.set(event.address, {
          address: event.address,
          nodeId: discovered?.deviceId,
          role: event.role,
          mtu: SyncBle.getNegotiatedMtu(event.address),
          connectedAt: Date.now(),
        });
        this.reconnectAttempts.delete(event.address);
        const existingTimer = this.reconnectTimers.get(event.address);
        if (existingTimer) {
          clearTimeout(existingTimer);
          this.reconnectTimers.delete(event.address);
        }
        this.addLog('info', `Peer ${event.address} connected as ${event.role}`);
        this.recordMeshEvent('connect', { peerId: discovered?.deviceId || event.address, rssi: discovered?.rssi ?? null });
        if (event.role === 'server') {
          setTimeout(() => {
            void this.sendSummaryVector(event.address);
          }, 800);
        }
        void this.flushOutbox();
      } else if (event.state === 'disconnected') {
        this.connectedPeers.delete(event.address);
        this.addLog('info', `Peer ${event.address} disconnected (${event.role})`);
        this.recordMeshEvent('disconnect', { peerId: event.address });
        if (event.role === 'client') {
          this.scheduleReconnect(event.address);
        }
      }
      this.notifyListeners();
    });

    BleEvents.addBluetoothStateListener((event) => {
      this.bluetoothEnabled = event.enabled;
      if (!event.enabled) {
        this.isAdvertising = false;
        this.isScanning = false;
        this.lastError = 'Bluetooth was turned OFF. Re-enable Bluetooth to resume mesh.';
        SyncBle.stopForegroundService();
        this.addLog('warn', this.lastError);
      } else {
        this.lastError = null;
        this.addLog('info', 'Bluetooth turned ON — resuming outbox flush');
        void this.flushOutbox();
      }
      this.notifyListeners();
    });

    AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        this.refreshBluetoothStatus();
        if (!this.hasRequiredPermissions()) {
          this.lastError = 'Bluetooth permissions were revoked. Please re-grant them.';
          this.isAdvertising = false;
          this.isScanning = false;
        } else {
          void this.flushOutbox();
        }
        this.notifyListeners();
      }
    });

    BleEvents.addServicesDiscoveredListener((event) => {
      if (event.success) {
        setTimeout(() => {
          void this.sendSummaryVector(event.address);
        }, 300);
      }
    });

    BleEvents.addMtuListener((event) => {
      const peer = this.connectedPeers.get(event.address);
      if (peer) {
        peer.mtu = event.mtu;
        this.notifyListeners();
      }
    });

    BleEvents.addChunkReceivedListener((event) => {
      this.handleIncomingChunk(event.senderAddress, event.chunkJson, event.role);
    });

    BleEvents.addReceiptReceivedListener((event) => {
      this.handleIncomingReceipt(event.senderAddress, event.receiptJson);
    });

    BleEvents.addAdvertisingStateListener((event) => {
      this.isAdvertising = event.isAdvertising;
      if (event.error) {
        this.addLog('error', `Advertising error: ${event.error}`);
      }
      this.notifyListeners();
    });

    BleEvents.addScanningStateListener((event) => {
      this.isScanning = event.isScanning;
      this.notifyListeners();
    });
  }

  private handleIncomingChunk(senderAddress: string, chunkJson: string, role: 'client' | 'server'): void {
    let parsedRaw: unknown;
    try {
      parsedRaw = JSON.parse(chunkJson);
    } catch {
      this.diagnostics.failedCount++;
      this.addLog('warn', `Received non-JSON chunk from ${senderAddress}`);
      return;
    }

    if (isSummaryVectorFrame(parsedRaw)) {
      void this.handleSummaryVector(senderAddress, parsedRaw);
      return;
    }

    if (!isValidChunkFrame(parsedRaw)) {
      this.diagnostics.failedCount++;
      this.addLog('warn', `Received invalid BLE frame from ${senderAddress}`);
      return;
    }

    const frame: BleChunkFrame = parsedRaw;
    const result = this.reassembler.addChunk(frame);
    if (result.error) {
      this.diagnostics.failedCount++;
      this.addLog('warn', `Chunk reassembly error from ${senderAddress}: ${result.error}`);
      return;
    }

    if (result.isComplete && result.fullPayload) {
      try {
        const reassembledObj = JSON.parse(result.fullPayload);
        if (isSummaryVectorFrame(reassembledObj)) {
          void this.handleSummaryVector(senderAddress, reassembledObj);
          return;
        }
      } catch {
        // Fall through to normal message error handling
      }
      void this.processCompleteIncomingMessage(senderAddress, result.fullPayload, role);
    }
  }

  private async processCompleteIncomingMessage(
    senderAddress: string,
    payloadString: string,
    role: 'client' | 'server'
  ): Promise<void> {
    this.diagnostics.receivedCount++;
    this.addLog('info', `Reassembled complete message from ${senderAddress} (${payloadString.length} bytes)`);

    let parsed: unknown;
    try {
      parsed = JSON.parse(payloadString);
    } catch {
      this.diagnostics.failedCount++;
      this.addLog('error', 'Reassembled message is not valid JSON');
      this.notifyListeners();
      return;
    }

    const localId = this.localDevice?.deviceId || generateUuid();
    const peerInfo = this.connectedPeers.get(senderAddress);
    const peerNodeId = peerInfo?.nodeId || senderAddress;
    const saveResult = await messageRepository.saveIncomingMessage(parsed, localId, senderAddress);

    if (saveResult.isDuplicate) {
      this.diagnostics.duplicatesRejectedCount++;
      this.recordMeshEvent('duplicate_dropped', {
        peerId: peerNodeId,
        messageId: (parsed as any)?.messageId ?? null,
        hopCount: (parsed as any)?.hopCount ?? null,
        payloadSize: payloadString.length,
        rssi: this.discoveredDevices.get(senderAddress)?.rssi ?? null,
      });
      this.addLog('warn', `Duplicate message rejected (messageId: ${(parsed as any)?.messageId})`);

      // Acknowledge anyway so sender knows the message has been resolved
      const ackReceipt: MessageReceipt = {
        receiptId: generateUuid(),
        messageId: (parsed as any)?.messageId || generateUuid(),
        deviceId: localId,
        receiptType: 'received',
        timestamp: new Date().toISOString(),
      };
      await this.sendAck(senderAddress, ackReceipt, role);
      this.notifyListeners();
      return;
    }

    if (!saveResult.success) {
      this.diagnostics.failedCount++;
      this.addLog('error', `Failed to persist received message: ${saveResult.error}`);
      this.notifyListeners();
      return;
    }

    this.diagnostics.persistedCount++;
    this.recordMeshEvent('received', {
      peerId: peerNodeId,
      messageId: (parsed as any)?.messageId ?? null,
      hopCount: (parsed as any)?.hopCount ?? null,
      payloadSize: payloadString.length,
      rssi: this.discoveredDevices.get(senderAddress)?.rssi ?? null,
    });
    this.addLog('info', `Message successfully persisted in SQLite! Sending ACK to ${senderAddress}`);

    // Send ACK back to sender
    if (saveResult.receipt) {
      await this.sendAck(senderAddress, saveResult.receipt, role);
    }

    // Phase 1: Enqueue for multi-hop relay if eligible and forward to other connected peers
    const validated = MessageSchema.safeParse(parsed);
    if (validated.success) {
      await this.applyTypedPayload(validated.data.payload);

      const knownRelayIds = new Set(
        (await relayRepository.getAllActive()).map((i) => i.messageId)
      );
      const relayCheck = shouldAcceptForRelay(validated.data, localId, knownRelayIds);
      if (relayCheck.accept) {
        const relayItem = prepareForRelay(validated.data, peerNodeId, true);
        await relayRepository.enqueue(relayItem);
        this.diagnostics.relayQueueCount = await relayRepository.getQueueCount();
        this.addLog(
          'info',
          `Queued message ${relayItem.messageId.substring(0, 8)}... for relay (hop ${relayItem.hopCount}/${relayItem.maxHops})`
        );
        void this.forwardRelayItemToConnectedPeers(relayItem, senderAddress);
      }
    }

    this.notifyListeners();
  }

  private async sendAck(recipientAddress: string, receipt: MessageReceipt, role: 'client' | 'server'): Promise<void> {
    const receiptJson = JSON.stringify(receipt);
    try {
      if (role === 'server') {
        // We received the write on our GATT Server -> send notification back to Central
        SyncBle.sendReceiptNotification(recipientAddress, receiptJson);
      } else {
        // We received notification as Central -> write receipt back to GATT Server
        await SyncBle.writeReceipt(recipientAddress, receiptJson);
      }
      this.addLog('info', `ACK sent to ${recipientAddress} for message ${receipt.messageId.substring(0, 8)}...`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.addLog('warn', `Failed to send ACK to ${recipientAddress}: ${msg}`);
    }
  }

  private async handleIncomingReceipt(senderAddress: string, receiptJson: string): Promise<void> {
    let receipt: MessageReceipt;
    try {
      receipt = JSON.parse(receiptJson);
    } catch {
      this.addLog('warn', `Received non-JSON receipt from ${senderAddress}`);
      return;
    }

    this.diagnostics.ackReceivedCount++;
    this.recordMeshEvent('acked', {
      peerId: senderAddress,
      messageId: receipt.messageId,
      rssi: this.discoveredDevices.get(senderAddress)?.rssi ?? null,
    });
    this.addLog('info', `ACK confirmed by peer ${senderAddress} for message ${receipt.messageId.substring(0, 8)}...`);

    // Record receipt in SQLite
    await messageRepository.recordReceipt(receipt);

    // Resolve in-flight pending ACK promise if sender was waiting
    const pending = this.pendingAcks.get(receipt.messageId);
    if (pending) {
      clearTimeout(pending.timeoutId);
      this.pendingAcks.delete(receipt.messageId);
      pending.resolve(receipt);
    }

    this.notifyListeners();
  }

  /**
   * Authors, validates, frames, and sends an emergency message to a connected peer.
   * Awaits receipt confirmation from the peer before resolving.
   */
  public async sendMessage(
    recipientAddress: string,
    messagePayload: {
      type: string;
      description: string;
      category?: string;
      severity?: string;
    },
    priority: MessagePriority = 'high'
  ): Promise<{ success: boolean; messageId: string; error?: string }> {
    if (!this.localDevice) {
      return { success: false, messageId: '', error: 'Local device identity not ready' };
    }

    const peerInfo = this.connectedPeers.get(recipientAddress);
    if (!peerInfo) {
      return { success: false, messageId: '', error: `Device ${recipientAddress} is not currently connected` };
    }

    const messageId = generateUuid();
    const now = new Date();
    const ttlSeconds = DEFAULT_TTL_SECONDS[priority] || 24 * 3600;
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000).toISOString();

    const message: Message = {
      messageId,
      incidentId: null,
      senderId: this.localDevice.deviceId,
      recipientId: null, // broadcast to all peers
      payload: JSON.stringify(messagePayload),
      priority,
      createdAt: now.toISOString(),
      expiresAt,
      hopCount: 0,
      maxHops: MAX_HOP_COUNT,
      messageStatus: 'pending',
    };

    // 1. Validate with Zod
    const validation = MessageSchema.safeParse(message);
    if (!validation.success) {
      const err = validation.error.issues.map((i) => i.message).join(', ');
      return { success: false, messageId, error: `Validation error: ${err}` };
    }

    // 2. Persist locally in SQLite before network dispatch
    await messageRepository.saveOutgoingMessage(message);
    this.recordMeshEvent('created', {
      messageId,
      hopCount: 0,
      payloadSize: message.payload.length,
    });

    // Also store broadcast messages in relay queue so future peers can sync via summary vector
    if (message.recipientId === null) {
      const relayItem = prepareForRelay(message, this.localDevice.deviceId, false);
      await relayRepository.enqueue(relayItem);
      this.diagnostics.relayQueueCount = await relayRepository.getQueueCount();
    }

    // 3. Compute chunk frame size based on MTU
    const mtu = peerInfo.mtu || 23;
    // MTU - 5 bytes GATT overhead - ~80 bytes framing header overhead
    const effectiveChunkPayloadSize = Math.max(40, Math.min(380, mtu - 85));

    const messageJson = JSON.stringify(message);
    const frames = createFrames(messageJson, messageId, effectiveChunkPayloadSize);

    this.addLog('info', `Sending message ${messageId.substring(0, 8)}... (${frames.length} chunks, MTU ${mtu})`);

    // 4. Transmit all chunks sequentially (Client writes, Server notifies)
    for (let i = 0; i < frames.length; i++) {
      const frameJson = JSON.stringify(frames[i]);
      let writeOk = false;
      if (peerInfo.role === 'server') {
        writeOk = SyncBle.sendChunkNotification(recipientAddress, frameJson);
        if (writeOk && i < frames.length - 1) {
          await new Promise((r) => setTimeout(r, 35));
        }
      } else {
        writeOk = await SyncBle.writeChunk(recipientAddress, frameJson);
      }
      if (!writeOk) {
        this.diagnostics.failedCount++;
        await messageRepository.updateMessageStatus(messageId, 'failed');
        this.addLog('error', `Write failed on chunk ${i + 1}/${frames.length} to ${recipientAddress}`);
        this.notifyListeners();
        return { success: false, messageId, error: `Transfer failed at chunk ${i + 1}` };
      }
    }

    this.diagnostics.sentCount++;
    this.recordMeshEvent('sent', {
      peerId: peerInfo.nodeId || recipientAddress,
      messageId,
      hopCount: message.hopCount,
      payloadSize: message.payload.length,
      rssi: this.discoveredDevices.get(recipientAddress)?.rssi ?? null,
    });
    if (message.recipientId === null) {
      const targetNodeId = peerInfo.nodeId || recipientAddress;
      await relayRepository.markRelayedToPeer(messageId, targetNodeId);
    }
    this.addLog('info', `All ${frames.length} chunks transferred. Awaiting persistence ACK...`);
    this.notifyListeners();

    // 5. Await ACK with 15-second timeout
    return new Promise((resolve) => {
      const timeoutId = setTimeout(async () => {
        this.pendingAcks.delete(messageId);
        await messageRepository.updateMessageStatus(messageId, 'sent');
        this.addLog('warn', `ACK timed out after 15s for ${messageId.substring(0, 8)}... Message remains in local storage.`);
        this.notifyListeners();
        resolve({ success: true, messageId, error: 'Transfer complete; peer ACK timed out' });
      }, 15000);

      this.pendingAcks.set(messageId, {
        resolve: async (_receipt) => {
          this.notifyListeners();
          resolve({ success: true, messageId });
        },
        reject: (_err) => {
          resolve({ success: false, messageId, error: 'ACK rejected' });
        },
        timeoutId,
      });
    });
  }

  // --- Permissions & Controls ---

  public hasRequiredPermissions(): boolean {
    if (Platform.OS !== 'android') return true;
    const apiLevel = typeof Platform.Version === 'number' ? Platform.Version : parseInt(String(Platform.Version), 10);
    if (apiLevel >= 31) {
      return Boolean(
        this.permissions.bluetoothScan &&
        this.permissions.bluetoothAdvertise &&
        this.permissions.bluetoothConnect
      );
    }
    return Boolean(this.permissions.locationFine);
  }

  public async requestPermissions(): Promise<boolean> {
    if (Platform.OS !== 'android') return true;
    try {
      const apiLevel = typeof Platform.Version === 'number' ? Platform.Version : parseInt(String(Platform.Version), 10);
      const perms = apiLevel >= 31
        ? [
            PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
            PermissionsAndroid.PERMISSIONS.BLUETOOTH_ADVERTISE,
            PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
            PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
          ]
        : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];

      const results = await PermissionsAndroid.requestMultiple(perms);
      this.permissions = SyncBle.getPermissionsStatus();
      this.bluetoothEnabled = SyncBle.isBluetoothEnabled();

      const allGranted = perms.every(
        (p) => results[p] === PermissionsAndroid.RESULTS.GRANTED
      );

      if (!allGranted) {
        this.lastError = 'Bluetooth permissions are required. Please grant Nearby Devices / Location permissions.';
        this.addLog('warn', this.lastError);
      } else {
        this.lastError = null;
        this.addLog('info', 'All required Bluetooth permissions granted');
      }
      this.notifyListeners();
      return this.hasRequiredPermissions();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.lastError = `Permission request failed: ${msg}`;
      this.addLog('error', this.lastError);
      this.notifyListeners();
      return false;
    }
  }

  public async startAdvertising(): Promise<boolean> {
    if (!this.localDevice) {
      this.lastError = 'Local device identity not ready yet';
      this.notifyListeners();
      return false;
    }

    this.refreshBluetoothStatus();
    if (!this.hasRequiredPermissions()) {
      const granted = await this.requestPermissions();
      if (!granted) return false;
    }

    if (!this.bluetoothEnabled) {
      this.lastError = 'Bluetooth is turned OFF. Please enable Bluetooth in Android settings.';
      this.addLog('error', this.lastError);
      this.notifyListeners();
      return false;
    }

    this.lastError = null;
    const ok = SyncBle.startAdvertising(this.localDevice.deviceId, this.localDevice.deviceName);
    if (ok) {
      this.isAdvertising = true;
      SyncBle.startForegroundService();
      this.addLog('info', 'Started BLE advertising');
    } else {
      this.lastError = 'Failed to start BLE advertising. Check Diagnostics logs.';
    }
    this.notifyListeners();
    return ok;
  }

  public stopAdvertising(): void {
    SyncBle.stopAdvertising();
    this.isAdvertising = false;
    if (!this.isScanning) {
      SyncBle.stopForegroundService();
    }
    this.addLog('info', 'Stopped BLE advertising');
    this.notifyListeners();
  }

  public async startScanning(): Promise<boolean> {
    this.refreshBluetoothStatus();
    if (!this.hasRequiredPermissions()) {
      const granted = await this.requestPermissions();
      if (!granted) return false;
    }

    if (!this.bluetoothEnabled) {
      this.lastError = 'Bluetooth is turned OFF. Please enable Bluetooth in Android settings.';
      this.addLog('error', this.lastError);
      this.notifyListeners();
      return false;
    }

    this.lastError = null;
    const ok = SyncBle.startScanning();
    if (ok) {
      this.isScanning = true;
      SyncBle.startForegroundService();
      this.addLog('info', 'Started BLE scanning');
    } else {
      this.lastError = 'Failed to start BLE scanning. Check Diagnostics logs.';
    }
    this.notifyListeners();
    return ok;
  }

  public stopScanning(): void {
    SyncBle.stopScanning();
    this.isScanning = false;
    if (!this.isAdvertising) {
      SyncBle.stopForegroundService();
    }
    this.addLog('info', 'Stopped BLE scanning');
    this.notifyListeners();
  }

  /**
   * Updates the local device's callsign / display name and persists it to SQLite.
   */
  public async updateLocalDeviceName(newName: string): Promise<void> {
    if (!this.localDevice) return;
    this.localDevice = { ...this.localDevice, deviceName: newName };
    await deviceRepository.updateDeviceName(this.localDevice.deviceId, newName);
    this.addLog('info', `Callsign updated to: ${newName}`);
    this.notifyListeners();
  }

  /**
   * Broadcasts a typed SyncPayload (Incident, Status Update, HelpRequest, Resource)
   * across all currently connected peers and queues it in the relay store for
   * future peers via summary-vector exchange.
   */
  public async broadcastSyncPayload(
    payload: SyncPayload,
    priority: MessagePriority = 'high',
    incidentId: string | null = null
  ): Promise<{ messageId: string; sentTo: number; failed: number }> {
    if (!this.localDevice) {
      throw new Error('Local device identity not ready');
    }

    const messageId = generateUuid();
    const now = new Date();
    const ttlSeconds = DEFAULT_TTL_SECONDS[priority] || 24 * 3600;
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000).toISOString();

    const message: Message = {
      messageId,
      incidentId,
      senderId: this.localDevice.deviceId,
      recipientId: null,
      payload: JSON.stringify(payload),
      priority,
      createdAt: now.toISOString(),
      expiresAt,
      hopCount: 0,
      maxHops: MAX_HOP_COUNT,
      messageStatus: 'pending',
    };

    await messageRepository.saveOutgoingMessage(message);
    this.recordMeshEvent('created', {
      messageId,
      hopCount: 0,
      payloadSize: message.payload.length,
    });
    const relayItem = prepareForRelay(message, this.localDevice.deviceId, false);
    await relayRepository.enqueue(relayItem);
    this.diagnostics.relayQueueCount = await relayRepository.getQueueCount();

    const outboxPayload = JSON.stringify({ message, relayItem });
    await outboxRepository.enqueue(messageId, 'broadcast_message', messageId, outboxPayload);

    let sentTo = 0;
    let failed = 0;
    for (const [address, peer] of this.connectedPeers.entries()) {
      const ok = await this.transmitRelayItem(address, relayItem);
      if (ok) {
        sentTo++;
        this.diagnostics.sentCount++;
        const peerNodeId = peer.nodeId || address;
        this.recordMeshEvent('sent', {
          peerId: peerNodeId,
          messageId,
          hopCount: 0,
          payloadSize: message.payload.length,
          rssi: this.discoveredDevices.get(address)?.rssi ?? null,
        });
        await relayRepository.markRelayedToPeer(messageId, peerNodeId);
      } else {
        failed++;
        this.diagnostics.failedCount++;
      }
    }

    if (sentTo > 0) {
      await outboxRepository.markCompleted(messageId);
      await messageRepository.updateMessageStatus(messageId, 'sent');
    } else {
      await outboxRepository.markAttemptFailed(messageId, 0, 'No connected peers available yet');
      await messageRepository.updateMessageStatus(messageId, 'pending');
    }
    this.notifyListeners();
    return { messageId, sentTo, failed };
  }

  private async applyTypedPayload(payloadJson: string): Promise<void> {
    try {
      const raw = JSON.parse(payloadJson);
      const parsed = SyncPayloadSchema.safeParse(raw);
      if (!parsed.success) return;

      const data = parsed.data;
      if (data.type === 'INCIDENT_UPSERT') {
        const { changed } = await incidentRepository.upsertIncidentLww(data.incident);
        this.addLog('info', `Applied incident ${data.incident.incidentId.substring(0, 8)}... (${data.incident.status})`);
        if (
          changed &&
          data.incident.severity === 'critical' &&
          data.incident.description.toLowerCase().includes('sos')
        ) {
          this.triggerSosSiren();
        }
      } else if (data.type === 'SOS') {
        this.triggerSosSiren();
      } else if (data.type === 'INCIDENT_STATUS_UPDATE') {
        await incidentRepository.applyStatusUpdateLww(
          data.incidentId,
          data.status,
          data.updatedAt,
          data.updatedBy
        );
        this.addLog('info', `Applied status update -> ${data.status} for ${data.incidentId.substring(0, 8)}...`);
      } else if (data.type === 'HELP_REQUEST_UPSERT') {
        await incidentRepository.upsertHelpRequest(data.helpRequest);
        this.addLog('info', `Applied help request for incident ${data.helpRequest.incidentId.substring(0, 8)}...`);
      } else if (data.type === 'RESOURCE_UPSERT') {
        await resourceRepository.upsertResource(data.resource);
        this.addLog('info', `Applied resource ${data.resource.resourceType} (${data.resource.kind})`);
      }
    } catch {
      // Non-typed legacy payload; ignore
    }
  }

  public connect(address: string): boolean {
    this.manualDisconnects.delete(address);
    this.lastError = null;
    this.addLog('info', `Connecting to ${address}...`);
    return SyncBle.connect(address);
  }

  public disconnect(address: string): void {
    this.manualDisconnects.add(address);
    const timer = this.reconnectTimers.get(address);
    if (timer) {
      clearTimeout(timer);
      this.reconnectTimers.delete(address);
    }
    this.addLog('info', `Disconnecting from ${address}...`);
    SyncBle.disconnect(address);
  }

  public refreshBluetoothStatus(): void {
    this.bluetoothEnabled = SyncBle.isBluetoothEnabled();
    this.permissions = SyncBle.getPermissionsStatus();
    this.notifyListeners();
  }

  // --- Diagnostics & State Getters ---

  public getDiagnostics(): BleServiceDiagnostics {
    return { ...this.diagnostics };
  }

  public getLocalDevice(): Device | null {
    return this.localDevice;
  }

  public getDiscoveredDevices(): BleDiscoveredDevice[] {
    return Array.from(this.discoveredDevices.values());
  }

  public getConnectedPeers(): PeerConnectionInfo[] {
    return Array.from(this.connectedPeers.values());
  }

  public getStatus() {
    return {
      bluetoothEnabled: this.bluetoothEnabled,
      isAdvertising: this.isAdvertising,
      isScanning: this.isScanning,
      autoConnectEnabled: this.autoConnectEnabled,
      permissions: this.permissions,
      hasRequiredPermissions: this.hasRequiredPermissions(),
      lastError: this.lastError,
      localDevice: this.localDevice,
      connectedPeerCount: this.connectedPeers.size,
      discoveredCount: this.discoveredDevices.size,
      relayQueueCount: this.diagnostics.relayQueueCount,
      sirenActive: this.sirenActive,
    };
  }

  public triggerSosSiren(): void {
    if (this.sirenTimeout) {
      clearTimeout(this.sirenTimeout);
    }
    this.sirenActive = true;
    SyncBle.playSosSiren();
    if (Platform.OS !== 'web') {
      Vibration.vibrate([0, 400, 200, 400, 200, 400], false);
    }
    this.sirenTimeout = setTimeout(() => {
      this.stopSosSiren();
    }, 8500);
    this.notifyListeners();
  }

  public stopSosSiren(): void {
    if (this.sirenTimeout) {
      clearTimeout(this.sirenTimeout);
      this.sirenTimeout = null;
    }
    this.sirenActive = false;
    SyncBle.stopSosSiren();
    if (Platform.OS !== 'web') {
      Vibration.cancel();
    }
    this.notifyListeners();
  }

  public setAutoConnectEnabled(enabled: boolean): void {
    this.autoConnectEnabled = enabled;
    this.addLog('info', `Auto-connect ${enabled ? 'enabled' : 'disabled'}`);
    this.notifyListeners();
  }

  private maybeAutoConnect(device: BleDiscoveredDevice): void {
    if (!this.autoConnectEnabled || !this.isScanning) return;
    if (this.connectedPeers.has(device.address)) return;

    const now = Date.now();
    const lastAttempt = this.lastAutoConnectAttempt.get(device.address) ?? 0;
    if (now - lastAttempt < AUTO_CONNECT_COOLDOWN_MS) return;

    this.lastAutoConnectAttempt.set(device.address, now);
    this.addLog('info', `Auto-connecting to discovered peer ${device.address}...`);
    this.connect(device.address);
  }

  private async sendSummaryVector(peerAddress: string): Promise<void> {
    if (!this.localDevice) return;
    const peerInfo = this.connectedPeers.get(peerAddress);
    if (!peerInfo) return;

    try {
      const knownIds = await relayRepository.getKnownMessageIds();
      const svFrame = createSummaryVectorFrame(this.localDevice.deviceId, knownIds);
      const svJson = JSON.stringify(svFrame);
      const mtu = peerInfo.mtu || 23;
      const maxSinglePayload = Math.max(40, mtu - 10);

      if (svJson.length <= maxSinglePayload) {
        if (peerInfo.role === 'server') {
          SyncBle.sendChunkNotification(peerAddress, svJson);
        } else {
          await SyncBle.writeChunk(peerAddress, svJson);
        }
      } else {
        const chunkSize = Math.max(40, Math.min(380, mtu - 85));
        const frames = createFrames(svJson, `sv-${generateUuid()}`, chunkSize);
        for (let i = 0; i < frames.length; i++) {
          const frameJson = JSON.stringify(frames[i]);
          if (peerInfo.role === 'server') {
            SyncBle.sendChunkNotification(peerAddress, frameJson);
            if (i < frames.length - 1) await new Promise((r) => setTimeout(r, 35));
          } else {
            await SyncBle.writeChunk(peerAddress, frameJson);
          }
        }
      }
      this.addLog('info', `Sent summary vector (${knownIds.length} IDs) to ${peerAddress}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.addLog('warn', `Failed to send summary vector to ${peerAddress}: ${msg}`);
    }
  }

  private async handleSummaryVector(
    senderAddress: string,
    sv: BleSummaryVectorFrame
  ): Promise<void> {
    if (!this.localDevice) return;
    const peerInfo = this.connectedPeers.get(senderAddress);
    if (peerInfo) {
      peerInfo.nodeId = sv.senderNodeId;
    }

    if (this.summarySyncInFlight.has(senderAddress)) return;
    this.summarySyncInFlight.add(senderAddress);

    try {
      const queue = await relayRepository.getAllActive();
      const toForward = defaultForwardingPolicy.selectMessagesToForward(
        { nodeId: sv.senderNodeId, knownMessageIds: new Set(sv.messageIds) },
        { localNodeId: this.localDevice.deviceId, queue }
      );

      this.addLog(
        'info',
        `Summary vector from ${senderAddress} (${sv.messageIds.length} IDs): forwarding ${toForward.length} missing messages`
      );

      for (const item of toForward) {
        const ok = await this.transmitRelayItem(senderAddress, item);
        if (ok) {
          await relayRepository.markRelayedToPeer(item.messageId, sv.senderNodeId);
          this.diagnostics.relayedCount++;
        }
      }
      this.diagnostics.relayQueueCount = await relayRepository.getQueueCount();
      this.notifyListeners();
    } finally {
      this.summarySyncInFlight.delete(senderAddress);
    }
  }

  private async forwardRelayItemToConnectedPeers(
    item: RelayQueueItem,
    excludeAddress: string
  ): Promise<void> {
    for (const [address, peer] of this.connectedPeers.entries()) {
      if (address === excludeAddress) continue;
      const peerNodeId = peer.nodeId || address;
      if (item.receivedFrom === peerNodeId || item.senderId === peerNodeId) continue;
      if (item.relayedToPeers.includes(peerNodeId)) continue;

      const ok = await this.transmitRelayItem(address, item);
      if (ok) {
        await relayRepository.markRelayedToPeer(item.messageId, peerNodeId);
        this.diagnostics.relayedCount++;
      }
    }
    this.notifyListeners();
  }

  private async transmitRelayItem(peerAddress: string, item: RelayQueueItem): Promise<boolean> {
    const peerInfo = this.connectedPeers.get(peerAddress);
    if (!peerInfo) return false;

    const msg = relayItemToMessage(item);
    const mtu = peerInfo.mtu || 23;
    const chunkSize = Math.max(40, Math.min(380, mtu - 85));
    const frames = createFrames(JSON.stringify(msg), msg.messageId, chunkSize);

    for (let i = 0; i < frames.length; i++) {
      const frameJson = JSON.stringify(frames[i]);
      let ok = false;
      if (peerInfo.role === 'server') {
        ok = SyncBle.sendChunkNotification(peerAddress, frameJson);
        if (ok && i < frames.length - 1) {
          await new Promise((r) => setTimeout(r, 35));
        }
      } else {
        ok = await SyncBle.writeChunk(peerAddress, frameJson);
      }
      if (!ok) {
        this.addLog('warn', `Relay write failed at chunk ${i + 1}/${frames.length} to ${peerAddress}`);
        return false;
      }
    }

    this.addLog('info', `Relayed ${item.messageId.substring(0, 8)}... (hop ${item.hopCount}) to ${peerAddress}`);
    this.recordMeshEvent('relayed', {
      peerId: peerInfo.nodeId || peerAddress,
      messageId: item.messageId,
      hopCount: item.hopCount,
      payloadSize: item.payload.length,
      rssi: this.discoveredDevices.get(peerAddress)?.rssi ?? null,
    });
    return true;
  }

  private startMaintenanceLoop(): void {
    setInterval(() => {
      const before = this.reassembler.getActiveTransferCount();
      this.reassembler.cleanupStaleTransfers();
      const after = this.reassembler.getActiveTransferCount();
      if (before > after) {
        this.diagnostics.failedCount += before - after;
        this.addLog('warn', `Cleaned up ${before - after} timed-out chunk reassembly transfer(s)`);
      }
      void relayRepository.purgeAndEnforceCap();
      void this.flushOutbox();
    }, 15_000);
  }

  private scheduleReconnect(address: string): void {
    if (this.manualDisconnects.has(address)) return;
    if (!this.autoConnectEnabled || !this.bluetoothEnabled || !this.hasRequiredPermissions()) return;
    if (this.reconnectTimers.has(address)) return;

    const attempt = this.reconnectAttempts.get(address) ?? 0;
    if (attempt >= 5) {
      this.addLog('warn', `Max reconnect attempts reached for ${address}`);
      return;
    }

    const delayMs = computeBackoffMs(attempt, 2000, 30_000);
    this.reconnectAttempts.set(address, attempt + 1);
    this.addLog('info', `Scheduling reconnect to ${address} in ${Math.round(delayMs / 1000)}s (attempt ${attempt + 1})`);

    const timer = setTimeout(() => {
      this.reconnectTimers.delete(address);
      if (!this.connectedPeers.has(address) && this.bluetoothEnabled && !this.manualDisconnects.has(address)) {
        SyncBle.connect(address);
      }
    }, delayMs);
    this.reconnectTimers.set(address, timer);
  }

  public async flushOutbox(): Promise<void> {
    if (this.isFlushingOutbox) return;
    if (this.connectedPeers.size === 0 || !this.bluetoothEnabled) return;

    this.isFlushingOutbox = true;
    try {
      const dueItems = await outboxRepository.getDueItems();
      for (const entry of dueItems) {
        try {
          const parsed = JSON.parse(entry.payload) as { relayItem?: RelayQueueItem };
          if (!parsed.relayItem) {
            await outboxRepository.markCompleted(entry.queueId);
            continue;
          }
          let sentAny = false;
          for (const [address, peer] of this.connectedPeers.entries()) {
            const ok = await this.transmitRelayItem(address, parsed.relayItem);
            if (ok) {
              sentAny = true;
              await relayRepository.markRelayedToPeer(entry.entityId, peer.nodeId || address);
            }
          }
          if (sentAny) {
            await outboxRepository.markCompleted(entry.queueId);
            await messageRepository.updateMessageStatus(entry.entityId, 'sent');
          } else {
            await outboxRepository.markAttemptFailed(entry.queueId, entry.attemptCount, 'Chunk transfer failed');
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          await outboxRepository.markAttemptFailed(entry.queueId, entry.attemptCount, msg);
        }
      }
    } finally {
      this.isFlushingOutbox = false;
    }
  }

  public clearLogs(): void {
    this.diagnostics.logs = [];
    this.notifyListeners();
  }

  private recordMeshEvent(
    eventType: MeshEventType,
    details: {
      peerId?: string | null;
      messageId?: string | null;
      hopCount?: number | null;
      payloadSize?: number | null;
      rssi?: number | null;
    } = {}
  ): void {
    const localNodeId = this.localDevice?.deviceId ?? 'uninitialized';
    const batteryLevel = this.localDevice?.batteryLevel ?? null;
    void eventLogRepository.logEvent({
      localNodeId,
      peerId: details.peerId ?? null,
      eventType,
      messageId: details.messageId ?? null,
      hopCount: details.hopCount ?? null,
      payloadSize: details.payloadSize ?? null,
      rssi: details.rssi ?? null,
      batteryLevel,
    });
  }

  private addLog(level: 'debug' | 'info' | 'warn' | 'error', message: string): void {
    const entry: BleLogEvent = {
      level,
      message,
      timestamp: Date.now(),
    };
    this.diagnostics.logs.unshift(entry);
    if (this.diagnostics.logs.length > 100) {
      this.diagnostics.logs.pop();
    }
    this.notifyListeners();
  }

  // --- Listener Subscription ---

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifyListeners(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

export const bleService = new BleService();
