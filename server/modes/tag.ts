import type { Room } from '../rooms';
import type { ModeInstance } from '../modeTypes';
import type { ServerPlayer } from '../state';
import { ANIM_ATTACK, ANIM_HIT, ANIM_SUPER } from '../../shared/types';
import {
  applyInteractives,
  botMoveTo,
  botTickStart,
  isEnemy,
  knock,
  nearestEnemy,
  pressed,
  setAnim,
  simulateBotQuestions,
  stepPlayers,
  trySuper,
} from './helpers';

interface TagZone {
  id: string;
  x: number;
  y: number;
  r: number;
  owner: number; // -1 neutral, 0, 1
  capTeam: number;
  prog: number;
  contested: boolean;
}

export class TagMode implements ModeInstance {
  room: Room;
  scores: [number, number] = [0, 0];
  zones: TagZone[] = [];
  private target: number;

  constructor(room: Room) {
    this.room = room;
    this.target = room.settings.target;
  }

  init(): void {
    const raw = (this.room.map.meta.zones as { id: string; x: number; y: number; r: number }[]) || [];
    this.zones = raw.map((z) => ({ id: z.id, x: z.x, y: z.y, r: z.r, owner: -1, capTeam: -1, prog: 0, contested: false }));
    this.syncZoneViews(0);
  }

  onStart(): void {
    const room = this.room;
    room.bolts = [];
    room.pickups = [];
    this.scores = [0, 0];
    this.target = room.settings.target;
    for (const z of this.zones) {
      z.owner = -1;
      z.capTeam = -1;
      z.prog = 0;
      z.contested = false;
    }
    for (const p of room.playersMap.values()) p.mode = { atkCd: 0, frenzyT: 0 };
    this.syncZoneViews(0.1);
  }

  onPlayerAdded(p: ServerPlayer, _duringGame: boolean): void {
    if (p.mode.atkCd === undefined) p.mode.atkCd = 0;
    if (p.mode.frenzyT === undefined) p.mode.frenzyT = 0;
  }

  onPlayerRemoved(_p: ServerPlayer): void {}

  private syncZoneViews(dt: number): void {
    const room = this.room;
    room.zones = this.zones.map((z) => ({
      id: z.id,
      k: 'zone',
      x: z.x,
      y: z.y,
      r: z.r,
      o: z.owner,
      p: Math.max(0, Math.min(1, z.prog)),
      team: z.capTeam,
      v: z.contested ? 1 : 0,
    }));
    void dt;
  }

  private tag(p: ServerPlayer, target: ServerPlayer): void {
    const room = this.room;
    target.stunT = Math.max(target.stunT, 1.0);
    target.invulnT = Math.max(target.invulnT, 1.45);
    target.hitT = 0.2;
    setAnim(target, ANIM_HIT, 0.22);
    const ang = Math.atan2(target.y - p.y, target.x - p.x);
    knock(target, Math.cos(ang) * 3.6, Math.sin(ang) * 3.6, { slide: 0.22 });
    target.lastHitBy = p.id;
    target.lastHitAt = room.modeTime;
    room.fx({ t: 'tag', x: target.x, y: target.y, p: target.id });
  }

  private attack(p: ServerPlayer): void {
    const room = this.room;
    if (p.mode.atkCd > 0 || !p.alive || p.stunT > 0) return;
    const frenzy = p.mode.frenzyT > 0;
    p.mode.atkCd = frenzy ? 0.32 : 0.95;
    const range = frenzy ? 2.35 : 1.65;
    setAnim(p, ANIM_ATTACK, 0.26);
    let best: ServerPlayer | null = null;
    let bestD = Infinity;
    for (const q of room.playersMap.values()) {
      if (!q.alive || !isEnemy(room, p, q) || q.invulnT > 0) continue;
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d <= range && d < bestD) {
        bestD = d;
        best = q;
      }
    }
    if (best) this.tag(p, best);
    else room.fx({ t: 'swing', x: p.x, y: p.y, p: p.id });
  }

  private superActivate(p: ServerPlayer): void {
    if (!trySuper(p)) return;
    p.mode.frenzyT = 2.7;
    p.boostT = Math.max(p.boostT, 2.9);
    this.room.fx({ t: 'super', x: p.x, y: p.y, p: p.id });
  }

  private botAI(p: ServerPlayer, dt: number): void {
    const room = this.room;
    botTickStart(p, dt);
    let bestZone: TagZone | null = null;
    let bestScore = -Infinity;
    for (const z of this.zones) {
      const d = Math.hypot(z.x - p.x, z.y - p.y);
      let sc = -d * 0.045;
      if (z.owner !== p.team) sc += 3;
      if (z.owner === p.team) sc -= 1.2;
      if (z.contested) sc -= 0.8;
      if (sc > bestScore) {
        bestScore = sc;
        bestZone = z;
      }
    }
    const enemy = nearestEnemy(room, p, { aliveOnly: true });
    if (enemy && enemy.dist < (p.mode.frenzyT > 0 ? 2.3 : 1.55) && p.mode.atkCd <= 0) this.attack(p);
    if (p.sup >= 100 && enemy && enemy.dist < 2.4) this.superActivate(p);
    if (bestZone) {
      // stand slightly off-centre inside the zone
      const ox = p.id.charCodeAt(p.id.length - 1) % 3 === 0 ? 0.5 : p.id.charCodeAt(p.id.length - 1) % 3 === 1 ? -0.5 : 0;
      botMoveTo(room, p, bestZone.x + ox, bestZone.y, dt, { stopDist: 0.35, blockVoid: true });
    }
  }

  tick(dt: number): void {
    const room = this.room;
    simulateBotQuestions(room, dt);
    for (const p of room.playersMap.values()) {
      if (p.mode.atkCd > 0) p.mode.atkCd = Math.max(0, p.mode.atkCd - dt);
      if (p.mode.frenzyT > 0) p.mode.frenzyT = Math.max(0, p.mode.frenzyT - dt);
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
    // zone capture & scoring
    for (const z of this.zones) {
      let c0 = 0;
      let c1 = 0;
      for (const p of room.playersMap.values()) {
        if (!p.alive) continue;
        const dx = p.x - z.x;
        const dy = p.y - z.y;
        if (dx * dx + dy * dy <= z.r * z.r) {
          if (p.team === 0) c0++;
          else if (p.team === 1) c1++;
        }
      }
      z.contested = c0 > 0 && c1 > 0;
      const presentTeam = c0 > 0 && c1 === 0 ? 0 : c1 > 0 && c0 === 0 ? 1 : -1;
      if (presentTeam !== -1) {
        if (z.owner !== presentTeam) {
          if (z.capTeam !== presentTeam) {
            z.capTeam = presentTeam;
            z.prog = 0.04;
          } else {
            z.prog += dt / 2.1;
            if (z.prog >= 1) {
              z.prog = 1;
              z.owner = presentTeam;
              room.fx({ t: 'capture', x: z.x, y: z.y, v: presentTeam, c: presentTeam === 0 ? '#2BE3A4' : '#FF5D73' });
            }
          }
        }
      } else if (c0 === 0 && c1 === 0) {
        if (z.owner === -1) z.prog = Math.max(0, z.prog - dt * 0.4);
      }
      if (z.owner !== -1 && !z.contested) {
        this.scores[z.owner] += dt;
      }
    }
    this.syncZoneViews(dt);
    this.checkEnd();
  }

  private checkEnd(): void {
    const room = this.room;
    if (room.phase !== 'playing') return;
    if (this.scores[0] >= this.target) {
      room.finish({ winnerTeam: 0, reason: 'target' });
      return;
    }
    if (this.scores[1] >= this.target) {
      room.finish({ winnerTeam: 1, reason: 'target' });
      return;
    }
    if (room.modeTime >= room.settings.durationSec) {
      const a = this.scores[0];
      const b = this.scores[1];
      room.finish({ winnerTeam: a === b ? null : a > b ? 0 : 1, reason: 'time' });
    }
  }

  onQuestion(p: ServerPlayer, _correct: boolean): void {
    void p;
  }

  snapshot(): Record<string, any> {
    const room = this.room;
    return {
      scores: [Math.round(this.scores[0] * 10) / 10, Math.round(this.scores[1] * 10) / 10],
      zones: this.zones.map((z) => ({ id: z.id, owner: z.owner, capTeam: z.capTeam, prog: Math.round(z.prog * 100) / 100, contested: z.contested })),
      timeLeft: Math.max(0, room.settings.durationSec - room.modeTime),
    };
  }
}

export const tagFactory = (room: Room): ModeInstance => new TagMode(room);
