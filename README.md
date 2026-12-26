# rpc-wss-latency-bench

Zero-dependency, reproducible Node.js CLI to measure **EVM JSON-RPC HTTP/WSS latency** and **Solana Jito Block Engine cold TCP/TLS vs. reused-socket overhead** from your own execution host.

- **Methodology specification:** [WSS/RPC Measurement Methodology](https://ai-frb.com/research/wss-rpc-measurement-methodology.md)
- **Published Q4 2026 raw datasets (CSV/JSON):** [FRB Ecosystem Research](https://ai-frb.com/ecosystem-research) & [Q4 2026 Latency Benchmark Report](https://ai-frb.com/blog/multi-chain-rpc-jito-latency-benchmark-q4-2026)
- **Browser-side EVM WebSocket tester:** [ai-frb.com/tools/wss-latency-test](https://ai-frb.com/tools/wss-latency-test)

## Why This Exists

Published "fastest RPC" marketing tables rarely survive real-world execution because latency depends on your host region, ISP peering, and **whether your HTTP/TLS sockets stay warm**. In our November 24, 2026 single-host observation (`jito-regional-rpc-observation-2026-11-24.json`), reusing a warm HTTP/1.1 socket reduced Jito `getTipAccounts` median round-trip time from **203.8 ms → 66.6 ms** (Frankfurt) and **202.6 ms → 63.1 ms** (Amsterdam).

This repository lets any operator reproduce the same cold-vs-warm measurement from their own VPS or workstation in under 30 seconds, retaining all failures and HTTP status codes.

## Quick Start (Node.js 20+)

```bash
# Run both Solana Jito regional + EVM public RPC probes
node ./bench.mjs

# Run only Solana Jito cold vs. reused socket test and save raw JSON
node ./bench.mjs --suite=jito --out=jito-local-observation.json

# Run only EVM endpoints
node ./bench.mjs --suite=evm --out=evm-local-observation.json
```

## Design Principles

1. **Retain all failures:** Timeouts, non-200 HTTP codes, and malformed JSON-RPC payloads are never silently filtered out.
2. **Separate cold vs. warm sockets:** Every Jito region runs independent `keepAlive: false` trials followed by a dedicated `keepAlive: true` warm pool so handshake tax is measured explicitly.
3. **No universal rankings:** Output reflects your specific egress host and timestamp only.

## License

MIT — maintained by [FRB Research](https://ai-frb.com/ecosystem-research).
