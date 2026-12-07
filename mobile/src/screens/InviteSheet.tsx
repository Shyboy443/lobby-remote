// Invite friends to your lobby: friend list (names and status only) with an Invite button each.

import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native';
import { C, ErrorText, FadeIn, Pressy, Thumb, s, useAction } from '../ui.tsx';
import { profileIcon } from '../logic.ts';
import { play } from '../sound.ts';
import type { Remote } from '../useRemote.ts';
import { Sheet } from './ChampSelectScreen.tsx';

type Status = 'online' | 'away' | 'busy' | 'in-queue' | 'champ-select' | 'in-game' | 'mobile' | 'offline';
interface Friend { key: string; name: string; tag: string; iconId: number; status: Status; canInvite: boolean; invited: boolean }

const STATUS: Record<Status, { label: string; color: string }> = {
  online: { label: 'Online', color: C.mint },
  away: { label: 'Away', color: C.warn },
  busy: { label: 'Busy', color: C.danger },
  'in-queue': { label: 'In queue', color: C.cyan },
  'champ-select': { label: 'Champ select', color: C.cyan },
  'in-game': { label: 'In game', color: C.cyan },
  mobile: { label: 'Mobile', color: C.muted },
  offline: { label: 'Offline', color: C.muted },
};

export function InviteSheet({ remote, onClose }: { remote: Remote; onClose: () => void }) {
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [query, setQuery] = useState('');
  const [sent, setSent] = useState<Set<string>>(() => new Set());
  const [sending, setSending] = useState<string | null>(null);
  const [showOffline, setShowOffline] = useState(false);
  const list = useAction();
  const act = useAction();

  useEffect(() => {
    void list.go(async () => setFriends(await remote.run<Friend[]>({ type: 'listFriends' })));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const invite = (f: Friend) => {
    setSending(f.key);
    void act.go(async () => {
      try {
        await remote.run({ type: 'invite', friend: f.key });
        setSent((x) => new Set(x).add(f.key));
        play('select');
      } finally {
        setSending(null);
      }
    });
  };

  const q = query.trim().toLowerCase();
  const match = (f: Friend) => !q || `${f.name}#${f.tag}`.toLowerCase().includes(q);
  const all = (friends ?? []).filter(match);
  const online = all.filter((f) => f.status !== 'offline');
  const offline = all.filter((f) => f.status === 'offline');

  const row = (f: Friend, i: number) => {
    const st = STATUS[f.status];
    const invited = f.invited || sent.has(f.key);
    return (
      <FadeIn key={f.key} delay={Math.min(i, 12) * 30} y={8}>
        <View style={[s.row, { gap: 10, paddingVertical: 8, opacity: f.status === 'offline' ? 0.55 : 1 }]}>
          <View>
            <Thumb uri={profileIcon(f.iconId)} size={40} round />
            <View style={{ position: 'absolute', right: -1, bottom: -1, width: 12, height: 12, borderRadius: 6, backgroundColor: st.color, borderWidth: 2, borderColor: C.card }} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[s.body, { fontWeight: '800' }]} numberOfLines={1}>
              {f.name} <Text style={{ color: C.muted, fontWeight: '600' }}>#{f.tag}</Text>
            </Text>
            <Text style={{ color: st.color, fontSize: 12, fontWeight: '700' }}>{st.label}</Text>
          </View>
          {f.canInvite || invited ? (
            <Pressy
              onPress={() => invite(f)}
              disabled={invited || sending === f.key}
              sound="tap"
              accessibilityLabel={`Invite ${f.name}`}
              style={{
                minWidth: 82, alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1,
                borderColor: invited ? C.border : C.mint, backgroundColor: invited ? 'transparent' : `${C.mint}1f`,
              }}
            >
              {sending === f.key ? (
                <ActivityIndicator size="small" color={C.mint} />
              ) : (
                <Text style={{ color: invited ? C.muted : C.mint, fontWeight: '900', fontSize: 13 }}>{invited ? 'Invited ✓' : '+ Invite'}</Text>
              )}
            </Pressy>
          ) : null}
        </View>
      </FadeIn>
    );
  };

  return (
    <Sheet title="Invite friends" onClose={onClose}>
      <View style={[s.row, { backgroundColor: C.cardHi, borderColor: C.border, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12 }]}>
        <Text style={{ color: C.muted, fontSize: 16 }}>⌕</Text>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search friends"
          placeholderTextColor={C.muted}
          autoCorrect={false}
          autoCapitalize="none"
          style={{ flex: 1, color: C.text, paddingVertical: 10, fontSize: 16 }}
          accessibilityLabel="Search friends"
        />
      </View>
      <ErrorText text={list.error ?? act.error} />
      {!friends && list.busy ? <ActivityIndicator color={C.mint} style={{ marginVertical: 20 }} /> : null}
      <ScrollView style={{ flexGrow: 0 }} keyboardShouldPersistTaps="handled">
        {online.map(row)}
        {friends && !online.length ? <Text style={[s.muted, { paddingVertical: 10 }]}>No friends online{q ? ' with that name' : ''}.</Text> : null}
        {offline.length ? (
          <Pressy onPress={() => setShowOffline(!showOffline)} sound="tap" style={{ paddingVertical: 10 }}>
            <Text style={s.label}>{showOffline ? '▾' : '▸'} Offline ({offline.length})</Text>
          </Pressy>
        ) : null}
        {showOffline ? offline.map(row) : null}
      </ScrollView>
    </Sheet>
  );
}
