// Extra champion facts for the phone only (classes for the grid filter, alias for splash art),
// fetched once from CommunityDragon. The PC still decides what can be picked or banned.

import { useEffect, useState } from 'react';

export interface ChampInfo { id: number; name: string; alias: string; roles: string[] }

const URL = 'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/champion-summary.json';
let cache: Promise<Map<number, ChampInfo>> | null = null;

function load(): Promise<Map<number, ChampInfo>> {
  cache ??= fetch(URL)
    .then((r) => (r.ok ? r.json() : []))
    .then((list: ChampInfo[]) => new Map(list.filter((c) => c.id > 0).map((c) => [c.id, c])))
    .catch(() => {
      cache = null; // try again next time
      return new Map<number, ChampInfo>();
    });
  return cache;
}

/** id -> champion facts; empty until loaded (or if offline). */
export function useChampInfo(): Map<number, ChampInfo> {
  const [map, setMap] = useState<Map<number, ChampInfo>>(() => new Map());
  useEffect(() => {
    let live = true;
    void load().then((m) => live && setMap(m));
    return () => {
      live = false;
    };
  }, []);
  return map;
}
