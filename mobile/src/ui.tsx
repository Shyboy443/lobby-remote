// Shared look, motion and small building blocks.

import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator, Animated, Easing, Image, Platform, Pressable, StyleSheet, Text, View,
  type ImageSourcePropType, type StyleProp, type TextStyle, type ViewStyle,
} from 'react-native';
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { play, type SoundName } from './sound.ts';

export const C = {
  bg: '#070B14',
  bg2: '#0B1220',
  card: '#0F1828',
  cardHi: '#16223A',
  border: '#1F2D47',
  borderHi: '#2D4166',
  text: '#ECF2FF',
  muted: '#8494B4',
  mint: '#2EE6B8',
  mintDeep: '#0FA88A',
  mintDim: '#14594C',
  cyan: '#38C8FF',
  violet: '#8B7CFF',
  magenta: '#E25CFF',
  gold: '#F2C66D',
  danger: '#FF4D6D',
  warn: '#FFC857',
};

/** Native driver for transforms/opacity where it exists (not on web). */
export const ND = Platform.OS !== 'web';

export const s = StyleSheet.create({
  title: { color: C.text, fontSize: 22, fontWeight: '800', letterSpacing: 0.2 },
  display: { color: C.text, fontSize: 26, fontWeight: '900', letterSpacing: 2, textTransform: 'uppercase' },
  h2: { color: C.text, fontSize: 16, fontWeight: '700' },
  body: { color: C.text, fontSize: 15 },
  muted: { color: C.muted, fontSize: 13 },
  label: { color: C.muted, fontSize: 11, fontWeight: '800', letterSpacing: 1.6, textTransform: 'uppercase' },
  card: {
    backgroundColor: 'rgba(15,24,40,0.88)', borderColor: C.border, borderWidth: 1, borderRadius: 18, padding: 16, gap: 12,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});

export const glow = (color: string, radius = 18, alpha = '88'): ViewStyle =>
  ({ boxShadow: `0px 0px ${radius}px ${color}${alpha}` }) as ViewStyle;

// ---- art ---------------------------------------------------------------------------

export const ART = {
  rift: require('../assets/league/mode-rift.jpg') as ImageSourcePropType,
  aram: require('../assets/league/mode-aram.jpg') as ImageSourcePropType,
  ringRift: require('../assets/league/ring-rift.png') as ImageSourcePropType,
  ringAram: require('../assets/league/ring-aram.png') as ImageSourcePropType,
};

export const ROLE_ICON: Record<string, ImageSourcePropType> = {
  top: require('../assets/league/pos-top.png'),
  jungle: require('../assets/league/pos-jungle.png'),
  mid: require('../assets/league/pos-middle.png'),
  bot: require('../assets/league/pos-bottom.png'),
  support: require('../assets/league/pos-utility.png'),
  fill: require('../assets/league/pos-fill.png'),
};

export const CLASS_ICON: Record<string, ImageSourcePropType> = {
  assassin: require('../assets/league/class-assassin.png'),
  fighter: require('../assets/league/class-fighter.png'),
  mage: require('../assets/league/class-mage.png'),
  marksman: require('../assets/league/class-marksman.png'),
  support: require('../assets/league/class-support.png'),
  tank: require('../assets/league/class-tank.png'),
};

export function Icon({ source, size = 22, color, style }: { source: ImageSourcePropType; size?: number; color?: string; style?: StyleProp<any> }) {
  return <Image source={source} style={[{ width: size, height: size, tintColor: color }, style]} resizeMode="contain" />;
}

// ---- background ----------------------------------------------------------------------

/** Deep navy with slow-breathing teal and violet glows. */
export function Backdrop() {
  const v = useLoop(9000, true);
  const id = React.useId().replace(/:/g, '');
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={`${id}b`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#0A1526" />
            <Stop offset="0.55" stopColor={C.bg} />
            <Stop offset="1" stopColor="#0A0816" />
          </LinearGradient>
          <RadialGradient id={`${id}v`} cx="100%" cy="100%" r="70%">
            <Stop offset="0" stopColor={C.violet} stopOpacity="0.16" />
            <Stop offset="1" stopColor={C.violet} stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id}b)`} />
        <Rect width="100%" height="100%" fill={`url(#${id}v)`} />
      </Svg>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }) }]}>
        <Svg width="100%" height="100%">
          <Defs>
            <RadialGradient id={`${id}t2`} cx="50%" cy="0%" r="75%">
              <Stop offset="0" stopColor={C.mint} stopOpacity="0.22" />
              <Stop offset="1" stopColor={C.mint} stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#${id}t2)`} />
        </Svg>
      </Animated.View>
    </View>
  );
}

/** Dark fade over artwork so text on it stays readable. */
export function Shade({ from = 0.15, to = 0.92, color = C.bg, horizontal }: { from?: number; to?: number; color?: string; horizontal?: boolean }) {
  const id = React.useId().replace(/:/g, '');
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2={horizontal ? '1' : '0'} y2={horizontal ? '0' : '1'}>
          <Stop offset="0" stopColor={color} stopOpacity={from} />
          <Stop offset="1" stopColor={color} stopOpacity={to} />
        </LinearGradient>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}

// ---- motion -------------------------------------------------------------------------------

/** A value looping 0 -> 1 (or 0 -> 1 -> 0 when `bounce`). */
export function useLoop(ms: number, bounce = false, easing = Easing.inOut(Easing.sin)): Animated.Value {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const one = (to: number) => Animated.timing(v, { toValue: to, duration: ms, easing, useNativeDriver: ND });
    const loop = Animated.loop(bounce ? Animated.sequence([one(1), one(0)]) : one(1));
    loop.start();
    return () => loop.stop();
  }, [v, ms, bounce, easing]);
  return v;
}

/** Animates 0 -> 1 once on mount. */
export function useEnter(delay = 0, kind: 'spring' | 'timing' = 'spring'): Animated.Value {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const a = kind === 'spring'
      ? Animated.spring(v, { toValue: 1, delay, damping: 16, stiffness: 170, mass: 0.9, useNativeDriver: ND })
      : Animated.timing(v, { toValue: 1, delay, duration: 380, easing: Easing.out(Easing.cubic), useNativeDriver: ND });
    a.start();
    return () => a.stop();
  }, [v, delay, kind]);
  return v;
}

/** Fades and slides its children in when it mounts (give it a `key` to replay). */
export function FadeIn({ children, delay = 0, y = 16, scale, style }: {
  children: React.ReactNode; delay?: number; y?: number; scale?: number; style?: StyleProp<ViewStyle>;
}) {
  const v = useEnter(delay);
  return (
    <Animated.View
      style={[
        {
          opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }),
          transform: [
            { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [y, 0] }) },
            { scale: v.interpolate({ inputRange: [0, 1], outputRange: [scale ?? 1, 1] }) },
          ],
        },
        style,
      ]}
    >
      {children}
    </Animated.View>
  );
}

const APressable = Animated.createAnimatedComponent(Pressable);

/** Pressable that springs down a little when pressed, with an optional sound. */
export function Pressy({
  children, onPress, disabled, style, sound = 'tap', scaleTo = 0.95, accessibilityLabel, accessibilityState, accessibilityRole = 'button',
}: {
  children: React.ReactNode; onPress?: () => void; disabled?: boolean; style?: StyleProp<ViewStyle>;
  sound?: SoundName | null; scaleTo?: number; accessibilityLabel?: string;
  accessibilityState?: { selected?: boolean; disabled?: boolean; busy?: boolean }; accessibilityRole?: 'button';
}) {
  const [v] = useState(() => new Animated.Value(1));
  const to = (x: number) => Animated.spring(v, { toValue: x, damping: 14, stiffness: 320, mass: 0.6, useNativeDriver: ND }).start();
  return (
    <APressable
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={accessibilityState}
      disabled={disabled}
      onPressIn={() => to(scaleTo)}
      onPressOut={() => to(1)}
      onPress={() => {
        if (sound) play(sound);
        onPress?.();
      }}
      style={[style, { transform: [{ scale: v }] }]}
    >
      {children}
    </APressable>
  );
}

// ---- controls -------------------------------------------------------------------------------

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

type Kind = 'primary' | 'secondary' | 'danger' | 'ghost';

/** Big primary buttons glow, and `pulse` makes the glow breathe (for "Accept", "Find match"...). */
export function Button({
  title, onPress, kind = 'primary', disabled, busy, style, big, pulse, sound,
}: {
  title: string; onPress: () => void; kind?: Kind; disabled?: boolean; busy?: boolean;
  style?: StyleProp<ViewStyle>; big?: boolean; pulse?: boolean; sound?: SoundName | null;
}) {
  const off = disabled || busy;
  const color = kind === 'danger' ? C.danger : C.mint;
  const solid = kind === 'primary' || kind === 'danger';
  const fg = kind === 'primary' ? '#03241C' : kind === 'danger' ? '#2A0710' : C.text;
  const breathe = useLoop(1300, true);
  const id = React.useId().replace(/:/g, '');
  return (
    <Pressy
      onPress={onPress}
      disabled={off}
      sound={sound === undefined ? (solid ? 'select' : 'tap') : sound}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      style={[{ opacity: off ? 0.45 : 1 }, style]}
    >
      {solid && !off ? (
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { borderRadius: 16 },
            glow(color, big ? 26 : 16),
            { opacity: pulse ? breathe.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }) : 0.6 },
          ]}
        />
      ) : null}
      <View
        style={{
          borderRadius: 16, overflow: 'hidden', paddingVertical: big ? 18 : 13, paddingHorizontal: 18,
          alignItems: 'center', justifyContent: 'center',
          backgroundColor: solid ? color : kind === 'secondary' ? C.cardHi : 'transparent',
          borderWidth: solid ? 0 : 1, borderColor: kind === 'secondary' ? C.borderHi : C.border,
        }}
      >
        {solid ? (
          <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none">
            <Defs>
              <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.32" />
                <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity="0" />
                <Stop offset="1" stopColor="#000000" stopOpacity="0.15" />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill={`url(#${id})`} />
          </Svg>
        ) : null}
        {busy ? (
          <ActivityIndicator color={fg} />
        ) : (
          <Text style={{ color: fg, fontWeight: '900', fontSize: big ? 17 : 14, letterSpacing: big ? 2 : 0.6, textTransform: big ? 'uppercase' : 'none' }}>
            {title}
          </Text>
        )}
      </View>
    </Pressy>
  );
}

export function Chip({
  label, active, onPress, style, icon, color = C.mint,
}: {
  label: string; active?: boolean; onPress?: () => void; style?: StyleProp<ViewStyle>;
  icon?: ImageSourcePropType; color?: string;
}) {
  return (
    <Pressy
      onPress={onPress}
      sound={active ? 'tap' : 'select'}
      accessibilityState={{ selected: !!active }}
      style={[
        {
          flexDirection: 'row', alignItems: 'center', gap: 7,
          paddingVertical: 9, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1,
          borderColor: active ? color : C.border, backgroundColor: active ? `${color}22` : C.cardHi,
        },
        active ? glow(color, 12, '55') : null,
        style,
      ]}
    >
      {icon ? <Icon source={icon} size={18} color={active ? color : C.muted} /> : null}
      <Text style={{ color: active ? color : C.text, fontWeight: '800', fontSize: 13 }}>{label}</Text>
    </Pressy>
  );
}

export function Dot({ on, label }: { on: boolean; label: string }) {
  const v = useLoop(1400, true);
  return (
    <View style={[s.row, { gap: 6 }]}>
      <Animated.View
        style={[
          { width: 8, height: 8, borderRadius: 4, backgroundColor: on ? C.mint : C.danger },
          on ? glow(C.mint, 8, 'cc') : null,
          { opacity: on ? v.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }) : 1 },
        ]}
      />
      <Text style={s.muted}>{label}</Text>
    </View>
  );
}

/** Square image with a placeholder when there is no picture (or it fails to load). */
export function Thumb({ uri, size = 44, style, dim, round }: {
  uri: string | null; size?: number; style?: StyleProp<ViewStyle>; dim?: boolean; round?: boolean;
}) {
  const [failed, setFailed] = React.useState(false);
  const box = { width: size, height: size, borderRadius: round ? size / 2 : size * 0.22, backgroundColor: C.cardHi, overflow: 'hidden' as const };
  return (
    <View style={[box, style]}>
      {uri && !failed ? (
        <Image source={{ uri }} style={{ width: size, height: size, opacity: dim ? 0.4 : 1 }} onError={() => setFailed(true)} />
      ) : null}
    </View>
  );
}

/** Circular progress ring (0..1), drawn with SVG. */
export function Ring({
  size, stroke = 8, progress, color = C.mint, track = 'rgba(255,255,255,0.08)', children,
}: { size: number; stroke?: number; progress: number; color?: string; track?: string; children?: React.ReactNode }) {
  const r = (size - stroke) / 2;
  const len = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, progress));
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        <Circle
          cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={`${len} ${len}`} strokeDashoffset={len * (1 - p)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      {children}
    </View>
  );
}

/** A glowing arc that spins forever (the "searching" ring). */
export function SpinArc({ size, stroke = 4, color = C.mint, ms = 1600 }: { size: number; stroke?: number; color?: string; ms?: number }) {
  const v = useLoop(ms, false, Easing.linear);
  const r = (size - stroke) / 2;
  const len = 2 * Math.PI * r;
  const id = React.useId().replace(/:/g, '');
  return (
    <Animated.View
      pointerEvents="none"
      style={{ position: 'absolute', width: size, height: size, transform: [{ rotate: v.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }}
    >
      <Svg width={size} height={size}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={color} stopOpacity="1" />
            <Stop offset="1" stopColor={color} stopOpacity="0" />
          </LinearGradient>
        </Defs>
        <Circle
          cx={size / 2} cy={size / 2} r={r} stroke={`url(#${id})`} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={`${len * 0.35} ${len}`}
        />
      </Svg>
    </Animated.View>
  );
}

/** Expanding, fading circles behind something important. */
export function Ripples({ size, color = C.mint, count = 2, ms = 2200 }: { size: number; color?: string; count?: number; ms?: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <Ripple key={i} size={size} color={color} ms={ms} delay={(ms / count) * i} />
      ))}
    </>
  );
}

function Ripple({ size, color, ms, delay }: { size: number; color: string; ms: number; delay: number }) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(delay),
        Animated.timing(v, { toValue: 1, duration: ms, easing: Easing.out(Easing.quad), useNativeDriver: ND }),
        Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: ND }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [v, ms, delay]);
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute', width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: color,
        opacity: v.interpolate({ inputRange: [0, 0.1, 1], outputRange: [0, 0.6, 0] }),
        transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1.4] }) }],
      }}
    />
  );
}

export function ErrorText({ text, style }: { text: string | null; style?: StyleProp<TextStyle> }) {
  useEffect(() => {
    if (text) play('error');
  }, [text]);
  if (!text) return null;
  return (
    <FadeIn y={6} key={text}>
      <Text style={[{ color: C.danger, fontSize: 13, fontWeight: '700' }, style]}>{text}</Text>
    </FadeIn>
  );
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
