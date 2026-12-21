#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { APP_VERSION, createApp } from './app.js';

export const CLI_VERSION = APP_VERSION;

export interface CliOptions {
  readonly port: number;
  readonly host: string;
  readonly cors: boolean;
  readonly help: boolean;
  readonly version: boolean;
}

export class CliUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliUsageError';
  }
}

export function formatCliHelp(): string {
  return [
    `express-crypto-market-api v${CLI_VERSION}`,
    '',
    'Typed Express 5 REST, OpenAPI 3.1, and Server-Sent Events (SSE) market data API',
    'powered by all 10 active Siebly crypto exchange SDKs. No API keys required.',
    '',
    'Usage:',
    '  express-crypto-market-api [options]',
    '',
    'Options:',
    '  -p, --port <number>   Port to listen on (default: $PORT or 3000)',
    '  -H, --host <address>  Host interface to bind (default: $HOST or 127.0.0.1)',
    '      --cors            Enable CORS headers and OPTIONS preflight responses',
    '  -h, --help            Show this help message',
    '  -v, --version         Print version and exit',
  ].join('\n');
}

function parsePort(raw: string): number {
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 1 || num > 65_535) {
    throw new CliUsageError(`Invalid port "${raw}": expected an integer between 1 and 65535`);
  }
  return num;
}

export function parseCliArgs(
  argv: ReadonlyArray<string>,
  env: NodeJS.ProcessEnv = process.env,
): CliOptions {
  let port = env['PORT'] !== undefined ? parsePort(env['PORT']) : 3000;
  let host = env['HOST'] !== undefined && env['HOST'].trim().length > 0 ? env['HOST'].trim() : '127.0.0.1';
  let cors = env['CORS'] === '1' || env['CORS'] === 'true';
  let help = false;
  let version = false;

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]!;
    let flag = token;
    let inlineValue: string | undefined;

    if (token.startsWith('--') && token.includes('=')) {
      const idx = token.indexOf('=');
      flag = token.slice(0, idx);
      inlineValue = token.slice(idx + 1);
    }

    const consumeValue = (name: string): string => {
      if (inlineValue !== undefined) {
        if (inlineValue.trim().length === 0) {
          throw new CliUsageError(`Missing value for ${name}`);
        }
        return inlineValue;
      }
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('-')) {
        throw new CliUsageError(`Missing value for ${name}`);
      }
      i += 1;
      return next;
    };

    switch (flag) {
      case '-h':
      case '--help':
        help = true;
        break;
      case '-v':
      case '--version':
        version = true;
        break;
      case '--cors':
        cors = true;
        break;
      case '-p':
      case '--port':
        port = parsePort(consumeValue(flag));
        break;
      case '-H':
      case '--host': {
        const val = consumeValue(flag).trim();
        if (val.length === 0) {
          throw new CliUsageError('Host must not be empty');
        }
        host = val;
        break;
      }
      default:
        throw new CliUsageError(`Unknown option: ${token}`);
    }
  }

  return { port, host, cors, help, version };
}

function isDirectRun(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return pathToFileURL(realpathSync(entry)).href === import.meta.url;
  } catch {
    return false;
  }
}

export function runCli(argv: ReadonlyArray<string> = process.argv.slice(2)): void {
  let opts: CliOptions;
  try {
    opts = parseCliArgs(argv);
  } catch (err) {
    if (err instanceof CliUsageError) {
      console.error(`Error: ${err.message}\nRun with --help for usage.`);
      process.exit(2);
    }
    throw err;
  }

  if (opts.help) {
    console.log(formatCliHelp());
    return;
  }

  if (opts.version) {
    console.log(`v${CLI_VERSION}`);
    return;
  }

  const app = createApp({ cors: opts.cors });
  const server = app.listen(opts.port, opts.host, () => {
    console.log(`Express 5 crypto market API v${CLI_VERSION} listening on http://${opts.host}:${opts.port}`);
    console.log(`OpenAPI 3.1 spec: http://${opts.host}:${opts.port}/openapi.json`);
    if (opts.cors) {
      console.log('CORS enabled (Access-Control-Allow-Origin: *)');
    }
  });

  const shutdown = (signal: string): void => {
    console.log(`Received ${signal}, shutting down...`);
    server.close(() => {
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

if (isDirectRun()) {
  runCli();
}
