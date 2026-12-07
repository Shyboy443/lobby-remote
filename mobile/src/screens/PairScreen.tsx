import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { Button, C, Card, Chip, ErrorText, s, useAction } from '../ui.tsx';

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
  const submit = () => ready && !busy && go(() => onPair(url, password));

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 20, flexGrow: 1, justifyContent: 'center' }} keyboardShouldPersistTaps="handled">
        <View style={{ gap: 6 }}>
          <Text style={[s.title, { fontSize: 30 }]}>Lobby Remote</Text>
          <Text style={s.muted}>Queue, accept and draft from your phone.</Text>
        </View>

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
            placeholder="Password set on your PC"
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
          <Button title="Connect" big busy={busy} disabled={!ready} onPress={submit} />
          <Text style={s.muted}>
            The password is the one you set on your PC with <Text style={{ color: C.text }}>serve --password</Text>. A one-time
            code shown by the PC works here too.
          </Text>
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
