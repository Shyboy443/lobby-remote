// Entry point: node src/server.ts
//   RELAY_PORT (or PORT, as set by Railway)   default 8787
//   DATA_DIR    where relay-store.json lives  default ./data
//   TRUST_PROXY=1 when behind a proxy that sets X-Forwarded-For (Railway does)
//   WEB_DIR     the phone app's web build      default ../mobile/dist
//   LOG_FILE    append the log here instead of printing it (start.bat uses this)

import path from 'node:path';
import { appendFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startRelay } from './relay.ts';

const port = Number(process.env.RELAY_PORT ?? process.env.PORT ?? 8787);
const dataDir = process.env.DATA_DIR ?? path.resolve('data');

const logFile = process.env.LOG_FILE;
if (logFile) mkdirSync(path.dirname(logFile), { recursive: true });
const log = (line: string) => {
  const text = `[${new Date().toISOString()}] ${line}`;
  if (!logFile) return console.log(text);
  try {
    appendFileSync(logFile, text + '\n');
  } catch {
    // logging must never stop the relay
  }
};

let relay;
try {
  relay = await startRelay({
    port,
    storeFile: path.join(dataDir, 'relay-store.json'),
    trustProxy: process.env.TRUST_PROXY === '1',
    webDir: process.env.WEB_DIR ?? fileURLToPath(new URL('../../mobile/dist', import.meta.url)),
    log,
  });
} catch (e) {
  if ((e as NodeJS.ErrnoException).code === 'EADDRINUSE') {
    console.log(`Port ${port} is already in use: Lobby Remote is probably already running (that is fine).`);
    process.exit(0);
  }
  throw e;
}

const shutdown = async () => {
  await relay.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
