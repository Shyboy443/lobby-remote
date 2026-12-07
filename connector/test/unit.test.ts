import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLockfile, parseCommandLine } from '../src/discovery.ts';
import { resolveByName } from '../src/gamedata.ts';
import { findMyAction, findMyPendingPick } from '../src/champselect.ts';
import { parseCommand, parseQueue, parseRole, CommandError } from '../src/commands.ts';
import { topicFor } from '../src/lcu.ts';
import { CHAMPIONS, champSelectSession } from './fake-lcu.ts';

test('parseLockfile reads the five fields', () => {
  assert.deepEqual(parseLockfile('LeagueClient:12345:54321:abcDEF_123:https\n'), {
    pid: 12345, port: 54321, password: 'abcDEF_123', protocol: 'https',
  });
});

test('parseLockfile rejects broken files', () => {
  assert.throws(() => parseLockfile('LeagueClient:1:2'));
  assert.throws(() => parseLockfile('LeagueClient:x:2:pw:https'));
  assert.throws(() => parseLockfile('LeagueClient:1:99999:pw:https'));
  assert.throws(() => parseLockfile('LeagueClient:1:2:pw:ftp'));
});

test('parseCommandLine reads port and token, quoted or not', () => {
  const cmd = '"C:/Riot Games/League of Legends/LeagueClientUx.exe" "--riotclient-auth-token=zzz" "--app-port=61234" "--remoting-auth-token=Tok_en-1" --app-pid=4321';
  assert.deepEqual(parseCommandLine(cmd), { pid: 4321, port: 61234, password: 'Tok_en-1', protocol: 'https' });
  assert.equal(parseCommandLine('LeagueClientUx.exe --app-port=1'), null);
  assert.equal(parseCommandLine('notepad.exe'), null);
});

test('resolveByName: exact, alias, prefix, punctuation, ids', () => {
  const items = CHAMPIONS.filter((c) => c.id > 0);
  assert.equal(resolveByName('lee sin', items, 'champion').id, 64);
  assert.equal(resolveByName('LeeSin', items, 'champion').id, 64);
  assert.equal(resolveByName('monkeyking', items, 'champion').id, 62);
  assert.equal(resolveByName('khazix', items, 'champion').id, 121);
  assert.equal(resolveByName('wuk', items, 'champion').id, 62);
  assert.equal(resolveByName('Yasuo', items, 'champion').id, 157); // exact beats the "Yasuo/Yone" prefix clash
  assert.equal(resolveByName(412, items, 'champion').name, 'Thresh');
  assert.equal(resolveByName('412', items, 'champion').name, 'Thresh');
  assert.throws(() => resolveByName('y', items, 'champion'), /several/);
  assert.throws(() => resolveByName('teemo', items, 'champion'), /No champion/);
  assert.throws(() => resolveByName(9999, items, 'champion'), /No champion/);
});

test('findMyAction only returns my running, unfinished action', () => {
  const s = champSelectSession();
  assert.equal(findMyAction(s, 'ban')?.id, 1);
  assert.equal(findMyAction(s, 'pick'), null); // my pick exists but is not running yet
  assert.equal(findMyPendingPick(s)?.id, 10);
  s.actions[0][0].completed = true;
  assert.equal(findMyAction(s, 'ban'), null);
});

test('parseQueue and parseRole', () => {
  assert.equal(parseQueue('solo'), 420);
  assert.equal(parseQueue('FLEX'), 440);
  assert.equal(parseQueue(450), 450);
  assert.equal(parseQueue('1700'), 1700);
  assert.throws(() => parseQueue('ranked5v5'), CommandError);
  assert.throws(() => parseQueue(-1), CommandError);
  assert.equal(parseRole('Mid'), 'MIDDLE');
  assert.equal(parseRole('adc'), 'BOTTOM');
  assert.equal(parseRole('support'), 'UTILITY');
  assert.throws(() => parseRole('carry'), CommandError);
});

test('parseCommand accepts only known, well-formed commands', () => {
  assert.deepEqual(parseCommand({ type: 'accept', extra: 'ignored' }), { type: 'accept' });
  assert.deepEqual(parseCommand({ type: 'pick', champion: ' Yasuo ', lock: true }), { type: 'pick', champion: 'Yasuo', lock: true });
  assert.throws(() => parseCommand(null), CommandError);
  assert.throws(() => parseCommand([]), CommandError);
  assert.throws(() => parseCommand({ type: 'request', path: '/lol-login/v1/session' }), /Unknown command/);
  assert.throws(() => parseCommand({ type: 'pick' }), /champion/);
  assert.throws(() => parseCommand({ type: 'pick', champion: 'x'.repeat(65) }), /champion/);
  assert.throws(() => parseCommand({ type: 'pick', champion: 'Yasuo', lock: 'yes' }), /lock/);
  assert.throws(() => parseCommand({ type: 'createLobby', queue: 'nope' }), /queue/);
  assert.throws(() => parseCommand({ type: 'setRoles', first: 'mid', second: 'carry' }), /role/);
  assert.throws(() => parseCommand({ type: '__proto__' }), /Unknown command/);
});

test('topicFor turns a path into the event topic name', () => {
  assert.equal(topicFor('/lol-champ-select/v1/session'), 'OnJsonApiEvent_lol-champ-select_v1_session');
});

test('phoneRelayAddresses swaps localhost for home-network addresses', async () => {
  const { phoneRelayAddresses } = await import('../src/relay-link.ts');
  const nics = {
    Ethernet: [
      { address: '192.168.1.20', family: 'IPv4', internal: false },
      { address: 'fe80::1', family: 'IPv6', internal: false },
    ],
    Loopback: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
    vEthernet: [{ address: '172.20.0.1', family: 4, internal: false }],
    Public: [{ address: '8.8.8.8', family: 'IPv4', internal: false }],
  };
  assert.deepEqual(phoneRelayAddresses('ws://localhost:8787/ws', nics), ['ws://192.168.1.20:8787/ws', 'ws://172.20.0.1:8787/ws']);
  assert.deepEqual(phoneRelayAddresses('wss://relay.example.com/ws', nics), ['wss://relay.example.com/ws']);
  assert.deepEqual(phoneRelayAddresses('ws://127.0.0.1:8787/ws', {}), []);
});
