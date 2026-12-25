// Server-side player & dynamic entity state.

import type { InputFrame, PlayerView, BoltView, PickupView, ZoneView, PickupKind } from '../shared/types';
import {
  EMPTY_INPUT,
  ST_BOOST,
  ST_SHIELD,
  ST_SLOW,
  ST_INVULN,
  ST_STUN,
  ST_RAPID,
  ST_SUPER,
  ST_CARRY,
  ST_SLIDE,
} from '../shared/types';

export interface BotBrain {
  path: { x: number; y: number }[];
  pathKey: string;
  pathT: number;
  targetX: number;
  targetY: number;
  stuckT: number;
  lastX: number;
  lastY: number;
  strafeT: number;
  strafeSign: number;
  strafeAt: number;
  thinkT: number;
  qT: number;
  jumpT: number;
  attackT: number;
  lastTargetT: number;
  lastTargetId: string;
  pathIdx: number;
  pathDir: number;
  wanderT: number;
  wx: number;
  wy: number;
  dashT: number;
}

export function newBrain(): BotBrain {
  return {
    path: [],
    pathKey: '',
    pathT: 0,
    targetX: 0,
    targetY: 0,
    stuckT: 0,
    lastX: 0,
    lastY: 0,
    strafeT: 0,
    strafeSign: 1,
    strafeAt: 0,
    thinkT: 0,
    qT: 3 + Math.random() * 4,
    jumpT: 0,
    attackT: 0,
    lastTargetT: 0,
    lastTargetId: '',
    pathIdx: 0,
    pathDir: 0,
    wanderT: 0,
    wx: 0,
    wy: 0,
    dashT: 0,
  };
}

export function copyInput(i: InputFrame): InputFrame {
  return { seq: i.seq, mx: i.mx, my: i.my, atk: i.atk, jump: i.jump, dash: i.dash, sup: i.sup };
}

export function emptyInput(seq = 0): InputFrame {
  return { seq, mx: 0, my: 0, atk: false, jump: false, dash: false, sup: false };
}

export interface ExtraBits {
  invuln?: boolean;
  superGlow?: boolean;
}

export class ServerPlayer {
  id: string;
  key: string;
  name: string;
  skin: string;
  isBot: boolean;
  con = true;
  socketId: string | null = null;
  discAt = 0;
  recvSeq = 0;
  isHost = false;
  host = false;
  team = -1;
  diff = 1;
  joinedAt = Date.now();
  spawnOrdinal = 0;

  // motion
  x = 0;
  y = 0;
  z = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  dir = 0;
  grounded = true;
  padT = 0;

  // vitals
  hp = 100;
  maxHp = 100;
  alive = true;
  respawnT = 0;

  // scoring
  score = 0;
  qscore = 0;
  correct = 0;
  wrong = 0;
  streak = 0;
  sup = 0;
  kills = 0;
  deaths = 0;

  // input
  input: InputFrame = emptyInput();
  prevInput: InputFrame = emptyInput();
  pendingInput: InputFrame | null = null;
  ack = 0;

  // timers
  boostT = 0;
  slowT = 0;
  shieldT = 0;
  rapidT = 0;
  invulnT = 0;
  stunT = 0;
  slideT = 0;
  animT = 0;
  hitT = 0;
  tpCd = 0;
  qCdUntil = 0;
  supLockT = 0;

  anim = 0;
  speedMul = 1;

  // computed each tick
  sp = 1;
  st = 0;

  // attribution
  lastHitBy: string | null = null;
  lastHitAt = -99;

  // per-mode data
  mode: Record<string, any> = {};
  ex: Record<string, any> | null = null;
  viewCarry: string | null = null;
  extraBits = 0;

  brain: BotBrain = newBrain();

  constructor(name: string, skin: string, isBot: boolean) {
    this.id = '';
    this.key = '';
    this.name = name;
    this.skin = skin;
    this.isBot = isBot;
  }

  resetForRound(): void {
    this.vx = this.vy = this.vz = 0;
    this.z = 0;
    this.grounded = true;
    this.padT = 0;
    this.hp = this.maxHp = 100;
    this.alive = true;
    this.respawnT = 0;
    this.score = 0;
    this.qscore = 0;
    this.correct = 0;
    this.wrong = 0;
    this.streak = 0;
    this.sup = 0;
    this.kills = 0;
    this.deaths = 0;
    this.boostT = this.slowT = this.shieldT = this.rapidT = this.invulnT = 0;
    this.stunT = this.slideT = this.animT = this.hitT = this.tpCd = 0;
    this.qCdUntil = 0;
    this.supLockT = 0;
    this.anim = 0;
    this.speedMul = 1;
    this.sp = 1;
    this.st = 0;
    this.lastHitBy = null;
    this.lastHitAt = -99;
    this.mode = {};
    this.ex = null;
    this.viewCarry = null;
    this.extraBits = 0;
    this.input = emptyInput();
    this.prevInput = emptyInput();
    this.pendingInput = null;
    this.ack = 0;
    this.brain = newBrain();
  }

  toView(): PlayerView {
    const v: PlayerView = {
      id: this.id,
      n: this.name,
      sk: this.skin,
      b: this.isBot,
      con: this.con,
      team: this.team,
      x: Math.round(this.x * 100) / 100,
      y: Math.round(this.y * 100) / 100,
      z: Math.round(this.z * 100) / 100,
      vx: Math.round(this.vx * 100) / 100,
      vy: Math.round(this.vy * 100) / 100,
      vz: Math.round(this.vz * 100) / 100,
      dir: Math.round(this.dir * 1000) / 1000,
      hp: Math.max(0, Math.round(this.hp)),
      mhp: this.maxHp,
      alive: this.alive,
      score: Math.round(this.score * 100) / 100,
      qs: this.qscore,
      sup: Math.round(this.sup),
      st: this.st,
      anim: this.anim,
      sp: Math.round(this.sp * 1000) / 1000,
      ack: this.ack,
      g: this.grounded ? 1 : 0,
    };
    if (this.ex) v.ex = this.ex;
    return v;
  }
}

export interface Bolt {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  k: number;
  c?: string;
  team?: number;
  owner?: string;
  r: number;
  ttl: number;
  dmg?: number;
  data?: Record<string, any>;
}

export function boltToView(b: Bolt): BoltView {
  return {
    id: b.id,
    x: Math.round(b.x * 100) / 100,
    y: Math.round(b.y * 100) / 100,
    z: Math.round(b.z * 100) / 100,
    vx: Math.round(b.vx * 100) / 100,
    vy: Math.round(b.vy * 100) / 100,
    vz: Math.round(b.vz * 100) / 100,
    k: b.k,
    c: b.c,
    team: b.team,
    r: b.r,
  };
}

export interface Pickup {
  id: string;
  x: number;
  y: number;
  z: number;
  k: PickupKind;
  s?: string;
  team?: number;
  hp?: number;
  v?: number;
  ttl?: number;
  data?: Record<string, any>;
}

export function pickupToView(p: Pickup): PickupView {
  return {
    id: p.id,
    x: Math.round(p.x * 100) / 100,
    y: Math.round(p.y * 100) / 100,
    z: Math.round(p.z * 100) / 100,
    k: p.k,
    s: p.s,
    team: p.team,
    hp: p.hp,
    v: p.v,
  };
}

export { ST_BOOST, ST_SHIELD, ST_SLOW, ST_INVULN, ST_STUN, ST_RAPID, ST_SUPER, ST_CARRY, ST_SLIDE, ZoneView };
