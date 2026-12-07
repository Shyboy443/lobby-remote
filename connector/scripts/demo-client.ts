// A pretend League client for working on the phone app without a real game.
// It writes a lockfile for the connector and changes phase when you type:
//   none | lobby | search | ready | champ | pick | aram | mayhem | offer | game | reconnect | stats | win | lose | quit
//
//   node scripts/demo-client.ts            (prints the lockfile path)
//   LEAGUE_LOCKFILE=<that path> node src/cli.ts serve --relay ws://localhost:8787/ws
//
// It never talks to the real client. Champion picks, bans and hovers made from the
// phone show up in the teams like they would in a real champ select.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FakeLcu, aramSession, champSelectSession, eogBlock, mayhemSession } from '../test/fake-lcu.ts';

const fake = new FakeLcu();
await fake.listen();
const lockfile = path.join(os.tmpdir(), `league-remote-demo-${process.pid}.lockfile`);
fs.writeFileSync(lockfile, `LeagueClient:${process.pid}:${fake.port}:${fake.password}:http`);
console.log(`demo client on port ${fake.port}`);
console.log(`LEAGUE_LOCKFILE=${lockfile}`);
console.log('type: none | lobby | search | ready | champ | pick | aram | mayhem | offer | game | reconnect | stats | win | lose | quit');

let shownPhase = fake.phase;
const pushPhase = () => {
  shownPhase = fake.phase;
  fake.push('/lol-gameflow/v1/gameflow-phase', 'Update', fake.phase);
};

/** Copies what actions say into the teams and bans, then tells the connector. */
function syncChampSelect(): void {
  const s = fake.session;
  if (!s) return;
  const me = s.myTeam.find((p) => p.cellId === s.localPlayerCellId)!;
  s.bans = { myTeamBans: [], theirTeamBans: [777] };
  for (const a of s.actions.flat()) {
    if (a.type === 'ban' && a.completed && a.championId > 0) {
      (a.actorCellId < 5 ? s.bans.myTeamBans : s.bans.theirTeamBans).push(a.championId);
    }
    if (a.type === 'pick' && a.actorCellId === me.cellId) {
      if (a.completed) me.championId = a.championId;
      else me.championPickIntent = a.championId;
    }
  }
  fake.push('/lol-champ-select/v1/session', 'Update', s);
}

// after every request the phone causes, mirror it like the real client would
(fake as unknown as { server: import('node:http').Server }).server.on('request', (req, res) => {
  res.on('finish', () => {
    const answer = req.method === 'POST' && req.url?.match(/ready-check\/(accept|decline)$/)?.[1];
    if (answer && fake.readyCheck) {
      fake.readyCheck = { ...fake.readyCheck, playerResponse: answer === 'accept' ? 'Accepted' : 'Declined' };
      fake.push('/lol-matchmaking/v1/ready-check', 'Update', fake.readyCheck);
    }
    setTimeout(() => {
      syncChampSelect();
      // play again / close results / reconnect change the phase on their own
      if (fake.phase !== shownPhase) {
        shownPhase = fake.phase;
        if (fake.lobby) fake.push('/lol-lobby/v2/lobby', 'Update', fake.lobby);
        pushPhase();
      }
    }, 20);
  });
});

function setPhase(word: string): void {
  switch (word) {
    case 'none':
      Object.assign(fake, { phase: 'None', lobby: null, session: null, readyCheck: null });
      break;
    case 'lobby':
      fake.phase = 'Lobby';
      fake.lobby ??= {
        gameConfig: { queueId: 420 }, members: [{}],
        localMember: { firstPositionPreference: 'JUNGLE', secondPositionPreference: 'MIDDLE' }, canStartActivity: true,
      };
      fake.push('/lol-lobby/v2/lobby', 'Update', fake.lobby);
      break;
    case 'search':
      fake.phase = 'Matchmaking';
      fake.push('/lol-matchmaking/v1/search', 'Update', { timeInQueue: 42, estimatedQueueTime: 95, searchState: 'Searching' });
      break;
    case 'ready':
      fake.phase = 'ReadyCheck';
      fake.readyCheck = { state: 'InProgress', playerResponse: 'None', timer: 1 };
      fake.push('/lol-matchmaking/v1/ready-check', 'Update', fake.readyCheck);
      break;
    case 'champ':
      fake.phase = 'ChampSelect';
      fake.session = champSelectSession();
      fake.session.timer = { phase: 'BAN_PICK', adjustedTimeLeftInPhase: 30_000 };
      fake.session.myTeam[0].spell1Id = 11;
      fake.session.myTeam[0].spell2Id = 4;
      break;
    case 'pick': {
      // the ban phase is over: it is now my turn to pick
      const s = fake.session;
      if (!s) return console.log('not in champ select');
      for (const a of s.actions[0]) a.completed = true, a.isInProgress = false;
      if (!s.actions[0][0].championId) s.actions[0][0].championId = 62;
      s.actions[1][0].isInProgress = true;
      s.timer = { phase: 'BAN_PICK', adjustedTimeLeftInPhase: 30_000 };
      break;
    }
    case 'aram':
      // ARAM: Mayhem champ select: champions handed out, bench, reroll, trades, skins
      fake.phase = 'ChampSelect';
      fake.gameMode = 'KIWI';
      fake.session = aramSession();
      if (fake.lobby) (fake.lobby as { gameConfig: { queueId: number } }).gameConfig.queueId = 2400;
      break;
    case 'mayhem':
      // ARAM: Mayhem as on the live client: pick one of two cards, bench on top
      fake.phase = 'ChampSelect';
      fake.gameMode = 'KIWI';
      fake.session = mayhemSession();
      fake.subset = [40, 34];
      if (fake.lobby) (fake.lobby as { gameConfig: { queueId: number } }).gameConfig.queueId = 2400;
      break;
    case 'offer': {
      // a teammate offers you a trade
      const t = fake.session?.trades?.find((x) => x.cellId === 1);
      if (!t) return console.log('type aram first');
      t.state = 'RECEIVED';
      break;
    }
    case 'game':
      Object.assign(fake, { phase: 'InProgress', session: null, readyCheck: null });
      break;
    case 'reconnect':
      Object.assign(fake, { phase: 'Reconnect', session: null, readyCheck: null });
      break;
    case 'stats':
      Object.assign(fake, { phase: 'WaitingForStats', session: null, eog: null });
      break;
    case 'win':
    case 'lose':
      Object.assign(fake, { phase: 'EndOfGame', session: null, eog: eogBlock(word === 'win') });
      break;
    case 'quit':
      fake.close().finally(() => {
        fs.rmSync(lockfile, { force: true });
        process.exit(0);
      });
      return;
    default:
      return console.log('type: none | lobby | search | ready | champ | pick | aram | mayhem | offer | game | reconnect | stats | win | lose | quit');
  }
  pushPhase();
  syncChampSelect();
  console.log(`phase: ${fake.phase}`);
}

process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk: string) => {
  for (const line of chunk.split(/\r?\n/)) if (line.trim()) setPhase(line.trim());
});
process.on('exit', () => fs.rmSync(lockfile, { force: true }));
