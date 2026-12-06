# SYNC – Offline-First Emergency Coordination System

SYNC is an **offline-first, distributed emergency reporting and resource coordination system** designed to work without centralized internet connectivity. Nearby Android devices exchange emergency information directly over Bluetooth Low Energy (BLE) using a store-carry-forward mesh approach.

---

## Monorepo Structure

```
SYNC/
├── apps/
│   ├── mobile/          → Expo (React Native) Android application
│   └── backend/         → Reserved for future NestJS implementation
├── packages/
│   └── shared/          → Shared TypeScript types, Zod schemas, constants
├── simulation/          → Reserved for future BLE/network simulation
├── docs/                → Architecture and protocol documentation
├── package.json         → Workspace root (npm workspaces)
└── README.md
```

---

## Prerequisites

| Tool        | Version       |
|-------------|---------------|
| Node.js     | ≥ 20          |
| npm         | ≥ 10          |
| Expo CLI    | Installed via `npx expo` |
| Android SDK | For Android builds |

---

## Installation

```bash
# Clone the repository
git clone <repo-url>
cd SYNC

# Install all workspace dependencies from the monorepo root
npm install

# Build the shared package (must be done before running mobile)
npm run shared:build
```

---

## Running the Mobile Application

```bash
# Start the Expo development server
npm run mobile

# Open on a connected Android device or emulator
npm run mobile:android

# Open on iOS simulator (macOS only)
npm run mobile:ios
```

---

## Running Tests

```bash
# Run shared package unit tests (Zod schema + type validation)
npm run shared:test
```

---

## Linting & Type Checking

```bash
# Lint the mobile app
npm run lint

# Type-check all packages
npm run typecheck
```

---

## Package Manager Decision

**npm workspaces** was chosen because:
- The project already uses npm (from initial Expo scaffold).
- npm workspaces (since npm 7) provide first-class monorepo support with zero extra tooling.
- Avoids the complexity of Turborepo, Nx, or Lerna for a Phase 1 foundation.
- Simple `--workspace` flag delegates commands to individual packages.

---

## Documentation

| Document | Description |
|----------|-------------|
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | System layers, GATT chunking, relay Mermaid diagrams & report notes |
| [`docs/EXPERIMENTS.md`](docs/EXPERIMENTS.md) | Step-by-step evaluation experiments for graphs & metrics |
| [`docs/system-overview.md`](docs/system-overview.md) | Problem statement, objectives, and requirements |
| [`docs/architecture.md`](docs/architecture.md) | Initial Phase 1 architecture notes |
| [`docs/database-design.md`](docs/database-design.md) | SQLite schema and persistence strategy |
| [`docs/data-models.md`](docs/data-models.md) | TypeScript interfaces and Zod schemas |
| [`docs/ble-communication-protocol.md`](docs/ble-communication-protocol.md) | BLE protocol design |

---

## Current Project Status: Phases 1–5 Complete

- ✅ **Multi-Hop Relay**: Pure TypeScript relay engine (`@sync/shared`), `relay_queue` + `relay_peer_state`, summary-vector exchange on connect, priority-ordered epidemic flooding, TTL/hop expiry, queue cap eviction, and auto-connect with cooldown.
- ✅ **Incidents & Resources**: Typed `Incident`, `HelpRequest`, and `Resource` payloads, Last-Writer-Wins `(timestamp, nodeId)` conflict resolution, GPS via `expo-location` with manual fallback, Incidents & Resources screens, and Quick SOS incident creation.
- ✅ **Reliability**: Persistent SQLite outbox (`sync_queue`) surviving restarts, exponential backoff retry, auto-reconnect on drop, Bluetooth/permission state recovery, and Android BLE Foreground Service (`BleForegroundService.kt`).
- ✅ **Logging & Evaluation**: Structured `mesh_event_logs` in SQLite, Diagnostics metrics + CSV/JSON export, `scripts/analyze.mjs` SVG chart generator, and `docs/EXPERIMENTS.md`.
- ✅ **Backend Sync Readiness**: `synced` flags on `incidents`/`messages` and `sync_state` cursor table (schema only).

---

## Building the Android APK with EAS (Cloud Build)

No local Android Studio is required:

```bash
# 1. Build shared package first (required before EAS upload)
npm run shared:build

# 2. Trigger EAS cloud preview APK build
cd apps/mobile
npx eas-cli@latest build --profile preview --platform android
```

Download the generated `.apk` from the Expo EAS dashboard link and install it on your test Android phones.

---

## Three-Phone Multi-Hop Demo (A – B – C)

1. **Offline Setup**: Put Phones **A**, **B**, and **C** in **Airplane Mode**, then turn **Bluetooth ON** on all three. Grant Bluetooth & Location permissions when prompted.
2. **Physical Placement**: Place **A** and **C** out of direct BLE range (e.g., ~15–20 m apart or separated by rooms). Place **B** midway so **B** can see both **A** and **C**.
3. **Start Mesh**: On all three phones, go to **Discovery** and tap **Start Advertising** + **Start Scanning** (keep **Auto-Link: ON**). Verify `A ↔ B` and `B ↔ C` show in **Active Connections** (and A does not connect directly to C).
4. **Create Incident (A → B → C)**:
   - On **Phone A**, open **Incidents → + Report** (or tap **QUICK SOS** on Discovery), fill details, and submit.
   - Phone B receives it (hop 1), stores it in `relay_queue`, and forwards it to Phone C (hop 2).
   - Open **Incidents** on **Phone C** to verify the incident appears.
5. **Propagate Status Update (C → B → A)**:
   - On **Phone C**, tap the incident and change status from `REPORTED` → `RESPONDING`.
   - Phone C broadcasts `INCIDENT_STATUS_UPDATE`, which relays through **B** back to **A** using Last-Writer-Wins.
   - Verify **Phone A**'s incident status updates to `RESPONDING`.
6. **Restart Persistence**:
   - With Phone C temporarily out of range (or Bluetooth off), create a new Incident on Phone A, then force-close Phone A and reopen it.
   - Reconnect Phone B/C and verify the queued message/incident still delivers from `sync_queue` / `relay_queue`.
7. **Export Evaluation Logs**:
   - Open **Diagnostics** on any phone → tap **Export Logs (JSON)** → transfer to your laptop → run:
   ```bash
   node scripts/analyze.mjs exported-logs.json --out-dir ./analysis-out
   ```

---

## License

MIT
