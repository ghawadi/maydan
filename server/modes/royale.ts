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
  circleFree,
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

interface Storm {
  x: number;
  y: number;
  r: number;
  tx: number;
  ty: number;
  tr: number;
  phase: 'wait' | 'shrink';
  timer: number;
  dur: number;
  fx0: number;
  fy0: number;
  fr0: number;
}

export class RoyaleMode implements ModeInstance {
  room: Room;
  private storm: Storm;
  private itemT = 3;
  private tickCount = 0;

  constructor(room: Room) {
    this.room = room;
    const w = room.map.w;
    const h = room.map.h;
    this.storm = {
      x: w / 2,
      y: h / 2,
      r: Math.hypot(w, h) * 0.5 * 0.97,
      tx: w / 2,
      ty: h / 2,
      tr: Math.hypot(w, h) * 0.5 * 0.6,
      phase: 'wait',
      timer: 15,
      dur: 11,
      fx0: w / 2,
      fy0: h / 2,
      fr0: Math.hypot(w, h) * 0.5 * 0.97,
    };
  }

  init(): void {}

  private pickNextTarget(): void {
    const room = this.room;
    const s = this.storm;
    const cx = room.map.w / 2;
    const cy = room.map.h / 2;
    const ang = Math.random() * Math.PI * 2;
    const rad = Math.random() * Math.min(7, room.map.w * 0.12);
    s.tx = Math.max(6, Math.min(room.map.w - 6, cx + Math.cos(ang) * rad));
    s.ty = Math.max(6, Math.min(room.map.h - 6, cy + Math.sin(ang) * rad));
    s.tr = Math.max(3.2, s.r * 0.62);
  }

  onStart(): void {
    const room = this.room;
    room.bolts = [];
    room.pickups = [];
    room.zones = [];
    const w = room.map.w;
    const h = room.map.h;
    const r0 = Math.hypot(w, h) * 0.5 * 0.97;
    this.storm = {
      x: w / 2,
      y: h / 2,
      r: r0,
      tx: w / 2,
      ty: h / 2,
      tr: r0 * 0.62,
      phase: 'wait',
      timer: 15,
      dur: 11,
      fx0: w / 2,
      fy0: h / 2,
      fr0: r0,
    };
    this.pickNextTarget();
    this.itemT = 3;
    for (const p of room.playersMap.values()) {
      p.mode = { atkCd: 0, eliminated: false, stormHit: 0 };
    }
    for (let i = 0; i < 12; i++) this.spawnItem();
  }

  private spawnItem(): void {
    const room = this.room;
    const kinds = ['heal', 'shield', 'rapid'] as const;
    const kind = kinds[Math.floor(Math.random() * kinds.length)];
    const pt = randomFloorPoint(room, Math.random, 0.8);
    if (room.pickups.some((q) => Math.hypot(q.x - pt.x, q.y - pt.y) < 1.2)) return;
    room.pickups.push({ id: room.newId('k'), x: pt.x, y: pt.y, z: 0, k: kind });
  }

  onPlayerAdded(p: ServerPlayer, _duringGame: boolean): void {
    if (p.mode.atkCd === undefined) p.mode.atkCd = 0;
    if (p.mode.eliminated === undefined) p.mode.eliminated = false;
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
      vx: Math.cos(ang) * 13.6,
      vy: Math.sin(ang) * 13.6,
      vz: 0,
      k: 1,
      c: '#A79BFF',
      team: -1,
      owner: p.id,
      r: 0.22,
      ttl: 0.86,
      dmg: 17,
    });
    room.fx({ t: 'shoot', x: p.x, y: p.y, p: p.id });
  }

  private attack(p: ServerPlayer): void {
    if (p.mode.atkCd > 0) return;
    p.mode.atkCd = p.rapidT > 0 ? 0.22 : 0.5;
    setAnim(p, ANIM_ATTACK, 0.24);
    this.fire(p);
  }

  private superActivate(p: ServerPlayer): void {
    if (!trySuper(p)) return;
    p.shieldT = Math.max(p.shieldT, 3);
    p.rapidT = Math.max(p.rapidT, 3.5);
    for (let i = 0; i < 5; i++) this.fire(p, -0.44 + i * 0.22);
    this.room.fx({ t: 'super', x: p.x, y: p.y, p: p.id });
  }

  private botAI(p: ServerPlayer, dt: number): void {
    const room = this.room;
    const s = this.storm;
    botTickStart(p, dt);
    const b = p.brain;
    const dc = Math.hypot(p.x - s.x, p.y - s.y);
    // storm safety first
    if (dc > s.r - 2.0) {
      const ang = Math.atan2(s.y - p.y, s.x - p.x) + (p.id.charCodeAt(p.id.length - 1) % 5 - 2) * 0.2;
      const rr = Math.max(0, s.r * 0.5);
      const tx = s.x + Math.cos(ang) * rr * 0.5;
      const ty = s.y + Math.sin(ang) * rr * 0.5;
      botMoveTo(room, p, tx, ty, dt, { blockVoid: true });
      if (b.wanderT <= 0) {
        b.wanderT = 1.5;
        b.wx = s.x + Math.cos(Math.random() * 6.28) * Math.max(0, s.r * 0.5);
        b.wy = s.y + Math.sin(Math.random() * 6.28) * Math.max(0, s.r * 0.5);
      }
      b.wanderT -= dt;
      return;
    }
    const enemy = nearestEnemy(room, p, { aliveOnly: true, los: false });
    let tx: number | null = null;
    let ty: number | null = null;
    let canShoot = false;
    if (enemy) {
      const d = enemy.dist;
      const los = hasLineOfSight(room.map, p.x, p.y, enemy.p.x, enemy.p.y, false, 0.18);
      canShoot = los && d < 9.6;
      const dx = (enemy.p.x - p.x) / Math.max(0.001, d);
      const dy = (enemy.p.y - p.y) / Math.max(0.001, d);
      const sgn = p.id.charCodeAt(p.id.length - 1) % 2 === 0 ? 1 : -1;
      if (d > 6) {
        tx = enemy.p.x;
        ty = enemy.p.y;
      } else if (d < 3.2) {
        tx = p.x - dx * 3.5 - dy * sgn * 1.5;
        ty = p.y - dy * 3.5 + dx * sgn * 1.5;
      } else {
        tx = p.x - dy * sgn * 3.0 + dx * 0.5;
        ty = p.y + dx * sgn * 3.0 + dy * 0.5;
      }
      if (p.sup >= 100 && d < 6.5 && los) this.superActivate(p);
    } else {
      // loot nearby items first
      let bestItem = null;
      let bestD = 9;
      for (const it of room.pickups) {
        const d = Math.hypot(it.x - p.x, it.y - p.y);
        if (d < bestD) {
          bestD = d;
          bestItem = it;
        }
      }
      if (bestItem) {
        tx = bestItem.x;
        ty = bestItem.y;
      }
    }
    if (tx === null || ty === null) {
      // make sure the wander point is inside the storm
      const wd = b.wx && b.wy ? Math.hypot(b.wx - s.x, b.wy - s.y) : 999;
      if (b.wanderT <= 0 || wd > s.r * 0.72) {
        b.wanderT = 2.2;
        const ang = Math.random() * Math.PI * 2;
        const rr = Math.random() * Math.max(0.5, s.r * 0.55);
        b.wx = s.x + Math.cos(ang) * rr;
        b.wy = s.y + Math.sin(ang) * rr;
      }
      tx = b.wx;
      ty = b.wy;
    }
    b.wanderT -= dt;
    // don't wander outside the safe circle
    const td = Math.hypot(tx - s.x, ty - s.y);
    if (td > s.r - 1.5) {
      tx = s.x + ((tx - s.x) / td) * Math.max(0, s.r - 1.8);
      ty = s.y + ((ty - s.y) / td) * Math.max(0, s.r - 1.8);
    }
    if (canShoot && p.mode.atkCd <= 0) this.attack(p);
    botMoveTo(room, p, tx, ty, dt, { blockVoid: true });
  }

  tick(dt: number): void {
    const room = this.room;
    const s = this.storm;
    simulateBotQuestions(room, dt);
    this.tickCount++;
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
          p.hp = Math.min(p.maxHp, p.hp + 35);
          room.fx({ t: 'heal', x: p.x, y: p.y, p: p.id });
        } else if (it.k === 'shield') {
          p.shieldT = Math.max(p.shieldT, 9);
          room.fx({ t: 'shield', x: p.x, y: p.y, p: p.id });
        } else if (it.k === 'rapid') {
          p.rapidT = Math.max(p.rapidT, 6);
          room.fx({ t: 'rapid', x: p.x, y: p.y, p: p.id });
        }
        room.fx({ t: 'pickup', x: it.x, y: it.y, p: p.id });
      }
    }
    // item respawns
    const items = room.pickups.length;
    if (items < 12) {
      this.itemT -= dt;
      if (this.itemT <= 0) {
        this.spawnItem();
        this.itemT = 3.2;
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
          hitPlayer(room, q, b.dmg || 17, owner);
          room.fx({ t: 'splat', x: b.x, y: b.y, p: q.id });
          hit = true;
          break;
        }
      }
      if (!hit) keep.push(b);
    }
    room.bolts = keep;
    // storm phases
    s.timer -= dt;
    if (s.phase === 'wait') {
      if (s.timer <= 0) {
        s.phase = 'shrink';
        s.timer = s.dur;
        s.fx0 = s.x;
        s.fy0 = s.y;
        s.fr0 = s.r;
        room.fx({ t: 'storm', x: s.tx, y: s.ty, v: s.tr });
      }
    } else {
      const t = Math.min(1, 1 - s.timer / s.dur);
      s.x = s.fx0 + (s.tx - s.fx0) * t;
      s.y = s.fy0 + (s.ty - s.fy0) * t;
      s.r = s.fr0 + (s.tr - s.fr0) * t;
      if (s.timer <= 0) {
        s.x = s.tx;
        s.y = s.ty;
        s.r = s.tr;
        s.phase = 'wait';
        s.timer = 14;
        this.pickNextTarget();
      }
    }
    // storm damage
    for (const p of room.playersMap.values()) {
      if (!p.alive) continue;
      if (Math.hypot(p.x - s.x, p.y - s.y) > s.r) {
        p.hp -= 7.5 * dt;
        p.mode.stormHit = 1;
        p.ex = { ...(p.ex || {}), storm: 1 };
        if (this.tickCount % 12 === 0) room.fx({ t: 'stormhit', x: p.x, y: p.y, p: p.id });
        if (p.hp <= 0) hitPlayer(room, p, 99999, null, { ignoreInvuln: true });
      }
    }
    this.checkEnd();
  }

  private checkEnd(): void {
    const room = this.room;
    if (room.phase !== 'playing') return;
    const alive = [...room.playersMap.values()].filter((p) => p.alive);
    if (alive.length <= 1) {
      room.finish({ winnerId: alive[0]?.id ?? null, reason: alive.length === 0 ? 'wipe' : 'survival' });
      return;
    }
    if (room.modeTime >= room.settings.durationSec) {
      const sorted = [...alive].sort((a, b) => b.score - a.score || b.qscore - a.qscore);
      const top = sorted[0] || [...room.playersMap.values()].sort((a, b) => b.score - a.score)[0];
      room.finish({ winnerId: top?.id ?? null, reason: 'time' });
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
    const s = this.storm;
    const players = [...room.playersMap.values()];
    return {
      storm: {
        x: Math.round(s.x * 100) / 100,
        y: Math.round(s.y * 100) / 100,
        r: Math.round(s.r * 100) / 100,
        tx: Math.round(s.tx * 100) / 100,
        ty: Math.round(s.ty * 100) / 100,
        tr: Math.round(s.tr * 100) / 100,
        phase: s.phase,
        timer: Math.max(0, Math.round(s.timer * 10) / 10),
        dur: s.dur,
      },
      alive: players.filter((p) => p.alive).length,
      total: players.length,
      timeLeft: Math.max(0, room.settings.durationSec - room.modeTime),
    };
  }
}

export const royaleFactory = (room: Room): ModeInstance => new RoyaleMode(room);
