// Trimmed views of the client's state for the phone. Raw client data must never
// leave the PC: e.g. the lobby object carries chat login JWTs and player ids.
// Everything sent to the relay goes through these functions.

import type { GameData } from './gamedata.ts';
import { benchIds, findMyAction, type ChampSelectSession } from './champselect.ts';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

export interface LobbyView {
  queueId: number | null;
  members: number;
  isCustom: boolean;
  canStartSearch: boolean;
  myRoles: { first: string | null; second: string | null };
}

export function lobbyView(raw: unknown): LobbyView | null {
  if (!isObj(raw)) return null;
  const cfg = isObj(raw.gameConfig) ? raw.gameConfig : {};
  const me = isObj(raw.localMember) ? raw.localMember : {};
  return {
    queueId: num(cfg.queueId),
    members: Array.isArray(raw.members) ? raw.members.length : 0,
    isCustom: cfg.isCustom === true,
    canStartSearch: raw.canStartActivity === true,
    myRoles: { first: str(me.firstPositionPreference) || null, second: str(me.secondPositionPreference) || null },
  };
}

export interface SearchView {
  state: string | null;
  timeInQueue: number | null;
  estimatedQueueTime: number | null;
}

export function searchView(raw: unknown): SearchView | null {
  if (!isObj(raw)) return null;
  return { state: str(raw.searchState), timeInQueue: num(raw.timeInQueue), estimatedQueueTime: num(raw.estimatedQueueTime) };
}

export interface ReadyCheckView {
  state: string | null;
  myResponse: string | null;
  timer: number | null;
}

export function readyCheckView(raw: unknown): ReadyCheckView | null {
  if (!isObj(raw)) return null;
  return { state: str(raw.state), myResponse: str(raw.playerResponse), timer: num(raw.timer) };
}

export interface ChampSelectView {
  myCellId: number;
  myTurn: 'pick' | 'ban' | null;
  timer: { phase: string; secondsLeft: number } | null;
  myTeam: {
    cellId: number; position: string; championId: number; champion: string; hoverId: number; name: string;
    spell1Id: number; spell2Id: number; skinId: number;
  }[];
  theirTeam: { cellId: number; position: string; championId: number; champion: string }[];
  bans: { mine: string[]; theirs: string[] };
  /** Random modes (ARAM, ARAM: Mayhem): the shared bench and rerolls; null in draft modes. */
  aram: { bench: { id: number; name: string }[]; rerolls: number; canReroll: boolean; choosing: boolean } | null;
  /** Trades with teammates that can be offered or answered (state: available, sent, received). */
  trades: { cellId: number; state: 'available' | 'sent' | 'received' }[];
  canChooseSkin: boolean;
}

const TRADE_STATES: Record<string, 'available' | 'sent' | 'received'> = { AVAILABLE: 'available', SENT: 'sent', RECEIVED: 'received' };

export async function champSelectView(raw: unknown, data: GameData): Promise<ChampSelectView | null> {
  if (!isObj(raw) || !Array.isArray(raw.actions)) return null;
  const s = raw as unknown as ChampSelectSession;
  const name = (id: number) => data.championName(id);
  const myTurn = findMyAction(s, 'ban') ? 'ban' : findMyAction(s, 'pick') ? 'pick' : null;
  return {
    myCellId: s.localPlayerCellId,
    myTurn,
    timer: s.timer
      ? { phase: s.timer.phase, secondsLeft: Math.max(0, Math.round(s.timer.adjustedTimeLeftInPhase / 1000)) }
      : null,
    myTeam: await Promise.all(
      (s.myTeam ?? []).map(async (p) => ({
        cellId: p.cellId,
        position: p.assignedPosition ?? '',
        championId: p.championId,
        champion: await name(p.championId),
        hoverId: p.championPickIntent ?? 0,
        name: p.gameName ?? '',
        spell1Id: p.spell1Id ?? 0,
        spell2Id: p.spell2Id ?? 0,
        skinId: p.selectedSkinId ?? 0,
      })),
    ),
    theirTeam: await Promise.all(
      (s.theirTeam ?? []).map(async (p) => ({
        cellId: p.cellId,
        position: p.assignedPosition ?? '',
        championId: p.championId,
        champion: await name(p.championId),
      })),
    ),
    bans: {
      mine: await Promise.all((s.bans?.myTeamBans ?? []).filter((id) => id > 0).map(name)),
      theirs: await Promise.all((s.bans?.theirTeamBans ?? []).filter((id) => id > 0).map(name)),
    },
    aram: s.benchEnabled || s.allowSubsetChampionPicks
      ? {
          // Mayhem: the player picks one of the offered cards (ask "pickChoices" for them)
          choosing: Boolean(s.allowSubsetChampionPicks) && myTurn === 'pick',
          bench: await Promise.all(benchIds(s).map(async (id) => ({ id, name: await name(id) }))),
          rerolls: Math.max(0, Number(s.rerollsRemaining) || 0),
          canReroll: Boolean(s.allowRerolling) && Number(s.rerollsRemaining) > 0,
        }
      : null,
    trades: (Array.isArray(s.trades) ? s.trades : [])
      .filter((t) => t && Number.isInteger(t.cellId) && TRADE_STATES[String(t.state).toUpperCase()])
      .map((t) => ({ cellId: t.cellId, state: TRADE_STATES[String(t.state).toUpperCase()] })),
    canChooseSkin: s.allowSkinSelection !== false,
  };
}

// ---- end of game -------------------------------------------------------------------

export interface EogPlayer {
  name: string; championId: number; champion: string; kills: number; deaths: number; assists: number; me: boolean;
}

export interface EndOfGameView {
  win: boolean | null;
  gameLength: number; // seconds
  gameMode: string;
  me: (EogPlayer & { cs: number; gold: number; damage: number; level: number }) | null;
  teams: { mine: boolean; win: boolean | null; players: EogPlayer[] }[];
}

/** Trims the client's end-of-game stats block to what the result screen shows (no ids that identify accounts). */
export function endOfGameView(raw: unknown): EndOfGameView | null {
  if (!isObj(raw)) return null;
  const stat = (p: Obj, key: string) => num(isObj(p.stats) ? p.stats[key] : null) ?? 0;
  const local = isObj(raw.localPlayer) ? raw.localPlayer : null;
  const localChamp = local ? num(local.championId) ?? 0 : 0;
  const localName = local ? str(local.riotIdGameName) ?? str(local.summonerName) ?? '' : '';
  const player = (p: Obj): EogPlayer => {
    const championId = num(p.championId) ?? 0;
    const name = str(p.riotIdGameName) ?? str(p.summonerName) ?? '';
    return {
      name, championId, champion: str(p.championName) ?? '',
      kills: stat(p, 'CHAMPIONS_KILLED'), deaths: stat(p, 'NUM_DEATHS'), assists: stat(p, 'ASSISTS'),
      me: !!local && championId === localChamp && (!localName || name === localName),
    };
  };
  const teams = (Array.isArray(raw.teams) ? raw.teams : []).filter(isObj).map((t) => ({
    mine: t.isPlayerTeam === true,
    win: typeof t.isWinningTeam === 'boolean' ? t.isWinningTeam : null,
    players: (Array.isArray(t.players) ? t.players : []).filter(isObj).map(player),
  }));
  const myTeam = teams.find((t) => t.mine);
  const win = myTeam?.win ?? (local ? (stat(local, 'WIN') ? true : stat(local, 'LOSE') ? false : null) : null);
  return {
    win,
    gameLength: Math.max(0, Math.round(num(raw.gameLength) ?? 0)),
    gameMode: str(raw.gameMode) ?? '',
    me: local
      ? {
          ...player(local), me: true,
          cs: stat(local, 'MINIONS_KILLED') + stat(local, 'NEUTRAL_MINIONS_KILLED'),
          gold: stat(local, 'GOLD_EARNED'),
          damage: stat(local, 'TOTAL_DAMAGE_DEALT_TO_CHAMPIONS'),
          level: stat(local, 'LEVEL') || num(local.level) || 0,
        }
      : null,
    teams: teams.sort((a, b) => Number(b.mine) - Number(a.mine)),
  };
}
