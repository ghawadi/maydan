import type { Room } from '../rooms';
import type { ModeInstance } from '../modeTypes';
import type { ServerPlayer } from '../state';
import { ANIM_ATTACK, ANIM_SUPER, ST_CARRY } from '../../shared/types';
import {
  applyInteractives,
  botMoveTo,
  botTickStart,
  circleFree,
  enemiesInRadius,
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

interface Bomb {
  x: number;
  y: number;
  state: 'free' | 'held' | 'respawning';
  holder: string | null;
  fuse: number;
  maxFuse: number;
}

const BLAST_RADIUS = 2.3;

export class FuseMode implements ModeInstance {
  room: Room;
  bomb: Bomb;
  private tickCount = 0;

  constructor(room: Room) {
    this.room = room;
    this.bomb = { x: room.map.w / 2, y: room.map.h / 2, state: 'free', holder: null, fuse: 13, maxFuse: 13 };
  }

  init(): void {}

  onStart(): void {
    const room = this.room;
    room.bolts = [];
    room.pickups = [];
    room.zones = [];
    this.bomb = {
      x: room.map.w / 2,
      y: room.map.h / 2,
      state: 'free',
      holder: null,
      fuse: 13,
      maxFuse: 13,
    };
    for (const p of room.playersMap.values()) {
      p.mode = { atkCd: 0, eliminated: false };
    }
  }

  onPlayerAdded(p: ServerPlayer, _duringGame: boolean): void {
    if (p.mode.atkCd === undefined) p.mode.atkCd = 0;
    if (p.mode.eliminated === undefined) p.mode.eliminated = false;
  }

  onPlayerRemoved(p: ServerPlayer): void {
    if (this.bomb.holder === p.id) {
      this.bomb.state = 'respawning';
      this.bomb.holder = null;
      this.bomb.fuse = 1.4;
    }
  }

  private passBomb(from: ServerPlayer, to: ServerPlayer): void {
    const room = this.room;
    if (this.bomb.state !== 'held' || this.bomb.holder !== from.id || !to.alive) return;
    this.bomb.holder = to.id;
    to.boostT = Math.max(to.boostT, 1.15);
    room.fx({ t: 'bomb_pass', x: to.x, y: to.y, p: to.id, c: '#FF7A3D' });
  }

  private attack(p: ServerPlayer): void {
    const room = this.room;
    if (p.mode.atkCd > 0 || !p.alive || p.stunT > 0) return;
    const holding = this.bomb.state === 'held' && this.bomb.holder === p.id;
    if (holding) {
      p.mode.atkCd = 0.32;
      setAnim(p, ANIM_ATTACK, 0.24);
      let best: ServerPlayer | null = null;
      let bestD = Infinity;
      for (const q of room.playersMap.values()) {
        if (!q.alive || !isEnemy(room, p, q) || q.invulnT > 0) continue;
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        if (d <= 1.78 && d < bestD) {
          bestD = d;
          best = q;
        }
      }
      if (best) this.passBomb(p, best);
      else room.fx({ t: 'swing', x: p.x, y: p.y, p: p.id });
      return;
    }
    p.mode.atkCd = 0.88;
    setAnim(p, ANIM_ATTACK, 0.26);
    let best: ServerPlayer | null = null;
    let bestD = Infinity;
    for (const q of room.playersMap.values()) {
      if (!q.alive || q.invulnT > 0) continue;
      if (room.teamsOn && !isEnemy(room, p, q)) continue;
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d <= 1.55 && d < bestD) {
        bestD = d;
        best = q;
      }
    }
    if (best && best.id !== p.id) {
      const ang = Math.atan2(best.y - p.y, best.x - p.x);
      knock(best, Math.cos(ang) * 7.4, Math.sin(ang) * 7.4, { stun: 0.42, slide: 0.42 });
      best.lastHitBy = p.id;
      best.lastHitAt = room.modeTime;
      best.hitT = 0.16;
      room.fx({ t: 'shove', x: best.x, y: best.y, p: best.id, v: 8 });
    } else {
      room.fx({ t: 'swing', x: p.x, y: p.y, p: p.id });
    }
  }

  private superActivate(p: ServerPlayer): void {
    const room = this.room;
    if (!trySuper(p)) return;
    const holding = this.bomb.state === 'held' && this.bomb.holder === p.id;
    if (holding) {
      // coolant: extend the fuse
      const cap = this.bomb.maxFuse + 2.2;
      this.bomb.fuse = Math.min(cap, this.bomb.fuse + 2.9);
      room.fx({ t: 'cool', x: p.x, y: p.y, p: p.id, c: '#4DC3FF' });
    } else {
      p.boostT = Math.max(p.boostT, 2.3);
      const hits = enemiesInRadius(room, p, p.x, p.y, 2.85);
      for (const h of hits) {
        const ang = Math.atan2(h.p.y - p.y, h.p.x - p.x);
        knock(h.p, Math.cos(ang) * 8.8, Math.sin(ang) * 8.8, { stun: 0.26, slide: 0.45 });
        h.p.lastHitBy = p.id;
        h.p.lastHitAt = room.modeTime;
      }
      setAnim(p, ANIM_SUPER, 0.6);
      room.fx({ t: 'nova', x: p.x, y: p.y, p: p.id, v: 2.85 });
    }
  }

  private botAI(p: ServerPlayer, dt: number): void {
    const room = this.room;
    botTickStart(p, dt);
    const b = p.brain;
    const bomb = this.bomb;
    const holding = bomb.state === 'held' && bomb.holder === p.id;
    if (holding) {
      const enemy = nearestEnemy(room, p, { aliveOnly: true });
      if (b.attackT > 0) b.attackT -= dt;
      if (enemy) {
        botMoveTo(room, p, enemy.p.x, enemy.p.y, dt, { stopDist: 0.75, blockVoid: true });
        if (enemy.dist < 1.68 && b.attackT <= 0) {
          this.attack(p);
          b.attackT = 0.36;
        }
      }
      if (p.sup >= 100 && bomb.fuse < 4.5) this.superActivate(p);
      return;
    }
    if (bomb.state === 'free') {
      // nearest bot goes for it, others wait around
      let nearest: ServerPlayer | null = null;
      let nd = Infinity;
      for (const q of room.playersMap.values()) {
        if (!q.alive) continue;
        const d = Math.hypot(q.x - bomb.x, q.y - bomb.y) + (q.id.charCodeAt(q.id.length - 1) % 3) * 0.4;
        if (d < nd) {
          nd = d;
          nearest = q;
        }
      }
      if (nearest && nearest.id === p.id) {
        botMoveTo(room, p, bomb.x, bomb.y, dt, { stopDist: 0.3, blockVoid: true });
      } else {
        this.wander(p, dt);
      }
      return;
    }
    const holder = bomb.holder ? room.playersMap.get(bomb.holder) || null : null;
    if (!holder || !holder.alive) {
      botMoveTo(room, p, room.map.w / 2, room.map.h / 2, dt, { stopDist: 1, blockVoid: true });
      return;
    }
    const d = Math.hypot(holder.x - p.x, holder.y - p.y);
    if (d < 3.3) {
      // flee: pick a point away from the holder every so often
      b.thinkT -= dt;
      if (b.thinkT <= 0 || !b.wx || Math.hypot(b.wx - p.x, b.wy - p.y) < 0.8) {
        b.thinkT = 0.45;
        const away = Math.atan2(p.y - holder.y, p.x - holder.x);
        let best = { x: p.x, y: p.y };
        let bestScore = -Infinity;
        for (let i = 0; i < 9; i++) {
          const ang = away + (i - 4) * 0.5;
          const dist = 4.6;
          const cx = p.x + Math.cos(ang) * dist;
          const cy = p.y + Math.sin(ang) * dist;
          if (cx < 1.2 || cy < 1.2 || cx > room.map.w - 1.2 || cy > room.map.h - 1.2) continue;
          if (!circleFree(room.map, cx, cy, 0.45)) continue;
          const score = Math.hypot(cx - holder.x, cy - holder.y) - Math.hypot(cx - p.x, cy - p.y) * 0.25;
          if (score > bestScore) {
            bestScore = score;
            best = { x: cx, y: cy };
          }
        }
        b.wx = best.x;
        b.wy = best.y;
      }
      // opportunistic shove if the holder is stunned
      if (holder.stunT > 0.25 && d < 1.5 && p.mode.atkCd <= 0) this.attack(p);
      botMoveTo(room, p, b.wx, b.wy, dt, { stopDist: 0.4, blockVoid: true });
    } else {
      this.wander(p, dt);
    }
  }

  private wander(p: ServerPlayer, dt: number): void {
    const room = this.room;
    const b = p.brain;
    b.wanderT -= dt;
    if (b.wanderT <= 0 || Math.hypot(b.wx - p.x, b.wy - p.y) < 0.8) {
      b.wanderT = 2.2 + Math.random() * 1.5;
      const ang = Math.random() * Math.PI * 2;
      const rad = 3 + Math.random() * 6;
      const cx = Math.max(2, Math.min(room.map.w - 2, p.x + Math.cos(ang) * rad));
      const cy = Math.max(2, Math.min(room.map.h - 2, p.y + Math.sin(ang) * rad));
      const pt = circleFree(room.map, cx, cy, 0.5) ? { x: cx, y: cy } : randomFloorPoint(room, Math.random, 0.6);
      b.wx = pt.x;
      b.wy = pt.y;
    }
    botMoveTo(room, p, b.wx, b.wy, dt, { stopDist: 0.5, blockVoid: true });
  }

  private alivePlayers(): ServerPlayer[] {
    return [...this.room.playersMap.values()].filter((p) => p.alive);
  }

  private explode(): void {
    const room = this.room;
    const bomb = this.bomb;
    const holder = bomb.holder ? room.playersMap.get(bomb.holder) || null : null;
    const cx = holder ? holder.x : bomb.x;
    const cy = holder ? holder.y : bomb.y;
    bomb.x = cx;
    bomb.y = cy;
    room.fx({ t: 'explode', x: cx, y: cy, z: 0, v: BLAST_RADIUS, c: '#FF7A3D' });
    const victims = this.alivePlayers().filter((p) => Math.hypot(p.x - cx, p.y - cy) <= BLAST_RADIUS);
    // make sure the holder is always caught by their own blast
    if (holder && holder.alive && !victims.includes(holder)) victims.push(holder);
    for (const v of victims) {
      if (v.id === holder?.id) hitPlayer(room, v, 99999, null, { ignoreInvuln: true });
      else hitPlayer(room, v, 99999, holder && holder.id !== v.id ? holder : null, { ignoreInvuln: true });
    }
    bomb.state = 'respawning';
    bomb.holder = null;
    bomb.fuse = 1.9;
    bomb.x = room.map.w / 2;
    bomb.y = room.map.h / 2;
  }

  private respawnBomb(): void {
    const room = this.room;
    const alive = this.alivePlayers();
    if (alive.length <= 1) return;
    let best = { x: room.map.w / 2, y: room.map.h / 2 };
    let bestScore = -Infinity;
    for (let i = 0; i < 10; i++) {
      const pt = randomFloorPoint(room, Math.random, 0.7);
      let minD = Infinity;
      for (const p of alive) minD = Math.min(minD, Math.hypot(p.x - pt.x, p.y - pt.y));
      if (minD > bestScore) {
        bestScore = minD;
        best = pt;
      }
    }
    this.bomb.maxFuse = Math.max(7.5, this.bomb.maxFuse - 0.7);
    this.bomb.fuse = this.bomb.maxFuse;
    this.bomb.x = best.x;
    this.bomb.y = best.y;
    this.bomb.state = 'free';
    this.bomb.holder = null;
    room.fx({ t: 'bomb_spawn', x: best.x, y: best.y, c: '#FF7A3D' });
  }

  tick(dt: number): void {
    const room = this.room;
    const bomb = this.bomb;
    simulateBotQuestions(room, dt);
    this.tickCount++;
    for (const p of room.playersMap.values()) {
      if (p.mode.atkCd > 0) p.mode.atkCd = Math.max(0, p.mode.atkCd - dt);
    }
    for (const p of room.playersMap.values()) {
      if (p.alive && (p.isBot || !p.con)) this.botAI(p, dt);
    }
    const holdingId = bomb.state === 'held' ? bomb.holder : null;
    stepPlayers(room, dt, {
      speedMul: (p) => (p.id === holdingId ? 1.05 : 1),
    });
    applyInteractives(room, dt);
    for (const p of room.playersMap.values()) {
      if (!p.alive || p.isBot || !p.con) continue;
      if (pressed(p, 'atk')) this.attack(p);
      if (pressed(p, 'sup')) this.superActivate(p);
    }
    // bomb state machine
    if (bomb.state === 'free') {
      let nearest: ServerPlayer | null = null;
      let nd = Infinity;
      for (const p of room.playersMap.values()) {
        if (!p.alive || p.stunT > 0) continue;
        const d = Math.hypot(p.x - bomb.x, p.y - bomb.y);
        if (d < 0.88 && d < nd) {
          nd = d;
          nearest = p;
        }
      }
      if (nearest) {
        bomb.state = 'held';
        bomb.holder = nearest.id;
        room.fx({ t: 'bomb_take', x: nearest.x, y: nearest.y, p: nearest.id, c: '#FF7A3D' });
      }
    } else if (bomb.state === 'held') {
      const holder = bomb.holder ? room.playersMap.get(bomb.holder) || null : null;
      if (!holder || !holder.alive) {
        bomb.state = 'respawning';
        bomb.holder = null;
        bomb.fuse = 1.8;
      } else {
        bomb.x = holder.x;
        bomb.y = holder.y;
        holder.extraBits |= ST_CARRY;
        holder.ex = { ...(holder.ex || {}), bomb: 1, fuse: Math.round(bomb.fuse * 10) / 10 };
        bomb.fuse -= dt;
        if (bomb.fuse <= 0) {
          this.explode();
        }
      }
    } else if (bomb.state === 'respawning') {
      bomb.fuse -= dt;
      if (bomb.fuse <= 0) {
        if (this.alivePlayers().length > 1) this.respawnBomb();
      }
    }
    if (this.tickCount % 30 === 0 && bomb.state === 'held') {
      room.fx({ t: 'tick', x: bomb.x, y: bomb.y, c: '#FF7A3D' });
    }
    this.checkEnd();
  }

  private checkEnd(): void {
    const room = this.room;
    if (room.phase !== 'playing') return;
    const players = [...room.playersMap.values()];
    const alive = players.filter((p) => p.alive);
    if (alive.length <= 1) {
      // require the bomb to have spawned (alive drops happen only via elimination)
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
      bomb: {
        x: Math.round(this.bomb.x * 100) / 100,
        y: Math.round(this.bomb.y * 100) / 100,
        state: this.bomb.state,
        holder: this.bomb.holder,
        fuse: Math.max(0, Math.round(this.bomb.fuse * 100) / 100),
        maxFuse: this.bomb.maxFuse,
      },
      alive: players.filter((p) => p.alive).length,
      total: players.length,
      timeLeft: Math.max(0, room.settings.durationSec - room.modeTime),
    };
  }
}

export const fuseFactory = (room: Room): ModeInstance => new FuseMode(room);
