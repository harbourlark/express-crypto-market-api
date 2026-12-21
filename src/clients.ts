import { RestClient as HyperliquidClient } from '@siebly/hyperliquid-api';
import { MainClient as BinanceClient } from 'binance';
import { RestClientV5 as BybitClient } from 'bybit-api';
import { RestClient as OkxClient } from 'okx-api';
import { RestClientV2 as BitgetClient } from 'bitget-api';
import { SpotClient as KucoinSpotClient } from 'kucoin-api';
import { RestClient as GateClient } from 'gateio-api';
import { CBAdvancedTradeClient } from 'coinbase-api';
import { SpotClient as KrakenSpotClient } from '@siebly/kraken-api';
import { SpotClient as HtxSpotClient } from '@siebly/htx-api';
import type { ExchangeId } from './types.js';

export interface PublicExchangeClients {
  hyperliquid: HyperliquidClient;
  binance: BinanceClient;
  bybit: BybitClient;
  okx: OkxClient;
  bitget: BitgetClient;
  kucoin: KucoinSpotClient;
  gateio: GateClient;
  coinbase: CBAdvancedTradeClient;
  kraken: KrakenSpotClient;
  htx: HtxSpotClient;
}

const cache = new Map<ExchangeId, PublicExchangeClients[ExchangeId]>();

function createPublicClient<E extends ExchangeId>(exchange: E): PublicExchangeClients[E] {
  switch (exchange) {
    case 'hyperliquid':
      return new HyperliquidClient() as PublicExchangeClients[E];
    case 'binance':
      return new BinanceClient() as PublicExchangeClients[E];
    case 'bybit':
      return new BybitClient() as PublicExchangeClients[E];
    case 'okx':
      return new OkxClient() as PublicExchangeClients[E];
    case 'bitget':
      return new BitgetClient() as PublicExchangeClients[E];
    case 'kucoin':
      return new KucoinSpotClient() as PublicExchangeClients[E];
    case 'gateio':
      return new GateClient() as PublicExchangeClients[E];
    case 'coinbase':
      return new CBAdvancedTradeClient() as PublicExchangeClients[E];
    case 'kraken':
      return new KrakenSpotClient() as PublicExchangeClients[E];
    case 'htx':
      return new HtxSpotClient() as PublicExchangeClients[E];
  }
}

export function getPublicClient<E extends ExchangeId>(exchange: E): PublicExchangeClients[E] {
  const existing = cache.get(exchange);
  if (existing) {
    return existing as PublicExchangeClients[E];
  }
  const created = createPublicClient(exchange);
  cache.set(exchange, created);
  return created;
}

export function getHyperliquidClient(): HyperliquidClient {
  return getPublicClient('hyperliquid');
}

export function publicClientCacheSize(): number {
  return cache.size;
}

export function clearClientCache(): void {
  cache.clear();
}
