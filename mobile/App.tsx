import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useRemote } from './src/useRemote.ts';
import { Backdrop, C } from './src/ui.tsx';
import { PairScreen } from './src/screens/PairScreen.tsx';
import { MainScreen } from './src/screens/MainScreen.tsx';

function Root() {
  const remote = useRemote();
  if (!remote.loaded) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={C.mint} />
      </View>
    );
  }
  return !remote.paired ? (
    <PairScreen initialUrl={remote.relayUrl} onPair={remote.pair} />
  ) : (
    <MainScreen remote={remote} />
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <Backdrop />
        <SafeAreaView style={{ flex: 1 }}>
        <StatusBar style="light" />
        <Root />
        </SafeAreaView>
      </View>
    </SafeAreaProvider>
  );
}
