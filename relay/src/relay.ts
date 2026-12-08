// The relay: desktop connectors and phones both connect out to it, so neither
// needs an open port. It pairs them with one-time codes, authenticates them with
// tokens, and passes messages between a connector and its own phones only.

import http from 'node:http';
import { randomBytes, randomInt } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { WebSocketServer, WebSocket } from 'ws';
import { Store } from './store.ts';
import { staticFiles } from './static.ts';
import {
  EVENT_NAMES, MAX_MESSAGE_BYTES, PAIR_ALPHABET, PAIR_CODE_LENGTH, PROTOCOL_VERSION,
  formatPairCode, normalizePairCode, parseMsg, type Msg,
} from '../../shared/protocol.ts';

export interface RelayOptions {
  port?: number;
  host?: string;
  /** JSON file for connectors and devices; null = memory only. */
  storeFile?: string | null;
  /** Read the client IP from X-Forwarded-For (behind Railway/other proxies). */
  trustProxy?: boolean;
  pairCodeTtlMs?: number;
  helloTimeoutMs?: number;
  heartbeatMs?: number;
  /** Wrong pairing codes allowed per IP per 10 minutes. */
  pairFailuresPerIp?: number;
  /** New connector registrations per IP per hour. */
  newConnectorsPerIp?: number;
  /** Commands per phone connection per second. */
  commandsPerSecond?: number;
  log?: (line: string) => void;
  /** Folder with the phone app's web build to serve at / (optional). */
  webDir?: string;
}

export interface Relay {
  port: number;
  store: Store;
  close(): Promise<void>;
}

/** Counts hits per key in a fixed time window. */
class Limiter {
  private hits = new Map<string, { n: number; until: number }>();
  private readonly max: number;
  private readonly windowMs: number;
  constructor(max: number, windowMs: number) {
    this.max = max;
    this.windowMs = windowMs;
  }
  private entry(key: string) {
    const now = Date.now();
    let e = this.hits.get(key);
    if (!e || e.until <= now) {
      e = { n: 0, until: now + this.windowMs };
      this.hits.set(key, e);
    }
    if (this.hits.size > 10_000) for (const [k, v] of this.hits) if (v.until <= now) this.hits.delete(k);
    return e;
  }
  blocked(key: string): boolean {
    return this.entry(key).n >= this.max;
  }
  /** Records a hit; returns false when over the limit. */
  hit(key: string): boolean {
    const e = this.entry(key);
    e.n++;
    return e.n <= this.max;
  }
}

interface Peer {
  peerId: string;
  ws: WebSocket;
  ip: string;
  role: 'none' | 'connector' | 'phone';
  connectorId?: string;
  deviceId?: string;
  alive: boolean;
  helloTimer: NodeJS.Timeout | null;
}

const CLOSE_AUTH = 4001;
const CLOSE_REPLACED = 4002;
const CLOSE_REVOKED = 4003;
const CLOSE_LIMIT = 4029;

export async function startRelay(opts: RelayOptions = {}): Promise<Relay> {
  const log = opts.log ?? (() => {});
  const store = new Store(opts.storeFile ?? null);
  const pairTtl = opts.pairCodeTtlMs ?? 5 * 60_000;
  const pairFailures = new Limiter(opts.pairFailuresPerIp ?? 5, 10 * 60_000);
  const newConnectors = new Limiter(opts.newConnectorsPerIp ?? 20, 60 * 60_000);
  const cmdRate = opts.commandsPerSecond ?? 10;
  const commands = new Limiter(cmdRate, 1000);

  const peers = new Map<string, Peer>();
  const connectors = new Map<string, Peer>(); // connectorId -> its socket
  const phones = new Map<string, Set<Peer>>(); // connectorId -> phone sockets
  const codes = new Map<string, { connectorId: string; expiresAt: number }>();
  const codeOf = new Map<string, string>(); // connectorId -> its current code
  // Fixed passwords a PC chose (serve --password): reusable, no expiry, held in memory and
  // sent again by the PC every time it connects.
  const passwords = new Map<string, string>(); // normalized password -> connectorId
  const passwordOf = new Map<string, string>(); // connectorId -> normalized password

  const send = (p: Peer | undefined, m: Msg) => {
    if (p && p.ws.readyState === WebSocket.OPEN) p.ws.send(JSON.stringify(m));
  };
  const fail = (p: Peer, code: string, message: string, close?: number) => {
    send(p, { t: 'error', code, message });
    if (close) p.ws.close(close, code);
  };
  const phonesOf = (connectorId: string) => phones.get(connectorId) ?? new Set<Peer>();
  const toPhones = (connectorId: string, m: Msg) => {
    for (const ph of phonesOf(connectorId)) send(ph, m);
  };
  const deviceList = (connectorId: string) => {
    const online = new Set([...phonesOf(connectorId)].map((p) => p.deviceId));
    return store.listDevices(connectorId).map((d) => ({ ...d, online: online.has(d.id) }));
  };

  function authed(p: Peer): void {
    if (p.helloTimer) clearTimeout(p.helloTimer);
    p.helloTimer = null;
  }

  function attachConnector(p: Peer, connectorId: string, token?: string): void {
    authed(p);
    const old = connectors.get(connectorId);
    if (old && old !== p) fail(old, 'replaced', 'This PC connected again from somewhere else', CLOSE_REPLACED);
    p.role = 'connector';
    p.connectorId = connectorId;
    connectors.set(connectorId, p);
    send(p, { t: 'welcome', v: PROTOCOL_VERSION, connectorId, ...(token ? { token } : {}) });
    toPhones(connectorId, { t: 'connector', online: true });
    for (const ph of phonesOf(connectorId)) send(p, { t: 'phoneJoined', peer: ph.peerId });
    log(`connector ${connectorId} online`);
  }

  function attachPhone(p: Peer, connectorId: string, deviceId: string): void {
    authed(p);
    p.role = 'phone';
    p.connectorId = connectorId;
    p.deviceId = deviceId;
    if (!phones.has(connectorId)) phones.set(connectorId, new Set());
    phones.get(connectorId)!.add(p);
    send(connectors.get(connectorId), { t: 'phoneJoined', peer: p.peerId });
  }

  function newPairCode(connectorId: string): { code: string; expiresAt: number } {
    const old = codeOf.get(connectorId);
    if (old) codes.delete(old);
    let code = '';
    do {
      code = '';
      for (let i = 0; i < PAIR_CODE_LENGTH; i++) code += PAIR_ALPHABET[randomInt(PAIR_ALPHABET.length)];
    } while (codes.has(code));
    const expiresAt = Date.now() + pairTtl;
    codes.set(code, { connectorId, expiresAt });
    codeOf.set(connectorId, code);
    return { code, expiresAt };
  }

  function onUnauthed(p: Peer, m: Msg): void {
    if (m.t === 'hello' && m.role === 'connector') {
      if (m.token !== undefined) {
        const id = store.verifyConnector(m.token);
        if (!id) return fail(p, 'bad_token', 'Unknown or revoked connector token', CLOSE_AUTH);
        return attachConnector(p, id);
      }
      if (!newConnectors.hit(p.ip)) return fail(p, 'rate_limited', 'Too many new connectors', CLOSE_LIMIT);
      const c = store.createConnector();
      log(`new connector ${c.connectorId}`);
      return attachConnector(p, c.connectorId, c.token);
    }

    if (m.t === 'hello' && m.role === 'phone') {
      const d = store.verifyDevice(m.token);
      if (!d) return fail(p, 'bad_token', 'This phone is not paired (or was removed). Pair it again.', CLOSE_AUTH);
      attachPhone(p, d.connectorId, d.deviceId);
      send(p, { t: 'welcome', v: PROTOCOL_VERSION, deviceId: d.deviceId, connectorOnline: connectors.has(d.connectorId) });
      return;
    }

    if (m.t === 'pair') {
      if (pairFailures.blocked(p.ip)) {
        return fail(p, 'rate_limited', 'Too many wrong codes. Wait 10 minutes.', CLOSE_LIMIT);
      }
      const code = typeof m.code === 'string' ? normalizePairCode(m.code) : '';
      let rec = codes.get(code);
      if (rec && rec.expiresAt >= Date.now()) {
        codes.delete(code); // one use only
        codeOf.delete(rec.connectorId);
      } else {
        if (rec) codes.delete(code);
        const owner = code ? passwords.get(code) : undefined;
        rec = owner ? { connectorId: owner, expiresAt: Infinity } : undefined;
      }
      if (!rec) {
        pairFailures.hit(p.ip);
        return fail(p, 'bad_code', 'Wrong password or code. Check it on your PC.');
      }
      const name = typeof m.name === 'string' && m.name.trim() ? m.name.trim().slice(0, 40) : 'Phone';
      const d = store.createDevice(rec.connectorId, name);
      log(`paired ${d.deviceId} to ${rec.connectorId}`);
      attachPhone(p, rec.connectorId, d.deviceId);
      send(p, { t: 'paired', v: PROTOCOL_VERSION, deviceId: d.deviceId, token: d.token, connectorOnline: connectors.has(rec.connectorId) });
      const conn = connectors.get(rec.connectorId);
      send(conn, { t: 'paired', deviceId: d.deviceId, name });
      send(conn, { t: 'devices', list: deviceList(rec.connectorId) });
      return;
    }

    fail(p, 'not_authenticated', 'Send hello or pair first', CLOSE_AUTH);
  }

  function phoneOfMine(p: Peer, to: unknown): Peer | undefined {
    if (typeof to !== 'string') return undefined;
    const target = peers.get(to);
    return target && target.role === 'phone' && target.connectorId === p.connectorId ? target : undefined;
  }

  function onConnector(p: Peer, m: Msg): void {
    const id = p.connectorId!;
    switch (m.t) {
      case 'setPassword': {
        const pw = typeof m.password === 'string' ? normalizePairCode(m.password) : '';
        if (!/^[A-Z0-9]{6,32}$/.test(pw)) {
          return send(p, { t: 'error', code: 'bad_password', message: 'Password must be 6-32 letters and digits' });
        }
        const owner = passwords.get(pw);
        if (owner && owner !== id) {
          return send(p, { t: 'error', code: 'password_taken', message: 'Another PC on this relay uses that password' });
        }
        const old = passwordOf.get(id);
        if (old) passwords.delete(old);
        passwords.set(pw, id);
        passwordOf.set(id, pw);
        return send(p, { t: 'passwordSet' });
      }
      case 'pairCode': {
        const c = newPairCode(id);
        return send(p, { t: 'pairCode', code: formatPairCode(c.code), expiresAt: c.expiresAt });
      }
      case 'event':
        if (typeof m.name === 'string' && (EVENT_NAMES as readonly string[]).includes(m.name)) {
          toPhones(id, { t: 'event', name: m.name, data: m.data ?? null });
        }
        return;
      case 'snapshot':
        return send(phoneOfMine(p, m.to), { t: 'snapshot', data: m.data ?? null });
      case 'result':
        return send(phoneOfMine(p, m.to), {
          t: 'result', id: m.id, ok: m.ok === true,
          ...(m.ok === true ? { data: m.data ?? null } : { error: typeof m.error === 'string' ? m.error : 'Failed' }),
        });
      case 'devices':
        return send(p, { t: 'devices', list: deviceList(id) });
      case 'revoke': {
        if (typeof m.deviceId === 'string' && store.revokeDevice(id, m.deviceId)) {
          for (const ph of [...phonesOf(id)]) {
            if (ph.deviceId === m.deviceId) fail(ph, 'revoked', 'This phone was removed on the PC', CLOSE_REVOKED);
          }
          log(`revoked ${m.deviceId}`);
        }
        return send(p, { t: 'devices', list: deviceList(id) });
      }
    }
  }

  function onPhone(p: Peer, m: Msg): void {
    if (m.t !== 'cmd') return;
    const id = m.id;
    if (typeof id !== 'string' || !id || id.length > 64) return fail(p, 'bad_request', 'cmd needs a string id');
    if (!m.command || typeof m.command !== 'object' || Array.isArray(m.command)) {
      return send(p, { t: 'result', id, ok: false, error: 'Missing command' });
    }
    if (!commands.hit(p.peerId)) return send(p, { t: 'result', id, ok: false, error: 'Slow down' });
    const conn = connectors.get(p.connectorId!);
    if (!conn) return send(p, { t: 'result', id, ok: false, error: 'Your PC is offline' });
    send(conn, { t: 'cmd', id, from: p.peerId, command: m.command });
  }

  function onClose(p: Peer): void {
    if (p.helloTimer) clearTimeout(p.helloTimer);
    peers.delete(p.peerId);
    if (p.role === 'connector' && p.connectorId && connectors.get(p.connectorId) === p) {
      connectors.delete(p.connectorId);
      toPhones(p.connectorId, { t: 'connector', online: false });
      log(`connector ${p.connectorId} offline`);
    }
    if (p.role === 'phone' && p.connectorId) {
      phones.get(p.connectorId)?.delete(p);
      if (phones.get(p.connectorId)?.size === 0) phones.delete(p.connectorId);
      send(connectors.get(p.connectorId), { t: 'phoneLeft', peer: p.peerId });
    }
  }

  const web = opts.webDir ? staticFiles(opts.webDir) : null;
  if (opts.webDir) log(web ? `serving the phone app from ${opts.webDir}` : `no phone app build in ${opts.webDir} (build it: cd mobile; npm run build:web)`);
  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, connectors: connectors.size }));
    }
    if (web?.(req, res)) return;
    res.writeHead(404).end();
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });

  server.on('upgrade', (req, socket, head) => {
    if (req.url !== '/ws') {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const fwd = opts.trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() : '';
      const p: Peer = {
        peerId: 'p_' + randomBytes(9).toString('base64url'),
        ws,
        ip: fwd || req.socket.remoteAddress || '?',
        role: 'none',
        alive: true,
        helloTimer: null,
      };
      peers.set(p.peerId, p);
      p.helloTimer = setTimeout(() => fail(p, 'timeout', 'No hello received', CLOSE_AUTH), opts.helloTimeoutMs ?? 10_000);
      ws.on('pong', () => (p.alive = true));
      ws.on('message', (raw, isBinary) => {
        const m = isBinary ? null : parseMsg(raw);
        if (!m) return fail(p, 'bad_request', 'Messages must be JSON objects with a "t" field');
        if (p.role === 'none') return onUnauthed(p, m);
        if (p.role === 'connector') return onConnector(p, m);
        return onPhone(p, m);
      });
      ws.on('close', () => onClose(p));
      ws.on('error', () => ws.terminate());
    });
  });

  const heartbeat = setInterval(() => {
    for (const p of peers.values()) {
      if (!p.alive) {
        p.ws.terminate();
        continue;
      }
      p.alive = false;
      p.ws.ping();
    }
    const now = Date.now();
    for (const [code, rec] of codes) {
      if (rec.expiresAt < now) {
        codes.delete(code);
        if (codeOf.get(rec.connectorId) === code) codeOf.delete(rec.connectorId);
      }
    }
  }, opts.heartbeatMs ?? 30_000);

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject); // e.g. EADDRINUSE: the port is taken
    server.listen(opts.port ?? 0, opts.host ?? '0.0.0.0', () => {
      server.off('error', reject);
      resolve();
    });
  }).catch((e) => {
    clearInterval(heartbeat);
    throw e;
  });
  const port = (server.address() as AddressInfo).port;
  log(`relay listening on ${port}`);

  return {
    port,
    store,
    async close() {
      clearInterval(heartbeat);
      for (const p of peers.values()) p.ws.terminate();
      wss.close();
      server.closeAllConnections();
      await new Promise<void>((r) => server.close(() => r()));
    },
  };
}
