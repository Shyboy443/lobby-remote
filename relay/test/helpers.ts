// A scripted WebSocket client for tests: records every message and lets a test
// wait for the next one that matches.

import WebSocket from 'ws';
import { parseMsg, type Msg } from '../../shared/protocol.ts';

export class TestClient {
  readonly ws: WebSocket;
  readonly received: Msg[] = [];
  closed: { code: number; reason: string } | null = null;
  private waiters: { pred: (m: Msg) => boolean; resolve: (m: Msg) => void }[] = [];
  private cursor = 0;

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.on('message', (raw) => {
      const m = parseMsg(raw);
      if (!m) return;
      this.received.push(m);
      this.flush();
    });
    ws.on('close', (code, reason) => {
      this.closed = { code, reason: String(reason) };
      this.flush();
    });
    ws.on('error', () => {});
  }

  static async connect(url: string): Promise<TestClient> {
    const ws = new WebSocket(url);
    const c = new TestClient(ws);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });
    return c;
  }

  send(m: object | string): void {
    this.ws.send(typeof m === 'string' ? m : JSON.stringify(m));
  }

  private flush(): void {
    for (const w of [...this.waiters]) {
      for (let i = this.cursor; i < this.received.length; i++) {
        if (w.pred(this.received[i])) {
          this.cursor = i + 1;
          this.waiters.splice(this.waiters.indexOf(w), 1);
          w.resolve(this.received[i]);
          break;
        }
      }
    }
  }

  /** Next message (after the last one returned) matching the type and optional test. */
  next(t: string, test: (m: Msg) => boolean = () => true, timeoutMs = 2000): Promise<Msg> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w.resolve !== done);
        reject(new Error(`timed out waiting for "${t}"; got: ${JSON.stringify(this.received.slice(this.cursor))}`));
      }, timeoutMs);
      const done = (m: Msg) => {
        clearTimeout(timer);
        resolve(m);
      };
      this.waiters.push({ pred: (m) => m.t === t && test(m), resolve: done });
      this.flush();
    });
  }

  async waitClosed(timeoutMs = 2000): Promise<{ code: number; reason: string }> {
    const until = Date.now() + timeoutMs;
    while (!this.closed) {
      if (Date.now() > until) throw new Error('socket did not close');
      await new Promise((r) => setTimeout(r, 10));
    }
    return this.closed;
  }

  close(): void {
    this.ws.terminate();
  }
}

/** A connector that has said hello; returns its client, id and token. */
export async function helloConnector(url: string, token?: string) {
  const c = await TestClient.connect(url);
  c.send({ t: 'hello', role: 'connector', v: 1, ...(token ? { token } : {}) });
  const w = await c.next('welcome');
  return { c, connectorId: String(w.connectorId), token: (w.token as string | undefined) ?? token! };
}

/** Pairs a new phone with a fresh code from the given connector. */
export async function pairPhone(url: string, connector: TestClient, name = 'Test phone') {
  connector.send({ t: 'pairCode' });
  const code = String((await connector.next('pairCode')).code);
  const p = await TestClient.connect(url);
  p.send({ t: 'pair', code, name });
  const paired = await p.next('paired');
  return { p, deviceId: String(paired.deviceId), token: String(paired.token), code };
}
