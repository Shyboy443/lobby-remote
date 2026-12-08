#!/usr/bin/env node
// Command line for trying the connector against the real League client.
//   node src/cli.ts help

import { findCredentials } from './discovery.ts';
import { LcuClient, LcuError } from './lcu.ts';
import { Commands, CommandError, QUEUES } from './commands.ts';
import { Connector, WATCHED_URIS } from './connector.ts';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { RelayLink, defaultTokenFile, phoneRelayAddresses, type DeviceEntry } from './relay-link.ts';
import { spawn } from 'node:child_process';
import { setupPage, terminalQr } from './qr.ts';

const HELP = `League Remote connector (phase 1)

Usage: node src/cli.ts <command> [args]

  status                       what the client is doing right now
  watch [--all]                print live events (Ctrl+C to stop)
  queue <queue> [role] [role]  create a lobby; queues: ${Object.keys(QUEUES).join(', ')} or an id
  roles <role> [role]          top, jungle, mid, bot, support, fill
  search | cancel | leave      start / stop matchmaking, leave the lobby
  accept | decline             answer the "match found" check
  hover <champion>             show a champion without locking it
  pick <champion>              pick and lock in
  lock                         lock in the champion you are hovering
  ban <champion>               ban (use --hover to only hover the ban)
  spells <spell> <spell>       e.g. spells flash ignite
  runes [page]                 list rune pages, or switch to one

  serve --relay <url> [--password <word>|off]
                               link this PC to the relay so paired phones can control it;
                               a password lets phones pair with it (remembered for next time)
                               (or set RELAY_URL); shows a pairing code
                               --open-setup  also open a page on the PC with a QR code for the
                               phone while no phone is paired yet (start.bat uses this)
`;

function print(v: unknown): void {
  console.log(typeof v === 'string' ? v : JSON.stringify(v, null, 2));
}

async function oneShot(build: (args: string[]) => unknown[], args: string[]): Promise<void> {
  const commands = build(args); // check the arguments before looking for the client
  const creds = await findCredentials();
  if (!creds) throw new CommandError('League client not found. Start it and log in first.');
  const cmds = new Commands(new LcuClient(creds));
  for (const command of commands) print(await cmds.run(command));
}

function rest(args: string[], what: string): string {
  const v = args.filter((a) => !a.startsWith('--')).join(' ').trim();
  if (!v) throw new CommandError(`Give a ${what}`);
  return v;
}

const ONE_SHOT: Record<string, (args: string[]) => unknown[]> = {
  status: () => [{ type: 'state' }],
  queue: (a) => {
    if (!a[0]) throw new CommandError('Give a queue, e.g. queue solo mid support');
    const out: unknown[] = [{ type: 'createLobby', queue: a[0] }];
    if (a[1]) out.push({ type: 'setRoles', first: a[1], second: a[2] });
    return out;
  },
  roles: (a) => {
    if (!a[0]) throw new CommandError('Give at least one role');
    return [{ type: 'setRoles', first: a[0], second: a[1] }];
  },
  search: () => [{ type: 'startSearch' }],
  cancel: () => [{ type: 'cancelSearch' }],
  leave: () => [{ type: 'leaveLobby' }],
  accept: () => [{ type: 'accept' }],
  decline: () => [{ type: 'decline' }],
  hover: (a) => [{ type: 'pick', champion: rest(a, 'champion'), lock: false }],
  pick: (a) => [{ type: 'pick', champion: rest(a, 'champion'), lock: true }],
  lock: () => [{ type: 'lockIn' }],
  ban: (a) => [{ type: 'ban', champion: rest(a, 'champion'), lock: !a.includes('--hover') }],
  spells: (a) => {
    if (a.length !== 2) throw new CommandError('Give two spells, e.g. spells flash ignite');
    return [{ type: 'setSpells', spell1: a[0], spell2: a[1] }];
  },
  runes: (a) => (a.length ? [{ type: 'setRunePage', page: rest(a, 'rune page') }] : [{ type: 'listRunePages' }]),
};

function watch(all: boolean): void {
  const conn = new Connector({ uris: all ? [] : WATCHED_URIS });
  const t = () => new Date().toLocaleTimeString();
  console.log('Waiting for the League client... (Ctrl+C to stop)');
  conn.on('connected', (c: LcuClient) => console.log(`[${t()}] connected on port ${c.creds.port}`));
  conn.on('disconnected', () => console.log(`[${t()}] client closed, waiting for it again`));
  conn.on('error', (e: Error) => console.log(`[${t()}] error: ${e.message}`));
  if (all) {
    conn.on('event', (e) => console.log(`[${t()}] ${e.eventType} ${e.uri}`));
  } else {
    conn.on('phase', (p) => console.log(`[${t()}] phase -> ${p}`));
    conn.on('readyCheck', (r) => r && console.log(`[${t()}] ready check: ${r.state} (you: ${r.playerResponse}, ${Math.round(r.timer ?? 0)}s)`));
    conn.on('search', (s) => s && console.log(`[${t()}] in queue ${Math.round(s.timeInQueue ?? 0)}s / est ${Math.round(s.estimatedQueueTime ?? 0)}s`));
    conn.on('champSelect', (s) => {
      if (!s) return console.log(`[${t()}] champ select ended`);
      const left = s.timer ? Math.round(s.timer.adjustedTimeLeftInPhase / 1000) : '?';
      console.log(`[${t()}] champ select: ${s.timer?.phase ?? '?'} ${left}s left`);
    });
  }
  process.on('SIGINT', () => {
    conn.stop();
    process.exit(0);
  });
  conn.start();
}

function serve(args: string[]): void {
  const i = args.indexOf('--relay');
  const url = (i >= 0 ? args[i + 1] : undefined) ?? process.env.RELAY_URL;
  if (!url) throw new CommandError('Give the relay address: serve --relay wss://... (or set RELAY_URL)');
  const t = () => new Date().toLocaleTimeString();
  const say = (s: string) => console.log(`[${t()}] ${s}`);

  // fixed password for pairing: `--password <word>` sets and remembers it, `--password off` removes it
  const settingsFile = path.join(path.dirname(defaultTokenFile()), 'serve.json');
  let password: string | null = null;
  try {
    password = (JSON.parse(readFileSync(settingsFile, 'utf8')) as { password?: string }).password ?? null;
  } catch {
    // no saved settings
  }
  const pi = args.indexOf('--password');
  if (pi >= 0) {
    const given = args[pi + 1];
    if (!given) throw new CommandError('Give the password: serve --password <word>   (or --password off)');
    password = given.toLowerCase() === 'off' ? null : given;
    if (password && !/^[A-Za-z0-9]{6,32}$/.test(password)) {
      throw new CommandError('The password must be 6-32 letters and digits');
    }
    mkdirSync(path.dirname(settingsFile), { recursive: true });
    writeFileSync(settingsFile, JSON.stringify(password ? { password } : {}));
  }

  const conn = new Connector();
  const link = new RelayLink({ url, connector: conn, password });
  const openSetup = args.includes('--open-setup');
  const where = phoneRelayAddresses(url, networkInterfaces());
  // the relay also serves the app: the same address over http(s), without /ws
  const phoneLink = where.length ? where[0].replace(/^ws/, 'http').replace(/\/ws$/, '/') : null;

  console.log('Waiting for League: start the League client and log in.');
  conn.on('connected', () => say('League client found. Ready.'));
  conn.on('disconnected', () => say('League client closed. Waiting for it to start again...'));
  conn.on('error', (e: Error) => say(`League client problem: ${e.message}`));

  let shownWhere = false;
  const showWhere = () => {
    if (shownWhere) return;
    shownWhere = true;
    if (!phoneLink) {
      say('This PC is not on a home network (no Wi-Fi or Ethernet address found), so the phone cannot reach it.');
      return;
    }
    console.log('');
    console.log('  ===== CONNECT YOUR PHONE =====');
    console.log('  1. Put your phone on the same Wi-Fi as this PC.');
    console.log('  2. Scan this QR code with the phone camera:');
    console.log('');
    console.log(terminalQr(phoneLink).replace(/^/gm, '     '));
    console.log('');
    console.log(`     or type this in the phone browser:  ${phoneLink}`);
    console.log('  3. iPhone: Safari > Share > Add to Home Screen.   Android: Chrome menu > Add to Home screen.');
    console.log('  4. Open Lobby Remote from the home screen and enter your password.');
    console.log('  ==============================');
    console.log('');
  };
  let pageOpened = false;
  const openSetupPage = () => {
    if (!openSetup || pageOpened || !phoneLink || process.platform !== 'win32') return;
    pageOpened = true;
    try {
      const file = path.join(path.dirname(defaultTokenFile()), 'connect-your-phone.html');
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, setupPage(phoneLink));
      spawn('explorer.exe', [file], { detached: true, stdio: 'ignore' }).unref();
      say('Opened a page with a big QR code for your phone.');
    } catch {
      // the QR code in this window still works
    }
  };
  link.on('ready', () => {
    showWhere();
    link.requestDevices();
  });
  link.on('passwordSet', () => say(`Your phone password is: ${password}`));
  link.on('offline', () => say('Lost the connection to the helper. Reconnecting...'));
  link.on('error', (e: Error) => say(`Helper problem: ${e.message}`));
  link.on('stopped', (reason: string) => {
    say(`Stopped: ${reason}`);
    process.exit(1);
  });
  let askedForCode = false;
  let listIds = false;
  link.on('devices', (list: DeviceEntry[]) => {
    if (!list.length) {
      say('No phone connected yet. Follow the steps above.');
      openSetupPage();
      if (!askedForCode && !password) link.requestPairCode();
      askedForCode = true;
      return;
    }
    const online = list.filter((d) => d.online).length;
    say(`Phones set up: ${list.map((d) => d.name).join(', ')}${online ? ` (${online} connected now)` : ''}`);
    if (listIds) for (const d of list) console.log(`   ${d.id}  ${d.name}${d.online ? '  (online)' : ''}`);
    listIds = false;
  });
  link.on('pairCode', (code: string, expiresAt: number) => {
    const mins = Math.round((expiresAt - Date.now()) / 60_000);
    say(`Pairing code: ${code}   (enter it on your phone; valid ${mins} min, works once)`);
  });
  link.on('paired', (_id: string, name: string) => say(`Phone connected: ${name}. You're all set!`));
  link.on('command', (type: string, ok: boolean, error?: string) => say(ok ? `Phone: ${type}` : `Phone: ${type} did not work (${error})`));

  console.log("Keep this window open while you play. Close it to stop. (Advanced: type 'devices', 'revoke <id>', 'code' or 'quit'.)");
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk: string) => {
    for (const line of chunk.split(/\r?\n/)) {
      const [word, arg] = line.trim().split(/\s+/);
      if (!word) continue;
      if (word === 'code') link.requestPairCode();
      else if (word === 'devices') {
        listIds = true;
        link.requestDevices();
      }
      else if (word === 'revoke' && arg) link.revoke(arg);
      else if (word === 'quit' || word === 'exit') process.emit('SIGINT');
      else console.log('Commands: code, devices, revoke <id>, quit');
    }
  });
  process.on('SIGINT', () => {
    link.stop();
    conn.stop();
    process.exit(0);
  });
  conn.start();
  link.start();
}

async function main(): Promise<void> {
  const [cmd, ...args] = process.argv.slice(2);
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') return void console.log(HELP);
  if (cmd === 'watch') return watch(args.includes('--all'));
  if (cmd === 'serve') return serve(args);
  const build = ONE_SHOT[cmd];
  if (!build) throw new CommandError(`Unknown command "${cmd}". Run "help" for the list.`);
  await oneShot(build, args);
}

main().catch((e: unknown) => {
  const code = (e as NodeJS.ErrnoException)?.code;
  if (e instanceof CommandError || e instanceof LcuError) console.error(`Error: ${e.message}`);
  else if (code === 'ECONNREFUSED' || code === 'ECONNRESET')
    console.error('Error: the League client is not answering yet. If it just started, wait a few seconds and try again.');
  else console.error(e);
  process.exitCode = 1;
});
