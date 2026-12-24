// Procedural map generation. Every game session gets a fresh, seeded,
// connected map with randomized interactive objects.

import type { Engine, MapData, MapInteractive, MapSpawn } from '../shared/types';
import { hashString, mulberry32, type Rng, clamp } from '../shared/rng';
import { getGame } from '../shared/games';

export interface CustomMapConfig {
  engine: Engine;
  theme: string;
  cols?: number;
  rows?: number;
  density?: number;
  teams?: boolean;
}

export interface ArenaOpts {
  cols: number;
  rows: number;
  tile: number;
  theme: string;
  engine: Engine;
  clusters: number;
  sym: 'rot' | 'mirrorX' | 'both' | 'none';
  centerClear: number;
  border: number;
  /** circles (tile coordinates) that must stay free of obstacles */
  reserved?: { x: number; y: number; r: number }[];
  /** tile-coord rectangles that must stay floor */
  bands?: { x0: number; x1: number; y0: number; y1: number }[];
  /** circles forced to floor after stamping */
  clearCircles?: { x: number; y: number; r: number }[];
  /** max cluster stamp size */
  maxSize?: number;
}

export interface Arena {
  cols: number;
  rows: number;
  tile: number;
  theme: string;
  engine: Engine;
  walls: number[];
  /** flood filled from the arena centre */
  reach: Uint8Array;
  sym: ArenaOpts['sym'];
  border: number;
}

export function idx(a: { cols: number }, cx: number, cy: number): number {
  return cy * a.cols + cx;
}

export function cellCenter(a: { tile: number }, cx: number, cy: number): { x: number; y: number } {
  return { x: (cx + 0.5) * a.tile, y: (cy + 0.5) * a.tile };
}

export function worldToCell(a: { tile: number }, x: number, y: number): { cx: number; cy: number } {
  return { cx: Math.floor(x / a.tile), cy: Math.floor(y / a.tile) };
}

export function cellAt(a: Arena, cx: number, cy: number): number {
  if (cx < 0 || cy < 0 || cx >= a.cols || cy >= a.rows) return 1;
  return a.walls[cy * a.cols + cx];
}

function partnerCells(o: { cols: number; rows: number; sym: ArenaOpts['sym'] }, cx: number, cy: number): [number, number][] {
  const mx = o.cols - 1 - cx;
  const my = o.rows - 1 - cy;
  switch (o.sym) {
    case 'rot':
      return [
        [cx, cy],
        [mx, my],
      ];
    case 'mirrorX':
      return [
        [cx, cy],
        [mx, cy],
      ];
    case 'both':
      return [
        [cx, cy],
        [mx, cy],
        [cx, my],
        [mx, my],
      ];
    default:
      return [[cx, cy]];
  }
}

function flood(a: Arena, sx: number, sy: number): Uint8Array {
  const { cols, rows, walls } = a;
  const reach = new Uint8Array(cols * rows);
  const start = sy * cols + sx;
  if (walls[start] !== 0) return reach;
  const stack = [start];
  reach[start] = 1;
  while (stack.length) {
    const cur = stack.pop()!;
    const x = cur % cols;
    const y = (cur / cols) | 0;
    if (x > 0) {
      const n = cur - 1;
      if (!reach[n] && walls[n] === 0) {
        reach[n] = 1;
        stack.push(n);
      }
    }
    if (x < cols - 1) {
      const n = cur + 1;
      if (!reach[n] && walls[n] === 0) {
        reach[n] = 1;
        stack.push(n);
      }
    }
    if (y > 0) {
      const n = cur - cols;
      if (!reach[n] && walls[n] === 0) {
        reach[n] = 1;
        stack.push(n);
      }
    }
    if (y < rows - 1) {
      const n = cur + cols;
      if (!reach[n] && walls[n] === 0) {
        reach[n] = 1;
        stack.push(n);
      }
    }
  }
  return reach;
}

function nearestReachable(a: Arena, cx: number, cy: number, maxR = 8): { cx: number; cy: number } | null {
  if (a.walls[idx(a, cx, cy)] === 0 && a.reach[idx(a, cx, cy)]) return { cx, cy };
  for (let r = 1; r <= maxR; r++) {
    let best: { cx: number; cy: number } | null = null;
    let bestD = Infinity;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= a.cols || y >= a.rows) continue;
        const i = y * a.cols + x;
        if (a.walls[i] === 0 && a.reach[i]) {
          const d = dx * dx + dy * dy;
          if (d < bestD) {
            bestD = d;
            best = { cx: x, cy: y };
          }
        }
      }
    }
    if (best) return best;
  }
  return null;
}

/** Build a symmetric, connected arena floor plan with clustered obstacles. */
export function buildArena(o: ArenaOpts, rng: Rng): Arena {
  const { cols, rows, border, sym } = o;
  const walls = new Array<number>(cols * rows).fill(0);
  const reserved = o.reserved || [];
  const bands = o.bands || [];
  const cX = (cols - 1) / 2;
  const cY = (rows - 1) / 2;

  const isReserved = (x: number, y: number): boolean => {
    if (o.centerClear > 0) {
      const dx = x - cX;
      const dy = y - cY;
      if (dx * dx + dy * dy < o.centerClear * o.centerClear) return true;
    }
    for (const r of reserved) {
      const dx = x - r.x;
      const dy = y - r.y;
      if (dx * dx + dy * dy < r.r * r.r) return true;
    }
    for (const b of bands) {
      if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) return true;
    }
    return false;
  };

  // border walls
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (x < border || y < border || x >= cols - border || y >= rows - border) walls[y * cols + x] = 1;
    }
  }

  const lo = border + 1;
  const hiX = cols - border - 2;
  const hiY = rows - border - 2;
  const maxSize = o.maxSize ?? 3;

  // stamp obstacle clusters with symmetry
  let attempts = 0;
  let stamped = 0;
  while (stamped < o.clusters && attempts < o.clusters * 12) {
    attempts++;
    const ax = lo + Math.floor(rng() * (hiX - lo + 1));
    const ay = lo + Math.floor(rng() * (hiY - lo + 1));
    const kind = rng();
    const cells: [number, number][] = [];
    if (kind < 0.42) {
      // rectangle / block
      const w = 1 + Math.floor(rng() * maxSize);
      const h = 1 + Math.floor(rng() * Math.min(maxSize, 2 + (maxSize > 2 ? 1 : 0)));
      for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) cells.push([ax + dx, ay + dy]);
    } else if (kind < 0.72) {
      // bar
      const len = 2 + Math.floor(rng() * (maxSize + 1));
      const horiz = rng() < 0.5;
      for (let i = 0; i < len; i++) cells.push(horiz ? [ax + i, ay] : [ax, ay + i]);
    } else if (kind < 0.9) {
      // L shape
      const w = 2 + Math.floor(rng() * 2);
      const h = 2 + Math.floor(rng() * 2);
      for (let dx = 0; dx < w; dx++) cells.push([ax + dx, ay]);
      for (let dy = 1; dy < h; dy++) cells.push([ax, ay + dy]);
    } else {
      // single pillar
      cells.push([ax, ay]);
    }

    // collect all symmetric placements
    const place: [number, number][] = [];
    let ok = true;
    for (const [x, y] of cells) {
      if (x < lo || y < lo || x > hiX || y > hiY) {
        ok = false;
        break;
      }
      for (const [px, py] of partnerCells({ cols, rows, sym }, x, y)) {
        if (px < lo || py < lo || px > hiX || py > hiY || isReserved(px, py)) {
          ok = false;
          break;
        }
        place.push([px, py]);
      }
      if (!ok) break;
    }
    if (!ok) continue;
    for (const [px, py] of place) walls[py * cols + px] = 1;
    stamped++;
  }

  // force clear circles to floor
  for (const c of o.clearCircles || []) {
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const dx = x - c.x;
        const dy = y - c.y;
        if (dx * dx + dy * dy <= c.r * c.r && !(x < border || y < border || x >= cols - border || y >= rows - border)) {
          walls[y * cols + x] = 0;
        }
      }
    }
  }
  // center always floor
  if (o.centerClear > 0) {
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const dx = x - cX;
        const dy = y - cY;
        if (dx * dx + dy * dy <= (o.centerClear - 0.15) * (o.centerClear - 0.15)) {
          if (!(x < border || y < border || x >= cols - border || y >= rows - border)) walls[y * cols + x] = 0;
        }
      }
    }
  }

  const a: Arena = { cols, rows, tile: o.tile, theme: o.theme, engine: o.engine, walls, reach: new Uint8Array(cols * rows), sym, border };

  // flood from the centre-most floor tile
  let sx = Math.floor(cX);
  let sy = Math.floor(cY);
  const near = nearestFloorIgnoringReach(a, sx, sy);
  if (near) {
    sx = near.cx;
    sy = near.cy;
  }
  a.reach = flood(a, sx, sy);

  // turn unreachable pockets into walls so they never confuse rendering / pathfinding
  for (let i = 0; i < walls.length; i++) {
    if (walls[i] === 0 && !a.reach[i]) walls[i] = 1;
  }
  return a;
}

function nearestFloorIgnoringReach(a: Arena, cx: number, cy: number): { cx: number; cy: number } | null {
  if (a.walls[idx(a, cx, cy)] === 0) return { cx, cy };
  for (let r = 1; r < 12; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= a.cols || y >= a.rows) continue;
        if (a.walls[y * a.cols + x] === 0) return { cx: x, cy: y };
      }
    }
  }
  return null;
}

export function isFloor(a: Arena, cx: number, cy: number): boolean {
  if (cx < 0 || cy < 0 || cx >= a.cols || cy >= a.rows) return false;
  const i = cy * a.cols + cx;
  return a.walls[i] === 0 && a.reach[i] === 1;
}

export function pickFloorCells(
  a: Arena,
  rng: Rng,
  count: number,
  opts: { minDist?: number; within?: (cx: number, cy: number) => boolean; maxTries?: number } = {},
): { cx: number; cy: number }[] {
  const minDist = opts.minDist ?? 2;
  const out: { cx: number; cy: number }[] = [];
  const tries = opts.maxTries ?? 4000;
  for (let t = 0; t < tries && out.length < count; t++) {
    const cx = 1 + Math.floor(rng() * (a.cols - 2));
    const cy = 1 + Math.floor(rng() * (a.rows - 2));
    if (!isFloor(a, cx, cy)) continue;
    if (opts.within && !opts.within(cx, cy)) continue;
    let ok = true;
    for (const c of out) {
      const dx = c.cx - cx;
      const dy = c.cy - cy;
      if (dx * dx + dy * dy < minDist * minDist) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    out.push({ cx, cy });
  }
  return out;
}

// ─── interactive objects ────────────────────────────────────────────────────

export interface InteractiveCounts {
  boost?: number;
  jumppad?: number;
  tpPairs?: number;
  heal?: number;
}

export function placeInteractives(
  a: Arena,
  rng: Rng,
  counts: InteractiveCounts,
  spawnCells: { cx: number; cy: number }[],
  opts: { avoidCells?: { cx: number; cy: number; r: number }[]; avoidCenter?: number } = {},
): MapInteractive[] {
  const out: MapInteractive[] = [];
  const used = new Set<number>();
  const cxW = (a.cols * a.tile) / 2;
  const cyW = (a.rows * a.tile) / 2;
  const is3d = a.engine === '3d';
  const radius = is3d ? 1.05 : 0.42;

  const cellFree = (cx: number, cy: number): boolean => {
    if (!isFloor(a, cx, cy)) return false;
    if (used.has(idx(a, cx, cy))) return false;
    // keep a little clearance around interactives and spawns
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      if (!isFloor(a, cx + dx, cy + dy)) {
        // allow pads next to a wall but not tucked in a corner
        const nx = isFloor(a, cx + dx, cy) || isFloor(a, cx, cy + dy);
        if (!nx) return false;
      }
    }
    for (const s of spawnCells) {
      const dx = s.cx - cx;
      const dy = s.cy - cy;
      if (dx * dx + dy * dy < 6.25) return false;
    }
    for (const o of opts.avoidCells || []) {
      const dx = o.cx - cx;
      const dy = o.cy - cy;
      if (dx * dx + dy * dy < o.r * o.r) return false;
    }
    if (opts.avoidCenter && opts.avoidCenter > 0) {
      const dx = cx - (a.cols - 1) / 2;
      const dy = cy - (a.rows - 1) / 2;
      if (dx * dx + dy * dy < opts.avoidCenter * opts.avoidCenter) return false;
    }
    return true;
  };

  const candidates: { cx: number; cy: number }[] = [];
  for (let y = 1; y < a.rows - 1; y++) for (let x = 1; x < a.cols - 1; x++) if (isFloor(a, x, y)) candidates.push({ cx: x, cy: y });

  const takeCell = (filter?: (cx: number, cy: number) => boolean): { cx: number; cy: number } | null => {
    for (let t = 0; t < 300; t++) {
      const c = candidates[Math.floor(rng() * candidates.length)];
      if (!c || !cellFree(c.cx, c.cy)) continue;
      if (filter && !filter(c.cx, c.cy)) continue;
      // mark cell + orthogonal neighbours so objects do not clump
      used.add(idx(a, c.cx, c.cy));
      used.add(idx(a, c.cx + 1, c.cy));
      used.add(idx(a, c.cx - 1, c.cy));
      used.add(idx(a, c.cx, c.cy + 1));
      used.add(idx(a, c.cx, c.cy - 1));
      return c;
    }
    return null;
  };

  const add = (type: MapInteractive['type'], c: { cx: number; cy: number }, dir?: number, pair?: string, idPrefix?: string) => {
    const cc = cellCenter(a, c.cx, c.cy);
    const j = (rng() - 0.5) * a.tile * 0.16;
    const id = `${idPrefix || type}${out.length + 1}`;
    out.push({ id, type, x: cc.x + j, y: cc.y + j, r: radius, dir, pair });
    return out[out.length - 1];
  };

  const towardCenter = (cx: number, cy: number) => {
    const cc = cellCenter(a, cx, cy);
    return Math.atan2(cyW - cc.y, cxW - cc.x);
  };

  for (let i = 0; i < (counts.boost || 0); i++) {
    const c = takeCell();
    if (c) add('boost', c);
  }
  for (let i = 0; i < (counts.jumppad || 0); i++) {
    const c = takeCell();
    if (c) add('jumppad', c, towardCenter(c.cx, c.cy));
  }
  for (let i = 0; i < (counts.heal || 0); i++) {
    const c = takeCell();
    if (c) add('heal', c);
  }
  for (let i = 0; i < (counts.tpPairs || 0); i++) {
    const aCell = takeCell();
    if (!aCell) continue;
    const bCell = takeCell((cx, cy) => {
      const dx = cx - aCell.cx;
      const dy = cy - aCell.cy;
      return dx * dx + dy * dy > 64;
    });
    if (!bCell) continue;
    add('tp', aCell, undefined, `p${i}`, 'tp');
    add('tp', bCell, undefined, `p${i}`, 'tp');
  }
  return out;
}

export function spawnAt(a: Arena, cell: { cx: number; cy: number }, team: number, dir?: number): MapSpawn {
  const cc = cellCenter(a, cell.cx, cell.cy);
  return { x: cc.x, y: cc.y, team, dir };
}

export function finalizeArena(a: Arena, spawns: MapSpawn[], interactives: MapInteractive[], meta: Record<string, any> = {}): MapData {
  return {
    engine: a.engine,
    theme: a.theme,
    cols: a.cols,
    rows: a.rows,
    tile: a.tile,
    w: a.cols * a.tile,
    h: a.rows * a.tile,
    walls: a.walls.slice(),
    spawns,
    interactives,
    meta,
  };
}

// ─── per game generators ────────────────────────────────────────────────────

function teamSpawns(a: Arena, rng: Rng, perTeam = 8, leftBand = 3.2): { spawns: MapSpawn[]; cells: { cx: number; cy: number }[] } {
  const spawns: MapSpawn[] = [];
  const cells: { cx: number; cy: number }[] = [];
  const cY = a.rows / 2;
  const leftCx = Math.floor(1 + leftBand);
  const rightCx = a.cols - 1 - leftCx;
  for (const [team, baseCx, faceDir] of [
    [0, leftCx, 0],
    [1, rightCx, Math.PI],
  ] as [number, number, number][]) {
    const picked: { cx: number; cy: number }[] = [];
    // ring around base center
    const candidates: { cx: number; cy: number; d: number }[] = [];
    for (let y = 1; y < a.rows - 1; y++) {
      for (let x = 1; x < a.cols - 1; x++) {
        if (!isFloor(a, x, y)) continue;
        const dx = x - baseCx;
        const dy = y - cY;
        const d = dx * dx + dy * dy;
        if (d <= 22) candidates.push({ cx: x, cy: y, d });
      }
    }
    candidates.sort((p, q) => p.d - q.d);
    for (const c of candidates) {
      if (picked.length >= perTeam) break;
      if (picked.some((p) => Math.abs(p.cx - c.cx) + Math.abs(p.cy - c.cy) < 1.5 && p.cx === c.cx && Math.abs(p.cy - c.cy) < 1)) continue;
      if (picked.some((p) => p.cx === c.cx && p.cy === c.cy)) continue;
      picked.push({ cx: c.cx, cy: c.cy });
    }
    picked.sort((p, q) => p.cy - q.cy || p.cx - q.cx);
    for (const c of picked) {
      spawns.push(spawnAt(a, c, team, faceDir));
      cells.push(c);
    }
  }
  return { spawns, cells };
}

function ffaSpawns(a: Arena, rng: Rng, count = 12, radiusFrac = 0.36, clear = false): { spawns: MapSpawn[]; cells: { cx: number; cy: number }[] } {
  const spawns: MapSpawn[] = [];
  const cells: { cx: number; cy: number }[] = [];
  const cx = (a.cols - 1) / 2;
  const cy = (a.rows - 1) / 2;
  const R = Math.min(a.cols, a.rows) * radiusFrac + 2.5;
  const offset = rng() * 0.5;
  for (let i = 0; i < count; i++) {
    const ang = offset + (i / count) * Math.PI * 2;
    const tx = cx + Math.cos(ang) * R * (a.cols / Math.min(a.cols, a.rows));
    const ty = cy + Math.sin(ang) * R * (a.rows / Math.min(a.cols, a.rows));
    let c = nearestReachable(a, clamp(Math.round(tx), 1, a.cols - 2), clamp(Math.round(ty), 1, a.rows - 2), 10);
    if (!c) continue;
    if (cells.some((p) => p.cx === c!.cx && p.cy === c!.cy)) {
      // nudge to another reachable cell
      const alt = pickFloorCells(a, rng, 1, { minDist: 2.5, within: (x, y) => !cells.some((p) => Math.abs(p.cx - x) + Math.abs(p.cy - y) < 2) });
      if (alt.length) c = alt[0];
      else continue;
    }
    const cc = cellCenter(a, c.cx, c.cy);
    const dir = Math.atan2(cy * a.tile + a.tile / 2 - cc.y, cx * a.tile + a.tile / 2 - cc.x);
    spawns.push(spawnAt(a, c, -1, dir));
    cells.push(c);
  }
  return { spawns, cells };
}

function scatterSpawns(a: Arena, rng: Rng, count: number, clear = 0): { spawns: MapSpawn[]; cells: { cx: number; cy: number }[] } {
  const cells = pickFloorCells(a, rng, count, {
    minDist: Math.max(4, Math.sqrt((a.cols * a.rows) / count) * 0.62),
    maxTries: 6000,
  });
  const spawns = cells.map((c) => spawnAt(a, c, -1));
  return { spawns, cells };
}

function stampHoles(a: Arena, holes: { x: number; y: number; r: number }[], reachableFrom?: { cx: number; cy: number }) {
  for (let y = 0; y < a.rows; y++) {
    for (let x = 0; x < a.cols; x++) {
      for (const h of holes) {
        const dx = x - h.x;
        const dy = y - h.y;
        if (dx * dx + dy * dy <= h.r * h.r) {
          a.walls[y * a.cols + x] = 2;
          a.reach[y * a.cols + x] = 0;
          break;
        }
      }
    }
  }
  if (reachableFrom) {
    const r = flood(a, reachableFrom.cx, reachableFrom.cy);
    for (let i = 0; i < a.walls.length; i++) {
      if (a.walls[i] === 0 && !r[i]) a.walls[i] = 1;
    }
    a.reach = r;
  }
}

// ─── main entry ─────────────────────────────────────────────────────────────

export function generateMap(gameId: string, seed: string, customCfg?: CustomMapConfig): MapData {
  const seedNum = hashString(`${gameId}:${seed}`);
  const rng = mulberry32(seedNum);
  if (gameId === 'sprint') return genSprint(seedNum);
  if (gameId === 'skyball') return genSkyball(seedNum);
  if (gameId === 'overdrive') return genOverdrive(seedNum);
  if (gameId === 'crown') return genCrown3D(seedNum);
  if (gameId === 'knockback') return genKnockback(seedNum);
  if (gameId === 'heist') return genHeist(seedNum);
  if (gameId === 'ctf') return genCtf(seedNum);
  if (gameId === 'tag') return genTag(seedNum);
  if (gameId === 'royale') return genRoyale(seedNum);
  if (gameId === 'lava') return genLava(seedNum);

  if (customCfg) {
    // custom mode: generic arena
    const cols = clamp(Math.round(customCfg.cols || (customCfg.engine === '3d' ? 22 : 40)), 16, 60);
    const rows = clamp(Math.round(customCfg.rows || (customCfg.engine === '3d' ? 20 : 26)), 14, 44);
    const tile = customCfg.engine === '3d' ? 2 : 1;
    const density = clamp(customCfg.density ?? 0.13, 0.02, 0.3);
    const clusters = Math.round(cols * rows * density * 0.42);
    const reserved = customCfg.teams
      ? [
          { x: 3.2, y: rows / 2, r: 2.4 },
          { x: cols - 3.2, y: rows / 2, r: 2.4 },
        ]
      : [];
    const a = buildArena(
      {
        cols,
        rows,
        tile,
        theme: customCfg.theme,
        engine: customCfg.engine,
        clusters,
        sym: customCfg.teams ? 'rot' : 'none',
        centerClear: 2.5,
        border: 1,
        reserved,
        maxSize: 2,
      },
      rng,
    );
    const sp = customCfg.teams ? teamSpawns(a, rng, 6) : ffaSpawns(a, rng, 10, 0.36);
    const inter = placeInteractives(
      a,
      rng,
      { boost: 3, jumppad: 2, tpPairs: 1, heal: 2 },
      sp.cells,
      { avoidCenter: 0 },
    );
    return finalizeArena(a, sp.spawns, inter, { custom: true });
  }

  // snowbrawl / fuse share a similar arena shape
  const isFuse = gameId === 'fuse';
  return genSnow(isFuse ? 'fuse' : 'snowbrawl', seedNum);
}

function genOverdrive(seedNum: number): MapData {
  const rng = mulberry32(seedNum);
  const cols = 40;
  const rows = 27;
  const reserved = [
    { x: 3.2, y: rows / 2, r: 2.6 },
    { x: cols - 3.2, y: rows / 2, r: 2.6 },
  ];
  const a = buildArena(
    {
      cols,
      rows,
      tile: 1,
      theme: 'foundry',
      engine: '2d',
      clusters: 28,
      sym: 'rot',
      centerClear: 3,
      border: 1,
      reserved,
      maxSize: 3,
    },
    rng,
  );
  const tm = teamSpawns(a, rng, 8);
  const ffa = ffaSpawns(a, rng, 12, 0.36);
  const inter = placeInteractives(a, rng, { boost: 5, jumppad: 3, tpPairs: 1, heal: 2 }, [...tm.cells, ...ffa.cells], { avoidCenter: 0 });
  return finalizeArena(a, [...tm.spawns, ...ffa.spawns], inter, {});
}

function genSnow(gameId: string, seedNum: number): MapData {
  const rng = mulberry32(seedNum);
  const isFuse = gameId === 'fuse';
  const cols = 40;
  const rows = 27;
  const reserved = [
    { x: 3.2, y: rows / 2, r: 2.6 },
    { x: cols - 3.2, y: rows / 2, r: 2.6 },
  ];
  const a = buildArena(
    {
      cols,
      rows,
      tile: 1,
      theme: isFuse ? 'foundry' : 'snow',
      engine: '2d',
      clusters: isFuse ? 26 : 30,
      sym: 'rot',
      centerClear: 3,
      border: 1,
      reserved,
      maxSize: 3,
    },
    rng,
  );
  const tm = teamSpawns(a, rng, 8);
  const ffa = ffaSpawns(a, rng, 12, 0.36);
  const inter = placeInteractives(
    a,
    rng,
    { boost: 4, jumppad: 2, tpPairs: 1, heal: 2 },
    [...tm.cells, ...ffa.cells],
    { avoidCenter: 0 },
  );
  return finalizeArena(a, [...tm.spawns, ...ffa.spawns], inter, {});
}

function genKnockback(seedNum: number): MapData {
  const rng = mulberry32(seedNum);
  const cols = 36;
  const rows = 26;
  const cx = (cols - 1) / 2;
  const cy = (rows - 1) / 2;
  const R = Math.min(cols, rows) / 2 - 0.9; // tiles
  // hole rings
  const holes: { x: number; y: number; r: number }[] = [];
  const holeAngles = [0.95, Math.PI - 0.95, Math.PI + 0.95, Math.PI * 2 - 0.95];
  for (const ang of holeAngles) holes.push({ x: cx + Math.cos(ang) * R * 0.56, y: cy + Math.sin(ang) * R * 0.56, r: 1.05 });

  const spawnRes: { x: number; y: number; r: number }[] = [{ x: cx, y: cy, r: 3.2 }];
  for (const ang of holeAngles) spawnRes.push({ x: cx + Math.cos(ang) * R * 0.6, y: cy + Math.sin(ang) * R * 0.6, r: 2.2 });
  // spawn arcs left & right
  for (let i = -3; i <= 3; i++) {
    const ang = Math.PI + i * 0.2;
    spawnRes.push({ x: cx + Math.cos(ang) * R * 0.62, y: cy + Math.sin(ang) * R * 0.62, r: 1.2 });
    const ang2 = i * 0.2;
    spawnRes.push({ x: cx + Math.cos(ang2) * R * 0.62, y: cy + Math.sin(ang2) * R * 0.62, r: 1.2 });
  }

  const walls = new Array<number>(cols * rows).fill(0);
  const a: Arena = { cols, rows, tile: 1, theme: 'island', engine: '2d', walls, reach: new Uint8Array(cols * rows), sym: 'rot', border: 0 };

  // mark void outside circular island
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy > R * R) walls[y * cols + x] = 2;
    }
  }

  const reserved = spawnRes;
  const isRes = (x: number, y: number) =>
    reserved.some((r) => (x - r.x) ** 2 + (y - r.y) ** 2 < r.r * r.r) || (x - cx) ** 2 + (y - cy) ** 2 < 2.6 * 2.6;

  // stamp small symmetric obstacle clusters inside the island
  let stamped = 0;
  let guard = 0;
  while (stamped < 13 && guard++ < 300) {
    const ax = Math.floor(cx - R * 0.72 + rng() * R * 1.44);
    const ay = Math.floor(cy - R * 0.72 + rng() * R * 1.44);
    const w = 1 + Math.floor(rng() * 2);
    const h = 1 + Math.floor(rng() * 2);
    const cells: [number, number][] = [];
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) cells.push([ax + dx, ay + dy]);
    const place: [number, number][] = [];
    let ok = true;
    for (const [x, y] of cells) {
      for (const [px, py] of [
        [x, y],
        [cols - 1 - x, rows - 1 - y],
      ]) {
        const dx = px - cx;
        const dy = py - cy;
        if (dx * dx + dy * dy > (R - 2.2) * (R - 2.2) || isRes(px, py)) {
          ok = false;
          break;
        }
        place.push([px, py]);
      }
      if (!ok) break;
    }
    if (!ok) continue;
    for (const [px, py] of place) walls[py * cols + px] = 1;
    stamped++;
  }

  // flood inside island from centre
  const sx = Math.round(cx);
  const sy = Math.round(cy);
  a.reach = flood(a, sx, sy);
  for (let i = 0; i < walls.length; i++) {
    if (walls[i] === 0 && !a.reach[i]) walls[i] = 1;
  }
  // holes become void
  stampHoles(a, holes, { cx: sx, cy: sy });
  // make sure spawn areas are floor
  for (const sp of reserved) {
    for (let y = 1; y < rows - 1; y++) {
      for (let x = 1; x < cols - 1; x++) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy > (R - 0.4) * (R - 0.4)) continue;
        if ((x - sp.x) ** 2 + (y - sp.y) ** 2 < sp.r * sp.r) {
          // do not overwrite holes
          if (holes.some((h) => (x - h.x) ** 2 + (y - h.y) ** 2 <= h.r * h.r)) continue;
          walls[y * cols + x] = 0;
        }
      }
    }
  }
  a.reach = flood(a, sx, sy);
  for (let i = 0; i < walls.length; i++) {
    if (walls[i] === 0 && !a.reach[i]) walls[i] = 1;
  }

  // spawns
  const spawns: MapSpawn[] = [];
  const cells: { cx: number; cy: number }[] = [];
  const pickRing = (angleCenter: number, count: number, team: number, spread = 0.62): void => {
    let added = 0;
    for (let i = 0; i < count; i++) {
      const ang = angleCenter + (i - (count - 1) / 2) * (spread / Math.max(1, count - 1)) * 2 + (team === -1 ? (i / count) * Math.PI * 2 - spread : 0);
      const tx = Math.round(cx + Math.cos(ang) * R * 0.58);
      const ty = Math.round(cy + Math.sin(ang) * R * 0.58);
      const c = nearestReachable(a, clamp(tx, 1, cols - 2), clamp(ty, 1, rows - 2), 8);
      if (!c) continue;
      if (cells.some((p) => p.cx === c.cx && p.cy === c.cy)) continue;
      const cc = cellCenter(a, c.cx, c.cy);
      const dir = Math.atan2(cy + 0.5 - cc.y, cx + 0.5 - cc.x);
      spawns.push({ x: cc.x, y: cc.y, team, dir });
      cells.push(c);
      added++;
    }
    void added;
  };
  // team spawns on left & right arcs
  for (let i = 0; i < 6; i++) {
    const ang = Math.PI + (i - 2.5) * 0.19;
    const c = nearestReachable(a, Math.round(cx + Math.cos(ang) * R * 0.6), Math.round(cy + Math.sin(ang) * R * 0.6), 8);
    if (!c) continue;
    const cc = cellCenter(a, c.cx, c.cy);
    spawns.push({ x: cc.x, y: cc.y, team: 0, dir: 0 });
    cells.push(c);
  }
  for (let i = 0; i < 6; i++) {
    const ang = (i - 2.5) * 0.19;
    const c = nearestReachable(a, Math.round(cx + Math.cos(ang) * R * 0.6), Math.round(cy + Math.sin(ang) * R * 0.6), 8);
    if (!c) continue;
    const cc = cellCenter(a, c.cx, c.cy);
    spawns.push({ x: cc.x, y: cc.y, team: 1, dir: Math.PI });
    cells.push(c);
  }
  // FFA spawns evenly around ring
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    const c = nearestReachable(a, Math.round(cx + Math.cos(ang) * R * 0.58), Math.round(cy + Math.sin(ang) * R * 0.58), 8);
    if (!c) continue;
    if (cells.some((p) => p.cx === c.cx && p.cy === c.cy)) continue;
    const cc = cellCenter(a, c.cx, c.cy);
    spawns.push({ x: cc.x, y: cc.y, team: -1, dir: Math.atan2(cy + 0.5 - cc.y, cx + 0.5 - cc.x) });
    cells.push(c);
  }
  void pickRing;

  const inter = placeInteractives(a, rng, { boost: 4, jumppad: 2, heal: 1 }, cells, {
    avoidCenter: 2.2,
    avoidCells: holes.map((h) => ({ cx: h.x, cy: h.y, r: 2.2 })),
  });

  return finalizeArena(a, spawns, inter, {
    island: true,
    cx: (cx + 0.5),
    cy: (cy + 0.5),
    r: R,
    holes,
  });
}

function genTag(seedNum: number): MapData {
  const rng = mulberry32(seedNum);
  const cols = 42;
  const rows = 28;
  const w = cols;
  const h = rows;
  // zone centres (tile coords)
  const zones = [
    { x: w / 2, y: h / 2, r: 2.35 },
    { x: w * 0.29, y: h * 0.31, r: 2.25 },
    { x: w * 0.71, y: h * 0.69, r: 2.25 },
  ];
  const reserved = [
    { x: 3.2, y: h / 2, r: 2.5 },
    { x: w - 3.2, y: h / 2, r: 2.5 },
    ...zones.map((z) => ({ x: z.x, y: z.y, r: z.r + 0.9 })),
  ];
  const a = buildArena(
    {
      cols,
      rows,
      tile: 1,
      theme: 'neon',
      engine: '2d',
      clusters: 30,
      sym: 'rot',
      centerClear: 0,
      border: 1,
      reserved,
      maxSize: 3,
    },
    rng,
  );
  const tm = teamSpawns(a, rng, 8);
  const inter = placeInteractives(a, rng, { boost: 4, jumppad: 2, tpPairs: 2, heal: 2 }, tm.cells, {
    avoidCenter: 0,
    avoidCells: zones.map((z) => ({ cx: z.x, cy: z.y, r: z.r + 1 })),
  });
  return finalizeArena(a, tm.spawns, inter, {
    zones: zones.map((z, i) => ({ id: `z${i}`, x: z.x * a.tile, y: z.y * a.tile, r: z.r * a.tile })),
  });
}

function genCtf(seedNum: number): MapData {
  const rng = mulberry32(seedNum);
  const cols = 42;
  const rows = 27;
  const cX = (cols - 1) / 2;
  const cY = (rows - 1) / 2;
  const base0 = { cx: 3.4, cy: cY };
  const base1 = { cx: cols - 1 - base0.cx, cy: cY };
  const reserved = [
    { x: base0.cx, y: base0.cy, r: 3.2 },
    { x: base1.cx, y: base1.cy, r: 3.2 },
  ];
  const a = buildArena(
    {
      cols,
      rows,
      tile: 1,
      theme: 'fortress',
      engine: '2d',
      clusters: 32,
      sym: 'rot',
      centerClear: 3,
      border: 1,
      reserved,
      maxSize: 3,
    },
    rng,
  );
  // spawns around both bases
  const spawns: MapSpawn[] = [];
  const cells: { cx: number; cy: number }[] = [];
  for (const [team, base, dir] of [
    [0, base0, 0],
    [1, base1, Math.PI],
  ] as [number, { cx: number; cy: number }, number][]) {
    const list: { cx: number; cy: number; d: number }[] = [];
    for (let y = 1; y < rows - 1; y++) {
      for (let x = 1; x < cols - 1; x++) {
        if (!isFloor(a, x, y)) continue;
        const dx = x - base.cx;
        const dy = y - base.cy;
        const d = dx * dx + dy * dy;
        if (d > 1.2 && d <= 24) list.push({ cx: x, cy: y, d });
      }
    }
    list.sort((p, q) => p.d - q.d || p.cy - q.cy || p.cx - q.cx);
    let count = 0;
    for (const c of list) {
      if (count >= 7) break;
      if (cells.some((p) => p.cx === c.cx && p.cy === c.cy)) continue;
      cells.push({ cx: c.cx, cy: c.cy });
      spawns.push(spawnAt(a, { cx: c.cx, cy: c.cy }, team, dir));
      count++;
    }
  }
  const inter = placeInteractives(a, rng, { boost: 4, jumppad: 2, tpPairs: 1, heal: 2 }, cells, {
    avoidCenter: 0,
    avoidCells: [
      { cx: base0.cx, cy: base0.cy, r: 3.5 },
      { cx: base1.cx, cy: base1.cy, r: 3.5 },
    ],
  });
  const b0 = cellCenter(a, Math.round(base0.cx), Math.round(base0.cy));
  const b1 = cellCenter(a, Math.round(base1.cx), Math.round(base1.cy));
  return finalizeArena(a, spawns, inter, {
    bases: [
      { team: 0, x: b0.x, y: b0.y, r: 1.55 },
      { team: 1, x: b1.x, y: b1.y, r: 1.55 },
    ],
  });
}

function genRoyale(seedNum: number): MapData {
  const rng = mulberry32(seedNum);
  const cols = 54;
  const rows = 36;
  const a = buildArena(
    {
      cols,
      rows,
      tile: 1,
      theme: 'wild',
      engine: '2d',
      clusters: 52,
      sym: 'none',
      centerClear: 3,
      border: 1,
      maxSize: 4,
    },
    rng,
  );
  const ffa = scatterSpawns(a, rng, 16);
  const inter = placeInteractives(a, rng, { boost: 5, jumppad: 3, tpPairs: 2, heal: 3 }, ffa.cells, { avoidCenter: 0 });
  return finalizeArena(a, ffa.spawns, inter, {});
}

function genLava(seedNum: number): MapData {
  const rng = mulberry32(seedNum);
  const cols = 40;
  const rows = 27;
  const a = buildArena(
    {
      cols,
      rows,
      tile: 1,
      theme: 'volcano',
      engine: '2d',
      clusters: 30,
      sym: 'rot',
      centerClear: 3,
      border: 1,
      maxSize: 3,
    },
    rng,
  );
  const ffa = ffaSpawns(a, rng, 12, 0.36);
  const inter = placeInteractives(a, rng, { boost: 4, jumppad: 2, tpPairs: 1, heal: 3 }, ffa.cells, { avoidCenter: 0 });
  return finalizeArena(a, ffa.spawns, inter, {});
}

function genHeist(seedNum: number): MapData {
  const rng = mulberry32(seedNum);
  const cols = 43;
  const rows = 27;
  const cY = (rows - 1) / 2;
  const v0 = { cx: 3.2, cy: cY };
  const v1 = { cx: cols - 1 - v0.cx, cy: cY };
  const reserved = [
    { x: v0.cx, y: v0.cy, r: 3.2 },
    { x: v1.cx, y: v1.cy, r: 3.2 },
  ];
  const a = buildArena(
    {
      cols,
      rows,
      tile: 1,
      theme: 'vault',
      engine: '2d',
      clusters: 32,
      sym: 'rot',
      centerClear: 3,
      border: 1,
      reserved,
      maxSize: 3,
    },
    rng,
  );
  const spawns: MapSpawn[] = [];
  const cells: { cx: number; cy: number }[] = [];
  for (const [team, base, dir] of [
    [0, v0, 0],
    [1, v1, Math.PI],
  ] as [number, { cx: number; cy: number }, number][]) {
    const list: { cx: number; cy: number; d: number }[] = [];
    for (let y = 1; y < rows - 1; y++) {
      for (let x = 1; x < cols - 1; x++) {
        if (!isFloor(a, x, y)) continue;
        const dx = x - base.cx;
        const dy = y - base.cy;
        const d = dx * dx + dy * dy;
        if (d > 1.3 && d <= 30) list.push({ cx: x, cy: y, d });
      }
    }
    list.sort((p, q) => p.d - q.d || p.cy - q.cy || p.cx - q.cx);
    let count = 0;
    for (const c of list) {
      if (count >= 7) break;
      if (cells.some((p) => p.cx === c.cx && p.cy === c.cy)) continue;
      cells.push(c);
      spawns.push(spawnAt(a, c, team, dir));
      count++;
    }
  }
  const inter = placeInteractives(a, rng, { boost: 5, jumppad: 3, tpPairs: 2, heal: 2 }, cells, {
    avoidCenter: 0,
    avoidCells: [
      { cx: v0.cx, cy: v0.cy, r: 3.6 },
      { cx: v1.cx, cy: v1.cy, r: 3.6 },
    ],
  });
  const b0 = cellCenter(a, Math.round(v0.cx), Math.round(v0.cy));
  const b1 = cellCenter(a, Math.round(v1.cx), Math.round(v1.cy));
  return finalizeArena(a, spawns, inter, {
    vaults: [
      { team: 0, x: b0.x, y: b0.y, r: 1.45 },
      { team: 1, x: b1.x, y: b1.y, r: 1.45 },
    ],
  });
}

function genCrown3D(seedNum: number): MapData {
  const rng = mulberry32(seedNum);
  const cols = 21;
  const rows = 21;
  const reserved = [
    { x: 3.2, y: rows / 2, r: 2.3 },
    { x: cols - 3.2, y: rows / 2, r: 2.3 },
  ];
  const a = buildArena(
    {
      cols,
      rows,
      tile: 2,
      theme: 'temple',
      engine: '3d',
      clusters: 15,
      sym: 'rot',
      centerClear: 2.6,
      border: 1,
      reserved,
      maxSize: 2,
    },
    rng,
  );
  const tm = teamSpawns(a, rng, 6, 3.0);
  const ffa = ffaSpawns(a, rng, 10, 0.32);
  const inter = placeInteractives(a, rng, { boost: 4, jumppad: 4, tpPairs: 1, heal: 2 }, [...tm.cells, ...ffa.cells], { avoidCenter: 0 });
  const c = { x: (cols * 2) / 2, y: (rows * 2) / 2 };
  return finalizeArena(a, [...tm.spawns, ...ffa.spawns], inter, {
    crown: { x: c.x, y: c.y },
  });
}

function genSkyball(seedNum: number): MapData {
  const rng = mulberry32(seedNum);
  const cols = 36;
  const rows = 22;
  const tile = 2;
  const w = cols * tile;
  const h = rows * tile;
  const goalHalf = 4.4; // half width of the goal mouth in metres
  // keep the central pitch corridor and both goal mouths clear
  const bands = [
    { x0: 1, x1: cols - 2, y0: Math.floor(rows / 2 - goalHalf / tile) - 1, y1: Math.ceil(rows / 2 + goalHalf / tile) + 1 },
  ];
  const reserved = [
    { x: 2.6, y: rows / 2, r: 2.8 },
    { x: cols - 2.6, y: rows / 2, r: 2.8 },
    { x: cols / 2, y: rows / 2, r: 3.2 },
  ];
  const a = buildArena(
    {
      cols,
      rows,
      tile,
      theme: 'sky',
      engine: '3d',
      clusters: 9,
      sym: 'rot',
      centerClear: 2,
      border: 1,
      reserved,
      bands,
      maxSize: 2,
    },
    rng,
  );
  const spawns: MapSpawn[] = [];
  const cells: { cx: number; cy: number }[] = [];
  for (const [team, baseX, dir] of [
    [0, 10, 0],
    [1, cols - 11, Math.PI],
  ] as [number, number, number][]) {
    for (let i = 0; i < 6; i++) {
      const cy = clamp(Math.round(rows / 2 + (i - 2.5) * 1.35), 2, rows - 3);
      const cx = clamp(baseX + (i % 2 === 0 ? 0 : 1), 2, cols - 3);
      const c = nearestReachable(a, cx, cy, 5) || { cx, cy };
      if (cells.some((p) => p.cx === c.cx && p.cy === c.cy)) continue;
      cells.push(c);
      spawns.push(spawnAt(a, c, team, dir));
    }
  }
  const inter = placeInteractives(a, rng, { boost: 4, jumppad: 0, tpPairs: 0, heal: 0 }, cells, {
    avoidCenter: 0,
    avoidCells: [
      { cx: 3, cy: rows / 2, r: 4 },
      { cx: cols - 4, cy: rows / 2, r: 4 },
    ],
  });
  return finalizeArena(a, spawns, inter, {
    goals: [
      { team: 1, side: 'right', x: w - 3.0, y: h / 2, half: goalHalf, depth: 1.6 },
      { team: 0, side: 'left', x: 3.0, y: h / 2, half: goalHalf, depth: 1.6 },
    ],
    ball: { x: w / 2, y: h / 2, r: 1.05 },
  });
}

function genSprint(seedNum: number): MapData {
  const rng = mulberry32(seedNum);
  const cols = 30;
  const rows = 24;
  const tile = 2;
  const w = cols * tile;
  const h = rows * tile;
  const cx = cols / 2;
  const cy = rows / 2;
  const ax = cols / 2 - 4.6; // half extent x in tiles
  const ay = rows / 2 - 4.2;
  const rc = 4.2;

  // centreline points in tile coords, starting bottom-centre heading +x
  const pts: { x: number; y: number }[] = [];
  const pushLine = (x0: number, y0: number, x1: number, y1: number, step = 0.45) => {
    const d = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.max(1, Math.round(d / step));
    for (let i = 0; i < n; i++) pts.push({ x: x0 + ((x1 - x0) * i) / n, y: y0 + ((y1 - y0) * i) / n });
  };
  const pushArc = (ccx: number, ccy: number, r: number, a0: number, a1: number, step = 0.45) => {
    const len = Math.abs(a1 - a0) * r;
    const n = Math.max(1, Math.round(len / step));
    for (let i = 0; i < n; i++) pts.push({ x: ccx + Math.cos(a0 + ((a1 - a0) * i) / n) * r, y: ccy + Math.sin(a0 + ((a1 - a0) * i) / n) * r });
  };
  const H = Math.PI / 2;
  // bottom centre → bottom right
  pushLine(cx, cy + ay, cx + ax - rc, cy + ay);
  // BR corner: 90° → 0°
  pushArc(cx + ax - rc, cy + ay - rc, rc, H, 0);
  // right side up
  pushLine(cx + ax, cy + ay - rc, cx + ax, cy - ay + rc);
  // TR corner: 0° → -90°
  pushArc(cx + ax - rc, cy - ay + rc, rc, 0, -H);
  // top right → top left
  pushLine(cx + ax - rc, cy - ay, cx - ax + rc, cy - ay);
  // TL corner: -90° → -180°
  pushArc(cx - ax + rc, cy - ay + rc, rc, -H, -Math.PI);
  // left side down
  pushLine(cx - ax, cy - ay + rc, cx - ax, cy + ay - rc);
  // BL corner: 180° → 90°
  pushArc(cx - ax + rc, cy + ay - rc, rc, Math.PI, H);
  // bottom left → bottom centre
  pushLine(cx - ax + rc, cy + ay, cx, cy + ay);

  const path = pts.map((p) => ({ x: p.x * tile, y: p.y * tile }));
  const n = path.length;

  // carve track floor
  const walls = new Array<number>(cols * rows).fill(1);
  const HALF = 2.05; // tiles
  for (let y = 1; y < rows - 1; y++) {
    for (let x = 1; x < cols - 1; x++) {
      for (let i = 0; i < n; i++) {
        const dx = x + 0.5 - pts[i].x;
        const dy = y + 0.5 - pts[i].y;
        if (dx * dx + dy * dy <= HALF * HALF) {
          walls[y * cols + x] = 0;
          break;
        }
      }
    }
  }
  const a: Arena = { cols, rows, tile, theme: 'race', engine: '3d', walls, reach: new Uint8Array(cols * rows), sym: 'none', border: 0 };
  const scx = Math.round(cx);
  const scy = Math.round(cy + ay);
  a.reach = flood(a, scx, scy);
  for (let i = 0; i < walls.length; i++) {
    if (walls[i] === 0 && !a.reach[i]) walls[i] = 1;
  }

  // checkpoints: 8 evenly along path, index 0 = start/finish line
  const numCp = 8;
  const checkpoints: { x: number; y: number }[] = [];
  for (let i = 0; i < numCp; i++) {
    const k = Math.round((i * n) / numCp) % n;
    checkpoints.push({ x: path[k].x, y: path[k].y });
  }

  const tangentAt = (k: number) => {
    const p0 = path[(k - 1 + n) % n];
    const p1 = path[(k + 1) % n];
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const l = Math.hypot(dx, dy) || 1;
    return { x: dx / l, y: dy / l };
  };
  const t0 = tangentAt(0);
  const startDir = Math.atan2(t0.y, t0.x);
  const nx = -t0.y;
  const ny = t0.x;
  // start grid: 5 rows × 2 columns behind the start line
  const spawns: MapSpawn[] = [];
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 2; col++) {
      const back = 1.8 + row * 1.45;
      const lat = col === 0 ? -1.7 : 1.7;
      spawns.push({
        x: path[0].x - t0.x * back + nx * lat,
        y: path[0].y - t0.y * back + ny * lat,
        team: -1,
        dir: startDir,
      });
    }
  }

  // boost pads on track at various fractions
  const inter: MapInteractive[] = [];
  const padFracs = [
    [0.115, 1.1],
    [0.36, -1.1],
    [0.615, 1.1],
    [0.86, -1.1],
    [0.5, 0.0],
  ];
  padFracs.forEach(([f, lat], i) => {
    const k = Math.round(f * n) % n;
    const t = tangentAt(k);
    inter.push({
      id: `boost${i + 1}`,
      type: 'boost',
      x: path[k].x - t.y * lat,
      y: path[k].y + t.x * lat,
      r: 1.35,
      dir: Math.atan2(t.y, t.x),
    });
  });

  return finalizeArena(a, spawns, inter, {
    track: true,
    path,
    checkpoints,
    laps: 3,
    startDir,
    gateR: 3.6,
    startGrid: spawns.map((s) => ({ x: s.x, y: s.y })),
    rng: rng() * 1000,
  });
}
