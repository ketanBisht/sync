# SYNC Architecture & Protocol Guide

## 1. System Layers

```mermaid
flowchart TB
  UI["React Native UI (Expo Router): Discovery, Incidents, Resources, Messages, Diagnostics"]
  SVC["BLE Orchestration (bleService.ts) & GPS (locationService.ts)"]
  SHARED["@sync/shared (Pure TS): Relay Engine, LWW Conflict Resolution, BleFramer, Zod Schemas, Retry"]
  DB["SQLite Repositories (expo-sqlite, WAL, Migrations v1-v6)"]
  NATIVE["sync-ble Kotlin Module: SyncBleModule, BleServerManager, BleClientManager, BleForegroundService"]
  HW["Android BLE Radio Hardware"]

  UI --> SVC
  SVC --> SHARED
  SVC --> DB
  SVC --> NATIVE
  NATIVE --> HW
```

---

## 2. GATT & Chunking Protocol

```mermaid
sequenceDiagram
  participant C as "Phone B (GATT Client)"
  participant S as "Phone A (GATT Server)"

  S->>C: "BLE Advertise (Service UUID) + Scan Response (Device UUID)"
  C->>S: "connectGatt() + requestMtu(512)"
  C->>S: "discoverServices() & enable notifications"
  C->>S: "BleSummaryVectorFrame (known messageIds)"
  S->>C: "BleSummaryVectorFrame (known messageIds)"

  Note over C,S: "Missing messages are chunked via createFrames(payload, id, mtu-85)"
  loop "Sequential Chunks (0..N-1)"
    C->>S: "writeChunk(frame[i]) -> CHAR_MESSAGE_TRANSFER"
  end
  S->>S: "MessageReassembler -> Zod validate -> SQLite save -> Relay enqueue"
  S->>C: "sendReceiptNotification(ACK) -> CHAR_RECEIPT"
```

---

## 3. Three-Phone Multi-Hop Relay Sequence (A – B – C)

```mermaid
sequenceDiagram
  participant A as "Phone A (Reporter)"
  participant B as "Phone B (Relay Node)"
  participant C as "Phone C (Responder)"

  Note over A,C: "A and C are out of BLE range"
  A->>A: "Create Incident (status: reported) -> Save SQLite + Outbox + RelayQueue"
  A->>B: "INCIDENT_UPSERT (hopCount=0)"
  B->>B: "Save Incident (LWW) + Enqueue RelayQueue (hopCount=1)"
  B-->>A: "ACK Receipt"

  Note over B,C: "B connects to C (or C enters range)"
  B->>C: "Summary Vector Exchange"
  C->>B: "Summary Vector (lacks Incident)"
  B->>C: "EpidemicForwardingPolicy -> Forward INCIDENT_UPSERT (hopCount=1)"
  C->>C: "Save Incident (LWW) -> Appears in C's Incident List"

  C->>C: "Update status -> responding (updatedAt, updatedBy=C)"
  C->>B: "INCIDENT_STATUS_UPDATE (hopCount=0)"
  B->>B: "Apply LWW + Enqueue RelayQueue (hopCount=1)"
  B->>A: "Forward INCIDENT_STATUS_UPDATE (hopCount=1)"
  A->>A: "Apply LWW -> Incident updates to responding on A"
```

---

## 4. Notes for the Project Report

### Design Challenges Solved
1. **31-Byte BLE Advertising Limit:** Android `ADVERTISE_FAILED_DATA_TOO_LARGE` occurred when placing both the 128-bit Service UUID and device metadata in the primary packet. Solved by moving manufacturer/device ID bytes into the BLE Scan Response packet.
2. **Expo SDK 58 Kotlin Coroutines & Gradle:** `AsyncFunction` blocks cannot invoke `suspend` BLE write functions directly; solved with `AsyncFunction(...) Coroutine { }` and `expo-module-gradle-plugin`.
3. **Dual-Role Bidirectional Transport:** Running both `BleServerManager` (GATT Server) and `BleClientManager` (GATT Client) simultaneously allows symmetric messaging and summary-vector sync regardless of which phone initiated `connectGatt()`.
4. **Offline Conflict Resolution:** Concurrent status updates across disconnected partitions are resolved deterministically without a central clock using Last-Writer-Wins on `(updatedAt, nodeId)`.
5. **Screen-Off Reliability:** Added `BleForegroundService` (`connectedDevice` foreground service type + partial wake lock) and a SQLite-backed `sync_queue` outbox with exponential backoff.

### Known Limitations
- **Android Only:** Native BLE module targets Android APIs; iOS CoreBluetooth is out of scope.
- **Epidemic Flooding Overhead:** Default `EpidemicForwardingPolicy` forwards to all peers lacking a message; in dense meshes this trades bandwidth for high delivery probability (mitigated by `summary_vector` diffing and `maxHops`/`expiresAt`).
- **No Cryptographic Authentication:** Payloads are validated structurally via Zod schemas (`@sync/shared`) without digital signatures or end-to-end encryption.
- **Clock Skew Sensitivity:** LWW relies on device wall-clock `updatedAt`; severe clock drift between phones can affect tie-breaking.

### Future Work
- **Smart / Context-Aware Routing:** Implement `ForwardingPolicy` using encounter history, battery level, or GPS proximity.
- **Cryptographic Identity & E2E Encryption:** Sign messages with Ed25519 keys stored in `devices.public_key`.
- **Backend Gateway Sync:** When a node regains internet connectivity, push unsynced rows (`synced = 0`) using `sync_state` cursors to a central dashboard.
- **Map Visualization & Responder Roles:** Render incident GPS coordinates on an offline vector map and add role-based triage workflows.
