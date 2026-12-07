// Champ select: timer, both teams, bans, champion grid, spells and runes.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Button, C, Card, Chip, ErrorText, Thumb, s, useAction, useNow } from '../ui.tsx';
import { championIcon, roleLabel, secondsLeft, spellIcon, type AppState, type TeamMember } from '../logic.ts';
import type { Remote } from '../useRemote.ts';

interface Champ { id: number; name: string; pickable: boolean; bannable: boolean }
interface Spell { id: number; name: string; icon: string | null }
interface RunePage { id: number; name: string; active: boolean }

function Member({ m, mine, spells, names }: { m: TeamMember; mine: boolean; spells: Map<number, Spell>; names: Map<number, string> }) {
  const shown = m.championId || m.hoverId || 0;
  const s1 = m.spell1Id ? spells.get(m.spell1Id) : undefined;
  const s2 = m.spell2Id ? spells.get(m.spell2Id) : undefined;
  return (
    <View style={[s.row, { paddingVertical: 4 }]}>
      <Thumb uri={championIcon(shown)} size={40} dim={!m.championId && !!m.hoverId} style={mine ? { borderWidth: 2, borderColor: C.mint } : undefined} />
      <View style={{ flex: 1 }}>
        <Text style={[s.body, { fontWeight: mine ? '800' : '600' }]} numberOfLines={1}>
          {m.champion || (m.hoverId ? `${names.get(m.hoverId) ?? 'Hovering'}?` : '—')}
        </Text>
        <Text style={s.muted} numberOfLines={1}>
          {[m.position ? roleLabel(m.position) : null, mine ? 'You' : m.name || null].filter(Boolean).join(' · ') || ' '}
        </Text>
      </View>
      {s1 || s2 ? (
        <View style={{ flexDirection: 'row', gap: 3 }}>
          <Thumb uri={spellIcon(s1?.icon)} size={20} />
          <Thumb uri={spellIcon(s2?.icon)} size={20} />
        </View>
      ) : null}
    </View>
  );
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <Modal visible transparent animationType={Platform.OS === 'web' ? 'none' : 'slide'} onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: '#000a' }} onPress={onClose} />
      <View style={{ backgroundColor: C.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, gap: 12, maxHeight: '75%', borderColor: C.border, borderWidth: 1 }}>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={s.h2}>{title}</Text>
          <Chip label="Close" onPress={onClose} />
        </View>
        {children}
      </View>
    </Modal>
  );
}

function SpellSheet({ onClose, remote, spells, current }: {
  onClose: () => void; remote: Remote; spells: Spell[]; current: [number, number];
}) {
  const [picked, setPicked] = useState<number[]>(() => current.filter((x) => x > 0));
  const { busy, error, go } = useAction();

  const toggle = (id: number) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= 2 ? [p[1], id] : [...p, id]));

  return (
    <Sheet title="Summoner spells" onClose={onClose}>
      <Text style={s.muted}>Pick two. The first goes on D, the second on F.</Text>
      <ScrollView contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {spells.map((sp) => {
          const slot = picked.indexOf(sp.id);
          return (
            <Pressable key={sp.id} onPress={() => toggle(sp.id)} style={{ width: 74, alignItems: 'center', gap: 4 }} accessibilityRole="button" accessibilityLabel={sp.name}>
              <Thumb uri={spellIcon(sp.icon)} size={52} style={slot >= 0 ? { borderWidth: 2, borderColor: C.mint } : undefined} />
              <Text style={[s.muted, { fontSize: 11, color: slot >= 0 ? C.mint : C.muted }]} numberOfLines={1}>
                {slot >= 0 ? `${slot === 0 ? 'D' : 'F'} · ` : ''}{sp.name}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <ErrorText text={error} />
      <Button
        title="Set spells"
        busy={busy}
        disabled={picked.length !== 2}
        onPress={() =>
          go(async () => {
            await remote.run({ type: 'setSpells', spell1: picked[0], spell2: picked[1] });
            onClose();
          })
        }
      />
    </Sheet>
  );
}

function RuneSheet({ onClose, remote }: { onClose: () => void; remote: Remote }) {
  const [pages, setPages] = useState<RunePage[] | null>(null);
  const { busy, error, go } = useAction();
  useEffect(() => {
    void go(async () => setPages(await remote.run<RunePage[]>({ type: 'listRunePages' })));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Sheet title="Rune page" onClose={onClose}>
      <ErrorText text={error} />
      {!pages && busy ? <Text style={s.muted}>Loading…</Text> : null}
      <ScrollView contentContainerStyle={{ gap: 8 }}>
        {(pages ?? []).map((p) => (
          <Chip
            key={p.id}
            label={p.active ? `✓ ${p.name}` : p.name}
            active={p.active}
            style={{ borderRadius: 12, paddingVertical: 13 }}
            onPress={() =>
              go(async () => {
                await remote.run({ type: 'setRunePage', page: p.id });
                setPages((all) => (all ?? []).map((x) => ({ ...x, active: x.id === p.id })));
              })
            }
          />
        ))}
      </ScrollView>
    </Sheet>
  );
}

export function ChampSelectView({ state, remote }: { state: AppState; remote: Remote }) {
  const now = useNow(1000);
  const cs = state.champSelect!;
  const me = cs.myTeam.find((m) => m.cellId === cs.myCellId);
  const left = secondsLeft(state, now);
  const mode = cs.myTurn; // 'pick' | 'ban' | null
  const locked = !!me?.championId;

  const [champs, setChamps] = useState<Champ[] | null>(null);
  const [spells, setSpells] = useState<Spell[]>([]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Champ | null>(null);
  const [sheet, setSheet] = useState<'spells' | 'runes' | null>(null);
  const list = useAction();
  const act = useAction();

  const load = useCallback(
    () => list.go(async () => setChamps(await remote.run<Champ[]>({ type: 'listChampions' }))),
    [remote.run, list.go], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // reload what's pickable/bannable whenever the turn changes or someone locks in
  const lockedKey = [...cs.myTeam, ...cs.theirTeam].map((m) => m.championId).join(',') + cs.bans.mine.length + cs.bans.theirs.length;
  useEffect(() => {
    void load();
  }, [mode, lockedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    void remote.run<Spell[]>({ type: 'listSpells' }).then(setSpells, () => {});
  }, [remote.run]); // eslint-disable-line react-hooks/exhaustive-deps
  // a new turn starts with nothing selected
  const [selectedFor, setSelectedFor] = useState(mode);
  if (selectedFor !== mode) {
    setSelectedFor(mode);
    setSelected(null);
  }

  const spellMap = useMemo(() => new Map(spells.map((x) => [x.id, x])), [spells]);
  const nameMap = useMemo(() => new Map((champs ?? []).map((c) => [c.id, c.name])), [champs]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (champs ?? []).filter(
      (c) => (mode === 'ban' ? c.bannable : c.pickable) && (!q || c.name.toLowerCase().includes(q)),
    );
  }, [champs, query, mode]);

  // nothing tapped yet: use the champion already hovered (on the PC or before the app reopened)
  const target = selected ?? (mode === 'pick' && me?.hoverId ? champs?.find((c) => c.id === me.hoverId && c.pickable) ?? null : null);

  const choose = (c: Champ) => {
    setSelected(c);
    // hover it in the client so the team sees it (no lock yet)
    void act.go(() => remote.run({ type: mode === 'ban' ? 'ban' : 'pick', champion: c.id, lock: false }));
  };

  const banner = mode === 'ban' ? 'Your turn to BAN' : mode === 'pick' ? 'Your turn to PICK' : locked ? `Locked in: ${me?.champion}` : 'Waiting for others';
  const bannerColor = mode === 'ban' ? C.danger : mode === 'pick' ? C.mint : C.muted;

  return (
    <View style={{ gap: 14 }}>
      <Card style={{ borderColor: mode ? bannerColor : C.border }}>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <View style={{ flex: 1 }}>
            <Text style={[s.title, { color: bannerColor }]}>{banner}</Text>
            <Text style={s.muted}>{cs.timer?.phase ? cs.timer.phase.replace(/_/g, ' ').toLowerCase() : 'champ select'}</Text>
          </View>
          <Text style={[s.title, { fontSize: 34, fontVariant: ['tabular-nums'] }]}>{left ?? '–'}</Text>
        </View>
      </Card>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Card style={{ flex: 1, padding: 10, gap: 2 }}>
          <Text style={s.label}>Your team</Text>
          {cs.myTeam.map((m) => <Member key={m.cellId} m={m} mine={m.cellId === cs.myCellId} spells={spellMap} names={nameMap} />)}
        </Card>
        <Card style={{ flex: 1, padding: 10, gap: 2 }}>
          <Text style={s.label}>Enemy team</Text>
          {cs.theirTeam.length ? cs.theirTeam.map((m) => <Member key={m.cellId} m={m} mine={false} spells={spellMap} names={nameMap} />) : <Text style={s.muted}>Hidden</Text>}
        </Card>
      </View>

      {cs.bans.mine.length || cs.bans.theirs.length ? (
        <Text style={s.muted}>
          Bans: {cs.bans.mine.join(', ') || '—'}  vs  {cs.bans.theirs.join(', ') || '—'}
        </Text>
      ) : null}

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title="Spells" kind="secondary" style={{ flex: 1 }} onPress={() => setSheet('spells')} />
        <Button title="Runes" kind="secondary" style={{ flex: 1 }} onPress={() => setSheet('runes')} />
      </View>

      {mode ? (
        <Card>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search champions"
            placeholderTextColor={C.muted}
            autoCorrect={false}
            style={{ backgroundColor: C.bg, borderColor: C.border, borderWidth: 1, borderRadius: 12, color: C.text, paddingHorizontal: 14, paddingVertical: 10, fontSize: 16 }}
            accessibilityLabel="Search champions"
          />
          <ErrorText text={list.error} />
          {!champs && list.busy ? <Text style={s.muted}>Loading champions…</Text> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
            {shown.map((c) => (
              <Pressable key={c.id} onPress={() => choose(c)} style={{ width: 64, alignItems: 'center', gap: 3 }} accessibilityRole="button" accessibilityLabel={c.name}>
                <Thumb uri={championIcon(c.id)} size={56} style={target?.id === c.id ? { borderWidth: 2, borderColor: bannerColor } : undefined} />
                <Text style={[s.muted, { fontSize: 11, color: target?.id === c.id ? bannerColor : C.muted }]} numberOfLines={1}>{c.name}</Text>
              </Pressable>
            ))}
            {champs && !shown.length ? <Text style={s.muted}>No champions match.</Text> : null}
          </View>
        </Card>
      ) : null}

      {mode ? (
        <View style={{ gap: 8 }}>
          <ErrorText text={act.error} />
          <Button
            title={target ? `${mode === 'ban' ? 'Ban' : 'Lock in'} ${target.name}` : mode === 'ban' ? 'Choose a champion to ban' : 'Choose a champion'}
            big
            kind={mode === 'ban' ? 'danger' : 'primary'}
            busy={act.busy}
            disabled={!target}
            onPress={() => target && act.go(() => remote.run({ type: mode, champion: target.id, lock: true }))}
          />
        </View>
      ) : null}

      {sheet === 'spells' ? (
        <SpellSheet onClose={() => setSheet(null)} remote={remote} spells={spells} current={[me?.spell1Id ?? 0, me?.spell2Id ?? 0]} />
      ) : null}
      {sheet === 'runes' ? <RuneSheet onClose={() => setSheet(null)} remote={remote} /> : null}
    </View>
  );
}
