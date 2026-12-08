# League Remote

Control the League of Legends client on your PC from your phone: queue, invite friends, accept, ban/pick (incl. ARAM: Mayhem cards, bench, rerolls, trades), skins and chromas, spells, runes (switch pages, Riot recommended pages, or build your own), and see your end-of-game results.

```
League client  <-- local API -->  connector (your PC)  <-- wss -->  relay (server)  <-- wss -->  phone
```

| Folder | What | Status |
|---|---|---|
| `connector/` | Runs on the PC. Talks to the League client, runs only whitelisted commands, sends trimmed state. | Phase 1 + 2 done |
| `relay/` | Server both sides connect out to. Pairing codes, device tokens, routing. | Phase 2 done (runs locally; not deployed yet) |
| `shared/` | Message format used by both. | |
| `mobile/` | Phone app "Lobby Remote" (Expo / React Native): pair, queue, accept, ban/pick, spells, runes. | Phase 3 done (runs as a home-screen web app) |

## Quick start (Windows, nothing to install)
Each player runs this on **their own PC**, logged into **their own** League account. The phone controls
whichever PC it pairs with, so never give your link and password to someone else.

1. Download `LobbyRemote-windows.zip` from the [latest release](../../releases/latest). Right-click it,
   choose **Extract All**, then open the extracted folder. Node.js is inside the zip, so there is nothing to install.
2. Start League and log in.
3. Double-click **`start.bat`**.
   - If Windows says "Windows protected your PC", click **More info**, then **Run anyway**.
   - The first time, it asks you to choose a password (6-32 letters/numbers). It remembers it after that.
   - If the firewall asks about Node.js, tick **Private networks** and click **Allow**.
   - It puts a **Lobby Remote** shortcut on your desktop for next time.
4. A page with a big **QR code** opens on your PC (the same QR code is also in the black window).
   Put your phone on the **same Wi-Fi** as your PC and scan it with the phone camera.
   - **iPhone:** it opens in **Safari**. Tap Share, then **Add to Home Screen**. Open **Lobby Remote**
     from the home screen and enter your password.
   - **Android:** in Chrome, tap the menu, then **Add to Home screen** (or **Install app**).
5. Keep the black window open while you play. Close it to stop.

From then on, double-click **Lobby Remote** on your desktop and open the app on your phone. It reconnects by itself.
Forgot the password? It is shown in the black window each time it starts. To pick a new one, double-click
`change-password.bat` (then enter the new one on your phone).

Modes: Ranked Solo/Duo, Ranked Flex, Normal Draft, Quickplay, ARAM, ARAM: Mayhem.

**Sounds:** the app plays sounds for match found, your turn, lock in and bans. On iPhone, tap the screen once
after opening the app (Safari only allows sound after a tap), and make sure the ring/silent switch is not on silent.
Turn them off under the gear icon.

**Not working?** Check that the phone is on the same Wi-Fi (not mobile data), that you allowed Node.js through
the firewall, and that the black window shows "League client found". If port 8787 is taken by another program,
run `set LR_PORT=8788` and then `start.bat` from a command prompt in the folder. The helper's log is in
`%APPDATA%\league-remote\helper.log`.

## Setup (developers)
Node 24+. From this folder:

```powershell
npm install
npm test
```

## Use the phone app (phone and PC on the same Wi-Fi)
The relay also serves the app as a web page, so nothing gets installed from a store and no Apple or
Expo account is needed.

1. Build the app once (again after changing it): `cd mobile`, `npm install`, `npm run build:web`
2. Relay: `npm start -w relay` (port 8787). Allow Node.js through the Windows firewall if asked (private network).
3. Connector (League open): `node connector/src/cli.ts serve --relay ws://localhost:8787/ws --password <word>`
   It prints the link for the phone (like `http://192.168.1.6:8787/`). The password (6-32 letters/digits) is
   remembered, so next time `--password` can be left out; `--password off` goes back to one-time codes.
4. iPhone: open the link in **Safari**, tap Share -> **Add to Home Screen**, then open **Lobby Remote** from
   the home screen and enter the password. (Pair inside the home-screen app: it keeps its own storage, separate
   from Safari.) Next time it reconnects by itself.

Limits of the web app: no vibration on "match found" on iPhone, and it reconnects when the phone is unlocked.
Plain `ws://` / `http://` only works on a home network; away from home the relay must be deployed behind https.

For development, `cd mobile; npx expo start` runs the app with live reload (press `w` for the browser).
A native iPhone build via GitHub Actions + TestFlight is prepared in `.github/workflows/ios-testflight.yml`
(needs a paid Apple developer account; not used right now).

App checks: `cd mobile`, then `npm test`, `npx tsc --noEmit`, `npx expo lint`.

### Working on the app without a game
`node connector/scripts/demo-client.ts` is a pretend League client. It prints a `LEAGUE_LOCKFILE=...` line;
start `serve` with that variable set and it talks to the pretend client instead of the real one. Type
`lobby`, `search`, `ready`, `champ`, `pick`, `game` or `none` into the demo window to change the phase.

## Try phase 2 without the app (3 terminals, all in `D:\Projects\league-remote`)
1. Relay: `npm start -w relay` (listens on port 8787)
2. Connector (League open): `node connector/src/cli.ts serve --relay ws://localhost:8787/ws`
   It prints a pairing code like `S7AB-6EU2` (valid 5 minutes, works once). Type `code` for a new one.
3. Phone stand-in: `node relay/scripts/phone-sim.ts --relay ws://localhost:8787/ws --pair S7AB-6EU2`
   Then type `state`, `queue draft`, `roles support bot`, `runes`, `leave` ... (`quit` to exit).
   Next time it reconnects without `--pair`, using its saved token.

In the connector window, `devices` lists paired phones and `revoke <id>` removes one.

## Security model
- Neither side opens a port: both connect out to the relay.
- Pairing codes: 8 characters (~40 bits), one use, 5 minutes; wrong guesses limited to 5 per IP per 10 minutes.
- Or a fixed password set on the PC (`serve --password`): reusable, so it is only as strong as the word chosen.
  Fine on a home network; use a long one (or one-time codes) if the relay is ever reachable from the internet.
- PCs and phones get random 256-bit tokens; the relay stores only their SHA-256 hashes.
- A phone only reaches its own PC; the relay checks every routed message.
- The PC runs only the actions in `connector/src/commands.ts` (no raw client API calls), each checked for phase and turn.
- The phone only ever receives trimmed views (`connector/src/views.ts`). Raw client data stays on the PC:
  it contains chat login tokens and player ids. A test plants fake secrets and checks none reach the phone.
- The relay URL must be `wss://` (plain `ws://` only to localhost); messages over 64 KB are refused;
  phones are limited to 10 commands per second.
