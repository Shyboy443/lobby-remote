// The paired screen: a header with your profile and connection state, then the view for the current phase.

import React, { useState } from 'react';
import { ActivityIndicator, Alert, Platform, ScrollView, Text, View } from 'react-native';
import { Button, C, Card, Dot, FadeIn, Pressy, Ripples, Thumb, glow, s } from '../ui.tsx';
import { PHASE_TEXT, profileIcon, type AppState } from '../logic.ts';
import { setSoundOn, soundOn } from '../sound.ts';
import type { Remote } from '../useRemote.ts';
import { HomeView, LobbyView, ReadyCheckView, SearchView } from './PhaseScreens.tsx';
import { ChampSelectView } from './ChampSelectScreen.tsx';
import { EndOfGameView, InGameView } from './EndScreens.tsx';

function confirmUnpair(onYes: () => void) {
  const text = 'This phone will forget your PC. You will need the password to pair again.';
  if (Platform.OS === 'web') {
    if (globalThis.confirm?.(text)) onYes();
    return;
  }
  Alert.alert('Unpair?', text, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Unpair', style: 'destructive', onPress: onYes },
  ]);
}

function Notice({ title, body, spinner, icon }: { title: string; body: string; spinner?: boolean; icon?: string }) {
  return (
    <FadeIn>
      <Card style={{ alignItems: 'center', paddingVertical: 36, gap: 14 }}>
        <View style={{ width: 70, height: 70, alignItems: 'center', justifyContent: 'center' }}>
          {spinner ? <Ripples size={60} count={2} ms={2000} /> : null}
          {spinner ? <ActivityIndicator color={C.mint} /> : <Text style={{ fontSize: 34 }}>{icon ?? '•'}</Text>}
        </View>
        <Text style={[s.h2, { textAlign: 'center', fontSize: 18 }]}>{title}</Text>
        <Text style={[s.muted, { textAlign: 'center' }]}>{body}</Text>
      </Card>
    </FadeIn>
  );
}

/** Which screen to show; also used as the key that replays the enter animation. */
function screenKey(state: AppState): string {
  if (state.status === 'connecting' && !state.pcOnline) return 'connecting';
  if (state.status === 'offline') return 'offline';
  if (!state.pcOnline) return 'pc-offline';
  if (!state.clientConnected) return 'no-client';
  return `phase-${state.phase}`;
}

function PhaseBody({ state, remote }: { state: AppState; remote: Remote }) {
  switch (screenKey(state)) {
    case 'connecting':
      return <Notice spinner title="Connecting…" body="Reaching your PC." />;
    case 'offline':
      return <Notice spinner title="Can't reach your PC" body="Check that the phone is on the same Wi-Fi and start.bat is running. Retrying…" />;
    case 'pc-offline':
      return <Notice icon="🖥️" title="Your PC is offline" body="Start Lobby Remote on your PC (start.bat)." />;
    case 'no-client':
      return <Notice icon="⚔️" title="League isn't running" body="Open the League client on your PC and log in." />;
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
      return <Notice spinner title="Champ select" body="Loading…" />;
    case 'GameStart':
    case 'InProgress':
    case 'Reconnect':
      return <InGameView state={state} remote={remote} />;
    case 'WaitingForStats':
    case 'PreEndOfGame':
    case 'EndOfGame':
      return <EndOfGameView state={state} remote={remote} />;
    default:
      return <Notice icon="🎮" title={PHASE_TEXT[state.phase] ?? state.phase} spinner body="Waiting for the League client…" />;
  }
}

function Header({ state, menu, onMenu }: { state: AppState; menu: boolean; onMenu: () => void }) {
  const sum = state.summoner;
  return (
    <View style={[s.row, { justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 10, paddingBottom: 6 }]}>
      <View style={[s.row, { flex: 1, gap: 12 }]}>
        <View style={[{ borderRadius: 26 }, glow(C.mint, 12, '44')]}>
          <Thumb uri={profileIcon(sum?.iconId)} size={52} round style={{ borderWidth: 2, borderColor: C.mint }} />
          {sum ? (
            <View style={{ position: 'absolute', bottom: -6, alignSelf: 'center', paddingHorizontal: 6, borderRadius: 8, backgroundColor: C.bg, borderWidth: 1, borderColor: C.mint }}>
              <Text style={{ color: C.mint, fontSize: 10, fontWeight: '900' }}>{sum.level}</Text>
            </View>
          ) : null}
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={[s.title, { fontSize: 19 }]} numberOfLines={1}>
            {sum ? sum.gameName : 'Lobby Remote'}
            {sum ? <Text style={[s.muted, { fontSize: 14 }]}> #{sum.tagLine}</Text> : null}
          </Text>
          <View style={[s.row, { gap: 14 }]}>
            <Dot on={state.pcOnline} label="PC" />
            <Dot on={state.clientConnected} label="League" />
          </View>
        </View>
      </View>
      <Pressy
        onPress={onMenu}
        accessibilityLabel="Settings"
        style={{ width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: menu ? C.mintDim : C.cardHi, borderWidth: 1, borderColor: menu ? C.mint : C.border }}
      >
        <Text style={{ color: menu ? C.mint : C.text, fontSize: 18 }}>{menu ? '✕' : '⚙'}</Text>
      </Pressy>
    </View>
  );
}

function Settings({ remote }: { remote: Remote }) {
  const [sound, setSound] = useState(soundOn());
  return (
    <FadeIn y={-10}>
      <Card style={{ marginHorizontal: 16 }}>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <View>
            <Text style={s.h2}>Sounds</Text>
            <Text style={s.muted}>Match found, your turn, lock in…</Text>
          </View>
          <Pressy
            sound={null}
            accessibilityLabel="Sounds"
            accessibilityState={{ selected: sound }}
            onPress={() => {
              setSoundOn(!sound);
              setSound(!sound);
            }}
            style={{ width: 54, height: 30, borderRadius: 15, padding: 3, backgroundColor: sound ? C.mint : C.cardHi, borderWidth: 1, borderColor: sound ? C.mint : C.border }}
          >
            <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: sound ? '#03241C' : C.muted, alignSelf: sound ? 'flex-end' : 'flex-start' }} />
          </Pressy>
        </View>
        <Text style={s.label}>PC address</Text>
        <Text style={s.body} selectable>{remote.relayUrl}</Text>
        <Button title="Unpair this phone" kind="danger" onPress={() => confirmUnpair(() => void remote.unpair())} />
      </Card>
    </FadeIn>
  );
}

export function MainScreen({ remote }: { remote: Remote }) {
  const { state } = remote;
  const [menu, setMenu] = useState(false);
  const key = screenKey(state);
  const champSelect = key === 'phase-ChampSelect' && !!state.champSelect;

  return (
    <View style={{ flex: 1 }}>
      <Header state={state} menu={menu} onMenu={() => setMenu(!menu)} />
      {menu ? <Settings remote={remote} /> : null}
      {champSelect ? (
        <FadeIn key="champ" style={{ flex: 1 }}>
          <ChampSelectView state={state} remote={remote} />
        </FadeIn>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <FadeIn key={key}>
            <PhaseBody state={state} remote={remote} />
          </FadeIn>
        </ScrollView>
      )}
    </View>
  );
}
