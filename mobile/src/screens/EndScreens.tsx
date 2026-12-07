// After champ select: game in progress, reconnect, and the end-of-game results.

import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Image, StyleSheet, Text, View } from 'react-native';
import {
  ART, Button, C, Card, ErrorText, FadeIn, Ripples, Shade, SpinArc, Thumb, glow, s, useAction, useEnter, useLoop,
} from '../ui.tsx';
import { championIcon, championSplash, formatSeconds, queueInfo, queueName, shortNumber, type AppState, type EndOfGame, type EogPlayer } from '../logic.ts';
import { useChampInfo } from '../champData.ts';
import { play } from '../sound.ts';
import type { Remote } from '../useRemote.ts';

// ---- in game -----------------------------------------------------------------------------------

export function InGameView({ state, remote }: { state: AppState; remote: Remote }) {
  const q = queueInfo(state.lobby?.queueId);
  const reconnect = state.phase === 'Reconnect';
  const { busy, error, go } = useAction();
  const breathe = useLoop(2600, true);
  const accent = reconnect ? C.warn : q?.accent ?? C.mint;
  return (
    <View style={{ gap: 22, alignItems: 'center', paddingTop: 20 }}>
      <FadeIn scale={0.85} y={0}>
        <View style={{ width: 240, height: 240, alignItems: 'center', justifyContent: 'center' }}>
          <Ripples size={190} color={accent} count={2} ms={3400} />
          <SpinArc size={220} stroke={3} color={accent} ms={4000} />
          <Animated.View
            style={[
              { width: 180, height: 180, borderRadius: 90, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
              glow(accent, 24, '55'),
              { transform: [{ scale: breathe.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1.03] }) }] },
            ]}
          >
            <Image source={q?.art === 'aram' ? ART.ringAram : ART.ringRift} style={{ position: 'absolute', width: 180, height: 180 }} />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(7,11,20,0.35)' }]} />
            <Text style={{ fontSize: 46 }}>{reconnect ? '⚠️' : '⚔️'}</Text>
          </Animated.View>
        </View>
      </FadeIn>
      <FadeIn delay={100} style={{ alignItems: 'center', gap: 6 }}>
        <Text style={[s.display, { color: reconnect ? C.warn : C.text }]}>{reconnect ? 'Disconnected' : state.phase === 'GameStart' ? 'Loading in' : 'In game'}</Text>
        <Text style={[s.muted, { textAlign: 'center' }]}>
          {reconnect ? 'Your game is still running. Reconnect from here.' : `${queueName(state.lobby?.queueId)} · results show here when it ends. GL HF!`}
        </Text>
      </FadeIn>
      <ErrorText text={error} />
      {reconnect ? (
        <FadeIn delay={160} style={{ alignSelf: 'stretch' }}>
          <Button title="Reconnect" big pulse sound="queue" busy={busy} onPress={() => go(() => remote.run({ type: 'reconnect' }))} />
        </FadeIn>
      ) : null}
    </View>
  );
}

// ---- results -----------------------------------------------------------------------------------

function Stat({ label, value, delay }: { label: string; value: string; delay: number }) {
  return (
    <FadeIn delay={delay} y={10} style={{ flex: 1 }}>
      <View style={{ alignItems: 'center', paddingVertical: 12, borderRadius: 14, backgroundColor: C.cardHi, borderWidth: 1, borderColor: C.border, gap: 2 }}>
        <Text style={{ color: C.text, fontSize: 17, fontWeight: '900', fontVariant: ['tabular-nums'] }}>{value}</Text>
        <Text style={[s.label, { fontSize: 9 }]}>{label}</Text>
      </View>
    </FadeIn>
  );
}

function PlayerRow({ p, color, index }: { p: EogPlayer; color: string; index: number }) {
  return (
    <FadeIn delay={300 + index * 40} y={8}>
      <View style={[s.row, { gap: 10, padding: 6, borderRadius: 12 }, p.me ? [{ backgroundColor: `${color}1c`, borderWidth: 1, borderColor: color }] : null]}>
        <Thumb uri={championIcon(p.championId)} size={34} round style={{ borderWidth: 2, borderColor: p.me ? color : C.border }} />
        <View style={{ flex: 1 }}>
          <Text style={[s.body, { fontSize: 13, fontWeight: p.me ? '900' : '700' }]} numberOfLines={1}>{p.name || p.champion}</Text>
          <Text style={[s.muted, { fontSize: 11 }]} numberOfLines={1}>{p.champion}</Text>
        </View>
        <Text style={{ color: C.text, fontWeight: '800', fontVariant: ['tabular-nums'] }}>
          {p.kills} <Text style={{ color: C.muted }}>/</Text> <Text style={{ color: C.danger }}>{p.deaths}</Text> <Text style={{ color: C.muted }}>/</Text> {p.assists}
        </Text>
      </View>
    </FadeIn>
  );
}

function Result({ r }: { r: EndOfGame }) {
  const info = useChampInfo();
  const win = r.win;
  const color = win === true ? C.gold : win === false ? C.danger : C.text;
  const title = win === true ? 'Victory' : win === false ? 'Defeat' : 'Game over';
  const pop = useEnter(0);
  const shine = useLoop(3000, true);
  useEffect(() => {
    if (win !== null) play(win ? 'victory' : 'defeat');
  }, [win]);
  const me = r.me;
  const kda = me ? (me.kills + me.assists) / Math.max(1, me.deaths) : 0;

  return (
    <View style={{ gap: 14 }}>
      <Animated.View style={{ alignItems: 'center', opacity: pop, transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [1.6, 1] }) }] }}>
        <Animated.Text
          style={[
            s.display,
            { fontSize: 46, letterSpacing: 6, color, textShadowColor: color, textShadowRadius: 22 },
            { opacity: shine.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) },
          ]}
        >
          {title}
        </Animated.Text>
        <Text style={s.muted}>{formatSeconds(r.gameLength)} · {r.gameMode === 'KIWI' ? 'ARAM: Mayhem' : r.gameMode === 'ARAM' ? 'ARAM' : "Summoner's Rift"}</Text>
      </Animated.View>

      {me ? (
        <FadeIn delay={120}>
          <View style={[{ height: 150, borderRadius: 20, overflow: 'hidden', borderWidth: 1, borderColor: color }, glow(color, 22, '55')]}>
            <Image source={{ uri: championSplash(info.get(me.championId)?.alias) ?? undefined }} style={StyleSheet.absoluteFill} resizeMode="cover" />
            <Shade from={0} to={0.95} />
            {win === false ? <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(40,0,10,0.35)' }]} /> : null}
            <View style={[s.row, { flex: 1, alignItems: 'flex-end', justifyContent: 'space-between', padding: 16 }]}>
              <View>
                <Text style={[s.label, { color }]}>{me.champion}{me.level ? ` · level ${me.level}` : ''}</Text>
                <Text style={{ color: C.text, fontSize: 30, fontWeight: '900', fontVariant: ['tabular-nums'] }}>
                  {me.kills} / <Text style={{ color: C.danger }}>{me.deaths}</Text> / {me.assists}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={{ color, fontSize: 22, fontWeight: '900' }}>{kda.toFixed(2)}</Text>
                <Text style={[s.label, { fontSize: 9 }]}>KDA</Text>
              </View>
            </View>
          </View>
        </FadeIn>
      ) : null}

      {me ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Stat label="CS" value={String(me.cs)} delay={180} />
          <Stat label="Gold" value={shortNumber(me.gold)} delay={220} />
          <Stat label="Damage" value={shortNumber(me.damage)} delay={260} />
        </View>
      ) : null}

      {r.teams.map((t, ti) => (
        <Card key={ti} style={{ gap: 4, padding: 10 }}>
          <Text style={[s.label, { color: t.mine ? C.mint : C.danger, marginBottom: 4 }]}>
            {t.mine ? 'Your team' : 'Enemy team'}{t.win === true ? ' · victory' : t.win === false ? ' · defeat' : ''}
          </Text>
          {t.players.map((p, i) => <PlayerRow key={`${p.championId}-${i}`} p={p} index={i + ti * 5} color={color} />)}
        </Card>
      ))}
    </View>
  );
}

export function EndOfGameView({ state, remote }: { state: AppState; remote: Remote }) {
  const [result, setResult] = useState<EndOfGame | null>(null);
  const [tries, setTries] = useState(0);
  const { busy, error, go } = useAction();
  // the stats arrive a little after the game ends: ask again every 2 s until they do (1 minute at most)
  useEffect(() => {
    if (result || tries > 30) return;
    let live = true;
    const t = setTimeout(() => {
      void remote.run<EndOfGame | null>({ type: 'endOfGame' }).then(
        (r) => live && (r ? setResult(r) : setTries((n) => n + 1)),
        () => live && setTries((n) => n + 1),
      );
    }, tries === 0 ? 0 : 2000);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [result, tries, state.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <View style={{ gap: 16 }}>
      {result ? (
        <Result r={result} />
      ) : (
        <FadeIn>
          <Card style={{ alignItems: 'center', paddingVertical: 34, gap: 14 }}>
            <ActivityIndicator color={C.mint} />
            <Text style={[s.h2, { fontSize: 18 }]}>Game over</Text>
            <Text style={[s.muted, { textAlign: 'center' }]}>{tries > 30 ? 'No stats for this game.' : 'Waiting for the results…'}</Text>
          </Card>
        </FadeIn>
      )}
      <ErrorText text={error} />
      <FadeIn delay={400} style={{ gap: 10 }}>
        <Button title="Play again" big pulse sound="queue" busy={busy} onPress={() => go(() => remote.run({ type: 'playAgain' }))} />
        <Button title="Home" kind="ghost" sound="cancel" disabled={busy} onPress={() => go(() => remote.run({ type: 'goHome' }))} />
      </FadeIn>
    </View>
  );
}
