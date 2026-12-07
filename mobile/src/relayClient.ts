// The phone's connection to the relay: pairing, logging in with the saved token,
// reconnecting, and request/response commands. Uses only the standard WebSocket,
// so it runs the same in React Native, the browser and Node tests.

import { PROTOCOL_VERSION, parseMsg, type Msg } from '../../shared/protocol.ts';
import type { ConnStatus } from './logic.ts';

export interface RelayClientOptions {
  url: string;
  token: string | null;
  deviceName: string;
  /** Called with every message the screens care about (snapshot, event, connector...). */
  onMessage: (m: Msg) => void;
  onStatus: (s: ConnStatus) => void;
  /** New token after pairing, or null when the relay no longer accepts it. */
  onToken: (token: string | null) => void;
  WebSocketImpl?: typeof WebSocket;
  retryMinMs?: number;
  retryMaxMs?: number;
  commandTimeoutMs?: number;
}

interface Pending {
  resolve: (data: unknown) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

// Relay close codes that mean "don't retry with this token".
const CLOSE_AUTH = 4001;
const CLOSE_REVOKED = 4003;

export class RelayClient {
  private readonly o: RelayClientOptions;
  private ws: WebSocket | null = null;
  private token: string | null;
  private pairCode: string | null = null;
  private pairWaiter: { resolve: () => void; reject: (e: Error) => void } | null = null;
  private pending = new Map<string, Pending>();
  private seq = 0;
  private closed = false;
  private retryMs: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private authed = false;

  constructor(o: RelayClientOptions) {
    this.o = o;
    this.token = o.token;
    this.retryMs = o.retryMinMs ?? 1000;
  }

  /** Log in with the saved token and stay connected. */
  connect(): void {
    if (!this.token) return this.o.onStatus('unpaired');
    this.open();
  }

  /** Pair with a code shown on the PC. Resolves once paired (the client then stays connected). */
  pair(code: string): Promise<void> {
    this.pairCode = code;
    this.token = null;
    return new Promise((resolve, reject) => {
      this.pairWaiter = { resolve, reject };
      this.open();
    });
  }

  /** Sends a command to the PC; resolves with its result data or rejects with its error text. */
  command<T = unknown>(command: Record<string, unknown>): Promise<T> {
    return new Promise((resolve, reject) => {
      if (!this.ws || !this.authed) return reject(new Error('Not connected'));
      const id = `c${++this.seq}`;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Your PC did not answer in time'));
      }, this.o.commandTimeoutMs ?? 10_000);
      this.pending.set(id, { resolve: resolve as (d: unknown) => void, reject, timer });
      this.ws.send(JSON.stringify({ t: 'cmd', id, command }));
    });
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.failPending('Disconnected');
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onclose = null;
      ws.close();
    }
  }

  private failPending(reason: string): void {
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new Error(reason));
    }
    this.pending.clear();
  }

  private open(): void {
    if (this.closed) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const old = this.ws;
    if (old) {
      old.onclose = null;
      old.close();
    }
    this.authed = false;
    this.o.onStatus('connecting');
    const WS = this.o.WebSocketImpl ?? WebSocket;
    let ws: WebSocket;
    try {
      ws = new WS(this.o.url);
    } catch {
      this.pairWaiter?.reject(new Error('Could not reach the relay'));
      this.pairWaiter = null;
      return this.retry();
    }
    this.ws = ws;
    ws.onopen = () => {
      if (this.pairCode) {
        ws.send(JSON.stringify({ t: 'pair', v: PROTOCOL_VERSION, code: this.pairCode, name: this.o.deviceName }));
      } else {
        ws.send(JSON.stringify({ t: 'hello', role: 'phone', v: PROTOCOL_VERSION, token: this.token }));
      }
    };
    ws.onmessage = (ev) => {
      const m = parseMsg(typeof ev.data === 'string' ? ev.data : String(ev.data));
      if (m) this.onMessage(m);
    };
    ws.onerror = () => {};
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.authed = false;
      this.failPending('Connection lost');
      if (this.pairWaiter) {
        this.pairWaiter.reject(new Error('Could not reach the relay. Check the address and that it is running.'));
        this.pairWaiter = null;
        this.pairCode = null;
        return this.o.onStatus('unpaired');
      }
      if (ev.code === CLOSE_AUTH || ev.code === CLOSE_REVOKED) {
        this.token = null;
        this.o.onToken(null);
        return this.o.onStatus('unpaired');
      }
      if (!this.token) return this.o.onStatus('unpaired'); // e.g. after a wrong pairing code
      this.o.onStatus('offline');
      this.retry();
    };
  }

  private retry(): void {
    if (this.closed || !this.token || this.timer) return;
    const wait = this.retryMs;
    this.retryMs = Math.min(this.retryMs * 2, this.o.retryMaxMs ?? 15_000);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.open();
    }, wait);
  }

  private onMessage(m: Msg): void {
    switch (m.t) {
      case 'paired':
        this.authed = true;
        this.token = String(m.token);
        this.pairCode = null;
        this.retryMs = this.o.retryMinMs ?? 1000;
        this.o.onToken(this.token);
        this.o.onStatus('online');
        this.o.onMessage({ t: 'connector', online: m.connectorOnline === true });
        this.pairWaiter?.resolve();
        this.pairWaiter = null;
        return;
      case 'welcome':
        this.authed = true;
        this.retryMs = this.o.retryMinMs ?? 1000;
        this.o.onStatus('online');
        this.o.onMessage({ t: 'connector', online: m.connectorOnline === true });
        return;
      case 'result': {
        const p = this.pending.get(String(m.id));
        if (!p) return;
        this.pending.delete(String(m.id));
        clearTimeout(p.timer);
        if (m.ok) p.resolve(m.data ?? null);
        else p.reject(new Error(typeof m.error === 'string' ? m.error : 'Failed'));
        return;
      }
      case 'error':
        if (m.code === 'bad_code' && this.pairWaiter) {
          // keep the socket for another try, but report this one
          this.pairWaiter.reject(new Error(String(m.message)));
          this.pairWaiter = null;
          this.pairCode = null;
          this.ws?.close();
        } else if (m.code === 'rate_limited' && this.pairWaiter) {
          this.pairWaiter.reject(new Error(String(m.message)));
          this.pairWaiter = null;
          this.pairCode = null;
        }
        return;
      default:
        this.o.onMessage(m);
    }
  }
}
