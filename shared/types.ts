// ─── Maydan shared types ────────────────────────────────────────────────────
// Shared between the Node server and the React client.

export type Engine = '2d' | '3d';
export type Lang = 'en' | 'ar';
export type TeamMode = 'none' | 'optional' | 'only';
export type Phase = 'lobby' | 'countdown' | 'playing' | 'ended';

export interface CustomMapInfo {
  engine: Engine;
  theme: string;
  cols?: number;
  rows?: number;
  density?: number;
}

export interface GameMeta {
  id: string;
  engine: Engine;
  /** Whether the mode is played in teams, free-for-all, or supports both. */
  teams: TeamMode;
  unique?: boolean;
  custom?: boolean;
  customMap?: CustomMapInfo;
  nameEn: string;
  nameAr: string;
  descEn: string;
  descAr: string;
  /** Short punchline shown on cards. */
  tagEn: string;
  tagAr: string;
  accent: string;
  accent2: string;
  icon: string;
  theme: string;
  /** Base movement speed in world units / second. */
  speed: number;
  targetDefault: number;
  durationDefault?: number;
  order: number;
}

export type InputKind = 'attack' | 'jump' | 'dash' | 'super';

/** One sampled input frame sent from client to server at 30 Hz. */
export interface InputFrame {
  seq: number;
  /** Move axes in -1..1. mx: right, my: forward/up. */
  mx: number;
  my: number;
  atk: boolean;
  jump: boolean;
  dash: boolean;
  sup: boolean;
}

export const EMPTY_INPUT: InputFrame = {
  seq: 0,
  mx: 0,
  my: 0,
  atk: false,
  jump: false,
  dash: false,
  sup: false,
};

// ─── Map ────────────────────────────────────────────────────────────────────

export interface MapSpawn {
  x: number;
  y: number;
  /** 0 = team 0, 1 = team 1, -1 = free-for-all */
  team: number;
  dir?: number;
}

export type MapInteractiveType = 'boost' | 'jumppad' | 'tp' | 'heal';

export interface MapInteractive {
  id: string;
  type: MapInteractiveType;
  x: number;
  y: number;
  r: number;
  /** direction for jump pads (radians on the ground plane) */
  dir?: number;
  /** pair id for teleporters */
  pair?: string;
}

export interface MapData {
  engine: Engine;
  theme: string;
  cols: number;
  rows: number;
  /** world units per tile */
  tile: number;
  /** world width / height on the ground plane */
  w: number;
  h: number;
  /** 0 = floor, 1 = wall / solid, 2 = void (not standable, not solid) */
  walls: number[];
  spawns: MapSpawn[];
  interactives: MapInteractive[];
  /** Mode specific layout data (zones, goals, track, ...) */
  meta: Record<string, any>;
}

// ─── Snapshots ──────────────────────────────────────────────────────────────

/** Status bit flags packed into PlayerView.st */
export const ST_BOOST = 1;
export const ST_SHIELD = 2;
export const ST_SLOW = 4;
export const ST_INVULN = 8;
export const ST_STUN = 16;
export const ST_RAPID = 32;
export const ST_SUPER = 64;
export const ST_CARRY = 128;
/** knocked / dashing: movement input disabled, low friction while ST_SLIDE is set */
export const ST_SLIDE = 256;

export const ANIM_NONE = 0;
export const ANIM_ATTACK = 1;
export const ANIM_DASH = 2;
export const ANIM_HIT = 3;
export const ANIM_SUPER = 4;

export interface PlayerView {
  id: string;
  /** display name */
  n: string;
  /** skin id */
  sk: string;
  /** bot flag */
  b: boolean;
  /** connected flag (false = temporarily disconnected, auto-piloted) */
  con: boolean;
  team: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** facing angle on the ground plane (radians) */
  dir: number;
  hp: number;
  mhp: number;
  alive: boolean;
  /** mode score */
  score: number;
  /** quiz score */
  qs: number;
  /** super meter 0..100 */
  sup: number;
  /** status bits */
  st: number;
  /** animation kind */
  anim: number;
  /** effective speed multiplier (for client-side prediction) */
  sp: number;
  /** last processed input sequence (for client-side prediction) */
  ack?: number;
  /** grounded (3D) */
  g?: number;
  /** mode specific extra per player (coins, lap, cp, flags...) */
  ex?: Record<string, any>;
}

export interface BoltView {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** 0 snowball, 1 star bolt, 2 lava bolt, 3 shockwave, 4 pulse, 5 custom */
  k: number;
  c?: string;
  team?: number;
  /** radius */
  r?: number;
}

export type PickupKind =
  | 'crate'
  | 'coin'
  | 'heal'
  | 'shield'
  | 'rapid'
  | 'gem'
  | 'custom';

export interface PickupView {
  id: string;
  x: number;
  y: number;
  z: number;
  k: PickupKind;
  /** sub type / variant */
  s?: string;
  team?: number;
  /** optional health for crates */
  hp?: number;
  /** client renderer hint (0..N) */
  v?: number;
}

export type ZoneKind = 'zone' | 'vault' | 'base' | 'goal' | 'pad' | 'ring' | 'custom';

export interface ZoneView {
  id: string;
  k: ZoneKind;
  x: number;
  y: number;
  z?: number;
  r: number;
  team?: number;
  color?: string;
  /** capture progress 0..1 / vault fill 0..1 */
  p?: number;
  /** extra numeric value (e.g. contested flag) */
  v?: number;
  /** team owner override (-1 neutral) */
  o?: number;
}

export interface FxEvent {
  /** fx type: hit, death, shoot, explode, capture, score, goal, pickup, super, tag, flag, crown, bounce, kick, count, etc. */
  t: string;
  x?: number;
  y?: number;
  z?: number;
  /** player id */
  p?: string;
  /** value / variant */
  v?: number;
  /** color */
  c?: string;
  /** extra text/kind */
  k?: string;
  /** team index for team-coloured events */
  team?: number;
}

export interface Snapshot {
  tick: number;
  /** server epoch ms when created */
  t: number;
  players: PlayerView[];
  bolts: BoltView[];
  pickups: PickupView[];
  zones: ZoneView[];
  /** Mode specific state (scores, storm, crown, ball, flags, hud...) */
  mode: Record<string, any>;
  fx: FxEvent[];
}

// ─── Room ───────────────────────────────────────────────────────────────────

export interface RoomSettings {
  teams: boolean;
  target: number;
  durationSec: number;
  /** Host option: Super is always full, questions are optional. */
  infiniteEnergy?: boolean;
}

export interface LobbyPlayer {
  id: string;
  name: string;
  skin: string;
  team: number;
  isBot: boolean;
  connected: boolean;
  online?: boolean;
  host?: boolean;
  botLevel?: number;
}

export interface ResultRow {
  id: string;
  name: string;
  skin: string;
  isBot: boolean;
  team: number;
  score: number;
  qscore: number;
  correct: number;
  wrong: number;
  rank: number;
  winner?: boolean;
}

export interface GameResult {
  winnerTeam: number | null;
  winnerId: string | null;
  reason: string;
  standings: ResultRow[];
  teams: [number, number] | null;
  mvpId?: string | null;
  quizChampionId?: string | null;
}

export interface RoomMeta {
  code: string;
  hostName: string;
  hostId: string;
  hostPlayerId: string | null;
  phase: Phase;
  gameId: string;
  game: GameMeta;
  quizId: string;
  quizTitle: string;
  quizLang: Lang;
  totalQuestions: number;
  settings: RoomSettings;
  players: LobbyPlayer[];
  mapVersion: number;
  map: MapData | null;
  /** server epoch ms timestamps */
  countdownEnds?: number;
  startedAt?: number;
  endedAt?: number;
  results?: GameResult | null;
  serverNow: number;
}

export interface ClientQuestion {
  id: string;
  prompt: string;
  options: string[];
}

export interface Question {
  id: string;
  prompt: string;
  answer: string;
  wrong: string[];
}

export interface Quiz {
  id: string;
  ownerId: string;
  title: string;
  subject: string;
  language: Lang;
  questions: Question[];
  createdAt: number;
  updatedAt: number;
}

export interface CustomGame {
  id: string;
  ownerId: string;
  name: string;
  engine: Engine;
  description: string;
  code: string;
  createdAt: number;
  updatedAt: number;
  summary?: string;
}

export interface GameRecord {
  id: string;
  ownerId: string;
  roomCode: string;
  gameId: string;
  gameName: string;
  quizTitle: string;
  startedAt: number;
  endedAt: number;
  durationSec: number;
  winnerName: string | null;
  reason?: string;
  players: ResultRow[];
}

export interface User {
  id: string;
  name: string;
  email: string;
  createdAt: number;
}

export interface AuthResponse {
  user: User;
}

// ─── Constants ──────────────────────────────────────────────────────────────

export const TICK_RATE = 30;
export const SNAPSHOT_RATE = 30;
export const LOBBY_TICK_RATE = 20;
export const COUNTDOWN_MS = 3600;
export const INTERP_DELAY_MS = 65;
export const MAX_PLAYERS = 14;
export const MAX_BOTS = 12;
export const TEAM_COLORS = ['#2BE3A4', '#FF5D73'];
export const TEAM_GLOWS = ['rgba(43,227,164,.55)', 'rgba(255,93,115,.55)'];
export const FFA_COLOR = '#F4F6FF';

/** Client tap/hold of answer & super meters */
export const SUPER_MAX = 100;
export const QUESTION_SUPER = 25;
export const QUESTION_HEAL = 22;
export const QUESTION_BOOST_MS = 1600;
export const QUESTION_SLOW_MS = 1300;
export const QUESTION_COOLDOWN_MS = 1800;

/** 3D vertical motion (also used by client prediction) */
export const JUMP_V = 8.8;
export const GRAVITY = 25;

export const PLAYER_RADIUS_2D = 0.33;
export const PLAYER_RADIUS_3D = 0.5;

export function isTeamGame(meta: GameMeta, settings: RoomSettings): boolean {
  if (meta.teams === 'only') return true;
  if (meta.teams === 'none') return false;
  return settings.teams;
}
