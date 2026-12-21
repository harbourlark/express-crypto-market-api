import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import { z, ZodError } from 'zod';
import {
  computeOrderBookImbalance,
  rankHyperliquidFundingExtremes,
  summariseCrossExchangeSpread,
} from './analytics.js';
import { publicClientCacheSize } from './clients.js';
import {
  EXCHANGE_INFOS,
  fetchCrossExchangeSpread,
  fetchHyperliquidAccount,
  fetchHyperliquidCandles,
  fetchHyperliquidPerps,
  fetchOrderBook,
  isCandleInterval,
} from './exchanges.js';
import { buildOpenApiSpec } from './openapi.js';
import { streamHyperliquidL2BookSse, streamHyperliquidMidsSse } from './sse.js';
import { ALL_EXCHANGES } from './types.js';
import {
  ValidationError,
  parseCsvExchanges,
  validateCoins,
  validateSymbol,
} from './validation.js';

export const APP_VERSION = '0.2.0';

export interface CreateAppOptions {
  readonly cors?: boolean;
}

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const symbolParamSchema = z.object({
  symbol: z.string().trim().min(1).max(24),
});

const spreadsQuerySchema = z.object({
  exchanges: z.string().optional(),
  timeoutMs: z.coerce.number().int().min(500).max(60_000).optional(),
});

const orderbookParamsSchema = z.object({
  exchange: z.enum(ALL_EXCHANGES),
  symbol: z.string().trim().min(1).max(24),
});

const orderbookQuerySchema = z.object({
  depth: z.coerce.number().int().min(1).max(50).default(10),
});

const perpsQuerySchema = z.object({
  coins: z.string().optional(),
  sort: z.enum(['openInterest', 'funding', 'volume']).default('openInterest'),
  limit: z.coerce.number().int().min(1).max(500).default(20),
});

const candlesQuerySchema = z.object({
  interval: z.string().default('1h').refine(isCandleInterval, {
    message: 'Invalid Hyperliquid candle interval',
  }),
  limit: z.coerce.number().int().min(1).max(500).default(24),
});

const imbalanceQuerySchema = z.object({
  depth: z.coerce.number().int().min(1).max(50).default(10),
  notionalUsd: z.coerce.number().positive().finite().max(1_000_000_000).optional(),
});

const analyticsSpreadQuerySchema = z.object({
  exchanges: z.string().optional(),
  timeoutMs: z.coerce.number().int().min(500).max(60_000).optional(),
});

const fundingExtremesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(5),
  minVolumeUsd: z.coerce.number().nonnegative().finite().optional(),
});

const addressParamsSchema = z.object({
  address: z
    .string()
    .trim()
    .regex(/^0x[a-fA-F0-9]{40}$/, 'Address must be a 42-character 0x hex string'),
});

const midsStreamQuerySchema = z.object({
  coins: z.string().default('BTC,ETH,SOL,HYPE'),
  maxEvents: z.coerce.number().int().min(0).max(1000).default(0),
});

const l2BookStreamParamsSchema = z.object({
  coin: z.string().trim().min(1).max(24),
});

const l2BookStreamQuerySchema = z.object({
  depth: z.coerce.number().int().min(1).max(20).default(5),
  maxEvents: z.coerce.number().int().min(0).max(1000).default(0),
});

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());

  if (options.cors) {
    app.use((req: Request, res: Response, next: NextFunction) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
    });
  }

  const openApiSpec = buildOpenApiSpec();

  app.get('/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      version: APP_VERSION,
      framework: 'express@5',
      exchangesConfigured: EXCHANGE_INFOS.length,
      cachedClients: publicClientCacheSize(),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/openapi.json', (_req: Request, res: Response) => {
    res.json(openApiSpec);
  });

  app.get('/api/exchanges', (_req: Request, res: Response) => {
    res.json({
      count: EXCHANGE_INFOS.length,
      exchanges: EXCHANGE_INFOS,
    });
  });

  // Express 5 forwards rejected promises from async handlers straight to error middleware.
  app.get('/api/spreads/:symbol', async (req: Request, res: Response) => {
    const { symbol } = symbolParamSchema.parse(req.params);
    const { exchanges: rawExchanges, timeoutMs } = spreadsQuerySchema.parse(req.query);
    const exchanges = parseCsvExchanges(rawExchanges);
    const snapshot = await fetchCrossExchangeSpread(symbol, { exchanges, timeoutMs });
    res.json(snapshot);
  });

  app.get('/api/orderbook/:exchange/:symbol', async (req: Request, res: Response) => {
    const { exchange, symbol } = orderbookParamsSchema.parse(req.params);
    const { depth } = orderbookQuerySchema.parse(req.query);
    const book = await fetchOrderBook(exchange, symbol, depth);
    res.json(book);
  });

  app.get('/api/hyperliquid/perps', async (req: Request, res: Response) => {
    const { coins, sort, limit } = perpsQuerySchema.parse(req.query);
    const rawList = coins
      ? coins
          .split(',')
          .map((c) => c.trim())
          .filter((c) => c.length > 0)
      : undefined;
    const coinList = rawList && rawList.length > 0 ? validateCoins(rawList, 'coins') : undefined;
    const perps = await fetchHyperliquidPerps({ coins: coinList, sort, limit });
    res.json({
      count: perps.length,
      sort,
      perps,
    });
  });

  app.get('/api/hyperliquid/candles/:symbol', async (req: Request, res: Response) => {
    const { symbol } = symbolParamSchema.parse(req.params);
    const { interval, limit } = candlesQuerySchema.parse(req.query);
    const validatedSymbol = validateSymbol(symbol, 'symbol');
    const candles = await fetchHyperliquidCandles(validatedSymbol, interval, limit);
    res.json({
      symbol: validatedSymbol,
      interval,
      count: candles.length,
      candles,
    });
  });

  app.get('/api/hyperliquid/account/:address', async (req: Request, res: Response) => {
    const { address } = addressParamsSchema.parse(req.params);
    const account = await fetchHyperliquidAccount(address);
    res.json(account);
  });

  // Pure analytics routes: Siebly SDK fetches feed zero-network functions in src/analytics.ts.
  app.get('/api/analytics/imbalance/:exchange/:symbol', async (req: Request, res: Response) => {
    const { exchange, symbol } = orderbookParamsSchema.parse(req.params);
    const { depth, notionalUsd } = imbalanceQuerySchema.parse(req.query);
    const book = await fetchOrderBook(exchange, symbol, depth);
    res.json(computeOrderBookImbalance(book, { depth, notionalUsd }));
  });

  app.get('/api/analytics/spread/:symbol', async (req: Request, res: Response) => {
    const { symbol } = symbolParamSchema.parse(req.params);
    const { exchanges: rawExchanges, timeoutMs } = analyticsSpreadQuerySchema.parse(req.query);
    const exchanges = parseCsvExchanges(rawExchanges);
    const snapshot = await fetchCrossExchangeSpread(symbol, { exchanges, timeoutMs });
    res.json({
      ...summariseCrossExchangeSpread(snapshot),
      errors: snapshot.errors,
    });
  });

  app.get('/api/analytics/hyperliquid/funding-extremes', async (req: Request, res: Response) => {
    const { limit, minVolumeUsd } = fundingExtremesQuerySchema.parse(req.query);
    const perps = await fetchHyperliquidPerps();
    res.json(rankHyperliquidFundingExtremes(perps, { limit, minVolumeUsd }));
  });

  app.get('/api/stream/hyperliquid/mids', (req: Request, res: Response) => {
    const { coins, maxEvents } = midsStreamQuerySchema.parse(req.query);
    const rawCoins = coins
      .split(',')
      .map((c) => c.trim())
      .filter((c) => c.length > 0);
    const validatedCoins =
      rawCoins.length > 0 ? validateCoins(rawCoins, 'coins') : ['BTC', 'ETH', 'SOL', 'HYPE'];
    streamHyperliquidMidsSse(req, res, {
      coins: validatedCoins,
      maxEvents,
    });
  });

  app.get('/api/stream/hyperliquid/l2book/:coin', (req: Request, res: Response) => {
    const { coin } = l2BookStreamParamsSchema.parse(req.params);
    const { depth, maxEvents } = l2BookStreamQuerySchema.parse(req.query);
    const validatedCoin = validateSymbol(coin, 'coin');
    streamHyperliquidL2BookSse(req, res, { coin: validatedCoin, depth, maxEvents });
  });

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: 'Not found' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      res.status(400).json({
        error: 'Validation error',
        issues: err.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
      return;
    }

    if (err instanceof ValidationError) {
      res.status(400).json({ error: err.message });
      return;
    }

    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }

    const message = err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({ error: message });
  });

  return app;
}
