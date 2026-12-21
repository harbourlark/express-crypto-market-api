# Changelog

## 0.2.0 - 2026-12-22

- Added pure zero-network analytics module `src/analytics.ts`, re-exported from the package root and from the new `express-crypto-market-api/analytics` subpath export: `computeOrderBookImbalance` (top-N bid/ask volume, mid price, spread in bps, bid/ask ratio, imbalance in [-1, 1], and optional buy/sell VWAP slippage for a target notional USD), `summariseCrossExchangeSpread` (best bid/ask across venues, gross cross-venue spread in bps, median mid price, per-venue deviation in bps, reachable venue count), and `rankHyperliquidFundingExtremes` (top positive and top negative Hyperliquid funding rates with annualised percentages and optional `minVolumeUsd` filter).
- Added three typed Express 5 async analytics routes with Zod query/param validation and native Express 5 async error forwarding: `GET /api/analytics/imbalance/:exchange/:symbol`, `GET /api/analytics/spread/:symbol`, and `GET /api/analytics/hyperliquid/funding-extremes`.
- Documented the analytics routes and their response schemas (`OrderBookImbalance`, `CrossExchangeSpreadSummary`, `HyperliquidFundingExtremes`, `NotionalImpact`) in the OpenAPI 3.1 spec.
- Added a zero-network `node:test` suite in `test/` (19 cases) and wired `npm test`; `prepublishOnly` now runs `npm run typecheck && npm run build && npm test`, and CI runs `npm test` on Node 20 and 22.
- Extended the live mainnet smoke test from 13 to 17 checks, covering the analytics endpoints across Hyperliquid and all 10 exchanges plus analytics HTTP 400 validation.
- Bumped version to 0.2.0 in `package.json`, `APP_VERSION`, and OpenAPI `info.version`.

## 0.1.1 - 2026-12-21

- Added lazy per-exchange public Siebly SDK REST client cache (`src/clients.ts`: `getPublicClient`, `getHyperliquidClient`, `publicClientCacheSize`, `clearClientCache`) wired across all 10 exchanges and exposed via `cachedClients` on `GET /health`.
- Added `ValidationError` and strict input validation with order-preserving exchange and coin deduplication (`src/validation.ts`) mapped to HTTP 400 JSON across REST and SSE routes.
- Added `CrossExchangeSpreadOptions` with optional per-venue `timeoutMs` isolation on `fetchCrossExchangeSpread()` and `GET /api/spreads/:symbol`.
- Added optional `cors: true` support with `OPTIONS` 204 preflight handling on `createApp()`.
- Hardened `src/cli.ts` with `#!/usr/bin/env node`, `realpathSync` entrypoint guard, `--port`, `--host`, `--cors`, `--help`, `--version`, `--flag=value` parsing, and exit code `2` on invalid flags.
- Updated `package.json` exports, `bin`, `prepublishOnly`, and `files` (excluding `dist/smoke.*`), bumped OpenAPI `info.version` to `0.1.1`, and expanded live mainnet `npm run smoke` to 13 checks.
- Expanded `README.md` and added `SECURITY.md`, `CONTRIBUTING.md`, and `CHANGELOG.md`.

## 0.1.0 - 2026-12-20

- Initial Express 5 REST, OpenAPI 3.1, and Server-Sent Events (SSE) market data API across all 10 active Siebly crypto exchange SDKs.
