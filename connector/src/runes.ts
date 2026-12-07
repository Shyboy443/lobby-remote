// Rune trees from the client (/lol-perks/v1/styles + /perks), trimmed for the phone,
// and the check that a page the phone sends is one the client would accept.
//
// A page is 9 perk ids, in the client's own order (seen live 2026-12-08):
//   [keystone, primary row 1, row 2, row 3, secondary A, secondary B, shard 1, shard 2, shard 3]

export type SlotKind = 'keystone' | 'rune' | 'shard';

export interface RuneStyle {
  id: number;
  name: string;
  icon: string | null;
  subs: number[];
  slots: { kind: SlotKind; perks: number[] }[];
}

export interface RunePerk {
  name: string;
  icon: string | null;
  desc: string;
}

export interface RuneData {
  styles: RuneStyle[];
  perks: Record<string, RunePerk>;
}

const ints = (v: unknown): number[] => (Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x)) : []);

/** "/lol-game-data/assets/v1/perk-images/Styles/X.png" -> "v1/perk-images/styles/x.png" (CommunityDragon paths are lowercase). */
export function assetPath(p: unknown): string | null {
  return typeof p === 'string' && p ? p.replace(/^\/lol-game-data\/assets\//i, '').toLowerCase() : null;
}

/** Tooltip text without the client's markup. */
export function plainText(html: unknown): string {
  return String(html ?? '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/@[^@]*@/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function slotKind(type: unknown): SlotKind {
  const t = String(type);
  if (t === 'kKeyStone') return 'keystone';
  if (t === 'kStatMod') return 'shard';
  return 'rune';
}

export function runeData(rawStyles: unknown, rawPerks: unknown): RuneData {
  const styles: RuneStyle[] = (Array.isArray(rawStyles) ? rawStyles : [])
    .filter((s) => s && Number.isInteger(s.id) && Array.isArray(s.slots))
    .map((s) => ({
      id: s.id,
      name: String(s.name ?? ''),
      icon: assetPath(s.iconPath),
      subs: ints(s.allowedSubStyles),
      slots: s.slots.map((sl: { type?: unknown; perks?: unknown }) => ({ kind: slotKind(sl.type), perks: ints(sl.perks) })),
    }));
  const used = new Set(styles.flatMap((s) => s.slots.flatMap((sl) => sl.perks)));
  const perks: Record<string, RunePerk> = {};
  for (const p of Array.isArray(rawPerks) ? rawPerks : []) {
    if (p && Number.isInteger(p.id) && used.has(p.id)) {
      perks[p.id] = { name: String(p.name ?? ''), icon: assetPath(p.iconPath), desc: plainText(p.shortDesc).slice(0, 300) };
    }
  }
  return { styles, perks };
}

/** Returns why the page is not valid, or null when the client should take it. */
export function pageProblem(styles: RuneStyle[], primaryStyleId: number, subStyleId: number, perkIds: number[]): string | null {
  const primary = styles.find((s) => s.id === primaryStyleId);
  const sub = styles.find((s) => s.id === subStyleId);
  if (!primary) return 'Unknown primary rune path';
  if (!sub) return 'Unknown secondary rune path';
  if (primary.id === sub.id) return 'The secondary path must differ from the primary one';
  if (primary.subs.length && !primary.subs.includes(sub.id)) return `${sub.name} can't be the secondary path of ${primary.name}`;
  if (perkIds.length !== 9) return 'A rune page needs 9 runes (keystone, 3 primary, 2 secondary, 3 shards)';

  const primaryRows = primary.slots.filter((s) => s.kind !== 'shard');
  const shardRows = primary.slots.filter((s) => s.kind === 'shard');
  if (primaryRows.length !== 4 || shardRows.length !== 3) return 'Unexpected rune tree from the client';
  for (let i = 0; i < 4; i++) {
    if (!primaryRows[i].perks.includes(perkIds[i])) {
      return i === 0 ? `Choose a ${primary.name} keystone` : `Choose one ${primary.name} rune in row ${i}`;
    }
  }
  const subRows = sub.slots.filter((s) => s.kind === 'rune');
  const rowOf = (id: number) => subRows.findIndex((r) => r.perks.includes(id));
  const a = rowOf(perkIds[4]);
  const b = rowOf(perkIds[5]);
  if (a < 0 || b < 0) return `Choose two ${sub.name} runes (not the keystone)`;
  if (a === b) return `The two ${sub.name} runes must come from different rows`;
  for (let i = 0; i < 3; i++) {
    if (!shardRows[i].perks.includes(perkIds[6 + i])) return `Choose one shard in shard row ${i + 1}`;
  }
  return null;
}
