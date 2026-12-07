// Messages between the desktop connector, the relay and paired phones.
// Every message is one JSON object with a "t" (type) field.
//
// Connector  -> relay : hello{role:'connector', token?}, pairCode, event, snapshot, result, devices, revoke
// Relay -> connector  : welcome{connectorId, token?}, pairCode{code, expiresAt}, cmd{id, from, command},
//                       phoneJoined{deviceId}, paired{deviceId, name}, devices{list}, error{code, message}
// Phone      -> relay : hello{role:'phone', token} | pair{code, name}, cmd{id, command}
// Relay -> phone      : welcome{deviceId, connectorOnline} | paired{deviceId, token, connectorOnline},
//                       connector{online}, event{name, data}, snapshot{data}, result{id, ok, data|error},
//                       error{code, message}
//
// The relay never interprets "command" or event data: the connector checks every
// command against its whitelist (connector/src/commands.ts) and only ever sends
// summarised views of the client's state, never raw client data.

export const PROTOCOL_VERSION = 1;

/** Largest message either side accepts, in bytes. */
export const MAX_MESSAGE_BYTES = 64 * 1024;

/** Pairing codes: no 0/O, 1/I/L. Shown as XXXX-XXXX. */
export const PAIR_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const PAIR_CODE_LENGTH = 8;

export type Msg = { t: string; [k: string]: unknown };

export function parseMsg(raw: unknown): Msg | null {
  let v: unknown;
  try {
    v = JSON.parse(String(raw));
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const t = (v as Record<string, unknown>).t;
  if (typeof t !== 'string' || t.length > 32) return null;
  return v as Msg;
}

export function normalizePairCode(code: string): string {
  return code.toUpperCase().replace(/[\s-]/g, '');
}

export function formatPairCode(code: string): string {
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

/** Names of the events a connector sends to phones. */
export const EVENT_NAMES = ['client', 'phase', 'lobby', 'search', 'readyCheck', 'champSelect'] as const;
export type EventName = (typeof EVENT_NAMES)[number];
