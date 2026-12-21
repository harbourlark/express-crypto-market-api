import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  APP_VERSION,
  ValidationError,
  clearClientCache,
  createApp,
  fetchCrossExchangeSpread,
  fetchHyperliquidAccount,
  fetchHyperliquidCandles,
  fetchOrderBook,
  ALL_EXCHANGES,
  publicClientCacheSize,
  type Candle,
  type CrossExchangeSpreadSnapshot,
  type HyperliquidAccount,
  type HyperliquidPerp,
  type CrossExchangeSpreadSummary,
  type HyperliquidFundingExtremes,
  type L2BookStreamEvent,
  type OrderBookImbalance,
  type MidPriceEvent,
  type NormalizedOrderBook,
} from './index.js';

async function getJson<T>(url: string, init?: RequestInit): Promise<{ status: number; headers: Headers; body: T }> {
  const res = await fetch(url, init);
  const body = (await res.json()) as T;
  return { status: res.status, headers: res.headers, body };
}

async function readFirstSseData<T>(url: string): Promise<T> {
  const res = await fetch(url);
  assert.equal(res.status, 200, `Expected 200 for SSE ${url}, got ${res.status}`);
  assert.ok(res.headers.get('content-type')?.includes('text/event-stream'));
  assert.ok(res.body, 'SSE response body missing');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() ?? '';
      for (const block of blocks) {
        const dataLine = block
          .split('\n')
          .find((line) => line.startsWith('data: '));
        if (dataLine) {
          return JSON.parse(dataLine.slice(6)) as T;
        }
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }

  throw new Error(`No SSE data frame received from ${url}`);
}

async function main(): Promise<void> {
  clearClientCache();
  assert.equal(publicClientCacheSize(), 0);

  const app = createApp({ cors: true });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Health, OpenAPI 3.1, and exchange catalogue
    const health = await getJson<{
      status: string;
      version: string;
      framework: string;
      exchangesConfigured: number;
      cachedClients: number;
    }>(`${baseUrl}/health`);
    assert.equal(health.status, 200);
    assert.equal(health.body.status, 'ok');
    assert.equal(health.body.version, APP_VERSION);
    assert.equal(health.body.exchangesConfigured, 10);
    assert.equal(health.body.cachedClients, 0);

    const openapi = await getJson<{ openapi: string; info: { version: string }; paths: Record<string, unknown> }>(
      `${baseUrl}/openapi.json`,
    );
    assert.equal(openapi.status, 200);
    assert.equal(openapi.body.openapi, '3.1.0');
    assert.equal(openapi.body.info.version, APP_VERSION);
    assert.ok(Object.keys(openapi.body.paths).length >= 9);

    const exchanges = await getJson<{ count: number; exchanges: unknown[] }>(`${baseUrl}/api/exchanges`);
    assert.equal(exchanges.status, 200);
    assert.equal(exchanges.body.count, 10);
    console.log(`[1/17] PASS /health (v${health.body.version}), /openapi.json (3.1.0), /api/exchanges (10/10)`);

    // 2. Cold 10-exchange BTC spread fan-out + client cache population
    const spread = await getJson<CrossExchangeSpreadSnapshot>(`${baseUrl}/api/spreads/BTC?timeoutMs=15000`);
    assert.equal(spread.status, 200);
    assert.equal(spread.body.symbol, 'BTC');
    assert.ok(spread.body.tickers.length >= 8, `Expected at least 8 live exchanges, got ${spread.body.tickers.length}`);
    assert.equal(publicClientCacheSize(), 10);
    const healthWarm = await getJson<{ cachedClients: number }>(`${baseUrl}/health`);
    assert.equal(healthWarm.body.cachedClients, 10);
    console.log(
      `[2/17] PASS /api/spreads/BTC (cold): ${spread.body.tickers.length}/10 live exchanges, cachedClients=${publicClientCacheSize()}, bestBid=${spread.body.bestBidExchange} @ ${spread.body.bestBidPrice}, bestAsk=${spread.body.bestAskExchange} @ ${spread.body.bestAskPrice}, crossSpread=${spread.body.crossExchangeSpreadBps} bps`,
    );

    // 3. Warm subset spread with order-preserving deduplication + cache reuse
    const subset = await getJson<CrossExchangeSpreadSnapshot>(
      `${baseUrl}/api/spreads/ETH?exchanges=hyperliquid,binance,hyperliquid,okx,binance`,
    );
    assert.equal(subset.status, 200);
    assert.equal(subset.body.tickers.length + subset.body.errors.length, 3);
    assert.equal(publicClientCacheSize(), 10);
    console.log(
      `[3/17] PASS /api/spreads/ETH (warm dedupe): 3 unique venues from 5 listed, cachedClients still ${publicClientCacheSize()}`,
    );

    // 4. Hyperliquid and Binance order books
    const hlBook = await getJson<NormalizedOrderBook>(`${baseUrl}/api/orderbook/hyperliquid/BTC?depth=5`);
    assert.equal(hlBook.status, 200);
    assert.equal(hlBook.body.bids.length, 5);
    assert.equal(hlBook.body.asks.length, 5);

    const bnBook = await getJson<NormalizedOrderBook>(`${baseUrl}/api/orderbook/binance/ETH?depth=5`);
    assert.equal(bnBook.status, 200);
    assert.equal(bnBook.body.bids.length, 5);
    console.log(
      `[4/17] PASS /api/orderbook: Hyperliquid BTC (${hlBook.body.spreadBps} bps) & Binance ETH (${bnBook.body.spreadBps} bps)`,
    );

    // 5. Hyperliquid perps funding & OI
    const perps = await getJson<{ count: number; perps: HyperliquidPerp[] }>(
      `${baseUrl}/api/hyperliquid/perps?coins=BTC,ETH,SOL,HYPE&sort=openInterest`,
    );
    assert.equal(perps.status, 200);
    assert.equal(perps.body.count, 4);
    console.log(
      `[5/17] PASS /api/hyperliquid/perps: ${perps.body.perps.map((p) => `${p.coin} (${p.fundingAprPercent}% APR)`).join(', ')}`,
    );

    // 6. Hyperliquid OHLCV candles
    const candles = await getJson<{ count: number; candles: Candle[] }>(
      `${baseUrl}/api/hyperliquid/candles/BTC?interval=1h&limit=12`,
    );
    assert.equal(candles.status, 200);
    assert.equal(candles.body.count, 12);
    console.log(
      `[6/17] PASS /api/hyperliquid/candles/BTC: 12 x 1h bars, latest close ${candles.body.candles.at(-1)?.close}`,
    );

    // 7. Hyperliquid read-only HLP vault account
    const acctRes = await getJson<HyperliquidAccount>(
      `${baseUrl}/api/hyperliquid/account/0xdfc24b077bc1425ad1dea75bcb6f8158e10df303`,
    );
    assert.equal(acctRes.status, 200);
    assert.ok(acctRes.body.accountValue > 0);
    console.log(
      `[7/17] PASS /api/hyperliquid/account: HLP accountValue $${acctRes.body.accountValue.toFixed(2)}`,
    );

    // 8. HTTP 400 validation checks across REST + SSE routes
    const badUrls = [
      `${baseUrl}/api/orderbook/unknown-exchange/BTC`,
      `${baseUrl}/api/spreads/BTC?exchanges=hyperliquid,notreal`,
      `${baseUrl}/api/spreads/!!!`,
      `${baseUrl}/api/spreads/BTC?timeoutMs=50`,
      `${baseUrl}/api/hyperliquid/candles/BTC?interval=99m`,
      `${baseUrl}/api/hyperliquid/account/not-an-address`,
      `${baseUrl}/api/stream/hyperliquid/l2book/!!!`,
    ];
    for (const url of badUrls) {
      const res = await getJson<{ error: string }>(url);
      assert.equal(res.status, 400, `Expected 400 for ${url}, got ${res.status}`);
      assert.ok(res.body.error.length > 0);
    }
    console.log(`[8/17] PASS HTTP 400 validation: ${badUrls.length}/${badUrls.length} invalid requests rejected cleanly`);

    // 9. Programmatic ValidationError checks
    await assert.rejects(() => fetchOrderBook('hyperliquid', '!!!', 5), ValidationError);
    await assert.rejects(() => fetchOrderBook('hyperliquid', 'BTC', 0), ValidationError);
    await assert.rejects(() => fetchCrossExchangeSpread('BTC', []), ValidationError);
    await assert.rejects(() => fetchCrossExchangeSpread('BTC', { timeoutMs: 100 }), ValidationError);
    await assert.rejects(() => fetchHyperliquidCandles('BTC', '1h', 999), ValidationError);
    await assert.rejects(() => fetchHyperliquidAccount('0x123'), ValidationError);
    console.log('[9/17] PASS programmatic ValidationError checks (6/6 rejected)');

    // 10. CORS headers & OPTIONS preflight
    const preflight = await fetch(`${baseUrl}/api/exchanges`, { method: 'OPTIONS' });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), '*');
    assert.equal(health.headers.get('access-control-allow-origin'), '*');
    console.log('[10/17] PASS CORS headers and OPTIONS 204 preflight');

    // 11. CLI flag checks (--help, --version, exit code 2 on invalid args)
    const cliPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'cli.js');
    const helpOut = execFileSync(process.execPath, [cliPath, '--help'], { encoding: 'utf8' });
    assert.ok(helpOut.includes(`v${APP_VERSION}`) && helpOut.includes('--cors'));
    const verOut = execFileSync(process.execPath, [cliPath, '--version'], { encoding: 'utf8' }).trim();
    assert.equal(verOut, `v${APP_VERSION}`);
    for (const badArgs of [['--unknown'], ['--port', '0'], ['--port=99999'], ['--host']]) {
      let exitCode: number | null = null;
      try {
        execFileSync(process.execPath, [cliPath, ...badArgs], { stdio: 'pipe' });
      } catch (err: unknown) {
        exitCode = (err as { status?: number }).status ?? null;
      }
      assert.equal(exitCode, 2, `Expected exit code 2 for args ${badArgs.join(' ')}, got ${exitCode}`);
    }
    console.log(`[11/17] PASS CLI checks (--help, --version=${verOut}, 4/4 invalid flag exit code 2)`);

    // 12. Live Hyperliquid allMids SSE stream
    const midsEvent = await readFirstSseData<MidPriceEvent>(
      `${baseUrl}/api/stream/hyperliquid/mids?coins=BTC,ETH,SOL,HYPE&maxEvents=1`,
    );
    assert.equal(midsEvent.eventId, 1);
    assert.ok(Object.keys(midsEvent.mids).length >= 1);
    console.log(`[12/17] PASS SSE /api/stream/hyperliquid/mids: ${JSON.stringify(midsEvent.mids)}`);

    // 13. Live Hyperliquid l2Book SSE stream
    const l2Event = await readFirstSseData<L2BookStreamEvent>(
      `${baseUrl}/api/stream/hyperliquid/l2book/BTC?depth=5&maxEvents=1`,
    );
    assert.equal(l2Event.eventId, 1);
    assert.equal(l2Event.coin, 'BTC');
    assert.equal(l2Event.bids.length, 5);
    assert.equal(l2Event.asks.length, 5);
    console.log(
      `[13/17] PASS SSE /api/stream/hyperliquid/l2book/BTC: bid ${l2Event.bestBid} / ask ${l2Event.bestAsk}, spread ${l2Event.spreadBps} bps`,
    );


    // 14. Order book imbalance analytics on Hyperliquid and Binance
    const hlImb = await getJson<OrderBookImbalance>(
      `${baseUrl}/api/analytics/imbalance/hyperliquid/BTC?depth=10&notionalUsd=50000`,
    );
    assert.equal(hlImb.status, 200);
    assert.equal(hlImb.body.exchange, 'hyperliquid');
    assert.equal(hlImb.body.depth, 10);
    assert.ok(hlImb.body.midPrice !== null && hlImb.body.midPrice > 0);
    assert.ok(hlImb.body.imbalance !== null && hlImb.body.imbalance >= -1 && hlImb.body.imbalance <= 1);
    assert.ok(hlImb.body.buyImpact && hlImb.body.buyImpact.targetNotionalUsd === 50000);
    assert.ok(hlImb.body.sellImpact && hlImb.body.sellImpact.vwap !== null);

    const bnImb = await getJson<OrderBookImbalance>(`${baseUrl}/api/analytics/imbalance/binance/ETH?depth=20`);
    assert.equal(bnImb.status, 200);
    assert.equal(bnImb.body.exchange, 'binance');
    assert.ok(bnImb.body.bidVolumeUsd > 0 && bnImb.body.askVolumeUsd > 0);
    assert.equal(bnImb.body.buyImpact, null);
    console.log(
      `[14/17] PASS /api/analytics/imbalance: Hyperliquid BTC imbalance ${hlImb.body.imbalance} (${hlImb.body.pressure}), spread ${hlImb.body.spreadBps} bps, 50k USD buy slippage ${hlImb.body.buyImpact?.slippageBps} bps; Binance ETH imbalance ${bnImb.body.imbalance}`,
    );

    // 15. Cross-exchange spread analytics across all 10 exchanges
    const spreadSummary = await getJson<CrossExchangeSpreadSummary & { errors: unknown[] }>(
      `${baseUrl}/api/analytics/spread/BTC?timeoutMs=15000`,
    );
    assert.equal(spreadSummary.status, 200);
    assert.equal(spreadSummary.body.symbol, 'BTC');
    assert.ok(
      spreadSummary.body.reachableVenueCount >= 8,
      `Expected at least 8 reachable venues, got ${spreadSummary.body.reachableVenueCount}`,
    );
    assert.ok(spreadSummary.body.venueDeviations.some((v) => v.exchange === 'hyperliquid'), 'Hyperliquid missing');
    assert.equal(
      spreadSummary.body.venueDeviations.length + spreadSummary.body.unreachableVenues.length,
      ALL_EXCHANGES.length,
    );
    assert.ok(spreadSummary.body.medianMidPrice !== null && spreadSummary.body.medianMidPrice > 0);
    assert.ok(spreadSummary.body.bestBidExchange !== null && spreadSummary.body.bestAskExchange !== null);
    assert.ok(spreadSummary.body.grossCrossVenueSpreadBps !== null);
    console.log(
      `[15/17] PASS /api/analytics/spread/BTC: ${spreadSummary.body.reachableVenueCount}/10 reachable, bestBid=${spreadSummary.body.bestBidExchange} @ ${spreadSummary.body.bestBidPrice}, bestAsk=${spreadSummary.body.bestAskExchange} @ ${spreadSummary.body.bestAskPrice}, gross ${spreadSummary.body.grossCrossVenueSpreadBps} bps, median mid ${spreadSummary.body.medianMidPrice}, venues: ${spreadSummary.body.venueDeviations.map((v) => v.exchange).join(',')}`,
    );

    // 16. Hyperliquid funding extremes
    const extremes = await getJson<HyperliquidFundingExtremes>(
      `${baseUrl}/api/analytics/hyperliquid/funding-extremes?limit=3&minVolumeUsd=1000000`,
    );
    assert.equal(extremes.status, 200);
    assert.equal(extremes.body.limit, 3);
    assert.equal(extremes.body.minVolumeUsd, 1000000);
    assert.ok(extremes.body.marketsConsidered > 0);
    assert.ok(extremes.body.topPositive.length <= 3 && extremes.body.topNegative.length <= 3);
    for (const row of extremes.body.topPositive) {
      assert.ok(row.fundingRateHourly > 0 && row.dayVolumeUsd >= 1000000);
    }
    for (const row of extremes.body.topNegative) {
      assert.ok(row.fundingRateHourly < 0 && row.dayVolumeUsd >= 1000000);
    }
    for (let i = 1; i < extremes.body.topPositive.length; i += 1) {
      const prev = extremes.body.topPositive[i - 1];
      const cur = extremes.body.topPositive[i];
      assert.ok(prev && cur && prev.fundingRateHourly >= cur.fundingRateHourly);
    }
    console.log(
      `[16/17] PASS /api/analytics/hyperliquid/funding-extremes: ${extremes.body.marketsConsidered} markets considered; top positive ${extremes.body.topPositive.map((r) => `${r.coin} ${r.fundingAprPercent}% APR`).join(', ') || 'none'}; top negative ${extremes.body.topNegative.map((r) => `${r.coin} ${r.fundingAprPercent}% APR`).join(', ') || 'none'}`,
    );

    // 17. HTTP 400 validation on the analytics routes
    const badAnalyticsUrls = [
      `${baseUrl}/api/analytics/imbalance/unknown-exchange/BTC`,
      `${baseUrl}/api/analytics/imbalance/binance/BTC?depth=0`,
      `${baseUrl}/api/analytics/imbalance/binance/BTC?notionalUsd=-1`,
      `${baseUrl}/api/analytics/spread/BTC?exchanges=hyperliquid,notreal`,
      `${baseUrl}/api/analytics/spread/BTC?timeoutMs=10`,
      `${baseUrl}/api/analytics/hyperliquid/funding-extremes?limit=0`,
      `${baseUrl}/api/analytics/hyperliquid/funding-extremes?minVolumeUsd=-5`,
    ];
    for (const url of badAnalyticsUrls) {
      const res = await getJson<{ error: string }>(url);
      assert.equal(res.status, 400, `Expected 400 for ${url}, got ${res.status}`);
      assert.ok(res.body.error.length > 0);
    }
    console.log(
      `[17/17] PASS HTTP 400 validation on analytics routes: ${badAnalyticsUrls.length}/${badAnalyticsUrls.length} invalid requests rejected cleanly`,
    );

    console.log('All 17 live mainnet Express 5 REST + SSE + analytics checks passed.');
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
