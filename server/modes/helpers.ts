import type { Room } from '../rooms';
import type { ServerPlayer } from '../state';
import { copyInput, emptyInput, type Bolt } from '../state';
import type { MapData, InputFrame } from '../../shared/types';
import {
  ST_BOOST,
  ST_SHIELD,
  ST_SLOW,
  ST_INVULN,
  ST_STUN,
  ST_RAPID,
  ST_SLIDE,
  ANIM_HIT,
  PLAYER_RADIUS_2D,
  PLAYER_RADIUS_3D,
  QUESTION_SUPER,
  SUPER_MAX,
} from '../../shared/types';
import { stepMotion, hasLineOfSight, circleBlocked } from '../../shared/motion';
import { clamp } from '../../shared/rng';

// ─── bolts ──────────────────────────────────────────────────────────────────

export function addBolt(room: Room, b: Omit<Bolt, 'id'>): Bolt {
  const bolt: Bolt = { ...b, id: room.newId('x') };
  room.bolts.push(bolt);
  return bolt;
}

// ─── input helpers ──────────────────────────────────────────────────────────

export function pressed(p: ServerPlayer, k: 'atk' | 'jump' | 'dash' | 'sup'): boolean {
  return !!p.input[k] && !p.prevInput[k];
}

export function held(p: ServerPlayer, k: 'atk' | 'jump' | 'dash' | 'sup'): boolean {
  return !!p.input[k];
}

// ─── timers & status ────────────────────────────────────────────────────────

export function decTimers(p: ServerPlayer, dt: number): void {
  if (p.boostT > 0) p.boostT = Math.max(0, p.boostT - dt);
  if (p.slowT > 0) p.slowT = Math.max(0, p.slowT - dt);
  if (p.shieldT > 0) p.shieldT = Math.max(0, p.shieldT - dt);
  if (p.rapidT > 0) p.rapidT = Math.max(0, p.rapidT - dt);
  if (p.invulnT > 0) p.invulnT = Math.max(0, p.invulnT - dt);
  if (p.stunT > 0) p.stunT = Math.max(0, p.stunT - dt);
  if (p.slideT > 0) p.slideT = Math.max(0, p.slideT - dt);
  if (p.hitT > 0) p.hitT = Math.max(0, p.hitT - dt);
  if (p.supLockT > 0) p.supLockT = Math.max(0, p.supLockT - dt);
  if (p.animT > 0) {
    p.animT = Math.max(0, p.animT - dt);
    if (p.animT === 0) p.anim = 0;
  }
}

export function computeSP(p: ServerPlayer): number {
  if (!p.alive || p.stunT > 0) return 0;
  let s = p.speedMul || 1;
  if (p.boostT > 0) s *= 1.22;
  if (p.slowT > 0) s *= 0.72;
  return clamp(s, 0, 2.8);
}

export function computeST(p: ServerPlayer): number {
  let st = p.extraBits || 0;
  if (p.boostT > 0) st |= ST_BOOST;
  if (p.slowT > 0) st |= ST_SLOW;
  if (p.shieldT > 0) st |= ST_SHIELD;
  if (p.rapidT > 0) st |= ST_RAPID;
  if (p.invulnT > 0) st |= ST_INVULN;
  if (p.stunT > 0) st |= ST_STUN;
  if (p.slideT > 0) st |= ST_SLIDE;
  return st;
}

export function setAnim(p: ServerPlayer, anim: number, dur: number): void {
  p.anim = anim;
  p.animT = Math.max(p.animT, dur);
}

// ─── movement ───────────────────────────────────────────────────────────────

export function stepPlayers(
  room: Room,
  dt: number,
  opts: {
    speedMul?: (p: ServerPlayer) => number;
    canJump?: boolean;
    blockVoid?: boolean;
    moveFilter?: (p: ServerPlayer) => boolean;
  } = {},
): void {
  const engine = room.map.engine;
  const radius = engine === '3d' ? PLAYER_RADIUS_3D : PLAYER_RADIUS_2D;
  for (const p of room.playersMap.values()) {
    if (!p.alive) continue;
    if (opts.moveFilter && !opts.moveFilter(p)) continue;
    const mul = opts.speedMul ? opts.speedMul(p) : 1;
    const speed = room.game.speed * Math.max(0, computeSP(p) * mul);
    const slide = p.slideT > 0;
    stepMotion(
      p,
      { mx: p.input.mx, my: p.input.my, jump: pressed(p, 'jump') },
      dt,
      room.map,
      {
        engine,
        speed,
        radius,
        canJump: opts.canJump ?? (engine === '3d'),
        blockVoid: !!opts.blockVoid,
        slide,
      },
    );
  }
}

/** Teleporters & heal pads (boost & jump pads are handled in shared stepMotion). */
export function applyInteractives(room: Room, dt: number): void {
  const list = room.map.interactives;
  for (const p of room.playersMap.values()) {
    if (!p.alive) continue;
    if (p.tpCd > 0) p.tpCd -= dt;
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      const dx = p.x - it.x;
      const dy = p.y - it.y;
      const rr = it.r + 0.12;
      const d2 = dx * dx + dy * dy;
      if (d2 > rr * rr) continue;
      if (it.type === 'heal') {
        if (p.hp < p.maxHp) p.hp = Math.min(p.maxHp, p.hp + 9 * dt);
      } else if (it.type === 'tp' && p.tpCd <= 0) {
        const dest = list.find((o) => o.type === 'tp' && o.pair === it.pair && o.id !== it.id);
        if (dest) {
          room.fx({ t: 'tp', x: p.x, y: p.y, p: p.id });
          p.x = dest.x;
          p.y = dest.y;
          p.vx = 0;
          p.vy = 0;
          p.padT = 0.2;
          p.tpCd = 1.7;
          room.fx({ t: 'tp', x: dest.x, y: dest.y, p: p.id });
        }
      }
    }
  }
}

// ─── combat ─────────────────────────────────────────────────────────────────

export function heal(p: ServerPlayer, amount: number): void {
  if (!p.alive) return;
  p.hp = Math.min(p.maxHp, p.hp + amount);
}

/** Apply an impulse on the ground plane. */
export function knock(
  p: ServerPlayer,
  ix: number,
  iy: number,
  opts: { stun?: number; slide?: number; pop?: number } = {},
): void {
  if (!p.alive) return;
  p.vx += ix;
  p.vy += iy;
  const slide = opts.slide ?? 0.34;
  p.slideT = Math.max(p.slideT, slide);
  if (opts.stun && opts.stun > 0) p.stunT = Math.max(p.stunT, opts.stun);
  if (opts.pop && opts.pop > 0) {
    p.vz = Math.max(p.vz, opts.pop);
    p.grounded = false;
    if (p.z < 0.02) p.z = 0.02;
  }
}

/**
 * Deal damage. Returns true when the target was hit. Handles shields, hit fx,
 * death and notifies the mode via onKilled.
 */
export function hitPlayer(
  room: Room,
  target: ServerPlayer,
  dmg: number,
  source: ServerPlayer | null,
  opts: { ignoreInvuln?: boolean } = {},
): boolean {
  if (!target.alive) return false;
  if (target.invulnT > 0 && !opts.ignoreInvuln) return false;
  if (source && source.id === target.id) return false;
  let d = dmg;
  if (target.shieldT > 0) d *= 0.5;
  target.hp -= d;
  target.hitT = 0.2;
  target.anim = ANIM_HIT;
  target.animT = 0.22;
  if (source) {
    target.lastHitBy = source.id;
    target.lastHitAt = room.modeTime;
  }
  room.fx({ t: 'hit', x: target.x, y: target.y, z: target.z, p: target.id, v: Math.round(d) });
  if (target.hp <= 0) {
    target.hp = 0;
    target.alive = false;
    target.deaths++;
    target.vx = target.vy = target.vz = 0;
    target.grounded = true;
    target.z = 0;
    target.boostT = target.slowT = target.shieldT = target.rapidT = 0;
    target.stunT = target.slideT = 0;
    room.fx({ t: 'death', x: target.x, y: target.y, z: target.z, p: target.id });
    if (source) source.kills++;
    room.mode.onKilled?.(target, source || undefined);
    return true;
  }
  return false;
}

// ─── spawns ─────────────────────────────────────────────────────────────────

export interface SpawnPoint {
  x: number;
  y: number;
  dir: number;
}

export function pickSpawn(room: Room, p: ServerPlayer): SpawnPoint {
  const list = room.map.spawns;
  let cands = room.teamsOn ? list.filter((s) => s.team === p.team) : list.filter((s) => s.team === -1);
  if (!cands.length) cands = room.teamsOn ? list.filter((s) => s.team === p.team) : list;
  if (!cands.length) cands = list;
  if (!cands.length) {
    return { x: room.map.w / 2, y: room.map.h / 2, dir: 0 };
  }
  // random spawn: sample a few points and prefer one far from living rivals
  const others = [...room.playersMap.values()].filter((q) => q.id !== p.id && q.alive);
  let best = cands[Math.floor(Math.random() * cands.length)];
  if (others.length) {
    let bestScore = -Infinity;
    const samples = Math.min(cands.length + 2, 8);
    for (let k = 0; k < samples; k++) {
      const c = cands[Math.floor(Math.random() * cands.length)];
      let nearest = 12;
      for (const q of others) nearest = Math.min(nearest, Math.hypot(q.x - c.x, q.y - c.y));
      const occupied = nearest < 0.9;
      const score = (occupied ? -40 : 0) + nearest + Math.random() * 1.2;
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
  }
  let dir = best.dir;
  if (dir === undefined) {
    if (room.teamsOn) dir = p.team === 0 ? 0 : Math.PI;
    else dir = Math.atan2(room.map.h / 2 - best.y, room.map.w / 2 - best.x);
  }
  return { x: best.x, y: best.y, dir };
}

export function placeAtSpawn(room: Room, p: ServerPlayer): void {
  const sp = room.teamsOn ? room.map.spawns.find((s) => s.team === p.team) : undefined;
  void sp;
  const pt = pickSpawn(room, p);
  p.x = pt.x;
  p.y = pt.y;
  p.z = 0;
  p.vx = p.vy = p.vz = 0;
  p.dir = pt.dir;
  p.grounded = true;
  p.padT = 0;
}

export function respawnPlayer(room: Room, p: ServerPlayer, x?: number, y?: number, dir?: number): void {
  if (x === undefined || y === undefined) {
    const sp = pickSpawn(room, p);
    x = sp.x;
    y = sp.y;
    if (dir === undefined) dir = sp.dir;
  }
  p.x = x;
  p.y = y;
  p.z = 0;
  p.vx = p.vy = p.vz = 0;
  p.grounded = true;
  p.padT = 0;
  p.alive = true;
  p.hp = p.maxHp;
  p.respawnT = 0;
  p.boostT = 0;
  p.slowT = 0;
  p.stunT = 0;
  p.slideT = 0;
  p.invulnT = 1.2;
  p.tpCd = 0.6;
  p.anim = 0;
  p.animT = 0;
  if (dir !== undefined) p.dir = dir;
  room.fx({ t: 'spawn', x: p.x, y: p.y, p: p.id });
}

export function updateRespawns(room: Room, dt: number, cb?: (p: ServerPlayer) => void): void {
  for (const p of room.playersMap.values()) {
    if (p.alive || p.respawnT <= 0) continue;
    p.respawnT -= dt;
    if (p.respawnT <= 0) {
      p.respawnT = 0;
      respawnPlayer(room, p);
      cb?.(p);
    }
  }
}

// ─── super & questions ──────────────────────────────────────────────────────

export function trySuper(p: ServerPlayer): boolean {
  if (!p.alive || p.stunT > 0 || p.sup < SUPER_MAX || p.supLockT > 0) return false;
  p.sup = 0;
  p.supLockT = 0.9; // universal cast lock (prevents same-frame spam with infinite energy)
  setAnim(p, 4, 0.6);
  p.extraBits |= 64;
  return true;
}

export interface AnswerOutcome {
  correct: boolean;
}

/**
 * Answering questions is ONLY the way to charge Super (the arena energy):
 * no points, no heal, no speed changes. Correct = +Super energy for abilities,
 * wrong = nothing. This is the Gimkit-style energy economy.
 */
export function applyAnswer(room: Room, p: ServerPlayer, correct: boolean): AnswerOutcome {
  if (correct) {
    p.correct++;
    p.sup = Math.min(SUPER_MAX, p.sup + QUESTION_SUPER);
    room.mode.onQuestion?.(p, true);
    return { correct: true };
  }
  p.wrong++;
  p.qCdUntil = Math.max(p.qCdUntil, Date.now() + 1500);
  room.mode.onQuestion?.(p, false);
  return { correct: false };
}

/** Bots answer questions on their own so the leaderboard stays lively. */
export function simulateBotQuestions(room: Room, dt: number): void {
  if (room.settings.infiniteEnergy) return; // nobody needs to answer when energy is infinite
  const hasQuiz = room.quiz.questions.length > 0;
  for (const p of room.playersMap.values()) {
    if (!p.isBot) continue;
    const b = p.brain;
    b.qT -= dt;
    if (b.qT > 0) continue;
    b.qT = 4.2 + Math.random() * 4.6;
    if (!hasQuiz || p.mode.eliminated || (!p.alive && p.respawnT <= 0)) continue;
    const acc = p.diff === 0 ? 0.42 : p.diff === 2 ? 0.82 : 0.62;
    const ok = Math.random() < acc;
    applyAnswer(room, p, ok);
    if (ok) room.fx({ t: 'qok', x: p.x, y: p.y, p: p.id });
  }
}

// ─── target helpers ─────────────────────────────────────────────────────────

export function isEnemy(room: Room, a: ServerPlayer, b: ServerPlayer): boolean {
  if (a.id === b.id) return false;
  if (room.teamsOn) return a.team !== b.team;
  return true;
}

export interface EnemyHit {
  p: ServerPlayer;
  dist: number;
}

export function nearestEnemy(
  room: Room,
  p: ServerPlayer,
  opts: { maxDist?: number; los?: boolean; aliveOnly?: boolean } = {},
): EnemyHit | null {
  const maxD = opts.maxDist ?? Infinity;
  let best: ServerPlayer | null = null;
  let bestD = maxD * maxD;
  for (const q of room.playersMap.values()) {
    if (opts.aliveOnly !== false && !q.alive) continue;
    if (!isEnemy(room, p, q)) continue;
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const d2 = dx * dx + dy * dy;
    if (d2 >= bestD) continue;
    if (opts.los && !hasLineOfSight(room.map, p.x, p.y, q.x, q.y, false, 0.18)) continue;
    bestD = d2;
    best = q;
  }
  if (!best) return null;
  return { p: best, dist: Math.sqrt(bestD) };
}

export function enemiesInRadius(
  room: Room,
  p: ServerPlayer,
  x: number,
  y: number,
  r: number,
): EnemyHit[] {
  const out: EnemyHit[] = [];
  for (const q of room.playersMap.values()) {
    if (!q.alive || !isEnemy(room, p, q)) continue;
    const dx = q.x - x;
    const dy = q.y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 <= r * r) out.push({ p: q, dist: Math.sqrt(d2) });
  }
  return out;
}

/** Nearest enemy in line of sight for auto-aim. */
export function autoTarget(room: Room, p: ServerPlayer, maxDist: number, requireLOS = true): EnemyHit | null {
  return nearestEnemy(room, p, { maxDist, los: requireLOS, aliveOnly: true });
}

// ─── pathfinding ────────────────────────────────────────────────────────────

interface PathOpts {
  blockVoid?: boolean;
}

/** A* on the tile grid. Returns smoothed world-space waypoints (excluding the start). */
export function findPath(map: MapData, x0: number, y0: number, x1: number, y1: number, opts: PathOpts = {}): { x: number; y: number }[] {
  const cols = map.cols;
  const rows = map.rows;
  const tile = map.tile;
  const walls = map.walls;
  const blockVoid = opts.blockVoid ?? true;

  const solid = (cx: number, cy: number): boolean => {
    if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) return true;
    const w = walls[cy * cols + cx];
    return w === 1 || (blockVoid && w === 2);
  };
  const nearestFree = (cx: number, cy: number): { cx: number; cy: number } | null => {
    if (!solid(cx, cy)) return { cx, cy };
    for (let r = 1; r <= 5; r++) {
      let best: { cx: number; cy: number } | null = null;
      let bd = Infinity;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = cx + dx;
          const y = cy + dy;
          if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
          if (solid(x, y)) continue;
          const d = dx * dx + dy * dy;
          if (d < bd) {
            bd = d;
            best = { cx: x, cy: y };
          }
        }
      }
      if (best) return best;
    }
    return null;
  };

  let scx = clamp(Math.floor(x0 / tile), 0, cols - 1);
  let scy = clamp(Math.floor(y0 / tile), 0, rows - 1);
  const gcxRaw = clamp(Math.floor(x1 / tile), 0, cols - 1);
  const gcyRaw = clamp(Math.floor(y1 / tile), 0, rows - 1);
  const s = nearestFree(scx, scy);
  const g = nearestFree(gcxRaw, gcyRaw);
  if (!s || !g) return [{ x: x1, y: y1 }];
  scx = s.cx;
  scy = s.cy;
  const gcx = g.cx;
  const gcy = g.cy;

  const start = scy * cols + scx;
  const goal = gcy * cols + gcx;
  if (start === goal) {
    return [{ x: x1, y: y1 }];
  }

  const n = cols * rows;
  const gScore = new Float32Array(n).fill(Infinity);
  const fScore = new Float32Array(n).fill(Infinity);
  const came = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const inOpen = new Uint8Array(n);
  const heap: number[] = [];

  const hx = (i: number) => i % cols;
  const hy = (i: number) => (i / cols) | 0;
  const heur = (i: number) => {
    const dx = Math.abs(hx(i) - gcx);
    const dy = Math.abs(hy(i) - gcy);
    return Math.max(dx, dy) + 0.4142 * Math.min(dx, dy);
  };
  const less = (a: number, b: number) => fScore[a] < fScore[b] || (fScore[a] === fScore[b] && a < b);
  const push = (i: number) => {
    heap.push(i);
    let k = heap.length - 1;
    while (k > 0) {
      const par = (k - 1) >> 1;
      if (!less(heap[k], heap[par])) break;
      [heap[k], heap[par]] = [heap[par], heap[k]];
      k = par;
    }
    inOpen[i] = 1;
  };
  const pop = (): number => {
    const top = heap[0];
    const last = heap.pop()!;
    inOpen[top] = 0;
    if (heap.length > 0) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        const l = k * 2 + 1;
        const r = l + 1;
        let m = k;
        if (l < heap.length && less(heap[l], heap[m])) m = l;
        if (r < heap.length && less(heap[r], heap[m])) m = r;
        if (m === k) break;
        [heap[k], heap[m]] = [heap[m], heap[k]];
        k = m;
      }
    }
    return top;
  };

  gScore[start] = 0;
  fScore[start] = heur(start);
  push(start);

  const dirs = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, 1.4142],
    [1, -1, 1.4142],
    [-1, 1, 1.4142],
    [-1, -1, 1.4142],
  ];

  let found = false;
  let guard = 0;
  while (heap.length > 0 && guard++ < 6000) {
    const cur = pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (cur === goal) {
      found = true;
      break;
    }
    const cx = hx(cur);
    const cy = hy(cur);
    for (const [dx, dy, cost] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      if (solid(nx, ny)) continue;
      if (dx !== 0 && dy !== 0) {
        if (solid(cx + dx, cy) || solid(cx, cy + dy)) continue;
      }
      const ni = ny * cols + nx;
      if (closed[ni]) continue;
      const tentative = gScore[cur] + cost;
      if (tentative < gScore[ni]) {
        came[ni] = cur;
        gScore[ni] = tentative;
        fScore[ni] = tentative + heur(ni);
        push(ni);
      }
    }
  }

  if (!found) return [{ x: x1, y: y1 }];

  // reconstruct cells
  const cells: number[] = [];
  let cur = goal;
  let safety = 0;
  while (cur !== -1 && cur !== start && safety++ < 4000) {
    cells.push(cur);
    cur = came[cur];
  }
  cells.reverse();
  if (!cells.length) return [{ x: x1, y: y1 }];

  const pts: { x: number; y: number }[] = cells.map((i) => ({
    x: (hx(i) + 0.5) * tile,
    y: (hy(i) + 0.5) * tile,
  }));
  // if the requested goal itself is standable, end exactly there
  const targetBlocked = solid(gcxRaw, gcyRaw);
  if (!targetBlocked) pts[pts.length - 1] = { x: x1, y: y1 };

  // string pulling with a padded line of sight
  const pad = tile >= 2 ? 0.56 : 0.38;
  const smooth: { x: number; y: number }[] = [];
  let anchor = { x: x0, y: y0 };
  let i = 0;
  while (i < pts.length) {
    let far = i;
    for (let j = pts.length - 1; j > i; j--) {
      if (hasLineOfSight(map, anchor.x, anchor.y, pts[j].x, pts[j].y, blockVoid, pad)) {
        far = j;
        break;
      }
    }
    smooth.push(pts[far]);
    anchor = pts[far];
    i = far + 1;
  }
  return smooth;
}

/** Per-tick bot bookkeeping: stuck detection & strafe timers. Call once per bot per tick. */
export function botTickStart(p: ServerPlayer, dt: number): void {
  const b = p.brain;
  b.stuckT += dt;
  if (b.strafeT > 0) b.strafeT -= dt;
  if (b.stuckT >= 0.5) {
    const moved = Math.hypot(p.x - b.lastX, p.y - b.lastY);
    if (moved < 0.22 && (p.input.mx !== 0 || p.input.my !== 0 || b.strafeT <= 0)) {
      b.strafeT = 0.45;
      b.strafeSign = Math.random() < 0.5 ? -1 : 1;
      b.path = [];
      b.pathT = 0;
    }
    b.stuckT = 0;
    b.lastX = p.x;
    b.lastY = p.y;
  }
}

/**
 * Set bot movement input toward (tx, ty) using A* path following.
 * Returns the direct distance to the target.
 */
export function botMoveTo(
  room: Room,
  p: ServerPlayer,
  tx: number,
  ty: number,
  dt: number,
  opts: { stopDist?: number; blockVoid?: boolean } = {},
): number {
  const dx0 = tx - p.x;
  const dy0 = ty - p.y;
  const dist = Math.hypot(dx0, dy0);
  const stop = opts.stopDist ?? 0.25;
  if (dist <= stop) {
    p.input.mx = 0;
    p.input.my = 0;
    return 0;
  }
  const tile = room.map.tile;
  const tcx = Math.floor(tx / tile);
  const tcy = Math.floor(ty / tile);
  const key = `${tcx},${tcy},${opts.blockVoid ? 1 : 0}`;
  const b = p.brain;
  b.pathT -= dt;
  if (b.pathKey !== key || b.pathT <= 0 || b.path.length === 0) {
    b.pathKey = key;
    b.pathT = 0.35 + Math.random() * 0.2;
    b.path = findPath(room.map, p.x, p.y, tx, ty, { blockVoid: opts.blockVoid ?? true });
  }
  while (b.path.length > 0 && Math.hypot(b.path[0].x - p.x, b.path[0].y - p.y) < 0.44) b.path.shift();
  let wx = tx;
  let wy = ty;
  if (b.path.length > 0) {
    wx = b.path[0].x;
    wy = b.path[0].y;
  }
  let dx = wx - p.x;
  let dy = wy - p.y;
  let d = Math.hypot(dx, dy) || 1;
  dx /= d;
  dy /= d;
  if (dist < 1.6 && hasLineOfSight(room.map, p.x, p.y, tx, ty, opts.blockVoid ?? true, 0.3)) {
    dx = dx0 / dist;
    dy = dy0 / dist;
  }
  // unstick: strafe perpendicular for a moment
  if (b.strafeT > 0) {
    const sx = -dy * b.strafeSign;
    const sy = dx * b.strafeSign;
    const nx = dx * 0.35 + sx;
    const ny = dy * 0.35 + sy;
    const l = Math.hypot(nx, ny) || 1;
    dx = nx / l;
    dy = ny / l;
  }
  p.input.mx = dx;
  p.input.my = -dy;
  return dist;
}

/** Inject a fresh zeroed bot input (called by Room before mode.tick AI runs). */
export function resetBotInput(p: ServerPlayer): void {
  p.input = emptyInput(p.input.seq + 1);
}

export function copyPlayerInput(p: ServerPlayer): InputFrame {
  return copyInput(p.input);
}

// ─── geometry helpers ───────────────────────────────────────────────────────

export function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by);
}

export function normAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function angleBetween(a: number, b: number): number {
  return Math.abs(normAngle(a - b));
}

export function circleFree(map: MapData, x: number, y: number, r: number): boolean {
  return !circleBlocked(map, x, y, r, true);
}

export function randomFloorPoint(room: Room, rng: () => number = Math.random, margin = 1.2): { x: number; y: number } {
  const map = room.map;
  for (let t = 0; t < 120; t++) {
    const cx = 1 + Math.floor(rng() * (map.cols - 2));
    const cy = 1 + Math.floor(rng() * (map.rows - 2));
    const idx = cy * map.cols + cx;
    if (map.walls[idx] !== 0) continue;
    const x = (cx + 0.5) * map.tile;
    const y = (cy + 0.5) * map.tile;
    if (circleFree(map, x, y, margin)) return { x, y };
  }
  return { x: map.w / 2, y: map.h / 2 };
}
