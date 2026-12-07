# Lobby Remote (phone app)

Expo / React Native app for League Remote. One screen per client phase: pair, home (pick a queue and
roles), lobby, finding a match, match found, champ select (bans, picks, spells, runes).

- `App.tsx` — chooses the pair screen or the main screen
- `src/logic.ts` — pure state and helpers (tested with plain Node)
- `src/relayClient.ts` — the connection to the relay (pairing, token login, reconnects, commands)
- `src/useRemote.ts` — React glue; `src/storage.ts` — token in the keychain (localStorage on web)
- `src/screens/` — the screens; `src/ui.tsx` — colours and small components
- `metro.config.js` — lets the app import `../shared/protocol.ts`

```powershell
npm install
npx expo start      # scan the QR code with Expo Go, or press w for web
npm test            # logic + RelayClient against a real local relay
npx tsc --noEmit
npx expo lint
```

See the main README for running the relay and connector.
