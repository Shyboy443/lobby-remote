// Live check against the REAL League client, without matching other players:
// creates a private password-protected custom game (blind pick, only you), opens
// champ select, hovers, sets spells and a rune page, then cancels champ select.
// Run with the client open and nothing else going on:
//   node scripts/live-custom-test.ts [champion] [--lock]
// --lock also locks in, which starts the (solo) custom game.
// WARNING: on the current client, cancelling may still launch the game (seen 2026-12-07).

import { randomBytes } from 'node:crypto';
import { findCredentials } from '../src/discovery.ts';
import { LcuClient } from '../src/lcu.ts';
import { Commands } from '../src/commands.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main(): Promise<void> {
  const creds = await findCredentials();
  if (!creds) throw new Error('League client not found');
  const c = new LcuClient(creds);
  const cmds = new Commands(c);
  const step = async (label: string, fn: () => Promise<unknown>) => {
    try {
      const out = await fn();
      const text = out === undefined ? '' : JSON.stringify(out);
      console.log(`PASS ${label}${text ? ' -> ' + (text.length > 200 ? text.slice(0, 200) + '...' : text) : ''}`);
      return out;
    } catch (e) {
      console.log(`FAIL ${label} -> ${(e as Error).message}`);
      return undefined;
    }
  };

  const phase = await c.get<string>('/lol-gameflow/v1/gameflow-phase');
  if (phase !== 'None' && phase !== 'Lobby') throw new Error(`client is in "${phase}"; finish that first`);

  await step('create private custom lobby', () =>
    c.post('/lol-lobby/v2/lobby', {
      isCustom: true,
      queueId: 3100, // SR Blind Pick Custom; the client refuses a custom lobby without it
      customGameLobby: {
        lobbyName: 'lr-test-' + randomBytes(3).toString('hex'),
        lobbyPassword: randomBytes(12).toString('hex'),
        configuration: {
          gameMode: 'CLASSIC', mapId: 11, mutators: { id: 1 }, // 1 = blind pick
          spectatorPolicy: 'AllAllowed', teamSize: 5, gameServerRegion: '', gameMutator: '',
        },
      },
    }),
  );
  await step('start champ select', () => c.post('/lol-lobby/v1/lobby/custom/start-champ-select', {}));

  for (let i = 0; i < 20; i++) {
    if ((await c.get<string>('/lol-gameflow/v1/gameflow-phase')) === 'ChampSelect') break;
    await sleep(500);
  }
  await sleep(1500);

  const champArg = process.argv.slice(2).find((a) => !a.startsWith('--'));
  const champ = champArg ??(await c.get<number[]>('/lol-champ-select/v1/pickable-champion-ids'))[0];
  await step('state in champ select', async () => {
    const s = (await cmds.run({ type: 'state' })) as { phase: string; champSelect: { myTurn: string; timer: unknown } };
    return { phase: s.phase, myTurn: s.champSelect?.myTurn, timer: s.champSelect?.timer };
  });
  await step(`hover ${champ}`, () => cmds.run({ type: 'pick', champion: champ, lock: false }));
  await step('spells', () => cmds.run({ type: 'setSpells', spell1: 'flash', spell2: 'ignite' }));
  const pages = (await step('list rune pages', () => cmds.run({ type: 'listRunePages' }))) as { id: number; name: string; active: boolean }[] | undefined;
  if (pages?.length) {
    const other = pages.find((p) => !p.active) ?? pages[0];
    await step(`switch rune page to "${other.name}"`, () => cmds.run({ type: 'setRunePage', page: other.id }));
  }
  // Locking in as the only player ends champ select and STARTS the custom game
  // within seconds, so it only runs with --lock.
  if (process.argv.includes('--lock')) {
    await step('lock in (the custom game will start)', () => cmds.run({ type: 'lockIn' }));
    await step('check locked', async () => {
      const s = (await cmds.run({ type: 'state' })) as { champSelect: { myTeam: { cellId: number; champion: string }[]; myCellId: number } };
      return s.champSelect?.myTeam.find((p) => p.cellId === s.champSelect.myCellId);
    });
    console.log('Locked in: the custom game starts now. Close it from the game (Esc > Surrender/Quit).');
    return;
  }

  await step('cancel champ select', () => c.post('/lol-lobby/v1/lobby/custom/cancel-champ-select'));
  await sleep(1000);
  // cancelling a custom champ select usually removes the lobby already
  if ((await c.get<string>('/lol-gameflow/v1/gameflow-phase')) === 'Lobby') {
    await step('leave lobby', () => cmds.run({ type: 'leaveLobby' }));
  }
  console.log('final phase:', await c.get<string>('/lol-gameflow/v1/gameflow-phase'));
}

main().catch((e) => {
  console.error('ERROR', (e as Error).message);
  process.exitCode = 1;
});
