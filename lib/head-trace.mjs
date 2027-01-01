/**
 * Pure zero-dependency BigInt analyzer for eth_subscribe("newHeads") traces.
 * Schema: head-trace/v1 ({ v: 1, chainId, session, event, tMs, height?, hash?, parentHash? })
 * Live interactive inspector: https://ai-frb.com/tools/wss-latency-test#continuity
 */
const UINT_DECIMAL_RE = /^(?:0|[1-9][0-9]*)$/;
const HEX_HASH_RE = /^0x[0-9a-fA-F]{4,64}$/;

export function parseHeadTraceInput(input) {
  const raw = Array.isArray(input)
    ? input
    : input && typeof input === 'object' && Array.isArray(input.events)
      ? input.events
      : null;
  if (!raw || raw.length === 0) throw new Error('Expected non-empty events array.');
  if (raw.length > 50_000) throw new Error('Trace exceeds 50,000-event limit.');

  return raw.map((item, i) => {
    if (!item || typeof item !== 'object') throw new Error(`Event #${i} must be an object.`);
    const v = item.v === undefined ? 1 : Number(item.v);
    if (v !== 1) throw new Error(`Event #${i} unsupported schema v=${item.v}.`);
    const chainId = Number(item.chainId);
    if (!Number.isInteger(chainId) || chainId <= 0) throw new Error(`Event #${i} invalid chainId.`);
    const session = typeof item.session === 'string' && item.session.trim() ? item.session.trim() : 's1';
    const event = item.event;
    if (!['head', 'disconnect', 'reconnect'].includes(event)) throw new Error(`Event #${i} invalid event.`);
    const tMs = Number(item.tMs);
    if (!Number.isFinite(tMs) || tMs < 0) throw new Error(`Event #${i} invalid tMs.`);
    if (event !== 'head') return { v: 1, chainId, session, event, tMs };

    const height = typeof item.height === 'number' && Number.isSafeInteger(item.height) && item.height >= 0
      ? String(item.height)
      : typeof item.height === 'string'
        ? item.height.trim()
        : '';
    if (!UINT_DECIMAL_RE.test(height)) throw new Error(`Event #${i} invalid height.`);
    const hash = typeof item.hash === 'string' ? item.hash.trim() : undefined;
    if (hash && !HEX_HASH_RE.test(hash)) throw new Error(`Event #${i} invalid hash.`);
    const parentHash = typeof item.parentHash === 'string' ? item.parentHash.trim() : undefined;
    if (parentHash && !HEX_HASH_RE.test(parentHash)) throw new Error(`Event #${i} invalid parentHash.`);
    return { v: 1, chainId, session, event, tMs, height, hash, parentHash };
  });
}

export function analyzeHeadTrace(input) {
  const events = parseHeadTraceInput(input);
  const counts = {
    continuous: 0,
    late: 0,
    duplicate: 0,
    competing_heads: 0,
    candidate_gap: 0,
    disconnect_window: 0,
    ambiguous: 0,
  };
  const findings = [];
  const seenHashesByHeight = new Map();
  let maxHeight = null;
  let minHeight = null;
  let hadDisconnect = false;
  let headEvents = 0;
  let disconnectEvents = 0;
  let reconnectEvents = 0;

  for (let idx = 0; idx < events.length; idx += 1) {
    const ev = events[idx];
    if (ev.event === 'disconnect') {
      disconnectEvents += 1;
      hadDisconnect = true;
      continue;
    }
    if (ev.event === 'reconnect') {
      reconnectEvents += 1;
      continue;
    }

    headEvents += 1;
    const h = BigInt(ev.height);
    const key = h.toString();
    if (minHeight === null || h < minHeight) minHeight = h;

    const hashSet = seenHashesByHeight.get(key) ?? new Set();
    const hasHash = Boolean(ev.hash);

    if (seenHashesByHeight.has(key)) {
      if (hasHash) {
        if (hashSet.has(ev.hash)) {
          counts.duplicate += 1;
          findings.push({ classification: 'duplicate', index: idx, tMs: ev.tMs, height: key });
        } else {
          hashSet.add(ev.hash);
          counts.competing_heads += 1;
          findings.push({ classification: 'competing_heads', index: idx, tMs: ev.tMs, height: key });
        }
      } else {
        counts.ambiguous += 1;
        findings.push({ classification: 'ambiguous', index: idx, tMs: ev.tMs, height: key });
      }
      hadDisconnect = false;
      continue;
    }

    if (hasHash) hashSet.add(ev.hash);
    seenHashesByHeight.set(key, hashSet);

    if (maxHeight === null) {
      maxHeight = h;
      hadDisconnect = false;
      counts.continuous += 1;
      continue;
    }

    if (h < maxHeight) {
      counts.late += 1;
      findings.push({ classification: 'late', index: idx, tMs: ev.tMs, height: key });
      hadDisconnect = false;
      continue;
    }

    const expectedNext = maxHeight + 1n;
    if (h === expectedNext) {
      if (hadDisconnect) {
        counts.disconnect_window += 1;
        findings.push({ classification: 'disconnect_window', index: idx, tMs: ev.tMs, height: key });
      } else {
        counts.continuous += 1;
      }
      maxHeight = h;
      hadDisconnect = false;
      continue;
    }

    const from = expectedNext;
    const to = h - 1n;
    const classification = hadDisconnect ? 'disconnect_window' : 'candidate_gap';
    counts[classification] += 1;
    findings.push({
      classification,
      index: idx,
      tMs: ev.tMs,
      height: key,
      skippedRange: { from: from.toString(), to: to.toString(), count: (to - from + 1n).toString() },
    });
    maxHeight = h;
    hadDisconnect = false;
  }

  let overallClassification = 'continuous';
  for (const kind of ['disconnect_window', 'candidate_gap', 'competing_heads', 'late', 'duplicate', 'ambiguous']) {
    if (counts[kind] > 0) {
      overallClassification = kind;
      break;
    }
  }

  return {
    schemaVersion: 'head-trace/v1',
    chainId: events[0].chainId,
    session: events[0].session,
    totalEvents: events.length,
    headEvents,
    disconnectEvents,
    reconnectEvents,
    minHeight: minHeight !== null ? minHeight.toString() : null,
    maxHeight: maxHeight !== null ? maxHeight.toString() : null,
    overallClassification,
    counts,
    findings,
  };
}
