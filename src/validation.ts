import type { CandleInterval } from '@siebly/hyperliquid-api';
import { ALL_EXCHANGES, VALID_CANDLE_INTERVALS, type ExchangeId } from './types.js';

const EXCHANGE_SET = new Set<string>(ALL_EXCHANGES);
const SYMBOL_RE = /^[A-Z0-9]{1,20}$/;
const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export function isExchangeId(value: string): value is ExchangeId {
  return EXCHANGE_SET.has(value);
}

export function isCandleInterval(value: string): value is CandleInterval {
  return (VALID_CANDLE_INTERVALS as readonly string[]).includes(value);
}

export function normalizeBase(symbol: string): string {
  return symbol
    .trim()
    .toUpperCase()
    .replace(/[-/_]?(USDT|USDC|USD|PERP)$/, '');
}

export function validateSymbol(raw: string, field = 'symbol'): string {
  if (typeof raw !== 'string') {
    throw new ValidationError(`${field} must be a string`);
  }
  const base = normalizeBase(raw);
  if (!SYMBOL_RE.test(base)) {
    throw new ValidationError(
      `Invalid ${field} "${raw}": expected 1 to 20 alphanumeric characters (e.g. BTC, ETH, HYPE)`,
    );
  }
  return base;
}

export function validateExchangeId(raw: string): ExchangeId {
  if (typeof raw !== 'string') {
    throw new ValidationError('exchange must be a string');
  }
  const id = raw.trim().toLowerCase();
  if (!isExchangeId(id)) {
    throw new ValidationError(
      `Unsupported exchange "${raw}". Valid exchanges: ${ALL_EXCHANGES.join(', ')}`,
    );
  }
  return id;
}

export function dedupeExchanges(exchanges: ReadonlyArray<ExchangeId>): ExchangeId[] {
  const seen = new Set<ExchangeId>();
  const out: ExchangeId[] = [];
  for (const exchange of exchanges) {
    const valid = validateExchangeId(exchange);
    if (!seen.has(valid)) {
      seen.add(valid);
      out.push(valid);
    }
  }
  if (out.length === 0) {
    throw new ValidationError('At least one exchange must be specified');
  }
  return out;
}

export function validateExchangeList(raw?: ReadonlyArray<string>): ExchangeId[] {
  if (raw === undefined) {
    return [...ALL_EXCHANGES];
  }
  const seen = new Set<ExchangeId>();
  const out: ExchangeId[] = [];
  for (const item of raw) {
    const id = validateExchangeId(item);
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  if (out.length === 0) {
    throw new ValidationError('At least one exchange must be specified');
  }
  return out;
}

export function parseCsvExchanges(raw: unknown): ExchangeId[] {
  if (raw === undefined || raw === null) {
    return [...ALL_EXCHANGES];
  }
  if (typeof raw !== 'string') {
    throw new ValidationError('exchanges query parameter must be a comma-separated string');
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return [...ALL_EXCHANGES];
  }
  const parts = trimmed
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  if (parts.length === 0) {
    return [...ALL_EXCHANGES];
  }
  return validateExchangeList(parts);
}

export function validateCoins(raw?: ReadonlyArray<string>, field = 'coins'): string[] {
  if (raw === undefined) {
    return [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const coin = validateSymbol(item, field);
    if (!seen.has(coin)) {
      seen.add(coin);
      out.push(coin);
    }
  }
  return out;
}

export function validateIntegerRange(
  value: number,
  min: number,
  max: number,
  field: string,
): number {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ValidationError(`${field} must be an integer between ${min} and ${max}`);
  }
  return value;
}

export function validateCandleInterval(raw: string): CandleInterval {
  if (typeof raw !== 'string' || !isCandleInterval(raw)) {
    throw new ValidationError(
      `Invalid candle interval "${raw}". Valid intervals: ${VALID_CANDLE_INTERVALS.join(', ')}`,
    );
  }
  return raw;
}

export function validateEvmAddress(raw: string): string {
  if (typeof raw !== 'string') {
    throw new ValidationError('address must be a string');
  }
  const trimmed = raw.trim();
  if (!EVM_ADDRESS_RE.test(trimmed)) {
    throw new ValidationError('Address must be a 42-character 0x hex string');
  }
  return trimmed;
}

export function validateTimeoutMs(raw?: number): number | undefined {
  if (raw === undefined) {
    return undefined;
  }
  return validateIntegerRange(raw, 500, 60_000, 'timeoutMs');
}
