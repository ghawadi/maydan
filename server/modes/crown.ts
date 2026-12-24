import type { Room } from '../rooms';
import type { ModeInstance } from '../modeTypes';
import type { ServerPlayer } from '../state';
import { ANIM_ATTACK, ANIM_DASH, ANIM_SUPER, ST_CARRY } from '../../shared/types';
import {
  applyInteractives,
  botMoveTo,
  botTickStart,
  circleFree,
  enemiesInRadius,
  isEnemy,
  knock,
  nearestEnemy,
  pressed,
  setAnim,
  simulateBotQuestions,
  stepPlayers,
  trySuper,
  updateRespawns,
} from './helpers';
import { hasLineOfSight } from '../../shared/motion';

interface CrownState {
  homeX: number;
  homeY: number;
  x: number;
  y: number;
  z: number;
  state: 'free' | 'held';
  holder: string | null;
  lockT: number;
}

export class CrownMode implements ModeInstance {
  room: Room;
  scores: [number, number] = [0, 0];
  crown!: CrownState;
  private acc = 0;
  private ffaTarget: number;

  constructor(room: Room) {
    this.room = room;
    this.ffaTarget = Math.max(15, Math.round(room.settings.target * 0.66));
  }

  init(): void {
    const hx = (this.room.map.meta.crown?.x as number) ?? this.room.map.w / 2;
    const hy = (this.room.map.meta.crown?.y as number) ?? this.room.map.h / 2;
    this.crown = { homeX: hx, homeY: hy, x: hx, y: hy, z: 1.2, state: 'free', holder: null, lockT: 0.5 };
  }

  onStart(): void {
    const room = this.room;
    room.bolts = [];
    room.pickups = [];
    room.zones = [];
    this.scores = [0, 0];
    this.acc = 0;
    this.crown = { ...this.crown, x: this.crown.homeX, y: this.crown.homeY, z: 1.2, state: 'free', holder: null, lockT: 0.6 };
    this.ffaTarget = Math.max(15, Math.round(room.settings.target * 0.66));
    for (const p of room.playersMap.values()) p.mode = { atkCd: 0, dashCd: 0, crownT: 0 };
  }

  onPlayerAdded(p: ServerPlayer, _duringGame: boolean): void {
    if (p.mode.atkCd === undefined) p.mode.atkCd = 0;
    if (p.mode.dashCd === undefined) p.mode.dashCd = 0;
  }

  onPlayerRemoved(p: ServerPlayer): void {
    if (this.crown.state === 'held' && this.crown.holder === p.id) {
      this.crown.state = 'free';
      this.crown.holder = null;
      this.crown.x = p.x;
      this.crown.y = p.y;
      this.crown.z = 1.2;
      this.crown.lockT = 0.6;
    }
  }

  private addPoint(p: ServerPlayer): void {
    p.score += 1;
    if (this.room.teamsOn) this.scores[p.team === 1 ? 1 : 0] += 1;
  }

  private dropCrown(holder: ServerPlayer): void {
    if (this.crown.state !== 'held' || this.crown.holder !== holder.id) return;
    const room = this.room;
    this.crown.state = 'free';
    this.crown.holder = null;
    this.crown.x = Math.max(0.6, Math.min(room.map.w - 0.6, holder.x));
    this.crown.y = Math.max(0.6, Math.min(room.map.h - 0.6, holder.y));
    this.crown.z = 1.2;
    this.crown.lockT = 0.75;
    room.fx({ t: 'crown_drop', x: this.crown.x, y: this.crown.y, p: holder.id, c: '#FFC857' });
  }

  private shove(p: ServerPlayer, target: ServerPlayer, power = 9.4, pop = 3.7): void {
    const room = this.room;
    const ang = Math.atan2(target.y - p.y, target.x - p.x);
    knock(target, Math.cos(ang) * power, Math.sin(ang) * power, { stun: 0.32, slide: 0.38, pop });
    target.lastHitBy = p.id;
    target.lastHitAt = room.modeTime;
    target.hitT = 0.18;
    setAnim(target, 3, 0.22);
    if (this.crown.state === 'held' && this.crown.holder === target.id) this.dropCrown(target);
    room.fx({ t: 'shove', x: target.x, y: target.y, z: target.z, p: target.id, v: Math.round(power) });
  }

  private attack(p: ServerPlayer): void {
    const room = this.room;
    if (p.mode.atkCd > 0 || !p.alive || p.stunT > 0) return;
    p.mode.atkCd = 0.95;
    setAnim(p, ANIM_ATTACK, 0.26);
    let best: ServerPlayer | null = null;
    let bestD = Infinity;
    for (const q of room.playersMap.values()) {
      if (!q.alive || !isEnemy(room, p, q) || q.invulnT > 0) continue;
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d > 2.55 || Math.abs(q.z - p.z) > 2.2) continue;
      const ang = Math.abs(Math.atan2(Math.sin(Math.atan2(dy, dx) - p.dir), Math.cos(Math.atan2(dy, dx) - p.dir)));
      if (d > 1.45 && ang > 1.25) continue;
      if (d < bestD) {
        bestD = d;
        best = q;
      }
    }
    if (best) this.shove(p, best);
    else room.fx({ t: 'swing', x: p.x, y: p.y, z: p.z, p: p.id });
  }

  private dash(p: ServerPlayer): void {
    const room = this.room;
    if (p.mode.dashCd > 0 || !p.alive || p.stunT > 0) return;
    p.mode.dashCd = 1.9;
    knock(p, Math.cos(p.dir) * 8.2, Math.sin(p.dir) * 8.2, { slide: 0.22 });
    setAnim(p, ANIM_DASH, 0.3);
    room.fx({ t: 'dash', x: p.x, y: p.y, z: p.z, p: p.id });
  }

  private superActivate(p: ServerPlayer): void {
    const room = this.room;
    if (!trySuper(p)) return;
    const hits = enemiesInRadius(room, p, p.x, p.y, 4.5);
    for (const h of hits) {
      if (Math.abs(h.p.z - p.z) > 2.6) continue;
      const ang = Math.atan2(h.p.y - p.y, h.p.x - p.x);
      const power = 11.8 * (1 - 0.25 * (h.dist / 4.5));
      knock(h.p, Math.cos(ang) * power, Math.sin(ang) * power, { stun: 0.32, slide: 0.44, pop: 3.6 });
      h.p.lastHitBy = p.id;
      h.p.lastHitAt = room.modeTime;
      h.p.hitT = 0.18;
      if (this.crown.state === 'held' && this.crown.holder === h.p.id) this.dropCrown(h.p);
    }
    p.boostT = Math.max(p.boostT, 1.6);
    setAnim(p, ANIM_SUPER, 0.6);
    room.fx({ t: 'nova', x: p.x, y: p.y, z: p.z, p: p.id, v: 4.5 });
  }

  private botAI(p: ServerPlayer, dt: number): void {
    const room = this.room;
    botTickStart(p, dt);
    const b = p.brain;
    const crown = this.crown;
    const holding = crown.state === 'held' && crown.holder === p.id;
    if (holding) {
      // flee from the nearest enemy
      const enemy = nearestEnemy(room, p, { aliveOnly: true });
      if (b.thinkT <= 0 || !circleFree(room.map, b.wx || 0.1, b.wy || 0.1, 0.6)) {
        b.thinkT = 0.35;
        let best = { x: room.map.w / 2, y: room.map.h / 2 };
        let bestScore = -Infinity;
        const enemies = [...room.playersMap.values()].filter((q) => q.alive && isEnemy(room, p, q));
        for (let i = 0; i < 10; i++) {
          const ang = (i / 10) * Math.PI * 2;
          for (const dist of [4.5, 7.5]) {
            const cx = p.x + Math.cos(ang) * dist;
            const cy = p.y + Math.sin(ang) * dist;
            if (cx < 1.6 || cy < 1.6 || cx > room.map.w - 1.6 || cy > room.map.h - 1.6) continue;
            if (!circleFree(room.map, cx, cy, 0.75)) continue;
            let minE = 12;
            for (const e of enemies) minE = Math.min(minE, Math.hypot(e.x - cx, e.y - cy));
            const score = minE - Math.hypot(cx - p.x, cy - p.y) * 0.12;
            if (score > bestScore) {
              bestScore = score;
              best = { x: cx, y: cy };
            }
          }
        }
        b.wx = best.x;
        b.wy = best.y;
      }
      b.thinkT -= dt;
      botMoveTo(room, p, b.wx, b.wy, dt, { stopDist: 0.5, blockVoid: true });
      if (enemy && enemy.dist < 4.2 && p.mode.dashCd <= 0) {
        const fleeAng = Math.atan2(b.wy - p.y, b.wx - p.x);
        if (hasLineOfSight(room.map, p.x, p.y, p.x + Math.cos(fleeAng) * 2.5, p.y + Math.sin(fleeAng) * 2.5, true, 0.5)) {
          p.dir = fleeAng;
          this.dash(p);
        }
      }
      if (p.sup >= 100 && enemy && enemy.dist < 2.9) this.superActivate(p);
      return;
    }
    if (crown.state === 'free') {
      botMoveTo(room, p, crown.x, crown.y, dt, { stopDist: 0.4, blockVoid: true });
      return;
    }
    const holder = crown.holder ? room.playersMap.get(crown.holder) || null : null;
    if (!holder || !holder.alive) {
      botMoveTo(room, p, crown.x, crown.y, dt, { stopDist: 0.4, blockVoid: true });
      return;
    }
    const d = Math.hypot(holder.x - p.x, holder.y - p.y);
    botMoveTo(room, p, holder.x, holder.y, dt, { stopDist: 1.15, blockVoid: true });
    if (d < 2.15 && p.mode.atkCd <= 0) this.attack(p);
    if (p.sup >= 100 && d < 3.5) this.superActivate(p);
    if (p.mode.dashCd <= 0 && d > 5 && d < 12) {
      const ang = Math.atan2(holder.y - p.y, holder.x - p.x);
      if (hasLineOfSight(room.map, p.x, p.y, p.x + Math.cos(ang) * 2.5, p.y + Math.sin(ang) * 2.5, true, 0.5)) {
        p.dir = ang;
        this.dash(p);
      }
    }
  }

  private updateCrown(dt: number): void {
    const room = this.room;
    const c = this.crown;
    if (c.state === 'free') {
      if (c.lockT > 0) c.lockT = Math.max(0, c.lockT - dt);
      if (c.lockT > 0) return;
      let best: ServerPlayer | null = null;
      let bestD = Infinity;
      for (const p of room.playersMap.values()) {
        if (!p.alive || p.stunT > 0) continue;
        const d = Math.hypot(p.x - c.x, p.y - c.y);
        if (d < 1.45 && d < bestD) {
          bestD = d;
          best = p;
        }
      }
      if (best) {
        c.state = 'held';
        c.holder = best.id;
        best.boostT = Math.max(best.boostT, 0.6);
        room.fx({ t: 'crown_take', x: best.x, y: best.y, z: best.z, p: best.id, c: '#FFC857' });
      }
      return;
    }
    const holder = c.holder ? room.playersMap.get(c.holder) || null : null;
    if (!holder || !holder.alive) {
      if (holder) this.dropCrown(holder);
      else {
        c.state = 'free';
        c.holder = null;
        c.z = 1.2;
        c.lockT = 0.5;
      }
      return;
    }
    c.x = holder.x;
    c.y = holder.y;
    c.z = 1.2;
    holder.extraBits |= ST_CARRY;
    holder.ex = { ...(holder.ex || {}), crown: 1 };
    this.acc += dt;
    let guard = 0;
    while (this.acc >= 1 && guard++ < 4) {
      this.acc -= 1;
      this.addPoint(holder);
    }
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
    this.updateCrown(dt);
    updateRespawns(room, dt, (p) => {
      p.mode.atkCd = 0.2;
    });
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
    } else {
      for (const p of room.playersMap.values()) {
        if (p.score >= this.ffaTarget) {
          room.finish({ winnerId: p.id, reason: 'target' });
          return;
        }
      }
    }
    if (room.modeTime >= room.settings.durationSec) {
      if (room.teamsOn) {
        const a = this.scores[0];
        const b = this.scores[1];
        room.finish({ winnerTeam: a === b ? null : a > b ? 0 : 1, reason: 'time' });
      } else {
        const sorted = [...room.playersMap.values()].sort((x, y) => y.score - x.score || y.qscore - x.qscore);
        room.finish({ winnerId: sorted[0]?.id ?? null, reason: 'time' });
      }
    }
  }

  onQuestion(_p: ServerPlayer, _correct: boolean): void {}

  onKilled(victim: ServerPlayer, _killer?: ServerPlayer): void {
    if (this.crown.state === 'held' && this.crown.holder === victim.id) this.dropCrown(victim);
    victim.respawnT = 3.0;
  }

  snapshot(): Record<string, any> {
    const room = this.room;
    const c = this.crown;
    return {
      scores: [Math.round(this.scores[0] * 10) / 10, Math.round(this.scores[1] * 10) / 10],
      teams: room.teamsOn,
      ffaTarget: this.ffaTarget,
      crown: {
        x: Math.round(c.x * 100) / 100,
        y: Math.round(c.y * 100) / 100,
        z: Math.round(c.z * 100) / 100,
        state: c.state,
        holder: c.holder,
        lock: c.lockT > 0 ? 1 : 0,
      },
      acc: Math.round(this.acc * 10) / 10,
      timeLeft: Math.max(0, room.settings.durationSec - room.modeTime),
    };
  }
}

export const crownFactory = (room: Room): ModeInstance => new CrownMode(room);
