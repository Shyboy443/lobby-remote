// Where the phone keeps its relay address and device token.
// Native: the OS keychain/keystore via expo-secure-store. Web (preview only): localStorage,
// because SecureStore has no web support.

import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

const KEY_TOKEN = 'lr.deviceToken';
const KEY_RELAY = 'lr.relayUrl';

const web = Platform.OS === 'web';

async function get(key: string): Promise<string | null> {
  if (web) return globalThis.localStorage?.getItem(key) ?? null;
  return SecureStore.getItemAsync(key);
}

async function set(key: string, value: string | null): Promise<void> {
  if (web) {
    if (value === null) globalThis.localStorage?.removeItem(key);
    else globalThis.localStorage?.setItem(key, value);
    return;
  }
  if (value === null) await SecureStore.deleteItemAsync(key);
  else await SecureStore.setItemAsync(key, value);
}

export const storage = {
  getToken: () => get(KEY_TOKEN),
  setToken: (t: string | null) => set(KEY_TOKEN, t),
  getRelayUrl: () => get(KEY_RELAY),
  setRelayUrl: (u: string) => set(KEY_RELAY, u),
};
