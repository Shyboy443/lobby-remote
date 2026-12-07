// Stand-in for the phone app (until phase 3): pairs with a code, prints the state
// the phone would show, and sends commands.
//   node scripts/phone-sim.ts --relay ws://localhost:8787/ws --pair ABCD-EFGH
//   node scripts/phone-sim.ts --relay ws://localhost:8787/ws          (uses the saved token)

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { randomBytes } from 'node:crypto';
import WebSocket from 'ws';
import { PROTOCOL_VERSION, parseMsg } from '../../shared/protocol.ts';

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const relay = opt('--relay') ?? process.env.RELAY_URL ?? 'ws://localhost:8787/ws';
const code = opt('--pair');
const tokenFile = opt('--token-file') ??
  path.join(process.env.APPDATA ?? path.join(os.homedir(), '.config'), 'league-remote', 'phone-sim.json');

function loadToken(): string | undefined {
  try {
    const s = JSON.parse(readFileSync(tokenFile, 'utf8'));
    return s.relay === relay ? s.token : undefined;
  } catch {
    return undefined;
  }
}

const token = loadToken();
if (!code && !token) {
  console.error('Not paired yet. Run with --pair <code shown by "serve" on the PC>.');
  process.exit(1);
}

const HELP = `Commands:
  state | queue <solo|flex|draft|quickplay|aram|id> | roles <r1> [r2] | search | cancel | leave
  accept | decline | hover <champ> | pick <champ> | lock | ban <champ> | spells <a> <b>
  runes [page] | quit`;

function toCommand(line: string): object | null {
  const [w, ...rest] = line.trim().split(/\s+/);
  const r = rest.join(' ');
  switch (w) {
    case 'state': return { type: 'state' };
    case 'queue': return { type: 'createLobby', queue: rest[0] };
    case 'roles': return { type: 'setRoles', first: rest[0], second: rest[1] };
    case 'search': return { type: 'startSearch' };
    case 'cancel': return { type: 'cancelSearch' };
    case 'leave': return { type: 'leaveLobby' };
    case 'accept': return { type: 'accept' };
    case 'decline': return { type: 'decline' };
    case 'hover': return { type: 'pick', champion: r, lock: false };
    case 'pick': return { type: 'pick', champion: r, lock: true };
    case 'lock': return { type: 'lockIn' };
    case 'ban': return { type: 'ban', champion: r, lock: true };
    case 'spells': return { type: 'setSpells', spell1: rest[0], spell2: rest[1] };
    case 'runes': return r ? { type: 'setRunePage', page: r } : { type: 'listRunePages' };
    default: return null;
  }
}

const ws = new WebSocket(relay);
const show = (label: string, v: unknown) => console.log(`${label}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);

ws.on('open', () => {
  ws.send(JSON.stringify(code
    ? { t: 'pair', v: PROTOCOL_VERSION, code, name: `${os.hostname()} (phone-sim)` }
    : { t: 'hello', role: 'phone', v: PROTOCOL_VERSION, token }));
});

ws.on('message', (raw) => {
  const m = parseMsg(raw);
  if (!m) return;
  switch (m.t) {
    case 'paired':
      mkdirSync(path.dirname(tokenFile), { recursive: true });
      writeFileSync(tokenFile, JSON.stringify({ relay, token: m.token }), { mode: 0o600 });
      console.log(`Paired. PC is ${m.connectorOnline ? 'online' : 'offline'}.`);
      console.log(HELP);
      break;
    case 'welcome':
      console.log(`Connected. PC is ${m.connectorOnline ? 'online' : 'offline'}.`);
      console.log(HELP);
      break;
    case 'connector': show('PC', m.online ? 'online' : 'offline'); break;
    case 'snapshot': show('snapshot', m.data); break;
    case 'event': show(`event ${String(m.name)}`, m.data); break;
    case 'result': show(m.ok ? 'ok' : 'FAILED', m.ok ? m.data : m.error); break;
    case 'error': show('relay error', m.message); break;
  }
});
ws.on('close', (c, reason) => {
  console.log(`Disconnected (${c}${reason.length ? ' ' + reason : ''})`);
  process.exit(c === 1000 ? 0 : 1);
});
ws.on('error', (e) => console.error('error:', e.message));

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  if (line.trim() === 'quit') return ws.close(1000);
  const command = toCommand(line);
  if (!command) return console.log(HELP);
  ws.send(JSON.stringify({ t: 'cmd', id: randomBytes(4).toString('hex'), command }));
});
