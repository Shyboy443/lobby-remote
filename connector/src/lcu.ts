// Low-level access to the League client's local API (REST + WebSocket events).
//
// The client only listens on 127.0.0.1 and uses a certificate signed by Riot's own
// local root, so TLS verification is turned off. That is safe only because the
// host is always the loopback address: never point this code at another host.

import http from 'node:http';
import https from 'node:https';
import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import type { Credentials } from './discovery.ts';

const HOST = '127.0.0.1';

export class LcuError extends Error {
  status: number;
  body: unknown;
  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.name = 'LcuError';
    this.status = status;
    this.body = body;
  }
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export class LcuClient {
  readonly creds: Credentials;
  timeoutMs: number;

  constructor(creds: Credentials, timeoutMs = 10_000) {
    this.creds = creds;
    this.timeoutMs = timeoutMs;
  }

  get authHeader(): string {
    return 'Basic ' + Buffer.from(`riot:${this.creds.password}`).toString('base64');
  }

  request<T = unknown>(method: HttpMethod, path: string, body?: unknown): Promise<T> {
    if (!path.startsWith('/')) throw new Error('path must start with /');
    const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
    const mod = this.creds.protocol === 'https' ? https : http;
    return new Promise<T>((resolve, reject) => {
      const req = mod.request(
        {
          host: HOST,
          port: this.creds.port,
          path,
          method,
          rejectUnauthorized: false,
          headers: {
            Authorization: this.authHeader,
            Accept: 'application/json',
            ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {}),
          },
          timeout: this.timeoutMs,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            let data: unknown = null;
            if (text) {
              try {
                data = JSON.parse(text);
              } catch {
                data = text;
              }
            }
            const status = res.statusCode ?? 0;
            if (status >= 400) {
              const msg =
                data && typeof data === 'object' && 'message' in data && typeof data.message === 'string'
                  ? data.message
                  : `HTTP ${status}`;
              reject(new LcuError(`${method} ${path} failed: ${msg}`, status, data));
            } else {
              resolve(data as T);
            }
          });
        },
      );
      req.on('timeout', () => req.destroy(new Error(`${method} ${path} timed out`)));
      req.on('error', reject);
      if (payload) req.write(payload);
      req.end();
    });
  }

  get<T = unknown>(path: string) { return this.request<T>('GET', path); }
  post<T = unknown>(path: string, body?: unknown) { return this.request<T>('POST', path, body); }
  put<T = unknown>(path: string, body?: unknown) { return this.request<T>('PUT', path, body); }
  patch<T = unknown>(path: string, body?: unknown) { return this.request<T>('PATCH', path, body); }
  delete<T = unknown>(path: string) { return this.request<T>('DELETE', path); }
}

export interface LcuEvent {
  uri: string;
  eventType: 'Create' | 'Update' | 'Delete' | string;
  data: unknown;
}

/** Topic name the client uses for events of one API path, e.g. /lol-gameflow/v1/gameflow-phase. */
export function topicFor(uri: string): string {
  return 'OnJsonApiEvent' + uri.replace(/\//g, '_');
}

const WAMP_SUBSCRIBE = 5;
const WAMP_EVENT = 8;

/**
 * WebSocket to the client. Emits 'event' (LcuEvent), 'close' and 'error'.
 * Pass the API paths to watch, or [] for every event the client sends.
 */
export class LcuSocket extends EventEmitter {
  private ws: WebSocket | null = null;

  open(creds: Credentials, uris: string[]): Promise<void> {
    const scheme = creds.protocol === 'https' ? 'wss' : 'ws';
    const ws = new WebSocket(`${scheme}://${HOST}:${creds.port}/`, 'wamp', {
      headers: { Authorization: 'Basic ' + Buffer.from(`riot:${creds.password}`).toString('base64') },
      rejectUnauthorized: false,
      handshakeTimeout: 8000,
    });
    this.ws = ws;
    return new Promise((resolve, reject) => {
      let opened = false;
      ws.on('open', () => {
        opened = true;
        const topics = uris.length ? uris.map(topicFor) : ['OnJsonApiEvent'];
        for (const t of topics) ws.send(JSON.stringify([WAMP_SUBSCRIBE, t]));
        resolve();
      });
      ws.on('message', (raw) => this.onMessage(String(raw)));
      ws.on('error', (err) => {
        if (!opened) reject(err);
        else this.emit('error', err);
      });
      ws.on('close', () => {
        if (!opened) reject(new Error('socket closed before it opened'));
        this.ws = null;
        this.emit('close');
      });
    });
  }

  private onMessage(text: string): void {
    if (!text) return; // the client sends empty frames
    let msg: unknown;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    if (!Array.isArray(msg) || msg[0] !== WAMP_EVENT) return;
    const payload = msg[2] as Partial<LcuEvent> | undefined;
    if (!payload || typeof payload.uri !== 'string') return;
    this.emit('event', { uri: payload.uri, eventType: String(payload.eventType ?? ''), data: payload.data ?? null });
  }

  close(): void {
    this.ws?.close();
    this.ws = null;
  }
}
