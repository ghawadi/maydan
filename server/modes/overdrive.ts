import type { Room } from '../rooms';
import type { ModeInstance } from '../modeTypes';
import type { ServerPlayer } from '../state';
import { ANIM_ATTACK, ANIM_DASH } from '../../shared/types';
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
  setAnim,
  simulateBotQuestions,
  stepPlayers,
  trySuper,
  updateRespawns,
} from './helpers';
import { hasLineOfSight, circleBlocked } from '../../shared/motion';

const MAX_HP = 140;

/**
 * Overdrive — the "infinite energy" mode. Every hero's Super meter is always
 * full, so nobody needs to answer questions to use abilities: fire plasma
 * bolts, dash and spam Super novas in a pure action brawl.
 */
export class OverdriveMode implements ModeInstance {
  room: Room;
  scores: [number, number] = [0, 0];
  private target: number;

  constructor(room: Room) {
    this.room = room;
    this.target = room.settings.target;
  }

  init(): void {}

  private prep(p: ServerPlayer): void {
    p.maxHp = MAX_HP;
    p.hp = MAX_HP;
    p.mode.atkCd = 0;
    p.mode.dashCd = 0;
    p.mode.supCd = 0;
    p.sup = 100;
  }

  onStart(): void {
    const room = this.room;
    room.bolts = [];
    room.pickups = [];
    room.zones = [];
    this.scores = [0, 0];
    this.target = room.settings.target;
    for (const p of room.playersMap.values()) {
      p.mode = {};
      this.prep(p);
    }
  }

  onPlayerAdded(p: ServerPlayer, duringGame: boolean): void {
    if (duringGame) this.prep(p);
    else {
      p.maxHp = MAX_HP;
      p.hp = MAX_HP;
    }
  }

  onPlayerRemoved(_p: ServerPlayer): void {}

  private fire(p: ServerPlayer, spread = 0): void {
    const room = this.room;
    const tgt = autoTarget(room, p, 10.5, true);
    const ang = tgt ? Math.atan2(tgt.p.y - p.y, tgt.p.x - p.x) + spread : p.dir + spread;
    addBolt(room, {
      x: p.x + Math.cos(ang) * 0.55,
      y: p.y + Math.sin(ang) * 0.55,
      z: 0.5,
      vx: Math.cos(ang) * 14.6,
      vy: Math.sin(ang) * 14.6,
      vz: 0,
      k: 4,
      c: '#B9A8FF',
      team: room.teamsOn ? p.team : -1,
      owner: p.id,
      r: 0.24,
      ttl: 0.8,
      dmg: 20,
    });
    room.fx({ t: 'shoot', x: p.x, y: p.y, p: p.id });
  }

  private attack(p: ServerPlayer): void {
    if (p.mode.atkCd > 0) return;
    p.mode.atkCd = p.rapidT > 0 ? 0.18 : 0.4;
    setAnim(p, ANIM_ATTACK, 0.24);
    this.fire(p);
  }

  private dash(p: ServerPlayer): void {
    const room = this.room;
    if (p.mode.dashCd > 0 || !p.alive || p.stunT > 0) return;
    p.mode.dashCd = 1.0;
    knock(p, Math.cos(p.dir) * 7.4, Math.sin(p.dir) * 7.4, { slide: 0.22 });
    setAnim(p, ANIM_DASH, 0.3);
    room.fx({ t: 'dash', x: p.x, y: p.y, p: p.id });
  }

  private superActivate(p: ServerPlayer): void {
    const room = this.room;
    if (!p.alive || p.stunT > 0 || p.mode.supCd > 0) return;
    p.sup = 100;
    if (!trySuper(p)) return;
    p.mode.supCd = 1.1;
    const hits = enemiesInRadiusSafe(room, p, 3.2);
    for (const h of hits) {
      const ang = Math.atan2(h.p.y - p.y, h.p.x - p.x);
      const power = 11.5 * (1 - 0.3 * (h.dist / 3.2));
      knock(h.p, Math.cos(ang) * power, Math.sin(ang) * power, { stun: 0.28, slide: 0.5 });
      h.p.lastHitBy = p.id;
      h.p.lastHitAt = room.modeTime;
    }
    p.boostT = Math.max(p.boostT, 2.2);
    p.rapidT = Math.max(p.rapidT, 2.6);
    // overdrive barrage: 3 quick bolts in a small fan
    for (let i = 0; i < 3; i++) this.fire(p, -0.22 + i * 0.22);
    room.fx({ t: 'super', x: p.x, y: p.y, p: p.id });
    room.fx({ t: 'nova', x: p.x, y: p.y, p: p.id, v: 3.2 });
  }

  private botAI(p: ServerPlayer, dt: number): void {
    const room = this.room;
    botTickStart(p, dt);
    const enemy = nearestEnemy(room, p, { aliveOnly: true });
    let tx = room.map.w / 2;
    let ty = room.map.h / 2;
    if (enemy) {
      const dx = enemy.p.x - p.x;
      const dy = enemy.p.y - p.y;
      const d = Math.max(0.001, enemy.dist);
      const los = hasLineOfSight(room.map, p.x, p.y, enemy.p.x, enemy.p.y, false, 0.18);
      if (d > 6) {
        tx = enemy.p.x;
        ty = enemy.p.y;
      } else if (d < 3.2) {
        tx = p.x - (dx / d) * 4.2 - (dy / d) * 1.6;
        ty = p.y - (dy / d) * 4.2 + (dx / d) * 1.6;
      } else {
        const sgn = p.id.charCodeAt(p.id.length - 1) % 2 === 0 ? 1 : -1;
        tx = p.x + (dx / d) * 1.2 - (dy / d) * sgn * 3.4;
        ty = p.y + (dy / d) * 1.2 + (dx / d) * sgn * 3.4;
      }
      if (los && d < 9.8 && p.mode.atkCd <= 0) this.attack(p);
      if (d < 3.1 && p.mode.supCd <= 0) this.superActivate(p);
      if (p.mode.dashCd <= 0 && d > 4 && d < 8 && los) {
        p.dir = Math.atan2(dy, dx);
        this.dash(p);
      }
    }
    const clampedX = Math.max(1.2, Math.min(room.map.w - 1.2, tx));
    const clampedY = Math.max(1.2, Math.min(room.map.h - 1.2, ty));
    botMoveTo(room, p, clampedX, clampedY, dt, { blockVoid: true });
  }

  tick(dt: number): void {
    const room = this.room;
    simulateBotQuestions(room, dt);
    for (const p of room.playersMap.values()) {
      if (p.mode.atkCd > 0) p.mode.atkCd = Math.max(0, p.mode.atkCd - dt);
      if (p.mode.dashCd > 0) p.mode.dashCd = Math.max(0, p.mode.dashCd - dt);
      if (p.mode.supCd > 0) p.mode.supCd = Math.max(0, p.mode.supCd - dt);
      if (p.alive) p.sup = 100; // infinite energy: Super is always ready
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
        if (owner) {
          if (!isEnemy(room, owner, q)) continue;
        } else if (b.team !== undefined && b.team >= 0 && b.team === q.team) continue;
        if (Math.hypot(q.x - b.x, q.y - b.y) < 0.46) {
          hitPlayer(room, q, b.dmg || 20, owner);
          room.fx({ t: 'splat', x: b.x, y: b.y, p: q.id });
          hit = true;
          break;
        }
      }
      if (!hit) keep.push(b);
    }
    room.bolts = keep;
    updateRespawns(room, dt, (p) => {
      p.maxHp = MAX_HP;
      p.mode.atkCd = 0;
      p.mode.supCd = 0;
      p.sup = 100;
    });
    this.checkEnd();
  }

  private checkEnd(): void {
    const room = this.room;
    if (room.phase !== 'playing') return;
    if (room.teamsOn) {
      for (const t of [0, 1]) {
        if (this.scores[t] >= this.target) {
          room.finish({ winnerTeam: t, reason: 'target' });
          return;
        }
      }
    } else {
      for (const p of room.playersMap.values()) {
        if (p.score >= this.target) {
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

  onKilled(victim: ServerPlayer, killer?: ServerPlayer): void {
    victim.respawnT = 3.0;
    const room = this.room;
    if (killer && isEnemy(room, killer, victim)) {
      if (room.teamsOn) this.scores[killer.team === 1 ? 1 : 0] += 1;
      else killer.score += 1;
      room.fx({ t: 'score', x: victim.x, y: victim.y, p: killer.id });
    }
  }

  snapshot(): Record<string, any> {
    const room = this.room;
    return {
      scores: this.scores,
      teams: room.teamsOn,
      timeLeft: Math.max(0, room.settings.durationSec - room.modeTime),
    };
  }
}

function enemiesInRadiusSafe(room: Room, p: ServerPlayer, r: number): { p: ServerPlayer; dist: number }[] {
  // small local helper (kept separate to make the Super effect read cleanly)
  const out: { p: ServerPlayer; dist: number }[] = [];
  for (const q of room.playersMap.values()) {
    if (!q.alive || q.id === p.id || !isEnemy(room, p, q)) continue;
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d <= r) out.push({ p: q, dist: d });
  }
  return out;
}

export const overdriveFactory = (room: Room): ModeInstance => new OverdriveMode(room);
