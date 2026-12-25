# express-crypto-market-api

[![npm version](https://img.shields.io/npm/v/express-crypto-market-api.svg)](https://www.npmjs.com/package/express-crypto-market-api)
[![Node >=20](https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen.svg)](https://nodejs.org/)
[![Express 5](https://img.shields.io/badge/express-5.x-000000.svg)](https://expressjs.com/)
[![TypeScript 5](https://img.shields.io/badge/TypeScript-5.8-blue.svg)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

Typed **Express 5** REST, OpenAPI 3.1, order book analytics, and Server-Sent Events (SSE) market data API for Hyperliquid perpetuals and 10 crypto exchanges in strict TypeScript. Runs directly against live mainnet feeds with zero API keys required.

## Architecture

```
HTTP / SSE Client
       |
       v
Express 5 App (src/app.ts)
  |-- Optional CORS + OPTIONS 204 preflight
  |-- Zod + ValidationError -> structured HTTP 400 JSON
  |-- GET /openapi.json (OpenAPI 3.1.0) & GET /health
  |
  |-- Analytics routes --> Pure zero-network analytics (src/analytics.ts)
  |     |-- imbalance, cross-exchange spread summary, Hyperliquid funding extremes
  |
  |-- REST fan-out (src/exchanges.ts) --> Lazy SDK Client Cache (src/clients.ts)
  |     |-- Promise.allSettled + optional per-venue timeoutMs
  |     |-- All 10 active Siebly exchange SDKs (zero hardcoded URLs)
  |
  '-- SSE bridge (src/sse.ts) --> @siebly/hyperliquid-api WebsocketClient
        |-- allMids & l2Book streams -> text/event-stream
        '-- Automatic WebSocket teardown on client disconnect / maxEvents
```

## What it demonstrates

- **Express 5 native async error handling**: async route handlers forward rejected promises straight to a central typed error middleware without wrapper helpers.
- **Lazy per-exchange SDK client caching**: `src/clients.ts` caches public Siebly REST clients per venue (`getPublicClient`, `getHyperliquidClient`, `publicClientCacheSize`, `clearClientCache`) and exposes the live count on `GET /health`.
- **Strict request and programmatic validation**: Zod route schemas paired with `ValidationError` and order-preserving exchange/coin deduplication (`src/validation.ts`) return clean HTTP 400 JSON responses across both REST and SSE endpoints.
- **OpenAPI 3.1 specification**: served live at `GET /openapi.json`.
- **Server-Sent Events (SSE) over live WebSockets**: bridges `@siebly/hyperliquid-api` `WebsocketClient` (`allMids` and `l2Book`) into HTTP `text/event-stream` feeds with 15-second keepalives and automatic WebSocket teardown on client disconnect.
- **Pure order book and funding analytics**: `src/analytics.ts` (also importable from `express-crypto-market-api/analytics`) computes top-N order book imbalance, mid price, spread in bps, and notional VWAP slippage, summarises cross-exchange spreads with median mid and per-venue deviation, and ranks Hyperliquid perpetual funding extremes with annualised percentages. The functions take already normalised snapshots, so they are deterministic and need no network access.
- **Zero-network `node:test` suite**: `npm test` runs the analytics unit tests plus Express 5 routing, OpenAPI, health, 404, CORS, and HTTP 400 validation checks against an ephemeral localhost server, with no live exchange calls.
- **Concurrent 10-exchange spread fan-out**: queries all 10 active Siebly exchange SDKs in parallel using `Promise.allSettled` with optional per-venue `timeoutMs` isolation so a single slow venue never fails the entire response.

## Supported exchanges (10 active Siebly SDKs)

| Exchange | SDK package | Market format | GitHub | Docs |
| --- | --- | --- | --- |
| Hyperliquid | `@siebly/hyperliquid-api` | `BTC-PERP` | [sieblyio/hyperliquid-api](https://github.com/sieblyio/hyperliquid-api) | [docs.siebly.com/hyperliquid/](https://docs.siebly.com/hyperliquid/) |
| Binance | `binance` | `BTCUSDT` | [sieblyio/binance](https://github.com/sieblyio/binance) | [docs.siebly.com/binance/](https://docs.siebly.com/binance/) |
| Bybit | `bybit-api` | `BTCUSDT` | [sieblyio/bybit-api](https://github.com/sieblyio/bybit-api) | [docs.siebly.com/bybit/](https://docs.siebly.com/bybit/) |
| OKX | `okx-api` | `BTC-USDT` | [sieblyio/okx-api](https://github.com/sieblyio/okx-api) | [docs.siebly.com/okx/](https://docs.siebly.com/okx/) |
| Bitget | `bitget-api` | `BTCUSDT` | [sieblyio/bitget-api](https://github.com/sieblyio/bitget-api) | [docs.siebly.com/bitget/](https://docs.siebly.com/bitget/) |
| KuCoin | `kucoin-api` | `BTC-USDT` | [sieblyio/kucoin-api](https://github.com/sieblyio/kucoin-api) | [docs.siebly.com/kucoin/](https://docs.siebly.com/kucoin/) |
| Gate.io | `gateio-api` | `BTC_USDT` | [sieblyio/gateio-api](https://github.com/sieblyio/gateio-api) | [docs.siebly.com/gateio/](https://docs.siebly.com/gateio/) |
| Coinbase | `coinbase-api` | `BTC-USD` | [sieblyio/coinbase-api](https://github.com/sieblyio/coinbase-api) | [docs.siebly.com/coinbase/](https://docs.siebly.com/coinbase/) |
| Kraken | `@siebly/kraken-api` | `XBTUSD` | [sieblyio/kraken-api](https://github.com/sieblyio/kraken-api) | [docs.siebly.com/kraken/](https://docs.siebly.com/kraken/) |
| HTX | `@siebly/htx-api` | `btcusdt` | [sieblyio/htx-api](https://github.com/sieblyio/htx-api) | [docs.siebly.com/htx/](https://docs.siebly.com/htx/) |

Full SDK documentation lives at [docs.siebly.com](https://docs.siebly.com/) and [docs.siebly.com/hyperliquid/](https://docs.siebly.com/hyperliquid/), with ecosystem guides on [siebly.io](https://siebly.io) and [siebly.com](https://siebly.com).

## Quick start

```bash
npm install
npm run build
npm start
```

Start with custom host, port, and CORS headers:

```bash
node dist/cli.js --port 8080 --host 0.0.0.0 --cors
```

Run the zero-network test suite (19 `node:test` cases covering the pure analytics functions and Express 5 routing, no network needed):

```bash
npm test
```

Run the 17-check live mainnet smoke test (REST, analytics routes across Hyperliquid and all 10 exchanges, client cache reuse, validation, CORS, CLI flags, and live Hyperliquid SSE streams, no API keys needed):

```bash
npm run smoke
```

## CLI options

| Flag | Environment variable | Default | Description |
| --- | --- | --- | --- |
| `-p, --port <number>` | `PORT` | `3000` | Port to listen on (`1` to `65535`) |
| `-H, --host <address>` | `HOST` | `127.0.0.1` | Host interface to bind |
| `--cors` | `CORS=1` / `CORS=true` | `false` | Enable CORS headers and `OPTIONS` 204 preflight |
| `-h, --help` | | | Print usage help and exit |
| `-v, --version` | | | Print package version and exit |

Invalid flags or out-of-range values exit with code `2`.

## Endpoints

| Method & Path | Description |
| --- | --- |
| `GET /health` | Service health, API version, configured exchange count, and cached client count |
| `GET /openapi.json` | OpenAPI 3.1.0 specification |
| `GET /api/exchanges` | List of all 10 supported exchanges and SDK packages |
| `GET /api/spreads/:symbol?exchanges=hyperliquid,binance,okx&timeoutMs=5000` | Concurrent cross-exchange spread snapshot with optional deduplicated venue filter and per-venue timeout |
| `GET /api/orderbook/:exchange/:symbol?depth=10` | Normalised order book with spread in bps and top-of-book depth in USD |
| `GET /api/analytics/imbalance/:exchange/:symbol?depth=10&notionalUsd=50000` | Top-N order book imbalance in [-1, 1], bid/ask volumes and ratio, mid price, spread in bps, and optional buy/sell VWAP slippage for a target notional |
| `GET /api/analytics/spread/:symbol?exchanges=hyperliquid,binance,okx&timeoutMs=5000` | Best bid/ask across up to 10 exchanges, gross cross-venue spread in bps, median mid price, per-venue deviation in bps, and reachable venue count |
| `GET /api/analytics/hyperliquid/funding-extremes?limit=5&minVolumeUsd=1000000` | Top positive and top negative Hyperliquid perpetual funding rates with annualised percentages and an optional 24h volume filter |
| `GET /api/hyperliquid/perps?coins=BTC,ETH,SOL,HYPE&sort=openInterest&limit=20` | Hyperliquid perp funding APR, open interest, mark/oracle prices, and 24h volume |
| `GET /api/hyperliquid/candles/:symbol?interval=1h&limit=24` | Hyperliquid OHLCV candles |
| `GET /api/hyperliquid/account/:address` | Read-only Hyperliquid perp account summary and open positions |
| `GET /api/stream/hyperliquid/mids?coins=BTC,ETH,SOL,HYPE&maxEvents=0` | Live SSE stream of Hyperliquid mid prices |
| `GET /api/stream/hyperliquid/l2book/:coin?depth=5&maxEvents=0` | Live SSE stream of Hyperliquid L2 order book updates |

## Analytics example

```bash
curl "http://127.0.0.1:3000/api/analytics/imbalance/hyperliquid/BTC?depth=10&notionalUsd=50000"
curl "http://127.0.0.1:3000/api/analytics/spread/BTC?timeoutMs=8000"
curl "http://127.0.0.1:3000/api/analytics/hyperliquid/funding-extremes?limit=5&minVolumeUsd=1000000"
```

The gross cross-venue spread is `(best bid across venues - best ask across venues) / median mid x 10,000`, so a positive value means the best bid on one venue sits above the best ask on another.

## Programmatic usage

```ts
import {
  computeOrderBookImbalance,
  createApp,
  fetchCrossExchangeSpread,
  fetchOrderBook,
  fetchHyperliquidPerps,
  publicClientCacheSize,
} from 'express-crypto-market-api';

// Mount the Express 5 app with CORS enabled
const app = createApp({ cors: true });
app.listen(3000);

// Or call the typed data fetchers directly
const spread = await fetchCrossExchangeSpread('BTC', {
  exchanges: ['hyperliquid', 'binance', 'okx', 'coinbase'],
  timeoutMs: 8000,
});
console.log(spread.crossExchangeSpreadBps, publicClientCacheSize());

const topPerps = await fetchHyperliquidPerps({ sort: 'funding', limit: 5 });
console.log(topPerps);

// Pure analytics on a book fetched through the Siebly SDKs
const book = await fetchOrderBook('hyperliquid', 'BTC', 20);
const imbalance = computeOrderBookImbalance(book, { depth: 10, notionalUsd: 50_000 });
console.log(imbalance.imbalance, imbalance.buyImpact?.slippageBps);
```

The analytics helpers are also available from the `./analytics` subpath:

```ts
import {
  rankHyperliquidFundingExtremes,
  summariseCrossExchangeSpread,
} from 'express-crypto-market-api/analytics';
```

## Security and API keys

This starter, including the analytics routes, uses public market data endpoints and read-only Hyperliquid account lookups, so no API keys or private keys are needed.

If you extend this service with authenticated order placement or account management routes using the Siebly SDKs:
- Apply strict IP whitelists on every exchange API key.
- Grant only the minimum permissions required for the exact capabilities your service uses (for example, disable withdrawal permissions completely).
- On Hyperliquid, use a dedicated API wallet (agent wallet) rather than your main wallet private key, and keep signing keys in environment variables or a secret manager rather than source files.

See [SECURITY.md](./SECURITY.md) for reporting security issues.

## Related repositories

- [harbourlark/fastify-crypto-market-api](https://github.com/harbourlark/fastify-crypto-market-api) - Fastify v5 REST, OpenAPI 3.1, and WebSocket market data API
- [harbourlark/nestjs-crypto-exchange](https://github.com/harbourlark/nestjs-crypto-exchange) - NestJS typed crypto exchange module across 10 exchanges
- [harbourlark/crypto-graphql-api](https://github.com/harbourlark/crypto-graphql-api) - GraphQL Yoga API with live subscriptions across 10 exchanges
- [harbourlark/hyperliquid-api-mcp](https://github.com/harbourlark/hyperliquid-api-mcp) - Model Context Protocol (MCP) server for Hyperliquid
- [harbourlark/crypto-exchange-mcp-server](https://github.com/harbourlark/crypto-exchange-mcp-server) - Multi-exchange MCP server covering all 10 active Siebly SDKs

## Licence

MIT
