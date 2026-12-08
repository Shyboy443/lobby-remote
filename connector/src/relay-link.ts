// Connects this PC to the relay, so paired phones can see the client's state and
// send commands. Only commands.ts actions run, and only views.ts data is sent.

import { EventEmitter } from 'node:events';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import type { Connector } from './connector.ts';
import { LcuClient, LcuError } from './lcu.ts';
import { Commands, CommandError } from './commands.ts';
import { champSelectView, lobbyView, readyCheckView, searchView } from './views.ts';
import { MAX_MESSAGE_BYTES, PROTOCOL_VERSION, parseMsg, type Msg } from '../../shared/protocol.ts';

export function defaultTokenFile(): string {
  const base = process.env.APPDATA ?? path.join(os.homedir(), '.config');
  return path.join(base, 'league-remote', 'connector.json');
}

/** Only wss:// is allowed, except plain ws:// to this machine for local testing. */
export function checkRelayUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error(`Not a valid relay URL: ${raw}`);
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'wss:' && !(u.protocol === 'ws:' && local)) {
    throw new Error('The relay URL must start with wss:// (ws:// is only allowed for localhost)');
  }
  return u;
}

export interface DeviceEntry {
  id: string;
  name: string;
  createdAt: number;
  online: boolean;
}

export interface RelayLinkOptions {
  url: string;
  connector: Connector;
  tokenFile?: string;
  /** Fixed password phones can pair with (instead of one-time codes). */
  password?: string | null;
  retryMinMs?: number;
  retryMaxMs?: number;
}

const CLOSE_REPLACED = 4002;

/**
 * Events: 'ready' (connectorId), 'offline' (), 'pairCode' (code, expiresAt),
 * 'passwordSet' (), 'paired' (deviceId, name), 'devices' (DeviceEntry[]), 'command' (type, ok, error?),
 * 'error' (Error), 'stopped' (reason)
 */
export class RelayLink extends EventEmitter {
  private readonly url: string;
  private readonly connector: Connector;
  private readonly tokenFile: string;
  private readonly retryMin: number;
  private readonly retryMax: number;
  private ws: WebSocket | null = null;
  private ready = false;
  private stopped = true;
  private retryMs: number;
  private timer: NodeJS.Timeout | null = null;
  private commands: Commands | null = null;
  private chain: Promise<void> = Promise.resolve();
  private unhook: (() => void) | null = null;
  private lastSent = new Map<string, string>();
  private password: string | null;

  constructor(opts: RelayLinkOptions) {
    super();
    this.url = checkRelayUrl(opts.url).toString();
    this.connector = opts.connector;
    this.tokenFile = opts.tokenFile ?? defaultTokenFile();
    this.password = opts.password ?? null;
    this.retryMin = opts.retryMinMs ?? 1000;
    this.retryMax = opts.retryMaxMs ?? 30_000;
    this.retryMs = this.retryMin;
  }

  get isReady(): boolean {
    return this.ready;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.hookConnector();
    void this.open();
  }

  stop(reason = 'stopped'): void {
    if (this.stopped) return;
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.unhook?.();
    this.unhook = null;
    const ws = this.ws;
    this.ws = null;
    this.ready = false;
    ws?.removeAllListeners();
    ws?.on('error', () => {});
    ws?.close();
    this.emit('stopped', reason);
  }

  requestPairCode(): void {
    this.send({ t: 'pairCode' });
  }

  requestDevices(): void {
    this.send({ t: 'devices' });
  }

  revoke(deviceId: string): void {
    this.send({ t: 'revoke', deviceId });
  }

  // ---- connection ----------------------------------------------------------

  private warn(err: Error): void {
    if (this.listenerCount('error') > 0) this.emit('error', err);
  }

  private send(m: Msg): void {
    if (this.ws && this.ready && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  private async loadToken(): Promise<string | undefined> {
    try {
      const saved = JSON.parse(await readFile(this.tokenFile, 'utf8')) as { relayUrl?: string; token?: string };
      return saved.relayUrl === this.url && typeof saved.token === 'string' ? saved.token : undefined;
    } catch {
      return undefined;
    }
  }

  private async saveToken(token: string): Promise<void> {
    await mkdir(path.dirname(this.tokenFile), { recursive: true });
    await writeFile(this.tokenFile, JSON.stringify({ relayUrl: this.url, token }), { mode: 0o600 });
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.timer) return;
    const wait = this.retryMs + Math.floor(Math.random() * 250);
    this.retryMs = Math.min(this.retryMs * 2, this.retryMax);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.open();
    }, wait);
  }

  private async open(): Promise<void> {
    if (this.stopped) return;
    const token = await this.loadToken();
    if (this.stopped) return;
    const ws = new WebSocket(this.url, { maxPayload: MAX_MESSAGE_BYTES, handshakeTimeout: 10_000 });
    this.ws = ws;
    ws.on('open', () => {
      ws.send(JSON.stringify({ t: 'hello', role: 'connector', v: PROTOCOL_VERSION, ...(token ? { token } : {}) }));
    });
    ws.on('message', (raw) => {
      const m = parseMsg(raw);
      if (m) void this.onMessage(m);
    });
    ws.on('error', (err) => this.warn(err));
    ws.on('close', (code) => {
      if (this.ws !== ws) return;
      const wasReady = this.ready;
      this.ws = null;
      this.ready = false;
      if (wasReady) this.emit('offline');
      if (code === CLOSE_REPLACED) return this.stop('Another copy of the connector took over this PC on the relay');
      this.scheduleReconnect();
    });
  }

  private async onMessage(m: Msg): Promise<void> {
    switch (m.t) {
      case 'welcome':
        this.ready = true;
        this.retryMs = this.retryMin;
        this.lastSent.clear(); // fresh relay connection: send everything again
        if (typeof m.token === 'string') await this.saveToken(m.token);
        this.emit('ready', m.connectorId);
        if (this.password) this.send({ t: 'setPassword', password: this.password });
        this.forward('client', { connected: this.connector.connected });
        return;
      case 'passwordSet':
        this.emit('passwordSet');
        return;
      case 'error':
        if (m.code === 'bad_token') {
          // The relay doesn't know this PC any more: start over as a new PC.
          await rm(this.tokenFile, { force: true });
          this.warn(new Error('The relay no longer knows this PC. Pair your phone again.'));
        } else if (m.code !== 'replaced') {
          this.warn(new Error(`relay: ${String(m.message ?? m.code)}`));
        }
        return;
      case 'pairCode':
        this.emit('pairCode', m.code, m.expiresAt);
        return;
      case 'paired':
        this.emit('paired', m.deviceId, m.name);
        return;
      case 'devices':
        this.emit('devices', Array.isArray(m.list) ? (m.list as DeviceEntry[]) : []);
        return;
      case 'phoneJoined':
        if (typeof m.peer === 'string') this.queue(() => this.sendSnapshot(m.peer as string));
        return;
      case 'cmd':
        if (typeof m.from === 'string' && typeof m.id === 'string') await this.runCommand(m.from, m.id, m.command);
        return;
    }
  }

  // ---- client -> phones ----------------------------------------------------

  private commandsFor(client: LcuClient): Commands {
    if (!this.commands || this.commands.client !== client) this.commands = new Commands(client);
    return this.commands;
  }

  /** Keeps event order even though champ select views are built asynchronously. */
  private queue(fn: () => Promise<void>): void {
    this.chain = this.chain.then(fn).catch((e: unknown) => this.warn(e as Error));
  }

  /** Sends an event unless it equals the last one of that name (the client repeats itself a lot). */
  private forward(name: string, data: unknown): void {
    const text = JSON.stringify(data ?? null);
    if (this.lastSent.get(name) === text) return;
    this.lastSent.set(name, text);
    this.send({ t: 'event', name, data });
  }

  private hookConnector(): void {
    const c = this.connector;
    const on: [string, (...a: any[]) => void][] = [
      ['connected', () => this.queue(async () => this.forward('client', { connected: true }))],
      ['disconnected', () => this.queue(async () => this.forward('client', { connected: false }))],
      [
        'phase',
        (p: string) =>
          this.queue(async () => {
            // the phone drops these views when the phase changes, so the next value must be sent even if unchanged
            if (this.lastSent.get('phase') !== JSON.stringify(p)) {
              for (const name of ['search', 'readyCheck', 'champSelect']) this.lastSent.delete(name);
            }
            this.forward('phase', p);
          }),
      ],
      ['lobby', (d: unknown) => this.queue(async () => this.forward('lobby', lobbyView(d)))],
      ['search', (d: unknown) => this.queue(async () => this.forward('search', searchView(d)))],
      ['readyCheck', (d: unknown) => this.queue(async () => this.forward('readyCheck', readyCheckView(d)))],
      [
        'champSelect',
        (d: unknown) =>
          this.queue(async () => {
            const client = c.client;
            this.forward('champSelect', client && d ? await champSelectView(d, this.commandsFor(client).data) : null);
          }),
      ],
    ];
    for (const [ev, fn] of on) c.on(ev, fn);
    this.unhook = () => {
      for (const [ev, fn] of on) c.off(ev, fn);
    };
  }

  private async sendSnapshot(peer: string): Promise<void> {
    const client = this.connector.client;
    if (!client) return this.send({ t: 'snapshot', to: peer, data: { client: { connected: false } } });
    try {
      const state = await this.commandsFor(client).state();
      this.send({ t: 'snapshot', to: peer, data: { client: { connected: true }, ...state } });
    } catch (e) {
      this.warn(e as Error);
      this.send({ t: 'snapshot', to: peer, data: { client: { connected: true }, error: 'Could not read the client state' } });
    }
  }

  private async runCommand(peer: string, id: string, command: unknown): Promise<void> {
    const type = command && typeof command === 'object' ? String((command as { type?: unknown }).type) : '?';
    const client = this.connector.client;
    if (!client) {
      this.emit('command', type, false, 'client not running');
      return this.send({ t: 'result', to: peer, id, ok: false, error: 'League is not running on your PC' });
    }
    try {
      const data = await this.commandsFor(client).run(command);
      this.emit('command', type, true);
      this.send({ t: 'result', to: peer, id, ok: true, data: data ?? null });
    } catch (e) {
      const known = e instanceof CommandError || e instanceof LcuError;
      const error = known ? (e as Error).message : 'Something went wrong on your PC';
      if (!known) this.warn(e as Error);
      this.emit('command', type, false, error);
      this.send({ t: 'result', to: peer, id, ok: false, error });
    }
  }
}

/**
 * The relay address(es) to type on the phone. A relay on "localhost" is only
 * reachable from this PC, so it is swapped for this PC's home-network addresses.
 */
export function phoneRelayAddresses(
  relayUrl: string,
  interfaces: NodeJS.Dict<{ address: string; family: string | number; internal: boolean }[]>,
): string[] {
  const u = new URL(relayUrl);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) return [u.toString()];
  // home Wi-Fi/Ethernet first; virtual adapters (WSL, Hyper-V, VirtualBox, VMware, VPNs) last
  const virtual = /vEthernet|WSL|Hyper-V|VirtualBox|VMware|vboxnet|docker|br-|Tailscale|ZeroTier|VPN|TAP|Loopback/i;
  const rank = (name: string, ip: string) =>
    (virtual.test(name) ? 10 : 0) + (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : 2);
  const found: { url: string; rank: number }[] = [];
  for (const [name, list] of Object.entries(interfaces)) {
    for (const a of list ?? []) {
      const v4 = a.family === 'IPv4' || a.family === 4;
      if (!v4 || a.internal || !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)) continue;
      const lan = new URL(u.toString());
      lan.hostname = a.address;
      found.push({ url: lan.toString(), rank: rank(name, a.address) });
    }
  }
  return found.sort((x, y) => x.rank - y.rank).map((f) => f.url);
}
