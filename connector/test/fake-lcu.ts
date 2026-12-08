// A small stand-in for the League client's local API, for tests.
// Plain http/ws on 127.0.0.1 (the lockfile's protocol field says "http").

import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer, WebSocket } from 'ws';
import type { Credentials } from '../src/discovery.ts';
import type { ChampSelectSession } from '../src/champselect.ts';

export interface RecordedRequest {
  method: string;
  path: string;
  body: unknown;
}

export const CHAMPIONS = [
  { id: -1, name: 'None', alias: 'None' },
  { id: 62, name: 'Wukong', alias: 'MonkeyKing' },
  { id: 64, name: 'Lee Sin', alias: 'LeeSin' },
  { id: 157, name: 'Yasuo', alias: 'Yasuo' },
  { id: 777, name: 'Yone', alias: 'Yone' },
  { id: 412, name: 'Thresh', alias: 'Thresh' },
  { id: 121, name: "Kha'Zix", alias: 'Khazix' },
  { id: 99, name: 'Lux', alias: 'Lux' },
  { id: 37, name: 'Sona', alias: 'Sona' },
  { id: 254, name: 'Vi', alias: 'Vi' },
  { id: 40, name: 'Janna', alias: 'Janna' },
  { id: 34, name: 'Anivia', alias: 'Anivia' },
];

// Shaped like the live client: one name can appear several times for different modes.
export const SPELLS = [
  { id: 4, name: 'Flash', gameModes: ['CLASSIC', 'ARAM', 'SWIFTPLAY'], iconPath: '/lol-game-data/assets/DATA/Spells/Icons2D/Summoner_flash.png' },
  { id: 14, name: 'Ignite', gameModes: ['CLASSIC', 'ARAM', 'SWIFTPLAY'] },
  { id: 11, name: 'Smite', gameModes: ['CLASSIC', 'SWIFTPLAY'] },
  { id: 12, name: 'Teleport', gameModes: ['CLASSIC'] },
  { id: 74, name: 'Flash', gameModes: ['JADE'] },
  { id: 711, name: 'Smite', gameModes: ['JADE'] },
  { id: 2202, name: 'Flash', gameModes: ['CHERRY'] },
  { id: 2203, name: 'Flash', gameModes: [] },
  { id: 4294967295, name: 'Primal Smite', gameModes: [] },
];

// Rune trees shaped like /lol-perks/v1/styles (ids from the live client, 2026-12-08; trimmed to 3 paths).
const SHARDS = [
  { type: 'kStatMod', perks: [5008, 5005, 5007] },
  { type: 'kStatMod', perks: [5008, 5010, 5001] },
  { type: 'kStatMod', perks: [5011, 5013, 5001] },
];
export const RUNE_STYLES = [
  { id: 8000, name: 'Precision', iconPath: '/lol-game-data/assets/v1/perk-images/Styles/7201_Precision.png', allowedSubStyles: [8100, 8200],
    slots: [{ type: 'kKeyStone', perks: [8005, 8008, 8021, 8010] }, { type: 'kMixedRegularSplashable', perks: [9101, 9111, 8009] },
      { type: 'kMixedRegularSplashable', perks: [9104, 9105, 9103] }, { type: 'kMixedRegularSplashable', perks: [8014, 8017, 8299] }, ...SHARDS] },
  { id: 8100, name: 'Domination', iconPath: '/lol-game-data/assets/v1/perk-images/Styles/7200_Domination.png', allowedSubStyles: [8000, 8200],
    slots: [{ type: 'kKeyStone', perks: [8112, 8128, 9923] }, { type: 'kMixedRegularSplashable', perks: [8126, 8139, 8143] },
      { type: 'kMixedRegularSplashable', perks: [8137, 8140, 8141] }, { type: 'kMixedRegularSplashable', perks: [8135, 8105, 8106] }, ...SHARDS] },
  { id: 8200, name: 'Sorcery', iconPath: '/lol-game-data/assets/v1/perk-images/Styles/7202_Sorcery.png', allowedSubStyles: [8000, 8100],
    slots: [{ type: 'kKeyStone', perks: [8214, 8229, 8230] }, { type: 'kMixedRegularSplashable', perks: [8224, 8226, 8275] },
      { type: 'kMixedRegularSplashable', perks: [8210, 8234, 8233] }, { type: 'kMixedRegularSplashable', perks: [8237, 8232, 8236] }, ...SHARDS] },
];
const PERK_NAMES: Record<number, string> = {
  8005: 'Press the Attack', 8008: 'Lethal Tempo', 8021: 'Fleet Footwork', 8010: 'Conqueror', 9101: 'Absorb Life', 9111: 'Triumph', 8009: 'Presence of Mind',
  9104: 'Legend: Alacrity', 9105: 'Legend: Haste', 9103: 'Legend: Bloodline', 8014: 'Coup de Grace', 8017: 'Cut Down', 8299: 'Last Stand',
  8112: 'Electrocute', 8128: 'Dark Harvest', 9923: 'Hail of Blades', 8126: 'Cheap Shot', 8139: 'Taste of Blood', 8143: 'Sudden Impact',
  8137: 'Sixth Sense', 8140: 'Grisly Mementos', 8141: 'Deep Ward', 8135: 'Treasure Hunter', 8105: 'Relentless Hunter', 8106: 'Ultimate Hunter',
  8214: 'Summon Aery', 8229: 'Arcane Comet', 8230: 'Phase Rush', 8224: 'Axiom Arcanist', 8226: 'Manaflow Band', 8275: 'Nimbus Cloak',
  8210: 'Transcendence', 8234: 'Celerity', 8233: 'Absolute Focus', 8237: 'Scorch', 8232: 'Waterwalking', 8236: 'Gathering Storm',
  5008: 'Adaptive Force', 5005: 'Attack Speed', 5007: 'Ability Haste', 5010: 'Move Speed', 5001: 'Health Scaling', 5011: 'Health', 5013: 'Tenacity',
};
const PERK_ICONS: Record<number, string> = {'8005': '/lol-game-data/assets/v1/perk-images/Styles/Precision/PressTheAttack/PressTheAttack.png','8008': '/lol-game-data/assets/v1/perk-images/Styles/Precision/LethalTempo/LethalTempoTemp.png','8021': '/lol-game-data/assets/v1/perk-images/Styles/Precision/FleetFootwork/FleetFootwork.png','8010': '/lol-game-data/assets/v1/perk-images/Styles/Precision/Conqueror/Conqueror.png','9101': '/lol-game-data/assets/v1/perk-images/Styles/Precision/AbsorbLife/AbsorbLife.png','9111': '/lol-game-data/assets/v1/perk-images/Styles/Precision/Triumph.png','8009': '/lol-game-data/assets/v1/perk-images/Styles/Precision/PresenceOfMind/PresenceOfMind.png','9104': '/lol-game-data/assets/v1/perk-images/Styles/Precision/LegendAlacrity/LegendAlacrity.png','9105': '/lol-game-data/assets/v1/perk-images/Styles/Precision/LegendHaste/LegendHaste.png','9103': '/lol-game-data/assets/v1/perk-images/Styles/Precision/LegendBloodline/LegendBloodline.png','8014': '/lol-game-data/assets/v1/perk-images/Styles/Precision/CoupDeGrace/CoupDeGrace.png','8017': '/lol-game-data/assets/v1/perk-images/Styles/Precision/CutDown/CutDown.png','8299': '/lol-game-data/assets/v1/perk-images/Styles/Sorcery/LastStand/LastStand.png','8112': '/lol-game-data/assets/v1/perk-images/Styles/Domination/Electrocute/Electrocute.png','8128': '/lol-game-data/assets/v1/perk-images/Styles/Domination/DarkHarvest/DarkHarvest.png','9923': '/lol-game-data/assets/v1/perk-images/Styles/Domination/HailOfBlades/HailOfBlades.png','8126': '/lol-game-data/assets/v1/perk-images/Styles/Domination/CheapShot/CheapShot.png','8139': '/lol-game-data/assets/v1/perk-images/Styles/Domination/TasteOfBlood/GreenTerror_TasteOfBlood.png','8143': '/lol-game-data/assets/v1/perk-images/Styles/Domination/SuddenImpact/SuddenImpact.png','8137': '/lol-game-data/assets/v1/perk-images/Styles/Domination/SixthSense/SixthSense.png','8140': '/lol-game-data/assets/v1/perk-images/Styles/Domination/GrislyMementos/GrislyMementos.png','8141': '/lol-game-data/assets/v1/perk-images/Styles/Domination/DeepWard/DeepWard.png','8135': '/lol-game-data/assets/v1/perk-images/Styles/Domination/TreasureHunter/TreasureHunter.png','8105': '/lol-game-data/assets/v1/perk-images/Styles/Domination/RelentlessHunter/RelentlessHunter.png','8106': '/lol-game-data/assets/v1/perk-images/Styles/Domination/UltimateHunter/UltimateHunter.png','8214': '/lol-game-data/assets/v1/perk-images/Styles/Sorcery/SummonAery/SummonAery.png','8229': '/lol-game-data/assets/v1/perk-images/Styles/Sorcery/ArcaneComet/ArcaneComet.png','8230': '/lol-game-data/assets/v1/perk-images/Styles/Sorcery/PhaseRush/StormraidersSurgeRuneIcon2.png','8224': '/lol-game-data/assets/v1/perk-images/Styles/Sorcery/NullifyingOrb/Axiom_Arcanist.png','8226': '/lol-game-data/assets/v1/perk-images/Styles/Sorcery/ManaflowBand/ManaflowBand.png','8275': '/lol-game-data/assets/v1/perk-images/Styles/Sorcery/NimbusCloak/6361.png','8210': '/lol-game-data/assets/v1/perk-images/Styles/Sorcery/Transcendence/Transcendence.png','8234': '/lol-game-data/assets/v1/perk-images/Styles/Sorcery/Celerity/CelerityTemp.png','8233': '/lol-game-data/assets/v1/perk-images/Styles/Sorcery/AbsoluteFocus/AbsoluteFocus.png','8237': '/lol-game-data/assets/v1/perk-images/Styles/Sorcery/Scorch/Scorch.png','8232': '/lol-game-data/assets/v1/perk-images/Styles/Sorcery/Waterwalking/Waterwalking.png','8236': '/lol-game-data/assets/v1/perk-images/Styles/Sorcery/GatheringStorm/GatheringStorm.png','5008': '/lol-game-data/assets/v1/perk-images/StatMods/StatModsAdaptiveForceIcon.png','5005': '/lol-game-data/assets/v1/perk-images/StatMods/StatModsAttackSpeedIcon.png','5007': '/lol-game-data/assets/v1/perk-images/StatMods/StatModsCDRScalingIcon.png','5010': '/lol-game-data/assets/v1/perk-images/StatMods/StatModsMovementSpeedIcon.png','5001': '/lol-game-data/assets/v1/perk-images/StatMods/StatModsHealthPlusIcon.png','5011': '/lol-game-data/assets/v1/perk-images/StatMods/StatModsHealthScalingIcon.png','5013': '/lol-game-data/assets/v1/perk-images/StatMods/StatModsTenacityIcon.png'};
export const RUNE_PERKS = Object.entries(PERK_NAMES).map(([id, name]) => ({
  id: Number(id), name, iconPath: PERK_ICONS[Number(id)] ?? `/lol-game-data/assets/v1/perk-images/Styles/X/${name.replace(/\W/g, '')}.png`,
  shortDesc: `<b>${name}</b> does @f1@ things.<br>Really.`,
}));

export function champSelectSession(): ChampSelectSession {
  return {
    localPlayerCellId: 2,
    actions: [
      [
        { id: 1, actorCellId: 2, championId: 0, completed: false, isInProgress: true, type: 'ban' },
        { id: 2, actorCellId: 7, championId: 0, completed: false, isInProgress: true, type: 'ban' },
      ],
      [{ id: 10, actorCellId: 2, championId: 0, completed: false, isInProgress: false, type: 'pick' }],
    ],
    myTeam: [
      { cellId: 2, championId: 0, championPickIntent: 0, assignedPosition: 'jungle', gameName: 'Me' },
      { cellId: 3, championId: 412, assignedPosition: 'utility', gameName: 'Mate' },
    ],
    theirTeam: [{ cellId: 7, championId: 157, assignedPosition: 'middle' }],
    bans: { myTeamBans: [], theirTeamBans: [777] },
    timer: { phase: 'BAN_PICK', adjustedTimeLeftInPhase: 25_400 },
  };
}

/** ARAM: Mayhem style: champions are handed out, with a shared bench, rerolls and trades. */
export function aramSession(): ChampSelectSession {
  return {
    localPlayerCellId: 4,
    actions: [],
    myTeam: [
      { cellId: 0, championId: 99, gameName: 'Lulu and Pix' },
      { cellId: 1, championId: 37, gameName: 'Aspent' },
      { cellId: 2, championId: 64, gameName: 'Asura' },
      { cellId: 4, championId: 254, gameName: 'Me', selectedSkinId: 254000 },
    ],
    theirTeam: [],
    bans: { myTeamBans: [], theirTeamBans: [] },
    timer: { phase: 'BAN_PICK', adjustedTimeLeftInPhase: 45_000 },
    benchEnabled: true,
    benchChampions: [{ championId: 157 }, { championId: 412 }, { championId: 777 }],
    allowRerolling: true,
    rerollsRemaining: 1,
    trades: [
      { id: 31, cellId: 0, state: 'AVAILABLE' },
      { id: 32, cellId: 1, state: 'RECEIVED' },
      { id: 33, cellId: 2, state: 'BUSY' },
    ],
    allowSkinSelection: true,
  };
}

/** ARAM: Mayhem as seen live (2026-12-08): pick one of the offered cards, bench on top, simultaneous picks. */
export function mayhemSession(): ChampSelectSession {
  const s = aramSession();
  s.allowSubsetChampionPicks = true;
  s.allowRerolling = true;
  s.rerollsRemaining = 0;
  s.trades = [];
  s.myTeam = s.myTeam.map((p) => ({ ...p, championId: p.cellId === 4 ? 0 : p.championId, selectedSkinId: 0 }));
  s.actions = [[
    { id: 4, actorCellId: 4, championId: 0, completed: false, isInProgress: true, type: 'pick' },
    { id: 0, actorCellId: 0, championId: 99, completed: true, isInProgress: false, type: 'pick' },
  ]];
  return s;
}

/** Friends as /lol-chat/v1/friends sends them (trimmed; ids are what must stay on the PC). */
export function friendList(): Record<string, unknown>[] {
  const f = (name: string, summonerId: number, availability: string, gameStatus = 'outOfGame', product = 'league_of_legends') => ({
    gameName: name, gameTag: 'EUW', summonerId, puuid: `SECRET-PUUID-${name}`, pid: `SECRET-PID-${name}`,
    icon: 29, availability, product, lol: { gameStatus }, note: 'SECRET-NOTE',
  });
  return [
    f('Zed Main', 1001, 'offline', ''),
    f('Aspent', 1002, 'chat'),
    f('Busy Bee', 1003, 'chat', 'inGame'),
    f('Phone Guy', 1004, 'mobile', ''),
    f('Afk Andy', 1005, 'away'),
  ];
}

/** Shaped like /lol-end-of-game/v1/eog-stats-block (trimmed; the real one has much more, incl. puuids). */
export function eogBlock(win = true): Record<string, unknown> {
  const p = (name: string, championId: number, championName: string, k: number, d: number, a: number) => ({
    riotIdGameName: name, puuid: `SECRET-${name}`, summonerId: 123, championId, championName,
    stats: { CHAMPIONS_KILLED: k, NUM_DEATHS: d, ASSISTS: a, WIN: win ? 1 : 0, LOSE: win ? 0 : 1 },
  });
  return {
    gameId: 777, gameLength: 1234, gameMode: 'KIWI',
    localPlayer: {
      ...p('Me', 254, 'Vi', 12, 4, 9), puuid: 'SECRET-me',
      stats: { CHAMPIONS_KILLED: 12, NUM_DEATHS: 4, ASSISTS: 9, MINIONS_KILLED: 41, NEUTRAL_MINIONS_KILLED: 2, GOLD_EARNED: 14200, TOTAL_DAMAGE_DEALT_TO_CHAMPIONS: 38123, LEVEL: 18, WIN: win ? 1 : 0, LOSE: win ? 0 : 1 },
    },
    teams: [
      { isPlayerTeam: false, isWinningTeam: !win, players: [p('Enemy A', 157, 'Yasuo', 7, 10, 3), p('Enemy B', 777, 'Yone', 5, 8, 6)] },
      { isPlayerTeam: true, isWinningTeam: win, players: [p('Me', 254, 'Vi', 12, 4, 9), p('Aspent', 37, 'Sona', 3, 5, 25)] },
    ],
  };
}

export class FakeLcu {
  readonly password = 'test-password';
  readonly requests: RecordedRequest[] = [];
  phase = 'None';
  gameMode = 'CLASSIC';
  lobby: Record<string, unknown> | null = null;
  readyCheck: Record<string, unknown> | null = null;
  session: ChampSelectSession | null = null;
  eog: Record<string, unknown> | null = null;
  /** Mayhem cards (GET subset-champion-list answers 404 while this is empty). */
  subset: number[] = [];
  friends = friendList();
  invitations: { toSummonerId: number; state: string }[] = [];
  pickable = [62, 64, 157, 412, 121];
  bannable = [62, 64, 157, 777, 412, 121];
  pages: Record<string, any>[] = [
    { id: 101, name: 'Deathfire Touch', isEditable: true, current: true, primaryStyleId: 8200, subStyleId: 8300 },
    { id: 102, name: 'Blitz: Hextech Opener', isEditable: true, current: false, primaryStyleId: 8300, subStyleId: 8000 },
    { id: 103, name: 'Blitz: Conqueror', isEditable: true, current: false, primaryStyleId: 8000, subStyleId: 8400 },
  ];
  selection: { spell1Id: number; spell2Id: number } | null = null;
  canAddCustomPage = false;
  mapId = 11;
  /** Make the fake ignore spell changes (accept the request, change nothing). */
  ignoreSpellChanges = false;
  /** Like the real client just after a lobby opens: the next role change is overwritten by saved roles. */
  overwriteNextRoles = false;

  private server: http.Server;
  private wss: WebSocketServer;
  private sockets = new Map<WebSocket, Set<string>>();
  port = 0;

  constructor() {
    this.server = http.createServer((req, res) => this.handle(req, res));
    this.wss = new WebSocketServer({ noServer: true });
    this.server.on('upgrade', (req, socket, head) => {
      if (req.headers.authorization !== this.auth) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.sockets.set(ws, new Set());
        ws.send(''); // the real client sends an empty frame first
        ws.on('message', (raw) => {
          const msg = JSON.parse(String(raw));
          if (msg[0] === 5) this.sockets.get(ws)?.add(msg[1]);
        });
        ws.on('close', () => this.sockets.delete(ws));
      });
    });
  }

  get auth(): string {
    return 'Basic ' + Buffer.from(`riot:${this.password}`).toString('base64');
  }

  get creds(): Credentials {
    return { pid: process.pid, port: this.port, password: this.password, protocol: 'http' };
  }

  async listen(port = 0): Promise<void> {
    await new Promise<void>((r) => this.server.listen(port, '127.0.0.1', r));
    this.port = (this.server.address() as AddressInfo).port;
  }

  /** Waits until a socket has subscribed to something. */
  async waitForSubscriber(): Promise<void> {
    for (let i = 0; i < 200; i++) {
      for (const topics of this.sockets.values()) if (topics.size) return;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error('no subscriber');
  }

  push(uri: string, eventType: string, data: unknown): void {
    const topic = 'OnJsonApiEvent' + uri.replace(/\//g, '_');
    const frame = JSON.stringify([8, topic, { uri, eventType, data }]);
    for (const [ws, topics] of this.sockets) {
      if (topics.has(topic) || topics.has('OnJsonApiEvent')) ws.send(frame);
    }
  }

  /** Drops every socket, like the client quitting. */
  dropSockets(): void {
    for (const ws of this.sockets.keys()) ws.terminate();
  }

  async close(): Promise<void> {
    this.dropSockets();
    this.wss.close();
    this.server.closeAllConnections();
    await new Promise<void>((r) => this.server.close(() => r()));
  }

  me() {
    return this.session?.myTeam.find((p) => p.cellId === this.session!.localPlayerCellId);
  }

  private handle(req: http.IncomingMessage, res: http.ServerResponse): void {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const body = text ? JSON.parse(text) : undefined;
      const method = req.method ?? 'GET';
      const path = req.url ?? '/';
      this.requests.push({ method, path, body });
      const send = (status: number, data?: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(data === undefined ? '' : JSON.stringify(data));
      };
      if (req.headers.authorization !== this.auth) return send(401, { message: 'bad auth' });
      const notFound = () => send(404, { errorCode: 'RPC_ERROR', httpStatus: 404, message: 'Not found' });
      const route = `${method} ${path}`;

      switch (route) {
        case 'GET /lol-gameflow/v1/gameflow-phase':
          return send(200, this.phase);
        case 'GET /lol-gameflow/v1/session':
          return send(200, { phase: this.phase, gameData: { queue: { gameMode: this.gameMode, mapId: this.mapId } } });
        case 'GET /lol-perks/v1/styles':
          return send(200, RUNE_STYLES);
        case 'GET /lol-perks/v1/perks':
          return send(200, RUNE_PERKS);
        case 'GET /lol-perks/v1/inventory':
          return send(200, { canAddCustomPage: this.canAddCustomPage, customPageCount: this.pages.length, ownedPageCount: this.pages.length });
        case 'POST /lol-perks/v1/pages': {
          if (!this.canAddCustomPage) return send(400, { message: 'max pages reached' });
          const page = { id: 200 + this.pages.length, isEditable: true, ...body };
          for (const p of this.pages) p.current = false;
          this.pages.push(page);
          return send(200, page);
        }
        case 'GET /lol-summoner/v1/current-summoner':
          return send(200, { gameName: 'Tester', tagLine: 'EUW', summonerLevel: 200, profileIconId: 1 });
        case 'GET /lol-lobby/v2/lobby':
          return this.lobby ? send(200, this.lobby) : notFound();
        case 'POST /lol-lobby/v2/lobby':
          // like the real lobby, it carries chat credentials that must never leave the PC
          this.lobby = {
            gameConfig: { queueId: body.queueId },
            members: [{ puuid: 'SECRET-PUUID' }],
            localMember: { firstPositionPreference: 'JUNGLE', secondPositionPreference: 'MIDDLE', puuid: 'SECRET-PUUID' },
            canStartActivity: true,
            mucJwtDto: { jwt: 'SECRET-CHAT-JWT' },
            multiUserChatPassword: 'SECRET-CHAT-JWT',
          };
          this.phase = 'Lobby';
          return send(200, this.lobby);
        case 'DELETE /lol-lobby/v2/lobby':
          this.lobby = null;
          this.phase = 'None';
          return send(204);
        case 'PUT /lol-lobby/v2/lobby/members/localMember/position-preferences': {
          if (!this.lobby) return notFound();
          const me = (this.lobby as { localMember: Record<string, unknown> }).localMember;
          if (this.overwriteNextRoles) {
            this.overwriteNextRoles = false;
            me.firstPositionPreference = 'UTILITY';
            me.secondPositionPreference = 'BOTTOM';
          } else {
            me.firstPositionPreference = body.firstPreference;
            me.secondPositionPreference = body.secondPreference;
          }
          return send(201);
        }
        case 'POST /lol-lobby/v2/lobby/matchmaking/search':
          this.phase = 'Matchmaking';
          return send(204);
        case 'DELETE /lol-lobby/v2/lobby/matchmaking/search':
          this.phase = 'Lobby';
          return send(204);
        case 'GET /lol-matchmaking/v1/search':
          return send(200, { timeInQueue: 12, estimatedQueueTime: 90, searchState: 'Searching' });
        case 'GET /lol-matchmaking/v1/ready-check':
          return this.readyCheck ? send(200, this.readyCheck) : notFound();
        case 'POST /lol-matchmaking/v1/ready-check/accept':
        case 'POST /lol-matchmaking/v1/ready-check/decline':
          return this.phase === 'ReadyCheck' ? send(204) : notFound();
        case 'GET /lol-champ-select/v1/session':
          return this.session ? send(200, this.session) : notFound();
        case 'GET /lol-champ-select/v1/pickable-champion-ids':
          return send(200, this.pickable);
        case 'GET /lol-champ-select/v1/bannable-champion-ids':
          return send(200, this.bannable);
        case 'GET /lol-end-of-game/v1/eog-stats-block':
          return this.eog ? send(200, this.eog) : notFound();
        case 'POST /lol-lobby/v2/play-again':
          if (!['EndOfGame', 'PreEndOfGame', 'WaitingForStats'].includes(this.phase)) return send(400, { message: 'not after a game' });
          this.phase = 'Lobby';
          this.lobby ??= { gameConfig: { queueId: 2400 }, members: [{}], localMember: {}, canStartActivity: true };
          return send(204);
        case 'POST /lol-end-of-game/v1/state/dismiss-stats':
          this.eog = null;
          if (this.phase === 'EndOfGame' || this.phase === 'PreEndOfGame') this.phase = 'None';
          return send(204);
        case 'POST /lol-gameflow/v1/reconnect':
          if (this.phase !== 'Reconnect') return send(400, { message: 'nothing to reconnect' });
          this.phase = 'InProgress';
          return send(204);
        case 'GET /lol-champ-select/v1/skin-carousel-skins': {
          const me = this.me();
          if (!me?.championId) return send(200, []);
          const id = me.championId;
          const path = (n: number) => `/lol-game-data/assets/ASSETS/Characters/X/Skins/Skin${n}/Images/x_splash_tile_${n}.jpg`;
          if (id === 40) {
            // Janna with her real skins and chromas (art loads from CommunityDragon), for demos
            const art = (n: number) =>
              `/lol-game-data/assets/ASSETS/Characters/Janna/Skins/${n ? `Skin${String(n).padStart(2, '0')}` : 'Base'}/Images/janna_splash_tile_${n}.jpg`;
            const skin = (n: number, name: string, unlocked: boolean, chromas: [string, string][] = []) => ({
              id: 40000 + n, name, unlocked, disabled: false, tilePath: art(n), splashPath: art(n),
              childSkins: chromas.map(([c, color], i) => ({
                id: 40000 + n * 100 + i, name: `${name} (${c})`, unlocked: i < 2, disabled: false, colors: [color, color], splashPath: art(n),
              })),
            });
            return send(200, [
              skin(0, 'default', true),
              skin(27, 'Battle Queen Janna', true, [['Ruby', '#D33528'], ['Aquamarine', '#6ABBEE'], ['Amethyst', '#9C68D7'], ['Pearl', '#ECF9F8']]),
              skin(36, 'Crystal Rose Janna', true, [['Sapphire', '#2756CE'], ['Rose Quartz', '#E58BA5'], ['Emerald', '#2DA130']]),
              skin(7, 'Star Guardian Janna', true),
              skin(45, 'Cyber Halo Janna', false),
            ]);
          }
          return send(200, [
            { id: id * 1000, name: 'default', unlocked: true, disabled: false, tilePath: path(0), splashPath: path(0) },
            {
              id: id * 1000 + 5, name: 'Officer Skin', unlocked: true, disabled: false, tilePath: path(5), splashPath: path(5),
              childSkins: [
                { id: id * 1000 + 6, name: 'Officer Skin (Ruby)', unlocked: true, disabled: false, colors: ['#D33528', '#D33528'], splashPath: path(5) },
                { id: id * 1000 + 7, name: 'Officer Skin (Pearl)', unlocked: false, disabled: false, colors: ['#ECF9F8'] },
              ],
            },
            { id: id * 1000 + 9, name: 'Not Owned Skin', unlocked: false, disabled: false, tilePath: path(9) },
          ]);
        }
        case 'POST /lol-champ-select/v1/session/my-selection/reroll': {
          const s = this.session;
          const me = this.me();
          if (!s || !me || !s.allowRerolling || !s.rerollsRemaining) return send(400, { message: 'no rerolls' });
          s.rerollsRemaining -= 1;
          s.benchChampions = [...(s.benchChampions ?? []), { championId: me.championId }];
          me.championId = 121;
          me.selectedSkinId = 121000;
          return send(204);
        }
        case 'PATCH /lol-champ-select/v1/session/my-selection': {
          // Like the real client: answers 204 but ignores a selection it doesn't allow.
          const me = this.session?.myTeam.find((p) => p.cellId === this.session!.localPlayerCellId);
          if (me && body.selectedSkinId !== undefined) {
            me.selectedSkinId = body.selectedSkinId;
            return send(204);
          }
          const smite = [11, 711];
          const allowed =
            !this.ignoreSpellChanges &&
            !(me?.assignedPosition === 'jungle' && !smite.includes(body.spell1Id) && !smite.includes(body.spell2Id));
          if (allowed && me) {
            this.selection = body;
            me.spell1Id = body.spell1Id;
            me.spell2Id = body.spell2Id;
          }
          return send(204);
        }
        case 'GET /lol-lobby-team-builder/champ-select/v1/subset-champion-list':
          return this.subset.length ? send(200, this.subset) : notFound();
        case 'GET /lol-chat/v1/friends':
          return send(200, this.friends);
        case 'GET /lol-lobby/v2/lobby/invitations':
          return send(200, this.lobby ? this.invitations : []);
        case 'POST /lol-lobby/v2/lobby/invitations':
          if (!this.lobby) return notFound();
          for (const i of body) this.invitations.push({ toSummonerId: i.toSummonerId, state: 'Pending' });
          return send(200, body);
        case 'GET /lol-game-data/assets/v1/champion-summary.json':
          return send(200, CHAMPIONS);
        case 'GET /lol-game-data/assets/v1/summoner-spells.json':
          return send(200, SPELLS);
        case 'GET /lol-perks/v1/pages':
          return send(200, this.pages);
        case 'PUT /lol-perks/v1/currentpage':
          for (const p of this.pages) p.current = p.id === body;
          return send(204);
      }

      const swap = path.match(/^\/lol-champ-select\/v1\/session\/bench\/swap\/(\d+)$/);
      if (method === 'POST' && swap && this.session) {
        const s = this.session;
        const me = this.me();
        const want = Number(swap[1]);
        if (!me || !s.benchChampions?.some((b) => b.championId === want)) return send(400, { message: 'not on bench' });
        s.benchChampions = s.benchChampions.map((b) => (b.championId === want ? { championId: me.championId } : b));
        me.championId = want;
        me.selectedSkinId = want * 1000;
        return send(204);
      }
      const trade = path.match(/^\/lol-champ-select\/v1\/session\/trades\/(\d+)\/(request|accept|decline|cancel)$/);
      if (method === 'POST' && trade && this.session) {
        const t = this.session.trades?.find((x) => x.id === Number(trade[1]));
        if (!t) return notFound();
        t.state = { request: 'SENT', accept: 'ACCEPTED', decline: 'DECLINED', cancel: 'AVAILABLE' }[trade[2]]!;
        return send(204);
      }

      const rec = path.match(/^\/lol-perks\/v1\/recommended-pages\/champion\/(\d+)\/position\/(\w+)\/map\/(\d+)$/);
      if (method === 'GET' && rec) {
        const champ = Number(rec[1]);
        if (rec[2] !== 'NONE' && rec[2] !== 'JUNGLE' && rec[2] !== 'MIDDLE') return send(200, []);
        const page = (keystone: number, name: string, about: string, primary: number, sub: number, perks: number[]) => ({
          keystone: { id: keystone, name, iconPath: PERK_ICONS[keystone], recommendationDescriptor: about, longDesc: 'SECRET-LONG' },
          perks: perks.map((id) => ({ id, name: PERK_NAMES[id] })), position: rec[2], primaryPerkStyleId: primary, secondaryPerkStyleId: sub,
          summonerSpellIds: [4, 14], recommendationChampionId: champ, recommendationId: 'x', isDefaultPosition: false,
        });
        return send(200, [
          page(8112, 'Electrocute', 'Combo Damage', 8100, 8000, [8112, 8143, 8140, 8135, 8299, 8009, 5008, 5008, 5001]),
          page(8010, 'Conqueror', 'Sustained Damage', 8000, 8100, [8010, 9111, 9105, 8299, 8143, 8135, 5005, 5008, 5011]),
        ]);
      }
      const pg = path.match(/^\/lol-perks\/v1\/pages\/(\d+)$/);
      if (method === 'PUT' && pg) {
        const i = this.pages.findIndex((p) => p.id === Number(pg[1]));
        if (i < 0) return notFound();
        if (!this.pages[i].isEditable) return send(400, { message: 'not editable' });
        if (body.current) for (const p of this.pages) p.current = false;
        this.pages[i] = { ...this.pages[i], ...body, id: this.pages[i].id };
        return send(200, this.pages[i]);
      }

      const m = path.match(/^\/lol-champ-select\/v1\/session\/actions\/(\d+)$/);
      if (method === 'PATCH' && m && this.session) {
        const action = this.session.actions.flat().find((a) => a.id === Number(m[1]));
        if (!action) return notFound();
        if (body.championId !== undefined) action.championId = body.championId;
        if (body.completed) {
          action.completed = true;
          action.isInProgress = false;
          const me = this.me();
          if (action.type === 'pick' && me && action.actorCellId === me.cellId && this.subset.length) {
            me.championId = action.championId; // Mayhem: the chosen card becomes your champion
            this.subset = [];
          }
        }
        return send(204);
      }
      return notFound();
    });
  }
}
