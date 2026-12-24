// Custom game runtime: admins can write JavaScript games (typically generated
// by an AI agent) using defineMode(). Code runs in a Node vm sandbox with
// string code-generation disabled and strict per-call timeouts. Only JSON
// strings cross the boundary between the sandbox and the server.

import vm from 'node:vm';
import crypto from 'node:crypto';
import type { GameMeta, MapData, ZoneView } from '../shared/types';
import { CUSTOM_ACCENT, CUSTOM_ICON } from '../shared/games';
import { CUSTOM_THEMES } from '../shared/themes';
import { clamp } from '../shared/rng';
import type { Room } from './rooms';
import type { ModeInstance } from './modeTypes';
import type { ServerPlayer } from './state';
import { boltToView, pickupToView } from './state';
import {
  applyInteractives,
  botMoveTo,
  botTickStart,
  hitPlayer,
  pressed,
  simulateBotQuestions,
  stepPlayers,
  respawnPlayer,
} from './modes/helpers';
import { generateMap } from './mapgen';
import { BOT_NAMES_EN } from '../shared/characters';
import { circleBlocked } from '../shared/motion';

export interface CustomMeta {
  name: string;
  nameAr: string;
  description: string;
  descriptionAr: string;
  engine: '2d' | '3d';
  theme: string;
  teams: boolean;
  speed: number;
  target: number;
  duration: number;
  cols: number;
  rows: number;
  density: number;
  accent: string;
  accent2: string;
}

export const MAX_CUSTOM_CODE = 32000;
const RUN_TIMEOUT_MS = 90;

// The harness lives inside the sandbox realm. It exposes defineMode() to user
// code and a single JSON-in / JSON-out entry point to the host.
const HARNESS = `
'use strict';
var __def = null;
var __result = '';
function defineMode(d) { __def = d; }
var console = { log: function(){}, warn: function(){}, error: function(){}, info: function(){} };
function __mkCtx(S, dt, emit) {
  return {
    dt: dt,
    time: S.time,
    map: S.map,
    players: S.players,
    bolts: S.bolts,
    pickups: S.pickups,
    zones: S.zones,
    hud: S.hud || {},
    settings: S.settings,
    fx: function(type, opts) { emit({ c: 'fx', type: String(type), opts: opts || {} }); },
    spawnBolt: function(b) { emit({ c: 'spawnBolt', b: b || {} }); },
    removeBolt: function(id) { emit({ c: 'removeBolt', id: id }); },
    spawnPickup: function(p) { emit({ c: 'spawnPickup', p: p || {} }); },
    removePickup: function(id) { emit({ c: 'removePickup', id: id }); },
    knock: function(id, ix, iy, opts) { emit({ c: 'knock', id: id, ix: Number(ix) || 0, iy: Number(iy) || 0, opts: opts || {} }); },
    teleport: function(id, x, y, z) { emit({ c: 'teleport', id: id, x: Number(x) || 0, y: Number(y) || 0, z: Number(z) || 0 }); },
    damage: function(id, amount, sourceId) { emit({ c: 'damage', id: id, amount: Number(amount) || 0, sourceId: sourceId || null }); },
    heal: function(id, amount) { emit({ c: 'heal', id: id, amount: Number(amount) || 0 }); },
    respawn: function(id, x, y, z) { emit({ c: 'respawn', id: id, x: (x === undefined || x === null) ? null : Number(x), y: (y === undefined || y === null) ? null : Number(y), z: Number(z) || 0 }); },
    finish: function(r) { emit({ c: 'finish', r: r || {} }); },
    log: function(m) { emit({ c: 'log', m: String(m).slice(0, 300) }); },
    random: function() { return Math.random(); },
    dist: function(ax, ay, bx, by) { return Math.sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by)); }
  };
}
function __run(argsJson) {
  var A = JSON.parse(argsJson);
  if (!__def) return JSON.stringify({ error: 'defineMode() was never called' });
  var dt = Number(A.dt) || 0;
  var S = A.state;
  var cmds = [];
  var ctx = __mkCtx(S, dt, function(c) { cmds.push(c); });
  var extra = A.extra || {};
  var me = extra.pid ? (S.players.filter(function(p) { return p.id === extra.pid; })[0] || null) : null;
  try {
    if (A.kind === 'setup') { if (__def.setup) __def.setup(ctx); }
    else if (A.kind === 'tick') { if (__def.tick) __def.tick(ctx, dt); }
    else if (A.kind === 'attack') { if (__def.onAttack) __def.onAttack(ctx, me); }
    else if (A.kind === 'dash') { if (__def.onDash) __def.onDash(ctx, me); }
    else if (A.kind === 'super') { if (__def.onSuper) __def.onSuper(ctx, me); }
    else if (A.kind === 'question') { if (__def.onQuestion) __def.onQuestion(ctx, me, !!extra.correct); }
    else if (A.kind === 'killed') {
      var killer = extra.killerId ? (S.players.filter(function(x) { return x.id === extra.killerId; })[0] || null) : null;
      if (__def.onKilled) __def.onKilled(ctx, me, killer);
    }
  } catch (e) {
    return JSON.stringify({ error: String(e) });
  }
  return JSON.stringify({ cmds: cmds, players: S.players, zones: ctx.zones, hud: ctx.hud });
}
function __meta() {
  if (!__def) return JSON.stringify({ error: 'defineMode() was never called' });
  try {
    var m = (__def.meta && typeof __def.meta === 'object') ? __def.meta : {};
    return JSON.stringify({ meta: {
      name: m.name ? String(m.name).slice(0, 60) : '',
      nameAr: m.nameAr ? String(m.nameAr).slice(0, 60) : '',
      description: m.description ? String(m.description).slice(0, 400) : '',
      descriptionAr: m.descriptionAr ? String(m.descriptionAr).slice(0, 400) : '',
      engine: m.engine === '3d' ? '3d' : '2d',
      theme: m.theme ? String(m.theme) : 'neon',
      teams: !!m.teams,
      speed: Number(m.speed) || 0,
      target: Number(m.target) || 0,
      duration: Number(m.duration) || 0,
      cols: Number(m.cols) || 0,
      rows: Number(m.rows) || 0,
      density: Number(m.density) || 0,
      accent: typeof m.accent === 'string' ? m.accent.slice(0, 9) : '',
      accent2: typeof m.accent2 === 'string' ? m.accent2.slice(0, 9) : ''
    }});
  } catch (e) { return JSON.stringify({ error: String(e) }); }
}
`;

export class CustomSandbox {
  private ctx: vm.Context;
  private runner: vm.Script;
  private metaRunner: vm.Script;
  errorCount = 0;
  lastError = '';

  constructor(code: string) {
    if (typeof code !== 'string' || code.length > MAX_CUSTOM_CODE) throw new Error('code too large');
    this.ctx = vm.createContext(Object.create(null), {
      codeGeneration: { strings: false, wasm: false },
    });
    const script = new vm.Script(`${HARNESS}\n;${code}`, { filename: 'custom-mode.js' });
    script.runInContext(this.ctx, { timeout: 800 });
    this.runner = new vm.Script('__result = __run(__args)');
    this.metaRunner = new vm.Script('__result = __meta()');
  }

  getMeta(): { meta?: CustomMeta; error?: string } {
    try {
      this.metaRunner.runInContext(this.ctx, { timeout: 400 });
    } catch (e) {
      return { error: String(e) };
    }
    const s = this.ctx.__result;
    if (typeof s !== 'string') return { error: 'invalid meta output' };
    try {
      const parsed = JSON.parse(s);
      if (parsed.error) return { error: String(parsed.error) };
      return { meta: normalizeMeta(parsed.meta || {}) };
    } catch (e) {
      return { error: String(e) };
    }
  }

  run(
    kind: 'setup' | 'tick' | 'attack' | 'dash' | 'super' | 'question' | 'killed',
    state: unknown,
    extra: Record<string, unknown>,
    dt: number,
  ): { result?: { cmds: any[]; players: any[]; zones: any[]; hud: any }; error?: string } {
    const args = JSON.stringify({ kind, state, extra, dt });
    if (args.length > 900000) return { error: 'state too large' };
    try {
      this.ctx.__args = args;
      this.runner.runInContext(this.ctx, { timeout: RUN_TIMEOUT_MS });
      const out = this.ctx.__result;
      if (typeof out !== 'string') return { error: 'invalid output' };
      if (out.length > 500000) return { error: 'custom mode output is too large' };
      const parsed = JSON.parse(out);
      if (parsed.error) return { error: String(parsed.error) };
      return { result: parsed };
    } catch (e) {
      return { error: String(e) };
    }
  }
}

export function normalizeMeta(m: Partial<Record<keyof CustomMeta, any>>, fallbackName = 'Custom Game'): CustomMeta {
  const engine: '2d' | '3d' = m.engine === '3d' ? '3d' : '2d';
  const theme = CUSTOM_THEMES.includes(String(m.theme)) ? String(m.theme) : 'neon';
  const name = String(m.name || fallbackName).slice(0, 60) || fallbackName;
  const nameAr = String(m.nameAr || '').slice(0, 60);
  const speed = m.speed > 0 ? clamp(Number(m.speed), 2, 12) : engine === '3d' ? 7 : 4.4;
  const target = m.target > 0 ? clamp(Math.round(Number(m.target)), 1, 1000) : 30;
  const duration = m.duration > 0 ? clamp(Math.round(Number(m.duration)), 60, 900) : 240;
  const defCols = engine === '3d' ? 22 : 40;
  const defRows = engine === '3d' ? 20 : 26;
  const cols = m.cols > 0 ? clamp(Math.round(Number(m.cols)), 16, 60) : defCols;
  const rows = m.rows > 0 ? clamp(Math.round(Number(m.rows)), 14, 42) : defRows;
  const density = m.density > 0 ? clamp(Number(m.density), 0.02, 0.3) : 0.13;
  const hex = (s: any, fb: string) => (typeof s === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(s) ? s : fb);
  return {
    name,
    nameAr: nameAr || name,
    description: String(m.description || '').slice(0, 400),
    descriptionAr: String(m.descriptionAr || m.description || '').slice(0, 400),
    engine,
    theme,
    teams: !!m.teams,
    speed,
    target,
    duration,
    cols,
    rows,
    density,
    accent: hex(m.accent, CUSTOM_ACCENT),
    accent2: hex(m.accent2, '#FFC857'),
  };
}

export function customMetaToGameMeta(id: string, m: CustomMeta): GameMeta {
  return {
    id,
    engine: m.engine,
    teams: m.teams ? 'only' : 'none',
    custom: true,
    nameEn: m.name,
    nameAr: m.nameAr || m.name,
    descEn: m.description || 'A custom Maydan mode.',
    descAr: m.descriptionAr || m.description || m.name,
    tagEn: 'Custom mode',
    tagAr: 'طور مخصص',
    accent: m.accent,
    accent2: m.accent2,
    icon: CUSTOM_ICON,
    theme: m.theme,
    speed: m.speed,
    targetDefault: m.target,
    durationDefault: m.duration,
    customMap: { engine: m.engine, theme: m.theme, cols: m.cols, rows: m.rows, density: m.density },
    order: 100,
  };
}

export interface CompiledCustom {
  codeHash: string;
  meta: CustomMeta;
  gameMeta: GameMeta;
}

const compileCache = new Map<string, CompiledCustom>();

export function compileCustom(id: string, code: string): { compiled?: CompiledCustom; error?: string } {
  const codeHash = crypto.createHash('sha1').update(code).digest('hex');
  const cached = compileCache.get(id);
  if (cached && cached.codeHash === codeHash) return { compiled: cached };
  try {
    const sb = new CustomSandbox(code);
    const mr = sb.getMeta();
    if (mr.error || !mr.meta) return { error: mr.error || 'could not read metadata' };
    const compiled: CompiledCustom = {
      codeHash,
      meta: mr.meta,
      gameMeta: customMetaToGameMeta(id, mr.meta),
    };
    compileCache.set(id, compiled);
    return { compiled };
  } catch (e) {
    return { error: String(e) };
  }
}

export function forgetCustom(id: string): void {
  compileCache.delete(id);
}

// ─── synthetic state (shared by validation and the runtime adapter) ─────────

interface SynthPlayer {
  id: string;
  name: string;
  team: number;
  isBot: boolean;
  connected: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  dir: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  grounded: boolean;
  score: number;
  qscore: number;
  super: number;
  speedMul: number;
  eliminated: boolean;
  input: {
    mx: number;
    my: number;
    atk: boolean;
    jump: boolean;
    dash: boolean;
    sup: boolean;
    attackPressed: boolean;
    dashPressed: boolean;
    jumpPressed: boolean;
    superPressed: boolean;
  };
  state: Record<string, any>;
}

function compactMap(map: MapData) {
  return {
    cols: map.cols,
    rows: map.rows,
    tile: map.tile,
    w: map.w,
    h: map.h,
    engine: map.engine,
    theme: map.theme,
    walls: map.walls,
    interactives: map.interactives.map((i) => ({ id: i.id, type: i.type, x: i.x, y: i.y, r: i.r, dir: i.dir })),
  };
}

export function validateCustomCode(code: string): { ok: boolean; meta?: CustomMeta; gameMeta?: GameMeta; error?: string; log?: string[] } {
  if (typeof code !== 'string' || !code.trim()) return { ok: false, error: 'empty code' };
  if (code.length > MAX_CUSTOM_CODE) return { ok: false, error: `code exceeds ${MAX_CUSTOM_CODE} characters` };
  let sb: CustomSandbox;
  try {
    sb = new CustomSandbox(code);
  } catch (e) {
    return { ok: false, error: String(e) };
  }
  const mr = sb.getMeta();
  if (mr.error || !mr.meta) return { ok: false, error: mr.error || 'invalid metadata' };
  const meta = mr.meta;
  const map = generateMap('custom', `validate-${Date.now()}`, {
    engine: meta.engine,
    theme: meta.theme,
    cols: meta.cols,
    rows: meta.rows,
    density: meta.density,
    teams: meta.teams,
  });
  const spawnCells = map.spawns;
  const pl = (id: string, name: string, team: number, isBot: boolean, i: number): SynthPlayer => {
    const sp = spawnCells.find((s) => s.team === team) || spawnCells[i % spawnCells.length] || { x: map.w / 2, y: map.h / 2 };
    return {
      id,
      name,
      team,
      isBot,
      connected: true,
      x: sp.x,
      y: sp.y,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      dir: 0,
      hp: 100,
      maxHp: 100,
      alive: true,
      grounded: true,
      score: 0,
      qscore: 0,
      super: 60,
      speedMul: 1,
      eliminated: false,
      input: { mx: 0, my: 0, atk: false, jump: false, dash: false, sup: false, attackPressed: false, dashPressed: false, jumpPressed: false, superPressed: false },
      state: {},
    };
  };
  const players: SynthPlayer[] = [
    pl('p1', 'Test 1', meta.teams ? 0 : -1, false, 0),
    pl('p2', 'Test 2', meta.teams ? 1 : -1, false, 1),
    pl('b1', 'Bot 1', meta.teams ? 1 : -1, true, 2),
  ];
  const makeState = (time: number, hud: any) => ({
    time,
    map: compactMap(map),
    players,
    bolts: [],
    pickups: [],
    zones: [],
    hud,
    settings: { teams: meta.teams, target: meta.target, durationSec: meta.duration },
  });

  let hud: any = {};
  let r = sb.run('setup', makeState(0, hud), {}, 0);
  if (r.error) return { ok: false, error: `setup(): ${r.error}` };
  const logs: string[] = [];
  const handleCmds = (res: any) => {
    for (const c of res.cmds || []) {
      if (c.c === 'log') logs.push(String(c.m));
      if (c.c === 'finish') return { finish: c.r };
    }
    return null;
  };
  handleCmds(r.result!);
  for (let i = 0; i < 45; i++) {
    const dt = 1 / 30;
    // drive test player 1 in a square + press buttons
    if (i % 45 === 5) {
      r = sb.run('attack', makeState(i * dt, hud), { pid: 'p1' }, 0);
      if (r.error) return { ok: false, error: `onAttack(): ${r.error}` };
    }
    if (i % 45 === 12) {
      r = sb.run('dash', makeState(i * dt, hud), { pid: 'p1' }, 0);
      if (r.error) return { ok: false, error: `onDash(): ${r.error}` };
    }
    if (i % 45 === 20) {
      r = sb.run('super', makeState(i * dt, hud), { pid: 'p1' }, 0);
      if (r.error) return { ok: false, error: `onSuper(): ${r.error}` };
    }
    players[0].input.mx = Math.sin(i / 14);
    players[0].input.my = Math.cos(i / 17);
    players[0].input.atk = i % 9 === 0;
    r = sb.run('tick', makeState(i * dt, hud), {}, dt);
    if (r.error) return { ok: false, error: `tick(): ${r.error}` };
    if (r.result!.hud && typeof r.result!.hud === 'object') hud = r.result!.hud;
    handleCmds(r.result!);
  }
  return { ok: true, meta, gameMeta: customMetaToGameMeta('custom:preview', meta), log: logs.slice(0, 12) };
}

// ─── runtime adapter ────────────────────────────────────────────────────────

const ALLOWED_PICKUPS = new Set(['crate', 'coin', 'heal', 'shield', 'rapid', 'gem', 'custom']);

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

export class CustomModeInstance implements ModeInstance {
  room: Room;
  sb: CustomSandbox;
  meta: CustomMeta;
  private mapJson: ReturnType<typeof compactMap>;
  private hud: Record<string, any> = {};
  private rawZones: any[] = [];
  private finishReq: { winnerTeam: number | null; winnerId: string | null; reason: string } | null = null;
  private inKilled = false;
  private warned = false;

  constructor(room: Room, code: string) {
    this.room = room;
    this.sb = new CustomSandbox(code);
    const mr = this.sb.getMeta();
    this.meta = mr.meta || normalizeMeta({});
    this.mapJson = compactMap(room.map);
  }

  init(): void {
    // nothing yet; map arrives via room
  }

  onStart(): void {
    const room = this.room;
    this.hud = {};
    this.rawZones = [];
    this.finishReq = null;
    room.bolts = [];
    room.pickups = [];
    room.zones = [];
    for (const p of room.playersMap.values()) {
      p.mode.eliminated = false;
      p.mode.custom = {};
    }
    this.call('setup', {}, 0);
    this.flush();
  }

  onPlayerAdded(p: ServerPlayer, duringGame: boolean): void {
    p.mode.eliminated = false;
    if (duringGame && !p.mode.custom) p.mode.custom = {};
  }

  onPlayerRemoved(_p: ServerPlayer): void {}

  private serialize(): any {
    const room = this.room;
    const players: SynthPlayer[] = [];
    for (const p of room.playersMap.values()) {
      players.push({
        id: p.id,
        name: p.name,
        team: p.team,
        isBot: p.isBot,
        connected: p.con,
        x: r2(p.x),
        y: r2(p.y),
        z: r2(p.z),
        vx: r2(p.vx),
        vy: r2(p.vy),
        vz: r2(p.vz),
        dir: r2(p.dir),
        hp: Math.round(p.hp),
        maxHp: p.maxHp,
        alive: p.alive,
        grounded: p.grounded,
        score: r2(p.score),
        qscore: p.qscore,
        super: Math.round(p.sup),
        speedMul: p.speedMul,
        eliminated: !!p.mode.eliminated,
        input: {
          mx: p.input.mx,
          my: p.input.my,
          atk: p.input.atk,
          jump: p.input.jump,
          dash: p.input.dash,
          sup: p.input.sup,
          attackPressed: pressed(p, 'atk'),
          dashPressed: pressed(p, 'dash'),
          jumpPressed: pressed(p, 'jump'),
          superPressed: pressed(p, 'sup'),
        },
        state: (p.mode.custom as Record<string, any>) || {},
      });
    }
    return {
      time: r2(room.modeTime),
      map: this.mapJson,
      players,
      bolts: room.bolts.map((b) => ({
        id: b.id,
        x: r2(b.x),
        y: r2(b.y),
        z: r2(b.z),
        vx: r2(b.vx),
        vy: r2(b.vy),
        vz: r2(b.vz),
        kind: b.k,
        color: b.c || '#fff',
        team: b.team ?? -1,
        owner: b.owner || '',
        damage: b.dmg ?? 0,
        radius: b.r,
        ttl: r2(b.ttl),
        data: b.data || {},
      })),
      pickups: room.pickups.map((pk) => ({ id: pk.id, x: r2(pk.x), y: r2(pk.y), z: r2(pk.z), kind: pk.k, sub: pk.s || '', team: pk.team ?? -1, ttl: pk.ttl ?? -1 })),
      zones: this.rawZones,
      hud: this.hud,
      settings: { teams: room.teamsOn, target: room.settings.target, durationSec: room.settings.durationSec },
    };
  }

  private call(kind: 'setup' | 'tick' | 'attack' | 'dash' | 'super' | 'question' | 'killed', extra: Record<string, unknown>, dt: number): void {
    const state = this.serialize();
    const res = this.sb.run(kind, state, extra, dt);
    if (res.error) {
      this.warn(`${kind}: ${res.error}`);
      return;
    }
    if (res.result) this.applyResult(res.result, dt);
  }

  private warn(msg: string): void {
    this.sb.errorCount++;
    if (!this.warned || this.sb.errorCount % 200 === 0) {
      console.warn(`[custom ${this.room.gameId}] ${msg}`);
      this.warned = true;
    }
  }

  private applyResult(result: { cmds: any[]; players: any[]; zones: any[]; hud: any }, dt: number): void {
    const room = this.room;
    const playersMap = room.playersMap;

    // 1. direct field writes from sandbox player objects
    if (Array.isArray(result.players)) {
      for (const rp of result.players) {
        const sp = playersMap.get(String(rp?.id));
        if (!sp) continue;
        if (Number.isFinite(rp.x)) sp.x = clamp(Number(rp.x), 0.2, room.map.w - 0.2);
        if (Number.isFinite(rp.y)) sp.y = clamp(Number(rp.y), 0.2, room.map.h - 0.2);
        if (Number.isFinite(rp.z)) sp.z = clamp(Number(rp.z), 0, 30);
        if (Number.isFinite(rp.vx)) sp.vx = Number(rp.vx);
        if (Number.isFinite(rp.vy)) sp.vy = Number(rp.vy);
        if (Number.isFinite(rp.vz)) sp.vz = Number(rp.vz);
        if (Number.isFinite(rp.dir)) sp.dir = Number(rp.dir);
        if (Number.isFinite(rp.speedMul)) sp.speedMul = clamp(Number(rp.speedMul), 0.1, 3);
        if (Number.isFinite(rp.super)) sp.sup = clamp(Number(rp.super), 0, 100);
        if (Number.isFinite(rp.score)) sp.score = clamp(Number(rp.score), 0, 1e6);
        if (Number.isFinite(rp.hp)) {
          const hp = clamp(Number(rp.hp), 0, sp.maxHp);
          if (hp <= 0 && sp.alive) {
            sp.hp = 0;
            sp.alive = false;
            sp.deaths++;
            sp.vx = sp.vy = sp.vz = 0;
            room.fx({ t: 'death', x: sp.x, y: sp.y, z: sp.z, p: sp.id });
          } else if (sp.alive) {
            sp.hp = hp;
          }
        }
        if (rp.alive === false && sp.alive) {
          sp.hp = 0;
          sp.alive = false;
          sp.deaths++;
          sp.vx = sp.vy = sp.vz = 0;
          room.fx({ t: 'death', x: sp.x, y: sp.y, z: sp.z, p: sp.id });
        } else if (rp.alive === true && !sp.alive) {
          sp.alive = true;
          sp.hp = Math.max(1, Number(rp.hp) || Math.round(sp.maxHp / 2));
          sp.respawnT = 0;
          sp.z = 0;
          sp.grounded = true;
        }
        if (rp.eliminated !== undefined) sp.mode.eliminated = !!rp.eliminated;
        if (rp.state && typeof rp.state === 'object') sp.mode.custom = rp.state;
      }
    }

    // 2. commands
    for (const c of result.cmds || []) {
      if (!c || typeof c !== 'object') continue;
      try {
        switch (c.c) {
          case 'fx': {
            const o = c.opts || {};
            room.fx({
              t: String(c.type || 'fx'),
              x: Number.isFinite(o.x) ? Number(o.x) : undefined,
              y: Number.isFinite(o.y) ? Number(o.y) : undefined,
              z: Number.isFinite(o.z) ? Number(o.z) : undefined,
              p: typeof o.player === 'string' ? o.player : undefined,
              v: Number.isFinite(o.value) ? Number(o.value) : undefined,
              c: typeof o.color === 'string' ? o.color.slice(0, 16) : undefined,
              k: typeof o.kind === 'string' ? o.kind.slice(0, 24) : undefined,
            });
            break;
          }
          case 'spawnBolt': {
            const b = c.b || {};
            if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) break;
            const kind = clamp(Math.round(Number(b.kind) || 5), 0, 5);
            room.bolts.push({
              id: `cb${room['newId']('x')}`,
              x: Number(b.x),
              y: Number(b.y),
              z: Number(b.z) || 0,
              vx: clamp(Number(b.vx) || 0, -40, 40),
              vy: clamp(Number(b.vy) || 0, -40, 40),
              vz: clamp(Number(b.vz) || 0, -40, 40),
              k: kind,
              c: typeof b.color === 'string' ? b.color.slice(0, 16) : undefined,
              team: Number.isFinite(b.team) ? Number(b.team) : -1,
              owner: typeof b.owner === 'string' ? b.owner : undefined,
              r: clamp(Number(b.radius) || 0.3, 0.1, 2),
              ttl: clamp(Number(b.ttl) || 2.4, 0.1, 8),
              dmg: Number(b.damage) || 0,
            });
            break;
          }
          case 'removeBolt':
            room.bolts = room.bolts.filter((b) => b.id !== c.id);
            break;
          case 'spawnPickup': {
            const pk = c.p || {};
            if (!Number.isFinite(pk.x) || !Number.isFinite(pk.y)) break;
            const kind = ALLOWED_PICKUPS.has(String(pk.kind)) ? String(pk.kind) : 'custom';
            room.pickups.push({
              id: room['newId']('k'),
              x: Number(pk.x),
              y: Number(pk.y),
              z: Number(pk.z) || 0,
              k: kind as any,
              s: typeof pk.sub === 'string' ? pk.sub.slice(0, 16) : undefined,
              team: Number.isFinite(pk.team) ? Number(pk.team) : undefined,
              ttl: Number.isFinite(pk.ttl) && pk.ttl > 0 ? Number(pk.ttl) : undefined,
            });
            break;
          }
          case 'removePickup':
            room.pickups = room.pickups.filter((pk) => pk.id !== c.id);
            break;
          case 'knock': {
            const p = playersMap.get(String(c.id));
            if (p) {
              const o = c.opts || {};
              p.vx += clamp(Number(c.ix) || 0, -40, 40);
              p.vy += clamp(Number(c.iy) || 0, -40, 40);
              p.slideT = Math.max(p.slideT, clamp(Number(o.slide) || 0.34, 0, 2));
              if (o.stun) p.stunT = Math.max(p.stunT, clamp(Number(o.stun), 0, 5));
              if (o.pop) {
                p.vz = Math.max(p.vz, Number(o.pop));
                p.grounded = false;
              }
            }
            break;
          }
          case 'teleport': {
            const p = playersMap.get(String(c.id));
            if (p) {
              p.x = clamp(Number(c.x) || 0, 0.2, room.map.w - 0.2);
              p.y = clamp(Number(c.y) || 0, 0.2, room.map.h - 0.2);
              if (room.map.engine === '3d') p.z = clamp(Number(c.z) || 0, 0, 20);
              p.vx = p.vy = 0;
            }
            break;
          }
          case 'damage': {
            const target = playersMap.get(String(c.id));
            const source = c.sourceId ? playersMap.get(String(c.sourceId)) || null : null;
            if (target) hitPlayer(room, target, clamp(Number(c.amount) || 0, 0, 500), source);
            break;
          }
          case 'heal': {
            const p = playersMap.get(String(c.id));
            if (p && p.alive) p.hp = Math.min(p.maxHp, p.hp + clamp(Number(c.amount) || 0, 0, 500));
            break;
          }
          case 'respawn': {
            const p = playersMap.get(String(c.id));
            if (p) {
              if (c.x === null || c.y === null) respawnPlayer(room, p);
              else respawnPlayer(room, p, Number(c.x), Number(c.y));
            }
            break;
          }
          case 'finish': {
            const r = c.r || {};
            this.finishReq = {
              winnerTeam: r.winnerTeam === 0 || r.winnerTeam === 1 ? r.winnerTeam : null,
              winnerId: typeof r.winnerId === 'string' ? r.winnerId : null,
              reason: 'target',
            };
            break;
          }
          case 'log':
            if (process.env.MAYDAN_DEBUG_CUSTOM) console.log('[custom]', c.m);
            break;
        }
      } catch (err) {
        this.warn(`command ${c.c}: ${String(err)}`);
      }
    }

    // 3. zones & hud
    if (Array.isArray(result.zones)) {
      const zones: ZoneView[] = [];
      for (let i = 0; i < Math.min(result.zones.length, 40); i++) {
        const z = result.zones[i] || {};
        if (!Number.isFinite(z.x) || !Number.isFinite(z.y)) continue;
        zones.push({
          id: String(z.id || `cz${i + 1}`).slice(0, 24),
          k: (typeof z.kind === 'string' ? z.kind : typeof z.k === 'string' ? z.k : 'custom') as any,
          x: Number(z.x),
          y: Number(z.y),
          z: Number.isFinite(z.z) ? Number(z.z) : undefined,
          r: clamp(Number(z.r) || 1.5, 0.2, 8),
          team: Number.isFinite(z.team) ? Number(z.team) : undefined,
          color: typeof z.color === 'string' ? z.color.slice(0, 16) : undefined,
          p: Number.isFinite(z.progress) ? clamp(Number(z.progress), 0, 1) : Number.isFinite(z.p) ? clamp(Number(z.p), 0, 1) : undefined,
          o: Number.isFinite(z.owner) ? Number(z.owner) : Number.isFinite(z.o) ? Number(z.o) : undefined,
        });
      }
      room.zones = zones;
      this.rawZones = result.zones;
    }
    if (result.hud && typeof result.hud === 'object') {
      let safe: any;
      try {
        const s = JSON.stringify(result.hud);
        safe = s.length > 4000 ? {} : JSON.parse(s);
      } catch {
        safe = {};
      }
      this.hud = safe;
    }
    void dt;
  }

  private flush(): void {
    if (this.finishReq) {
      const req = this.finishReq;
      this.finishReq = null;
      this.room.finish(req);
    }
  }

  private updateDynamic(dt: number): void {
    const room = this.room;
    const engine = room.map.engine;
    const keepBolts = [];
    for (const b of room.bolts) {
      b.ttl -= dt;
      if (b.ttl <= 0) continue;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (engine === '3d' && b.k !== 3 && b.k !== 4) {
        b.vz -= 15 * dt;
        b.z += b.vz * dt;
        if (b.z < 0) continue;
      }
      if (circleBlocked(room.map, b.x, b.y, b.r * 0.45, false)) {
        room.fx({ t: 'pop', x: b.x, y: b.y, z: b.z, c: b.c });
        continue;
      }
      keepBolts.push(b);
    }
    room.bolts = keepBolts;
    room.pickups = room.pickups.filter((pk) => {
      if (pk.ttl !== undefined) {
        pk.ttl -= dt;
        if (pk.ttl <= 0) return false;
      }
      return true;
    });
  }

  private botAI(p: ServerPlayer, dt: number): void {
    const room = this.room;
    botTickStart(p, dt);
    const b = p.brain;
    if (b.attackT > 0) b.attackT -= dt;
    if (b.dashT > 0) b.dashT -= dt;
    let target: { x: number; y: number } | null = null;
    let d = Infinity;
    let enemy: ServerPlayer | null = null;
    for (const q of room.playersMap.values()) {
      if (!q.alive || q.id === p.id) continue;
      if (room.teamsOn && q.team === p.team) continue;
      const dd = Math.hypot(q.x - p.x, q.y - p.y);
      if (dd < d) {
        d = dd;
        enemy = q;
      }
    }
    if (enemy) {
      target = { x: enemy.x, y: enemy.y };
      if (d < 2.1 && b.attackT <= 0) {
        p.input.atk = true;
        b.attackT = 0.75;
      }
    }
    if (!target) {
      const pk = room.pickups[0];
      target = pk ? { x: pk.x, y: pk.y } : { x: room.map.w / 2, y: room.map.h / 2 };
    }
    botMoveTo(room, p, target.x, target.y, dt, { blockVoid: room.map.engine === '2d' });
    if (p.sup >= 100 && enemy && d < 5.5) p.input.sup = true;
    if (b.dashT <= 0 && enemy && d > 4) {
      p.input.dash = true;
      b.dashT = 2.4;
    }
  }

  tick(dt: number): void {
    const room = this.room;
    simulateBotQuestions(room, dt);
    for (const p of room.playersMap.values()) {
      if (p.alive && (p.isBot || !p.con)) this.botAI(p, dt);
    }
    stepPlayers(room, dt);
    applyInteractives(room, dt);
    this.updateDynamic(dt);
    for (const p of room.playersMap.values()) {
      if (!p.alive || !p.con) continue;
      if (pressed(p, 'atk')) this.call('attack', { pid: p.id }, 0);
      if (room.phase !== 'playing') break;
      if (pressed(p, 'dash')) this.call('dash', { pid: p.id }, 0);
      if (room.phase !== 'playing') break;
      if (pressed(p, 'sup')) this.call('super', { pid: p.id }, 0);
      if (room.phase !== 'playing') break;
    }
    if (room.phase === 'playing') this.call('tick', {}, dt);
    this.flush();
    // safety net: end the round when the time limit is reached even if the code forgot
    if (room.phase === 'playing' && room.modeTime >= room.settings.durationSec + 0.5) {
      const ps = [...room.playersMap.values()];
      if (room.teamsOn) {
        const a = ps.filter((p) => p.team === 0).reduce((n, p) => n + p.score, 0);
        const b = ps.filter((p) => p.team === 1).reduce((n, p) => n + p.score, 0);
        room.finish({ winnerTeam: a === b ? null : a > b ? 0 : 1, reason: 'time' });
      } else {
        const sorted = [...ps].sort((x, y) => y.score - x.score || y.qscore - x.qscore);
        room.finish({ winnerId: sorted[0]?.id ?? null, reason: 'time' });
      }
    }
  }

  onQuestion(p: ServerPlayer, correct: boolean): void {
    if (this.room.phase !== 'playing') return;
    this.call('question', { pid: p.id, correct }, 0);
    this.flush();
  }

  onKilled(victim: ServerPlayer, killer?: ServerPlayer): void {
    if (this.inKilled) return;
    this.inKilled = true;
    try {
      this.call('killed', { pid: victim.id, killerId: killer?.id || null }, 0);
      this.flush();
    } finally {
      this.inKilled = false;
    }
  }

  onEnd(): void {
    this.inKilled = true; // suppress further kill callbacks after end
  }

  snapshot(): Record<string, any> {
    return { custom: true, hud: this.hud };
  }
}

export function createCustomMode(room: Room): ModeInstance {
  const code = room.manager.customCode(room.gameId);
  const compiled = compileCustom(room.gameId, code);
  if (compiled.error) throw new Error(`custom game failed to compile: ${compiled.error}`);
  return new CustomModeInstance(room, code);
}
