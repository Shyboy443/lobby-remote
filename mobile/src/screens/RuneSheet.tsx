// Runes: switch pages, use Riot's recommended pages, or build your own page.
// Saving writes to your current rune page on the PC (pages are limited, like in the client).

import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native';
import { Button, C, ErrorText, FadeIn, Pressy, Thumb, glow, s, useAction } from '../ui.tsx';
import { RUNE_STYLE_COLOR, assetUrl, runeStyleIcon } from '../logic.ts';
import { play } from '../sound.ts';
import type { Remote } from '../useRemote.ts';
import { Sheet } from './Sheet.tsx';

interface RunePage { id: number; name: string; active: boolean; primaryStyleId?: number; subStyleId?: number; perkIds?: number[]; editable?: boolean }
type SlotKind = 'keystone' | 'rune' | 'shard';
interface RuneStyle { id: number; name: string; icon: string | null; subs: number[]; slots: { kind: SlotKind; perks: number[] }[] }
interface RuneData { styles: RuneStyle[]; perks: Record<string, { name: string; icon: string | null; desc: string }> }
interface Recommended {
  keystone: string; icon: string | null; about: string; position: string;
  primaryStyleId: number; subStyleId: number; perkIds: number[]; spellIds: number[];
}
interface Draft { primary: number; sub: number; main: number[]; second: number[]; shards: number[]; name: string }

type Tab = 'pages' | 'recommended' | 'custom';
const TABS: { key: Tab; label: string }[] = [
  { key: 'pages', label: 'Pages' },
  { key: 'recommended', label: 'Recommended' },
  { key: 'custom', label: 'Custom' },
];

const styleColor = (id: number | undefined) => (id && RUNE_STYLE_COLOR[id]) || C.mint;

function StyleBadge({ primary, sub, size = 40 }: { primary?: number; sub?: number; size?: number }) {
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', borderRadius: size / 2, backgroundColor: '#0006' }}>
      {runeStyleIcon(primary) ? <Thumb uri={runeStyleIcon(primary)} size={size * 0.75} style={{ backgroundColor: 'transparent' }} /> : null}
      {runeStyleIcon(sub) ? (
        <View style={{ position: 'absolute', right: -4, bottom: -4 }}>
          <Thumb uri={runeStyleIcon(sub)} size={size * 0.45} style={{ backgroundColor: C.card, borderRadius: size }} />
        </View>
      ) : null}
    </View>
  );
}

function PerkIcon({ data, id, size, on, color, faded }: { data: RuneData | null; id: number; size: number; on?: boolean; color?: string; faded?: boolean }) {
  const p = data?.perks[id];
  return (
    <View
      style={[
        { width: size, height: size, borderRadius: size / 2, borderWidth: on ? 2 : 1, borderColor: on ? color ?? C.gold : C.border, backgroundColor: '#0008', overflow: 'hidden', opacity: faded ? 0.35 : 1 },
        on ? glow(color ?? C.gold, 10, '99') : null,
      ]}
    >
      <Thumb uri={assetUrl(p?.icon)} size={size - (on ? 4 : 2)} round style={{ backgroundColor: 'transparent' }} />
    </View>
  );
}

// ---- pages -------------------------------------------------------------------------------------

function PagesTab({ remote, pages, setPages, onEdit }: {
  remote: Remote; pages: RunePage[] | null; setPages: (f: (p: RunePage[] | null) => RunePage[] | null) => void; onEdit: (p: RunePage) => void;
}) {
  const { busy, error, go } = useAction();
  return (
    <View style={{ gap: 8 }}>
      <ErrorText text={error} />
      {!pages ? <ActivityIndicator color={C.mint} style={{ marginVertical: 16 }} /> : null}
      {(pages ?? []).map((p, i) => {
        const color = styleColor(p.primaryStyleId);
        return (
          <FadeIn key={p.id} delay={i * 35} y={10}>
            <View
              style={[
                s.row,
                { gap: 10, padding: 10, borderRadius: 14, borderWidth: 1, borderColor: p.active ? color : C.border, backgroundColor: p.active ? `${color}1f` : C.cardHi },
                p.active ? glow(color, 12, '55') : null,
              ]}
            >
              <Pressy
                sound="select"
                disabled={busy}
                accessibilityLabel={`Use ${p.name}`}
                accessibilityState={{ selected: p.active }}
                onPress={() =>
                  go(async () => {
                    await remote.run({ type: 'setRunePage', page: p.id });
                    play('accept');
                    setPages((all) => (all ?? []).map((x) => ({ ...x, active: x.id === p.id })));
                  })
                }
                style={[s.row, { flex: 1, gap: 10 }]}
              >
                <StyleBadge primary={p.primaryStyleId} sub={p.subStyleId} />
                <Text style={[s.h2, { flex: 1, color: p.active ? color : C.text }]} numberOfLines={1}>{p.name}</Text>
                {p.active ? <Text style={{ color, fontWeight: '900' }}>✓</Text> : null}
              </Pressy>
              {p.editable && p.perkIds?.length === 9 ? (
                <Pressy onPress={() => onEdit(p)} sound="tap" accessibilityLabel={`Edit ${p.name}`} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: C.border }}>
                  <Text style={{ color: C.muted, fontWeight: '800', fontSize: 12 }}>Edit</Text>
                </Pressy>
              ) : null}
            </View>
          </FadeIn>
        );
      })}
    </View>
  );
}

// ---- recommended ---------------------------------------------------------------------------------

function RecommendedTab({ remote, data, onSaved, onEdit }: {
  remote: Remote; data: RuneData | null; onSaved: () => void; onEdit: (r: Recommended, name: string) => void;
}) {
  const [rec, setRec] = useState<{ champion: string; pages: Recommended[] } | null>(null);
  const load = useAction();
  const act = useAction();
  const [using, setUsing] = useState<number | null>(null);
  const [done, setDone] = useState<number | null>(null);
  useEffect(() => {
    void load.go(async () => setRec(await remote.run({ type: 'recommendedRunes' })));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const nameOf = (r: Recommended) => `${rec?.champion ?? ''} ${r.keystone}`.trim().slice(0, 25);

  return (
    <View style={{ gap: 10 }}>
      <ErrorText text={load.error ?? act.error} />
      {!rec && load.busy ? <ActivityIndicator color={C.mint} style={{ marginVertical: 16 }} /> : null}
      {rec ? <Text style={s.muted}>Riot&apos;s suggested pages for {rec.champion}. Using one replaces your current page.</Text> : null}
      {rec && !rec.pages.length ? <Text style={s.muted}>No suggestions for this champion here.</Text> : null}
      {(rec?.pages ?? []).map((r, i) => {
        const color = styleColor(r.primaryStyleId);
        return (
          <FadeIn key={i} delay={i * 60} y={12}>
            <View style={[{ padding: 12, gap: 10, borderRadius: 16, borderWidth: 1, borderColor: done === i ? color : C.border, backgroundColor: C.cardHi }, done === i ? glow(color, 14, '55') : null]}>
              <View style={[s.row, { gap: 10 }]}>
                <View style={[{ width: 46, height: 46, borderRadius: 23, borderWidth: 2, borderColor: color, backgroundColor: '#0008', alignItems: 'center', justifyContent: 'center' }, glow(color, 10, '66')]}>
                  <Thumb uri={assetUrl(r.icon)} size={40} round style={{ backgroundColor: 'transparent' }} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[s.h2, { color }]} numberOfLines={1}>{r.keystone}</Text>
                  <Text style={[s.muted, { fontSize: 12 }]} numberOfLines={1}>{r.about}{r.position && r.position !== 'NONE' ? ` · ${r.position.toLowerCase()}` : ''}</Text>
                </View>
                <StyleBadge primary={r.primaryStyleId} sub={r.subStyleId} size={34} />
              </View>
              <View style={[s.row, { gap: 4, flexWrap: 'wrap' }]}>
                {r.perkIds.slice(1).map((id, k) => (
                  <PerkIcon key={k} data={data} id={id} size={k >= 5 ? 22 : 28} />
                ))}
              </View>
              <View style={[s.row, { gap: 8 }]}>
                <Pressy
                  onPress={() => onEdit(r, nameOf(r))}
                  sound="tap"
                  accessibilityLabel={`Edit ${r.keystone} page`}
                  style={{ paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: C.border }}
                >
                  <Text style={{ color: C.muted, fontWeight: '800' }}>Edit</Text>
                </Pressy>
                <Pressy
                  disabled={act.busy}
                  onPress={() => {
                    setUsing(i);
                    void act.go(async () => {
                      try {
                        await remote.run({ type: 'saveRunePage', name: nameOf(r), primaryStyleId: r.primaryStyleId, subStyleId: r.subStyleId, perkIds: r.perkIds });
                        play('lockIn');
                        setDone(i);
                        onSaved();
                      } finally {
                        setUsing(null);
                      }
                    });
                  }}
                  sound={null}
                  accessibilityLabel={`Use ${r.keystone} page`}
                  style={[{ flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 12, backgroundColor: done === i ? `${color}33` : color }]}
                >
                  {using === i ? (
                    <ActivityIndicator color={C.bg} />
                  ) : (
                    <Text style={{ color: done === i ? color : C.bg, fontWeight: '900' }}>{done === i ? 'In use ✓' : 'Use this page'}</Text>
                  )}
                </Pressy>
              </View>
            </View>
          </FadeIn>
        );
      })}
    </View>
  );
}

// ---- custom editor -----------------------------------------------------------------------------

function Editor({ remote, data, draft, setDraft, onSaved }: {
  remote: Remote; data: RuneData; draft: Draft; setDraft: (d: Draft) => void; onSaved: () => void;
}) {
  const act = useAction();
  const [info, setInfo] = useState<number | null>(null);
  const [saved, setSaved] = useState(false);
  const primary = data.styles.find((x) => x.id === draft.primary) ?? data.styles[0];
  const subChoices = data.styles.filter((x) => x.id !== primary.id && (!primary.subs.length || primary.subs.includes(x.id)));
  const sub = subChoices.find((x) => x.id === draft.sub) ?? subChoices[0];
  const mainRows = primary.slots.filter((x) => x.kind !== 'shard');
  const shardRows = primary.slots.filter((x) => x.kind === 'shard');
  const subRows = sub ? sub.slots.filter((x) => x.kind === 'rune') : [];
  const color = styleColor(primary.id);
  const subColor = styleColor(sub?.id);

  const update = (d: Partial<Draft>) => {
    setSaved(false);
    setDraft({ ...draft, ...d });
  };
  const choosePrimary = (id: number) => {
    if (id === primary.id) return;
    const next = data.styles.find((x) => x.id === id)!;
    const keepSub = sub && sub.id !== id && (!next.subs.length || next.subs.includes(sub.id));
    update({ primary: id, main: [0, 0, 0, 0], ...(keepSub ? {} : { sub: 0, second: [] }) });
  };
  const pickMain = (row: number, id: number) => {
    const main = [...draft.main];
    main[row] = id;
    update({ main });
    setInfo(id);
  };
  const pickSecond = (id: number) => {
    const row = subRows.findIndex((r) => r.perks.includes(id));
    // one rune per row, two rows at most: replace the same row, else drop the oldest
    let second = draft.second.filter((x) => subRows.findIndex((r) => r.perks.includes(x)) !== row);
    second = [...second, id].slice(-2);
    update({ second });
    setInfo(id);
  };
  const pickShard = (row: number, id: number) => {
    const shards = [...draft.shards];
    shards[row] = id;
    update({ shards });
    setInfo(id);
  };

  const perkIds = [...draft.main, ...draft.second, ...draft.shards];
  const complete = draft.main.every((x) => x > 0) && draft.second.length === 2 && draft.shards.every((x) => x > 0) && !!sub;
  const infoPerk = info ? data.perks[info] : null;

  const stylePicker = (list: RuneStyle[], current: number | undefined, onPick: (id: number) => void, label: string) => (
    <View style={{ gap: 6 }}>
      <Text style={[s.label, { fontSize: 10 }]}>{label}</Text>
      <View style={[s.row, { gap: 8 }]}>
        {list.map((st) => {
          const on = st.id === current;
          const c = styleColor(st.id);
          return (
            <Pressy
              key={st.id}
              onPress={() => onPick(st.id)}
              sound="select"
              accessibilityLabel={st.name}
              accessibilityState={{ selected: on }}
              style={[
                { width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: on ? c : C.border, backgroundColor: on ? `${c}26` : '#0006', alignItems: 'center', justifyContent: 'center', opacity: on ? 1 : 0.6 },
                on ? glow(c, 12, '88') : null,
              ]}
            >
              <Thumb uri={runeStyleIcon(st.id)} size={30} style={{ backgroundColor: 'transparent' }} />
            </Pressy>
          );
        })}
        <Text style={{ color: styleColor(current), fontWeight: '900', marginLeft: 4 }}>{list.find((x) => x.id === current)?.name}</Text>
      </View>
    </View>
  );

  const row = (perks: number[], chosen: (id: number) => boolean, onPick: (id: number) => void, size: number, c: string, key: string) => (
    <View key={key} style={[s.row, { gap: 10, justifyContent: 'center', paddingVertical: 4 }]}>
      {perks.map((id) => {
        const on = chosen(id);
        const any = perks.some(chosen);
        return (
          <Pressy key={id} onPress={() => onPick(id)} sound="tap" scaleTo={0.88} accessibilityLabel={data.perks[id]?.name ?? String(id)} accessibilityState={{ selected: on }}>
            <PerkIcon data={data} id={id} size={size} on={on} color={c} faded={any && !on} />
          </Pressy>
        );
      })}
    </View>
  );

  return (
    <View style={{ gap: 12 }}>
      {stylePicker(data.styles, primary.id, choosePrimary, 'Primary path')}
      <View style={{ gap: 2, padding: 8, borderRadius: 16, backgroundColor: `${color}10`, borderWidth: 1, borderColor: `${color}55` }}>
        {mainRows.map((r, i) => row(r.perks, (id) => draft.main[i] === id, (id) => pickMain(i, id), i === 0 ? 50 : 38, color, `m${i}`))}
      </View>
      {stylePicker(subChoices, sub?.id, (id) => id !== sub?.id && update({ sub: id, second: [] }), 'Secondary path · pick 2')}
      <View style={{ gap: 2, padding: 8, borderRadius: 16, backgroundColor: `${subColor}10`, borderWidth: 1, borderColor: `${subColor}55` }}>
        {subRows.map((r, i) => row(r.perks, (id) => draft.second.includes(id), pickSecond, 34, subColor, `s${i}`))}
      </View>
      <Text style={[s.label, { fontSize: 10 }]}>Shards</Text>
      <View style={{ gap: 2 }}>
        {shardRows.map((r, i) => row(r.perks, (id) => draft.shards[i] === id, (id) => pickShard(i, id), 30, C.gold, `x${i}`))}
      </View>
      {infoPerk ? (
        <FadeIn key={info} y={6}>
          <View style={{ padding: 10, borderRadius: 12, backgroundColor: C.cardHi, gap: 2 }}>
            <Text style={{ color: C.text, fontWeight: '900' }}>{infoPerk.name}</Text>
            <Text style={[s.muted, { fontSize: 12 }]}>{infoPerk.desc}</Text>
          </View>
        </FadeIn>
      ) : null}
      <View style={[s.row, { backgroundColor: C.cardHi, borderColor: C.border, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12 }]}>
        <Text style={[s.label, { fontSize: 10 }]}>Name</Text>
        <TextInput
          value={draft.name}
          onChangeText={(name) => update({ name: name.slice(0, 25) })}
          placeholder="Lobby Remote"
          placeholderTextColor={C.muted}
          style={{ flex: 1, color: C.text, paddingVertical: 10, paddingLeft: 10, fontSize: 15 }}
          accessibilityLabel="Rune page name"
        />
      </View>
      <ErrorText text={act.error} />
      <Button
        title={saved ? 'Saved and in use ✓' : complete ? 'Save & use' : 'Pick all runes'}
        big
        pulse={complete && !saved}
        sound={null}
        busy={act.busy}
        disabled={!complete || saved}
        onPress={() =>
          act.go(async () => {
            await remote.run({ type: 'saveRunePage', name: draft.name.trim() || 'Lobby Remote', primaryStyleId: primary.id, subStyleId: sub!.id, perkIds });
            play('lockIn');
            setSaved(true);
            onSaved();
          })
        }
      />
      <Text style={[s.muted, { fontSize: 11, textAlign: 'center' }]}>Saves over your current rune page (the client limits how many you can have).</Text>
    </View>
  );
}

const draftFrom = (primary: number, sub: number, ids: number[], name: string): Draft => ({
  primary, sub, main: ids.slice(0, 4), second: ids.slice(4, 6), shards: ids.slice(6, 9), name,
});

export function RuneSheet({ onClose, remote }: { onClose: () => void; remote: Remote }) {
  const [tab, setTab] = useState<Tab>('pages');
  const [pages, setPages] = useState<RunePage[] | null>(null);
  const [data, setData] = useState<RuneData | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const load = useAction();
  const reloadPages = () => void remote.run<RunePage[]>({ type: 'listRunePages' }).then(setPages, () => {});
  useEffect(() => {
    reloadPages();
    void load.go(async () => setData(await remote.run<RuneData>({ type: 'runeData' })));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const blank = useMemo<Draft | null>(() => {
    const st = data?.styles[0];
    if (!st) return null;
    return { primary: st.id, sub: st.subs[0] ?? data!.styles[1]?.id ?? 0, main: [0, 0, 0, 0], second: [], shards: [0, 0, 0], name: '' };
  }, [data]);

  const edit = (d: Draft) => {
    setDraft(d);
    setTab('custom');
  };

  return (
    <Sheet title="Runes" onClose={onClose}>
      <View style={[s.row, { gap: 6, padding: 4, borderRadius: 14, backgroundColor: C.cardHi }]}>
        {TABS.map((t) => {
          const on = tab === t.key;
          return (
            <Pressy
              key={t.key}
              onPress={() => setTab(t.key)}
              sound="tap"
              accessibilityLabel={t.label}
              accessibilityState={{ selected: on }}
              style={[{ flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 10, backgroundColor: on ? C.mint : 'transparent' }]}
            >
              <Text style={{ color: on ? C.bg : C.muted, fontWeight: '900', fontSize: 13 }}>{t.label}</Text>
            </Pressy>
          );
        })}
      </View>
      <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ paddingBottom: 8 }} keyboardShouldPersistTaps="handled">
        {tab === 'pages' ? (
          <PagesTab
            remote={remote}
            pages={pages}
            setPages={setPages}
            onEdit={(p) => edit(draftFrom(p.primaryStyleId ?? 0, p.subStyleId ?? 0, p.perkIds ?? [], p.name.slice(0, 25)))}
          />
        ) : null}
        {tab === 'recommended' ? (
          <RecommendedTab remote={remote} data={data} onSaved={reloadPages} onEdit={(r, name) => edit(draftFrom(r.primaryStyleId, r.subStyleId, r.perkIds, name))} />
        ) : null}
        {tab === 'custom' ? (
          data && (draft ?? blank) ? (
            <Editor remote={remote} data={data} draft={(draft ?? blank)!} setDraft={setDraft} onSaved={reloadPages} />
          ) : (
            <>
              <ErrorText text={load.error} />
              {load.busy ? <ActivityIndicator color={C.mint} style={{ marginVertical: 16 }} /> : null}
            </>
          )
        ) : null}
      </ScrollView>
    </Sheet>
  );
}
