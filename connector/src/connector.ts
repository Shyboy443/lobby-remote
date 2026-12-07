// Keeps a live link to the League client: waits for it to start, subscribes to the
// events the phone app needs, and reconnects when the client restarts.

import { EventEmitter } from 'node:events';
import { findCredentials, type Credentials } from './discovery.ts';
import { LcuClient, LcuSocket, type LcuEvent } from './lcu.ts';

/** API paths whose changes the phone app cares about. */
export const WATCHED_URIS = [
  '/lol-gameflow/v1/gameflow-phase',
  '/lol-lobby/v2/lobby',
  '/lol-matchmaking/v1/search',
  '/lol-matchmaking/v1/ready-check',
  '/lol-champ-select/v1/session',
];

export interface ConnectorOptions {
  /** How to find the client. Defaults to the lockfile / process scan. */
  discover?: () => Promise<Credentials | null>;
  /** Delay between attempts while the client is not running. */
  retryMs?: number;
  /** Paths to subscribe to; [] means every event. */
  uris?: string[];
}

/**
 * Events:
 *  'connected' (LcuClient)   'disconnected' ()
 *  'event' (LcuEvent)        every subscribed event
 *  'phase' (string)          gameflow phase: None, Lobby, Matchmaking, ReadyCheck, ChampSelect, InProgress, ...
 *  'lobby' | 'search' | 'readyCheck' | 'champSelect' (data | null when it ends)
 *  'error' (Error)           non-fatal problems
 */
export class Connector extends EventEmitter {
  client: LcuClient | null = null;
  private socket: LcuSocket | null = null;
  private stopped = true;
  private generation = 0;
  private timer: NodeJS.Timeout | null = null;
  private readonly discover: () => Promise<Credentials | null>;
  private readonly retryMs: number;
  private readonly uris: string[];

  constructor(opts: ConnectorOptions = {}) {
    super();
    this.discover = opts.discover ?? (() => findCredentials());
    this.retryMs = opts.retryMs ?? 3000;
    this.uris = opts.uris ?? WATCHED_URIS;
  }

  get connected(): boolean {
    return this.client !== null;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.generation++;
    void this.attempt(this.generation);
  }

  stop(): void {
    this.stopped = true;
    this.generation++; // an attempt still in flight sees this and gives up
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const wasConnected = this.client !== null;
    this.client = null;
    const s = this.socket;
    this.socket = null;
    s?.removeAllListeners();
    s?.close();
    if (wasConnected) this.emit('disconnected');
  }

  /** Resolves with the client once connected (or right away if already connected). */
  waitForConnection(timeoutMs = 0): Promise<LcuClient> {
    if (this.client) return Promise.resolve(this.client);
    return new Promise((resolve, reject) => {
      let t: NodeJS.Timeout | null = null;
      const onConnected = (c: LcuClient) => {
        if (t) clearTimeout(t);
        resolve(c);
      };
      this.once('connected', onConnected);
      if (timeoutMs > 0) {
        t = setTimeout(() => {
          this.off('connected', onConnected);
          reject(new Error('League client not found. Is it running and are you logged in?'));
        }, timeoutMs);
      }
    });
  }

  /** Reports a non-fatal problem without crashing when nobody listens for 'error'. */
  private warn(err: Error): void {
    if (this.listenerCount('error') > 0) this.emit('error', err);
  }

  private schedule(gen: number): void {
    if (gen !== this.generation) return;
    this.timer = setTimeout(() => void this.attempt(gen), this.retryMs);
  }

  private async attempt(gen: number): Promise<void> {
    this.timer = null;
    if (gen !== this.generation) return;
    let creds: Credentials | null = null;
    try {
      creds = await this.discover();
    } catch (e) {
      this.warn(e as Error);
    }
    if (gen !== this.generation) return;
    if (!creds) return this.schedule(gen);

    const socket = new LcuSocket();
    try {
      await socket.open(creds, this.uris);
    } catch {
      // client still starting up, or the lockfile is stale
      socket.removeAllListeners();
      socket.close();
      return this.schedule(gen);
    }
    if (gen !== this.generation) {
      socket.removeAllListeners();
      socket.close();
      return;
    }
    this.socket = socket;
    this.client = new LcuClient(creds);
    socket.on('event', (ev: LcuEvent) => this.dispatch(ev));
    socket.on('error', (err: Error) => this.warn(err));
    socket.on('close', () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.client = null;
      this.emit('disconnected');
      this.schedule(gen);
    });
    this.emit('connected', this.client);
  }

  private dispatch(ev: LcuEvent): void {
    this.emit('event', ev);
    const gone = ev.eventType === 'Delete';
    switch (ev.uri) {
      case '/lol-gameflow/v1/gameflow-phase':
        this.emit('phase', gone ? 'None' : String(ev.data));
        break;
      case '/lol-lobby/v2/lobby':
        this.emit('lobby', gone ? null : ev.data);
        break;
      case '/lol-matchmaking/v1/search':
        this.emit('search', gone ? null : ev.data);
        break;
      case '/lol-matchmaking/v1/ready-check':
        this.emit('readyCheck', gone ? null : ev.data);
        break;
      case '/lol-champ-select/v1/session':
        this.emit('champSelect', gone ? null : ev.data);
        break;
    }
  }
}
