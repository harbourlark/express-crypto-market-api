import { round } from './exchanges.js';
import {
  ALL_EXCHANGES,
  type BookLevel,
  type CrossExchangeSpreadSnapshot,
  type ExchangeId,
  type HyperliquidPerp,
  type NormalizedOrderBook,
} from './types.js';
import { ValidationError, validateIntegerRange } from './validation.js';

/** Side of the book a simulated market order would consume. */
export type ImpactSide = 'buy' | 'sell';

export interface OrderBookImbalanceOptions {
  /** Number of top levels on each side to include (default: all supplied levels, capped at 50). */
  readonly depth?: number;
  /** Optional target notional in USD used to estimate VWAP and slippage on each side. */
  readonly notionalUsd?: number;
}

export interface NotionalImpact {
  readonly side: ImpactSide;
  readonly targetNotionalUsd: number;
  readonly filledNotionalUsd: number;
  readonly filledSize: number;
  readonly levelsConsumed: number;
  readonly vwap: number | null;
  /** Slippage of the VWAP versus the mid price in basis points (always reported as a cost, >= 0). */
  readonly slippageBps: number | null;
  readonly fullyFilled: boolean;
}

export interface OrderBookImbalance {
  readonly exchange: ExchangeId;
  readonly market: string;
  readonly symbol: string;
  readonly depth: number;
  readonly levelsUsed: { readonly bids: number; readonly asks: number };
  readonly bestBid: number | null;
  readonly bestAsk: number | null;
  readonly midPrice: number | null;
  readonly spreadBps: number | null;
  /** Top-N bid/ask size in base asset units. */
  readonly bidVolume: number;
  readonly askVolume: number;
  /** Top-N bid/ask value in quote (USD) terms. */
  readonly bidVolumeUsd: number;
  readonly askVolumeUsd: number;
  readonly bidAskRatio: number | null;
  /** (bidVolumeUsd - askVolumeUsd) / (bidVolumeUsd + askVolumeUsd), clamped to [-1, 1]. */
  readonly imbalance: number | null;
  readonly pressure: 'bid-heavy' | 'ask-heavy' | 'balanced' | 'unknown';
  readonly buyImpact: NotionalImpact | null;
  readonly sellImpact: NotionalImpact | null;
  readonly timestampMs: number;
}

export interface VenueDeviation {
  readonly exchange: ExchangeId;
  readonly market: string;
  readonly midPrice: number;
  /** Deviation of this venue's mid price from the median mid price, in basis points. */
  readonly deviationBps: number;
}

export interface CrossExchangeSpreadSummary {
  readonly symbol: string;
  readonly bestBidExchange: ExchangeId | null;
  readonly bestBidPrice: number | null;
  readonly bestAskExchange: ExchangeId | null;
  readonly bestAskPrice: number | null;
  /** (bestBid - bestAsk) / medianMid * 10,000. Positive means the venues are crossed (gross, before costs). */
  readonly grossCrossVenueSpreadBps: number | null;
  readonly crossed: boolean;
  readonly medianMidPrice: number | null;
  readonly venueDeviations: ReadonlyArray<VenueDeviation>;
  readonly reachableVenueCount: number;
  readonly unreachableVenues: ReadonlyArray<ExchangeId>;
  readonly fetchedAt: string;
}

export interface FundingExtremeOptions {
  /** Maximum rows returned per side (default 5, range 1 to 50). */
  readonly limit?: number;
  /** Drop markets whose 24h notional volume is below this USD threshold. */
  readonly minVolumeUsd?: number;
}

export interface FundingExtreme {
  readonly rank: number;
  readonly coin: string;
  readonly fundingRateHourly: number;
  /** Hourly funding rate annualised (x 24 x 365) and expressed as a percentage. */
  readonly fundingAprPercent: number;
  readonly markPrice: number;
  readonly openInterestUsd: number;
  readonly dayVolumeUsd: number;
}

export interface HyperliquidFundingExtremes {
  readonly limit: number;
  readonly minVolumeUsd: number | null;
  readonly marketsConsidered: number;
  readonly marketsFilteredOut: number;
  readonly topPositive: ReadonlyArray<FundingExtreme>;
  readonly topNegative: ReadonlyArray<FundingExtreme>;
}

const DEFAULT_FUNDING_LIMIT = 5;
const MAX_DEPTH = 50;
const BALANCED_THRESHOLD = 0.05;

function validatePositiveFinite(value: number, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new ValidationError(`${field} must be a positive finite number`);
  }
  return value;
}

function validateNonNegativeFinite(value: number, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new ValidationError(`${field} must be a non-negative finite number`);
  }
  return value;
}

function sumSize(levels: ReadonlyArray<BookLevel>): number {
  return levels.reduce((total, level) => total + level.size, 0);
}

function sumNotional(levels: ReadonlyArray<BookLevel>): number {
  return levels.reduce((total, level) => total + level.price * level.size, 0);
}

/**
 * Walks one side of the book until the target notional is filled, returning the VWAP and its
 * slippage versus the mid price. Pure: it only reads the supplied levels.
 */
export function estimateNotionalImpact(
  levels: ReadonlyArray<BookLevel>,
  side: ImpactSide,
  targetNotionalUsd: number,
  midPrice: number | null,
): NotionalImpact {
  validatePositiveFinite(targetNotionalUsd, 'notionalUsd');
  let remainingUsd = targetNotionalUsd;
  let filledNotionalUsd = 0;
  let filledSize = 0;
  let levelsConsumed = 0;

  for (const level of levels) {
    if (remainingUsd <= 0) break;
    const levelNotional = level.price * level.size;
    if (levelNotional <= 0) continue;
    const takeNotional = Math.min(levelNotional, remainingUsd);
    filledNotionalUsd += takeNotional;
    filledSize += takeNotional / level.price;
    remainingUsd -= takeNotional;
    levelsConsumed += 1;
  }

  const vwap = filledSize > 0 ? filledNotionalUsd / filledSize : null;
  let slippageBps: number | null = null;
  if (vwap !== null && midPrice !== null && midPrice > 0) {
    const raw = side === 'buy' ? (vwap - midPrice) / midPrice : (midPrice - vwap) / midPrice;
    slippageBps = round(Math.max(raw, 0) * 10_000, 3);
  }

  return {
    side,
    targetNotionalUsd,
    filledNotionalUsd: round(filledNotionalUsd, 2),
    filledSize: round(filledSize, 8),
    levelsConsumed,
    vwap: vwap !== null ? round(vwap, 6) : null,
    slippageBps,
    fullyFilled: remainingUsd <= 1e-9,
  };
}

/**
 * Computes top-N order book imbalance metrics for a normalised book fetched through the Siebly SDKs.
 * Pure and zero-network.
 */
export function computeOrderBookImbalance(
  book: Pick<NormalizedOrderBook, 'exchange' | 'market' | 'symbol' | 'bids' | 'asks' | 'timestampMs'>,
  options: OrderBookImbalanceOptions = {},
): OrderBookImbalance {
  const depth =
    options.depth !== undefined
      ? validateIntegerRange(options.depth, 1, MAX_DEPTH, 'depth')
      : Math.min(Math.max(book.bids.length, book.asks.length, 1), MAX_DEPTH);
  const notionalUsd =
    options.notionalUsd !== undefined ? validatePositiveFinite(options.notionalUsd, 'notionalUsd') : undefined;

  const bids = book.bids.slice(0, depth);
  const asks = book.asks.slice(0, depth);
  const bestBid = bids[0]?.price ?? null;
  const bestAsk = asks[0]?.price ?? null;
  const midPrice = bestBid !== null && bestAsk !== null ? (bestBid + bestAsk) / 2 : null;
  const spreadBps =
    midPrice !== null && bestBid !== null && bestAsk !== null && midPrice > 0
      ? round(((bestAsk - bestBid) / midPrice) * 10_000, 3)
      : null;

  const bidVolume = sumSize(bids);
  const askVolume = sumSize(asks);
  const bidVolumeUsd = sumNotional(bids);
  const askVolumeUsd = sumNotional(asks);
  const totalUsd = bidVolumeUsd + askVolumeUsd;
  const imbalance = totalUsd > 0 ? Math.min(1, Math.max(-1, (bidVolumeUsd - askVolumeUsd) / totalUsd)) : null;

  let pressure: OrderBookImbalance['pressure'] = 'unknown';
  if (imbalance !== null) {
    if (imbalance > BALANCED_THRESHOLD) pressure = 'bid-heavy';
    else if (imbalance < -BALANCED_THRESHOLD) pressure = 'ask-heavy';
    else pressure = 'balanced';
  }

  return {
    exchange: book.exchange,
    market: book.market,
    symbol: book.symbol,
    depth,
    levelsUsed: { bids: bids.length, asks: asks.length },
    bestBid,
    bestAsk,
    midPrice: midPrice !== null ? round(midPrice, 6) : null,
    spreadBps,
    bidVolume: round(bidVolume, 8),
    askVolume: round(askVolume, 8),
    bidVolumeUsd: round(bidVolumeUsd, 2),
    askVolumeUsd: round(askVolumeUsd, 2),
    bidAskRatio: askVolumeUsd > 0 ? round(bidVolumeUsd / askVolumeUsd, 4) : null,
    imbalance: imbalance !== null ? round(imbalance, 4) : null,
    pressure,
    buyImpact:
      notionalUsd !== undefined ? estimateNotionalImpact(asks, 'buy', notionalUsd, midPrice) : null,
    sellImpact:
      notionalUsd !== undefined ? estimateNotionalImpact(bids, 'sell', notionalUsd, midPrice) : null,
    timestampMs: book.timestampMs,
  };
}

export function median(values: ReadonlyArray<number>): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const upper = sorted[mid];
  if (upper === undefined) return null;
  if (sorted.length % 2 === 1) return upper;
  const lower = sorted[mid - 1];
  return lower === undefined ? upper : (lower + upper) / 2;
}

/**
 * Summarises a cross-exchange spread snapshot: best bid/ask across venues, gross cross-venue spread,
 * median mid price, per-venue deviation from the median, and reachable venue count. Pure and zero-network.
 */
export function summariseCrossExchangeSpread(
  snapshot: CrossExchangeSpreadSnapshot,
): CrossExchangeSpreadSummary {
  const tickers = snapshot.tickers.filter(
    (ticker) => Number.isFinite(ticker.midPrice) && ticker.midPrice > 0,
  );
  const medianMid = median(tickers.map((ticker) => ticker.midPrice));

  let bestBidExchange: ExchangeId | null = null;
  let bestBidPrice: number | null = null;
  let bestAskExchange: ExchangeId | null = null;
  let bestAskPrice: number | null = null;
  for (const ticker of tickers) {
    if (ticker.bestBid > 0 && (bestBidPrice === null || ticker.bestBid > bestBidPrice)) {
      bestBidPrice = ticker.bestBid;
      bestBidExchange = ticker.exchange;
    }
    if (ticker.bestAsk > 0 && (bestAskPrice === null || ticker.bestAsk < bestAskPrice)) {
      bestAskPrice = ticker.bestAsk;
      bestAskExchange = ticker.exchange;
    }
  }

  const grossCrossVenueSpreadBps =
    bestBidPrice !== null && bestAskPrice !== null && medianMid !== null && medianMid > 0
      ? round(((bestBidPrice - bestAskPrice) / medianMid) * 10_000, 3)
      : null;

  const venueDeviations: VenueDeviation[] = tickers
    .map((ticker) => ({
      exchange: ticker.exchange,
      market: ticker.market,
      midPrice: ticker.midPrice,
      deviationBps:
        medianMid !== null && medianMid > 0
          ? round(((ticker.midPrice - medianMid) / medianMid) * 10_000, 3)
          : 0,
    }))
    .sort((a, b) => b.deviationBps - a.deviationBps);

  const reachable = new Set<ExchangeId>(tickers.map((ticker) => ticker.exchange));
  const unreachableVenues = ALL_EXCHANGES.filter(
    (exchange) =>
      !reachable.has(exchange) &&
      (snapshot.errors.some((failure) => failure.exchange === exchange) ||
        snapshot.tickers.some((ticker) => ticker.exchange === exchange)),
  );

  return {
    symbol: snapshot.symbol,
    bestBidExchange,
    bestBidPrice,
    bestAskExchange,
    bestAskPrice,
    grossCrossVenueSpreadBps,
    crossed: grossCrossVenueSpreadBps !== null && grossCrossVenueSpreadBps > 0,
    medianMidPrice: medianMid !== null ? round(medianMid, 6) : null,
    venueDeviations,
    reachableVenueCount: reachable.size,
    unreachableVenues,
    fetchedAt: snapshot.fetchedAt,
  };
}

function toFundingExtreme(perp: HyperliquidPerp, index: number): FundingExtreme {
  return {
    rank: index + 1,
    coin: perp.coin,
    fundingRateHourly: perp.fundingRateHourly,
    fundingAprPercent: perp.fundingAprPercent,
    markPrice: perp.markPrice,
    openInterestUsd: perp.openInterestUsd,
    dayVolumeUsd: perp.dayVolumeUsd,
  };
}

/**
 * Ranks Hyperliquid perpetual funding snapshots into the highest positive and lowest negative funding
 * rates, with annualised percentages and an optional minimum 24h volume filter. Pure and zero-network.
 */
export function rankHyperliquidFundingExtremes(
  perps: ReadonlyArray<HyperliquidPerp>,
  options: FundingExtremeOptions = {},
): HyperliquidFundingExtremes {
  const limit =
    options.limit !== undefined
      ? validateIntegerRange(options.limit, 1, 50, 'limit')
      : DEFAULT_FUNDING_LIMIT;
  const minVolumeUsd =
    options.minVolumeUsd !== undefined
      ? validateNonNegativeFinite(options.minVolumeUsd, 'minVolumeUsd')
      : undefined;

  const valid = perps.filter((perp) => Number.isFinite(perp.fundingRateHourly));
  const considered = valid.filter(
    (perp) => minVolumeUsd === undefined || perp.dayVolumeUsd >= minVolumeUsd,
  );

  const topPositive = considered
    .filter((perp) => perp.fundingRateHourly > 0)
    .sort((a, b) => b.fundingRateHourly - a.fundingRateHourly || a.coin.localeCompare(b.coin))
    .slice(0, limit)
    .map(toFundingExtreme);

  const topNegative = considered
    .filter((perp) => perp.fundingRateHourly < 0)
    .sort((a, b) => a.fundingRateHourly - b.fundingRateHourly || a.coin.localeCompare(b.coin))
    .slice(0, limit)
    .map(toFundingExtreme);

  return {
    limit,
    minVolumeUsd: minVolumeUsd ?? null,
    marketsConsidered: considered.length,
    marketsFilteredOut: valid.length - considered.length,
    topPositive,
    topNegative,
  };
}
