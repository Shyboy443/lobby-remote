// The only actions the connector will carry out. Later the phone sends these as JSON
// through the relay, so every field is checked here and no raw API path is ever
// taken from the caller.

import { LcuError, type LcuClient } from './lcu.ts';
import { GameData } from './gamedata.ts';
import { findMyAction, findMyPendingPick, type ChampSelectSession } from './champselect.ts';
import {
  champSelectView, lobbyView, readyCheckView, searchView,
  type ChampSelectView, type LobbyView, type ReadyCheckView, type SearchView,
} from './views.ts';

export interface StateView {
  phase: string;
  summoner: { gameName: string; tagLine: string; level: number; iconId: number } | null;
  lobby: LobbyView | null;
  search: SearchView | null;
  readyCheck: ReadyCheckView | null;
  champSelect: ChampSelectView | null;
}

// Queue ids change between seasons; checked against the live client on 2026-12-07
// (GET /lol-game-queues/v1/queues). Any other id can still be passed as a number.
export const QUEUES: Record<string, number> = {
  solo: 420, // Ranked Solo/Duo
  flex: 440, // Ranked Flex
  draft: 400, // Normal Draft
  quickplay: 480, // Swiftplay / Quickplay
  aram: 450,
  mayhem: 2400, // ARAM: Mayhem (KIWI)
  arena: 1750, // CHERRY
};

export const ROLES: Record<string, string> = {
  top: 'TOP',
  jungle: 'JUNGLE', jg: 'JUNGLE', jungler: 'JUNGLE',
  mid: 'MIDDLE', middle: 'MIDDLE',
  bot: 'BOTTOM', bottom: 'BOTTOM', adc: 'BOTTOM',
  support: 'UTILITY', sup: 'UTILITY', supp: 'UTILITY', utility: 'UTILITY',
  fill: 'FILL',
};

export class CommandError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CommandError';
  }
}

export type Command =
  | { type: 'state' }
  | { type: 'createLobby'; queue: string | number }
  | { type: 'leaveLobby' }
  | { type: 'setRoles'; first: string; second?: string }
  | { type: 'startSearch' }
  | { type: 'cancelSearch' }
  | { type: 'accept' }
  | { type: 'decline' }
  | { type: 'pick'; champion: string | number; lock?: boolean }
  | { type: 'lockIn' }
  | { type: 'ban'; champion: string | number; lock?: boolean }
  | { type: 'setSpells'; spell1: string | number; spell2: string | number }
  | { type: 'listRunePages' }
  | { type: 'listChampions' }
  | { type: 'listSpells' }
  | { type: 'setRunePage'; page: string | number };

export const COMMAND_TYPES = [
  'state', 'createLobby', 'leaveLobby', 'setRoles', 'startSearch', 'cancelSearch', 'accept', 'decline',
  'pick', 'lockIn', 'ban', 'setSpells', 'listRunePages', 'setRunePage', 'listChampions', 'listSpells',
] as const;

// ---- input checks ---------------------------------------------------------

function obj(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new CommandError('Command must be an object');
  return input as Record<string, unknown>;
}

function nameOrId(v: unknown, field: string): string | number {
  if (typeof v === 'number' && Number.isInteger(v) && v > 0) return v;
  if (typeof v === 'string' && v.trim() && v.length <= 64) return v.trim();
  throw new CommandError(`"${field}" must be a name or a positive id`);
}

function optBool(v: unknown, field: string): boolean | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== 'boolean') throw new CommandError(`"${field}" must be true or false`);
  return v;
}

export function parseRole(v: unknown): string {
  if (typeof v !== 'string') throw new CommandError('Role must be text');
  const r = ROLES[v.trim().toLowerCase()];
  if (!r) throw new CommandError(`Unknown role "${v}". Use top, jungle, mid, bot, support or fill`);
  return r;
}

export function parseQueue(v: unknown): number {
  if (typeof v === 'number' && Number.isInteger(v) && v > 0) return v;
  if (typeof v === 'string') {
    const t = v.trim().toLowerCase();
    if (/^\d+$/.test(t)) return Number(t);
    if (QUEUES[t]) return QUEUES[t];
  }
  throw new CommandError(`Unknown queue "${String(v)}". Use ${Object.keys(QUEUES).join(', ')} or a queue id`);
}

/** Checks untrusted input and returns a well-formed command, or throws CommandError. */
export function parseCommand(input: unknown): Command {
  const o = obj(input);
  switch (o.type) {
    case 'state':
    case 'leaveLobby':
    case 'startSearch':
    case 'cancelSearch':
    case 'accept':
    case 'decline':
    case 'lockIn':
    case 'listRunePages':
    case 'listChampions':
    case 'listSpells':
      return { type: o.type };
    case 'createLobby':
      parseQueue(o.queue);
      return { type: 'createLobby', queue: o.queue as string | number };
    case 'setRoles':
      parseRole(o.first);
      if (o.second !== undefined) parseRole(o.second);
      return { type: 'setRoles', first: o.first as string, second: o.second as string | undefined };
    case 'pick':
      return { type: 'pick', champion: nameOrId(o.champion, 'champion'), lock: optBool(o.lock, 'lock') };
    case 'ban':
      return { type: 'ban', champion: nameOrId(o.champion, 'champion'), lock: optBool(o.lock, 'lock') };
    case 'setSpells':
      return { type: 'setSpells', spell1: nameOrId(o.spell1, 'spell1'), spell2: nameOrId(o.spell2, 'spell2') };
    case 'setRunePage':
      return { type: 'setRunePage', page: nameOrId(o.page, 'page') };
    default:
      throw new CommandError(`Unknown command type "${String(o.type)}"`);
  }
}

// ---- running commands -------------------------------------------------------

async function getOrNull<T>(client: LcuClient, path: string): Promise<T | null> {
  try {
    return await client.get<T>(path);
  } catch (e) {
    if (e instanceof LcuError && e.status === 404) return null;
    throw e;
  }
}

async function requirePhase(client: LcuClient, allowed: string[], doing: string): Promise<void> {
  const phase = await client.get<string>('/lol-gameflow/v1/gameflow-phase');
  if (!allowed.includes(phase)) {
    throw new CommandError(`Can't ${doing} now: the client is in "${phase}", not ${allowed.join(' or ')}`);
  }
}

async function session(client: LcuClient): Promise<ChampSelectSession> {
  const s = await getOrNull<ChampSelectSession>(client, '/lol-champ-select/v1/session');
  if (!s) throw new CommandError('Not in champ select');
  return s;
}

interface RunePage {
  id: number;
  name: string;
  isActive?: boolean;
  isEditable?: boolean;
  current?: boolean;
  primaryStyleId?: number;
  subStyleId?: number;
}

export class Commands {
  readonly client: LcuClient;
  readonly data: GameData;

  constructor(client: LcuClient, data?: GameData) {
    this.client = client;
    this.data = data ?? new GameData(client);
  }

  /** Checks and runs one command. Accepts untrusted input. */
  async run(input: unknown): Promise<unknown> {
    const cmd = parseCommand(input);
    const c = this.client;
    switch (cmd.type) {
      case 'state':
        return this.state();

      case 'createLobby': {
        await requirePhase(c, ['None', 'Lobby'], 'create a lobby');
        const queueId = parseQueue(cmd.queue);
        await c.post('/lol-lobby/v2/lobby', { queueId });
        return { queueId };
      }
      case 'leaveLobby':
        await c.delete('/lol-lobby/v2/lobby');
        return { ok: true };

      case 'setRoles': {
        await requirePhase(c, ['Lobby'], 'choose roles');
        const first = parseRole(cmd.first);
        const second = cmd.second === undefined ? (first === 'FILL' ? 'UNSELECTED' : 'FILL') : parseRole(cmd.second);
        if (first === second && first !== 'FILL') throw new CommandError('Pick two different roles');
        // Right after a lobby opens the client loads its saved roles and can overwrite
        // ours, so check and apply again if needed.
        for (let attempt = 0; attempt < 3; attempt++) {
          await c.put('/lol-lobby/v2/lobby/members/localMember/position-preferences', {
            firstPreference: first,
            secondPreference: second,
          });
          if (await this.rolesAre(first, second)) return { first, second };
        }
        throw new CommandError(`The client didn't keep your roles (${first} / ${second}). Try again.`);
      }
      case 'startSearch':
        await requirePhase(c, ['Lobby'], 'start the queue');
        await c.post('/lol-lobby/v2/lobby/matchmaking/search');
        return { ok: true };
      case 'cancelSearch':
        await c.delete('/lol-lobby/v2/lobby/matchmaking/search');
        return { ok: true };

      case 'accept':
        await requirePhase(c, ['ReadyCheck'], 'accept a match');
        await c.post('/lol-matchmaking/v1/ready-check/accept');
        return { ok: true };
      case 'decline':
        await requirePhase(c, ['ReadyCheck'], 'decline a match');
        await c.post('/lol-matchmaking/v1/ready-check/decline');
        return { ok: true };

      case 'pick':
        return this.pickOrBan('pick', cmd.champion, cmd.lock ?? false);
      case 'ban':
        return this.pickOrBan('ban', cmd.champion, cmd.lock ?? false);
      case 'lockIn': {
        const s = await session(c);
        const action = findMyAction(s, 'pick');
        if (!action) throw new CommandError("It isn't your turn to pick");
        if (!action.championId) throw new CommandError('Choose a champion first');
        await c.patch(`/lol-champ-select/v1/session/actions/${action.id}`, {
          championId: action.championId,
          completed: true,
        });
        return { champion: await this.data.championName(action.championId), locked: true };
      }

      case 'setSpells': {
        const s = await session(c);
        const flow = await getOrNull<{ gameData?: { queue?: { gameMode?: string } } }>(c, '/lol-gameflow/v1/session');
        const mode = flow?.gameData?.queue?.gameMode || 'CLASSIC';
        const s1 = await this.data.spell(cmd.spell1, mode);
        const s2 = await this.data.spell(cmd.spell2, mode);
        if (s1.id === s2.id) throw new CommandError('Pick two different summoner spells');

        // The client silently ignores spells that break its position rules
        // (checked live: a jungler can't drop Smite), so check first and read back after.
        const me = s.myTeam?.find((p) => p.cellId === s.localPlayerCellId);
        const isSmite = (n: string) => /smite/i.test(n);
        const pos = me?.assignedPosition?.toLowerCase() ?? '';
        if (pos === 'jungle' && !isSmite(s1.name) && !isSmite(s2.name)) {
          throw new CommandError('Jungle has to take Smite. Pick Smite plus one other spell.');
        }
        // also checked live: as support the client refused Ignite + Smite
        if (pos && pos !== 'jungle' && (isSmite(s1.name) || isSmite(s2.name))) {
          throw new CommandError(`Only junglers can take Smite (you are ${pos}).`);
        }
        await c.patch('/lol-champ-select/v1/session/my-selection', { spell1Id: s1.id, spell2Id: s2.id });
        if (!(await this.spellsAre(s1.id, s2.id))) {
          throw new CommandError(`The client didn't accept ${s1.name} + ${s2.name}. This mode or position may not allow them.`);
        }
        return { spell1: s1.name, spell2: s2.name };
      }

      case 'listRunePages':
        return this.runePages();

      case 'listChampions': {
        // champions with what you may do with each right now (owned, not taken, not banned)
        await session(c);
        const [all, pickable, bannable] = await Promise.all([
          this.data.getChampions(),
          c.get<number[]>('/lol-champ-select/v1/pickable-champion-ids'),
          c.get<number[]>('/lol-champ-select/v1/bannable-champion-ids'),
        ]);
        const p = new Set(pickable);
        const b = new Set(bannable);
        return all
          .filter((ch) => p.has(ch.id) || b.has(ch.id))
          .map((ch) => ({ id: ch.id, name: ch.name, pickable: p.has(ch.id), bannable: b.has(ch.id) }))
          .sort((x, y) => x.name.localeCompare(y.name));
      }

      case 'listSpells': {
        const flow = await getOrNull<{ gameData?: { queue?: { gameMode?: string } } }>(c, '/lol-gameflow/v1/session');
        const mode = flow?.gameData?.queue?.gameMode || 'CLASSIC';
        const spells = (await this.data.getSpells()).filter((sp) => sp.gameModes?.includes(mode));
        return spells
          .map((sp) => ({ id: sp.id, name: sp.name, icon: sp.icon ?? null }))
          .sort((x, y) => x.name.localeCompare(y.name));
      }
      case 'setRunePage': {
        const pages = await this.runePages();
        const page =
          typeof cmd.page === 'number' || /^\d+$/.test(String(cmd.page))
            ? pages.find((p) => p.id === Number(cmd.page))
            : pages.find((p) => p.name.toLowerCase() === String(cmd.page).toLowerCase()) ??
              (() => {
                const hits = pages.filter((p) => p.name.toLowerCase().includes(String(cmd.page).toLowerCase()));
                return hits.length === 1 ? hits[0] : undefined;
              })();
        if (!page) throw new CommandError(`No single rune page matches "${cmd.page}"`);
        await c.put('/lol-perks/v1/currentpage', page.id);
        return { id: page.id, name: page.name };
      }
    }
  }

  /** Polls the lobby briefly until the local player's roles match. */
  private async rolesAre(first: string, second: string, timeoutMs = 1200): Promise<boolean> {
    const until = Date.now() + timeoutMs;
    for (;;) {
      const lobby = await getOrNull<{ localMember?: { firstPositionPreference?: string; secondPositionPreference?: string } }>(
        this.client, '/lol-lobby/v2/lobby',
      );
      const me = lobby?.localMember;
      if (me && me.firstPositionPreference === first && me.secondPositionPreference === second) return true;
      if (!lobby || Date.now() >= until) return false;
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  /** Polls champ select briefly until the local player's spells match. */
  private async spellsAre(spell1Id: number, spell2Id: number, timeoutMs = 2000): Promise<boolean> {
    const until = Date.now() + timeoutMs;
    for (;;) {
      const s = await getOrNull<ChampSelectSession>(this.client, '/lol-champ-select/v1/session');
      const me = s?.myTeam?.find((p) => p.cellId === s.localPlayerCellId);
      if (me && me.spell1Id === spell1Id && me.spell2Id === spell2Id) return true;
      if (!s || Date.now() >= until) return false;
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  private async runePages(): Promise<{ id: number; name: string; active: boolean; primaryStyleId: number; subStyleId: number }[]> {
    const pages = await this.client.get<RunePage[]>('/lol-perks/v1/pages');
    // "current" is the page in use; "isActive" only means the page is valid.
    // The style ids (Precision, Domination, ...) only pick the page's icon on the phone.
    const styleId = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : 0);
    return pages.map((p) => ({
      id: p.id, name: p.name, active: Boolean(p.current),
      primaryStyleId: styleId(p.primaryStyleId), subStyleId: styleId(p.subStyleId),
    }));
  }

  private async pickOrBan(type: 'pick' | 'ban', query: string | number, lock: boolean): Promise<unknown> {
    const c = this.client;
    const s = await session(c);
    const champ = await this.data.champion(query);

    const allowed = await c.get<number[]>(
      type === 'pick' ? '/lol-champ-select/v1/pickable-champion-ids' : '/lol-champ-select/v1/bannable-champion-ids',
    );
    if (!allowed.includes(champ.id)) throw new CommandError(`${champ.name} can't be ${type === 'pick' ? 'picked' : 'banned'} right now`);

    // Hovering a pick is allowed before your turn; locking and banning need your turn.
    const action = type === 'pick' && !lock ? findMyPendingPick(s) : findMyAction(s, type);
    if (!action) throw new CommandError(`It isn't your turn to ${type}`);

    await c.patch(`/lol-champ-select/v1/session/actions/${action.id}`, {
      championId: champ.id,
      ...(lock ? { completed: true } : {}),
    });
    return { champion: champ.name, championId: champ.id, locked: lock };
  }

  /** Full current state for a phone that just connected (same views as live events). */
  async state(): Promise<StateView> {
    const c = this.client;
    const phase = await c.get<string>('/lol-gameflow/v1/gameflow-phase');
    const summoner = await getOrNull<Record<string, unknown>>(c, '/lol-summoner/v1/current-summoner');
    const lobby = await getOrNull(c, '/lol-lobby/v2/lobby');
    const search = phase === 'Matchmaking' ? await getOrNull(c, '/lol-matchmaking/v1/search') : null;
    const ready = phase === 'ReadyCheck' ? await getOrNull(c, '/lol-matchmaking/v1/ready-check') : null;
    const cs = phase === 'ChampSelect' ? await getOrNull(c, '/lol-champ-select/v1/session') : null;
    return {
      phase,
      summoner: summoner
        ? {
            gameName: String(summoner.gameName ?? ''),
            tagLine: String(summoner.tagLine ?? ''),
            level: Number(summoner.summonerLevel ?? 0),
            iconId: Number(summoner.profileIconId ?? 0),
          }
        : null,
      lobby: lobbyView(lobby),
      search: searchView(search),
      readyCheck: readyCheckView(ready),
      champSelect: await champSelectView(cs, this.data),
    };
  }
}
