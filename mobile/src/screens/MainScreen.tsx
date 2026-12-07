// The paired screen: a header with connection state, then the view for the current phase.

import React, { useState } from 'react';
import { ActivityIndicator, Alert, Platform, ScrollView, Text, View } from 'react-native';
import { Button, C, Card, Chip, Dot, s } from '../ui.tsx';
import { PHASE_TEXT, type AppState } from '../logic.ts';
import type { Remote } from '../useRemote.ts';
import { HomeView, LobbyView, ReadyCheckView, SearchView } from './PhaseScreens.tsx';
import { ChampSelectView } from './ChampSelectScreen.tsx';

function confirmUnpair(onYes: () => void) {
  const text = 'This phone will forget your PC. You will need a new code to pair again.';
  if (Platform.OS === 'web') {
    if (globalThis.confirm?.(text)) onYes();
    return;
  }
  Alert.alert('Unpair?', text, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Unpair', style: 'destructive', onPress: onYes },
  ]);
}

function Notice({ title, body, spinner }: { title: string; body: string; spinner?: boolean }) {
  return (
    <Card style={{ alignItems: 'center', paddingVertical: 32 }}>
      {spinner ? <ActivityIndicator color={C.mint} /> : null}
      <Text style={[s.h2, { textAlign: 'center' }]}>{title}</Text>
      <Text style={[s.muted, { textAlign: 'center' }]}>{body}</Text>
    </Card>
  );
}

function PhaseBody({ state, remote }: { state: AppState; remote: Remote }) {
  if (state.status === 'connecting' && !state.pcOnline) {
    return <Notice spinner title="Connecting…" body="Reaching the relay." />;
  }
  if (state.status === 'offline') {
    return <Notice spinner title="Relay unreachable" body="Check your internet connection. Retrying…" />;
  }
  if (!state.pcOnline) {
    return <Notice title="Your PC is offline" body="Start the connector on your PC with “serve”." />;
  }
  if (!state.clientConnected) {
    return <Notice title="League isn't running" body="Open the League client on your PC." />;
  }
  switch (state.phase) {
    case 'None':
      return <HomeView remote={remote} />;
    case 'Lobby':
      return <LobbyView state={state} remote={remote} />;
    case 'Matchmaking':
      return <SearchView state={state} remote={remote} />;
    case 'ReadyCheck':
      return <ReadyCheckView state={state} remote={remote} />;
    case 'ChampSelect':
      return state.champSelect ? <ChampSelectView state={state} remote={remote} /> : <Notice spinner title="Champ select" body="Loading…" />;
    default:
      return <Notice title={PHASE_TEXT[state.phase] ?? state.phase} body="Nothing to do from the phone right now." />;
  }
}

export function MainScreen({ remote }: { remote: Remote }) {
  const { state } = remote;
  const [menu, setMenu] = useState(false);
  const who = state.summoner ? `${state.summoner.gameName}` : 'Lobby Remote';

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={s.title} numberOfLines={1}>
            {who}
            {state.summoner ? <Text style={s.muted}> #{state.summoner.tagLine}</Text> : null}
          </Text>
          <View style={[s.row, { gap: 14 }]}>
            <Dot on={state.pcOnline} label="PC" />
            <Dot on={state.clientConnected} label="League" />
          </View>
        </View>
        <Chip label={menu ? 'Close' : 'Settings'} onPress={() => setMenu(!menu)} />
      </View>

      {menu ? (
        <Card>
          <Text style={s.label}>Relay</Text>
          <Text style={s.body} selectable>{remote.relayUrl}</Text>
          <Button title="Unpair this phone" kind="danger" onPress={() => confirmUnpair(() => void remote.unpair())} />
        </Card>
      ) : null}

      <PhaseBody state={state} remote={remote} />
    </ScrollView>
  );
}
