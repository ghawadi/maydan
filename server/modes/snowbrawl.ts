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
  updateRespawns,
} from './helpers';
import { hasLineOfSight, circleBlocked } from '../../shared/motion';

const MAX_HP = 200;
const BOLT_DMG = 34;

export class SnowbrawlMode implements ModeInstance {
  room: Room;
  scores: [number, number] = [0, 0];
  private crateT = 4;
  private target: number;

  constructor(room: Room) {
    this.room = room;
    this.target = room.settings.target;
  }

  init(): void {}

  onStart(): void {
    const room = this.room;
    room.bolts = [];
    room.pickups = [];
    room.zones = [];
    this.scores = [0, 0];
    this.crateT = 4;
    this.target = room.settings.target;
    for (const p of room.playersMap.values()) {
      p.mode = { atkCd: 0 };
      p.maxHp = MAX_HP;
      p.hp = MAX_HP;
    }
    this.fixCrates(4);
  }

  onPlayerAdded(p: ServerPlayer, _duringGame: boolean): void {
    if (p.mode.atkCd === undefined) p.mode.atkCd = 0;
    p.maxHp = MAX_HP;
    p.hp = MAX_HP;
  }

  onPlayerRemoved(_p: ServerPlayer): void {}

  private fixCrates(want: number): void {
    const room = this.room;
    let have = room.pickups.filter((q) => q.k === 'crate').length;
    let guard = 0;
    while (have < want && guard++ < 25) {
      const pt = randomFloorPoint(room, Math.random, 0.75);
      if (!pt) break;
      if (room.pickups.some((q) => Math.hypot(q.x - pt.x, q.y - pt.y) < 1.5)) continue;
      room.pickups.push({ id: room.newId('k'), x: pt.x, y: pt.y, z: 0, k: 'crate', s: 'rapid' });
      have++;
    }
  }

  private fire(p: ServerPlayer, spread = 0, dmg = BOLT_DMG): void {
    const room = this.room;
    const tgt = autoTarget(room, p, 11, true);
    const ang = tgt ? Math.atan2(tgt.p.y - p.y, tgt.p.x - p.x) + spread : p.dir + spread;
    addBolt(room, {
      x: p.x + Math.cos(ang) * 0.55,
      y: p.y + Math.sin(ang) * 0.55,
      z: 0.5,
      vx: Math.cos(ang) * 13.6,
      vy: Math.sin(ang) * 13.6,
      vz: 0,
      k: 0,
      c: '#EAF6FF',
      team: room.teamsOn ? p.team : -1,
      owner: p.id,
      r: 0.24,
      ttl: 1.0,
      dmg,
    });
    room.fx({ t: 'throw', x: p.x, y: p.y, p: p.id });
  }

  private attack(p: ServerPlayer): void {
    if (p.mode.atkCd > 0) return;
    p.mode.atkCd = p.rapidT > 0 ? 0.2 : 0.52;
    setAnim(p, ANIM_ATTACK, 0.26);
    this.fire(p);
  }

  private superActivate(p: ServerPlayer): void {
    if (!trySuper(p)) return;
    p.rapidT = Math.max(p.rapidT, 3.0);
    for (let i = 0; i < 9; i++) this.fire(p, -0.66 + (i / 8) * 1.32, 30);
    this.room.fx({ t: 'super', x: p.x, y: p.y, p: p.id });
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
      if (d > 6.2) {
        tx = enemy.p.x;
        ty = enemy.p.y;
      } else if (d < 3.4) {
        tx = p.x - (dx / d) * 4.5 - (dy / d) * 1.5;
        ty = p.y - (dy / d) * 4.5 + (dx / d) * 1.5;
      } else {
        const sgn = p.id.charCodeAt(p.id.length - 1) % 2 === 0 ? 1 : -1;
        tx = p.x + (dx / d) * 1.5 - (dy / d) * sgn * 3.5;
        ty = p.y + (dy / d) * 1.5 + (dx / d) * sgn * 3.5;
      }
      if (d < 10 && p.mode.atkCd <= 0 && hasLineOfSight(room.map, p.x, p.y, enemy.p.x, enemy.p.y, false, 0.18)) {
        this.attack(p);
      }
      if (p.sup >= 100 && d < 7) this.superActivate(p);
    } else {
      const crate = room.pickups.find((q) => q.k === 'crate');
      if (crate) {
        tx = crate.x;
        ty = crate.y;
      }
    }
    botMoveTo(room, p, tx, ty, dt, { blockVoid: true });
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
    // human action edges
    for (const p of room.playersMap.values()) {
      if (!p.alive || p.isBot || !p.con) continue;
      if (pressed(p, 'atk')) this.attack(p);
      if (pressed(p, 'sup')) this.superActivate(p);
    }
    // crates pickup
    for (const p of room.playersMap.values()) {
      if (!p.alive) continue;
      for (let i = room.pickups.length - 1; i >= 0; i--) {
        const k = room.pickups[i];
        if (k.k !== 'crate') continue;
        if (Math.hypot(k.x - p.x, k.y - p.y) < 0.72) {
          room.pickups.splice(i, 1);
          p.rapidT = Math.max(p.rapidT, 6.5);
          room.fx({ t: 'pickup', x: k.x, y: k.y, p: p.id });
          room.fx({ t: 'rapid', x: p.x, y: p.y, p: p.id });
        }
      }
    }
    // crates respawn
    const crates = room.pickups.filter((q) => q.k === 'crate').length;
    if (crates < 4) {
      this.crateT -= dt;
      if (this.crateT <= 0) {
        this.fixCrates(4);
        this.crateT = 12;
      }
    }
    // snowballs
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
          const killed = hitPlayer(room, q, b.dmg || 37, owner);
          room.fx({ t: 'splat', x: b.x, y: b.y, p: q.id });
          if (!killed) knock(q, b.vx * 0.12, b.vy * 0.12, { slide: 0.1 });
          hit = true;
          break;
        }
      }
      if (!hit) keep.push(b);
    }
    room.bolts = keep;
    updateRespawns(room, dt, (p) => {
      p.mode.atkCd = 0;
      p.maxHp = MAX_HP;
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

  onQuestion(_p: ServerPlayer, _correct: boolean): void {
    // Questions only charge Super energy (handled by applyAnswer); no extra perks.
  }

  onKilled(victim: ServerPlayer, killer?: ServerPlayer): void {
    victim.respawnT = 3.0;
    const room = this.room;
    if (killer && isEnemy(room, killer, victim)) {
      if (room.teamsOn && killer.team === 0) this.scores[0] += 1;
      else if (room.teamsOn && killer.team === 1) this.scores[1] += 1;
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

export const snowbrawlFactory = (room: Room): ModeInstance => new SnowbrawlMode(room);
