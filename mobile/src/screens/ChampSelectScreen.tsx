// Champ select: timer, both teams, bans, champion grid, spells and runes.
// Fills the screen: the teams and grid scroll, the action bar stays at the bottom.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Animated, Image, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import {
  Button, C, CLASS_ICON, ErrorText, FadeIn, Icon, Pressy, ROLE_ICON, Shade, Thumb, glow, s, useAction, useEnter, useLoop, useNow,
} from '../ui.tsx';
import {
  ROLES, assetUrl, championIcon, championSplash, roleLabel, runeStyleIcon, RUNE_STYLE_COLOR, secondsLeft, spellIcon,
  type AppState, type TeamMember,
} from '../logic.ts';
import { useChampInfo, type ChampInfo } from '../champData.ts';
import { play } from '../sound.ts';
import type { Remote } from '../useRemote.ts';

interface Champ { id: number; name: string; pickable: boolean; bannable: boolean }
interface Spell { id: number; name: string; icon: string | null }
interface Skin { id: number; name: string; tile: string | null; splash: string | null }
type TradeState = 'available' | 'sent' | 'received';
interface RunePage { id: number; name: string; active: boolean; primaryStyleId?: number; subStyleId?: number }

const roleKeyOf = (position: string | null | undefined) => ROLES.find((r) => r.api === position?.toUpperCase())?.key;

// ---- team rows ---------------------------------------------------------------------------------

function Member({ m, mine, enemy, spells, names, index, trade, onTrade }: {
  m: TeamMember; mine: boolean; enemy?: boolean; spells: Map<number, Spell>; names: Map<number, string>; index: number;
  trade?: TradeState; onTrade?: () => void;
}) {
  const shown = m.championId || m.hoverId || 0;
  const s1 = m.spell1Id ? spells.get(m.spell1Id) : undefined;
  const s2 = m.spell2Id ? spells.get(m.spell2Id) : undefined;
  const role = roleKeyOf(m.position);
  const accent = enemy ? C.danger : C.mint;
  return (
    <FadeIn delay={index * 40} y={8}>
      <View
        style={[
          s.row,
          { gap: 8, padding: 6, borderRadius: 12, flexDirection: enemy ? 'row-reverse' : 'row' },
          mine ? [{ backgroundColor: '#0F2A2A', borderWidth: 1, borderColor: C.mint }, glow(C.mint, 10, '44')] : null,
        ]}
      >
        {/* key on the champion so a new lock-in pops in */}
        <FadeIn key={`${m.championId}-${shown}`} scale={0.6} y={0}>
          <Thumb
            uri={championIcon(shown)}
            size={38}
            round
            dim={!m.championId && !!m.hoverId}
            style={{ borderWidth: 2, borderColor: m.championId ? accent : C.border }}
          />
        </FadeIn>
        <View style={{ flex: 1, alignItems: enemy ? 'flex-end' : 'flex-start' }}>
          <Text style={[s.body, { fontSize: 13, fontWeight: mine ? '900' : '700' }]} numberOfLines={1}>
            {m.champion || (m.hoverId ? `${names.get(m.hoverId) ?? 'Hovering'}?` : enemy ? '—' : 'Picking…')}
          </Text>
          <View style={[s.row, { gap: 4, flexDirection: enemy ? 'row-reverse' : 'row' }]}>
            {role ? <Icon source={ROLE_ICON[role]} size={11} color={C.muted} /> : null}
            <Text style={[s.muted, { fontSize: 11 }]} numberOfLines={1}>
              {mine ? 'You' : m.name || (m.position ? roleLabel(m.position) : ' ')}
            </Text>
          </View>
        </View>
        {trade === 'available' || trade === 'sent' ? <TradeButton sent={trade === 'sent'} onPress={onTrade} /> : null}
        {!enemy && (s1 || s2) ? (
          <View style={{ gap: 2 }}>
            <Thumb uri={spellIcon(s1?.icon)} size={15} />
            <Thumb uri={spellIcon(s2?.icon)} size={15} />
          </View>
        ) : null}
      </View>
    </FadeIn>
  );
}

/** Small round "swap" button on a teammate: offer them a trade (or cancel the one you sent). */
function TradeButton({ sent, onPress }: { sent: boolean; onPress?: () => void }) {
  const v = useLoop(900, true);
  return (
    <Pressy
      onPress={onPress}
      sound="select"
      accessibilityLabel={sent ? 'Cancel trade offer' : 'Offer a trade'}
      style={[
        { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
        sent ? { borderColor: C.gold, backgroundColor: `${C.gold}22` } : { borderColor: C.cyan, backgroundColor: `${C.cyan}1a` },
      ]}
    >
      <Animated.Text style={{ color: sent ? C.gold : C.cyan, fontWeight: '900', fontSize: 14, opacity: sent ? v.interpolate({ inputRange: [0, 1], outputRange: [1, 0.35] }) : 1 }}>
        {sent ? '…' : '⇄'}
      </Animated.Text>
    </Pressy>
  );
}

/** A teammate offers to trade champions with you. */
function TradeOffer({ from, mine, onAnswer, busy }: { from: TeamMember; mine: TeamMember | undefined; onAnswer: (accept: boolean) => void; busy: boolean }) {
  const v = useLoop(1100, true);
  return (
    <FadeIn y={-12} scale={0.95}>
      <Animated.View
        style={[
          { borderRadius: 18, borderWidth: 1, borderColor: C.cyan, backgroundColor: '#0B2233', padding: 14, gap: 12 },
          glow(C.cyan, 18, '55'),
          { transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.015] }) }] },
        ]}
      >
        <View style={[s.row, { justifyContent: 'center', gap: 14 }]}>
          <Thumb uri={championIcon(from.championId)} size={48} round style={{ borderWidth: 2, borderColor: C.cyan }} />
          <Text style={{ color: C.cyan, fontSize: 22, fontWeight: '900' }}>⇄</Text>
          <Thumb uri={championIcon(mine?.championId ?? 0)} size={48} round style={{ borderWidth: 2, borderColor: C.mint }} />
        </View>
        <Text style={[s.body, { textAlign: 'center' }]}>
          <Text style={{ fontWeight: '900' }}>{from.name || 'A teammate'}</Text> wants to trade their{' '}
          <Text style={{ color: C.cyan, fontWeight: '800' }}>{from.champion}</Text> for your{' '}
          <Text style={{ color: C.mint, fontWeight: '800' }}>{mine?.champion}</Text>
        </Text>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button title="Decline" kind="secondary" sound="cancel" disabled={busy} style={{ flex: 1 }} onPress={() => onAnswer(false)} />
          <Button title="Accept" pulse sound={null} busy={busy} style={{ flex: 1 }} onPress={() => onAnswer(true)} />
        </View>
      </Animated.View>
    </FadeIn>
  );
}

/** The shared ARAM bench: tap a champion to swap yours for it. */
function Bench({ bench, onSwap, busyId, width }: { bench: { id: number; name: string }[]; onSwap: (id: number) => void; busyId: number | null; width: number }) {
  const slots = Math.max(10, bench.length);
  const size = Math.floor((Math.min(width, 640) - 32 - 4 * 8) / 5);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {Array.from({ length: slots }, (_, i) => {
        const c = bench[i];
        if (!c) {
          return <View key={`empty-${i}`} style={{ width: size, height: size, borderRadius: 12, borderWidth: 1, borderColor: C.border, backgroundColor: 'rgba(255,255,255,0.03)' }} />;
        }
        return (
          <FadeIn key={c.id} scale={0.6} y={0} delay={i * 30}>
            <Pressy onPress={() => onSwap(c.id)} sound="select" scaleTo={0.88} accessibilityLabel={`Swap for ${c.name}`} disabled={busyId != null}>
              <View style={[{ borderRadius: 12 }, glow(C.cyan, 10, '44')]}>
                <Thumb uri={championIcon(c.id)} size={size} style={{ borderWidth: 2, borderColor: busyId === c.id ? C.mint : `${C.cyan}88`, borderRadius: 12 }} />
              </View>
            </Pressy>
          </FadeIn>
        );
      })}
    </View>
  );
}

/** Your owned skins for the champion you have; tap to wear one. */
/** Mayhem: the few champions offered to you, as big cards (like the client's "Pick your champion"). */
function ChoiceCards({ cards, info, selectedId, onPick, width }: {
  cards: { id: number; name: string }[]; info: Map<number, ChampInfo>; selectedId: number | null; onPick: (c: { id: number; name: string }) => void; width: number;
}) {
  const gap = 12;
  const w = Math.floor((Math.min(width, 640) - 32 - gap * (cards.length - 1)) / Math.max(1, cards.length));
  const h = Math.min(260, Math.round(w * 1.45));
  return (
    <View style={{ flexDirection: 'row', gap, justifyContent: 'center' }}>
      {cards.map((c, i) => {
        const ch = info.get(c.id);
        const on = selectedId === c.id;
        const cls = ch?.roles?.[0];
        return (
          <FadeIn key={c.id} delay={80 + i * 110} y={30} scale={0.8}>
            <Pressy
              onPress={() => onPick(c)}
              sound="hover"
              scaleTo={0.94}
              accessibilityLabel={`Choose ${c.name}`}
              accessibilityState={{ selected: on }}
              style={[
                { width: w, height: h, borderRadius: 18, overflow: 'hidden', borderWidth: on ? 3 : 2, borderColor: on ? C.mint : C.gold, backgroundColor: C.cardHi },
                on ? glow(C.mint, 22, '88') : glow(C.gold, 10, '33'),
                on ? { transform: [{ translateY: -6 }] } : null,
              ]}
            >
              <Image source={{ uri: championSplash(ch?.alias) ?? championIcon(c.id) ?? undefined }} style={StyleSheet.absoluteFill} resizeMode="cover" />
              <Shade from={0.35} to={0.97} />
              <View style={{ flex: 1, justifyContent: 'flex-end', alignItems: 'center', padding: 12, gap: 6 }}>
                {cls && CLASS_ICON[cls] ? <Icon source={CLASS_ICON[cls]} size={28} color={on ? C.mint : C.gold} /> : null}
                <Text style={{ color: C.text, fontSize: 18, fontWeight: '900', letterSpacing: 1.5, textTransform: 'uppercase', textAlign: 'center' }} numberOfLines={1}>
                  {c.name}
                </Text>
                {on ? <Text style={[s.label, { color: C.mint, fontSize: 10 }]}>Selected</Text> : null}
              </View>
            </Pressy>
          </FadeIn>
        );
      })}
    </View>
  );
}

function SkinCarousel({ skins, selected, onPick }: { skins: Skin[]; selected: number; onPick: (s: Skin) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingRight: 8 }}>
      {skins.map((k, i) => {
        const on = k.id === selected || (!selected && i === 0);
        return (
          <FadeIn key={k.id} delay={i * 40} y={0} scale={0.85}>
            <Pressy onPress={() => onPick(k)} sound="hover" scaleTo={0.93} accessibilityLabel={k.name} accessibilityState={{ selected: on }} style={{ width: 92, gap: 4 }}>
              <View style={[{ borderRadius: 12 }, on ? glow(C.gold, 14, '88') : null]}>
                <Thumb uri={assetUrl(k.tile)} size={92} style={{ borderWidth: 2, borderColor: on ? C.gold : C.border, borderRadius: 12 }} />
              </View>
              <Text style={[s.muted, { fontSize: 10, color: on ? C.gold : C.muted, fontWeight: on ? '800' : '500' }]} numberOfLines={1}>
                {k.name === 'default' ? 'Default' : k.name}
              </Text>
            </Pressy>
          </FadeIn>
        );
      })}
    </ScrollView>
  );
}

function BanRow({ names, byName, color }: { names: string[]; byName: Map<string, number>; color: string }) {
  return (
    <View style={[s.row, { gap: 4 }]}>
      {Array.from({ length: Math.max(5, names.length) }, (_, i) => {
        const name = names[i];
        const id = name ? byName.get(name.toLowerCase()) ?? 0 : 0;
        return (
          <View key={i} style={{ width: 24, height: 24, borderRadius: 6, borderWidth: 1, borderColor: name ? color : C.border, overflow: 'hidden', backgroundColor: C.cardHi }}>
            {name ? (
              <FadeIn scale={0.4} y={0}>
                <Thumb uri={championIcon(id)} size={22} style={{ opacity: 0.6 }} />
                <View style={{ position: 'absolute', left: -4, right: -4, top: 10, height: 2, backgroundColor: color, transform: [{ rotate: '-45deg' }] }} />
              </FadeIn>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

// ---- sheets ------------------------------------------------------------------------------------

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const v = useEnter(0);
  const { height } = useWindowDimensions();
  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.65)', opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }) }]}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close" />
      </Animated.View>
      <Animated.View
        style={{
          position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: height * 0.8,
          backgroundColor: C.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 18, paddingBottom: 28, gap: 12,
          borderColor: C.borderHi, borderWidth: 1,
          transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [height * 0.6, 0] }) }],
        }}
      >
        <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: C.borderHi }} />
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={[s.display, { fontSize: 18 }]}>{title}</Text>
          <Pressy onPress={onClose} style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: C.cardHi }}>
            <Text style={{ color: C.text, fontWeight: '800' }}>Close</Text>
          </Pressy>
        </View>
        {children}
      </Animated.View>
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
      <ScrollView contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center' }}>
        {spells.map((sp, i) => {
          const slot = picked.indexOf(sp.id);
          return (
            <FadeIn key={sp.id} delay={i * 25} scale={0.8} y={0}>
              <Pressy onPress={() => toggle(sp.id)} sound="hover" style={{ width: 72, alignItems: 'center', gap: 5 }} accessibilityLabel={sp.name}>
                <View style={slot >= 0 ? glow(C.mint, 12, '88') : null}>
                  <Thumb uri={spellIcon(sp.icon)} size={54} style={{ borderWidth: 2, borderColor: slot >= 0 ? C.mint : 'transparent' }} />
                  {slot >= 0 ? (
                    <View style={{ position: 'absolute', right: -4, top: -4, width: 20, height: 20, borderRadius: 10, backgroundColor: C.mint, alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={{ color: '#03241C', fontWeight: '900', fontSize: 11 }}>{slot === 0 ? 'D' : 'F'}</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={[s.muted, { fontSize: 11, color: slot >= 0 ? C.mint : C.muted }]} numberOfLines={1}>{sp.name}</Text>
              </Pressy>
            </FadeIn>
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
            play('accept');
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
        {(pages ?? []).map((p, i) => {
          const color = (p.primaryStyleId && RUNE_STYLE_COLOR[p.primaryStyleId]) || C.mint;
          return (
            <FadeIn key={p.id} delay={i * 35} y={10}>
              <Pressy
                sound="select"
                accessibilityLabel={p.name}
                accessibilityState={{ selected: p.active }}
                onPress={() =>
                  go(async () => {
                    await remote.run({ type: 'setRunePage', page: p.id });
                    play('accept');
                    setPages((all) => (all ?? []).map((x) => ({ ...x, active: x.id === p.id })));
                  })
                }
                style={[
                  s.row,
                  { padding: 12, borderRadius: 14, borderWidth: 1, borderColor: p.active ? color : C.border, backgroundColor: p.active ? `${color}1f` : C.cardHi },
                  p.active ? glow(color, 12, '55') : null,
                ]}
              >
                <View style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: '#0006' }}>
                  {runeStyleIcon(p.primaryStyleId) ? <Thumb uri={runeStyleIcon(p.primaryStyleId)} size={30} style={{ backgroundColor: 'transparent' }} /> : null}
                  {runeStyleIcon(p.subStyleId) ? (
                    <View style={{ position: 'absolute', right: -4, bottom: -4 }}>
                      <Thumb uri={runeStyleIcon(p.subStyleId)} size={18} style={{ backgroundColor: C.card, borderRadius: 9 }} />
                    </View>
                  ) : null}
                </View>
                <Text style={[s.h2, { flex: 1, color: p.active ? color : C.text }]} numberOfLines={1}>{p.name}</Text>
                {p.active ? <Text style={{ color, fontWeight: '900' }}>✓</Text> : null}
              </Pressy>
            </FadeIn>
          );
        })}
      </ScrollView>
    </Sheet>
  );
}

// ---- grid ---------------------------------------------------------------------------------------

const CLASSES = ['assassin', 'fighter', 'mage', 'marksman', 'support', 'tank'];

function Tile({ c, size, active, color, onPress, index }: {
  c: Champ; size: number; active: boolean; color: string; onPress: () => void; index: number;
}) {
  return (
    <FadeIn delay={Math.min(index, 24) * 18} scale={0.85} y={6}>
      <Pressy onPress={onPress} sound="hover" scaleTo={0.9} accessibilityLabel={c.name} style={{ width: size, alignItems: 'center', gap: 3 }}>
        <View style={[{ borderRadius: 12 }, active ? glow(color, 14, 'aa') : null]}>
          <Thumb uri={championIcon(c.id)} size={size} style={{ borderWidth: 2, borderColor: active ? color : 'transparent', borderRadius: 12 }} />
        </View>
        <Text style={[s.muted, { fontSize: 10, color: active ? color : C.muted, fontWeight: active ? '800' : '500' }]} numberOfLines={1}>{c.name}</Text>
      </Pressy>
    </FadeIn>
  );
}

/** Full-width splash of the champion you just locked in. */
function LockedHero({ info, name, label = 'Locked in', splash }: { info: ChampInfo | undefined; name: string; label?: string; splash?: string | null }) {
  const v = useEnter(0);
  const shimmer = useLoop(2600, true);
  // a skin splash that fails to load falls back to the champion's default art
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const uri = splash && splash !== failedUri ? splash : championSplash(info?.alias);
  return (
    <Animated.View
      style={[
        { height: 150, borderRadius: 20, overflow: 'hidden', borderWidth: 1, borderColor: C.gold },
        glow(C.gold, 22, '55'),
        { opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }), transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1.08, 1] }) }] },
      ]}
    >
      {uri ? (
        <Animated.Image
          key={uri}
          source={{ uri }}
          onError={() => setFailedUri(splash ?? null)}
          style={[StyleSheet.absoluteFill, { transform: [{ scale: shimmer.interpolate({ inputRange: [0, 1], outputRange: [1.05, 1.12] }) }] }]}
          resizeMode="cover"
        />
      ) : null}
      <Shade from={0} to={0.95} />
      <View style={{ flex: 1, justifyContent: 'flex-end', padding: 16 }}>
        <Text style={[s.label, { color: C.gold }]}>{label}</Text>
        <Text style={[s.display, { fontSize: 28 }]}>{name}</Text>
      </View>
    </Animated.View>
  );
}

// ---- the screen -------------------------------------------------------------------------------

export function ChampSelectView({ state, remote }: { state: AppState; remote: Remote }) {
  const now = useNow(250);
  const { width } = useWindowDimensions();
  const cs = state.champSelect!;
  const me = cs.myTeam.find((m) => m.cellId === cs.myCellId);
  const left = secondsLeft(state, now);
  const mode = cs.myTurn; // 'pick' | 'ban' | null
  const locked = !!me?.championId;
  const info = useChampInfo();
  const aram = cs.aram ?? null;
  const trades = cs.trades ?? [];
  const tradeOf = (cellId: number) => trades.find((t) => t.cellId === cellId)?.state;
  const offer = trades.find((t) => t.state === 'received');
  const offerFrom = offer ? cs.myTeam.find((m) => m.cellId === offer.cellId) : undefined;
  const aramAct = useAction();
  const [swapping, setSwapping] = useState<number | null>(null);
  const [skins, setSkins] = useState<Skin[]>([]);
  const myChamp = me?.championId ?? 0;
  // your skins change with your champion (bench swap, reroll, trade)
  useEffect(() => {
    if (!myChamp || cs.canChooseSkin === false) return;
    let live = true;
    void remote.run<Skin[]>({ type: 'listSkins' }).then((k) => live && setSkins(k), () => live && setSkins([]));
    return () => {
      live = false;
    };
  }, [myChamp, cs.canChooseSkin]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownSkins = skins.filter((k) => Math.floor(k.id / 1000) === myChamp);
  const mySkin = shownSkins.find((k) => k.id === me?.skinId);
  useEffect(() => {
    if (offer) play('turn');
  }, [offer?.cellId]); // eslint-disable-line react-hooks/exhaustive-deps

  const swap = (id: number) => {
    setSwapping(id);
    void aramAct.go(async () => {
      try {
        await remote.run({ type: 'benchSwap', champion: id });
        play('lockIn');
      } finally {
        setSwapping(null);
      }
    });
  };
  const trade = (cellId: number, action: 'request' | 'accept' | 'decline' | 'cancel') =>
    aramAct.go(async () => {
      await remote.run({ type: 'trade', cellId, action });
      if (action === 'accept') play('lockIn');
    });

  // Mayhem: while you choose, the client offers a few champions as cards
  const choosing = mode === 'pick' && !!aram?.choosing;
  const [cards, setCards] = useState<{ id: number; name: string }[]>([]);
  useEffect(() => {
    if (!choosing) return;
    let live = true;
    let tries = 0;
    const ask = () =>
      void remote.run<{ id: number; name: string }[]>({ type: 'pickChoices' }).then(
        (k) => {
          if (!live) return;
          setCards(k);
          // the cards can arrive a moment after the turn starts
          if (!k.length && ++tries < 5) setTimeout(ask, 700);
        },
        () => {},
      );
    ask();
    return () => {
      live = false;
    };
  }, [choosing]); // eslint-disable-line react-hooks/exhaustive-deps

  const [champs, setChamps] = useState<Champ[] | null>(null);
  const [spells, setSpells] = useState<Spell[]>([]);
  const [query, setQuery] = useState('');
  const [cls, setCls] = useState<string | null>(null);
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

  // sounds: your turn, your lock-in, and the last seconds
  useEffect(() => {
    if (mode) play('turn');
  }, [mode]);
  useEffect(() => {
    if (locked) play('lockIn');
  }, [locked]);
  const whole = left == null ? null : Math.ceil(left);
  useEffect(() => {
    if (mode && whole != null && whole > 0 && whole <= 5) play('tick');
  }, [whole, mode]);

  const spellMap = useMemo(() => new Map(spells.map((x) => [x.id, x])), [spells]);
  const nameMap = useMemo(() => new Map((champs ?? []).map((c) => [c.id, c.name])), [champs]);
  const byName = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of info.values()) m.set(c.name.toLowerCase(), c.id);
    for (const c of champs ?? []) m.set(c.name.toLowerCase(), c.id);
    return m;
  }, [info, champs]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (champs ?? []).filter(
      (c) =>
        (mode === 'ban' ? c.bannable : c.pickable) &&
        (!q || c.name.toLowerCase().includes(q)) &&
        (!cls || (info.get(c.id)?.roles ?? []).includes(cls)),
    );
  }, [champs, query, mode, cls, info]);

  // nothing tapped yet: use the champion already hovered (on the PC or before the app reopened)
  const hovered = mode === 'pick' && me?.hoverId ? me.hoverId : 0;
  const target = selected
    ?? (choosing
      ? (cards.find((c) => c.id === hovered) ? { ...cards.find((c) => c.id === hovered)!, pickable: true, bannable: false } : null)
      : hovered ? champs?.find((c) => c.id === hovered && c.pickable) ?? null : null);

  const choose = (c: Champ) => {
    setSelected(c);
    // hover it in the client so the team sees it (no lock yet)
    void act.go(() => remote.run({ type: mode === 'ban' ? 'ban' : 'pick', champion: c.id, lock: false }));
  };

  const banner = mode === 'ban' ? 'Ban a champion' : mode === 'pick' ? 'Pick your champion' : aram ? 'Random champions' : locked ? 'Prepare your loadout' : 'Waiting for others';
  const color = mode === 'ban' ? C.danger : mode === 'pick' ? C.mint : aram ? C.cyan : locked ? C.gold : C.muted;
  const phaseName = cs.timer?.phase ? cs.timer.phase.replace(/_/g, ' ').toLowerCase() : 'champ select';
  // timer bar: share of the longest time seen in this phase
  const [maxFor, setMaxFor] = useState({ phase: cs.timer?.phase, max: left ?? 0 });
  if (maxFor.phase !== cs.timer?.phase || (left ?? 0) > maxFor.max) setMaxFor({ phase: cs.timer?.phase, max: left ?? 0 });
  const share = maxFor.max > 0 && left != null ? left / maxFor.max : 0;
  const urgent = mode && left != null && left <= 5;
  const blink = useLoop(500, true);
  const cols = Math.max(4, Math.floor((Math.min(width, 640) - 32 + 8) / 74));
  const tile = Math.floor((Math.min(width, 640) - 32 - 8 * (cols - 1)) / cols);

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 130 }} keyboardShouldPersistTaps="handled">
        {/* turn banner + timer */}
        <FadeIn key={`${mode}-${locked}`} y={-10}>
          <View style={[{ borderRadius: 18, borderWidth: 1, borderColor: color, backgroundColor: `${color}14`, padding: 14, gap: 10 }, mode ? glow(color, 18, '44') : null]}>
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <View style={{ flex: 1 }}>
                <Text style={[s.display, { fontSize: 20, color }]}>{banner}</Text>
                <Text style={s.muted}>{choosing ? 'Choose one of the offered champions' : aram ? 'Swap from the bench, reroll or trade' : phaseName}</Text>
              </View>
              <Animated.Text
                style={[
                  { color: urgent ? C.danger : C.text, fontSize: 38, fontWeight: '900', fontVariant: ['tabular-nums'] },
                  urgent ? { opacity: blink.interpolate({ inputRange: [0, 1], outputRange: [1, 0.45] }) } : null,
                ]}
              >
                {whole ?? '–'}
              </Animated.Text>
            </View>
            <View style={{ height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
              <View style={[{ width: `${Math.round(share * 1000) / 10}%`, height: 4, borderRadius: 2, backgroundColor: urgent ? C.danger : color }, glow(color, 8, 'cc')]} />
            </View>
          </View>
        </FadeIn>

        {offer && offerFrom ? (
          <TradeOffer key={offer.cellId} from={offerFrom} mine={me} busy={aramAct.busy} onAnswer={(yes) => trade(offer.cellId, yes ? 'accept' : 'decline')} />
        ) : null}

        {locked && me ? (
          <LockedHero
            key={me.championId}
            info={info.get(me.championId)}
            name={mySkin && mySkin.name !== 'default' ? mySkin.name : me.champion}
            label={aram ? 'Your champion' : 'Locked in'}
            splash={assetUrl(mySkin?.splash)}
          />
        ) : null}

        <ErrorText text={aramAct.error} />

        {choosing ? (
          <View style={{ gap: 10 }}>
            {cards.length ? (
              <ChoiceCards cards={cards} info={info} width={width} selectedId={target?.id ?? null} onPick={(c) => choose({ ...c, pickable: true, bannable: false })} />
            ) : (
              <Text style={s.muted}>Getting your champion choices…</Text>
            )}
          </View>
        ) : null}

        {aram ? (
          <FadeIn delay={60} style={{ gap: 10 }}>
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={[s.label, { color: C.cyan }]}>Available champions</Text>
              {aram.canReroll ? (
                <Pressy
                  onPress={() => aramAct.go(async () => { await remote.run({ type: 'reroll' }); play('queue'); })}
                  disabled={aramAct.busy}
                  sound="select"
                  accessibilityLabel="Reroll"
                  style={[s.row, { gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: C.gold, backgroundColor: `${C.gold}1a` }]}
                >
                  <Text style={{ color: C.gold, fontWeight: '900', fontSize: 13 }}>⟳ Reroll · {aram.rerolls}</Text>
                </Pressy>
              ) : null}
            </View>
            {aram.bench.length ? null : <Text style={s.muted}>No champions on the bench yet.</Text>}
            <Bench bench={aram.bench} onSwap={swap} busyId={swapping} width={width} />
          </FadeIn>
        ) : null}

        {locked && cs.canChooseSkin !== false && shownSkins.length > 1 ? (
          <FadeIn delay={90} style={{ gap: 10 }}>
            <Text style={[s.label, { color: C.gold }]}>Skins</Text>
            <SkinCarousel
              skins={shownSkins}
              selected={me?.skinId ?? 0}
              onPick={(k) => aramAct.go(async () => { await remote.run({ type: 'setSkin', skin: k.id }); play('accept'); })}
            />
          </FadeIn>
        ) : null}

        {/* teams */}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1, gap: 4 }}>
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={[s.label, { color: C.mint }]}>Your team</Text>
            </View>
            {cs.myTeam.map((m, i) => (
              <Member
                key={m.cellId}
                index={i}
                m={m}
                mine={m.cellId === cs.myCellId}
                spells={spellMap}
                names={nameMap}
                trade={tradeOf(m.cellId)}
                onTrade={() => trade(m.cellId, tradeOf(m.cellId) === 'sent' ? 'cancel' : 'request')}
              />
            ))}
          </View>
          <View style={{ width: 1, backgroundColor: C.border }} />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[s.label, { color: C.danger, textAlign: 'right' }]}>Enemy team</Text>
            {cs.theirTeam.length ? (
              cs.theirTeam.map((m, i) => <Member key={m.cellId} index={i} m={m} mine={false} enemy spells={spellMap} names={nameMap} />)
            ) : (
              <Text style={[s.muted, { textAlign: 'right' }]}>Hidden</Text>
            )}
          </View>
        </View>

        {cs.bans.mine.length || cs.bans.theirs.length ? (
          <FadeIn>
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <BanRow names={cs.bans.mine} byName={byName} color={C.mint} />
              <Text style={[s.label, { fontSize: 9 }]}>Bans</Text>
              <BanRow names={cs.bans.theirs} byName={byName} color={C.danger} />
            </View>
          </FadeIn>
        ) : null}

        {/* champion grid */}
        {mode && !choosing ? (
          <FadeIn key={`grid-${mode}`} delay={60} style={{ gap: 10 }}>
            <View style={[s.row, { backgroundColor: C.card, borderColor: C.border, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12 }]}>
              <Text style={{ color: C.muted, fontSize: 16 }}>⌕</Text>
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search champions"
                placeholderTextColor={C.muted}
                autoCorrect={false}
                style={{ flex: 1, color: C.text, paddingVertical: 11, fontSize: 16 }}
                accessibilityLabel="Search champions"
              />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              {CLASSES.map((k) => (
                <Pressy
                  key={k}
                  sound="tap"
                  accessibilityLabel={k}
                  accessibilityState={{ selected: cls === k }}
                  onPress={() => setCls(cls === k ? null : k)}
                  style={[
                    { width: 46, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: cls === k ? color : C.border, backgroundColor: cls === k ? `${color}22` : C.card },
                  ]}
                >
                  <Icon source={CLASS_ICON[k]} size={22} color={cls === k ? color : C.muted} />
                </Pressy>
              ))}
            </View>
            <ErrorText text={list.error} />
            {!champs && list.busy ? <Text style={s.muted}>Loading champions…</Text> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {shown.map((c, i) => (
                <Tile key={c.id} c={c} index={i} size={tile} active={target?.id === c.id} color={color} onPress={() => choose(c)} />
              ))}
              {champs && !shown.length ? <Text style={s.muted}>No champions match.</Text> : null}
            </View>
          </FadeIn>
        ) : null}
      </ScrollView>

      {/* action bar */}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 16, gap: 8 }}>
        <Shade from={0} to={1} />
        <ErrorText text={act.error} />
        <View style={[s.row, { gap: 8 }]}>
          <Pressy onPress={() => setSheet('spells')} sound="select" accessibilityLabel="Summoner spells" style={barBtn}>
            <View style={{ flexDirection: 'row', gap: 2 }}>
              <Thumb uri={spellIcon(me?.spell1Id ? spellMap.get(me.spell1Id)?.icon : null)} size={20} />
              <Thumb uri={spellIcon(me?.spell2Id ? spellMap.get(me.spell2Id)?.icon : null)} size={20} />
            </View>
          </Pressy>
          <Pressy onPress={() => setSheet('runes')} sound="select" accessibilityLabel="Rune page" style={barBtn}>
            <Text style={{ color: C.gold, fontWeight: '900', fontSize: 12 }}>RUNES</Text>
          </Pressy>
          <View style={{ flex: 1 }}>
            {mode ? (
              <Button
                title={target ? `${mode === 'ban' ? 'Ban' : 'Lock in'} ${target.name}` : mode === 'ban' ? 'Choose a ban' : 'Choose a champion'}
                big
                pulse={!!target}
                kind={mode === 'ban' ? 'danger' : 'primary'}
                sound={null}
                busy={act.busy}
                disabled={!target}
                onPress={() =>
                  target &&
                  act.go(async () => {
                    await remote.run({ type: mode, champion: target.id, lock: true });
                    if (mode === 'ban') play('ban');
                  })
                }
              />
            ) : (
              <View style={waitBox}>
                <Text style={{ color: locked ? C.gold : C.muted, fontWeight: '800' }}>{locked ? `${me?.champion} · ready` : 'Not your turn'}</Text>
              </View>
            )}
          </View>
        </View>
      </View>

      {sheet === 'spells' ? (
        <SpellSheet onClose={() => setSheet(null)} remote={remote} spells={spells} current={[me?.spell1Id ?? 0, me?.spell2Id ?? 0]} />
      ) : null}
      {sheet === 'runes' ? <RuneSheet onClose={() => setSheet(null)} remote={remote} /> : null}
    </View>
  );
}

const waitBox = {
  height: 56, borderRadius: 16, borderWidth: 1, borderColor: C.border, backgroundColor: C.card,
  alignItems: 'center' as const, justifyContent: 'center' as const,
};

const barBtn = {
  height: 56, width: 64, borderRadius: 16, borderWidth: 1, borderColor: C.borderHi, backgroundColor: C.cardHi,
  alignItems: 'center' as const, justifyContent: 'center' as const,
};

