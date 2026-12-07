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
}

export interface ChampSelectSession {
  localPlayerCellId: number;
  actions: ChampSelectAction[][];
  myTeam: ChampSelectPlayer[];
  theirTeam: ChampSelectPlayer[];
  bans?: { myTeamBans: number[]; theirTeamBans: number[] };
  timer?: { phase: string; adjustedTimeLeftInPhase: number };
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
