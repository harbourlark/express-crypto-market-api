import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from './app.js';
import type {
  CrossExchangeSpreadSnapshot,
  HyperliquidAccount,
  HyperliquidPerp,
  L2BookStreamEvent,
  MidPriceEvent,
  NormalizedOrderBook,
} from './types.js';

async function getJson<T>(url: string): Promise<{ status: number; body: T }> {
  const res = await fetch(url);
  const body = (await res.json()) as T;
  return { status: res.status, body };
}

async function readFirstSseData<T>(url: string, timeoutMs = 15_000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    assert.equal(res.status, 200, `Expected 200 from ${url}, got ${res.status}`);
    const contentType = res.headers.get('content-type') ?? '';
    assert.ok(contentType.includes('text/event-stream'), `Expected text/event-stream, got ${contentType}`);
    const text = await res.text();
    const dataLine = text
      .split('\n')
      .find((line) => line.startsWith('data: '));
    assert.ok(dataLine, `No SSE data line received from ${url}`);
    return JSON.parse(dataLine.slice('data: '.length)) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function main(): Promise<void> {
  const app = createApp();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const address = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${address.port}`;

    // 1. Health + OpenAPI + 10 exchanges
    const health = await getJson<{ status: string; exchangesConfigured: number }>(`${baseUrl}/health`);
    assert.equal(health.status, 200);
    assert.equal(health.body.status, 'ok');
    assert.equal(health.body.exchangesConfigured, 10);

    const spec = await getJson<{ openapi: string; paths: Record<string, unknown> }>(`${baseUrl}/openapi.json`);
    assert.equal(spec.status, 200);
    assert.equal(spec.body.openapi, '3.1.0');
    assert.ok(Object.keys(spec.body.paths).length >= 9);

    const exRes = await getJson<{ count: number }>(`${baseUrl}/api/exchanges`);
    assert.equal(exRes.status, 200);
    assert.equal(exRes.body.count, 10);
    console.log(`[1/9] PASS /health, /openapi.json (3.1.0, ${Object.keys(spec.body.paths).length} paths), /api/exchanges (${exRes.body.count}/10)`);

    // 2. Cross-exchange spread across all 10 active Siebly SDKs
    const spreadRes = await getJson<CrossExchangeSpreadSnapshot>(`${baseUrl}/api/spreads/BTC`);
    assert.equal(spreadRes.status, 200);
    assert.ok(spreadRes.body.tickers.length >= 8, `Expected at least 8 live exchanges, got ${spreadRes.body.tickers.length}`);
    const lowest = spreadRes.body.tickers[0];
    const highest = spreadRes.body.tickers[spreadRes.body.tickers.length - 1];
    console.log(
      `[2/9] PASS /api/spreads/BTC: ${spreadRes.body.tickers.length}/10 ok (${spreadRes.body.errors.length} errors), low ${lowest?.exchange} ${lowest?.midPrice} -> high ${highest?.exchange} ${highest?.midPrice}, spread ${spreadRes.body.crossExchangeSpreadBps} bps`,
    );

    // 3. Normalised order book
    const bookRes = await getJson<NormalizedOrderBook>(`${baseUrl}/api/orderbook/hyperliquid/ETH?depth=5`);
    assert.equal(bookRes.status, 200);
    assert.equal(bookRes.body.bids.length, 5);
    assert.equal(bookRes.body.asks.length, 5);
    console.log(
      `[3/9] PASS /api/orderbook/hyperliquid/ETH: bid ${bookRes.body.bids[0]?.price} / ask ${bookRes.body.asks[0]?.price}, spread ${bookRes.body.spreadBps} bps`,
    );

    // 4. Hyperliquid perps
    const perpsRes = await getJson<{ count: number; perps: HyperliquidPerp[] }>(
      `${baseUrl}/api/hyperliquid/perps?coins=BTC,ETH,SOL,HYPE&sort=openInterest`,
    );
    assert.equal(perpsRes.status, 200);
    assert.equal(perpsRes.body.count, 4);
    const summary = perpsRes.body.perps
      .map((p) => `${p.coin} ${p.markPrice} (${p.fundingAprPercent}% APR)`)
      .join(', ');
    console.log(`[4/9] PASS /api/hyperliquid/perps: ${summary}`);

    // 5. Hyperliquid OHLCV candles
    const candlesRes = await getJson<{ count: number; candles: Array<{ close: number }> }>(
      `${baseUrl}/api/hyperliquid/candles/BTC?interval=1h&limit=12`,
    );
    assert.equal(candlesRes.status, 200);
    assert.equal(candlesRes.body.count, 12);
    console.log(
      `[5/9] PASS /api/hyperliquid/candles/BTC: ${candlesRes.body.count} 1h bars, last close ${candlesRes.body.candles[candlesRes.body.candles.length - 1]?.close}`,
    );

    // 6. Read-only Hyperliquid account (HLP vault) + 400 validation on bad address
    const acctRes = await getJson<HyperliquidAccount>(
      `${baseUrl}/api/hyperliquid/account/0xdfc24b077bc1425ad1dea75bcb6f8158e10df303`,
    );
    assert.equal(acctRes.status, 200);
    assert.ok(acctRes.body.accountValue > 0);
    const badAcctRes = await getJson<{ error: string }>(`${baseUrl}/api/hyperliquid/account/not-an-address`);
    assert.equal(badAcctRes.status, 400);
    console.log(
      `[6/9] PASS /api/hyperliquid/account: HLP accountValue $${acctRes.body.accountValue.toFixed(2)}, invalid address rejected (400)`,
    );

    // 7. Zod validation error on unsupported exchange
    const badVenue = await getJson<{ error: string }>(`${baseUrl}/api/orderbook/unknown-exchange/BTC`);
    assert.equal(badVenue.status, 400);
    console.log(`[7/9] PASS Zod validation: unsupported exchange rejected with 400 (${badVenue.body.error})`);

    // 8. Live Hyperliquid allMids SSE stream
    const midsEvent = await readFirstSseData<MidPriceEvent>(
      `${baseUrl}/api/stream/hyperliquid/mids?coins=BTC,ETH,SOL,HYPE&maxEvents=1`,
    );
    assert.equal(midsEvent.eventId, 1);
    assert.ok(Object.keys(midsEvent.mids).length >= 1);
    console.log(`[8/9] PASS SSE /api/stream/hyperliquid/mids: ${JSON.stringify(midsEvent.mids)}`);

    // 9. Live Hyperliquid l2Book SSE stream
    const l2Event = await readFirstSseData<L2BookStreamEvent>(
      `${baseUrl}/api/stream/hyperliquid/l2book/BTC?depth=5&maxEvents=1`,
    );
    assert.equal(l2Event.eventId, 1);
    assert.equal(l2Event.coin, 'BTC');
    assert.equal(l2Event.bids.length, 5);
    assert.equal(l2Event.asks.length, 5);
    console.log(
      `[9/9] PASS SSE /api/stream/hyperliquid/l2book/BTC: bid ${l2Event.bestBid} / ask ${l2Event.bestAsk}, spread ${l2Event.spreadBps} bps`,
    );

    console.log('All 9 live mainnet Express 5 REST + SSE checks passed.');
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
