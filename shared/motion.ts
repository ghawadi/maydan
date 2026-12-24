// Deterministic movement & collision shared by the authoritative server and
// the client-side predictor. Both sides call stepMotion() with the exact same
// inputs, map data and speed multiplier to keep local movement instant.

import type { Engine, MapData } from './types';
import { GRAVITY, JUMP_V } from './types';

export interface MotionActor {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  dir: number;
  /** pad re-trigger cooldown timer (seconds) */
  padT: number;
}

export interface MotionInput {
  mx: number;
  my: number;
  /** jump was *pressed* this frame */
  jump: boolean;
}

export interface MotionParams {
  engine: Engine;
  /** effective top speed (base speed * status multiplier). 0 = rooted. */
  speed: number;
  radius: number;
  canJump?: boolean;
  /** treat void tiles (2) as solid — used in lobby preview */
  blockVoid?: boolean;
  /** knocked / dashing: input acceleration disabled, low friction */
  slide?: boolean;
}

export function tileAt(map: MapData, x: number, y: number): number {
  const cx = Math.floor(x / map.tile);
  const cy = Math.floor(y / map.tile);
  if (cx < 0 || cy < 0 || cx >= map.cols || cy >= map.rows) return 1;
  return map.walls[cy * map.cols + cx];
}

/** True if (x, y) is void (tile 2) or outside the map. */
export function isVoidAt(map: MapData, x: number, y: number): boolean {
  return tileAt(map, x, y) !== 0;
}

export function tileSolid(map: MapData, cx: number, cy: number, blockVoid: boolean): boolean {
  if (cx < 0 || cy < 0 || cx >= map.cols || cy >= map.rows) return true;
  const v = map.walls[cy * map.cols + cx];
  return v === 1 || (blockVoid && v === 2);
}

/** Circle approximated by its bounding box against the tile grid. */
export function circleBlocked(map: MapData, x: number, y: number, r: number, blockVoid: boolean): boolean {
  const t = map.tile;
  const x0 = Math.floor((x - r) / t);
  const x1 = Math.floor((x + r) / t);
  const y0 = Math.floor((y - r) / t);
  const y1 = Math.floor((y + r) / t);
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      if (tileSolid(map, cx, cy, blockVoid)) return true;
    }
  }
  return false;
}

/** Line of sight walk between two world points (blocked by walls, optionally void). */
export function hasLineOfSight(
  map: MapData,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  blockVoid = false,
  pad = 0.15,
): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const d = Math.hypot(dx, dy);
  if (d < 0.001) return true;
  const stepLen = Math.max(0.2, map.tile * 0.22);
  const steps = Math.ceil(d / stepLen);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = x0 + dx * t;
    const y = y0 + dy * t;
    if (circleBlocked(map, x, y, pad, blockVoid)) return false;
  }
  return true;
}

function approach(v: number, target: number, maxDelta: number): number {
  const d = target - v;
  if (Math.abs(d) <= maxDelta) return target;
  return v + Math.sign(d) * maxDelta;
}

/**
 * Advance one actor by dt seconds. Mutates actor in place.
 */
export function stepMotion(a: MotionActor, input: MotionInput, dt: number, map: MapData, params: MotionParams): void {
  if (a.padT > 0) a.padT = Math.max(0, a.padT - dt);

  // input: my > 0 means "up / forward" which is -y in world space for 2D and 3D.
  let mx = input.mx;
  let my = input.my;
  const len = Math.hypot(mx, my);
  let ix = 0;
  let iy = 0;
  if (len > 0.12) {
    const inv = len > 1 ? 1 / len : 1;
    ix = mx * inv;
    iy = -my * inv;
    const l2 = Math.hypot(ix, iy);
    if (l2 > 1) {
      ix /= l2;
      iy /= l2;
    }
  }

  const moving = ix !== 0 || iy !== 0;
  const slide = !!params.slide;
  const speed = params.speed;

  if (moving && speed > 0 && !slide) {
    a.dir = Math.atan2(iy, ix);
  }

  // Boost pads multiply top speed.
  let top = speed;
  if (top > 0) {
    for (let i = 0; i < map.interactives.length; i++) {
      const it = map.interactives[i];
      if (it.type !== 'boost') continue;
      const dx = a.x - it.x;
      const dy = a.y - it.y;
      const rr = it.r + params.radius * 0.55;
      if (dx * dx + dy * dy <= rr * rr) {
        top *= 1.36;
        break;
      }
    }
  }

  const isAir = params.engine === '3d' && !a.grounded;
  const accel = slide ? 0 : (isAir ? 26 : 66);
  const decel = slide ? (isAir ? 10 : 15) : isAir ? 14 : 58;
  const tvx = moving && !slide ? ix * top : 0;
  const tvy = moving && !slide ? iy * top : 0;
  const rate = (moving && !slide && top > 0 ? accel : decel) * dt;
  a.vx = approach(a.vx, tvx, rate);
  a.vy = approach(a.vy, tvy, rate);

  // ── 3D vertical motion ──
  if (params.engine === '3d') {
    if (input.jump && a.grounded && params.canJump !== false && speed > 0) {
      a.vz = JUMP_V;
      a.grounded = false;
      if (a.z < 0.01) a.z = 0.02;
    }
    if (!a.grounded) {
      a.vz -= GRAVITY * dt;
      a.z += a.vz * dt;
      if (a.z <= 0) {
        a.z = 0;
        a.vz = 0;
        a.grounded = true;
      }
    }
  } else {
    a.z = 0;
    a.vz = 0;
    a.grounded = true;
  }

  // ── horizontal movement with axis separated collision ──
  const blockVoid = !!params.blockVoid;
  const r = params.radius;
  let nx = a.x + a.vx * dt;
  if (circleBlocked(map, nx, a.y, r, blockVoid)) {
    // try to slide up to the wall
    nx = a.x;
    a.vx = 0;
  }
  let ny = a.y + a.vy * dt;
  if (circleBlocked(map, nx, ny, r, blockVoid)) {
    ny = a.y;
    a.vy = 0;
  }
  a.x = nx;
  a.y = ny;

  // ── jump pads ──
  if (speed > 0 && !slide && a.padT <= 0) {
    for (let i = 0; i < map.interactives.length; i++) {
      const it = map.interactives[i];
      if (it.type !== 'jumppad') continue;
      const dx = a.x - it.x;
      const dy = a.y - it.y;
      const rr = it.r + r * 0.45;
      if (dx * dx + dy * dy > rr * rr) continue;
      if (params.engine === '3d' && !a.grounded) continue;
      const ang = it.dir ?? 0;
      if (params.engine === '2d') {
        a.vx = Math.cos(ang) * 19;
        a.vy = Math.sin(ang) * 19;
        a.dir = ang;
        a.padT = 0.7;
      } else {
        a.vz = JUMP_V * 1.3;
        a.vx += Math.cos(ang) * 7;
        a.vy += Math.sin(ang) * 7;
        a.grounded = false;
        if (a.z < 0.01) a.z = 0.02;
        a.padT = 0.8;
      }
      break;
    }
  }
}
