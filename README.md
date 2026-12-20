# express-crypto-market-api

Typed **Express 5** REST, OpenAPI 3.1, and Server-Sent Events (SSE) market data API for Hyperliquid perpetuals and 10 crypto exchanges in strict TypeScript. Runs directly against live mainnet feeds with zero API keys required.

## What it demonstrates

- **Express 5 native async error handling**: async route handlers forward rejected promises straight to a central typed error middleware without wrapper helpers.
- **Zod request validation**: path and query parameters are validated cleanly with structured 400 responses.
- **OpenAPI 3.1 specification**: served live at `GET /openapi.json`.
- **Server-Sent Events (SSE) over live WebSockets**: bridges `@siebly/hyperliquid-api` `WebsocketClient` (`allMids` and `l2Book`) into HTTP `text/event-stream` feeds with automatic WebSocket teardown on client disconnect.
- **Concurrent 10-exchange spread fan-out**: queries all 10 active Siebly exchange SDKs in parallel using `Promise.allSettled` so a single venue timeout never fails the entire response.

## Supported exchanges (10 active Siebly SDKs)

| Exchange | SDK package | Market format | GitHub |
| --- | --- | --- | --- |
| Hyperliquid | `@siebly/hyperliquid-api` | `BTC-PERP` | [sieblyio/hyperliquid-api](https://github.com/sieblyio/hyperliquid-api) |
| Binance | `binance` | `BTCUSDT` | [sieblyio/binance](https://github.com/sieblyio/binance) |
| Bybit | `bybit-api` | `BTCUSDT` | [sieblyio/bybit-api](https://github.com/sieblyio/bybit-api) |
| OKX | `okx-api` | `BTC-USDT` | [sieblyio/okx-api](https://github.com/sieblyio/okx-api) |
| Bitget | `bitget-api` | `BTCUSDT` | [sieblyio/bitget-api](https://github.com/sieblyio/bitget-api) |
| KuCoin | `kucoin-api` | `BTC-USDT` | [sieblyio/kucoin-api](https://github.com/sieblyio/kucoin-api) |
| Gate.io | `gateio-api` | `BTC_USDT` | [sieblyio/gateio-api](https://github.com/sieblyio/gateio-api) |
| Coinbase | `coinbase-api` | `BTC-USD` | [sieblyio/coinbase-api](https://github.com/sieblyio/coinbase-api) |
| Kraken | `@siebly/kraken-api` | `XBTUSD` | [sieblyio/kraken-api](https://github.com/sieblyio/kraken-api) |
| HTX | `@siebly/htx-api` | `btcusdt` | [sieblyio/htx-api](https://github.com/sieblyio/htx-api) |

SDK documentation lives at [docs.siebly.com](https://docs.siebly.com/) and [docs.siebly.com/hyperliquid/](https://docs.siebly.com/hyperliquid/), with ecosystem overview pages on [siebly.io](https://siebly.io) and [siebly.com](https://siebly.com).

## Quick start

```bash
npm install
npm run build
npm start
```

Run the 9-check live mainnet smoke test (REST + Zod validation + live Hyperliquid SSE streams, no API keys needed):

```bash
npm run smoke
```

## Endpoints

- `GET /health` - service health and configured exchange count
- `GET /openapi.json` - OpenAPI 3.1.0 specification
- `GET /api/exchanges` - list of all 10 supported exchanges and SDK packages
- `GET /api/spreads/:symbol?exchanges=hyperliquid,binance,okx` - concurrent cross-exchange spread snapshot
- `GET /api/orderbook/:exchange/:symbol?depth=10` - normalised L2 order book
- `GET /api/hyperliquid/perps?coins=BTC,ETH,SOL,HYPE&sort=openInterest&limit=20` - Hyperliquid perp mark prices, annualised funding APR, open interest, and 24h volume
- `GET /api/hyperliquid/candles/:symbol?interval=1h&limit=24` - Hyperliquid OHLCV candles
- `GET /api/hyperliquid/account/:address` - read-only Hyperliquid clearinghouse summary and open positions
- `GET /api/stream/hyperliquid/mids?coins=BTC,ETH,SOL,HYPE` - live SSE stream of Hyperliquid mid prices
- `GET /api/stream/hyperliquid/l2book/:coin?depth=5` - live SSE stream of Hyperliquid L2 order book updates

## Security notes for private endpoints

This repository uses only public, read-only endpoints and requires no credentials. If you extend it with authenticated routes:

- Keep exchange API keys and secrets strictly server-side in environment variables or a secret manager; never expose them in browser bundles or client responses.
- Enable strict IP whitelists on every exchange API key and grant only the minimum permissions required for your workload.
- For Hyperliquid authenticated actions, use a dedicated API/agent wallet with scoped permissions rather than your primary wallet key.

## License

MIT
