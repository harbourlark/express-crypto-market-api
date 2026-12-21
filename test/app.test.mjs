import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { APP_VERSION, buildOpenApiSpec, createApp } from '../dist/index.js';

let server;
let baseUrl;

before(async () => {
  const app = createApp({ cors: true });
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  baseUrl = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
});

async function getJson(path, init) {
  const res = await fetch(baseUrl + path, init);
  return { status: res.status, headers: res.headers, body: await res.json() };
}

test('GET /health reports ok, version 0.2.0, and 10 configured exchanges', async () => {
  const res = await getJson('/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'ok');
  assert.equal(APP_VERSION, '0.2.0');
  assert.equal(res.body.version, '0.2.0');
  assert.equal(res.body.framework, 'express@5');
  assert.equal(res.body.exchangesConfigured, 10);
});

test('GET /api/exchanges lists all 10 active Siebly SDK exchanges', async () => {
  const res = await getJson('/api/exchanges');
  assert.equal(res.status, 200);
  assert.equal(res.body.count, 10);
  const ids = res.body.exchanges.map((e) => e.id).sort();
  assert.deepEqual(ids, ['binance', 'bitget', 'bybit', 'coinbase', 'gateio', 'htx', 'hyperliquid', 'kraken', 'kucoin', 'okx']);
  const sdks = res.body.exchanges.map((e) => e.sdk);
  for (const sdk of ['@siebly/hyperliquid-api', 'binance', 'bybit-api', 'okx-api', 'bitget-api', 'kucoin-api', 'gateio-api', 'coinbase-api', '@siebly/kraken-api', '@siebly/htx-api']) {
    assert.ok(sdks.includes(sdk), 'missing SDK ' + sdk);
  }
});

test('GET /openapi.json serves OpenAPI 3.1 with the analytics paths and schemas', async () => {
  const res = await getJson('/openapi.json');
  assert.equal(res.status, 200);
  assert.equal(res.body.openapi, '3.1.0');
  assert.equal(res.body.info.version, '0.2.0');
  for (const path of [
    '/api/analytics/imbalance/{exchange}/{symbol}',
    '/api/analytics/spread/{symbol}',
    '/api/analytics/hyperliquid/funding-extremes',
  ]) {
    assert.ok(res.body.paths[path], 'missing OpenAPI path ' + path);
  }
  for (const schema of ['OrderBookImbalance', 'CrossExchangeSpreadSummary', 'HyperliquidFundingExtremes', 'NotionalImpact']) {
    assert.ok(res.body.components.schemas[schema], 'missing schema ' + schema);
  }
  assert.deepEqual(buildOpenApiSpec(), res.body);
});

const badRequests = [
  '/api/analytics/imbalance/unknown-exchange/BTC',
  '/api/analytics/imbalance/binance/BTC?depth=0',
  '/api/analytics/imbalance/binance/BTC?depth=51',
  '/api/analytics/imbalance/binance/BTC?depth=abc',
  '/api/analytics/imbalance/binance/BTC?notionalUsd=-1',
  '/api/analytics/imbalance/binance/BTC?notionalUsd=0',
  '/api/analytics/imbalance/binance/!!!',
  '/api/analytics/spread/BTC?exchanges=hyperliquid,notreal',
  '/api/analytics/spread/BTC?timeoutMs=10',
  '/api/analytics/spread/BTC?timeoutMs=999999',
  '/api/analytics/spread/!!!',
  '/api/analytics/hyperliquid/funding-extremes?limit=0',
  '/api/analytics/hyperliquid/funding-extremes?limit=51',
  '/api/analytics/hyperliquid/funding-extremes?minVolumeUsd=-5',
  '/api/analytics/hyperliquid/funding-extremes?minVolumeUsd=abc',
  '/api/orderbook/unknown-exchange/BTC',
  '/api/spreads/BTC?timeoutMs=1',
  '/api/hyperliquid/account/not-an-address',
];

test('invalid analytics and market data requests return HTTP 400 JSON before any exchange call', async () => {
  for (const path of badRequests) {
    const res = await getJson(path);
    assert.equal(res.status, 400, 'Expected 400 for ' + path + ', got ' + res.status);
    assert.equal(typeof res.body.error, 'string');
    assert.ok(res.body.error.length > 0);
  }
});

test('unknown routes return HTTP 404 JSON', async () => {
  const res = await getJson('/api/does-not-exist');
  assert.equal(res.status, 404);
  assert.equal(res.body.error, 'Not found');
});

test('CORS headers and OPTIONS preflight are served when cors is enabled', async () => {
  const res = await fetch(baseUrl + '/api/analytics/spread/BTC', { method: 'OPTIONS' });
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
});
