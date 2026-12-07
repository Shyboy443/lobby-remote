import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { Button, C, Card, Chip, ErrorText, FadeIn, Ripples, glow, s, useAction } from '../ui.tsx';
import { play } from '../sound.ts';

const input = {
  backgroundColor: C.bg, borderColor: C.border, borderWidth: 1, borderRadius: 12,
  color: C.text, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16,
};

/** Letters and digits only; dashes or spaces from a copied code are dropped. */
const cleanPassword = (raw: string) => raw.replace(/[^A-Za-z0-9]/g, '').slice(0, 32);

export function PairScreen({ initialUrl, onPair }: { initialUrl: string; onPair: (url: string, code: string) => Promise<void> }) {
  const [url, setUrl] = useState(initialUrl);
  const [editUrl, setEditUrl] = useState(!initialUrl);
  const [password, setPassword] = useState('');
  const { busy, error, go } = useAction();
  const ready = url.trim().length > 0 && password.length >= 6;
  const submit = () =>
    ready && !busy && go(async () => {
      await onPair(url, password);
      play('paired');
    });

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 20, flexGrow: 1, justifyContent: 'center' }} keyboardShouldPersistTaps="handled">
        <FadeIn style={{ alignItems: 'center', gap: 10 }}>
          <View style={{ width: 120, height: 120, alignItems: 'center', justifyContent: 'center' }}>
            <Ripples size={96} count={3} ms={3200} />
            <View style={[{ width: 84, height: 84, borderRadius: 42, borderWidth: 3, borderColor: C.mint, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' }, glow(C.mint, 26, '88')]}>
              <Text style={{ color: C.mint, fontSize: 30, fontWeight: '900', letterSpacing: 1 }}>LR</Text>
            </View>
          </View>
          <Text style={[s.display, { fontSize: 30 }]}>Lobby Remote</Text>
          <Text style={s.muted}>Queue, accept and draft from your phone.</Text>
        </FadeIn>

        <FadeIn delay={120}>
        <Card>
          <Text style={s.h2}>Connect to your PC</Text>

          {editUrl ? (
            <>
              <Text style={s.label}>Relay address</Text>
              <TextInput
                value={url}
                onChangeText={setUrl}
                placeholder="wss://your-relay/ws"
                placeholderTextColor={C.muted}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                style={input}
                accessibilityLabel="Relay address"
              />
            </>
          ) : (
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={[s.muted, { flex: 1 }]} numberOfLines={1}>PC: {url.replace(/^wss?:\/\//, '').replace(/\/ws$/, '')}</Text>
              <Chip label="Change" onPress={() => setEditUrl(true)} />
            </View>
          )}

          <Text style={s.label}>Password</Text>
          <TextInput
            value={password}
            onChangeText={(t) => setPassword(cleanPassword(t))}
            placeholder="Your password"
            placeholderTextColor={C.muted}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            maxLength={32}
            returnKeyType="go"
            onSubmitEditing={submit}
            style={[input, { fontSize: 20, letterSpacing: 2, fontWeight: '700' }]}
            accessibilityLabel="Password"
          />

          <ErrorText text={error} />
          <Button title="Connect" big pulse busy={busy} disabled={!ready} onPress={submit} />
          <Text style={s.muted}>
            Use the password you chose when you started Lobby Remote on your PC (start.bat). A one-time code shown by the PC
            works here too.
          </Text>
        </Card>
        </FadeIn>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
