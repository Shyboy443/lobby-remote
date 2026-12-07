import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCodeInput, formatSeconds, initialState, normalizeRelayUrl, queueName, reduce, roleLabel, secondsLeft,
  championIcon, spellIcon,
} from '../src/logic.ts';

test('normalizeRelayUrl: secure by default, ws only on this device or a home network', () => {
  assert.equal(normalizeRelayUrl('relay.example.com'), 'wss://relay.example.com/ws');
  assert.equal(normalizeRelayUrl(' wss://relay.example.com '), 'wss://relay.example.com/ws');
  assert.equal(normalizeRelayUrl('wss://relay.example.com/custom'), 'wss://relay.example.com/custom');
  assert.equal(normalizeRelayUrl('192.168.1.20:8787'), 'ws://192.168.1.20:8787/ws');
  assert.equal(normalizeRelayUrl('ws://10.0.0.5:8787/ws'), 'ws://10.0.0.5:8787/ws');
  assert.equal(normalizeRelayUrl('localhost:8787'), 'ws://localhost:8787/ws');
  assert.throws(() => normalizeRelayUrl('ws://relay.example.com'), /secure/);
  assert.throws(() => normalizeRelayUrl('ws://8.8.8.8:8787'), /secure/);
  assert.throws(() => normalizeRelayUrl('ws://172.32.0.1'), /secure/);
  assert.equal(normalizeRelayUrl('https://relay.example.com'), 'wss://relay.example.com/ws');
  assert.throws(() => normalizeRelayUrl('http://relay.example.com'), /secure/);
  assert.throws(() => normalizeRelayUrl('ftp://relay.example.com'), /wss/);
  assert.throws(() => normalizeRelayUrl('   '), /Enter/);
});

test('formatCodeInput uppercases, strips junk and adds the dash', () => {
  assert.equal(formatCodeInput('ab12'), 'AB12');
  assert.equal(formatCodeInput('ab12c'), 'AB12-C');
  assert.equal(formatCodeInput('ab12-cd34xyz'), 'AB12-CD34');
  assert.equal(formatCodeInput(' a b!1 2 '), 'AB12');
});

test('snapshot fills the state and clears views for other phases', () => {
  const s = reduce(initialState, {
    type: 'snapshot',
    data: {
      client: { connected: true },
      phase: 'Lobby',
      summoner: { gameName: 'Me', tagLine: 'EUW', level: 30, iconId: 1 },
      lobby: { queueId: 400, members: 1, isCustom: false, canStartSearch: true, myRoles: { first: 'MIDDLE', second: 'TOP' } },
      readyCheck: { state: 'InProgress', myResponse: 'None', timer: 2 }, // stale: wrong phase
    },
  });
  assert.equal(s.pcOnline, true);
  assert.equal(s.clientConnected, true);
  assert.equal(s.phase, 'Lobby');
  assert.equal(s.lobby?.queueId, 400);
  assert.equal(s.readyCheck, null);
});

test('events move through the phases; client closing clears everything', () => {
  let s = reduce(initialState, { type: 'snapshot', data: { client: { connected: true }, phase: 'Lobby' } });
  s = reduce(s, { type: 'event', name: 'phase', data: 'Matchmaking' });
  s = reduce(s, { type: 'event', name: 'search', data: { state: 'Searching', timeInQueue: 5, estimatedQueueTime: 90 } });
  assert.equal(s.search?.timeInQueue, 5);
  s = reduce(s, { type: 'event', name: 'phase', data: 'ReadyCheck' });
  assert.equal(s.search, null);
  s = reduce(s, { type: 'event', name: 'champSelect', data: { myCellId: 0, myTurn: 'pick', timer: { phase: 'BAN_PICK', secondsLeft: 30 }, myTeam: [], theirTeam: [], bans: { mine: [], theirs: [] } }, at: 1000 });
  s = reduce(s, { type: 'event', name: 'phase', data: 'ChampSelect' });
  assert.equal(s.champSelect?.myTurn, 'pick');
  assert.equal(secondsLeft(s, 11_000), 20);
  assert.equal(secondsLeft(s, 99_000), 0);
  s = reduce(s, { type: 'event', name: 'client', data: { connected: false } });
  assert.equal(s.clientConnected, false);
  assert.equal(s.phase, 'None');
  assert.equal(s.champSelect, null);
});

test('PC going offline drops the League flag; reset returns to the start', () => {
  let s = reduce(initialState, { type: 'snapshot', data: { client: { connected: true }, phase: 'None' } });
  s = reduce(s, { type: 'pcOnline', online: false });
  assert.equal(s.pcOnline, false);
  assert.equal(s.clientConnected, false);
  assert.deepEqual(reduce(s, { type: 'reset' }), initialState);
});

test('labels and images', () => {
  assert.equal(queueName(420), 'Ranked Solo/Duo');
  assert.equal(queueName(999), 'Queue 999');
  assert.equal(queueName(null), 'Lobby');
  assert.equal(roleLabel('UTILITY'), 'Support');
  assert.equal(roleLabel('UNSELECTED'), '—');
  assert.equal(formatSeconds(75.4), '1:15');
  assert.equal(formatSeconds(null), '0:00');
  assert.equal(championIcon(0), null);
  assert.match(championIcon(64)!, /champion-icons\/64\.png$/);
  assert.match(spellIcon('data/spells/icons2d/summoner_flash.png')!, /global\/default\/data\/spells\/icons2d\/summoner_flash\.png$/);
});
