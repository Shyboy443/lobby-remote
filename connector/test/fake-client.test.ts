// End-to-end tests against the fake League client.

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { FakeLcu, aramSession, champSelectSession, eogBlock, mayhemSession } from './fake-lcu.ts';
import { champSelectView } from '../src/views.ts';
import { GameData } from '../src/gamedata.ts';
import { LcuClient, LcuError } from '../src/lcu.ts';
import { Commands, CommandError } from '../src/commands.ts';
import { Connector } from '../src/connector.ts';
import type { Credentials } from '../src/discovery.ts';

let fake: FakeLcu;
let cmds: Commands;

beforeEach(async () => {
  fake = new FakeLcu();
  await fake.listen();
  cmds = new Commands(new LcuClient(fake.creds));
});

afterEach(async () => {
  await fake.close();
});

const writes = () => fake.requests.filter((r) => r.method !== 'GET');

test('wrong password is refused', async () => {
  const bad = new LcuClient({ ...fake.creds, password: 'nope' });
  await assert.rejects(bad.get('/lol-gameflow/v1/gameflow-phase'), (e: unknown) => e instanceof LcuError && e.status === 401);
});

test('queue: lobby, roles, search', async () => {
  assert.deepEqual(await cmds.run({ type: 'createLobby', queue: 'solo' }), { queueId: 420 });
  assert.deepEqual(await cmds.run({ type: 'setRoles', first: 'jungle', second: 'mid' }), { first: 'JUNGLE', second: 'MIDDLE' });
  await cmds.run({ type: 'startSearch' });
  assert.deepEqual(writes().map((r) => [r.method, r.path, r.body]), [
    ['POST', '/lol-lobby/v2/lobby', { queueId: 420 }],
    ['PUT', '/lol-lobby/v2/lobby/members/localMember/position-preferences', { firstPreference: 'JUNGLE', secondPreference: 'MIDDLE' }],
    ['POST', '/lol-lobby/v2/lobby/matchmaking/search', undefined],
  ]);
  const st = (await cmds.run({ type: 'state' })) as { phase: string; search: { timeInQueue: number } };
  assert.equal(st.phase, 'Matchmaking');
  assert.equal(st.search.timeInQueue, 12);
});

test('one role defaults the second to fill; same role twice is refused', async () => {
  await cmds.run({ type: 'createLobby', queue: 'draft' });
  assert.deepEqual(await cmds.run({ type: 'setRoles', first: 'top' }), { first: 'TOP', second: 'FILL' });
  assert.deepEqual(await cmds.run({ type: 'setRoles', first: 'fill' }), { first: 'FILL', second: 'UNSELECTED' });
  await assert.rejects(cmds.run({ type: 'setRoles', first: 'mid', second: 'mid' }), /different/);
});

test('roles overwritten by the client right after the lobby opens are applied again', async () => {
  await cmds.run({ type: 'createLobby', queue: 'draft' });
  fake.overwriteNextRoles = true;
  assert.deepEqual(await cmds.run({ type: 'setRoles', first: 'mid', second: 'support' }), { first: 'MIDDLE', second: 'UTILITY' });
  const puts = writes().filter((r) => r.method === 'PUT');
  assert.equal(puts.length, 2);
  const st = (await cmds.run({ type: 'state' })) as { lobby: { myRoles: { first: string; second: string } } };
  assert.deepEqual(st.lobby.myRoles, { first: 'MIDDLE', second: 'UTILITY' });
});

test('actions are refused in the wrong phase, with nothing sent', async () => {
  await assert.rejects(cmds.run({ type: 'accept' }), (e: unknown) => e instanceof CommandError && /ReadyCheck/.test(e.message));
  await assert.rejects(cmds.run({ type: 'startSearch' }), /Lobby/);
  await assert.rejects(cmds.run({ type: 'setRoles', first: 'mid' }), /Lobby/);
  await assert.rejects(cmds.run({ type: 'pick', champion: 'Yasuo' }), /Not in champ select/);
  fake.phase = 'InProgress';
  await assert.rejects(cmds.run({ type: 'createLobby', queue: 'solo' }), /InProgress/);
  assert.deepEqual(writes(), []);
});

test('accept a ready check', async () => {
  fake.phase = 'ReadyCheck';
  fake.readyCheck = { state: 'InProgress', playerResponse: 'None', timer: 3 };
  await cmds.run({ type: 'accept' });
  assert.deepEqual(writes().map((r) => r.path), ['/lol-matchmaking/v1/ready-check/accept']);
});

test('ban: my turn, bannable check, lock', async () => {
  fake.phase = 'ChampSelect';
  fake.session = champSelectSession();
  assert.deepEqual(await cmds.run({ type: 'ban', champion: 'yone', lock: true }), { champion: 'Yone', championId: 777, locked: true });
  assert.deepEqual(writes()[0], { method: 'PATCH', path: '/lol-champ-select/v1/session/actions/1', body: { championId: 777, completed: true } });
  // not my ban turn any more
  await assert.rejects(cmds.run({ type: 'ban', champion: 'yasuo', lock: true }), /turn to ban/);
});

test('ban refuses a champion that cannot be banned', async () => {
  fake.phase = 'ChampSelect';
  fake.session = champSelectSession();
  fake.bannable = [62];
  await assert.rejects(cmds.run({ type: 'ban', champion: 'Yasuo' }), /can't be banned/);
  assert.deepEqual(writes(), []);
});

test('pick: hover early, lock only on my turn, lockIn uses the hover', async () => {
  fake.phase = 'ChampSelect';
  fake.session = champSelectSession();
  // hover before my pick turn is allowed
  assert.deepEqual(await cmds.run({ type: 'pick', champion: 'wukong' }), { champion: 'Wukong', championId: 62, locked: false });
  assert.deepEqual(writes()[0].body, { championId: 62 });
  // locking is not
  await assert.rejects(cmds.run({ type: 'pick', champion: 'wukong', lock: true }), /turn to pick/);
  await assert.rejects(cmds.run({ type: 'lockIn' }), /turn to pick/);
  // my turn comes
  fake.session.actions[1][0].isInProgress = true;
  assert.deepEqual(await cmds.run({ type: 'lockIn' }), { champion: 'Wukong', locked: true });
  assert.deepEqual(writes().at(-1), { method: 'PATCH', path: '/lol-champ-select/v1/session/actions/10', body: { championId: 62, completed: true } });
});

test('pick refuses champions I cannot play (not owned / already taken)', async () => {
  fake.phase = 'ChampSelect';
  fake.session = champSelectSession();
  fake.session.actions[1][0].isInProgress = true;
  await assert.rejects(cmds.run({ type: 'pick', champion: 'Yone', lock: true }), /can't be picked/);
  await assert.rejects(cmds.run({ type: 'lockIn' }), /Choose a champion first/);
  assert.deepEqual(writes(), []);
});

test('summoner spells and rune pages', async () => {
  fake.phase = 'ChampSelect';
  fake.session = champSelectSession();
  assert.deepEqual(await cmds.run({ type: 'setSpells', spell1: 'flash', spell2: 'smite' }), { spell1: 'Flash', spell2: 'Smite' });
  assert.deepEqual(fake.selection, { spell1Id: 4, spell2Id: 11 });
  await assert.rejects(cmds.run({ type: 'setSpells', spell1: 'flash', spell2: 'Flash' }), /different/);
  // found live: a jungler can't drop Smite; refused up front, nothing sent
  const before = writes().length;
  await assert.rejects(cmds.run({ type: 'setSpells', spell1: 'flash', spell2: 'ignite' }), /Jungle has to take Smite/);
  assert.equal(writes().length, before);
  assert.deepEqual(fake.selection, { spell1Id: 4, spell2Id: 11 });
  // the client answering 204 but changing nothing is reported as a failure, not success
  fake.ignoreSpellChanges = true;
  await assert.rejects(cmds.run({ type: 'setSpells', spell1: 'smite', spell2: 'flash' }), /didn't accept Smite \+ Flash/);
  fake.ignoreSpellChanges = false;
  // non-junglers can take Flash + Ignite
  fake.session!.myTeam[0].assignedPosition = 'middle';
  assert.deepEqual(await cmds.run({ type: 'setSpells', spell1: 'flash', spell2: 'ignite' }), { spell1: 'Flash', spell2: 'Ignite' });
  // ...but not Smite
  await assert.rejects(cmds.run({ type: 'setSpells', spell1: 'ignite', spell2: 'smite' }), /Only junglers can take Smite/);
  fake.session!.myTeam[0].assignedPosition = 'jungle';
  // other modes have their own copies of the same spell names
  fake.gameMode = 'JADE';
  await cmds.run({ type: 'setSpells', spell1: 'flash', spell2: 'smite' });
  assert.deepEqual(fake.selection, { spell1Id: 74, spell2Id: 711 });
  // smite isn't in ARAM: refused instead of picking another mode's copy
  fake.gameMode = 'ARAM';
  await assert.rejects(cmds.run({ type: 'setSpells', spell1: 'flash', spell2: 'smite' }), /No summoner spell/);

  const pages = (await cmds.run({ type: 'listRunePages' })) as { name: string; active: boolean }[];
  assert.equal(pages.length, 3);
  assert.equal(pages.find((p) => p.active)?.name, 'Deathfire Touch');
  assert.deepEqual(pages[0], { id: 101, name: 'Deathfire Touch', active: true, primaryStyleId: 8200, subStyleId: 8300, perkIds: [], editable: true });
  assert.deepEqual(await cmds.run({ type: 'setRunePage', page: 'conqueror' }), { id: 103, name: 'Blitz: Conqueror' });
  assert.equal(fake.pages.find((p) => p.current)?.id, 103);
  await assert.rejects(cmds.run({ type: 'setRunePage', page: 'blitz' }), /No single rune page/);
  assert.deepEqual(await cmds.run({ type: 'setRunePage', page: 101 }), { id: 101, name: 'Deathfire Touch' });
});

test('champion and spell lists for the phone', async () => {
  await assert.rejects(cmds.run({ type: 'listChampions' }), /Not in champ select/);
  fake.phase = 'ChampSelect';
  fake.session = champSelectSession();
  fake.pickable = [62, 412];
  fake.bannable = [62, 777];
  assert.deepEqual(await cmds.run({ type: 'listChampions' }), [
    { id: 777, name: 'Yone', pickable: false, bannable: true },
    { id: 62, name: 'Wukong', pickable: true, bannable: true },
    { id: 412, name: 'Thresh', pickable: true, bannable: false },
  ].sort((a, b) => a.name.localeCompare(b.name)));

  const spells = (await cmds.run({ type: 'listSpells' })) as { id: number; name: string; icon: string | null }[];
  assert.deepEqual(spells.map((s) => s.id), [4, 14, 11, 12], 'only CLASSIC spells, sorted by name');
  assert.equal(spells[0].icon, 'data/spells/icons2d/summoner_flash.png');
  fake.gameMode = 'JADE';
  assert.deepEqual(((await cmds.run({ type: 'listSpells' })) as { id: number }[]).map((s) => s.id), [74, 711]);
});

test('state summarises champ select with names', async () => {
  fake.phase = 'ChampSelect';
  fake.session = champSelectSession();
  const st = (await cmds.run({ type: 'state' })) as { champSelect: Record<string, any> };
  const cs = st.champSelect;
  assert.equal(cs.myTurn, 'ban');
  assert.deepEqual(cs.timer, { phase: 'BAN_PICK', secondsLeft: 25 });
  assert.equal(cs.myTeam[1].champion, 'Thresh');
  assert.equal(cs.theirTeam[0].champion, 'Yasuo');
  assert.deepEqual(cs.bans, { mine: [], theirs: ['Yone'] });
});

test('ARAM: bench swap, reroll, trades and skins', async () => {
  fake.phase = 'ChampSelect';
  fake.gameMode = 'KIWI';
  fake.session = aramSession();

  // what the phone sees
  const view = (await champSelectView(fake.session, new GameData(new LcuClient(fake.creds))))!;
  assert.equal(view.myTurn, null);
  assert.deepEqual(view.aram, {
    bench: [{ id: 157, name: 'Yasuo' }, { id: 412, name: 'Thresh' }, { id: 777, name: 'Yone' }], rerolls: 1, canReroll: true, choosing: false,
  });
  assert.deepEqual(view.trades, [{ cellId: 0, state: 'available' }, { cellId: 1, state: 'received' }]);
  assert.equal(view.myTeam.find((m) => m.cellId === 4)?.skinId, 254000);

  // bench: only champions actually on it
  await assert.rejects(cmds.run({ type: 'benchSwap', champion: 'wukong' }), /not on the bench/);
  assert.deepEqual(await cmds.run({ type: 'benchSwap', champion: 'thresh' }), { champion: 'Thresh' });
  assert.equal(fake.session.myTeam.find((m) => m.cellId === 4)?.championId, 412);
  assert.ok(fake.session.benchChampions!.some((b) => b.championId === 254), 'Vi went back to the bench');

  // reroll uses up the reroll
  await cmds.run({ type: 'reroll' });
  await assert.rejects(cmds.run({ type: 'reroll' }), /No rerolls left/);

  // trades follow their state
  await assert.rejects(cmds.run({ type: 'trade', cellId: 2, action: 'request' }), /isn't possible/);
  await assert.rejects(cmds.run({ type: 'trade', cellId: 0, action: 'accept' }), /no trade to accept/);
  await assert.rejects(cmds.run({ type: 'trade', cellId: 9, action: 'request' }), /can't trade/);
  await assert.rejects(cmds.run({ type: 'trade', cellId: 0, action: 'steal' }), /"action" must be/);
  await cmds.run({ type: 'trade', cellId: 0, action: 'request' });
  await cmds.run({ type: 'trade', cellId: 1, action: 'accept' });
  assert.deepEqual(writes().filter((r) => r.path.includes('/trades/')).map((r) => r.path), [
    '/lol-champ-select/v1/session/trades/31/request',
    '/lol-champ-select/v1/session/trades/32/accept',
  ]);

  // skins: owned ones only, art paths ready for the phone
  const skins = (await cmds.run({ type: 'listSkins' })) as { id: number; name: string; tile: string | null }[];
  assert.deepEqual(skins.map((k) => k.id), [121000, 121005]);
  assert.equal(skins[1].tile, 'assets/characters/x/skins/skin5/images/x_splash_tile_5.jpg');
  await assert.rejects(cmds.run({ type: 'setSkin', skin: 121009 }), /don't own/);
  assert.deepEqual(await cmds.run({ type: 'setSkin', skin: 121005 }), { skin: 'Officer Skin' });
  assert.equal(fake.session.myTeam.find((m) => m.cellId === 4)?.selectedSkinId, 121005);
});

test('end of game: results without account ids, play again, home, reconnect', async () => {
  // still waiting for stats: no result yet, but the buttons work
  fake.phase = 'WaitingForStats';
  assert.equal(await cmds.run({ type: 'endOfGame' }), null);

  fake.phase = 'EndOfGame';
  fake.eog = eogBlock(true);
  const r = (await cmds.run({ type: 'endOfGame' })) as any;
  assert.equal(r.win, true);
  assert.equal(r.gameLength, 1234);
  assert.deepEqual(r.me, {
    name: 'Me', championId: 254, champion: 'Vi', kills: 12, deaths: 4, assists: 9, me: true, cs: 43, gold: 14200, damage: 38123, level: 18,
  });
  assert.equal(r.teams[0].mine, true, 'your team comes first');
  assert.equal(r.teams[0].players.find((p: any) => p.me)?.champion, 'Vi');
  assert.ok(!JSON.stringify(r).includes('SECRET'), 'no puuids / summoner ids');
  assert.equal(((await cmds.run({ type: 'endOfGame' })) as any).win, true);
  fake.eog = eogBlock(false);
  assert.equal(((await cmds.run({ type: 'endOfGame' })) as any).win, false);

  await cmds.run({ type: 'playAgain' });
  assert.equal(fake.phase, 'Lobby');
  await assert.rejects(cmds.run({ type: 'playAgain' }), /Can't play again now/);

  fake.phase = 'EndOfGame';
  fake.lobby = null; // no post-game lobby: leaving it is skipped quietly
  await cmds.run({ type: 'goHome' });
  assert.equal(fake.phase, 'None');

  await assert.rejects(cmds.run({ type: 'reconnect' }), /Can't reconnect now/);
  fake.phase = 'Reconnect';
  await cmds.run({ type: 'reconnect' });
  assert.equal(fake.phase, 'InProgress');
});

test('Mayhem: pick one of the offered cards', async () => {
  fake.phase = 'ChampSelect';
  fake.session = mayhemSession();
  fake.subset = [254, 37]; // Vi or Sona
  const view = (await champSelectView(fake.session, new GameData(new LcuClient(fake.creds))))!;
  assert.equal(view.aram?.choosing, true);
  assert.deepEqual(await cmds.run({ type: 'pickChoices' }), [{ id: 254, name: 'Vi' }, { id: 37, name: 'Sona' }]);

  // only the cards count, even champions you own elsewhere
  await assert.rejects(cmds.run({ type: 'pick', champion: 'wukong', lock: true }), /can't be picked/);
  await cmds.run({ type: 'pick', champion: 254, lock: true });
  assert.equal(fake.me()?.championId, 254);
  assert.deepEqual(await cmds.run({ type: 'pickChoices' }), [], 'cards are gone once chosen');
  const after = (await champSelectView(fake.session, new GameData(new LcuClient(fake.creds))))!;
  assert.equal(after.aram?.choosing, false);
});

test('friends: list without account ids, invite by key in a lobby', async () => {
  const list = (await cmds.run({ type: 'listFriends' })) as any[];
  assert.ok(!JSON.stringify(list).includes('SECRET'), 'no puuids, pids or notes');
  assert.ok(!JSON.stringify(list).includes('100'), 'no summoner ids');
  assert.deepEqual(list.map((f) => [f.name, f.status, f.canInvite]), [
    ['Aspent', 'online', true],
    ['Afk Andy', 'away', true],
    ['Busy Bee', 'in-game', false],
    ['Phone Guy', 'mobile', false],
    ['Zed Main', 'offline', false],
  ]);
  const aspent = list[0];
  assert.match(aspent.key, /^[0-9a-f]{16}$/);

  await assert.rejects(cmds.run({ type: 'invite', friend: aspent.key }), /Can't invite friends now/);
  await cmds.run({ type: 'createLobby', queue: 'mayhem' });
  await cmds.run({ type: 'invite', friend: aspent.key });
  assert.deepEqual(fake.requests.at(-1), { method: 'POST', path: '/lol-lobby/v2/lobby/invitations', body: [{ toSummonerId: 1002 }] });
  assert.equal(((await cmds.run({ type: 'listFriends' })) as any[])[0].invited, true);

  await assert.rejects(cmds.run({ type: 'invite', friend: list[2].key }), /isn't online in League/);
  await assert.rejects(cmds.run({ type: 'invite', friend: '0123456789abcdef' }), /not on your friend list/);
  await assert.rejects(cmds.run({ type: 'invite', friend: '1002' }), /must be a key/);
  // keys differ between runs, so they can't be used as a stable account id
  const other = new Commands(new LcuClient(fake.creds));
  assert.notEqual(((await other.run({ type: 'listFriends' })) as any[])[0].key, aspent.key);
});

test('runes: trees for the editor, Riot recommendations, saving a custom page', async () => {
  const data = (await cmds.run({ type: 'runeData' })) as any;
  assert.deepEqual(data.styles.map((s: any) => s.name), ['Precision', 'Domination', 'Sorcery']);
  assert.equal(data.styles[0].icon, 'v1/perk-images/styles/7201_precision.png', 'client paths become lowercase CDragon paths');
  assert.deepEqual(data.styles[1].slots.map((s: any) => s.kind), ['keystone', 'rune', 'rune', 'rune', 'shard', 'shard', 'shard']);
  assert.equal(data.perks['8112'].name, 'Electrocute');
  assert.equal(data.perks['8112'].desc, 'Electrocute does things. Really.', 'markup and @placeholders@ removed');

  // recommendations need champ select and a champion
  await assert.rejects(cmds.run({ type: 'recommendedRunes' }), /Not in champ select/);
  fake.phase = 'ChampSelect';
  fake.session = champSelectSession();
  await assert.rejects(cmds.run({ type: 'recommendedRunes' }), /Pick or hover a champion first/);
  fake.session.myTeam[0].championPickIntent = 64;
  const rec = (await cmds.run({ type: 'recommendedRunes' })) as any;
  assert.equal(rec.champion, 'Lee Sin');
  assert.deepEqual(rec.pages[0], {
    keystone: 'Electrocute', icon: 'v1/perk-images/styles/domination/electrocute/electrocute.png', about: 'Combo Damage', position: 'JUNGLE',
    primaryStyleId: 8100, subStyleId: 8000, perkIds: [8112, 8143, 8140, 8135, 8299, 8009, 5008, 5008, 5001], spellIds: [4, 14],
  });
  assert.ok(!JSON.stringify(rec).includes('SECRET'));
  assert.match(fake.requests.filter((r) => r.path.includes('recommended')).at(-1)!.path, /champion\/64\/position\/JUNGLE\/map\/11$/);

  // ARAM-like: no position -> NONE, map from the game
  fake.session.myTeam[0].assignedPosition = '';
  fake.mapId = 12;
  await cmds.run({ type: 'recommendedRunes' });
  assert.match(fake.requests.filter((r) => r.path.includes('recommended')).at(-1)!.path, /position\/NONE\/map\/12$/);

  // saving: pages are full, so the current page is overwritten and stays current
  const page = rec.pages[0];
  const saved = (await cmds.run({ type: 'saveRunePage', name: 'Lee Electro', ...page })) as any;
  assert.deepEqual(saved, { id: 101, name: 'Lee Electro', replaced: 'Deathfire Touch' });
  const p101 = fake.pages.find((p) => p.id === 101)!;
  assert.deepEqual(p101.selectedPerkIds, page.perkIds);
  assert.equal(p101.primaryStyleId, 8100);
  assert.equal(p101.current, true);

  // room for a new page: a new one is made instead
  fake.canAddCustomPage = true;
  fake.pages.forEach((p) => (p.current = false));
  fake.pages.find((p) => p.id === 102)!.isEditable = false;
  fake.pages.find((p) => p.id === 103)!.isEditable = false;
  fake.pages.find((p) => p.id === 101)!.isEditable = false;
  const made = (await cmds.run({ type: 'saveRunePage', ...rec.pages[1] })) as any;
  assert.equal(made.name, 'Lobby Remote');
  assert.equal(made.replaced, null);
  assert.equal(fake.pages.at(-1)!.current, true);

  // invalid pages never reach the client
  const before = writes().length;
  const bad = (perkIds: number[], primaryStyleId = 8100, subStyleId = 8000) => cmds.run({ type: 'saveRunePage', primaryStyleId, subStyleId, perkIds });
  await assert.rejects(bad(page.perkIds, 8100, 8100), /must differ/);
  await assert.rejects(bad([8010, ...page.perkIds.slice(1)]), /Domination keystone/);
  await assert.rejects(bad([8112, 8140, 8140, 8135, 8299, 8009, 5008, 5008, 5001]), /row 1/);
  await assert.rejects(bad([8112, 8143, 8140, 8135, 8017, 8299, 5008, 5008, 5001]), /different rows/);
  await assert.rejects(bad([8112, 8143, 8140, 8135, 8010, 8009, 5008, 5008, 5001]), /not the keystone/);
  await assert.rejects(bad([8112, 8143, 8140, 8135, 8299, 8009, 5001, 5008, 5001]), /shard row 1/);
  await assert.rejects(cmds.run({ type: 'saveRunePage', primaryStyleId: 8100, subStyleId: 8000, perkIds: [1, 2] }), /9 rune ids/);
  await assert.rejects(cmds.run({ type: 'saveRunePage', name: '<script>', ...page }), /1-25 characters/);
  assert.equal(writes().length, before, 'nothing sent for invalid pages');
});

test('skins: owned chromas can be chosen, unowned ones cannot', async () => {
  fake.phase = 'ChampSelect';
  fake.session = aramSession();
  const skins = (await cmds.run({ type: 'listSkins' })) as any[];
  assert.deepEqual(skins[1].chromas.map((c: any) => [c.id, c.color]), [[254006, '#D33528']]);
  await cmds.run({ type: 'setSkin', skin: 254006 });
  assert.equal(fake.me()?.selectedSkinId, 254006);
  await assert.rejects(cmds.run({ type: 'setSkin', skin: 254007 }), /don't own/);
});

test('draft modes have no bench: ARAM commands refuse', async () => {
  fake.phase = 'ChampSelect';
  fake.session = champSelectSession();
  const view = (await champSelectView(fake.session, new GameData(new LcuClient(fake.creds))))!;
  assert.equal(view.aram, null);
  assert.deepEqual(view.trades, []);
  await assert.rejects(cmds.run({ type: 'benchSwap', champion: 'yasuo' }), /no champion bench/);
  await assert.rejects(cmds.run({ type: 'reroll' }), /doesn't allow rerolls/);
});

test('connector: waits for the client, receives events, reconnects after a restart', async () => {
  let creds: Credentials | null = null; // client "not running" at first
  const conn = new Connector({ discover: async () => creds, retryMs: 20 });
  conn.on('error', () => {});
  conn.start();
  try {
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(conn.connected, false);

    creds = fake.creds;
    await conn.waitForConnection(2000);
    await fake.waitForSubscriber();

    const phase = once(conn, 'phase');
    fake.push('/lol-gameflow/v1/gameflow-phase', 'Update', 'ReadyCheck');
    assert.deepEqual(await phase, ['ReadyCheck']);

    const cs = once(conn, 'champSelect');
    fake.push('/lol-champ-select/v1/session', 'Delete', null);
    assert.deepEqual(await cs, [null]);

    // events for paths we did not subscribe to are not delivered
    let stray = false;
    conn.on('event', (e) => { if (e.uri === '/lol-chat/v1/me') stray = true; });
    fake.push('/lol-chat/v1/me', 'Update', {});

    // client restarts
    const down = once(conn, 'disconnected');
    fake.dropSockets();
    await down;
    assert.equal(conn.connected, false);
    await conn.waitForConnection(2000);
    assert.equal(conn.connected, true);
    assert.equal(stray, false);
  } finally {
    conn.stop();
  }
});

test('connector: discovery errors without an error listener do not crash', async () => {
  const conn = new Connector({ discover: async () => { throw new Error('boom'); }, retryMs: 10 });
  conn.start();
  await new Promise((r) => setTimeout(r, 50));
  conn.stop();
  assert.equal(conn.connected, false);
});

test('connector: stop then start during a slow discovery opens only one connection', async () => {
  let calls = 0;
  const conn = new Connector({
    discover: async () => { calls++; await new Promise((r) => setTimeout(r, 40)); return fake.creds; },
    retryMs: 10,
  });
  let connects = 0;
  conn.on('connected', () => connects++);
  conn.start();
  conn.stop();
  conn.start();
  await conn.waitForConnection(2000);
  await new Promise((r) => setTimeout(r, 80));
  conn.stop();
  assert.equal(calls, 2);
  assert.equal(connects, 1);
});

test('connector: a stale lockfile (nothing listening) just retries', async () => {
  const deadPort = fake.port;
  await fake.close();
  let tries = 0;
  const conn = new Connector({
    discover: async () => { tries++; return { pid: 0, port: deadPort, password: 'x', protocol: 'http' }; },
    retryMs: 10,
  });
  conn.start();
  await new Promise((r) => setTimeout(r, 150));
  conn.stop();
  assert.ok(tries >= 3, `expected retries, got ${tries}`);
  assert.equal(conn.connected, false);
  fake = new FakeLcu();
  await fake.listen(); // so afterEach can close something
});
