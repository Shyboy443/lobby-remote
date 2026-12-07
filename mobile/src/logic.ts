// Pure app logic (no React, no native modules): relay URL checks, the state the
// screens render from, and labels. Tested with plain Node in test/.

export interface Summoner { gameName: string; tagLine: string; level: number; iconId: number }
export interface LobbyView {
  queueId: number | null; members: number; isCustom: boolean; canStartSearch: boolean;
  myRoles: { first: string | null; second: string | null };
}
export interface SearchView { state: string | null; timeInQueue: number | null; estimatedQueueTime: number | null }
export interface ReadyCheckView { state: string | null; myResponse: string | null; timer: number | null }
export interface TeamMember {
  cellId: number; position: string; championId: number; champion: string; hoverId?: number; name?: string;
  spell1Id?: number; spell2Id?: number; skinId?: number;
}
export interface ChampSelectView {
  myCellId: number;
  myTurn: 'pick' | 'ban' | null;
  timer: { phase: string; secondsLeft: number } | null;
  myTeam: TeamMember[];
  theirTeam: TeamMember[];
  bans: { mine: string[]; theirs: string[] };
  /** Random modes (ARAM, ARAM: Mayhem): shared bench and rerolls; null or missing in draft. */
  aram?: { bench: { id: number; name: string }[]; rerolls: number; canReroll: boolean; choosing?: boolean } | null;
  trades?: { cellId: number; state: 'available' | 'sent' | 'received' }[];
  canChooseSkin?: boolean;
}

export interface EogPlayer {
  name: string; championId: number; champion: string; kills: number; deaths: number; assists: number; me: boolean;
}
export interface EndOfGame {
  win: boolean | null;
  gameLength: number;
  gameMode: string;
  me: (EogPlayer & { cs: number; gold: number; damage: number; level: number }) | null;
  teams: { mine: boolean; win: boolean | null; players: EogPlayer[] }[];
}

/** 14200 -> "14.2k" */
export function shortNumber(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}k` : String(Math.round(n));
}

export type ConnStatus = 'unpaired' | 'connecting' | 'online' | 'offline';

export interface AppState {
  status: ConnStatus;
  pcOnline: boolean;
  clientConnected: boolean;
  phase: string;
  summoner: Summoner | null;
  lobby: LobbyView | null;
  search: SearchView | null;
  readyCheck: ReadyCheckView | null;
  champSelect: ChampSelectView | null;
  /** When the last champ select update arrived, to count its timer down locally. */
  champSelectAt: number;
}

export const initialState: AppState = {
  status: 'unpaired', pcOnline: false, clientConnected: false, phase: 'None',
  summoner: null, lobby: null, search: null, readyCheck: null, champSelect: null, champSelectAt: 0,
};

export type Action =
  | { type: 'status'; status: ConnStatus }
  | { type: 'pcOnline'; online: boolean }
  | { type: 'snapshot'; data: Record<string, unknown> }
  | { type: 'event'; name: string; data: unknown; at?: number }
  | { type: 'reset' };

/** Clears views that only make sense in some phases, so stale screens never linger. */
function tidy(s: AppState): AppState {
  return {
    ...s,
    search: s.phase === 'Matchmaking' ? s.search : null,
    readyCheck: s.phase === 'ReadyCheck' ? s.readyCheck : null,
    champSelect: s.phase === 'ChampSelect' ? s.champSelect : null,
  };
}

export function reduce(s: AppState, a: Action): AppState {
  switch (a.type) {
    case 'status':
      return { ...s, status: a.status };
    case 'pcOnline':
      return a.online ? { ...s, pcOnline: true } : { ...s, pcOnline: false, clientConnected: false };
    case 'reset':
      return initialState;
    case 'snapshot': {
      const d = a.data;
      const connected = (d.client as { connected?: boolean } | undefined)?.connected === true;
      return tidy({
        ...s,
        pcOnline: true,
        clientConnected: connected,
        phase: typeof d.phase === 'string' ? d.phase : 'None',
        summoner: (d.summoner as Summoner) ?? s.summoner,
        lobby: (d.lobby as LobbyView) ?? null,
        search: (d.search as SearchView) ?? null,
        readyCheck: (d.readyCheck as ReadyCheckView) ?? null,
        champSelect: (d.champSelect as ChampSelectView) ?? null,
        champSelectAt: Date.now(),
      });
    }
    case 'event': {
      switch (a.name) {
        case 'client': {
          const connected = (a.data as { connected?: boolean } | null)?.connected === true;
          return connected
            ? { ...s, clientConnected: true }
            : { ...s, clientConnected: false, phase: 'None', lobby: null, search: null, readyCheck: null, champSelect: null };
        }
        case 'phase':
          return tidy({ ...s, phase: typeof a.data === 'string' ? a.data : 'None' });
        case 'lobby':
          return { ...s, lobby: (a.data as LobbyView) ?? null };
        case 'search':
          return { ...s, search: (a.data as SearchView) ?? null };
        case 'readyCheck':
          return { ...s, readyCheck: (a.data as ReadyCheckView) ?? null };
        case 'champSelect':
          return { ...s, champSelect: (a.data as ChampSelectView) ?? null, champSelectAt: a.at ?? Date.now() };
      }
      return s;
    }
  }
}

/** Seconds left in the current champ select phase, counting down since the last update. */
export function secondsLeft(s: AppState, now = Date.now()): number | null {
  const t = s.champSelect?.timer;
  if (!t) return null;
  return Math.max(0, Math.round(t.secondsLeft - (now - s.champSelectAt) / 1000));
}

// ---- relay address ----------------------------------------------------------

function isPrivateHost(host: string): boolean {
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') return true;
  const m = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

/**
 * Checks and tidies a relay address. wss:// always; ws:// only to this device or
 * a home network (192.168.x.x, 10.x.x.x, 172.16-31.x.x) for testing.
 */
export function normalizeRelayUrl(input: string): string {
  let text = input.trim();
  if (!text) throw new Error('Enter the relay address shown on your PC');
  // people paste web addresses: https -> wss, http -> ws
  text = text.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) && !/^wss?:\/\//i.test(text)) {
    throw new Error('The address must start with wss://');
  }
  if (!/^wss?:\/\//i.test(text)) text = (/^[\d.]+(:\d+)?(\/|$)|^localhost/i.test(text) ? 'ws://' : 'wss://') + text;
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    throw new Error('That is not a valid address');
  }
  if (u.protocol === 'ws:' && !isPrivateHost(u.hostname)) {
    throw new Error('Use a secure address (wss://). Plain ws:// only works on your home network.');
  }
  if (u.protocol !== 'ws:' && u.protocol !== 'wss:') throw new Error('The address must start with wss://');
  if (u.pathname === '/' || u.pathname === '') u.pathname = '/ws';
  return u.toString();
}

/** Uppercases a typed pairing code and adds the dash: "ab12cd34" -> "AB12-CD34". */
export function formatCodeInput(raw: string): string {
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  return clean.length > 4 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean;
}

// ---- labels and images ---------------------------------------------------------

export type ModeArt = 'rift' | 'aram';
export interface QueueInfo { key: string; id: number; label: string; sub: string; roles: boolean; art: ModeArt; accent: string; tint?: string }

export const QUEUES: QueueInfo[] = [
  { key: 'solo', id: 420, label: 'Ranked Solo/Duo', sub: "Summoner's Rift · ranked", roles: true, art: 'rift', accent: '#F2C66D', tint: '#F2C66D' },
  { key: 'flex', id: 440, label: 'Ranked Flex', sub: "Summoner's Rift · ranked", roles: true, art: 'rift', accent: '#F2C66D', tint: '#F2C66D' },
  { key: 'draft', id: 400, label: 'Normal Draft', sub: "Summoner's Rift", roles: true, art: 'rift', accent: '#2EE6B8' },
  { key: 'quickplay', id: 480, label: 'Quickplay', sub: "Summoner's Rift · fast", roles: true, art: 'rift', accent: '#38C8FF', tint: '#38C8FF' },
  { key: 'aram', id: 450, label: 'ARAM', sub: 'Howling Abyss', roles: false, art: 'aram', accent: '#7FB8FF' },
  { key: 'mayhem', id: 2400, label: 'ARAM: Mayhem', sub: 'Howling Abyss · augments', roles: false, art: 'aram', accent: '#E25CFF', tint: '#E25CFF' },
];

export function queueInfo(id: number | null | undefined): QueueInfo | undefined {
  return QUEUES.find((q) => q.id === id);
}

export function queueName(id: number | null | undefined): string {
  return QUEUES.find((q) => q.id === id)?.label ?? (id ? `Queue ${id}` : 'Lobby');
}

export const ROLES: { key: string; api: string; label: string }[] = [
  { key: 'top', api: 'TOP', label: 'Top' },
  { key: 'jungle', api: 'JUNGLE', label: 'Jungle' },
  { key: 'mid', api: 'MIDDLE', label: 'Mid' },
  { key: 'bot', api: 'BOTTOM', label: 'Bot' },
  { key: 'support', api: 'UTILITY', label: 'Support' },
  { key: 'fill', api: 'FILL', label: 'Fill' },
];

export function roleLabel(api: string | null | undefined): string {
  if (!api) return '—';
  const v = api.toUpperCase();
  return ROLES.find((r) => r.api === v || r.key.toUpperCase() === v)?.label ?? (v === 'UNSELECTED' ? '—' : api);
}

const CDRAGON = 'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default';

export function championIcon(id: number): string | null {
  return id > 0 ? `${CDRAGON}/v1/champion-icons/${id}.png` : null;
}

export function profileIcon(id: number | null | undefined): string | null {
  return id && id > 0 ? `${CDRAGON}/v1/profile-icons/${id}.jpg` : null;
}

/** Wide splash art of a champion's base skin (needs the champion's alias, e.g. "MonkeyKing"). */
export function championSplash(alias: string | null | undefined): string | null {
  if (!alias) return null;
  const a = alias.toLowerCase();
  return `${CDRAGON}/assets/characters/${a}/skins/base/images/${a}_splash_centered_0.jpg`;
}

const RUNE_STYLES: Record<number, string> = {
  8000: 'v1/perk-images/Styles/7201_Precision.png',
  8100: 'v1/perk-images/Styles/7200_Domination.png',
  8200: 'v1/perk-images/Styles/7202_Sorcery.png',
  8300: 'v1/perk-images/Styles/7203_Whimsy.png',
  8400: 'v1/perk-images/Styles/7204_Resolve.png',
};

export function runeStyleIcon(styleId: number | null | undefined): string | null {
  return styleId && RUNE_STYLES[styleId] ? `${CDRAGON}/${RUNE_STYLES[styleId].toLowerCase()}` : null;
}

export const RUNE_STYLE_COLOR: Record<number, string> = {
  8000: '#C8AA6E', 8100: '#D44242', 8200: '#9FAAFC', 8300: '#49AAB9', 8400: '#A1D586',
};

/** A client asset path as sent by the PC ("assets/characters/...") on CommunityDragon. */
export function assetUrl(path: string | null | undefined): string | null {
  return path ? `${CDRAGON}/${path.replace(/^\/+/, '').toLowerCase()}` : null;
}

export function spellIcon(path: string | null | undefined): string | null {
  return path ? `${CDRAGON}/${path.replace(/^\/+/, '')}` : null;
}

export function formatSeconds(total: number | null | undefined): string {
  const t = Math.max(0, Math.round(total ?? 0));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

export const PHASE_TEXT: Record<string, string> = {
  InProgress: 'Game in progress',
  GameStart: 'Game is starting',
  Reconnect: 'Game running: reconnect on your PC',
  WaitingForStats: 'Waiting for stats',
  PreEndOfGame: 'Game ending',
  EndOfGame: 'Game over',
  CheckedIntoTournament: 'Checked into a tournament',
};
