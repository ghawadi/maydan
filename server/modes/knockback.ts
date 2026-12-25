import type { Room } from '../rooms';
import type { ModeInstance } from '../modeTypes';
import type { ServerPlayer } from '../state';
import { ANIM_ATTACK, ANIM_DASH, ANIM_SUPER } from '../../shared/types';
import {
  angleBetween,
  applyInteractives,
  botMoveTo,
  botTickStart,
  enemiesInRadius,
  isEnemy,
  knock,
  nearestEnemy,
  pressed,
  respawnPlayer,
  setAnim,
  simulateBotQuestions,
  stepPlayers,
  trySuper,
} from './helpers';
import { hasLineOfSight, isVoidAt } from '../../shared/motion';

interface Shrink {
  x: number;
  y: number;
  r: number;
  fromR: number;
  toR: number;
  timer: number;
  phase: 'wait' | 'shrink';
}

// Generous pacing: plenty of time to fight before the sky island starts to shrink.
const WAIT_FIRST = 18;
const WAIT = 12;
const SHRINK_DUR = 10;
const FACTOR = 0.8;
const MIN_R = 3.2;

export class KnockbackMode implements ModeInstance {
  room: Room;
  scores: [number, number] = [0, 0];
  private ffaTarget = 15;
  private shrink: Shrink = { x: 0, y: 0, r: 10, fromR: 10, toR: 7, timer: WAIT_FIRST, phase: 'wait' };

  constructor(room: Room) {
    this.room = room;
  }

  init(): void {
    const m = this.room.map.meta;
    const cx = (m.cx as number) ?? this.room.map.w / 2;
    const cy = (m.cy as number) ?? this.room.map.h / 2;
    const r = (m.r as number) ?? Math.min(this.room.map.w, this.room.map.h) / 2 - 1;
    this.shrink = { x: cx, y: cy, r, fromR: r, toR: r * FACTOR, timer: WAIT_FIRST, phase: 'wait' };
  }

  onStart(): void {
    const room = this.room;
    room.bolts = [];
    room.pickups = [];
    room.zones = [];
    this.scores = [0, 0];
    this.ffaTarget = Math.max(5, Math.round(room.settings.target * 0.75));
    const m = room.map.meta;
    const r = (m.r as number) ?? Math.min(room.map.w, room.map.h) / 2 - 1;
    this.shrink = {
      x: (m.cx as number) ?? room.map.w / 2,
      y: (m.cy as number) ?? room.map.h / 2,
      r,
      fromR: r,
      toR: r * FACTOR,
      timer: WAIT_FIRST,
      phase: 'wait',
    };
    for (const p of room.playersMap.values()) p.mode = { atkCd: 0, dashCd: 0 };
  }

  onPlayerAdded(p: ServerPlayer, _duringGame: boolean): void {
    if (p.mode.atkCd === undefined) p.mode.atkCd = 0;
    if (p.mode.dashCd === undefined) p.mode.dashCd = 0;
  }

  onPlayerRemoved(_p: ServerPlayer): void {}

  private award(killer: ServerPlayer | null, victim: ServerPlayer): void {
    const room = this.room;
    if (!killer || !isEnemy(room, killer, victim)) return;
    if (room.teamsOn) this.scores[killer.team === 1 ? 1 : 0] += 1;
    else killer.score += 1;
    killer.kills += 1;
    room.fx({ t: 'score', x: victim.x, y: victim.y, p: killer.id });
  }

  private fall(victim: ServerPlayer): void {
    const room = this.room;
    if (!victim.alive) return;
    room.fx({ t: 'fall', x: victim.x, y: victim.y, z: 0, p: victim.id });
    const recent = victim.lastHitBy && room.modeTime - victim.lastHitAt < 3.5 ? room.playersMap.get(victim.lastHitBy) : null;
    victim.alive = false;
    victim.hp = 0;
    victim.deaths++;
    victim.respawnT = 2.4;
    victim.stunT = 0;
    victim.slideT = 0;
    victim.lastHitBy = null;
    this.award(recent && recent.id !== victim.id ? recent : null, victim);
  }

  private isSafeSpot(x: number, y: number, limit: number): boolean {
    const s = this.shrink;
    const dx = x - s.x;
    const dy = y - s.y;
    return dx * dx + dy * dy <= limit * limit && !isVoidAt(this.room.map, x, y);
  }

  /** Random respawn somewhere inside the current safe circle, away from enemies. */
  private respawnSafe(p: ServerPlayer): void {
    const room = this.room;
    const s = this.shrink;
    const map = room.map;
    const limit = Math.max(1.2, s.r - 0.9);
    const others = [...room.playersMap.values()].filter((q) => q.id !== p.id && q.alive && isEnemy(room, p, q));
    let best: { x: number; y: number } | null = null;
    let bestScore = -Infinity;
    for (let i = 0; i < 30; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = Math.random() * limit;
      const tx = s.x + Math.cos(ang) * rad;
      const ty = s.y + Math.sin(ang) * rad;
      const cx = Math.floor(tx / map.tile);
      const cy = Math.floor(ty / map.tile);
      if (cx < 1 || cy < 1 || cx >= map.cols - 1 || cy >= map.rows - 1) continue;
      if (map.walls[cy * map.cols + cx] !== 0) continue;
      const wx = (cx + 0.5) * map.tile;
      const wy = (cy + 0.5) * map.tile;
      if (!this.isSafeSpot(wx, wy, Math.max(0.8, s.r - 0.9))) continue;
      let nearest = 12;
      for (const q of others) nearest = Math.min(nearest, Math.hypot(q.x - wx, q.y - wy));
      const score = nearest + Math.random() * 0.6;
      if (score > bestScore) {
        bestScore = score;
        best = { x: wx, y: wy };
      }
    }
    if (!best) {
      // fall back to a free cell near the centre
      const c = { cx: Math.round(s.x / map.tile), cy: Math.round(s.y / map.tile) };
      let guard = 0;
      while (guard++ < 30 && (c.cx < 1 || c.cy < 1 || c.cx >= map.cols - 1 || c.cy >= map.rows - 1 || map.walls[c.cy * map.cols + c.cx] !== 0)) {
        c.cx += Math.floor(Math.random() * 3) - 1;
        c.cy += Math.floor(Math.random() * 3) - 1;
      }
      best = { x: (c.cx + 0.5) * map.tile, y: (c.cy + 0.5) * map.tile };
    }
    respawnPlayer(room, p, best.x, best.y);
    p.mode.atkCd = 0.15;
  }

  private updateShrink(dt: number): void {
    const s = this.shrink;
    const room = this.room;
    if (s.phase === 'wait') {
      if (s.r > MIN_R + 0.05) {
        s.toR = Math.max(MIN_R, s.r * FACTOR);
        s.timer -= dt;
        if (s.timer <= 0) {
          s.phase = 'shrink';
          s.timer = SHRINK_DUR;
          s.fromR = s.r;
          s.toR = Math.max(MIN_R, s.r * FACTOR);
          room.fx({ t: 'shrink', x: s.x, y: s.y, v: s.toR });
        }
      } else {
        s.toR = s.r;
        s.timer = 999;
      }
    } else {
      s.timer -= dt;
      const k = Math.min(1, Math.max(0, 1 - s.timer / SHRINK_DUR));
      s.r = s.fromR + (s.toR - s.fromR) * k;
      if (s.timer <= 0) {
        s.r = s.toR;
        s.phase = 'wait';
        s.fromR = s.r;
        s.timer = WAIT;
      }
    }
  }

  private shove(p: ServerPlayer, target: ServerPlayer): void {
    const room = this.room;
    const ang = Math.atan2(target.y - p.y, target.x - p.x);
    knock(target, Math.cos(ang) * 9.4, Math.sin(ang) * 9.4, { stun: 0.22, slide: 0.52 });
    target.lastHitBy = p.id;
    target.lastHitAt = room.modeTime;
    target.hitT = 0.16;
    room.fx({ t: 'shove', x: target.x, y: target.y, p: target.id, v: 9 });
  }

  private attack(p: ServerPlayer): void {
    const room = this.room;
    if (p.mode.atkCd > 0 || !p.alive || p.stunT > 0) return;
    p.mode.atkCd = 0.82;
    setAnim(p, ANIM_ATTACK, 0.26);
    room.fx({ t: 'swing', x: p.x, y: p.y, p: p.id });
    let best: ServerPlayer | null = null;
    let bestD = Infinity;
    for (const q of room.playersMap.values()) {
      if (!q.alive || !isEnemy(room, p, q) || q.invulnT > 0) continue;
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d > 1.62) continue;
      const inCone = d < 1.05 || angleBetween(Math.atan2(dy, dx), p.dir) < 1.15;
      if (!inCone) continue;
      if (d < bestD) {
        bestD = d;
        best = q;
      }
    }
    if (best) this.shove(p, best);
  }

  private dash(p: ServerPlayer): void {
    const room = this.room;
    if (p.mode.dashCd > 0 || !p.alive || p.stunT > 0) return;
    p.mode.dashCd = 1.15;
    const ang = p.dir;
    knock(p, Math.cos(ang) * 6.6, Math.sin(ang) * 6.6, { slide: 0.22 });
    setAnim(p, ANIM_DASH, 0.3);
    room.fx({ t: 'dash', x: p.x, y: p.y, p: p.id });
  }

  private superActivate(p: ServerPlayer): void {
    const room = this.room;
    if (!trySuper(p)) return;
    const hits = enemiesInRadius(room, p, p.x, p.y, 3.35);
    for (const h of hits) {
      const ang = Math.atan2(h.p.y - p.y, h.p.x - p.x);
      const power = 20 * (1 - 0.42 * (h.dist / 3.35));
      knock(h.p, Math.cos(ang) * power, Math.sin(ang) * power, { stun: 0.3, slide: 0.58 });
      h.p.lastHitBy = p.id;
      h.p.lastHitAt = room.modeTime;
    }
    setAnim(p, ANIM_SUPER, 0.6);
    room.fx({ t: 'nova', x: p.x, y: p.y, p: p.id, v: 3.35 });
  }

  private clampToSafe(x: number, y: number, margin: number): { x: number; y: number } {
    const s = this.shrink;
    const lim = Math.max(0.8, s.r * 0.9 - margin);
    const dx = x - s.x;
    const dy = y - s.y;
    const d = Math.hypot(dx, dy);
    if (d <= lim || d < 0.001) return { x, y };
    return { x: s.x + (dx / d) * lim, y: s.y + (dy / d) * lim };
  }

  private botAI(p: ServerPlayer, dt: number): void {
    const room = this.room;
    botTickStart(p, dt);
    const s = this.shrink;
    const inner = Math.max(1.4, s.r - 1.2);
    const enemy = nearestEnemy(room, p, { aliveOnly: true });
    let tx = s.x;
    let ty = s.y;
    const fromCenter = Math.hypot(p.x - s.x, p.y - s.y);
    if (enemy) {
      const d = enemy.dist;
      const safeEnemy = Math.hypot(enemy.p.x - s.x, enemy.p.y - s.y) <= s.r - 0.3;
      if (safeEnemy) {
        tx = enemy.p.x;
        ty = enemy.p.y;
        if (d < 1.5 && p.mode.atkCd <= 0) this.attack(p);
        if (p.sup >= 100 && d < 3.0 && p.mode.atkCd <= 0.25) this.superActivate(p);
        if (p.mode.dashCd <= 0 && d > 2.8 && d < 6.5 && fromCenter < s.r * 0.72) {
          const ang = Math.atan2(ty - p.y, tx - p.x);
          const nx = p.x + Math.cos(ang) * 2.2;
          const ny = p.y + Math.sin(ang) * 2.2;
          if (this.isSafeSpot(nx, ny, Math.max(1, s.r - 1.4)) && hasLineOfSight(room.map, p.x, p.y, nx, ny, true, 0.3)) {
            p.dir = ang;
            this.dash(p);
          }
        }
      }
    } else {
      const ringR = Math.max(0.8, s.r * 0.42);
      const ang = (p.id.length * 7 + p.spawnOrdinal * 1.7 + room.modeTime * 0.15) % (Math.PI * 2);
      tx = s.x + Math.cos(ang) * ringR;
      ty = s.y + Math.sin(ang) * ringR;
    }
    // stay on the shrinking island: if near / outside the boundary head straight to the centre
    if (fromCenter > s.r * 0.72 || s.phase === 'shrink') {
      const c = this.clampToSafe(tx, ty, 1.2);
      const targetDist = Math.hypot(c.x - s.x, c.y - s.y);
      const cap = Math.max(1, s.r * 0.55);
      if (targetDist > cap) {
        tx = s.x + ((c.x - s.x) / targetDist) * cap;
        ty = s.y + ((c.y - s.y) / targetDist) * cap;
      } else {
        tx = c.x;
        ty = c.y;
      }
      if (fromCenter > inner && !enemy) {
        tx = s.x;
        ty = s.y;
      }
    }
    const safe = this.clampToSafe(tx, ty, 0.9);
    botMoveTo(room, p, safe.x, safe.y, dt, { blockVoid: true });
  }

  tick(dt: number): void {
    const room = this.room;
    simulateBotQuestions(room, dt);
    for (const p of room.playersMap.values()) {
      if (p.mode.atkCd > 0) p.mode.atkCd = Math.max(0, p.mode.atkCd - dt);
      if (p.mode.dashCd > 0) p.mode.dashCd = Math.max(0, p.mode.dashCd - dt);
    }
    for (const p of room.playersMap.values()) {
      if (p.alive && (p.isBot || !p.con)) this.botAI(p, dt);
    }
    stepPlayers(room, dt);
    applyInteractives(room, dt);
    for (const p of room.playersMap.values()) {
      if (!p.alive || p.isBot || !p.con) continue;
      if (pressed(p, 'atk')) this.attack(p);
      if (pressed(p, 'dash')) this.dash(p);
      if (pressed(p, 'sup')) this.superActivate(p);
    }
    this.updateShrink(dt);
    // stepped, slid or got caught outside the shrinking island -> fall
    for (const p of room.playersMap.values()) {
      if (!p.alive) continue;
      const s = this.shrink;
      const outside = Math.hypot(p.x - s.x, p.y - s.y) > s.r + 0.05;
      if (outside || isVoidAt(room.map, p.x, p.y)) this.fall(p);
    }
    for (const p of room.playersMap.values()) {
      if (p.alive || p.respawnT <= 0) continue;
      p.respawnT -= dt;
      if (p.respawnT <= 0) {
        p.respawnT = 0;
        this.respawnSafe(p);
      }
    }
    this.checkEnd();
  }

  private checkEnd(): void {
    const room = this.room;
    if (room.phase !== 'playing') return;
    if (room.teamsOn) {
      for (const t of [0, 1]) {
        if (this.scores[t] >= room.settings.target) {
          room.finish({ winnerTeam: t, reason: 'target' });
          return;
        }
      }
      if (room.modeTime >= room.settings.durationSec) {
        const a = this.scores[0];
        const b = this.scores[1];
        room.finish({ winnerTeam: a === b ? null : a > b ? 0 : 1, reason: 'time' });
      }
    } else {
      for (const p of room.playersMap.values()) {
        if (p.score >= this.ffaTarget) {
          room.finish({ winnerId: p.id, reason: 'target' });
          return;
        }
      }
      if (room.modeTime >= room.settings.durationSec) {
        const sorted = [...room.playersMap.values()].sort((x, y) => y.score - x.score || y.qscore - x.qscore);
        room.finish({ winnerId: sorted[0]?.id ?? null, reason: 'time' });
      }
    }
  }

  onQuestion(_p: ServerPlayer, _correct: boolean): void {}

  onKilled(victim: ServerPlayer, killer?: ServerPlayer): void {
    victim.respawnT = 2.4;
    this.award(killer || null, victim);
  }

  snapshot(): Record<string, any> {
    const room = this.room;
    const s = this.shrink;
    return {
      scores: this.scores,
      teams: room.teamsOn,
      ffaTarget: this.ffaTarget,
      timeLeft: Math.max(0, room.settings.durationSec - room.modeTime),
      island: {
        x: Math.round(s.x * 100) / 100,
        y: Math.round(s.y * 100) / 100,
        r: Math.round(s.r * 100) / 100,
        nextR: Math.round(s.toR * 100) / 100,
        timer: Math.max(0, Math.round(s.timer * 10) / 10),
        phase: s.phase,
      },
    };
  }
}

export const knockbackFactory = (room: Room): ModeInstance => new KnockbackMode(room);
