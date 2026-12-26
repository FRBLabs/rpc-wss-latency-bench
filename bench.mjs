#!/usr/bin/env node
/**
 * Reproducible Multi-Chain RPC, WebSocket & Jito Socket-Reuse Benchmark
 * Methodology: https://ai-frb.com/research/wss-rpc-measurement-methodology.md
 * Published Q4 2026 Data: https://ai-frb.com/blog/multi-chain-rpc-jito-latency-benchmark-q4-2026
 * License: MIT
 */

import https from 'node:https';
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';

const args = new Set(process.argv.slice(2));
const suiteArg = [...args].find((a) => a.startsWith('--suite='))?.split('=')[1] || 'all';
const outFile = [...args].find((a) => a.startsWith('--out='))?.split('=')[1] || '';

function postJson(urlStr, payload, agent) {
  return new Promise((resolve) => {
    const url = new URL(urlStr);
    const body = JSON.stringify(payload);
    const start = performance.now();
    let reusedSocket = false;
    const req = https.request(
      {
        hostname: url.hostname,
        path: url.pathname + url.search,
        method: 'POST',
        agent,
        timeout: 5000,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (d) => chunks.push(d));
        res.on('end', () => {
          const elapsedMs = Number((performance.now() - start).toFixed(1));
          const text = Buffer.concat(chunks).toString('utf8');
          let ok = false;
          try {
            const parsed = JSON.parse(text);
            ok = Boolean(parsed && parsed.result !== undefined);
          } catch {
            ok = false;
          }
          resolve({
            elapsedMs,
            reusedSocket,
            httpStatus: res.statusCode || 0,
            result: ok ? 'valid-rpc' : 'invalid-rpc',
          });
        });
      },
    );
    req.on('socket', () => {
      reusedSocket = Boolean(req.reusedSocket);
    });
    req.on('timeout', () => {
      req.destroy(new Error('timeout'));
    });
    req.on('error', (err) => {
      resolve({
        elapsedMs: Number((performance.now() - start).toFixed(1)),
        reusedSocket,
        httpStatus: 0,
        result: `error:${err.message}`,
      });
    });
    req.write(body);
    req.end();
  });
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Number(((sorted[mid - 1] + sorted[mid]) / 2).toFixed(1));
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function runJitoSuite() {
  const endpoints = {
    Frankfurt: 'https://frankfurt.mainnet.block-engine.jito.wtf/api/v1/getTipAccounts',
    Amsterdam: 'https://amsterdam.mainnet.block-engine.jito.wtf/api/v1/getTipAccounts',
  };
  const payload = { jsonrpc: '2.0', id: 1, method: 'getTipAccounts', params: [] };
  const rows = [];

  for (const [region, url] of Object.entries(endpoints)) {
    const coldAgent = new https.Agent({ keepAlive: false });
    for (let i = 1; i <= 3; i += 1) {
      const r = await postJson(url, payload, coldAgent);
      rows.push({ suite: 'jito', region, phase: 'cold', attempt: i, ...r });
      await sleep(1100);
    }

    const warmAgent = new https.Agent({ keepAlive: true, maxSockets: 1 });
    await postJson(url, payload, warmAgent); // warm-up
    await sleep(1100);
    for (let i = 1; i <= 3; i += 1) {
      const r = await postJson(url, payload, warmAgent);
      rows.push({ suite: 'jito', region, phase: 'reused', attempt: i, ...r });
      await sleep(1100);
    }
    warmAgent.destroy();
  }
  return rows;
}

async function runEvmSuite() {
  const endpoints = [
    { name: 'PublicNode ETH', url: 'https://ethereum-rpc.publicnode.com' },
    { name: 'dRPC Public ETH', url: 'https://eth.drpc.org' },
    { name: 'PublicNode Polygon', url: 'https://polygon-bor-rpc.publicnode.com' },
  ];
  const payload = { jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] };
  const rows = [];

  for (const ep of endpoints) {
    const agent = new https.Agent({ keepAlive: true, maxSockets: 1 });
    for (let i = 1; i <= 3; i += 1) {
      const r = await postJson(ep.url, payload, agent);
      rows.push({ suite: 'evm', region: ep.name, phase: i === 1 ? 'cold' : 'reused', attempt: i, ...r });
      await sleep(350);
    }
    agent.destroy();
  }
  return rows;
}

async function main() {
  const startedAt = new Date().toISOString();
  const observations = [];
  if (suiteArg === 'all' || suiteArg === 'jito') observations.push(...(await runJitoSuite()));
  if (suiteArg === 'all' || suiteArg === 'evm') observations.push(...(await runEvmSuite()));
  const endedAt = new Date().toISOString();

  const summary = { startedAt, endedAt, nodeVersion: process.version, observations };
  console.log('\n=== Reproducible RPC & Jito Latency Summary ===');
  const groups = new Map();
  for (const row of observations) {
    const key = `${row.suite} | ${row.region} | ${row.phase}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  for (const [key, list] of groups.entries()) {
    const okTimes = list.filter((r) => r.httpStatus === 200).map((r) => r.elapsedMs);
    console.log(`${key.padEnd(42)} ok=${okTimes.length}/${list.length} median=${median(okTimes) ?? 'n/a'} ms`);
  }

  if (outFile) {
    fs.writeFileSync(outFile, JSON.stringify(summary, null, 2));
    console.log(`\nSaved raw JSON observations to ${outFile}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
