// Home (choose a queue), lobby, matchmaking and the "match found" check.

import React, { useEffect, useState } from 'react';
import { Animated, Image, StyleSheet, Text, View } from 'react-native';
import {
  ART, Button, C, Card, ErrorText, FadeIn, Icon, Pressy, ROLE_ICON, Ring, Ripples, Shade, SpinArc, glow, s,
  useAction, useEnter, useLoop, useNow,
} from '../ui.tsx';
import { QUEUES, ROLES, formatSeconds, queueInfo, queueName, roleLabel, type AppState, type QueueInfo } from '../logic.ts';
import { play } from '../sound.ts';
import type { Remote } from '../useRemote.ts';
import { InviteSheet } from './InviteSheet.tsx';

const artFor = (q: QueueInfo | undefined) => ART[q?.art ?? 'rift'];
const ringArtFor = (q: QueueInfo | undefined) => (q?.art === 'aram' ? ART.ringAram : ART.ringRift);

// ---- pieces -------------------------------------------------------------------------------

function ModeCard({ q, active, onPress, index }: { q: QueueInfo; active: boolean; onPress: () => void; index: number }) {
  return (
    <FadeIn delay={index * 45} y={12}>
      <Pressy
        onPress={onPress}
        sound={active ? 'tap' : 'select'}
        scaleTo={0.97}
        accessibilityLabel={q.label}
        accessibilityState={{ selected: active }}
        style={[
          { height: 80, borderRadius: 16, overflow: 'hidden', borderWidth: active ? 2 : 1, borderColor: active ? q.accent : C.border },
          active ? glow(q.accent, 18, '66') : null,
        ]}
      >
        <Image source={artFor(q)} style={StyleSheet.absoluteFill} resizeMode="cover" />
        {q.tint ? <Shade color={q.tint} from={0} to={0.28} horizontal /> : null}
        <Shade color={C.bg} from={0.95} to={active ? 0 : 0.2} horizontal />
        <View style={[s.row, { flex: 1, paddingHorizontal: 16, justifyContent: 'space-between' }]}>
          <View style={{ gap: 2 }}>
            <Text style={{ color: active ? q.accent : C.text, fontSize: 17, fontWeight: '900', letterSpacing: 0.4 }}>{q.label}</Text>
            <Text style={[s.muted, { fontSize: 12 }]}>{q.sub}</Text>
          </View>
          <View
            style={[
              { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: active ? q.accent : C.borderHi, alignItems: 'center', justifyContent: 'center' },
            ]}
          >
            {active ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: q.accent }} /> : null}
          </View>
        </View>
      </Pressy>
    </FadeIn>
  );
}

function RoleSlot({ role, title, open, onPress }: { role: string; title: string; open: boolean; onPress: () => void }) {
  return (
    <Pressy
      onPress={onPress}
      sound="select"
      accessibilityLabel={`${title}: ${roleLabel(role)}`}
      style={[
        {
          flex: 1, alignItems: 'center', gap: 8, paddingVertical: 14, borderRadius: 16, borderWidth: 1,
          borderColor: open ? C.mint : C.border, backgroundColor: open ? '#0F2A2A' : C.cardHi,
        },
        open ? glow(C.mint, 14, '44') : null,
      ]}
    >
      <Text style={s.label}>{title}</Text>
      <Icon source={ROLE_ICON[role] ?? ROLE_ICON.fill} size={38} color={open ? C.mint : C.gold} />
      <Text style={[s.h2, { fontSize: 14 }]}>{ROLES.find((r) => r.key === role)?.label ?? 'Fill'}</Text>
    </Pressy>
  );
}

function RolePicker({
  first, second, onChange,
}: { first: string; second: string; onChange: (first: string, second: string) => void }) {
  const [open, setOpen] = useState<'first' | 'second' | null>(null);
  const choose = (key: string) => {
    if (open === 'first') onChange(key, key === second || key === 'fill' ? 'fill' : second);
    else onChange(first, key);
    setOpen(null);
  };
  const options = ROLES.filter((r) => open !== 'second' || r.key !== first || r.key === 'fill');
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <RoleSlot role={first} title="Main" open={open === 'first'} onPress={() => setOpen(open === 'first' ? null : 'first')} />
        {first !== 'fill' ? (
          <RoleSlot role={second} title="Second" open={open === 'second'} onPress={() => setOpen(open === 'second' ? null : 'second')} />
        ) : null}
      </View>
      {open ? (
        <FadeIn y={-8} key={open}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 6 }}>
            {options.map((r, i) => {
              const current = (open === 'first' ? first : second) === r.key;
              return (
                <FadeIn key={r.key} delay={i * 30} y={6} style={{ flex: 1 }}>
                  <Pressy
                    onPress={() => choose(r.key)}
                    sound="hover"
                    accessibilityLabel={r.label}
                    style={{
                      alignItems: 'center', gap: 4, paddingVertical: 10, borderRadius: 12, borderWidth: 1,
                      borderColor: current ? C.mint : C.border, backgroundColor: current ? '#0F2A2A' : C.card,
                    }}
                  >
                    <Icon source={ROLE_ICON[r.key]} size={26} color={current ? C.mint : C.text} />
                    <Text style={[s.muted, { fontSize: 10, fontWeight: '700' }]}>{r.label}</Text>
                  </Pressy>
                </FadeIn>
              );
            })}
          </View>
        </FadeIn>
      ) : null}
    </View>
  );
}

const roleKey = (api: string | null | undefined, fallback: string) =>
  ROLES.find((r) => r.api === api)?.key ?? fallback;

// ---- home ---------------------------------------------------------------------------------

export function HomeView({ remote }: { remote: Remote }) {
  const [queue, setQueue] = useState('draft');
  const [first, setFirst] = useState('mid');
  const [second, setSecond] = useState('fill');
  const { busy, error, go } = useAction();
  const q = QUEUES.find((x) => x.key === queue)!;

  return (
    <View style={{ gap: 16 }}>
      <FadeIn>
        <Text style={s.display}>Play</Text>
        <Text style={s.muted}>Choose a mode and your roles.</Text>
      </FadeIn>
      <View style={{ gap: 10 }}>
        {QUEUES.map((x, i) => (
          <ModeCard key={x.key} q={x} index={i} active={queue === x.key} onPress={() => setQueue(x.key)} />
        ))}
      </View>
      {q.roles ? (
        <FadeIn key="roles">
          <Card>
            <Text style={s.label}>Positions</Text>
            <RolePicker first={first} second={second} onChange={(a, b) => { setFirst(a); setSecond(b); }} />
          </Card>
        </FadeIn>
      ) : null}
      <ErrorText text={error} />
      <Button
        title="Create lobby"
        big
        pulse
        busy={busy}
        onPress={() =>
          go(async () => {
            await remote.run({ type: 'createLobby', queue: q.id });
            if (q.roles) await remote.run({ type: 'setRoles', first, ...(first === 'fill' ? {} : { second }) });
          })
        }
      />
    </View>
  );
}

// ---- lobby --------------------------------------------------------------------------------

export function LobbyView({ state, remote }: { state: AppState; remote: Remote }) {
  const lobby = state.lobby;
  const { busy, error, go } = useAction();
  const q = queueInfo(lobby?.queueId);
  const first = roleKey(lobby?.myRoles.first, 'fill');
  const second = roleKey(lobby?.myRoles.second, 'fill');
  const hasRoles = !lobby?.isCustom && q?.roles !== false;
  const members = lobby?.members ?? 1;
  const [inviting, setInviting] = useState(false);

  return (
    <View style={{ gap: 16 }}>
      <FadeIn>
        <View style={[{ height: 150, borderRadius: 20, overflow: 'hidden', borderWidth: 1, borderColor: q?.accent ?? C.border }, glow(q?.accent ?? C.mint, 20, '44')]}>
          <Image source={artFor(q)} style={StyleSheet.absoluteFill} resizeMode="cover" />
          {q?.tint ? <Shade color={q.tint} from={0.35} to={0.05} /> : null}
          <Shade from={0.1} to={0.95} />
          <View style={{ flex: 1, justifyContent: 'flex-end', padding: 16, gap: 4 }}>
            <Text style={[s.label, { color: q?.accent ?? C.mint }]}>Lobby</Text>
            <Text style={[s.title, { fontSize: 24 }]}>{queueName(lobby?.queueId)}</Text>
            <View style={[s.row, { gap: 6 }]}>
              {Array.from({ length: 5 }, (_, i) => (
                <View
                  key={i}
                  style={[
                    { width: 22, height: 6, borderRadius: 3, backgroundColor: i < members ? q?.accent ?? C.mint : 'rgba(255,255,255,0.15)' },
                    i < members ? glow(q?.accent ?? C.mint, 6, '99') : null,
                  ]}
                />
              ))}
              <Text style={[s.muted, { marginLeft: 6 }]}>{members} player{members === 1 ? '' : 's'}</Text>
            </View>
          </View>
          {members < 5 ? (
            <Pressy
              onPress={() => setInviting(true)}
              sound="select"
              accessibilityLabel="Invite friends"
              style={[s.row, { position: 'absolute', top: 12, right: 12, gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: q?.accent ?? C.mint, backgroundColor: 'rgba(7,11,20,0.55)' }]}
            >
              <Text style={{ color: q?.accent ?? C.mint, fontWeight: '900', fontSize: 13 }}>+ Invite</Text>
            </Pressy>
          ) : null}
        </View>
      </FadeIn>

      {hasRoles ? (
        <FadeIn delay={80}>
          <Card>
            <Text style={s.label}>Positions</Text>
            <RolePicker
              first={first}
              second={second}
              onChange={(a, b) => go(() => remote.run({ type: 'setRoles', first: a, ...(a === 'fill' ? {} : { second: b }) }))}
            />
          </Card>
        </FadeIn>
      ) : null}

      <ErrorText text={error} />
      <FadeIn delay={140}>
        <View style={{ gap: 10 }}>
          <Button
            title="Find match"
            big
            pulse
            sound="queue"
            busy={busy}
            disabled={lobby?.canStartSearch === false}
            onPress={() => go(() => remote.run({ type: 'startSearch' }))}
          />
          <Button title="Leave lobby" kind="ghost" sound="cancel" onPress={() => go(() => remote.run({ type: 'leaveLobby' }))} />
        </View>
      </FadeIn>
      {inviting ? <InviteSheet remote={remote} onClose={() => setInviting(false)} /> : null}
    </View>
  );
}

// ---- in queue -----------------------------------------------------------------------------

export function SearchView({ state, remote }: { state: AppState; remote: Remote }) {
  const { busy, error, go } = useAction();
  const q = queueInfo(state.lobby?.queueId);
  // count up locally between updates from the PC
  const now = useNow(1000);
  const t = state.search?.timeInQueue ?? 0;
  const [base, setBase] = useState({ t, at: now });
  if (base.t !== t) setBase({ t, at: now });
  const elapsed = base.t + Math.max(0, now - base.at) / 1000;
  const breathe = useLoop(2400, true);

  return (
    <View style={{ gap: 22, alignItems: 'center', paddingTop: 24 }}>
      <FadeIn scale={0.85} y={0}>
        <View style={{ width: 250, height: 250, alignItems: 'center', justifyContent: 'center' }}>
          <Ripples size={200} color={q?.accent ?? C.mint} count={3} ms={3000} />
          <SpinArc size={232} stroke={4} color={q?.accent ?? C.mint} ms={1800} />
          <SpinArc size={214} stroke={2} color={C.cyan} ms={2900} />
          <Animated.View
            style={[
              { width: 190, height: 190, borderRadius: 95, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
              glow(q?.accent ?? C.mint, 24, '55'),
              { transform: [{ scale: breathe.interpolate({ inputRange: [0, 1], outputRange: [0.98, 1.02] }) }] },
            ]}
          >
            <Image source={ringArtFor(q)} style={{ position: 'absolute', width: 190, height: 190 }} />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(7,11,20,0.55)' }]} />
            <Text style={[s.title, { fontSize: 40, fontVariant: ['tabular-nums'] }]}>{formatSeconds(elapsed)}</Text>
            <Text style={[s.muted, { color: '#C9D4EA' }]}>est. {formatSeconds(state.search?.estimatedQueueTime)}</Text>
          </Animated.View>
        </View>
      </FadeIn>
      <FadeIn delay={120} style={{ alignItems: 'center', gap: 6 }}>
        <Text style={s.display}>In queue</Text>
        <Text style={s.muted}>{queueName(state.lobby?.queueId)} · keep the app open for “match found”</Text>
      </FadeIn>
      <ErrorText text={error} />
      <FadeIn delay={200} style={{ alignSelf: 'stretch' }}>
        <Button title="Cancel" kind="secondary" sound="cancel" busy={busy} onPress={() => go(() => remote.run({ type: 'cancelSearch' }))} />
      </FadeIn>
    </View>
  );
}

// ---- match found --------------------------------------------------------------------------

const READY_SECONDS = 10;

export function ReadyCheckView({ state, remote }: { state: AppState; remote: Remote }) {
  const rc = state.readyCheck;
  const q = queueInfo(state.lobby?.queueId);
  const { busy, error, go } = useAction();
  const now = useNow(50);
  const [start] = useState(() => now - (rc?.timer ?? 0) * 1000);
  const left = Math.max(0, READY_SECONDS - (now - start) / 1000);
  // show the answer as soon as the PC confirms it, before the client's own update arrives
  const [mine, setMine] = useState<'Accepted' | 'Declined' | null>(null);
  const response = rc?.myResponse && rc.myResponse !== 'None' ? rc.myResponse : mine;
  const answered = !!response;
  const accepted = response === 'Accepted';
  const answer = (type: 'accept' | 'decline') =>
    go(async () => {
      await remote.run({ type });
      setMine(type === 'accept' ? 'Accepted' : 'Declined');
    });

  useEffect(() => play('matchFound'), []);
  const whole = Math.ceil(left);
  useEffect(() => {
    if (!answered && whole > 0 && whole <= 5) play('tick');
  }, [whole, answered]);
  useEffect(() => {
    if (response) play(response === 'Accepted' ? 'accept' : 'decline');
  }, [response]);

  const color = answered ? (accepted ? C.mint : C.danger) : left > 6 ? C.mint : left > 3 ? C.warn : C.danger;
  const pop = useEnter(0);
  const shake = useLoop(900, true);

  return (
    <View style={{ gap: 22, alignItems: 'center', paddingTop: 20 }}>
      <Animated.View style={{ opacity: pop, transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }] }}>
        <View style={{ width: 270, height: 270, alignItems: 'center', justifyContent: 'center' }}>
          {!answered ? <Ripples size={236} color={color} count={2} ms={1400} /> : null}
          <View style={[{ borderRadius: 135 }, glow(color, 30, '77')]}>
            <Ring size={250} stroke={10} progress={answered ? 1 : left / READY_SECONDS} color={color}>
              <View style={{ width: 214, height: 214, borderRadius: 107, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
                <Image source={ringArtFor(q)} style={{ position: 'absolute', width: 214, height: 214 }} />
                <View style={[StyleSheet.absoluteFill, { backgroundColor: answered ? 'rgba(7,11,20,0.45)' : 'rgba(7,11,20,0.35)' }]} />
                {answered ? (
                  <FadeIn scale={0.5} y={0} key={response}>
                    <Text style={{ color, fontSize: 64, fontWeight: '900', textAlign: 'center' }}>{accepted ? '✓' : '✕'}</Text>
                  </FadeIn>
                ) : (
                  <Text style={{ color: C.text, fontSize: 64, fontWeight: '900', fontVariant: ['tabular-nums'] }}>{whole}</Text>
                )}
              </View>
            </Ring>
          </View>
        </View>
      </Animated.View>

      <FadeIn delay={100} style={{ alignItems: 'center', gap: 4 }}>
        <Animated.Text
          style={[
            s.display,
            { fontSize: 32, color: answered ? color : C.gold },
            !answered ? { transform: [{ scale: shake.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] }) }] } : null,
          ]}
        >
          {answered ? (accepted ? 'Accepted' : 'Declined') : 'Match found'}
        </Animated.Text>
        <Text style={s.muted}>{answered ? (accepted ? 'Waiting for the other players…' : 'You declined this match.') : queueName(state.lobby?.queueId)}</Text>
      </FadeIn>

      {!answered ? (
        <FadeIn delay={160} style={{ alignSelf: 'stretch', gap: 12 }}>
          <ErrorText text={error} />
          <Button title="Accept" big pulse sound={null} busy={busy} onPress={() => answer('accept')} />
          <Button title="Decline" kind="ghost" sound={null} disabled={busy} onPress={() => answer('decline')} />
        </FadeIn>
      ) : null}
    </View>
  );
}
