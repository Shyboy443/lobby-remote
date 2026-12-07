// Home (choose a queue), lobby, matchmaking and the "match found" check.

import React, { useEffect, useState } from 'react';
import { Animated, Easing, Platform, Text, View } from 'react-native';
import { Button, C, Card, Chip, ErrorText, s, useAction, useNow } from '../ui.tsx';
import { QUEUES, ROLES, formatSeconds, queueName, roleLabel, type AppState } from '../logic.ts';
import type { Remote } from '../useRemote.ts';

function RolePicker({
  first, second, onChange,
}: { first: string; second: string; onChange: (first: string, second: string) => void }) {
  const slot = (which: 'first' | 'second', value: string) => (
    <View style={{ gap: 8 }}>
      <Text style={s.label}>{which === 'first' ? 'Main role' : 'Second role'}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {ROLES.filter((r) => which === 'first' || (r.key !== first || r.key === 'fill')).map((r) => (
          <Chip
            key={r.key}
            label={r.label}
            active={value === r.key}
            onPress={() => (which === 'first' ? onChange(r.key, second === r.key ? 'fill' : second) : onChange(first, r.key))}
          />
        ))}
      </View>
    </View>
  );
  return (
    <View style={{ gap: 14 }}>
      {slot('first', first)}
      {first !== 'fill' ? slot('second', second) : null}
    </View>
  );
}

const roleKey = (api: string | null | undefined, fallback: string) =>
  ROLES.find((r) => r.api === api)?.key ?? fallback;

export function HomeView({ remote }: { remote: Remote }) {
  const [queue, setQueue] = useState('draft');
  const [first, setFirst] = useState('mid');
  const [second, setSecond] = useState('fill');
  const { busy, error, go } = useAction();
  const q = QUEUES.find((x) => x.key === queue)!;

  return (
    <View style={{ gap: 16 }}>
      <Card>
        <Text style={s.label}>Game mode</Text>
        <View style={{ gap: 8 }}>
          {QUEUES.map((x) => (
            <Chip key={x.key} label={x.label} active={queue === x.key} onPress={() => setQueue(x.key)} style={{ borderRadius: 12, paddingVertical: 13 }} />
          ))}
        </View>
      </Card>
      {q.roles ? (
        <Card>
          <RolePicker first={first} second={second} onChange={(a, b) => { setFirst(a); setSecond(b); }} />
        </Card>
      ) : null}
      <ErrorText text={error} />
      <Button
        title="Create lobby"
        big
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

export function LobbyView({ state, remote }: { state: AppState; remote: Remote }) {
  const lobby = state.lobby;
  const { busy, error, go } = useAction();
  const [editing, setEditing] = useState(false);
  const first = roleKey(lobby?.myRoles.first, 'fill');
  const second = roleKey(lobby?.myRoles.second, 'fill');
  const hasRoles = !lobby?.isCustom && QUEUES.find((q) => q.id === lobby?.queueId)?.roles !== false;

  return (
    <View style={{ gap: 16 }}>
      <Card>
        <Text style={s.label}>Lobby</Text>
        <Text style={s.title}>{queueName(lobby?.queueId)}</Text>
        <Text style={s.muted}>{lobby?.members ?? 1} player{(lobby?.members ?? 1) === 1 ? '' : 's'}</Text>
        {hasRoles ? (
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={s.body}>
              {roleLabel(lobby?.myRoles.first)}
              {first !== 'fill' ? <Text style={s.muted}>  ·  {roleLabel(lobby?.myRoles.second)}</Text> : null}
            </Text>
            <Chip label={editing ? 'Done' : 'Change roles'} onPress={() => setEditing(!editing)} />
          </View>
        ) : null}
        {editing ? (
          <RolePicker
            first={first}
            second={second}
            onChange={(a, b) => go(() => remote.run({ type: 'setRoles', first: a, ...(a === 'fill' ? {} : { second: b }) }))}
          />
        ) : null}
      </Card>
      <ErrorText text={error} />
      <Button title="Find match" big busy={busy} disabled={lobby?.canStartSearch === false} onPress={() => go(() => remote.run({ type: 'startSearch' }))} />
      <Button title="Leave lobby" kind="ghost" onPress={() => go(() => remote.run({ type: 'leaveLobby' }))} />
    </View>
  );
}

function Pulse({ color }: { color: string }) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration: 1600, easing: Easing.out(Easing.quad), useNativeDriver: Platform.OS !== 'web' }));
    loop.start();
    return () => loop.stop();
  }, [v]);
  return (
    <Animated.View
      style={{
        position: 'absolute', width: 180, height: 180, borderRadius: 90, borderWidth: 2, borderColor: color,
        opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.7, 0] }),
        transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1.25] }) }],
      }}
    />
  );
}

export function SearchView({ state, remote }: { state: AppState; remote: Remote }) {
  const { busy, error, go } = useAction();
  // count up locally between updates from the PC
  const now = useNow(1000);
  const t = state.search?.timeInQueue ?? 0;
  const [base, setBase] = useState({ t, at: now });
  if (base.t !== t) setBase({ t, at: now });
  const elapsed = base.t + Math.max(0, now - base.at) / 1000;

  return (
    <View style={{ gap: 24, alignItems: 'center', paddingTop: 30 }}>
      <View style={{ width: 200, height: 200, alignItems: 'center', justifyContent: 'center' }}>
        <Pulse color={C.mint} />
        <View style={{ width: 150, height: 150, borderRadius: 75, borderWidth: 2, borderColor: C.mintDim, alignItems: 'center', justifyContent: 'center', backgroundColor: C.card }}>
          <Text style={[s.title, { fontSize: 34 }]}>{formatSeconds(elapsed)}</Text>
          <Text style={s.muted}>est. {formatSeconds(state.search?.estimatedQueueTime)}</Text>
        </View>
      </View>
      <Text style={s.h2}>Finding a match · {queueName(state.lobby?.queueId)}</Text>
      <Text style={s.muted}>Keep the app open to answer “match found”.</Text>
      <ErrorText text={error} />
      <Button title="Cancel" kind="secondary" busy={busy} style={{ alignSelf: 'stretch' }} onPress={() => go(() => remote.run({ type: 'cancelSearch' }))} />
    </View>
  );
}

const READY_SECONDS = 10;

export function ReadyCheckView({ state, remote }: { state: AppState; remote: Remote }) {
  const rc = state.readyCheck;
  const { busy, error, go } = useAction();
  const now = useNow(250);
  const [start] = useState(() => now - (rc?.timer ?? 0) * 1000);
  const left = Math.max(0, READY_SECONDS - (now - start) / 1000);
  // show the answer as soon as the PC confirms it, before the client's own update arrives
  const [mine, setMine] = useState<'Accepted' | 'Declined' | null>(null);
  const response = rc?.myResponse && rc.myResponse !== 'None' ? rc.myResponse : mine;
  const answered = !!response;
  const answer = (type: 'accept' | 'decline') =>
    go(async () => {
      await remote.run({ type });
      setMine(type === 'accept' ? 'Accepted' : 'Declined');
    });

  return (
    <View style={{ gap: 22, alignItems: 'center', paddingTop: 30 }}>
      <View style={{ width: 190, height: 190, borderRadius: 95, borderWidth: 6, borderColor: answered ? C.mint : C.warn, alignItems: 'center', justifyContent: 'center', backgroundColor: C.card }}>
        <Text style={[s.title, { fontSize: 46 }]}>{Math.ceil(left)}</Text>
      </View>
      <Text style={[s.title, { color: C.warn }]}>MATCH FOUND</Text>
      {answered ? (
        <Text style={s.body}>{response === 'Accepted' ? 'Accepted · waiting for the others' : 'Declined'}</Text>
      ) : (
        <View style={{ alignSelf: 'stretch', gap: 12 }}>
          <ErrorText text={error} />
          <Button title="Accept" big busy={busy} onPress={() => answer('accept')} />
          <Button title="Decline" kind="ghost" disabled={busy} onPress={() => answer('decline')} />
        </View>
      )}
    </View>
  );
}
