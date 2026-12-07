// Finds the running League client and its local API credentials.
//
// The client writes a "lockfile" into its install folder while it runs:
//   LeagueClient:<pid>:<port>:<password>:<protocol>
// The same values are also on the LeagueClientUx process command line.

import { readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import path from 'node:path';

export interface Credentials {
  pid: number;
  port: number;
  password: string;
  protocol: 'https' | 'http';
}

export function parseLockfile(text: string): Credentials {
  const parts = text.trim().split(':');
  if (parts.length < 5) throw new Error('lockfile has an unexpected format');
  const [, pidS, portS, password, protocol] = parts;
  const pid = Number(pidS);
  const port = Number(portS);
  if (!Number.isInteger(pid) || !Number.isInteger(port) || port <= 0 || port > 65535 || !password) {
    throw new Error('lockfile has invalid values');
  }
  if (protocol !== 'https' && protocol !== 'http') throw new Error(`lockfile has unknown protocol "${protocol}"`);
  return { pid, port, password, protocol };
}

/** Reads credentials from a LeagueClientUx command line, or returns null. */
export function parseCommandLine(cmd: string): Credentials | null {
  const arg = (name: string) => {
    const m = cmd.match(new RegExp(`--${name}=("([^"]*)"|[^\\s"]+)`));
    return m ? (m[2] ?? m[1]) : undefined;
  };
  const port = Number(arg('app-port'));
  const password = arg('remoting-auth-token');
  const pid = Number(arg('app-pid') ?? 0);
  if (!Number.isInteger(port) || port <= 0 || port > 65535 || !password) return null;
  return { pid: Number.isInteger(pid) ? pid : 0, port, password, protocol: 'https' };
}

function isAlive(pid: number): boolean {
  if (!pid) return true; // unknown pid: let the connection attempt decide
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

async function readInstallPathFromRiotMetadata(): Promise<string | null> {
  if (process.platform !== 'win32') return null;
  const file = path.join(
    process.env.ProgramData ?? 'C:\\ProgramData',
    'Riot Games', 'Metadata', 'league_of_legends.live', 'league_of_legends.live.product_settings.yaml',
  );
  try {
    const text = await readFile(file, 'utf8');
    const m = text.match(/product_install_full_path:\s*"?([^"\r\n]+)"?/);
    return m ? m[1].trim() : null;
  } catch {
    return null;
  }
}

export async function candidateLockfiles(): Promise<string[]> {
  const out: string[] = [];
  if (process.env.LEAGUE_LOCKFILE) out.push(process.env.LEAGUE_LOCKFILE);
  if (process.env.LEAGUE_PATH) out.push(path.join(process.env.LEAGUE_PATH, 'lockfile'));
  const fromMeta = await readInstallPathFromRiotMetadata();
  if (fromMeta) out.push(path.join(fromMeta, 'lockfile'));
  if (process.platform === 'win32') {
    for (const drive of ['C:', 'D:', 'E:']) out.push(`${drive}\\Riot Games\\League of Legends\\lockfile`);
  } else if (process.platform === 'darwin') {
    out.push('/Applications/League of Legends.app/Contents/LoL/lockfile');
  }
  return [...new Set(out)];
}

function execText(file: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout: 8000, maxBuffer: 1 << 20 }, (err, stdout) => {
      resolve(err ? '' : String(stdout));
    });
  });
}

/** Asks the OS for the LeagueClientUx command line (needs the same rights as the client). */
export async function credentialsFromProcess(): Promise<Credentials | null> {
  let text = '';
  if (process.platform === 'win32') {
    text = await execText('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-Command',
      "Get-CimInstance Win32_Process -Filter \"Name='LeagueClientUx.exe'\" | Select-Object -ExpandProperty CommandLine",
    ]);
  } else {
    text = await execText('ps', ['-A', '-ww', '-o', 'args']);
    text = text.split('\n').filter((l) => l.includes('LeagueClientUx')).join('\n');
  }
  for (const line of text.split(/\r?\n/)) {
    const c = parseCommandLine(line);
    if (c) return c;
  }
  return null;
}

export interface FindOptions {
  /** Skip the (slower) process scan. */
  noProcessScan?: boolean;
}

/** Returns credentials for a running client, or null when none is found. */
export async function findCredentials(opts: FindOptions = {}): Promise<Credentials | null> {
  for (const file of await candidateLockfiles()) {
    let text: string;
    try {
      text = await readFile(file, 'utf8');
    } catch {
      continue;
    }
    try {
      const c = parseLockfile(text);
      if (isAlive(c.pid)) return c; // a lockfile left by a crashed client has a dead pid
    } catch {
      // unreadable or half-written lockfile: try the next source
    }
  }
  if (opts.noProcessScan) return null;
  return credentialsFromProcess();
}
