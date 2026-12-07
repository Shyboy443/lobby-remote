// Connectors and paired phones. Tokens are "<id>.<secret>"; only a SHA-256 hash of
// the secret is stored, so a leaked store file can't be used to log in.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import path from 'node:path';

interface ConnectorRec {
  hash: string;
  createdAt: number;
}
interface DeviceRec {
  connectorId: string;
  hash: string;
  name: string;
  createdAt: number;
}
interface Data {
  connectors: Record<string, ConnectorRec>;
  devices: Record<string, DeviceRec>;
}

export interface DeviceInfo {
  id: string;
  name: string;
  createdAt: number;
}

const hashOf = (secret: string) => createHash('sha256').update(secret).digest('hex');

function newToken(prefix: string): { id: string; secret: string; token: string } {
  const id = prefix + randomBytes(9).toString('base64url');
  const secret = randomBytes(32).toString('base64url');
  return { id, secret, token: `${id}.${secret}` };
}

function splitToken(token: unknown): { id: string; secret: string } | null {
  if (typeof token !== 'string' || token.length > 200) return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  return { id: token.slice(0, dot), secret: token.slice(dot + 1) };
}

function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && timingSafeEqual(x, y);
}

export class Store {
  private data: Data = { connectors: {}, devices: {} };
  private readonly file: string | null;

  /** file = null keeps everything in memory (tests). */
  constructor(file: string | null) {
    this.file = file;
    if (file) {
      try {
        const d = JSON.parse(readFileSync(file, 'utf8')) as Data;
        this.data = { connectors: d.connectors ?? {}, devices: d.devices ?? {} };
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      }
    }
  }

  private save(): void {
    if (!this.file) return;
    mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    writeFileSync(tmp, JSON.stringify(this.data), { mode: 0o600 });
    renameSync(tmp, this.file); // atomic: a crash never leaves half a file
  }

  createConnector(): { connectorId: string; token: string } {
    const t = newToken('c_');
    this.data.connectors[t.id] = { hash: hashOf(t.secret), createdAt: Date.now() };
    this.save();
    return { connectorId: t.id, token: t.token };
  }

  verifyConnector(token: unknown): string | null {
    const p = splitToken(token);
    if (!p || !Object.hasOwn(this.data.connectors, p.id)) return null;
    return sameHash(this.data.connectors[p.id].hash, hashOf(p.secret)) ? p.id : null;
  }

  createDevice(connectorId: string, name: string): { deviceId: string; token: string } {
    const t = newToken('d_');
    this.data.devices[t.id] = { connectorId, hash: hashOf(t.secret), name, createdAt: Date.now() };
    this.save();
    return { deviceId: t.id, token: t.token };
  }

  verifyDevice(token: unknown): { deviceId: string; connectorId: string } | null {
    const p = splitToken(token);
    if (!p || !Object.hasOwn(this.data.devices, p.id)) return null;
    const d = this.data.devices[p.id];
    if (!Object.hasOwn(this.data.connectors, d.connectorId)) return null;
    return sameHash(d.hash, hashOf(p.secret)) ? { deviceId: p.id, connectorId: d.connectorId } : null;
  }

  listDevices(connectorId: string): DeviceInfo[] {
    return Object.entries(this.data.devices)
      .filter(([, d]) => d.connectorId === connectorId)
      .map(([id, d]) => ({ id, name: d.name, createdAt: d.createdAt }));
  }

  /** Removes a device, but only if it belongs to this connector. */
  revokeDevice(connectorId: string, deviceId: string): boolean {
    const d = Object.hasOwn(this.data.devices, deviceId) ? this.data.devices[deviceId] : undefined;
    if (!d || d.connectorId !== connectorId) return false;
    delete this.data.devices[deviceId];
    this.save();
    return true;
  }
}
