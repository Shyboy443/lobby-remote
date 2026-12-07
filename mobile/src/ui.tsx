// Shared look and small building blocks.

import React from 'react';
import {
  ActivityIndicator, Image, Pressable, StyleSheet, Text, View,
  type StyleProp, type TextStyle, type ViewStyle,
} from 'react-native';

export const C = {
  bg: '#0B0F17',
  card: '#141A26',
  cardHi: '#1B2333',
  border: '#263042',
  text: '#E8ECF4',
  muted: '#8A94A8',
  mint: '#3DDC97',
  mintDim: '#1E6B4C',
  violet: '#8B7CFF',
  danger: '#FF5C7A',
  warn: '#FFC857',
};

export const s = StyleSheet.create({
  title: { color: C.text, fontSize: 22, fontWeight: '800', letterSpacing: 0.2 },
  h2: { color: C.text, fontSize: 16, fontWeight: '700' },
  body: { color: C.text, fontSize: 15 },
  muted: { color: C.muted, fontSize: 13 },
  label: { color: C.muted, fontSize: 11, fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase' },
  card: { backgroundColor: C.card, borderColor: C.border, borderWidth: 1, borderRadius: 16, padding: 16, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

type Kind = 'primary' | 'secondary' | 'danger' | 'ghost';

export function Button({
  title, onPress, kind = 'primary', disabled, busy, style, big,
}: {
  title: string; onPress: () => void; kind?: Kind; disabled?: boolean; busy?: boolean;
  style?: StyleProp<ViewStyle>; big?: boolean;
}) {
  const bg = { primary: C.mint, secondary: C.cardHi, danger: C.danger, ghost: 'transparent' }[kind];
  const fg = kind === 'primary' ? '#06281A' : kind === 'danger' ? '#2A0710' : C.text;
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      onPress={off ? undefined : onPress}
      style={({ pressed }) => [
        {
          backgroundColor: bg, borderRadius: 14, paddingVertical: big ? 18 : 13, paddingHorizontal: 18,
          alignItems: 'center', justifyContent: 'center', opacity: off ? 0.45 : pressed ? 0.8 : 1,
          borderWidth: kind === 'ghost' || kind === 'secondary' ? 1 : 0, borderColor: C.border,
        },
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <Text style={{ color: fg, fontWeight: '800', fontSize: big ? 18 : 15, letterSpacing: 0.3 }}>{title}</Text>
      )}
    </Pressable>
  );
}

export function Chip({
  label, active, onPress, style,
}: { label: string; active?: boolean; onPress?: () => void; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      onPress={onPress}
      style={({ pressed }) => [
        {
          paddingVertical: 9, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1,
          borderColor: active ? C.mint : C.border, backgroundColor: active ? '#12352A' : C.cardHi,
          opacity: pressed ? 0.75 : 1,
        },
        style,
      ]}
    >
      <Text style={{ color: active ? C.mint : C.text, fontWeight: '700', fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

export function Dot({ on, label }: { on: boolean; label: string }) {
  return (
    <View style={[s.row, { gap: 6 }]}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: on ? C.mint : C.danger }} />
      <Text style={s.muted}>{label}</Text>
    </View>
  );
}

/** Square image with a placeholder when there is no picture (or it fails to load). */
export function Thumb({ uri, size = 44, style, dim }: { uri: string | null; size?: number; style?: StyleProp<ViewStyle>; dim?: boolean }) {
  const [failed, setFailed] = React.useState(false);
  const box = { width: size, height: size, borderRadius: size * 0.22, backgroundColor: C.cardHi, overflow: 'hidden' as const };
  return (
    <View style={[box, style]}>
      {uri && !failed ? (
        <Image source={{ uri }} style={{ width: size, height: size, opacity: dim ? 0.35 : 1 }} onError={() => setFailed(true)} />
      ) : null}
    </View>
  );
}

export function ErrorText({ text, style }: { text: string | null; style?: StyleProp<TextStyle> }) {
  if (!text) return null;
  return <Text style={[{ color: C.danger, fontSize: 13, fontWeight: '600' }, style]}>{text}</Text>;
}

/** The current time, refreshed every `ms` milliseconds (for countdowns). */
export function useNow(ms = 1000): number {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/** Runs an async action, tracking busy state and the error message to show. */
export function useAction() {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const go = React.useCallback(async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, setError, go };
}
