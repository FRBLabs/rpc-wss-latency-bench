import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeHeadTrace } from '../lib/head-trace.mjs';

test('continuous sequence 100,101,102', () => {
  const res = analyzeHeadTrace([
    { v: 1, chainId: 8453, session: 's1', event: 'head', tMs: 0, height: '100', hash: '0x100a' },
    { v: 1, chainId: 8453, session: 's1', event: 'head', tMs: 2000, height: '101', hash: '0x101a' },
    { v: 1, chainId: 8453, session: 's1', event: 'head', tMs: 4000, height: '102', hash: '0x102a' },
  ]);
  assert.equal(res.overallClassification, 'continuous');
  assert.equal(res.findings.length, 0);
});

test('late head 100,102,101', () => {
  const res = analyzeHeadTrace([
    { v: 1, chainId: 8453, session: 's1', event: 'head', tMs: 0, height: '100', hash: '0x100a' },
    { v: 1, chainId: 8453, session: 's1', event: 'head', tMs: 4000, height: '102', hash: '0x102a' },
    { v: 1, chainId: 8453, session: 's1', event: 'head', tMs: 4200, height: '101', hash: '0x101a' },
  ]);
  assert.equal(res.counts.late, 1);
  assert.equal(res.counts.candidate_gap, 1);
});

test('duplicate 100a,100a', () => {
  const res = analyzeHeadTrace([
    { v: 1, chainId: 1, session: 's1', event: 'head', tMs: 0, height: '100', hash: '0x100a' },
    { v: 1, chainId: 1, session: 's1', event: 'head', tMs: 50, height: '100', hash: '0x100a' },
  ]);
  assert.equal(res.overallClassification, 'duplicate');
});

test('competing_heads 100a,100b', () => {
  const res = analyzeHeadTrace([
    { v: 1, chainId: 1, session: 's1', event: 'head', tMs: 0, height: '100', hash: '0x100a' },
    { v: 1, chainId: 1, session: 's1', event: 'head', tMs: 500, height: '100', hash: '0x100b' },
  ]);
  assert.equal(res.overallClassification, 'competing_heads');
});

test('disconnect_window 100,disconnect,103', () => {
  const res = analyzeHeadTrace([
    { v: 1, chainId: 8453, session: 's1', event: 'head', tMs: 0, height: '100', hash: '0x100a' },
    { v: 1, chainId: 8453, session: 's1', event: 'disconnect', tMs: 1200 },
    { v: 1, chainId: 8453, session: 's1', event: 'head', tMs: 5000, height: '103', hash: '0x103a' },
  ]);
  assert.equal(res.overallClassification, 'disconnect_window');
  assert.deepEqual(res.findings[0].skippedRange, { from: '101', to: '102', count: '2' });
});
