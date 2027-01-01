#!/usr/bin/env node
/**
 * heads.mjs — Replay or analyze an eth_subscribe("newHeads") JSON trace file locally.
 * Usage:
 *   node ./heads.mjs --in=trace.json [--out=trace-summary.json]
 *
 * Interactive browser replay: https://ai-frb.com/tools/wss-latency-test#continuity
 */
import fs from 'node:fs';
import path from 'node:path';
import { analyzeHeadTrace } from './lib/head-trace.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => {
    const [k, ...rest] = a.slice(2).split('=');
    return [k, rest.join('=') || 'true'];
  }),
);

if (!args.in || args.help) {
  console.log('Usage: node ./heads.mjs --in=<head-trace.json> [--out=<summary.json>]');
  process.exit(args.help ? 0 : 1);
}

const raw = JSON.parse(fs.readFileSync(path.resolve(args.in), 'utf8'));
const summary = analyzeHeadTrace(raw);
console.log(JSON.stringify(summary, null, 2));
if (args.out) {
  fs.writeFileSync(path.resolve(args.out), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
}
