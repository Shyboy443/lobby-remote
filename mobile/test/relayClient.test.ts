// The phone's RelayClient against the real relay (Node's built-in WebSocket),
// with a scripted connector from the relay's test helpers.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startRelay } from '../../relay/src/relay.ts';
import { helloConnector } from '../../relay/test/helpers.ts';
import { RelayClient } from '../src/relayClient.ts';
import type { Msg } from '../../shared/protocol.ts';
import type { ConnStatus } from '../src/logic.ts';

function phone(url: string, token: string | null = null) {
  const statuses: ConnStatus[] = [];
  const messages: Msg[] = [];
  const tokens: (string | null)[] = [];
  const client = new RelayClient({
    url, token, deviceName: 'Test phone',
    onStatus: (s) => statuses.push(s),
    onMessage: (m) => messages.push(m),
    onToken: (t) => tokens.push(t),
    retryMinMs: 50, retryMaxMs: 200, commandTimeoutMs: 1000,
  });
  return { client, statuses, messages, tokens };
}

async function until(check: () => boolean, ms = 2000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

test('pair, run a command, reconnect with the token, and get unpaired on revoke', async (t) => {
  const relay = await startRelay({ port: 0, host: '127.0.0.1', storeFile: null, log: () => {} });
  t.after(() => relay.close());
  const url = `ws://127.0.0.1:${relay.port}/ws`;
  const pc = await helloConnector(url);
  t.after(() => pc.c.close());

  // wrong code: rejected with the relay's message, still unpaired
  const bad = phone(url);
  await assert.rejects(bad.client.pair('AAAA-AAAA'), /code/i);
  bad.client.close();

  pc.c.send({ t: 'pairCode' });
  const code = String((await pc.c.next('pairCode')).code);
  const a = phone(url);
  await a.client.pair(code);
  assert.equal(a.tokens.length, 1);
  const token = a.tokens[0]!;
  assert.equal(a.statuses.at(-1), 'online');
  assert.deepEqual(a.messages[0], { t: 'connector', online: true });

  // command round trip; the connector answers both ok and error
  const joined = await pc.c.next('phoneJoined');
  const r1 = a.client.command({ type: 'state' });
  const cmd = await pc.c.next('cmd');
  pc.c.send({ t: 'result', to: joined.peer, id: cmd.id, ok: true, data: { phase: 'Lobby' } });
  assert.deepEqual(await r1, { phase: 'Lobby' });
  const r2 = a.client.command({ type: 'accept' });
  const cmd2 = await pc.c.next('cmd');
  pc.c.send({ t: 'result', to: joined.peer, id: cmd2.id, ok: false, error: 'No match to accept' });
  await assert.rejects(r2, /No match to accept/);

  // events reach the phone
  pc.c.send({ t: 'event', name: 'phase', data: 'Matchmaking' });
  await until(() => a.messages.some((m) => m.t === 'event' && m.data === 'Matchmaking'));

  // no answer: times out
  await assert.rejects(a.client.command({ type: 'state' }), /did not answer/);
  a.client.close();

  // a new app start logs in with the saved token
  const b = phone(url, token);
  b.client.connect();
  await until(() => b.statuses.includes('online'));
  await pc.c.next('phoneJoined');

  // the PC revokes this phone: the app drops its token and goes back to pairing
  pc.c.send({ t: 'devices' });
  const list = (await pc.c.next('devices', (m) => Array.isArray(m.list) && m.list.length === 1)).list as { id: string }[];
  pc.c.send({ t: 'revoke', deviceId: list[0].id });
  await until(() => b.tokens.includes(null));
  assert.equal(b.statuses.at(-1), 'unpaired');
  b.client.close();
});

test('an unreachable relay rejects pairing with a clear message', async () => {
  const a = phone('ws://127.0.0.1:1/ws');
  await assert.rejects(a.client.pair('ABCD-EFGH'), /reach the relay/);
  a.client.close();
});
