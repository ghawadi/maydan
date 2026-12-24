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
  setAnim,
  simulateBotQuestions,
  stepPlayers,
  trySuper,
  updateRespawns,
} from './helpers';
import { hasLineOfSight, isVoidAt } from '../../shared/motion';

export class KnockbackMode implements ModeInstance {
  room: Room;
  scores: [number, number] = [0, 0];
  private ffaTarget = 15;

  constructor(room: Room) {
    this.room = room;
  }

  init(): void {}

  onStart(): void {
    const room = this.room;
    room.bolts = [];
    room.pickups = [];
    room.zones = [];
    this.scores = [0, 0];
    this.ffaTarget = Math.max(5, Math.round(room.settings.target * 0.75));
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
    const cx = (room.map.meta.cx as number) ?? room.map.w / 2;
    const cy = (room.map.meta.cy as number) ?? room.map.h / 2;
    room.fx({ t: 'fall', x: victim.x, y: victim.y, z: 0, p: victim.id });
    const recent = victim.lastHitBy && room.modeTime - victim.lastHitAt < 3.5 ? room.playersMap.get(victim.lastHitBy) : null;
    victim.alive = false;
    victim.hp = 0;
    victim.deaths++;
    victim.respawnT = 2.6;
    victim.stunT = 0;
    victim.slideT = 0;
    victim.lastHitBy = null;
    this.award(recent && recent.id !== victim.id ? recent : null, victim);
    // drop them back toward the island centre while waiting to respawn
    const dx = cx - victim.x;
    const dy = cy - victim.y;
    const d = Math.hypot(dx, dy) || 1;
    victim.x = cx - (dx / d) * 3;
    victim.y = cy - (dy / d) * 3;
    void angleBetween;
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

  private botAI(p: ServerPlayer, dt: number): void {
    const room = this.room;
    botTickStart(p, dt);
    const cx = (room.map.meta.cx as number) ?? room.map.w / 2;
    const cy = (room.map.meta.cy as number) ?? room.map.h / 2;
    const R = (room.map.meta.r as number) ?? Math.min(room.map.w, room.map.h) / 2;
    const enemy = nearestEnemy(room, p, { aliveOnly: true });
    let tx = cx;
    let ty = cy;
    const fromCenter = Math.hypot(p.x - cx, p.y - cy);
    if (enemy) {
      const d = enemy.dist;
      tx = enemy.p.x;
      ty = enemy.p.y;
      if (d < 1.5 && p.mode.atkCd <= 0) this.attack(p);
      if (fromCenter > R * 0.74 && d > 2.0) {
        tx = cx;
        ty = cy;
      }
      if (p.sup >= 100 && d < 3.0 && p.mode.atkCd <= 0.25) this.superActivate(p);
      if (p.mode.dashCd <= 0 && d > 2.8 && d < 6.5 && fromCenter < R * 0.6) {
        // dash toward the target if the path is clear
        const ang = Math.atan2(ty - p.y, tx - p.x);
        if (hasLineOfSight(room.map, p.x, p.y, p.x + Math.cos(ang) * 2.2, p.y + Math.sin(ang) * 2.2, true, 0.3)) {
          p.dir = ang;
          this.dash(p);
        }
      }
    } else {
      const ringR = R * 0.45;
      const ang = (p.id.charCodeAt(p.id.length - 1) % 12) * 0.52;
      tx = cx + Math.cos(ang) * ringR;
      ty = cy + Math.sin(ang) * ringR;
    }
    botMoveTo(room, p, tx, ty, dt, { blockVoid: true });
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
    // anyone who stepped or slid off the island falls
    for (const p of room.playersMap.values()) {
      if (!p.alive) continue;
      if (isVoidAt(room.map, p.x, p.y)) this.fall(p);
    }
    updateRespawns(room, dt, (p) => {
      p.mode.atkCd = 0.15;
      p.mode.dashCd = 0;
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

  onKilled(victim: ServerPlayer, killer?: ServerPlayer): void {
    victim.respawnT = 2.6;
    this.award(killer || null, victim);
  }

  onQuestion(_p: ServerPlayer, _correct: boolean): void {}

  snapshot(): Record<string, any> {
    const room = this.room;
    return {
      scores: this.scores,
      teams: room.teamsOn,
      ffaTarget: this.ffaTarget,
      timeLeft: Math.max(0, room.settings.durationSec - room.modeTime),
    };
  }
}

export const knockbackFactory = (room: Room): ModeInstance => new KnockbackMode(room);
