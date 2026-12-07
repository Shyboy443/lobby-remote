// Entry point: node src/server.ts
//   RELAY_PORT (or PORT, as set by Railway)   default 8787
//   DATA_DIR    where relay-store.json lives  default ./data
//   TRUST_PROXY=1 when behind a proxy that sets X-Forwarded-For (Railway does)
//   WEB_DIR     the phone app's web build      default ../mobile/dist

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startRelay } from './relay.ts';

const port = Number(process.env.RELAY_PORT ?? process.env.PORT ?? 8787);
const dataDir = process.env.DATA_DIR ?? path.resolve('data');

const relay = await startRelay({
  port,
  storeFile: path.join(dataDir, 'relay-store.json'),
  trustProxy: process.env.TRUST_PROXY === '1',
  webDir: process.env.WEB_DIR ?? fileURLToPath(new URL('../../mobile/dist', import.meta.url)),
  log: (line) => console.log(`[${new Date().toISOString()}] ${line}`),
});

const shutdown = async () => {
  await relay.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
