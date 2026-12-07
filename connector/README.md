# League Remote — desktop connector

Talks to the League client running on this PC through its local API (the "LCU API"),
so that later a phone app can queue, accept, pick/ban and set runes remotely.

Phase 1 = the connector alone, driven from a command line.

## Layout
- `src/discovery.ts` — finds the running client (lockfile, Riot install metadata, or the process command line)
- `src/lcu.ts` — REST calls + WebSocket events, only ever to 127.0.0.1
- `src/connector.ts` — waits for the client, subscribes to events, reconnects when it restarts
- `src/commands.ts` — **the whitelist**: the only actions allowed, each checked (phase, turn, pickable champions)
- `src/gamedata.ts` / `src/champselect.ts` — champion/spell names, champ-select turn logic
- `src/cli.ts` — command line for manual testing
- `src/relay-link.ts` — the link to the relay for paired phones (`serve`)
- `scripts/demo-client.ts` — a pretend client for working on the phone app without a game
- `test/` — tests against a fake client (`npm test`)

## Setup
Node 24 or later (it runs the `.ts` files directly).

```powershell
cd D:\Projects\league-remote\connector
npm install
npm test
```

## Try it with the real client
Start League and log in, then in a terminal in this folder:

```powershell
node src/cli.ts watch
```
Leave that running (it prints phase changes, ready checks, champ select timers). In a second terminal:

```powershell
node src/cli.ts status
node src/cli.ts queue draft jungle mid
node src/cli.ts search
node src/cli.ts accept
node src/cli.ts ban yasuo
node src/cli.ts hover wukong
node src/cli.ts lock
node src/cli.ts spells flash smite
node src/cli.ts runes
node src/cli.ts runes "Deathfire Touch"
```
`pick <champion>` hovers and locks in one step. `cancel` stops matchmaking, `leave` leaves the lobby.

To link this PC to a relay so a phone can control it: `node src/cli.ts serve --relay <wss url>`
(see the README one folder up). The PC's relay identity is saved in `%APPDATA%\league-remote\connector.json`.
Try a normal Draft game before Ranked.

The install folder is read from Riot's own settings (on this PC: `D:\Riot Games\League of Legends`).
If the client isn't found, set it by hand: `$env:LEAGUE_PATH = "D:\Riot Games\League of Legends"`.

### Champ select without other players (use with care)
`node scripts/live-custom-test.ts [champion]` makes a private, password-protected custom game with only you,
opens champ select, hovers, sets spells and a rune page, then cancels. **Cancelling does not reliably stop the
game on the current client: a solo custom game can still launch**, and after closing it the client sits in
"Reconnect" for about 3 minutes until Riot's server ends it. `--lock` always launches it.

### Client rules found live
- Several spells share a name ("Flash" exists per mode); names are matched within the current game mode.
- The client answers OK but silently ignores spells that break position rules: **a jungler must keep Smite**.
  `setSpells` refuses that up front and reads the spells back, so it never reports a change that didn't happen.

## Checked against the live client (2026-12-07)
Status, rune pages, lobby + roles, queue start/cancel, live events, champ select state, hover, rune switch and
lock-in all worked. Not yet tested live: accepting a real match (needs a real queue pop) and banning (needs a
draft with other players).

## Notes
- The LCU API is unofficial; Riot can change it in a patch. Endpoints used are listed in `commands.ts`.
- TLS checks are off for the client's self-signed certificate. That's acceptable only because the host is
  hard-wired to 127.0.0.1.
- Nothing here automates gameplay; every action is one you'd click yourself in the client.
