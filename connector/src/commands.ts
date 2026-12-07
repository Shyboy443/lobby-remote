// The only actions the connector will carry out. Later the phone sends these as JSON
// through the relay, so every field is checked here and no raw API path is ever
// taken from the caller.

import { createHash, randomBytes } from 'node:crypto';
import { LcuError, type LcuClient } from './lcu.ts';
import { GameData } from './gamedata.ts';
import { assetPath, pageProblem, runeData, type RuneData } from './runes.ts';
import { benchIds, findMyAction, findMyPendingPick, type ChampSelectSession } from './champselect.ts';
import {
  champSelectView, endOfGameView, lobbyView, readyCheckView, searchView,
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
  | { type: 'setRunePage'; page: string | number }
  | { type: 'benchSwap'; champion: string | number }
  | { type: 'reroll' }
  | { type: 'trade'; cellId: number; action: TradeAction }
  | { type: 'listSkins' }
  | { type: 'setSkin'; skin: number }
  | { type: 'endOfGame' }
  | { type: 'playAgain' }
  | { type: 'goHome' }
  | { type: 'reconnect' }
  | { type: 'pickChoices' }
  | { type: 'listFriends' }
  | { type: 'invite'; friend: string }
  | { type: 'runeData' }
  | { type: 'recommendedRunes' }
  | { type: 'saveRunePage'; name: string; primaryStyleId: number; subStyleId: number; perkIds: number[] };

export type TradeAction = 'request' | 'accept' | 'decline' | 'cancel';
const TRADE_ACTIONS: TradeAction[] = ['request', 'accept', 'decline', 'cancel'];

export const COMMAND_TYPES = [
  'state', 'createLobby', 'leaveLobby', 'setRoles', 'startSearch', 'cancelSearch', 'accept', 'decline',
  'pick', 'lockIn', 'ban', 'setSpells', 'listRunePages', 'setRunePage', 'listChampions', 'listSpells',
  'benchSwap', 'reroll', 'trade', 'listSkins', 'setSkin', 'endOfGame', 'playAgain', 'goHome', 'reconnect',
  'pickChoices', 'listFriends', 'invite', 'runeData', 'recommendedRunes', 'saveRunePage',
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
    case 'reroll':
    case 'listSkins':
    case 'endOfGame':
    case 'playAgain':
    case 'goHome':
    case 'reconnect':
    case 'pickChoices':
    case 'listFriends':
    case 'runeData':
    case 'recommendedRunes':
      return { type: o.type };
    case 'saveRunePage': {
      const id = (v: unknown, f: string) => {
        if (!Number.isInteger(v) || (v as number) <= 0) throw new CommandError(`"${f}" must be a rune id`);
        return v as number;
      };
      if (!Array.isArray(o.perkIds) || o.perkIds.length !== 9) throw new CommandError('"perkIds" must be the 9 rune ids of the page');
      const name = o.name === undefined ? 'Lobby Remote' : o.name;
      if (typeof name !== 'string' || !/^[^\u0000-\u001f<>]{1,25}$/.test(name.trim())) {
        throw new CommandError('"name" must be 1-25 characters');
      }
      return {
        type: 'saveRunePage', name: name.trim(),
        primaryStyleId: id(o.primaryStyleId, 'primaryStyleId'), subStyleId: id(o.subStyleId, 'subStyleId'),
        perkIds: o.perkIds.map((x, i) => id(x, `perkIds[${i}]`)),
      };
    }
    case 'invite':
      if (typeof o.friend !== 'string' || !/^[0-9a-f]{16}$/.test(o.friend)) throw new CommandError('"friend" must be a key from listFriends');
      return { type: 'invite', friend: o.friend };
    case 'benchSwap':
      return { type: 'benchSwap', champion: nameOrId(o.champion, 'champion') };
    case 'trade': {
      if (!Number.isInteger(o.cellId) || (o.cellId as number) < 0 || (o.cellId as number) > 20) {
        throw new CommandError('"cellId" must be the seat number of a teammate');
      }
      if (!TRADE_ACTIONS.includes(o.action as TradeAction)) throw new CommandError(`"action" must be ${TRADE_ACTIONS.join(', ')}`);
      return { type: 'trade', cellId: o.cellId as number, action: o.action as TradeAction };
    }
    case 'setSkin':
      if (!Number.isInteger(o.skin) || (o.skin as number) <= 0) throw new CommandError('"skin" must be a skin id');
      return { type: 'setSkin', skin: o.skin as number };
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

const END_PHASES = ['WaitingForStats', 'PreEndOfGame', 'EndOfGame'];

async function ignore404(fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    if (!(e instanceof LcuError && e.status === 404)) throw e;
  }
}

async function session(client: LcuClient): Promise<ChampSelectSession> {
  const s = await getOrNull<ChampSelectSession>(client, '/lol-champ-select/v1/session');
  if (!s) throw new CommandError('Not in champ select');
  return s;
}

interface SkinItem {
  id: number;
  name?: string;
  unlocked?: boolean;
  disabled?: boolean;
  tilePath?: string;
  splashPath?: string;
  childSkins?: (SkinItem & { colors?: string[] })[];
}

export interface SkinView {
  id: number;
  name: string;
  tile: string | null;
  splash: string | null;
  chromas: { id: number; name: string; color: string | null; splash: string | null }[];
}

interface RecommendedPage {
  keystone?: { name?: string; iconPath?: string; recommendationDescriptor?: string };
  perks?: { id: number }[];
  position?: string;
  primaryPerkStyleId?: number;
  secondaryPerkStyleId?: number;
  summonerSpellIds?: number[];
}

interface Friend {
  summonerId?: number;
  puuid?: string;
  gameName?: string;
  gameTag?: string;
  name?: string;
  icon?: number;
  availability?: string;
  product?: string;
  lol?: { gameStatus?: string };
}

export interface FriendView {
  /** Opaque key for "invite": the friend's account ids never leave the PC. */
  key: string;
  name: string;
  tag: string;
  iconId: number;
  status: 'online' | 'away' | 'busy' | 'in-queue' | 'champ-select' | 'in-game' | 'mobile' | 'offline';
  canInvite: boolean;
  invited: boolean;
}

// The Mayhem "pick your champion" cards (only answers while you are choosing).
const SUBSET_PATH = '/lol-lobby-team-builder/champ-select/v1/subset-champion-list';

interface RunePage {
  id: number;
  name: string;
  selectedPerkIds?: number[];
  isTemporary?: boolean;
  isDeletable?: boolean;
  isActive?: boolean;
  isEditable?: boolean;
  current?: boolean;
  primaryStyleId?: number;
  subStyleId?: number;
}

export class Commands {
  readonly client: LcuClient;
  readonly data: GameData;
  /** Salt for friend keys: new every run, so keys can't be matched to accounts elsewhere. */
  private readonly friendSalt = randomBytes(16);
  private runeCache: RuneData | null = null;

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
      case 'pickChoices': {
        await session(c);
        const ids = (await getOrNull<number[]>(c, SUBSET_PATH)) ?? [];
        return Promise.all(
          ids.filter((id) => Number.isInteger(id) && id > 0).map(async (id) => ({ id, name: await this.data.championName(id) })),
        );
      }
      case 'listFriends':
        return this.friends();
      case 'invite': {
        await requirePhase(c, ['Lobby'], 'invite friends');
        const raw = (await c.get<Friend[]>('/lol-chat/v1/friends')) ?? [];
        const f = raw.find((x) => this.friendKey(x) === cmd.friend);
        if (!f || !f.summonerId) throw new CommandError('That friend is not on your friend list any more');
        if (!this.friendStatus(f).canInvite) throw new CommandError(`${f.gameName || 'That friend'} isn't online in League`);
        await c.post('/lol-lobby/v2/lobby/invitations', [{ toSummonerId: f.summonerId }]);
        return { invited: f.gameName ?? '' };
      }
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

      case 'benchSwap': {
        const s = await session(c);
        const bench = benchIds(s);
        if (!s.benchEnabled) throw new CommandError("This mode has no champion bench");
        const champ = await this.data.champion(cmd.champion);
        if (!bench.includes(champ.id)) throw new CommandError(`${champ.name} is not on the bench any more`);
        await c.post(`/lol-champ-select/v1/session/bench/swap/${champ.id}`);
        return { champion: champ.name };
      }

      case 'reroll': {
        const s = await session(c);
        if (!s.allowRerolling) throw new CommandError("This mode doesn't allow rerolls");
        if (!(Number(s.rerollsRemaining) > 0)) throw new CommandError('No rerolls left');
        await c.post('/lol-champ-select/v1/session/my-selection/reroll');
        return { ok: true };
      }

      case 'trade': {
        const s = await session(c);
        const t = (s.trades ?? []).find((x) => x.cellId === cmd.cellId);
        if (!t) throw new CommandError("You can't trade with that player");
        const need: Record<TradeAction, string> = { request: 'AVAILABLE', accept: 'RECEIVED', decline: 'RECEIVED', cancel: 'SENT' };
        if (String(t.state).toUpperCase() !== need[cmd.action]) {
          const now = String(t.state).toLowerCase();
          throw new CommandError(cmd.action === 'request' ? `That trade isn't possible right now (${now})` : `There is no trade to ${cmd.action} (${now})`);
        }
        await c.post(`/lol-champ-select/v1/session/trades/${t.id}/${cmd.action}`);
        return { ok: true };
      }

      case 'listSkins':
        return this.skins();

      case 'endOfGame':
        // null while the client is still waiting for the stats
        return endOfGameView(await getOrNull(c, '/lol-end-of-game/v1/eog-stats-block'));

      case 'playAgain':
        await requirePhase(c, END_PHASES, 'play again');
        await c.post('/lol-lobby/v2/play-again');
        return { ok: true };

      case 'goHome': {
        // close the results and leave the post-game lobby, like the client's close button
        await requirePhase(c, END_PHASES, 'close the results');
        await ignore404(() => c.post('/lol-end-of-game/v1/state/dismiss-stats'));
        // best effort: there may be no post-game lobby to leave
        await c.delete('/lol-lobby/v2/lobby').catch((e: unknown) => {
          if (!(e instanceof LcuError)) throw e;
        });
        return { ok: true };
      }

      case 'reconnect':
        await requirePhase(c, ['Reconnect'], 'reconnect');
        await c.post('/lol-gameflow/v1/reconnect');
        return { ok: true };

      case 'setSkin': {
        const s = await session(c);
        if (s.allowSkinSelection === false) throw new CommandError("Skins can't be chosen right now");
        const skin = (await this.skins()).flatMap((x) => [x, ...x.chromas]).find((x) => x.id === cmd.skin);
        if (!skin) throw new CommandError("You don't own that skin for this champion");
        await c.patch('/lol-champ-select/v1/session/my-selection', { selectedSkinId: skin.id });
        return { skin: skin.name };
      }

      case 'listRunePages':
        return this.runePages();

      case 'runeData':
        return this.runes();

      case 'recommendedRunes': {
        // Riot's suggested pages for your champion, position and map (like the client's "recommended")
        const s = await session(c);
        const me = s.myTeam?.find((p) => p.cellId === s.localPlayerCellId);
        const champ = me?.championId || me?.championPickIntent || 0;
        if (!champ) throw new CommandError('Pick or hover a champion first');
        const flow = await getOrNull<{ gameData?: { queue?: { mapId?: number } } }>(c, '/lol-gameflow/v1/session');
        const mapId = Number(flow?.gameData?.queue?.mapId) || 11;
        const pos = (me?.assignedPosition || '').toUpperCase() || 'NONE';
        const get = (p: string) =>
          getOrNull<RecommendedPage[]>(c, `/lol-perks/v1/recommended-pages/champion/${champ}/position/${p}/map/${mapId}`);
        let recs = (await get(pos)) ?? [];
        if (!recs.length && pos !== 'NONE') recs = (await get('NONE')) ?? [];
        return {
          champion: await this.data.championName(champ),
          pages: recs
            .filter((r) => Array.isArray(r.perks) && r.perks.length === 9)
            .map((r) => ({
              keystone: String(r.keystone?.name ?? ''),
              icon: assetPath(r.keystone?.iconPath),
              about: String(r.keystone?.recommendationDescriptor ?? ''),
              position: String(r.position ?? ''),
              primaryStyleId: Number(r.primaryPerkStyleId),
              subStyleId: Number(r.secondaryPerkStyleId),
              perkIds: r.perks!.map((p) => Number(p?.id)),
              spellIds: Array.isArray(r.summonerSpellIds) ? r.summonerSpellIds.filter((x) => Number.isInteger(x)) : [],
            })),
        };
      }

      case 'saveRunePage':
        return this.savePage(cmd.name, cmd.primaryStyleId, cmd.subStyleId, cmd.perkIds);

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

  /** Owned skins of your current champion (the client's skin carousel), with owned chromas and art paths for the phone. */
  private async skins(): Promise<SkinView[]> {
    const raw = await getOrNull<SkinItem[]>(this.client, '/lol-champ-select/v1/skin-carousel-skins');
    const owned = (k: SkinItem) => Number.isInteger(k.id) && k.unlocked && !k.disabled;
    const hex = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : null);
    return (raw ?? []).filter(owned).map((k) => ({
      id: k.id,
      name: String(k.name ?? ''),
      tile: assetPath(k.tilePath),
      splash: assetPath(k.splashPath),
      chromas: (Array.isArray(k.childSkins) ? k.childSkins : [])
        .filter(owned)
        .map((ch) => ({ id: ch.id, name: String(ch.name ?? ''), color: hex(ch.colors?.[0]), splash: assetPath(ch.splashPath) })),
    }));
  }

  private async runes(): Promise<RuneData> {
    if (!this.runeCache) {
      const [styles, perks] = await Promise.all([this.client.get('/lol-perks/v1/styles'), this.client.get('/lol-perks/v1/perks')]);
      const data = runeData(styles, perks);
      if (!data.styles.length) throw new CommandError("The client didn't send its rune trees. Try again in a moment.");
      this.runeCache = data;
    }
    return this.runeCache;
  }

  /**
   * Saves a rune page and makes it the one in use. Pages are limited, so like editing in the
   * client it overwrites your current page (or the first editable one); it only creates a new
   * page when the client still allows one.
   */
  private async savePage(name: string, primaryStyleId: number, subStyleId: number, perkIds: number[]): Promise<unknown> {
    const c = this.client;
    const problem = pageProblem((await this.runes()).styles, primaryStyleId, subStyleId, perkIds);
    if (problem) throw new CommandError(problem);
    const body = { name, primaryStyleId, subStyleId, selectedPerkIds: perkIds, current: true };
    const pages = await c.get<RunePage[]>('/lol-perks/v1/pages');
    const editable = pages.filter((p) => p.isEditable && !p.isTemporary);
    const inv = await getOrNull<{ canAddCustomPage?: boolean }>(c, '/lol-perks/v1/inventory');
    const target = editable.find((p) => p.current) ?? (inv?.canAddCustomPage ? null : editable[0]);
    let id: number;
    if (target) {
      await c.put(`/lol-perks/v1/pages/${target.id}`, { ...target, ...body, id: target.id });
      id = target.id;
    } else if (inv?.canAddCustomPage) {
      const made = await c.post<RunePage>('/lol-perks/v1/pages', body);
      id = made?.id;
    } else {
      throw new CommandError('No rune page can be edited. Make one in the client first.');
    }
    // the client may refuse quietly: read the page back
    const all = await c.get<RunePage[]>('/lol-perks/v1/pages');
    const saved = all.find((p) => p.id === id) ?? all.find((p) => p.name === name);
    if (!saved || JSON.stringify(saved.selectedPerkIds) !== JSON.stringify(perkIds)) {
      throw new CommandError("The client didn't save the rune page. Try again.");
    }
    if (!saved.current) await c.put('/lol-perks/v1/currentpage', saved.id);
    return { id: saved.id, name: saved.name, replaced: target ? target.name : null };
  }

  private friendKey(f: Friend): string {
    const id = String(f.puuid || f.summonerId || '');
    return createHash('sha256').update(this.friendSalt).update(id).digest('hex').slice(0, 16);
  }

  private friendStatus(f: Friend): { status: FriendView['status']; canInvite: boolean } {
    const a = String(f.availability ?? '').toLowerCase();
    const inLeague = !f.product || f.product === 'league_of_legends';
    if (a === 'offline' || !a) return { status: 'offline', canInvite: false };
    if (a === 'mobile' || !inLeague) return { status: 'mobile', canInvite: false };
    const g = String(f.lol?.gameStatus ?? '');
    if (/^(inGame|spectating|tutorial)/i.test(g)) return { status: 'in-game', canInvite: false };
    if (/championSelect/i.test(g)) return { status: 'champ-select', canInvite: false };
    if (/inQueue/i.test(g)) return { status: 'in-queue', canInvite: true };
    return { status: a === 'away' ? 'away' : a === 'dnd' ? 'busy' : 'online', canInvite: true };
  }

  /** Friend list for the invite screen: names, icon and status only, online first. */
  private async friends(): Promise<FriendView[]> {
    const c = this.client;
    const raw = (await getOrNull<Friend[]>(c, '/lol-chat/v1/friends')) ?? [];
    const invites = (await getOrNull<{ toSummonerId?: number; state?: string }[]>(c, '/lol-lobby/v2/lobby/invitations')) ?? [];
    const pending = new Set(
      invites.filter((i) => /^(Requested|Pending)$/i.test(String(i.state))).map((i) => i.toSummonerId),
    );
    const order: FriendView['status'][] = ['online', 'in-queue', 'away', 'busy', 'champ-select', 'in-game', 'mobile', 'offline'];
    return raw
      .filter((f) => f && (f.puuid || f.summonerId))
      .map((f) => {
        const st = this.friendStatus(f);
        return {
          key: this.friendKey(f),
          name: String(f.gameName || f.name || ''),
          tag: String(f.gameTag ?? ''),
          iconId: Number.isInteger(f.icon) ? (f.icon as number) : 0,
          ...st,
          invited: pending.has(f.summonerId),
        };
      })
      .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.name.localeCompare(b.name));
  }

  private async runePages(): Promise<{ id: number; name: string; active: boolean; primaryStyleId: number; subStyleId: number; perkIds: number[]; editable: boolean }[]> {
    const pages = await this.client.get<RunePage[]>('/lol-perks/v1/pages');
    // "current" is the page in use; "isActive" only means the page is valid.
    // The style ids (Precision, Domination, ...) only pick the page's icon on the phone.
    const styleId = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : 0);
    return pages.map((p) => ({
      id: p.id, name: p.name, active: Boolean(p.current),
      primaryStyleId: styleId(p.primaryStyleId), subStyleId: styleId(p.subStyleId),
      perkIds: Array.isArray(p.selectedPerkIds) ? p.selectedPerkIds.filter((x) => Number.isInteger(x)) : [],
      editable: Boolean(p.isEditable) && !p.isTemporary,
    }));
  }

  private async pickOrBan(type: 'pick' | 'ban', query: string | number, lock: boolean): Promise<unknown> {
    const c = this.client;
    const s = await session(c);
    const champ = await this.data.champion(query);

    // Mayhem "pick your champion": only the offered cards can be picked.
    const subset = type === 'pick' && s.allowSubsetChampionPicks ? ((await getOrNull<number[]>(c, SUBSET_PATH)) ?? []) : [];
    const allowed = subset.length
      ? subset
      : await c.get<number[]>(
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
