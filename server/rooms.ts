import type { Server, Socket } from 'socket.io';
import type {
  ClientQuestion,
  FxEvent,
  GameMeta,
  GameRecord,
  GameResult,
  LobbyPlayer,
  MapData,
  Phase,
  Quiz,
  ResultRow,
  RoomMeta,
  RoomSettings,
  Snapshot,
  ZoneView,
  Engine,
} from '../shared/types';
import { COUNTDOWN_MS, MAX_PLAYERS, SUPER_MAX, TICK_RATE, isTeamGame } from '../shared/types';
import { generateMap, type CustomMapConfig } from './mapgen';
import { createMode } from './modes/index';
import { createCustomMode } from './custom';
import {
  ServerPlayer,
  emptyInput,
  copyInput,
  boltToView,
  pickupToView,
  type Bolt,
  type Pickup,
} from './state';
import {
  applyAnswer,
  autoTarget,
  botMoveTo,
  computeSP,
  computeST,
  decTimers,
  placeAtSpawn,
  pressed,
  pickSpawn,
  botTickStart,
} from './modes/helpers';
import type { ModeInstance } from './modeTypes';
import { BOT_NAMES_AR, BOT_NAMES_EN, SKINS, SKIN_MAP } from '../shared/characters';
import { clamp, makeRoomCode, mulberry32, hashString, shuffle } from '../shared/rng';
import { stepMotion } from '../shared/motion';

export interface RoomDeps {
  saveRecord(rec: GameRecord): void;
  resolveGame(gameId: string, ownerId: string): GameMeta | null;
  customCode(gameId: string): string;
}

export interface WelcomePayload {
  ok: true;
  code: string;
  meta: RoomMeta;
  questions: ClientQuestion[];
  pid: string | null;
  isHost: boolean;
  snap: Snapshot | null;
}

export interface ActionResult {
  ok: boolean;
  error?: string;
}

const DT = 1 / TICK_RATE;

export class Room {
  readonly code: string;
  readonly manager: RoomManager;
  readonly io: Server;
  hostId: string;
  hostName: string;
  hostSocket: Socket | null = null;
  hostPlayerId: string | null = null;

  phase: Phase = 'lobby';
  quiz: Quiz;
  gameId: string;
  game: GameMeta;
  settings: RoomSettings;
  teamsOn: boolean;

  map!: MapData;
  mapVersion = 0;
  private mapSeedCounter = 0;
  mode!: ModeInstance;

  playersMap = new Map<string, ServerPlayer>();
  sockets = new Map<string, Socket>();
  clientQs: ClientQuestion[] = [];

  bolts: Bolt[] = [];
  pickups: Pickup[] = [];
  zones: ZoneView[] = [];
  fxOut: FxEvent[] = [];

  tickNo = 0;
  lobbyTickNo = 0;
  modeTime = 0;
  private idCounter = 1;

  createdAt = Date.now();
  updatedAt = Date.now();
  emptySince: number | null = null;
  countdownEnds = 0;
  startedAt = 0;
  endedAt = 0;
  results: GameResult | null = null;
  lastModeSnap: Record<string, any> = {};
  lastSnap: Snapshot | null = null;
  destroyed = false;
  private tickTimer: NodeJS.Timeout | null = null;
  private nextTickAt = 0;

  constructor(manager: RoomManager, hostId: string, hostName: string, quiz: Quiz, game: GameMeta) {
    this.manager = manager;
    this.io = manager.io;
    this.code = manager.newCode();
    this.hostId = hostId;
    this.hostName = hostName;
    this.quiz = quiz;
    this.gameId = game.id;
    this.game = game;
    this.teamsOn = isTeamGame(game, { teams: true, target: 0, durationSec: 0 });
    this.settings = {
      teams: this.teamsOn,
      target: game.targetDefault,
      durationSec: game.durationDefault ?? 240,
      infiniteEnergy: false,
    };
    this.refreshClientQuestions();
    this.setupFreshMap();
    this.nextTickAt = performance.now() + 1000 / TICK_RATE;
    this.scheduleTick();
  }

  /** Drift-corrected fixed-step scheduler (keeps the 30 Hz simulation accurate). */
  private scheduleTick(): void {
    if (this.destroyed) return;
    const delay = Math.max(0, this.nextTickAt - performance.now());
    this.tickTimer = setTimeout(() => {
      if (this.destroyed) return;
      const ms = 1000 / TICK_RATE;
      const now = performance.now();
      let steps = 0;
      while (now >= this.nextTickAt - 0.5 && steps < 3) {
        this.nextTickAt += ms;
        steps++;
        this.loop();
      }
      if (performance.now() - this.nextTickAt > 250) this.nextTickAt = performance.now() + ms;
      this.scheduleTick();
    }, delay);
  }

  // ─── setup helpers ────────────────────────────────────────────────────────

  newId(prefix = 'p'): string {
    return `${prefix}${(this.idCounter++).toString(36)}`;
  }

  private refreshTeamsOn(): void {
    this.teamsOn = isTeamGame(this.game, this.settings);
    if (this.game.teams === 'only') this.settings.teams = true;
    if (this.game.teams === 'none') this.settings.teams = false;
  }

  refreshClientQuestions(): void {
    this.clientQs = this.quiz.questions.map((q) => {
      const rng = mulberry32(hashString(`${this.code}:${q.id}:${q.prompt}`));
      const opts = [q.answer, ...q.wrong.filter((w) => w && w !== q.answer)].slice(0, 4);
      return { id: q.id, prompt: q.prompt, options: shuffle(rng, opts) };
    });
  }

  private customCfg(): CustomMapConfig | undefined {
    const cm = this.game.customMap;
    if (!cm) return undefined;
    return { engine: cm.engine, theme: cm.theme, cols: cm.cols, rows: cm.rows, density: cm.density, teams: this.teamsOn };
  }

  private setupFreshMap(): void {
    this.mapSeedCounter++;
    const seed = `${this.code}:${this.mapSeedCounter}:${Math.random().toString(36).slice(2, 8)}`;
    this.map = generateMap(this.gameId, seed, this.game.custom ? this.customCfg() : undefined);
    this.mapVersion++;
    this.bolts = [];
    this.pickups = [];
    this.zones = [];
    this.fxOut = [];
    this.mode = this.game.custom ? createCustomMode(this) : createMode(this.gameId, this);
    this.mode.init();
  }

  private nextTeam(): number {
    if (!this.teamsOn) return -1;
    let a = 0;
    let b = 0;
    for (const p of this.playersMap.values()) {
      if (p.team === 0) a++;
      else if (p.team === 1) b++;
    }
    return a <= b ? 0 : 1;
  }

  private pickBotName(): string {
    const pool = this.quiz.language === 'ar' ? [...BOT_NAMES_AR, ...BOT_NAMES_EN] : [...BOT_NAMES_EN, ...BOT_NAMES_AR];
    const used = new Set([...this.playersMap.values()].map((p) => p.name));
    for (const n of pool) if (!used.has(n)) return n;
    let i = 2;
    while (used.has(`${pool[0]} ${i}`)) i++;
    return `${pool[0]} ${i}`;
  }

  // ─── meta / welcome ───────────────────────────────────────────────────────

  meta(): RoomMeta {
    const players: LobbyPlayer[] = [...this.playersMap.values()]
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map((p) => ({
        id: p.id,
        name: p.name,
        skin: p.skin,
        team: p.team,
        isBot: p.isBot,
        connected: p.con,
        host: p.host || false,
        botLevel: p.isBot ? p.diff : undefined,
      }));
    return {
      code: this.code,
      hostName: this.hostName,
      hostId: this.hostId,
      hostPlayerId: this.hostPlayerId,
      phase: this.phase,
      gameId: this.gameId,
      game: this.game,
      quizId: this.quiz.id,
      quizTitle: this.quiz.title,
      quizLang: this.quiz.language,
      totalQuestions: this.quiz.questions.length,
      settings: { ...this.settings },
      players,
      mapVersion: this.mapVersion,
      map: this.map,
      countdownEnds: this.phase === 'countdown' ? this.countdownEnds : undefined,
      startedAt: this.startedAt || undefined,
      endedAt: this.endedAt || undefined,
      results: this.results,
      serverNow: Date.now(),
    };
  }

  welcome(socket: Socket): WelcomePayload {
    return {
      ok: true,
      code: this.code,
      meta: this.meta(),
      questions: this.clientQs,
      pid: socket.data.pid || null,
      isHost: !!socket.data.isHost,
      snap: this.lastSnap,
    };
  }

  broadcastMeta(): void {
    this.updatedAt = Date.now();
    this.io.to(this.code).emit('room:meta', this.meta());
  }

  broadcastSnapshot(): void {
    const modeSnap = this.phase === 'playing' ? this.mode.snapshot() : this.phase === 'lobby' ? { lobby: true } : this.lastModeSnap;
    if (this.phase === 'playing') this.lastModeSnap = modeSnap;
    const snap: Snapshot = {
      tick: this.tickNo,
      t: Date.now(),
      players: [...this.playersMap.values()].map((p) => p.toView()),
      bolts: this.bolts.map(boltToView),
      pickups: this.pickups.map(pickupToView),
      zones: this.zones.map((z) => ({ ...z })),
      mode: modeSnap,
      fx: this.fxOut,
    };
    this.fxOut = [];
    this.lastSnap = snap;
    this.io.to(this.code).emit('snap', snap);
  }

  fx(ev: FxEvent): void {
    this.fxOut.push(ev);
  }

  // ─── sockets: host ────────────────────────────────────────────────────────

  attachHost(socket: Socket): WelcomePayload {
    socket.join(this.code);
    this.sockets.set(socket.id, socket);
    this.hostSocket = socket;
    socket.data.roomCode = this.code;
    socket.data.isHost = true;
    this.emptySince = null;
    if (this.hostPlayerId) {
      const hp = this.playersMap.get(this.hostPlayerId);
      if (hp) {
        hp.socketId = socket.id;
        hp.con = true;
        hp.discAt = 0;
        socket.data.pid = hp.id;
      } else {
        this.hostPlayerId = null;
        socket.data.pid = undefined;
      }
    } else {
      socket.data.pid = undefined;
    }
    this.broadcastSnapshot();
    return this.welcome(socket);
  }

  // ─── sockets: players ─────────────────────────────────────────────────────

  attachPlayer(
    socket: Socket,
    rawName: string,
    rawSkin: string,
    rawKey: string,
  ): { ok: true; welcome: WelcomePayload } | { ok: false; error: string } {
    if (this.phase === 'ended') return { ok: false, error: 'ended' };
    const name = String(rawName || '')
      .replace(/[\u0000-\u001f<>]/g, '')
      .trim()
      .slice(0, 16);
    if (!name) return { ok: false, error: 'name' };
    const skin = SKIN_MAP[rawSkin] ? rawSkin : SKINS[0].id;
    const key = String(rawKey || '').replace(/[^a-zA-Z0-9_:-]/g, '').slice(0, 40);
    if (!key) return { ok: false, error: 'key' };

    // reconnection?
    let p: ServerPlayer | undefined;
    for (const q of this.playersMap.values()) {
      if (!q.isBot && q.key === key) {
        p = q;
        break;
      }
    }

    if (p) {
      // kick previous socket if any
      const old = p.socketId ? this.sockets.get(p.socketId) : null;
      if (old && old.id !== socket.id) {
        old.data.pid = undefined;
        old.leave(this.code);
        old.emit('room:replaced');
      }
      p.con = true;
      p.discAt = 0;
      p.socketId = socket.id;
      if (p.name !== name && !p.isHost) p.name = name;
      if (p.skin !== skin && !p.isHost) p.skin = skin;
      socket.join(this.code);
      this.sockets.set(socket.id, socket);
      socket.data.roomCode = this.code;
      socket.data.isHost = false;
      socket.data.pid = p.id;
      this.emptySince = null;
      this.broadcastMeta();
      this.broadcastSnapshot();
      return { ok: true, welcome: this.welcome(socket) };
    }

    if (this.playersMap.size >= MAX_PLAYERS) return { ok: false, error: 'full' };

    p = new ServerPlayer(name, skin, false);
    p.id = this.newId('p');
    p.key = key;
    p.team = this.nextTeam();
    p.spawnOrdinal = this.playersMap.size;
    this.playersMap.set(p.id, p);
    this.attachSocketToPlayer(socket, p);
    if (this.phase === 'lobby') {
      placeAtSpawn(this, p);
      this.mode.onPlayerAdded(p, false);
    } else {
      // joining during countdown or an active game
      p.resetForRound();
      p.team = this.nextTeam();
      placeAtSpawn(this, p);
      p.invulnT = 1.5;
      this.mode.onPlayerAdded(p, true);
    }
    socket.join(this.code);
    this.sockets.set(socket.id, socket);
    socket.data.roomCode = this.code;
    socket.data.isHost = false;
    this.emptySince = null;
    this.broadcastMeta();
    this.broadcastSnapshot();
    return { ok: true, welcome: this.welcome(socket) };
  }

  private attachSocketToPlayer(socket: Socket, p: ServerPlayer): void {
    p.socketId = socket.id;
    p.con = true;
    p.discAt = 0;
    socket.data.pid = p.id;
  }

  leave(socket: Socket): void {
    socket.leave(this.code);
    this.sockets.delete(socket.id);
    socket.data.pid = undefined;
    if (this.hostSocket === socket) this.hostSocket = null;
    if (this.sockets.size === 0) this.emptySince = Date.now();
  }

  /** A player/host explicitly leaves the room from the UI. */
  playerLeave(socket: Socket): void {
    const pid = socket.data.pid as string | undefined;
    const wasHost = !!socket.data.isHost;
    socket.leave(this.code);
    this.sockets.delete(socket.id);
    if (this.hostSocket === socket) this.hostSocket = null;
    if (pid) {
      const p = this.playersMap.get(pid);
      if (p && p.socketId === socket.id) {
        if (!wasHost && (this.phase === 'lobby' || this.phase === 'countdown')) {
          this.removePlayerInternal(p, false);
          this.broadcastMeta();
          this.broadcastSnapshot();
        } else {
          p.con = false;
          p.socketId = null;
          p.discAt = Date.now();
          this.broadcastMeta();
          if (this.phase === 'playing') this.broadcastSnapshot();
        }
      }
    }
    socket.data.pid = undefined;
    socket.data.isHost = false;
    if (this.sockets.size === 0) this.emptySince = Date.now();
  }

  onDisconnect(socket: Socket): void {
    this.sockets.delete(socket.id);
    if (this.hostSocket === socket) this.hostSocket = null;
    const pid = socket.data.pid as string | undefined;
    if (pid) {
      const p = this.playersMap.get(pid);
      if (p && p.socketId === socket.id) {
        p.con = false;
        p.socketId = null;
        p.discAt = Date.now();
      }
    }
    if (this.hostSocket === null && this.sockets.size === 0) this.emptySince = Date.now();
    if (this.phase === 'lobby' || this.phase === 'countdown') this.broadcastMeta();
  }

  removeDisconnectedLobby(): void {
    if (this.phase !== 'lobby' && this.phase !== 'countdown') return;
    const now = Date.now();
    let changed = false;
    for (const p of [...this.playersMap.values()]) {
      if (!p.isBot && !p.con && p.discAt > 0 && now - p.discAt > 60000) {
        this.removePlayerInternal(p, false);
        changed = true;
      }
    }
    if (changed) this.broadcastMeta();
  }

  // ─── notices from sockets ─────────────────────────────────────────────────

  hostJoinAsPlayer(socket: Socket): ActionResult {
    if (this.phase !== 'lobby') return { ok: false, error: 'phase' };
    if (this.hostPlayerId) {
      const hp = this.playersMap.get(this.hostPlayerId);
      if (hp) {
        socket.data.pid = hp.id;
        hp.socketId = socket.id;
        hp.con = true;
        return { ok: true };
      }
    }
    const p = new ServerPlayer(this.hostName || 'Host', 'omar', false);
    p.id = this.newId('p');
    p.key = `host:${this.hostId}`;
    p.isHost = true;
    p.host = true;
    p.team = this.nextTeam();
    p.spawnOrdinal = this.playersMap.size;
    this.playersMap.set(p.id, p);
    this.hostPlayerId = p.id;
    this.attachSocketToPlayer(socket, p);
    placeAtSpawn(this, p);
    this.mode.onPlayerAdded(p, false);
    socket.emit('room:you', { pid: p.id });
    this.broadcastMeta();
    this.broadcastSnapshot();
    return { ok: true };
  }

  /** Host cancels playing alongside students and returns to spectator mode (lobby). */
  hostLeaveAsPlayer(socket: Socket): ActionResult {
    if (this.phase !== 'lobby') return { ok: false, error: 'phase' };
    const pid = this.hostPlayerId;
    socket.data.pid = undefined;
    if (pid) {
      const p = this.playersMap.get(pid);
      if (p) {
        this.mode.onPlayerRemoved(p);
        this.playersMap.delete(p.id);
        p.socketId = null;
        p.con = false;
      }
      this.hostPlayerId = null;
    }
    socket.emit('room:you', { pid: null });
    this.broadcastMeta();
    this.broadcastSnapshot();
    return { ok: true };
  }

  hostAddBot(level = 1): ActionResult {
    if (this.phase !== 'lobby' && this.phase !== 'playing') return { ok: false, error: 'phase' };
    if (this.playersMap.size >= MAX_PLAYERS) return { ok: false, error: 'full' };
    if (this.phase === 'playing' && this.game.engine === '3d' && (this.gameId === 'sprint' || this.gameId === 'skyball')) {
      // racing / sport bots need a clean start; still allowed if grid has room
    }
    const p = new ServerPlayer(this.pickBotName(), SKINS[Math.floor(Math.random() * SKINS.length)].id, true);
    p.id = this.newId('b');
    p.key = `bot:${p.id}`;
    p.diff = clamp(Math.round(level), 0, 2);
    p.team = this.nextTeam();
    p.spawnOrdinal = this.playersMap.size;
    this.playersMap.set(p.id, p);
    if (this.phase === 'lobby') {
      placeAtSpawn(this, p);
      this.mode.onPlayerAdded(p, false);
      this.broadcastMeta();
      this.broadcastSnapshot();
    } else {
      p.resetForRound();
      p.team = this.nextTeam();
      placeAtSpawn(this, p);
      p.invulnT = 1.2;
      this.mode.onPlayerAdded(p, true);
      this.broadcastMeta();
    }
    return { ok: true };
  }

  hostKick(pid: string): ActionResult {
    const p = this.playersMap.get(pid);
    if (!p) return { ok: false, error: 'missing' };
    if (p.isHost) return { ok: false, error: 'host' };
    this.removePlayerInternal(p, true);
    this.broadcastMeta();
    if (this.phase === 'playing') this.broadcastSnapshot();
    return { ok: true };
  }

  private removePlayerInternal(p: ServerPlayer, notify: boolean): void {
    if (p.socketId) {
      const s = this.sockets.get(p.socketId);
      if (s) {
        s.data.pid = undefined;
        s.leave(this.code);
        if (notify) s.emit('room:removed');
        this.sockets.delete(s.id);
        if (this.sockets.size === 0) this.emptySince = Date.now();
      }
    }
    this.mode.onPlayerRemoved(p);
    this.playersMap.delete(p.id);
    if (this.hostPlayerId === p.id) this.hostPlayerId = null;
  }

  hostShuffleTeams(): ActionResult {
    if (!this.teamsOn) return { ok: false, error: 'ffa' };
    if (this.phase !== 'lobby') return { ok: false, error: 'phase' };
    const list = [...this.playersMap.values()].sort(() => Math.random() - 0.5);
    list.forEach((p, i) => (p.team = i % 2));
    this.placeAllAtSpawns();
    this.broadcastMeta();
    this.broadcastSnapshot();
    return { ok: true };
  }

  hostSetTeam(pid: string, team: number): ActionResult {
    if (!this.teamsOn) return { ok: false, error: 'ffa' };
    if (this.phase !== 'lobby') return { ok: false, error: 'phase' };
    const p = this.playersMap.get(pid);
    if (!p) return { ok: false, error: 'missing' };
    p.team = team === 1 ? 1 : 0;
    placeAtSpawn(this, p);
    this.broadcastMeta();
    this.broadcastSnapshot();
    return { ok: true };
  }

  hostSetSettings(patch: Partial<RoomSettings>): ActionResult {
    if (this.phase !== 'lobby') return { ok: false, error: 'phase' };
    if (typeof patch.teams === 'boolean' && this.game.teams === 'optional') {
      const prev = this.teamsOn;
      this.settings.teams = patch.teams;
      this.refreshTeamsOn();
      if (prev !== this.teamsOn) {
        this.autoBalanceTeams(true);
        this.placeAllAtSpawns();
      }
    }
    if (typeof patch.target === 'number' && isFinite(patch.target)) {
      this.settings.target = clamp(Math.round(patch.target), 1, 500);
    }
    if (typeof patch.durationSec === 'number' && isFinite(patch.durationSec)) {
      this.settings.durationSec = clamp(Math.round(patch.durationSec), 60, 900);
    }
    if (typeof patch.infiniteEnergy === 'boolean') {
      this.settings.infiniteEnergy = patch.infiniteEnergy;
    }
    this.broadcastMeta();
    if (this.phase === 'lobby') this.broadcastSnapshot();
    return { ok: true };
  }

  hostSetGame(game: GameMeta): ActionResult {
    if (this.phase !== 'lobby') return { ok: false, error: 'phase' };
    if (game.id === this.gameId) return { ok: true };
    const prevTeamsOn = this.teamsOn;
    this.game = game;
    this.gameId = game.id;
    this.settings.teams = game.teams === 'only' ? true : game.teams === 'none' ? false : (this.game.teams === 'optional' ? this.settings.teams || false : true);
    this.settings.target = game.targetDefault;
    this.settings.durationSec = game.durationDefault ?? 240;
    this.refreshTeamsOn();
    void prevTeamsOn;
    // sensible default for optional team modes
    if (game.teams === 'optional' && !this.settings.teams) this.settings.teams = true;
    this.teamsOn = isTeamGame(this.game, this.settings);
    this.autoBalanceTeams(true);
    for (const p of this.playersMap.values()) {
      p.resetForRound();
      p.key = p.key; // keep identity
    }
    this.phase = 'lobby';
    this.results = null;
    this.setupFreshMap();
    this.placeAllAtSpawns();
    this.broadcastMeta();
    this.broadcastSnapshot();
    return { ok: true };
  }

  hostSetQuiz(quiz: Quiz): ActionResult {
    if (this.phase !== 'lobby') return { ok: false, error: 'phase' };
    this.quiz = quiz;
    this.refreshClientQuestions();
    this.io.to(this.code).emit('room:questions', { questions: this.clientQs });
    this.broadcastMeta();
    return { ok: true };
  }

  // ─── team helpers ─────────────────────────────────────────────────────────

  private autoBalanceTeams(force = false): void {
    const list = [...this.playersMap.values()].sort((a, b) => a.joinedAt - b.joinedAt);
    if (!this.teamsOn) {
      for (const p of list) p.team = -1;
      return;
    }
    if (!force) {
      let a = 0;
      let b = 0;
      let bad = false;
      for (const p of list) {
        if (p.team === 0) a++;
        else if (p.team === 1) b++;
        else bad = true;
      }
      if (!bad && Math.abs(a - b) <= 1) return;
    }
    list.forEach((p, i) => (p.team = i % 2));
  }

  private assignSpawnOrdinals(): void {
    const list = [...this.playersMap.values()].sort((a, b) => a.joinedAt - b.joinedAt);
    if (this.teamsOn) {
      let a = 0;
      let b = 0;
      for (const p of list) {
        if (p.team === 1) p.spawnOrdinal = b++;
        else {
          p.team = 0;
          p.spawnOrdinal = a++;
        }
      }
    } else {
      list.forEach((p, i) => {
        p.team = -1;
        p.spawnOrdinal = i;
      });
    }
  }

  private placeAllAtSpawns(): void {
    this.assignSpawnOrdinals();
    for (const p of this.playersMap.values()) placeAtSpawn(this, p);
  }

  // ─── start / finish / lobby cycle ─────────────────────────────────────────

  hostStart(): ActionResult {
    if (this.phase !== 'lobby') return { ok: false, error: 'phase' };
    this.startGame();
    return { ok: true };
  }

  private ensurePlayableRoster(): void {
    if (this.teamsOn) {
      for (const t of [0, 1]) {
        let count = 0;
        for (const p of this.playersMap.values()) if (p.team === t) count++;
        while (count < 2 && this.playersMap.size < MAX_PLAYERS) {
          this.hostAddBot(1);
          count = 0;
          for (const p of this.playersMap.values()) if (p.team === t) count++;
        }
      }
    } else {
      while (this.playersMap.size < 3 && this.playersMap.size < MAX_PLAYERS) this.hostAddBot(1);
    }
  }

  private startGame(): void {
    this.refreshTeamsOn();
    this.autoBalanceTeams(false);
    this.ensurePlayableRoster();
    this.assignSpawnOrdinals();
    for (const p of this.playersMap.values()) {
      p.resetForRound();
      if (this.settings.infiniteEnergy) p.sup = SUPER_MAX;
      if (!this.teamsOn) p.team = -1;
      else p.team = p.team === 1 ? 1 : 0;
    }
    this.assignSpawnOrdinals();
    this.setupFreshMap();
    this.assignSpawnOrdinals();
    for (const p of this.playersMap.values()) placeAtSpawn(this, p);
    this.mode.onStart();
    this.phase = 'countdown';
    this.countdownEnds = Date.now() + COUNTDOWN_MS;
    this.startedAt = this.countdownEnds;
    this.endedAt = 0;
    this.results = null;
    this.modeTime = 0;
    this.tickNo = 0;
    this.lastModeSnap = this.mode.snapshot();
    this.broadcastMeta();
    this.broadcastSnapshot();
  }

  hostEnd(): ActionResult {
    if (this.phase !== 'playing' && this.phase !== 'countdown') return { ok: false, error: 'phase' };
    this.finish({ reason: 'host' });
    return { ok: true };
  }

  hostBackToLobby(): ActionResult {
    if (this.phase !== 'ended' && this.phase !== 'playing' && this.phase !== 'countdown') return { ok: false, error: 'phase' };
    this.phase = 'lobby';
    this.results = null;
    this.startedAt = 0;
    this.endedAt = 0;
    this.countdownEnds = 0;
    this.fxOut = [];
    for (const p of this.playersMap.values()) {
      p.resetForRound();
      p.spawnOrdinal = 0;
    }
    this.autoBalanceTeams(true);
    this.setupFreshMap();
    this.placeAllAtSpawns();
    this.broadcastMeta();
    this.broadcastSnapshot();
    return { ok: true };
  }

  hostRematch(): ActionResult {
    if (this.phase !== 'ended') return { ok: false, error: 'phase' };
    this.hostBackToLobby();
    this.startGame();
    return { ok: true };
  }

  finish(partial: { winnerTeam?: number | null; winnerId?: string | null; reason?: string }): void {
    if (this.phase !== 'playing' && this.phase !== 'countdown') return;
    this.phase = 'ended';
    this.endedAt = Date.now();
    this.results = this.buildResults(partial);
    this.lastModeSnap = this.mode.snapshot();
    this.mode.onEnd?.();
    this.broadcastMeta();
    this.broadcastSnapshot();
    this.manager.saveRecord(this, this.results);
  }

  private buildResults(partial: { winnerTeam?: number | null; winnerId?: string | null; reason?: string }): GameResult {
    const wt = partial.winnerTeam ?? null;
    const wid = partial.winnerId ?? null;
    const isWinner = (r: ResultRow) => (wt !== null && r.team === wt) || (wid !== null && r.id === wid);
    const rows: ResultRow[] = [...this.playersMap.values()].map((p) => ({
      id: p.id,
      name: p.name,
      skin: p.skin,
      isBot: p.isBot,
      team: p.team,
      score: Math.round(p.score * 100) / 100,
      qscore: p.qscore,
      correct: p.correct,
      wrong: p.wrong,
      rank: 0,
      winner: false,
    }));
    rows.sort((a, b) => {
      const aw = isWinner(a) ? 1 : 0;
      const bw = isWinner(b) ? 1 : 0;
      if (aw !== bw) return bw - aw;
      if (b.score !== a.score) return b.score - a.score;
      if (b.qscore !== a.qscore) return b.qscore - a.qscore;
      return b.correct - a.correct;
    });
    rows.forEach((r, i) => {
      r.rank = i + 1;
      r.winner = isWinner(r);
    });
    let teams: [number, number] | null = null;
    if (this.teamsOn) {
      let a = 0;
      let b = 0;
      for (const p of this.playersMap.values()) {
        if (p.team === 0) a += p.score;
        else if (p.team === 1) b += p.score;
      }
      teams = [Math.round(a * 100) / 100, Math.round(b * 100) / 100];
    }
    const mvpId = rows[0]?.id ?? null;
    return {
      winnerTeam: wt,
      winnerId: wid,
      reason: partial.reason || 'done',
      standings: rows,
      teams,
      mvpId,
    };
  }

  // ─── input & answers ──────────────────────────────────────────────────────

  onInput(socket: Socket, frame: unknown): void {
    const pid = socket.data.pid as string | undefined;
    if (!pid) return;
    const p = this.playersMap.get(pid);
    if (!p || p.socketId !== socket.id) return;
    const f = frame as Partial<{ seq: number; mx: number; my: number; atk: boolean; jump: boolean; dash: boolean; sup: boolean }> | null;
    if (!f || typeof f !== 'object') return;
    const seq = Number(f.seq) || 0;
    if (seq <= p.recvSeq) return;
    p.recvSeq = seq;
    p.pendingInput = {
      seq,
      mx: clamp(Number(f.mx) || 0, -1, 1),
      my: clamp(Number(f.my) || 0, -1, 1),
      atk: !!f.atk,
      jump: !!f.jump,
      dash: !!f.dash,
      sup: !!f.sup,
    };
  }

  onAnswer(socket: Socket, qid: unknown, answer: unknown): { ok: boolean; error?: string; correct?: boolean; answerText?: string } {
    const pid = socket.data.pid as string | undefined;
    if (!pid) return { ok: false, error: 'noplayer' };
    const p = this.playersMap.get(pid);
    if (!p || p.socketId !== socket.id) return { ok: false, error: 'noplayer' };
    if (this.phase !== 'playing') return { ok: false, error: 'phase' };
    if (Date.now() < p.qCdUntil) return { ok: false, error: 'cooldown' };
    if (p.mode.eliminated) return { ok: false, error: 'eliminated' };
    const q = this.quiz.questions.find((x) => x.id === qid);
    if (!q) return { ok: false, error: 'question' };
    const correct = typeof answer === 'string' && answer === q.answer;
    const out = applyAnswer(this, p, correct);
    p.qCdUntil = Math.max(p.qCdUntil, Date.now() + 1400);
    if (correct) this.fx({ t: 'qok', x: p.x, y: p.y, p: p.id });
    else this.fx({ t: 'qbad', x: p.x, y: p.y, p: p.id });
    return { ok: true, correct: out.correct, answerText: q.answer };
  }

  // ─── main loop ────────────────────────────────────────────────────────────

  private loop(): void {
    if (this.destroyed) return;
    try {
      const now = Date.now();
      if (this.sockets.size === 0) return;
      if (this.phase === 'lobby') {
        this.lobbyTickNo++;
        this.lobbyTick(DT);
        if (this.lobbyTickNo % 2 === 0) this.broadcastSnapshot();
        return;
      }
      if (this.phase === 'countdown') {
        this.lobbyTickNo++;
        if (now >= this.countdownEnds) {
          this.phase = 'playing';
          this.startedAt = now;
          this.modeTime = 0;
          this.tickNo = 0;
          this.broadcastMeta();
          this.broadcastSnapshot();
        } else if (this.lobbyTickNo % 3 === 0) {
          this.broadcastSnapshot();
        }
        return;
      }
      if (this.phase === 'playing') {
        this.tickPlaying();
      }
    } catch (err) {
      console.error('[room] loop error', this.code, err);
    }
  }

  private lobbyTick(dt: number): void {
    const engine = this.map.engine;
    const radius = engine === '3d' ? 0.5 : 0.33;
    for (const p of this.playersMap.values()) {
      decTimers(p, dt);
      if (p.isBot || !p.con) {
        p.prevInput = copyInput(p.input);
        p.input = emptyInput(p.input.seq + 1);
        p.sp = 1;
        p.st = 0;
        continue;
      }
      if (p.pendingInput) {
        p.input = p.pendingInput;
        p.ack = p.pendingInput.seq;
        p.pendingInput = null;
      }
      // preview movement: test the real game controls with void blocked
      const speed = this.game.speed;
      stepMotion(p, { mx: p.input.mx, my: p.input.my, jump: pressed(p, 'jump') }, dt, this.map, {
        engine,
        speed,
        radius,
        canJump: engine === '3d',
        blockVoid: true,
        slide: false,
      });
      p.sp = 1;
      p.st = 0;
      p.anim = 0;
      p.animT = 0;
      p.hp = p.maxHp;
      p.alive = true;
      p.ex = null;
    }
    for (const p of this.playersMap.values()) {
      if (!p.isBot && p.con) p.prevInput = copyInput(p.input);
    }
    this.tickNo++;
  }

  private tickPlaying(): void {
    const dt = DT;
    // 1. advance timers, deliver new human inputs, reset bot input frames
    for (const p of this.playersMap.values()) {
      decTimers(p, dt);
      p.extraBits = 0;
      p.ex = null;
      if (p.isBot || !p.con) {
        p.prevInput = copyInput(p.input);
        p.input = emptyInput(p.input.seq + 1);
      } else if (p.pendingInput) {
        p.input = p.pendingInput;
        p.ack = p.pendingInput.seq;
        p.pendingInput = null;
      }
    }
    this.tickNo++;
    this.modeTime += dt;
    // Infinite-energy option: keep everyone's Super fully charged so questions are optional
    if (this.settings.infiniteEnergy) {
      for (const p of this.playersMap.values()) {
        if (p.alive) p.sup = SUPER_MAX;
      }
    }
    this.mode.tick(dt);
    if (this.phase !== 'playing') return;
    // 2. finalize status and inputs
    for (const p of this.playersMap.values()) {
      if (p.alive) {
        p.x = clamp(p.x, 0, this.map.w);
        p.y = clamp(p.y, 0, this.map.h);
      }
      p.sp = computeSP(p);
      p.st = computeST(p);
      if (!p.isBot) p.prevInput = copyInput(p.input);
    }
    this.broadcastSnapshot();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.tickTimer) clearTimeout(this.tickTimer);
    this.tickTimer = null;
    this.io.to(this.code).emit('room:closed');
    this.manager.rooms.delete(this.code);
  }
}

// ─── room manager ───────────────────────────────────────────────────────────

export class RoomManager {
  rooms = new Map<string, Room>();
  private houseTimer: NodeJS.Timeout;
  constructor(public io: Server, public deps: RoomDeps) {
    this.houseTimer = setInterval(() => this.housekeeping(), 15000);
    this.houseTimer.unref?.();
  }

  newCode(): string {
    let code = makeRoomCode(5);
    let guard = 0;
    while (this.rooms.has(code) && guard++ < 100) code = makeRoomCode(5);
    return code;
  }

  createRoom(hostId: string, hostName: string, quiz: Quiz, game: GameMeta): Room {
    const room = new Room(this, hostId, hostName, quiz, game);
    this.rooms.set(room.code, room);
    return room;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(String(code || '').toUpperCase());
  }

  customCode(gameId: string): string {
    return this.deps.customCode(gameId);
  }

  saveRecord(room: Room, results: GameResult): void {
    const rec: GameRecord = {
      id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
      ownerId: room.hostId,
      roomCode: room.code,
      gameId: room.gameId,
      gameName: room.game.nameEn,
      quizTitle: room.quiz.title,
      startedAt: room.startedAt || room.createdAt,
      endedAt: room.endedAt || Date.now(),
      durationSec: Math.max(0, Math.round(((room.endedAt || Date.now()) - (room.startedAt || room.createdAt)) / 1000)),
      winnerName: results.standings.find((r) => r.winner)?.name ?? null,
      reason: results.reason,
      players: results.standings,
    };
    try {
      this.deps.saveRecord(rec);
    } catch (err) {
      console.error('[room] saveRecord failed', err);
    }
  }

  private housekeeping(): void {
    const now = Date.now();
    for (const room of [...this.rooms.values()]) {
      if (room.sockets.size === 0) {
        if (room.emptySince === null) room.emptySince = now;
        if (now - room.emptySince > 75000) {
          room.destroy();
          continue;
        }
      } else {
        room.emptySince = null;
        room.removeDisconnectedLobby();
      }
      if (now - room.createdAt > 8 * 3600 * 1000) room.destroy();
    }
  }
}
