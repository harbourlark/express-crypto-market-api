import { createApp } from './app.js';

const port = Number(process.env['PORT'] ?? 3000);
const host = process.env['HOST'] ?? '127.0.0.1';

const app = createApp();
const server = app.listen(port, host, () => {
  console.log(`Express 5 crypto market API listening on http://${host}:${port}`);
  console.log(`OpenAPI 3.1 spec: http://${host}:${port}/openapi.json`);
});

function shutdown(signal: string): void {
  console.log(`Received ${signal}, shutting down...`);
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
