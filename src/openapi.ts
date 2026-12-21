import { ALL_EXCHANGES, VALID_CANDLE_INTERVALS } from './types.js';

export function buildOpenApiSpec() {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Express 5 Crypto Market Data API',
      version: '0.1.1',
      description:
        'Typed Express 5 REST and Server-Sent Events (SSE) market data API powered by all 10 active Siebly exchange SDKs. No API keys required.',
    },
    paths: {
      '/health': {
        get: {
          summary: 'Health check, API version, configured exchange count, and cached client count',
          responses: { '200': { description: 'Service is healthy' } },
        },
      },
      '/api/exchanges': {
        get: {
          summary: 'List all 10 supported exchanges and SDK packages',
          responses: { '200': { description: 'Exchange catalogue' } },
        },
      },
      '/api/spreads/{symbol}': {
        get: {
          summary: 'Concurrent cross-exchange spread snapshot across up to 10 exchanges',
          parameters: [
            { name: 'symbol', in: 'path', required: true, schema: { type: 'string', example: 'BTC' } },
            {
              name: 'exchanges',
              in: 'query',
              required: false,
              schema: { type: 'string', example: 'hyperliquid,binance,bybit,okx' },
            },
          ],
          responses: {
            '200': { description: 'Cross-exchange spread snapshot' },
            '400': { description: 'Invalid exchange or symbol' },
          },
        },
      },
      '/api/orderbook/{exchange}/{symbol}': {
        get: {
          summary: 'Normalised L2 order book for any supported exchange',
          parameters: [
            { name: 'exchange', in: 'path', required: true, schema: { type: 'string', enum: [...ALL_EXCHANGES] } },
            { name: 'symbol', in: 'path', required: true, schema: { type: 'string', example: 'ETH' } },
            { name: 'depth', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 } },
          ],
          responses: {
            '200': { description: 'Normalised order book' },
            '400': { description: 'Validation error' },
          },
        },
      },
      '/api/hyperliquid/perps': {
        get: {
          summary: 'Hyperliquid perpetual markets with funding APR, open interest, and 24h volume',
          parameters: [
            { name: 'coins', in: 'query', required: false, schema: { type: 'string', example: 'BTC,ETH,SOL,HYPE' } },
            { name: 'sort', in: 'query', required: false, schema: { type: 'string', enum: ['openInterest', 'funding', 'volume'], default: 'openInterest' } },
            { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 500, default: 20 } },
          ],
          responses: { '200': { description: 'Hyperliquid perp list' } },
        },
      },
      '/api/hyperliquid/candles/{symbol}': {
        get: {
          summary: 'Hyperliquid OHLCV candles',
          parameters: [
            { name: 'symbol', in: 'path', required: true, schema: { type: 'string', example: 'BTC' } },
            { name: 'interval', in: 'query', required: false, schema: { type: 'string', enum: [...VALID_CANDLE_INTERVALS], default: '1h' } },
            { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 500, default: 24 } },
          ],
          responses: { '200': { description: 'OHLCV candles' } },
        },
      },
      '/api/hyperliquid/account/{address}': {
        get: {
          summary: 'Read-only Hyperliquid clearinghouse account summary and positions',
          parameters: [
            { name: 'address', in: 'path', required: true, schema: { type: 'string', pattern: '^0x[a-fA-F0-9]{40}$' } },
          ],
          responses: {
            '200': { description: 'Account summary' },
            '400': { description: 'Invalid Ethereum/Hyperliquid address' },
          },
        },
      },
      '/api/stream/hyperliquid/mids': {
        get: {
          summary: 'Server-Sent Events (SSE) stream of live Hyperliquid WebSocket allMids',
          parameters: [
            { name: 'coins', in: 'query', required: false, schema: { type: 'string', example: 'BTC,ETH,SOL,HYPE' } },
            { name: 'maxEvents', in: 'query', required: false, schema: { type: 'integer', minimum: 0, maximum: 1000, default: 0 } },
          ],
          responses: { '200': { description: 'text/event-stream SSE feed' } },
        },
      },
      '/api/stream/hyperliquid/l2book/{coin}': {
        get: {
          summary: 'Server-Sent Events (SSE) stream of live Hyperliquid WebSocket L2 order book',
          parameters: [
            { name: 'coin', in: 'path', required: true, schema: { type: 'string', example: 'BTC' } },
            { name: 'depth', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 20, default: 5 } },
            { name: 'maxEvents', in: 'query', required: false, schema: { type: 'integer', minimum: 0, maximum: 1000, default: 0 } },
          ],
          responses: { '200': { description: 'text/event-stream SSE feed' } },
        },
      },
    },
  } as const;
}
