import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeOrderBookImbalance,
  estimateNotionalImpact,
  median,
  rankHyperliquidFundingExtremes,
  summariseCrossExchangeSpread,
  ValidationError,
} from '../dist/index.js';
import * as analyticsSubpath from 'express-crypto-market-api/analytics';

const book = {
  exchange: 'hyperliquid',
  market: 'BTC-PERP',
  symbol: 'BTC',
  bids: [
    { price: 99, size: 2 },
    { price: 98, size: 3 },
    { price: 97, size: 5 },
  ],
  asks: [
    { price: 101, size: 1 },
    { price: 102, size: 1 },
    { price: 103, size: 2 },
  ],
  timestampMs: 1_700_000_000_000,
};

test('subpath export ./analytics exposes the pure analytics functions', () => {
  assert.equal(typeof analyticsSubpath.computeOrderBookImbalance, 'function');
  assert.equal(typeof analyticsSubpath.summariseCrossExchangeSpread, 'function');
  assert.equal(typeof analyticsSubpath.rankHyperliquidFundingExtremes, 'function');
});

test('computeOrderBookImbalance reports top-N volumes, mid, spread, ratio, and imbalance', () => {
  const result = computeOrderBookImbalance(book, { depth: 2 });
  assert.equal(result.depth, 2);
  assert.deepEqual(result.levelsUsed, { bids: 2, asks: 2 });
  assert.equal(result.bestBid, 99);
  assert.equal(result.bestAsk, 101);
  assert.equal(result.midPrice, 100);
  assert.equal(result.spreadBps, 200);
  assert.equal(result.bidVolume, 5);
  assert.equal(result.askVolume, 2);
  assert.equal(result.bidVolumeUsd, 99 * 2 + 98 * 3);
  assert.equal(result.askVolumeUsd, 101 + 102);
  const bidUsd = 99 * 2 + 98 * 3;
  const askUsd = 203;
  assert.equal(result.bidAskRatio, Math.round((bidUsd / askUsd) * 10_000) / 10_000);
  const expectedImbalance = (bidUsd - askUsd) / (bidUsd + askUsd);
  assert.equal(result.imbalance, Math.round(expectedImbalance * 10_000) / 10_000);
  assert.ok(result.imbalance >= -1 && result.imbalance <= 1);
  assert.equal(result.pressure, 'bid-heavy');
  assert.equal(result.buyImpact, null);
  assert.equal(result.sellImpact, null);
});

test('computeOrderBookImbalance clamps imbalance to [-1, 1] and handles one-sided books', () => {
  const bidOnly = computeOrderBookImbalance({ ...book, asks: [] });
  assert.equal(bidOnly.imbalance, 1);
  assert.equal(bidOnly.midPrice, null);
  assert.equal(bidOnly.spreadBps, null);
  assert.equal(bidOnly.bidAskRatio, null);

  const askOnly = computeOrderBookImbalance({ ...book, bids: [] });
  assert.equal(askOnly.imbalance, -1);
  assert.equal(askOnly.pressure, 'ask-heavy');

  const empty = computeOrderBookImbalance({ ...book, bids: [], asks: [] });
  assert.equal(empty.imbalance, null);
  assert.equal(empty.pressure, 'unknown');

  const balanced = computeOrderBookImbalance({
    ...book,
    bids: [{ price: 100, size: 1 }],
    asks: [{ price: 100, size: 1 }],
  });
  assert.equal(balanced.imbalance, 0);
  assert.equal(balanced.pressure, 'balanced');
});

test('computeOrderBookImbalance estimates VWAP and slippage for a target notional', () => {
  const result = computeOrderBookImbalance(book, { depth: 3, notionalUsd: 150 });
  assert.ok(result.buyImpact);
  assert.ok(result.sellImpact);
  // Buy consumes asks: 101 x 1 = 101 USD, then 49 USD of the 102 level.
  assert.equal(result.buyImpact.side, 'buy');
  assert.equal(result.buyImpact.fullyFilled, true);
  assert.equal(result.buyImpact.levelsConsumed, 2);
  const buySize = 1 + 49 / 102;
  assert.ok(Math.abs(result.buyImpact.vwap - 150 / buySize) < 1e-5);
  assert.ok(result.buyImpact.slippageBps > 0);

  // Sell consumes bids: 99 x 2 = 198 USD covers the 150 USD target on the first level.
  assert.equal(result.sellImpact.levelsConsumed, 1);
  assert.equal(result.sellImpact.vwap, 99);
  assert.equal(result.sellImpact.slippageBps, 100);
});

test('estimateNotionalImpact flags partial fills when depth is insufficient', () => {
  const impact = estimateNotionalImpact(book.asks, 'buy', 1_000_000, 100);
  assert.equal(impact.fullyFilled, false);
  assert.equal(impact.filledNotionalUsd, 101 + 102 + 206);
  assert.equal(impact.levelsConsumed, 3);
});

test('computeOrderBookImbalance rejects invalid depth and notional values', () => {
  assert.throws(() => computeOrderBookImbalance(book, { depth: 0 }), ValidationError);
  assert.throws(() => computeOrderBookImbalance(book, { depth: 51 }), ValidationError);
  assert.throws(() => computeOrderBookImbalance(book, { depth: 2.5 }), ValidationError);
  assert.throws(() => computeOrderBookImbalance(book, { notionalUsd: 0 }), ValidationError);
  assert.throws(() => computeOrderBookImbalance(book, { notionalUsd: -5 }), ValidationError);
  assert.throws(() => computeOrderBookImbalance(book, { notionalUsd: Number.NaN }), ValidationError);
});

function ticker(exchange, market, bestBid, bestAsk) {
  const midPrice = (bestBid + bestAsk) / 2;
  return { exchange, market, symbol: 'BTC', bestBid, bestAsk, midPrice, spreadBps: 0, latencyMs: 1 };
}

test('median handles odd, even, and empty inputs', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([]), null);
});

test('summariseCrossExchangeSpread computes best bid/ask, gross spread, median, and deviations', () => {
  const snapshot = {
    symbol: 'BTC',
    tickers: [
      ticker('binance', 'BTCUSDT', 99.9, 100.1),
      ticker('hyperliquid', 'BTC-PERP', 100.4, 100.6),
      ticker('kraken', 'XBTUSD', 100.2, 100.3),
      ticker('htx', 'BTCUSDT', 99.7, 99.95),
    ],
    errors: [{ exchange: 'coinbase', message: 'timed out' }],
    bestBidExchange: 'hyperliquid',
    bestBidPrice: 100.4,
    bestAskExchange: 'htx',
    bestAskPrice: 99.95,
    crossExchangeSpreadBps: null,
    fetchedAt: '2026-12-21T00:00:00.000Z',
  };
  const summary = summariseCrossExchangeSpread(snapshot);
  assert.equal(summary.bestBidExchange, 'hyperliquid');
  assert.equal(summary.bestBidPrice, 100.4);
  assert.equal(summary.bestAskExchange, 'htx');
  assert.equal(summary.bestAskPrice, 99.95);
  // Median of mids 100, 100.5, 100.25, 99.825 -> (100 + 100.25) / 2 = 100.125
  assert.equal(summary.medianMidPrice, 100.125);
  const expectedGross = Math.round(((100.4 - 99.95) / 100.125) * 10_000 * 1000) / 1000;
  assert.equal(summary.grossCrossVenueSpreadBps, expectedGross);
  assert.equal(summary.crossed, true);
  assert.equal(summary.reachableVenueCount, 4);
  assert.deepEqual(summary.unreachableVenues, ['coinbase']);
  assert.equal(summary.venueDeviations.length, 4);
  assert.equal(summary.venueDeviations[0].exchange, 'hyperliquid');
  assert.equal(summary.venueDeviations.at(-1).exchange, 'htx');
  for (let i = 1; i < summary.venueDeviations.length; i += 1) {
    assert.ok(summary.venueDeviations[i - 1].deviationBps >= summary.venueDeviations[i].deviationBps);
  }
});

test('summariseCrossExchangeSpread reports a negative gross spread when venues are not crossed', () => {
  const snapshot = {
    symbol: 'ETH',
    tickers: [ticker('binance', 'ETHUSDT', 99, 101), ticker('okx', 'ETH-USDT', 99.5, 100.5)],
    errors: [],
    bestBidExchange: null,
    bestBidPrice: null,
    bestAskExchange: null,
    bestAskPrice: null,
    crossExchangeSpreadBps: null,
    fetchedAt: '2026-12-21T00:00:00.000Z',
  };
  const summary = summariseCrossExchangeSpread(snapshot);
  assert.equal(summary.bestBidPrice, 99.5);
  assert.equal(summary.bestAskPrice, 100.5);
  assert.ok(summary.grossCrossVenueSpreadBps < 0);
  assert.equal(summary.crossed, false);
});

test('summariseCrossExchangeSpread handles an empty snapshot', () => {
  const summary = summariseCrossExchangeSpread({
    symbol: 'BTC',
    tickers: [],
    errors: [],
    bestBidExchange: null,
    bestBidPrice: null,
    bestAskExchange: null,
    bestAskPrice: null,
    crossExchangeSpreadBps: null,
    fetchedAt: '2026-12-21T00:00:00.000Z',
  });
  assert.equal(summary.reachableVenueCount, 0);
  assert.equal(summary.medianMidPrice, null);
  assert.equal(summary.grossCrossVenueSpreadBps, null);
  assert.equal(summary.crossed, false);
  assert.deepEqual(summary.venueDeviations, []);
});

function perp(coin, fundingRateHourly, dayVolumeUsd) {
  return {
    coin,
    markPrice: 1,
    oraclePrice: 1,
    fundingRateHourly,
    fundingAprPercent: Math.round(fundingRateHourly * 24 * 365 * 100 * 10_000) / 10_000,
    openInterestUsd: 1000,
    dayVolumeUsd,
  };
}

const perps = [
  perp('AAA', 0.0001, 5_000_000),
  perp('BBB', 0.0005, 100_000),
  perp('CCC', -0.0002, 2_000_000),
  perp('DDD', -0.0009, 50_000),
  perp('EEE', 0.0003, 9_000_000),
  perp('FFF', 0, 9_000_000),
  perp('GGG', 0.0002, 3_000_000),
];

test('rankHyperliquidFundingExtremes ranks top positive and top negative funding with annualised values', () => {
  const result = rankHyperliquidFundingExtremes(perps, { limit: 2 });
  assert.equal(result.limit, 2);
  assert.equal(result.minVolumeUsd, null);
  assert.equal(result.marketsConsidered, 7);
  assert.equal(result.marketsFilteredOut, 0);
  assert.deepEqual(result.topPositive.map((row) => row.coin), ['BBB', 'EEE']);
  assert.deepEqual(result.topPositive.map((row) => row.rank), [1, 2]);
  assert.deepEqual(result.topNegative.map((row) => row.coin), ['DDD', 'CCC']);
  assert.equal(result.topPositive[0].fundingAprPercent, Math.round(0.0005 * 24 * 365 * 100 * 10_000) / 10_000);
  assert.ok(result.topNegative.every((row) => row.fundingRateHourly < 0));
});

test('rankHyperliquidFundingExtremes applies the minVolumeUsd filter and defaults', () => {
  const result = rankHyperliquidFundingExtremes(perps, { minVolumeUsd: 1_000_000 });
  assert.equal(result.limit, 5);
  assert.equal(result.minVolumeUsd, 1_000_000);
  assert.equal(result.marketsConsidered, 5);
  assert.equal(result.marketsFilteredOut, 2);
  assert.deepEqual(result.topPositive.map((row) => row.coin), ['EEE', 'GGG', 'AAA']);
  assert.deepEqual(result.topNegative.map((row) => row.coin), ['CCC']);
});

test('rankHyperliquidFundingExtremes rejects invalid options', () => {
  assert.throws(() => rankHyperliquidFundingExtremes(perps, { limit: 0 }), ValidationError);
  assert.throws(() => rankHyperliquidFundingExtremes(perps, { limit: 51 }), ValidationError);
  assert.throws(() => rankHyperliquidFundingExtremes(perps, { minVolumeUsd: -1 }), ValidationError);
});
