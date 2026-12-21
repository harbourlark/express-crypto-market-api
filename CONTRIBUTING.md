# Contributing

Contributions are welcome.

## Development workflow

1. Install dependencies with `npm install`.
2. Run static type checks with `npm run typecheck`.
3. Build with `npm run build`.
4. Verify live mainnet behaviour (no API keys required) with `npm run smoke`.

## Guidelines

- Keep TypeScript strict (`strict: true`, `noUncheckedIndexedAccess: true`) and avoid `any` casts.
- Use the official Siebly exchange SDKs for all exchange requests rather than hardcoding exchange REST or WebSocket URLs.
- Keep all 10 active exchanges (`hyperliquid`, `binance`, `bybit`, `okx`, `bitget`, `kucoin`, `gateio`, `coinbase`, `kraken`, `htx`) represented in multi-exchange paths.
