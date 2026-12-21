# Security Policy

## Scope

`express-crypto-market-api` queries public crypto exchange market data and read-only Hyperliquid account summaries. It does not require API keys, private keys, or signing credentials out of the box.

## Extending with authenticated routes

If you fork or extend this project to place orders or read private balances via the Siebly exchange SDKs:

1. **Strict IP whitelists**: restrict every exchange API key to the exact static outbound IP addresses of your server.
2. **Minimum permissions**: enable only the scopes your application needs (for example, read-only or spot/perp trading) and never enable withdrawals.
3. **Hyperliquid API wallets**: use a dedicated Hyperliquid agent/API wallet rather than your main wallet private key.
4. **Secrets handling**: store keys in environment variables or a dedicated secrets manager, never commit them to Git, and never log request headers or credentials.

## Reporting a vulnerability

Please open a private security advisory on GitHub or open a minimal issue without disclosing exploit details so we can coordinate a fix promptly.
