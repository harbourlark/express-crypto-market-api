# Changelog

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
