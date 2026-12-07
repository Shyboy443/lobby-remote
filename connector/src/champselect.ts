// Helpers for reading the champ select session the client sends.

export interface ChampSelectAction {
  id: number;
  actorCellId: number;
  championId: number;
  completed: boolean;
  isInProgress: boolean;
  type: 'pick' | 'ban' | string;
}

export interface ChampSelectPlayer {
  cellId: number;
  championId: number;
  championPickIntent?: number;
  assignedPosition?: string;
  spell1Id?: number;
  spell2Id?: number;
  gameName?: string;
  selectedSkinId?: number;
}

/** A champion trade offer between two teammates (ARAM and other random modes). */
export interface ChampSelectTrade {
  id: number;
  cellId: number;
  state: string; // AVAILABLE, BUSY, INVALID, SENT, RECEIVED, ...
}

export interface ChampSelectSession {
  localPlayerCellId: number;
  actions: ChampSelectAction[][];
  myTeam: ChampSelectPlayer[];
  theirTeam: ChampSelectPlayer[];
  bans?: { myTeamBans: number[]; theirTeamBans: number[] };
  timer?: { phase: string; adjustedTimeLeftInPhase: number };
  // random modes (ARAM, ARAM: Mayhem): a shared bench to swap with, rerolls, trades
  benchEnabled?: boolean;
  benchChampions?: { championId: number }[];
  benchChampionIds?: number[]; // older clients
  allowRerolling?: boolean;
  rerollsRemaining?: number;
  trades?: ChampSelectTrade[];
  allowSkinSelection?: boolean;
  allowSubsetChampionPicks?: boolean; // Mayhem: choose one of a few offered champions
}

/** Champion ids on the shared bench (empty when the mode has no bench). */
export function benchIds(session: ChampSelectSession): number[] {
  if (!session.benchEnabled) return [];
  const ids = Array.isArray(session.benchChampions)
    ? session.benchChampions.map((b) => b?.championId)
    : session.benchChampionIds ?? [];
  return ids.filter((id): id is number => Number.isInteger(id) && id > 0);
}

/**
 * The local player's action of the given type that is running now and not done.
 * Returns null when it is not the player's turn for that type.
 */
export function findMyAction(session: ChampSelectSession, type: 'pick' | 'ban'): ChampSelectAction | null {
  const me = session.localPlayerCellId;
  for (const group of session.actions ?? []) {
    for (const a of group) {
      if (a.actorCellId === me && a.type === type && !a.completed && a.isInProgress) return a;
    }
  }
  return null;
}

/** The player's not-yet-done pick, even before their turn (used to hover a champion early). */
export function findMyPendingPick(session: ChampSelectSession): ChampSelectAction | null {
  const me = session.localPlayerCellId;
  for (const group of session.actions ?? []) {
    for (const a of group) {
      if (a.actorCellId === me && a.type === 'pick' && !a.completed) return a;
    }
  }
  return null;
}
