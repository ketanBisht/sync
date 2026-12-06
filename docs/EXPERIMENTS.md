# SYNC Evaluation & Experiment Procedures

This document provides reproducible step-by-step procedures to evaluate SYNC's offline BLE mesh performance and export data for `scripts/analyze.mjs`.

Before each run:
1. Open **Diagnostics** on all test phones and tap **Wipe SQLite Messages** (or clear logs) for a clean baseline.
2. Enable **Advertising**, **Scanning**, and **Auto-Link** on each phone.
3. After each experiment, tap **Export Logs (JSON)** or **Export Logs (CSV)** in **Diagnostics**, transfer the file to your laptop, and run:
   ```bash
   node scripts/analyze.mjs path/to/exported-logs.json --out-dir ./analysis-out
   ```

---

## Experiment 1: Latency vs. Payload Size
**Goal:** Measure end-to-end ACK latency as payload size increases (100 B, 500 B, 1 KB, 2 KB).
1. Place Phone A and Phone B 1 meter apart and connect them.
2. From Phone A (**Messaging** tab), send 5 messages at each payload length (~100, ~500, ~1000, ~2000 characters), waiting for ACK between sends.
3. Export logs from Phone A and run `scripts/analyze.mjs` to generate `latency_vs_payload_size.svg`.

---

## Experiment 2: Latency vs. Hop Count (A – B – C Line Topology)
**Goal:** Measure multi-hop propagation delay across 1 hop (A → B) and 2 hops (A → B → C).
1. Place Phone A and Phone C out of BLE range (~15–20 m apart or separated by walls). Place Phone B midway between A and C.
2. Verify A connects to B, and B connects to C (A must NOT see C directly).
3. Record synchronized wall-clock start time, create an Incident on Phone A (**Incidents → + Report**).
4. Note arrival time on Phone B (hop 1) and Phone C (hop 2). Repeat 5 times.
5. Export logs from A, B, and C to compute per-hop latency (`latency_vs_hop_count.svg`).

---

## Experiment 3: Delivery Ratio with 2, 3, and 4 Phones
**Goal:** Measure `(acked + received unique) / created` across topologies.
1. Run 10 Incident/SOS broadcasts in a 2-phone pair, 3-phone line (A–B–C), and 4-phone line/cluster (A–B–C–D).
2. Export logs and check `Delivery ratio` and `Duplicates dropped` in `scripts/analyze.mjs` output.

---

## Experiment 4: Relay Node Leaving and Re-Entering Range
**Goal:** Verify store-carry-forward & summary-vector sync after disconnection.
1. Connect A–B–C. Walk Phone C out of range of B until `disconnect` appears in Diagnostics.
2. Create 3 Incidents on Phone A (they reach B's `relay_queue`).
3. Walk Phone C back into range of B.
4. Observe auto-reconnect, summary-vector exchange, and all 3 Incidents appearing on Phone C without manual action.

---

## Experiment 5: Throughput at Different MTUs
**Goal:** Observe chunk count and transfer time across different Android devices / MTU sizes (23 B default vs. negotiated 185–512 B).
1. Record the negotiated MTU shown in **Discovery → Active Connections** for each phone pair.
2. Send a 1.5 KB message and record total transfer time from `created` to `acked` in Diagnostics logs.

---

## Experiment 6: Battery Drain per Hour
**Goal:** Measure battery impact of the BLE foreground service.
1. Charge test phones to 100%, unplug, enable Advertising + Scanning, and turn screen off (foreground service active).
2. Log battery percentage every 15 minutes for 1 hour (4 readings).
3. Compare idle vs. active periodic Incident broadcasts (e.g. 1 message/minute).

---

## Experiment 7: Reconnect Time
**Goal:** Measure how quickly auto-reconnect restores the GATT link after a drop.
1. Connect Phone A and Phone B.
2. Temporarily toggle Bluetooth OFF on Phone B for 5 seconds, then ON (or walk out of range and return).
3. Measure elapsed time between `disconnect` and the subsequent `connect` event in exported logs.
