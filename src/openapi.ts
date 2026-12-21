import { ALL_EXCHANGES, VALID_CANDLE_INTERVALS } from './types.js';

export function buildOpenApiSpec() {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Express 5 Crypto Market Data API',
      version: '0.2.0',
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
      '/api/analytics/imbalance/{exchange}/{symbol}': {
        get: {
          summary: 'Top-N order book imbalance, mid price, spread in bps, and optional notional VWAP slippage for one exchange',
          tags: ['Analytics'],
          parameters: [
            { name: 'exchange', in: 'path', required: true, schema: { type: 'string', enum: [...ALL_EXCHANGES] } },
            { name: 'symbol', in: 'path', required: true, schema: { type: 'string', example: 'BTC' } },
            { name: 'depth', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 } },
            { name: 'notionalUsd', in: 'query', required: false, schema: { type: 'number', exclusiveMinimum: 0, example: 50000 } },
          ],
          responses: {
            '200': {
              description: 'Order book imbalance metrics',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/OrderBookImbalance' } } },
            },
            '400': { description: 'Validation error', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
          },
        },
      },
      '/api/analytics/spread/{symbol}': {
        get: {
          summary: 'Cross-exchange spread summary: best bid/ask, gross cross-venue spread, median mid, and per-venue deviation across up to 10 exchanges',
          tags: ['Analytics'],
          parameters: [
            { name: 'symbol', in: 'path', required: true, schema: { type: 'string', example: 'BTC' } },
            { name: 'exchanges', in: 'query', required: false, schema: { type: 'string', example: 'hyperliquid,binance,bybit,okx,kraken,htx' } },
            { name: 'timeoutMs', in: 'query', required: false, schema: { type: 'integer', minimum: 500, maximum: 60000 } },
          ],
          responses: {
            '200': {
              description: 'Cross-exchange spread summary',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/CrossExchangeSpreadSummary' } } },
            },
            '400': { description: 'Validation error', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
          },
        },
      },
      '/api/analytics/hyperliquid/funding-extremes': {
        get: {
          summary: 'Top positive and top negative Hyperliquid perpetual funding rates with annualised percentages',
          tags: ['Analytics'],
          parameters: [
            { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 50, default: 5 } },
            { name: 'minVolumeUsd', in: 'query', required: false, schema: { type: 'number', minimum: 0, example: 1000000 } },
          ],
          responses: {
            '200': {
              description: 'Hyperliquid funding extremes',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/HyperliquidFundingExtremes' } } },
            },
            '400': { description: 'Validation error', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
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
    components: {
      schemas: {
        Error: {
          type: 'object',
          properties: {
            error: { type: 'string' },
            issues: {
              type: 'array',
              items: {
                type: 'object',
                properties: { path: { type: 'string' }, message: { type: 'string' } },
              },
            },
          },
          required: ['error'],
        },
        NotionalImpact: {
          type: 'object',
          properties: {
            side: { type: 'string', enum: ['buy', 'sell'] },
            targetNotionalUsd: { type: 'number' },
            filledNotionalUsd: { type: 'number' },
            filledSize: { type: 'number' },
            levelsConsumed: { type: 'integer' },
            vwap: { type: ['number', 'null'] },
            slippageBps: { type: ['number', 'null'] },
            fullyFilled: { type: 'boolean' },
          },
        },
        OrderBookImbalance: {
          type: 'object',
          properties: {
            exchange: { type: 'string', enum: [...ALL_EXCHANGES] },
            market: { type: 'string' },
            symbol: { type: 'string' },
            depth: { type: 'integer' },
            levelsUsed: {
              type: 'object',
              properties: { bids: { type: 'integer' }, asks: { type: 'integer' } },
            },
            bestBid: { type: ['number', 'null'] },
            bestAsk: { type: ['number', 'null'] },
            midPrice: { type: ['number', 'null'] },
            spreadBps: { type: ['number', 'null'] },
            bidVolume: { type: 'number' },
            askVolume: { type: 'number' },
            bidVolumeUsd: { type: 'number' },
            askVolumeUsd: { type: 'number' },
            bidAskRatio: { type: ['number', 'null'] },
            imbalance: { type: ['number', 'null'], minimum: -1, maximum: 1 },
            pressure: { type: 'string', enum: ['bid-heavy', 'ask-heavy', 'balanced', 'unknown'] },
            buyImpact: { oneOf: [{ $ref: '#/components/schemas/NotionalImpact' }, { type: 'null' }] },
            sellImpact: { oneOf: [{ $ref: '#/components/schemas/NotionalImpact' }, { type: 'null' }] },
            timestampMs: { type: 'integer' },
          },
        },
        VenueDeviation: {
          type: 'object',
          properties: {
            exchange: { type: 'string', enum: [...ALL_EXCHANGES] },
            market: { type: 'string' },
            midPrice: { type: 'number' },
            deviationBps: { type: 'number' },
          },
        },
        CrossExchangeSpreadSummary: {
          type: 'object',
          properties: {
            symbol: { type: 'string' },
            bestBidExchange: { type: ['string', 'null'], enum: [...ALL_EXCHANGES, null] },
            bestBidPrice: { type: ['number', 'null'] },
            bestAskExchange: { type: ['string', 'null'], enum: [...ALL_EXCHANGES, null] },
            bestAskPrice: { type: ['number', 'null'] },
            grossCrossVenueSpreadBps: { type: ['number', 'null'] },
            crossed: { type: 'boolean' },
            medianMidPrice: { type: ['number', 'null'] },
            venueDeviations: { type: 'array', items: { $ref: '#/components/schemas/VenueDeviation' } },
            reachableVenueCount: { type: 'integer', minimum: 0, maximum: 10 },
            unreachableVenues: { type: 'array', items: { type: 'string', enum: [...ALL_EXCHANGES] } },
            fetchedAt: { type: 'string', format: 'date-time' },
            errors: {
              type: 'array',
              items: {
                type: 'object',
                properties: { exchange: { type: 'string', enum: [...ALL_EXCHANGES] }, message: { type: 'string' } },
              },
            },
          },
        },
        FundingExtreme: {
          type: 'object',
          properties: {
            rank: { type: 'integer' },
            coin: { type: 'string' },
            fundingRateHourly: { type: 'number' },
            fundingAprPercent: { type: 'number' },
            markPrice: { type: 'number' },
            openInterestUsd: { type: 'number' },
            dayVolumeUsd: { type: 'number' },
          },
        },
        HyperliquidFundingExtremes: {
          type: 'object',
          properties: {
            limit: { type: 'integer' },
            minVolumeUsd: { type: ['number', 'null'] },
            marketsConsidered: { type: 'integer' },
            marketsFilteredOut: { type: 'integer' },
            topPositive: { type: 'array', items: { $ref: '#/components/schemas/FundingExtreme' } },
            topNegative: { type: 'array', items: { $ref: '#/components/schemas/FundingExtreme' } },
          },
        },
      },
    },
  } as const;
}
