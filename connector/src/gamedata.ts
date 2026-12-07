// Champion and summoner-spell names, read from the client's own game data,
// so "lee sin", "LeeSin" and "Lee Sin" all resolve to the same id.

import type { LcuClient } from './lcu.ts';

export interface NamedItem {
  id: number;
  name: string;
  alias?: string;
  /** Summoner spells only: the game modes the spell exists in. */
  gameModes?: string[];
  /** Summoner spells only: icon path under the client's game data, lower-cased (e.g. data/spells/icons2d/summoner_flash.png). */
  icon?: string;
}

export function normalizeName(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');
}

/**
 * Finds one item by id, name or alias: exact match first, then a unique prefix.
 * Throws with a readable message when nothing or several things match.
 */
export function resolveByName(query: string | number, items: NamedItem[], what: string): NamedItem {
  if (typeof query === 'number' || /^\d+$/.test(String(query).trim())) {
    const id = Number(query);
    const hit = items.find((i) => i.id === id);
    if (!hit) throw new Error(`No ${what} with id ${id}`);
    return hit;
  }
  const q = normalizeName(query);
  if (!q) throw new Error(`Give a ${what} name`);
  const keys = (i: NamedItem) => [normalizeName(i.name), i.alias ? normalizeName(i.alias) : ''].filter(Boolean);
  const exact = items.filter((i) => keys(i).includes(q));
  if (exact.length === 1) return exact[0];
  const prefix = items.filter((i) => keys(i).some((k) => k.startsWith(q)));
  if (prefix.length === 1) return prefix[0];
  if (prefix.length > 1) {
    const names = prefix.slice(0, 6).map((i) => i.name).join(', ');
    throw new Error(`"${query}" matches several ${what}s: ${names}`);
  }
  throw new Error(`No ${what} called "${query}"`);
}

export class GameData {
  private readonly client: LcuClient;
  private champions: NamedItem[] | null = null;
  private spells: NamedItem[] | null = null;

  constructor(client: LcuClient) {
    this.client = client;
  }

  async getChampions(): Promise<NamedItem[]> {
    if (!this.champions) {
      const raw = await this.client.get<NamedItem[]>('/lol-game-data/assets/v1/champion-summary.json');
      this.champions = raw.filter((c) => c.id > 0).map(({ id, name, alias }) => ({ id, name, alias }));
    }
    return this.champions;
  }

  async getSpells(): Promise<NamedItem[]> {
    if (!this.spells) {
      const raw = await this.client.get<(NamedItem & { iconPath?: string })[]>('/lol-game-data/assets/v1/summoner-spells.json');
      // 4294967295 (uint32 -1) marks placeholder entries
      this.spells = raw
        .filter((s) => s.id > 0 && s.id < 0xffffffff)
        .map(({ id, name, gameModes, iconPath }) => ({
          id,
          name,
          gameModes: gameModes ?? [],
          // "/lol-game-data/assets/DATA/Spells/Icons2D/Summoner_flash.png" -> "data/spells/icons2d/summoner_flash.png"
          icon: typeof iconPath === 'string' ? iconPath.replace(/^\/lol-game-data\/assets\//i, '').toLowerCase() : undefined,
        }));
    }
    return this.spells;
  }

  async champion(query: string | number): Promise<NamedItem> {
    return resolveByName(query, await this.getChampions(), 'champion');
  }

  /**
   * Several spells share a name (e.g. four "Flash" entries, one per group of game
   * modes), so names are looked up among the spells of the given mode only.
   */
  async spell(query: string | number, gameMode?: string): Promise<NamedItem> {
    const all = await this.getSpells();
    const inMode = gameMode ? all.filter((s) => s.gameModes?.includes(gameMode)) : [];
    return resolveByName(query, inMode.length ? inMode : all, 'summoner spell');
  }

  async championName(id: number): Promise<string> {
    if (!id) return '';
    const c = (await this.getChampions()).find((x) => x.id === id);
    return c ? c.name : `#${id}`;
  }
}
