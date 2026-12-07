// React glue: owns the RelayClient, keeps AppState up to date, exposes commands.

import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import { RelayClient } from './relayClient.ts';
import { initialState, reduce, normalizeRelayUrl, type AppState } from './logic.ts';
import { storage } from './storage.ts';

export interface Remote {
  state: AppState;
  loaded: boolean;
  /** This phone holds a device token for a PC. */
  paired: boolean;
  relayUrl: string;
  pair: (relayUrl: string, code: string) => Promise<void>;
  unpair: () => Promise<void>;
  /** Runs a connector command; rejects with the PC's error text. */
  run: <T = unknown>(command: Record<string, unknown>) => Promise<T>;
}

const deviceName = () => {
  if (Platform.OS !== 'web') return `Phone (${Platform.OS})`;
  const ua = globalThis.navigator?.userAgent ?? '';
  return /iPhone/.test(ua) ? 'iPhone (web)' : /Android/.test(ua) ? 'Android (web)' : 'Browser';
};

/**
 * When the app is opened as a web page served by the relay itself, the relay address is this
 * page's own address. Checked with /health so a page served by something else isn't mistaken for it.
 */
async function relayServingThisPage(): Promise<string | null> {
  if (Platform.OS !== 'web') return null;
  const loc = globalThis.location;
  if (!loc || (loc.protocol !== 'http:' && loc.protocol !== 'https:')) return null;
  try {
    const res = await fetch('/health', { cache: 'no-store' });
    const body = res.ok ? ((await res.json()) as { ok?: unknown }) : null;
    if (body?.ok !== true) return null;
  } catch {
    return null;
  }
  return `${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.host}/ws`;
}

export function useRemote(): Remote {
  const [state, dispatch] = useReducer(reduce, initialState);
  const [loaded, setLoaded] = useState(false);
  const [relayUrl, setRelayUrl] = useState('');
  const [paired, setPaired] = useState(false);
  const client = useRef<RelayClient | null>(null);

  const start = useCallback((url: string, token: string | null) => {
    client.current?.close();
    const c = new RelayClient({
      url,
      token,
      deviceName: deviceName(),
      onStatus: (status) => dispatch({ type: 'status', status }),
      onToken: (t) => {
        void storage.setToken(t);
        setPaired(!!t);
        if (!t) dispatch({ type: 'reset' });
      },
      onMessage: (m) => {
        if (m.t === 'connector') dispatch({ type: 'pcOnline', online: m.online === true });
        else if (m.t === 'snapshot') dispatch({ type: 'snapshot', data: (m.data ?? {}) as Record<string, unknown> });
        else if (m.t === 'event') {
          dispatch({ type: 'event', name: String(m.name), data: m.data });
          if (m.name === 'phase' && m.data === 'ReadyCheck') {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
          }
        }
      },
    });
    client.current = c;
    return c;
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [url, token] = await Promise.all([storage.getRelayUrl(), storage.getToken()]);
      const guess = url ? null : await relayServingThisPage();
      if (cancelled) return;
      setRelayUrl(url ?? guess ?? '');
      setPaired(!!(url && token));
      setLoaded(true);
      if (url && token) start(url, token).connect();
    })();
    return () => {
      cancelled = true;
      client.current?.close();
    };
  }, [start]);

  const pair = useCallback(
    async (rawUrl: string, code: string) => {
      const url = normalizeRelayUrl(rawUrl);
      await storage.setRelayUrl(url);
      setRelayUrl(url);
      await start(url, null).pair(code);
    },
    [start],
  );

  const unpair = useCallback(async () => {
    client.current?.close();
    client.current = null;
    await storage.setToken(null);
    setPaired(false);
    dispatch({ type: 'reset' });
  }, []);

  const run = useCallback(<T,>(command: Record<string, unknown>) => {
    const c = client.current;
    if (!c) return Promise.reject(new Error('Not connected'));
    return c.command<T>(command);
  }, []);

  return { state, loaded, paired, relayUrl, pair, unpair, run };
}
