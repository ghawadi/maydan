import type { Room } from '../rooms';
import type { ModeInstance } from '../modeTypes';
import type { ServerPlayer } from '../state';
import { ANIM_ATTACK } from '../../shared/types';
import {
  addBolt,
  applyInteractives,
  autoTarget,
  botMoveTo,
  botTickStart,
  hitPlayer,
  isEnemy,
  knock,
  nearestEnemy,
  pressed,
  randomFloorPoint,
  setAnim,
  simulateBotQuestions,
  stepPlayers,
  trySuper,
} from './helpers';
import { hasLineOfSight, circleBlocked } from '../../shared/motion';

interface SafeRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const GRACE = 5.5;
const SHRINK_EVERY = 8.5;
const SHRINK_FACTOR = 0.85;
const MIN_HALF = 2.5;
const LAVA_DPS = 36;

export class LavaMode implements ModeInstance {
  room: Room;
  safe: SafeRect = { x0: 0, y0: 0, x1: 0, y1: 0 };
  private shrinkT = GRACE;
  private itemT = 2.5;

  constructor(room: Room) {
    this.room = room;
  }

  init(): void {}

  onStart(): void {
    const room = this.room;
    room.bolts = [];
    room.pickups = [];
    room.zones = [];
    const m = 1.1;
    this.safe = { x0: m, y0: m, x1: room.map.w - m, y1: room.map.h - m };
    this.shrinkT = GRACE;
    this.itemT = 1.5;
    for (const p of room.playersMap.values()) p.mode = { atkCd: 0, eliminated: false, inLava: 0 };
    for (let i = 0; i < 7; i++) this.spawnItem();
  }

  private spawnItem(): void {
    const room = this.room;
    const kind = Math.random() < 0.55 ? 'heal' : 'shield';
    // spawn inside the current safe area
    for (let t = 0; t < 20; t++) {
      const x = this.safe.x0 + 1 + Math.random() * Math.max(0.5, this.safe.x1 - this.safe.x0 - 2);
      const y = this.safe.y0 + 1 + Math.random() * Math.max(0.5, this.safe.y1 - this.safe.y0 - 2);
      if (circleBlocked(room.map, x, y, 0.6, true)) continue;
      if (room.pickups.some((q) => Math.hypot(q.x - x, q.y - y) < 1.4)) continue;
      room.pickups.push({ id: room.newId('k'), x, y, z: 0, k: kind as 'heal' | 'shield' });
      return;
    }
  }

  onPlayerAdded(p: ServerPlayer, _duringGame: boolean): void {
    if (p.mode.atkCd === undefined) p.mode.atkCd = 0;
    if (p.mode.eliminated === undefined) p.mode.eliminated = false;
  }

  onPlayerRemoved(_p: ServerPlayer): void {}

  private inSafe(x: number, y: number): boolean {
    const s = this.safe;
    return x >= s.x0 && x <= s.x1 && y >= s.y0 && y <= s.y1;
  }

  private fire(p: ServerPlayer, spread = 0): void {
    const room = this.room;
    const tgt = autoTarget(room, p, 10, true);
    const ang = tgt ? Math.atan2(tgt.p.y - p.y, tgt.p.x - p.x) + spread : p.dir + spread;
    addBolt(room, {
      x: p.x + Math.cos(ang) * 0.55,
      y: p.y + Math.sin(ang) * 0.55,
      z: 0.45,
      vx: Math.cos(ang) * 11.6,
      vy: Math.sin(ang) * 11.6,
      vz: 0,
      k: 2,
      c: '#FF8A3D',
      team: -1,
      owner: p.id,
      r: 0.24,
      ttl: 1.05,
      dmg: 13,
    });
    room.fx({ t: 'shoot', x: p.x, y: p.y, p: p.id });
  }

  private attack(p: ServerPlayer): void {
    if (p.mode.atkCd > 0) return;
    p.mode.atkCd = 0.85;
    setAnim(p, ANIM_ATTACK, 0.26);
    this.fire(p);
  }

  private superActivate(p: ServerPlayer): void {
    const room = this.room;
    if (!trySuper(p)) return;
    for (const q of room.playersMap.values()) {
      if (!q.alive || !isEnemy(room, p, q) || q.invulnT > 0) continue;
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d > 3.15) continue;
      const ang = Math.atan2(dy, dx);
      const power = 12 * (1 - 0.3 * (d / 3.15));
      knock(q, Math.cos(ang) * power, Math.sin(ang) * power, { stun: 0.26, slide: 0.5 });
      q.lastHitBy = p.id;
      q.lastHitAt = room.modeTime;
    }
    p.boostT = Math.max(p.boostT, 1.6);
    room.fx({ t: 'nova', x: p.x, y: p.y, p: p.id, v: 3.15 });
  }

  private botAI(p: ServerPlayer, dt: number): void {
    const room = this.room;
    const s = this.safe;
    botTickStart(p, dt);
    const b = p.brain;
    const ix0 = Math.min(s.x0 + 1.0, (s.x0 + s.x1) / 2);
    const ix1 = Math.max(s.x1 - 1.0, (s.x0 + s.x1) / 2);
    const iy0 = Math.min(s.y0 + 1.0, (s.y0 + s.y1) / 2);
    const iy1 = Math.max(s.y1 - 1.0, (s.y0 + s.y1) / 2);
    const clampSafe = (x: number, y: number) => ({
      x: Math.max(ix0, Math.min(ix1, x)),
      y: Math.max(iy0, Math.min(iy1, y)),
    });
    if (b.wanderT <= 0 || !this.inSafe(b.wx, b.wy) || b.wx < s.x0 + 0.8 || b.wx > s.x1 - 0.8 || b.wy < s.y0 + 0.8 || b.wy > s.y1 - 0.8) {
      b.wanderT = 1.4 + Math.random() * 0.8;
      const cx = (ix0 + ix1) / 2;
      const cy = (iy0 + iy1) / 2;
      b.wx = cx + (Math.random() * 2 - 1) * Math.max(0.1, (ix1 - ix0) / 2 - 0.2);
      b.wy = cy + (Math.random() * 2 - 1) * Math.max(0.1, (iy1 - iy0) / 2 - 0.2);
    }
    b.wanderT -= dt;
    let tx = b.wx;
    let ty = b.wy;
    if (!this.inSafe(p.x, p.y)) {
      const c = clampSafe(p.x, p.y);
      tx = c.x;
      ty = c.y;
    }
    const enemy = nearestEnemy(room, p, { aliveOnly: true, los: false });
    if (enemy) {
      if (enemy.dist < 8.8 && p.mode.atkCd <= 0 && hasLineOfSight(room.map, p.x, p.y, enemy.p.x, enemy.p.y, false, 0.18)) {
        this.attack(p);
      }
      if (p.sup >= 100 && enemy.dist < 2.9) this.superActivate(p);
      if (enemy.dist < 2.6) {
        const c = clampSafe(p.x - ((enemy.p.x - p.x) / Math.max(0.01, enemy.dist)) * 2.5, p.y - ((enemy.p.y - p.y) / Math.max(0.01, enemy.dist)) * 2.5);
        tx = c.x;
        ty = c.y;
      }
    }
    const c = clampSafe(tx, ty);
    botMoveTo(room, p, c.x, c.y, dt, { blockVoid: true });
  }

  tick(dt: number): void {
    const room = this.room;
    simulateBotQuestions(room, dt);
    for (const p of room.playersMap.values()) {
      if (p.mode.atkCd > 0) p.mode.atkCd = Math.max(0, p.mode.atkCd - dt);
    }
    for (const p of room.playersMap.values()) {
      if (p.alive && (p.isBot || !p.con)) this.botAI(p, dt);
    }
    stepPlayers(room, dt);
    applyInteractives(room, dt);
    for (const p of room.playersMap.values()) {
      if (!p.alive || p.isBot || !p.con) continue;
      if (pressed(p, 'atk')) this.attack(p);
      if (pressed(p, 'sup')) this.superActivate(p);
    }
    // pickups
    for (const p of room.playersMap.values()) {
      if (!p.alive) continue;
      for (let i = room.pickups.length - 1; i >= 0; i--) {
        const it = room.pickups[i];
        if (Math.hypot(it.x - p.x, it.y - p.y) > 0.72) continue;
        room.pickups.splice(i, 1);
        if (it.k === 'heal') {
          p.hp = Math.min(p.maxHp, p.hp + 32);
          room.fx({ t: 'heal', x: p.x, y: p.y, p: p.id });
        } else if (it.k === 'shield') {
          p.shieldT = Math.max(p.shieldT, 8);
          room.fx({ t: 'shield', x: p.x, y: p.y, p: p.id });
        }
        room.fx({ t: 'pickup', x: it.x, y: it.y, p: p.id });
      }
    }
    if (room.pickups.length < 8) {
      this.itemT -= dt;
      if (this.itemT <= 0) {
        this.spawnItem();
        this.itemT = 2.6;
      }
    }
    // bolts
    const keep = [];
    for (const b of room.bolts) {
      b.ttl -= dt;
      if (b.ttl <= 0) continue;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (circleBlocked(room.map, b.x, b.y, 0.14, false)) {
        room.fx({ t: 'pop', x: b.x, y: b.y, c: b.c });
        continue;
      }
      let hit = false;
      const owner = b.owner ? room.playersMap.get(b.owner) || null : null;
      for (const q of room.playersMap.values()) {
        if (!q.alive || q.invulnT > 0) continue;
        if (owner ? !isEnemy(room, owner, q) : b.team !== undefined && b.team >= 0 && b.team === q.team) continue;
        if (Math.hypot(q.x - b.x, q.y - b.y) < 0.44) {
          const killed = hitPlayer(room, q, b.dmg || 13, owner);
          if (!killed) {
            const inv = 1 / (Math.hypot(b.vx, b.vy) || 1);
            knock(q, b.vx * inv * 5.6, b.vy * inv * 5.6, { slide: 0.34 });
          }
          room.fx({ t: 'splat', x: b.x, y: b.y, p: q.id });
          hit = true;
          break;
        }
      }
      if (!hit) keep.push(b);
    }
    room.bolts = keep;
    // shrink
    if (this.shrinkT > 0) {
      this.shrinkT -= dt;
      if (this.shrinkT <= 0) {
        const cx = room.map.w / 2;
        const cy = room.map.h / 2;
        const hw = (this.safe.x1 - this.safe.x0) / 2;
        const hh = (this.safe.y1 - this.safe.y0) / 2;
        if (hw > MIN_HALF * 1.02 || hh > MIN_HALF * 1.02) {
          const nw = Math.max(MIN_HALF, hw * SHRINK_FACTOR);
          const nh = Math.max(MIN_HALF, hh * SHRINK_FACTOR);
          this.safe = { x0: cx - nw, x1: cx + nw, y0: cy - nh, y1: cy + nh };
          this.shrinkT = SHRINK_EVERY;
          room.fx({ t: 'lava', x: cx, y: cy });
        } else {
          this.shrinkT = 0;
        }
      }
    }
    // lava & regen
    for (const p of room.playersMap.values()) {
      if (!p.alive) continue;
      if (!this.inSafe(p.x, p.y)) {
        p.hp -= LAVA_DPS * dt;
        p.mode.inLava = 1;
        p.ex = { ...(p.ex || {}), lava: 1 };
        if (p.hp <= 0) hitPlayer(room, p, 99999, null, { ignoreInvuln: true });
      } else {
        p.mode.inLava = 0;
        if (p.hp < p.maxHp && p.hitT <= 0) p.hp = Math.min(p.maxHp, p.hp + 6 * dt);
      }
    }
    this.checkEnd();
  }

  private checkEnd(): void {
    const room = this.room;
    if (room.phase !== 'playing') return;
    const players = [...room.playersMap.values()];
    const alive = players.filter((p) => p.alive);
    if (alive.length <= 1) {
      room.finish({ winnerId: alive[0]?.id ?? null, reason: alive.length === 0 ? 'wipe' : 'survival' });
      return;
    }
    if (room.modeTime >= room.settings.durationSec) {
      const sorted = [...alive].sort((a, b) => b.score - a.score || b.qscore - a.qscore);
      room.finish({ winnerId: (sorted[0] || players.sort((a, b) => b.score - a.score)[0])?.id ?? null, reason: 'time' });
    }
  }

  onQuestion(_p: ServerPlayer, _correct: boolean): void {}

  onKilled(victim: ServerPlayer, killer?: ServerPlayer): void {
    victim.mode.eliminated = true;
    victim.respawnT = 0;
    if (killer && killer.id !== victim.id) killer.score += 1;
    this.room.fx({ t: 'elim', x: victim.x, y: victim.y, p: victim.id });
  }

  snapshot(): Record<string, any> {
    const room = this.room;
    const players = [...room.playersMap.values()];
    return {
      safe: {
        x0: Math.round(this.safe.x0 * 100) / 100,
        y0: Math.round(this.safe.y0 * 100) / 100,
        x1: Math.round(this.safe.x1 * 100) / 100,
        y1: Math.round(this.safe.y1 * 100) / 100,
      },
      shrinkT: Math.max(0, Math.round(this.shrinkT * 10) / 10),
      alive: players.filter((p) => p.alive).length,
      total: players.length,
      timeLeft: Math.max(0, room.settings.durationSec - room.modeTime),
    };
  }
}

export const lavaFactory = (room: Room): ModeInstance => new LavaMode(room);
