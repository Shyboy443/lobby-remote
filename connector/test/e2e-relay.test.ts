// Whole chain: fake League client <- Connector + RelayLink -> relay -> phone.

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { FakeLcu, champSelectSession } from './fake-lcu.ts';
import { Connector } from '../src/connector.ts';
import { RelayLink, checkRelayUrl } from '../src/relay-link.ts';
import type { Credentials } from '../src/discovery.ts';
import { startRelay, type Relay } from '../../relay/src/relay.ts';
import { TestClient } from '../../relay/test/helpers.ts';

let fake: FakeLcu;
let relay: Relay;
let url: string;
let dir: string;
let creds: Credentials | null;
let conn: Connector;
let link: RelayLink;
const phones: TestClient[] = [];

/** Next event of that name matching the test ('error' events don't reject it, unlike events.once). */
function nextEvent<T extends unknown[]>(em: RelayLink, name: string, ok: (...a: T) => boolean = () => true, ms = 3000): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      em.off(name, fn);
      reject(new Error(`no "${name}" event`));
    }, ms);
    const fn = (...a: unknown[]) => {
      if (!ok(...(a as T))) return;
      clearTimeout(t);
      em.off(name, fn);
      resolve(a as T);
    };
    em.on(name, fn);
  });
}

function newLink(): RelayLink {
  const l = new RelayLink({ url, connector: conn, tokenFile: path.join(dir, 'connector.json'), retryMinMs: 20, retryMaxMs: 100 });
  l.on('error', () => {});
  return l;
}

async function pair(): Promise<TestClient> {
  link.requestPairCode();
  const [code] = await once(link, 'pairCode');
  const p = await TestClient.connect(url);
  phones.push(p);
  p.send({ t: 'pair', code, name: 'Test phone' });
  await p.next('paired');
  return p;
}

beforeEach(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'lr-e2e-'));
  fake = new FakeLcu();
  await fake.listen();
  relay = await startRelay({ port: 0, host: '127.0.0.1' });
  url = `ws://127.0.0.1:${relay.port}/ws`;
  creds = fake.creds;
  conn = new Connector({ discover: async () => creds, retryMs: 20 });
  conn.on('error', () => {});
  link = newLink();
  conn.start();
  await conn.waitForConnection(2000);
  await fake.waitForSubscriber();
  link.start();
  await once(link, 'ready');
});

afterEach(async () => {
  for (const p of phones.splice(0)) p.close();
  link.stop();
  conn.stop();
  await relay.close();
  await fake.close();
  rmSync(dir, { recursive: true, force: true });
});

test('relay URL must be wss, except ws to localhost', () => {
  assert.doesNotThrow(() => checkRelayUrl('wss://relay.example.com/ws'));
  assert.doesNotThrow(() => checkRelayUrl('ws://localhost:8787/ws'));
  assert.doesNotThrow(() => checkRelayUrl('ws://127.0.0.1:8787/ws'));
  assert.throws(() => checkRelayUrl('ws://relay.example.com/ws'), /wss/);
  assert.throws(() => checkRelayUrl('http://localhost/ws'), /wss/);
  assert.throws(() => checkRelayUrl('nonsense'), /valid/);
});

test('pair, get a snapshot, run commands, receive live events', async () => {
  const p = await pair();
  const snap = await p.next('snapshot');
  assert.equal((snap.data as any).client.connected, true);
  assert.equal((snap.data as any).phase, 'None');
  assert.equal((snap.data as any).summoner.gameName, 'Tester');

  p.send({ t: 'cmd', id: 'a', command: { type: 'createLobby', queue: 'draft' } });
  assert.deepEqual(await p.next('result'), { t: 'result', id: 'a', ok: true, data: { queueId: 400 } });
  assert.deepEqual(fake.requests.find((r) => r.method === 'POST')?.body, { queueId: 400 });

  // live events arrive as trimmed views
  fake.push('/lol-gameflow/v1/gameflow-phase', 'Update', 'ChampSelect');
  assert.equal((await p.next('event', (m) => m.name === 'phase')).data, 'ChampSelect');
  fake.phase = 'ChampSelect';
  fake.session = champSelectSession();
  fake.push('/lol-champ-select/v1/session', 'Update', fake.session);
  const cs = (await p.next('event', (m) => m.name === 'champSelect')).data as any;
  assert.equal(cs.myTurn, 'ban');
  assert.equal(cs.theirTeam[0].champion, 'Yasuo');
  assert.deepEqual(cs.bans.theirs, ['Yone']);

  p.send({ t: 'cmd', id: 'b', command: { type: 'ban', champion: 'yone', lock: true } });
  assert.equal((await p.next('result', (m) => m.id === 'b')).ok, true);
});

test('raw client secrets never reach the phone', async () => {
  const p = await pair();
  await p.next('snapshot');
  p.send({ t: 'cmd', id: 'a', command: { type: 'createLobby', queue: 'solo' } });
  await p.next('result');
  fake.push('/lol-lobby/v2/lobby', 'Update', fake.lobby);
  const ev = await p.next('event', (m) => m.name === 'lobby');
  assert.deepEqual(ev.data, {
    queueId: 420, members: 1, isCustom: false, canStartSearch: true, myRoles: { first: 'JUNGLE', second: 'MIDDLE' },
  });
  // the client repeats identical updates; the phone gets each change once
  fake.push('/lol-lobby/v2/lobby', 'Update', fake.lobby);
  fake.push('/lol-lobby/v2/lobby', 'Update', fake.lobby);
  fake.push('/lol-gameflow/v1/gameflow-phase', 'Update', 'Lobby');
  await p.next('event', (m) => m.name === 'phase');
  assert.equal(p.received.filter((m) => m.t === 'event' && m.name === 'lobby').length, 1);
  p.send({ t: 'cmd', id: 's', command: { type: 'state' } });
  await p.next('result', (m) => m.id === 's');
  const everything = JSON.stringify(p.received);
  assert.ok(!everything.includes('SECRET'), 'no JWT / puuid in anything the phone received');
});

test('after a phase change, an unchanged queue update is sent again (the phone cleared it)', async () => {
  const p = await pair();
  await p.next('snapshot');
  const search = { timeInQueue: 42, estimatedQueueTime: 95, searchState: 'Searching' };
  const searchEvents = () => p.received.filter((m) => m.t === 'event' && m.name === 'search').length;
  fake.push('/lol-matchmaking/v1/search', 'Update', search);
  fake.push('/lol-gameflow/v1/gameflow-phase', 'Update', 'Matchmaking');
  await p.next('event', (m) => m.name === 'phase' && m.data === 'Matchmaking');
  assert.equal(searchEvents(), 1);
  fake.push('/lol-gameflow/v1/gameflow-phase', 'Update', 'ReadyCheck');
  await p.next('event', (m) => m.name === 'phase' && m.data === 'ReadyCheck');
  // someone declined: back in the queue with the same numbers
  fake.push('/lol-gameflow/v1/gameflow-phase', 'Update', 'Matchmaking');
  fake.push('/lol-matchmaking/v1/search', 'Update', search);
  await p.next('event', (m) => m.name === 'search');
  assert.equal(searchEvents(), 2);
});

test('with a fixed password, phones pair with it every time it reconnects', async () => {
  link.stop();
  link = new RelayLink({
    url, connector: conn, tokenFile: path.join(dir, 'connector.json'), password: 'sample123', retryMinMs: 20, retryMaxMs: 100,
  });
  link.on('error', () => {});
  const set = nextEvent(link, 'passwordSet');
  link.start();
  await set;
  for (let i = 0; i < 2; i++) {
    const p = await TestClient.connect(url);
    phones.push(p);
    p.send({ t: 'pair', code: 'Sample123', name: `iPhone ${i}` });
    await p.next('paired');
    assert.equal((await p.next('snapshot') as any).data.summoner.gameName, 'Tester');
  }
});

test('bad and dangerous commands are refused by the PC', async () => {
  const p = await pair();
  p.send({ t: 'cmd', id: 'x', command: { type: 'request', method: 'DELETE', path: '/lol-login/v1/session' } });
  const r = await p.next('result', (m) => m.id === 'x');
  assert.equal(r.ok, false);
  assert.match(String(r.error), /Unknown command/);
  p.send({ t: 'cmd', id: 'y', command: { type: 'accept' } });
  assert.match(String((await p.next('result', (m) => m.id === 'y')).error), /ReadyCheck/);
  assert.ok(!fake.requests.some((r) => r.path.includes('lol-login')));
});

test('phone is told when League closes; commands then fail clearly', async () => {
  const p = await pair();
  await p.next('snapshot');
  creds = null; // the client "quits"
  fake.dropSockets();
  const ev = await p.next('event', (m) => m.name === 'client');
  assert.deepEqual(ev.data, { connected: false });
  p.send({ t: 'cmd', id: 'z', command: { type: 'state' } });
  assert.match(String((await p.next('result', (m) => m.id === 'z')).error), /League is not running/);

  creds = fake.creds; // it starts again
  assert.deepEqual((await p.next('event', (m) => m.name === 'client')).data, { connected: true });
});

test('the PC keeps its identity across restarts, so paired phones keep working', async () => {
  const p = await pair();
  const saved = JSON.parse(readFileSync(path.join(dir, 'connector.json'), 'utf8'));
  assert.equal(saved.relayUrl, url);
  assert.match(saved.token, /^c_/);

  link.stop();
  assert.equal((await p.next('connector', (m) => m.online === false)).online, false);
  link = newLink();
  link.start();
  await once(link, 'ready');
  assert.equal((await p.next('connector', (m) => m.online === true)).online, true);
  p.send({ t: 'cmd', id: 'r', command: { type: 'state' } });
  assert.equal((await p.next('result', (m) => m.id === 'r')).ok, true);
});

test('revoking from the PC removes the phone', async () => {
  const p = await pair();
  const listed = nextEvent<[{ id: string }[]]>(link, 'devices', (l) => l.length === 1);
  link.requestDevices();
  const [list] = await listed;
  const emptied = nextEvent<[unknown[]]>(link, 'devices', (l) => l.length === 0);
  link.revoke(list[0].id);
  assert.equal((await p.waitClosed()).code, 4003);
  assert.deepEqual((await emptied)[0], []);
});

test('if the relay forgets the PC, the saved token is dropped and it registers again', async () => {
  link.stop();
  // a relay with an empty store (e.g. its data was wiped)
  await relay.close();
  relay = await startRelay({ port: 0, host: '127.0.0.1' });
  const oldFile = path.join(dir, 'connector.json');
  const oldToken = JSON.parse(readFileSync(oldFile, 'utf8')).token;
  url = `ws://127.0.0.1:${relay.port}/ws`;
  // same URL as saved, so the link offers the old token
  const { writeFileSync } = await import('node:fs');
  writeFileSync(oldFile, JSON.stringify({ relayUrl: new URL(url).toString(), token: oldToken }));
  link = newLink();
  const warned = nextEvent<[Error]>(link, 'error');
  link.start();
  await nextEvent(link, 'ready');
  assert.match((await warned)[0].message, /Pair your phone again/);
  assert.ok(existsSync(oldFile));
  assert.notEqual(JSON.parse(readFileSync(oldFile, 'utf8')).token, oldToken);
});
