#!/usr/bin/env node
/**
 * SYNC Evaluation Log Analyzer (zero-dependency Node script)
 *
 * Usage:
 *   node scripts/analyze.mjs <exported-logs.json|csv> [--out-dir ./analysis-out]
 *
 * Produces:
 *   - Console summary table (delivery ratio, relay count, duplicates dropped, avg/p95 latency)
 *   - latency_vs_hop_count.svg
 *   - latency_vs_payload_size.svg
 *   - delivery_ratio.svg
 */

import fs from 'node:fs';
import path from 'node:path';

function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.replace(/^"|"$/g, ''));
  return lines.slice(1).map((line) => {
    const cols = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        cols.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    cols.push(cur);
    const obj = {};
    headers.forEach((h, idx) => {
      const val = cols[idx] ?? '';
      obj[h] = val === '' ? null : val;
    });
    return {
      timestamp: obj.timestamp,
      localNodeId: obj.local_node_id,
      peerId: obj.peer_id,
      eventType: obj.event_type,
      messageId: obj.message_id,
      hopCount: obj.hop_count !== null ? Number(obj.hop_count) : null,
      payloadSize: obj.payload_size !== null ? Number(obj.payload_size) : null,
      rssi: obj.rssi !== null ? Number(obj.rssi) : null,
      batteryLevel: obj.battery_level !== null ? Number(obj.battery_level) : null,
    };
  });
}

function renderBarChartSvg(title, xLabel, yLabel, buckets) {
  const width = 640;
  const height = 360;
  const pad = { top: 45, right: 30, bottom: 60, left: 65 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const maxVal = Math.max(1, ...buckets.map((b) => b.value));
  const barW = buckets.length > 0 ? Math.max(20, (plotW / buckets.length) * 0.6) : 40;
  const step = buckets.length > 0 ? plotW / buckets.length : plotW;

  const bars = buckets
    .map((b, i) => {
      const h = (b.value / maxVal) * plotH;
      const x = pad.left + i * step + (step - barW) / 2;
      const y = pad.top + plotH - h;
      return `
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" fill="#2980b9" rx="4" />
        <text x="${(x + barW / 2).toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle" font-size="11" fill="#2c3e50">${b.value.toFixed(1)}</text>
        <text x="${(x + barW / 2).toFixed(1)}" y="${height - 32}" text-anchor="middle" font-size="11" fill="#34495e">${b.label}</text>
      `;
    })
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" style="background:#ffffff;font-family:sans-serif">
  <text x="${width / 2}" y="24" text-anchor="middle" font-size="15" font-weight="bold" fill="#1a252f">${title}</text>
  <line x1="${pad.left}" y1="${pad.top}" x2="${pad.left}" y2="${pad.top + plotH}" stroke="#7f8c8d" />
  <line x1="${pad.left}" y1="${pad.top + plotH}" x2="${width - pad.right}" y2="${pad.top + plotH}" stroke="#7f8c8d" />
  <text x="18" y="${pad.top + plotH / 2}" transform="rotate(-90 18 ${pad.top + plotH / 2})" text-anchor="middle" font-size="12" fill="#34495e">${yLabel}</text>
  <text x="${width / 2}" y="${height - 10}" text-anchor="middle" font-size="12" fill="#34495e">${xLabel}</text>
  ${bars}
</svg>`;
}

function main() {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    console.error('Usage: node scripts/analyze.mjs <exported-logs.json|csv> [--out-dir ./analysis-out]');
    process.exit(1);
  }

  const inputPath = path.resolve(args[0]);
  const outIdx = args.indexOf('--out-dir');
  const outDir = path.resolve(outIdx !== -1 && args[outIdx + 1] ? args[outIdx + 1] : './analysis-out');
  fs.mkdirSync(outDir, { recursive: true });

  const raw = fs.readFileSync(inputPath, 'utf8');
  const events = inputPath.endsWith('.csv') ? parseCsv(raw) : JSON.parse(raw);

  const createdOrSent = new Map();
  const latencies = [];
  const byHop = new Map();
  const bySizeBucket = new Map();
  let sentCount = 0;
  let ackedCount = 0;
  let relayedCount = 0;
  let dupCount = 0;

  for (const ev of events) {
    const tMs = Date.parse(ev.timestamp);
    if (ev.eventType === 'created' || ev.eventType === 'sent') {
      if (ev.eventType === 'sent') sentCount++;
      if (ev.messageId && !createdOrSent.has(ev.messageId)) {
        createdOrSent.set(ev.messageId, {
          tMs,
          payloadSize: ev.payloadSize ?? 0,
        });
      }
    } else if (ev.eventType === 'received' || ev.eventType === 'acked') {
      if (ev.eventType === 'acked') ackedCount++;
      const origin = ev.messageId ? createdOrSent.get(ev.messageId) : null;
      if (origin && tMs >= origin.tMs) {
        const dt = tMs - origin.tMs;
        latencies.push(dt);
        const hopKey = String(ev.hopCount ?? 0);
        byHop.set(hopKey, [...(byHop.get(hopKey) ?? []), dt]);

        const kbBucket = `${Math.ceil((origin.payloadSize || 1) / 250) * 250}B`;
        bySizeBucket.set(kbBucket, [...(bySizeBucket.get(kbBucket) ?? []), dt]);
      }
    } else if (ev.eventType === 'relayed') {
      relayedCount++;
    } else if (ev.eventType === 'duplicate_dropped') {
      dupCount++;
    }
  }

  const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
  const deliveryRatio = sentCount > 0 ? (ackedCount / sentCount) * 100 : 0;

  console.log('=== SYNC Evaluation Summary ===');
  console.log(`Total events:       ${events.length}`);
  console.log(`Messages sent:      ${sentCount}`);
  console.log(`ACKs received:      ${ackedCount}`);
  console.log(`Delivery ratio:     ${deliveryRatio.toFixed(1)}%`);
  console.log(`Relayed forwards:   ${relayedCount}`);
  console.log(`Duplicates dropped: ${dupCount}`);
  console.log(`Mean latency (ms):  ${avg(latencies).toFixed(1)}`);

  const hopBuckets = Array.from(byHop.entries())
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([label, vals]) => ({ label: `${label} hop`, value: avg(vals) }));

  const sizeBuckets = Array.from(bySizeBucket.entries()).map(([label, vals]) => ({
    label,
    value: avg(vals),
  }));

  fs.writeFileSync(
    path.join(outDir, 'latency_vs_hop_count.svg'),
    renderBarChartSvg('Latency vs. Hop Count', 'Hops', 'Mean Latency (ms)', hopBuckets)
  );
  fs.writeFileSync(
    path.join(outDir, 'latency_vs_payload_size.svg'),
    renderBarChartSvg('Latency vs. Payload Size', 'Payload Size Bucket', 'Mean Latency (ms)', sizeBuckets)
  );
  fs.writeFileSync(
    path.join(outDir, 'delivery_ratio.svg'),
    renderBarChartSvg('Delivery Summary', 'Metric', 'Percentage / Count', [
      { label: 'Delivery %', value: deliveryRatio },
      { label: 'Relayed', value: relayedCount },
      { label: 'Dup Dropped', value: dupCount },
    ])
  );

  console.log(`SVG graphs written to: ${outDir}`);
}

main();
