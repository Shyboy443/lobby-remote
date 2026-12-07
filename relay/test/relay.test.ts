import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startRelay, type Relay, type RelayOptions } from '../src/relay.ts';
import { Store } from '../src/store.ts';
import { TestClient, helloConnector, pairPhone } from './helpers.ts';

let relay: Relay;
let url: string;
const clients: TestClient[] = [];

async function boot(opts: RelayOptions = {}) {
  relay = await startRelay({ port: 0, host: '127.0.0.1', ...opts });
  url = `ws://127.0.0.1:${relay.port}/ws`;
}
async function client() {
  const c = await TestClient.connect(url);
  clients.push(c);
  return c;
}
const track = <T extends { c?: TestClient; p?: TestClient }>(x: T) => {
  if (x.c) clients.push(x.c);
  if (x.p) clients.push(x.p);
  return x;
};

beforeEach(() => boot());
afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await relay.close();
});

// ---- store -----------------------------------------------------------------

test('store keeps only hashes, survives a restart, and rejects bad tokens', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'relay-store-'));
  try {
    const file = path.join(dir, 'store.json');
    const s = new Store(file);
    const c = s.createConnector();
    const d = s.createDevice(c.connectorId, 'Pixel');
    const text = readFileSync(file, 'utf8');
    assert.ok(!text.includes(c.token.split('.')[1]), 'connector secret must not be stored');
    assert.ok(!text.includes(d.token.split('.')[1]), 'device secret must not be stored');

    const again = new Store(file);
    assert.equal(again.verifyConnector(c.token), c.connectorId);
    assert.deepEqual(again.verifyDevice(d.token), { deviceId: d.deviceId, connectorId: c.connectorId });
    assert.equal(again.verifyConnector(c.connectorId + '.wrong'), null);
    assert.equal(again.verifyConnector('__proto__.x'), null);
    assert.equal(again.verifyConnector('constructor.x'), null);
    assert.equal(again.verifyDevice(c.token), null, 'a connector token is not a device token');
    assert.equal(again.verifyConnector(42), null);
    assert.equal(again.revokeDevice('c_other', d.deviceId), false, 'only the owner can revoke');
    assert.equal(again.revokeDevice(c.connectorId, d.deviceId), true);
    assert.equal(new Store(file).verifyDevice(d.token), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---- connectors ---------------------------------------------------------------

test('a new connector gets a token; it can come back with it; a bad token is refused', async () => {
  const a = track(await helloConnector(url));
  assert.match(a.connectorId, /^c_/);
  assert.ok(a.token.startsWith(a.connectorId + '.'));
  a.c.close();

  const b = track(await helloConnector(url, a.token));
  assert.equal(b.connectorId, a.connectorId);
  assert.equal(b.c.received[0].token, undefined, 'no new token for a known connector');

  const bad = await client();
  bad.send({ t: 'hello', role: 'connector', token: a.connectorId + '.nope' });
  assert.equal((await bad.next('error')).code, 'bad_token');
  assert.equal((await bad.waitClosed()).code, 4001);
});

test('the same connector connecting twice replaces the old socket', async () => {
  const a = track(await helloConnector(url));
  const b = track(await helloConnector(url, a.token));
  assert.equal((await a.c.waitClosed()).code, 4002);
  assert.equal(b.c.closed, null);
});

// ---- pairing --------------------------------------------------------------------

test('pairing: code works once, case and dashes do not matter, phone gets a token', async () => {
  const a = track(await helloConnector(url));
  a.c.send({ t: 'pairCode' });
  const pc = await a.c.next('pairCode');
  assert.match(String(pc.code), /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  assert.ok(Number(pc.expiresAt) > Date.now());

  const p = await client();
  p.send({ t: 'pair', code: String(pc.code).replace('-', '').toLowerCase(), name: 'My phone' });
  const paired = await p.next('paired');
  assert.match(String(paired.token), /^d_/);
  assert.equal(paired.connectorOnline, true);
  await a.c.next('phoneJoined');
  const note = await a.c.next('paired');
  assert.equal(note.name, 'My phone');
  const devs = await a.c.next('devices');
  assert.deepEqual((devs.list as any[]).map((d) => [d.name, d.online]), [['My phone', true]]);

  const p2 = await client();
  p2.send({ t: 'pair', code: pc.code });
  assert.equal((await p2.next('error')).code, 'bad_code', 'a code works only once');

  // and the paired phone can log in again with its token
  const again = await client();
  again.send({ t: 'hello', role: 'phone', token: paired.token });
  assert.equal((await again.next('welcome')).deviceId, paired.deviceId);
});

test('a new code replaces the previous one', async () => {
  const a = track(await helloConnector(url));
  a.c.send({ t: 'pairCode' });
  const first = await a.c.next('pairCode');
  a.c.send({ t: 'pairCode' });
  await a.c.next('pairCode');
  const p = await client();
  p.send({ t: 'pair', code: first.code });
  assert.equal((await p.next('error')).code, 'bad_code');
});

test('expired codes are refused', async () => {
  await relay.close();
  await boot({ pairCodeTtlMs: 30 });
  const a = track(await helloConnector(url));
  a.c.send({ t: 'pairCode' });
  const pc = await a.c.next('pairCode');
  await new Promise((r) => setTimeout(r, 60));
  const p = await client();
  p.send({ t: 'pair', code: pc.code });
  assert.equal((await p.next('error')).code, 'bad_code');
});

test('guessing codes is rate limited per IP', async () => {
  await relay.close();
  await boot({ pairFailuresPerIp: 3 });
  const a = track(await helloConnector(url));
  a.c.send({ t: 'pairCode' });
  const real = String((await a.c.next('pairCode')).code);
  const p = await client();
  for (let i = 0; i < 3; i++) {
    p.send({ t: 'pair', code: 'AAAA-AAA' + i });
    assert.equal((await p.next('error')).code, 'bad_code');
  }
  // even the right code is refused once the limit is hit
  p.send({ t: 'pair', code: real });
  assert.equal((await p.next('error')).code, 'rate_limited');
  assert.equal((await p.waitClosed()).code, 4029);
});

// ---- routing --------------------------------------------------------------------

test('commands go phone -> its connector, results go back only to that phone', async () => {
  const a = track(await helloConnector(url));
  const { p } = track(await pairPhone(url, a.c));
  const joined = await a.c.next('phoneJoined');

  p.send({ t: 'cmd', id: 'r1', command: { type: 'state' } });
  const cmd = await a.c.next('cmd');
  assert.deepEqual(cmd, { t: 'cmd', id: 'r1', from: joined.peer, command: { type: 'state' } });

  a.c.send({ t: 'result', to: cmd.from, id: 'r1', ok: true, data: { phase: 'None' } });
  assert.deepEqual(await p.next('result'), { t: 'result', id: 'r1', ok: true, data: { phase: 'None' } });

  a.c.send({ t: 'result', to: cmd.from, id: 'r2', ok: false, error: 'nope', data: { leaked: true } });
  assert.deepEqual(await p.next('result'), { t: 'result', id: 'r2', ok: false, error: 'nope' });
});

test("a connector can't reach another connector's phones", async () => {
  const a = track(await helloConnector(url));
  const b = track(await helloConnector(url));
  const { p } = track(await pairPhone(url, a.c));
  const joined = await a.c.next('phoneJoined');

  b.c.send({ t: 'result', to: joined.peer, id: 'x', ok: true, data: 'evil' });
  b.c.send({ t: 'snapshot', to: joined.peer, data: 'evil' });
  b.c.send({ t: 'event', name: 'phase', data: 'evil' });
  b.c.send({ t: 'revoke', deviceId: (await a.c.next('paired')).deviceId });
  await b.c.next('devices');

  a.c.send({ t: 'event', name: 'phase', data: 'Lobby' });
  assert.equal((await p.next('event')).data, 'Lobby', 'first event the phone sees is from its own PC');
  assert.ok(!p.received.some((m) => JSON.stringify(m).includes('evil')));
  assert.equal(p.closed, null, 'phone was not revoked by the other connector');
});

test('events: known names are passed to every phone, unknown ones are dropped', async () => {
  const a = track(await helloConnector(url));
  const one = track(await pairPhone(url, a.c));
  const two = track(await pairPhone(url, a.c));
  a.c.send({ t: 'event', name: 'rawLcu', data: { secret: 1 } });
  a.c.send({ t: 'event', name: 'champSelect', data: { myTurn: 'pick' } });
  for (const ph of [one.p, two.p]) {
    const e = await ph.next('event');
    assert.equal(e.name, 'champSelect');
    assert.ok(!ph.received.some((m) => m.name === 'rawLcu'));
  }
});

test('phones hear when the PC goes offline and commands then fail fast', async () => {
  const a = track(await helloConnector(url));
  const { p, token } = track(await pairPhone(url, a.c));
  a.c.close();
  assert.equal((await p.next('connector')).online, false);
  p.send({ t: 'cmd', id: 'q', command: { type: 'accept' } });
  const r = await p.next('result');
  assert.equal(r.ok, false);
  assert.match(String(r.error), /offline/);

  const back = track(await helloConnector(url, a.token));
  assert.equal((await p.next('connector')).online, true);
  await back.c.next('phoneJoined'); // the PC learns about phones already connected
  assert.ok(token);
});

test('revoking a phone disconnects it and its token stops working', async () => {
  const a = track(await helloConnector(url));
  const { p, deviceId, token } = track(await pairPhone(url, a.c));
  a.c.send({ t: 'revoke', deviceId });
  assert.equal((await p.next('error')).code, 'revoked');
  assert.equal((await p.waitClosed()).code, 4003);
  const list = await a.c.next('devices', (m) => (m.list as unknown[]).length === 0);
  assert.deepEqual(list.list, []);

  const again = await client();
  again.send({ t: 'hello', role: 'phone', token });
  assert.equal((await again.next('error')).code, 'bad_token');
});

// ---- abuse ----------------------------------------------------------------------

test('anything before hello is refused; garbage is refused; silence times out', async () => {
  const c1 = await client();
  c1.send({ t: 'cmd', id: '1', command: { type: 'accept' } });
  assert.equal((await c1.next('error')).code, 'not_authenticated');
  assert.equal((await c1.waitClosed()).code, 4001);

  const c2 = await client();
  c2.send('not json');
  assert.equal((await c2.next('error')).code, 'bad_request');
  c2.send({ t: 'hello', role: 'phone', token: 'd_x.y' });
  assert.equal((await c2.next('error')).code, 'bad_token');

  await relay.close();
  await boot({ helloTimeoutMs: 50 });
  const c3 = await client();
  assert.equal((await c3.next('error')).code, 'timeout');
  assert.equal((await c3.waitClosed()).code, 4001);
});

test('oversized messages close the connection', async () => {
  const c = await client();
  c.send({ t: 'hello', pad: 'x'.repeat(70 * 1024) });
  // the relay drops the socket; the client sees 1009 or an abrupt 1006
  assert.ok([1006, 1009].includes((await c.waitClosed()).code));
});

test('commands are rate limited per phone', async () => {
  await relay.close();
  await boot({ commandsPerSecond: 3 });
  const a = track(await helloConnector(url));
  const { p } = track(await pairPhone(url, a.c));
  for (let i = 0; i < 5; i++) p.send({ t: 'cmd', id: String(i), command: { type: 'state' } });
  const r3 = await p.next('result', (m) => m.id === '3');
  assert.equal(r3.error, 'Slow down');
  await a.c.next('cmd', (m) => m.id === '2');
  assert.ok(!a.c.received.some((m) => m.t === 'cmd' && (m.id === '3' || m.id === '4')));
});

test('health check, and only /ws upgrades', async () => {
  const res = await fetch(`http://127.0.0.1:${relay.port}/health`);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).ok, true);
  await assert.rejects(TestClient.connect(`ws://127.0.0.1:${relay.port}/other`));
});

test('serves the phone app build read-only, and nothing outside its folder', async (t) => {
  const { mkdtempSync, writeFileSync, mkdirSync, rmSync } = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'lr-web-'));
  mkdirSync(path.join(dir, 'app'));
  writeFileSync(path.join(dir, 'app', 'index.html'), '<h1>app</h1>');
  writeFileSync(path.join(dir, 'secret.txt'), 'nope');
  const relay = await startRelay({ port: 0, host: '127.0.0.1', storeFile: null, webDir: path.join(dir, 'app') });
  t.after(async () => {
    await relay.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${relay.port}`;
  const home = await fetch(`${base}/`);
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type') ?? '', /text\/html/);
  assert.equal(await home.text(), '<h1>app</h1>');
  assert.equal((await fetch(`${base}/..%2Fsecret.txt`)).status, 404);
  assert.equal((await fetch(`${base}/%2e%2e/secret.txt`)).status, 404);
  assert.equal((await fetch(`${base}/missing.js`)).status, 404);
  assert.equal((await fetch(`${base}/`, { method: 'POST' })).status, 404);
  assert.equal((await fetch(`${base}/health`)).status, 200);
});

test('a fixed password set by the PC pairs phones again and again; wrong ones count as failures', async () => {
  const a = await helloConnector(url);
  a.c.send({ t: 'setPassword', password: 'ab' });
  assert.equal((await a.c.next('error')).code, 'bad_password');
  a.c.send({ t: 'setPassword', password: 'sample123' });
  await a.c.next('passwordSet');

  for (const typed of ['sample123', 'SAMPLE-123']) {
    const p = await TestClient.connect(url);
    p.send({ t: 'pair', code: typed, name: 'iPhone' });
    const paired = await p.next('paired');
    assert.equal(typeof paired.token, 'string');
    await a.c.next('phoneJoined');
    p.close();
  }

  // another PC can't take the same password
  const b = await helloConnector(url);
  b.c.send({ t: 'setPassword', password: 'Sample123' });
  assert.equal((await b.c.next('error')).code, 'password_taken');

  // changing it drops the old one
  a.c.send({ t: 'setPassword', password: 'newpass99' });
  await a.c.next('passwordSet');
  const old = await TestClient.connect(url);
  old.send({ t: 'pair', code: 'sample123' });
  assert.equal((await old.next('error')).code, 'bad_code');
  old.close();
  a.c.close();
  b.c.close();
});
