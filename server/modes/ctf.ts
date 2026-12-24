import type { Room } from '../rooms';
import type { ModeInstance } from '../modeTypes';
import type { ServerPlayer } from '../state';
import { ANIM_ATTACK, ANIM_HIT, ST_CARRY } from '../../shared/types';
import {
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
} from './helpers';

interface FlagState {
  team: number;
  hx: number;
  hy: number;
  x: number;
  y: number;
  state: 'home' | 'carried' | 'dropped';
  carrier: string | null;
  dropT: number;
}

interface BaseInfo {
  team: number;
  x: number;
  y: number;
  r: number;
}

export class CtfMode implements ModeInstance {
  room: Room;
  scores: [number, number] = [0, 0];
  flags: FlagState[] = [];
  bases: BaseInfo[] = [];
  private target: number;

  constructor(room: Room) {
    this.room = room;
    this.target = room.settings.target;
  }

  init(): void {
    const room = this.room;
    this.bases = ((room.map.meta.bases as BaseInfo[]) || []).slice().sort((a, b) => a.team - b.team);
    this.flags = [0, 1].map((team) => {
      const b = this.bases.find((x) => x.team === team) || { team, x: room.map.w / 2, y: room.map.h / 2, r: 1.5 };
      return { team, hx: b.x, hy: b.y, x: b.x, y: b.y, state: 'home' as const, carrier: null, dropT: 0 };
    });
    this.syncZones();
  }

  private syncZones(): void {
    this.room.zones = this.bases.map((b) => ({ id: `base${b.team}`, k: 'base', x: b.x, y: b.y, r: b.r, team: b.team }));
  }

  onStart(): void {
    const room = this.room;
    room.bolts = [];
    room.pickups = [];
    room.zones = [];
    this.scores = [0, 0];
    this.target = room.settings.target;
    this.resetFlags();
    for (const p of room.playersMap.values()) p.mode = { flag: null, atkCd: 0 };
    this.syncZones();
  }

  onPlayerAdded(p: ServerPlayer, _duringGame: boolean): void {
    if (p.mode.atkCd === undefined) p.mode.atkCd = 0;
    if (p.mode.flag === undefined) p.mode.flag = null;
  }

  onPlayerRemoved(p: ServerPlayer): void {
    if (p.mode.flag !== null && p.mode.flag !== undefined) this.dropFlag(p);
  }

  private resetFlags(): void {
    for (const f of this.flags) {
      f.state = 'home';
      f.x = f.hx;
      f.y = f.hy;
      f.carrier = null;
      f.dropT = 0;
    }
    for (const p of this.room.playersMap.values()) {
      if (p.mode.flag !== null && p.mode.flag !== undefined) p.mode.flag = null;
    }
  }

  private dropFlag(p: ServerPlayer): void {
    const room = this.room;
    const teamIdx = p.mode.flag;
    if (teamIdx === null || teamIdx === undefined) return;
    const f = this.flags[teamIdx];
    if (!f || f.carrier !== p.id) {
      p.mode.flag = null;
      return;
    }
    f.state = 'dropped';
    f.carrier = null;
    f.x = p.x;
    f.y = p.y;
    f.dropT = 12;
    p.mode.flag = null;
    room.fx({ t: 'flag_drop', x: p.x, y: p.y, team: f.team });
  }

  private tag(p: ServerPlayer, target: ServerPlayer): void {
    const room = this.room;
    target.stunT = Math.max(target.stunT, 1.15);
    target.invulnT = Math.max(target.invulnT, 1.85);
    target.hitT = 0.2;
    setAnim(target, ANIM_HIT, 0.22);
    const ang = Math.atan2(target.y - p.y, target.x - p.x);
    knock(target, Math.cos(ang) * 4.2, Math.sin(ang) * 4.2, { slide: 0.24 });
    target.lastHitBy = p.id;
    target.lastHitAt = room.modeTime;
    room.fx({ t: 'tag', x: target.x, y: target.y, p: target.id });
    if (target.mode.flag !== null && target.mode.flag !== undefined) this.dropFlag(target);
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
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d <= 1.65 && d < bestD) {
        bestD = d;
        best = q;
      }
    }
    if (best) this.tag(p, best);
    else room.fx({ t: 'swing', x: p.x, y: p.y, p: p.id });
  }

  private superActivate(p: ServerPlayer): void {
    const room = this.room;
    if (!trySuper(p)) return;
    p.boostT = Math.max(p.boostT, 2.5);
    const hits = enemiesInRadius(room, p, p.x, p.y, 2.7);
    for (const h of hits) {
      if (h.p.invulnT > 0) continue;
      this.tag(p, h.p);
    }
    room.fx({ t: 'nova', x: p.x, y: p.y, p: p.id, v: 2.7 });
  }

  private updateFlags(dt: number): void {
    const room = this.room;
    // keep carried flags attached & visuals updated
    for (const p of room.playersMap.values()) {
      if (!p.alive) continue;
      const teamIdx = p.mode.flag;
      if (teamIdx !== null && teamIdx !== undefined) {
        const f = this.flags[teamIdx];
        if (f && f.state === 'carried' && f.carrier === p.id) {
          f.x = p.x;
          f.y = p.y;
          p.extraBits |= ST_CARRY;
          p.ex = { ...(p.ex || {}), flag: f.team };
        } else {
          p.mode.flag = null;
        }
      }
    }
    for (const f of this.flags) {
      if (f.state === 'carried') {
        const c = f.carrier ? room.playersMap.get(f.carrier) : null;
        if (!c || !c.alive) {
          if (c) this.dropFlag(c);
          else {
            f.state = 'dropped';
            f.dropT = 12;
          }
        }
        continue;
      }
      if (f.state === 'dropped') {
        f.dropT -= dt;
        if (f.dropT <= 0) {
          f.state = 'home';
          f.x = f.hx;
          f.y = f.hy;
          room.fx({ t: 'flag_return', x: f.hx, y: f.hy, team: f.team });
          continue;
        }
      }
      // pickups & returns
      for (const p of room.playersMap.values()) {
        if (!p.alive || p.stunT > 0) continue;
        const carrying = p.mode.flag !== null && p.mode.flag !== undefined;
        const d = Math.hypot(p.x - f.x, p.y - f.y);
        if (p.team !== f.team) {
          if (!carrying && d < 1.1) {
            f.state = 'carried';
            f.carrier = p.id;
            p.mode.flag = f.team;
            f.dropT = 0;
            room.fx({ t: 'flag_take', x: f.x, y: f.y, p: p.id, team: f.team });
          }
        } else if (f.state === 'dropped' && d < 1.15) {
          f.state = 'home';
          f.x = f.hx;
          f.y = f.hy;
          f.dropT = 0;
          room.fx({ t: 'flag_return', x: f.hx, y: f.hy, team: f.team });
        }
      }
    }
    // captures
    for (const p of room.playersMap.values()) {
      if (!p.alive) continue;
      const teamIdx = p.mode.flag;
      if (teamIdx === null || teamIdx === undefined) continue;
      const ownBase = this.bases.find((b) => b.team === p.team);
      const ownFlag = this.flags[p.team];
      const enemyFlag = this.flags[teamIdx];
      if (!ownBase || !ownFlag || !enemyFlag) continue;
      if (ownFlag.state !== 'home') continue;
      if (Math.hypot(p.x - ownBase.x, p.y - ownBase.y) <= ownBase.r + 0.15) {
        this.scores[p.team === 1 ? 1 : 0] += 1;
        p.score += 1;
        room.fx({ t: 'capture', x: ownBase.x, y: ownBase.y, v: p.team, c: p.team === 0 ? '#2BE3A4' : '#FF5D73' });
        // reset both flags; send the scorer home with a short shield
        this.resetFlags();
        p.invulnT = Math.max(p.invulnT, 1.2);
        this.checkEnd();
        return;
      }
    }
  }

  private botAI(p: ServerPlayer, dt: number): void {
    const room = this.room;
    botTickStart(p, dt);
    const ownBase = this.bases.find((b) => b.team === p.team);
    const fEnemy = this.flags[1 - p.team];
    const fOwn = this.flags[p.team];
    let tx = room.map.w / 2;
    let ty = room.map.h / 2;
    if (p.mode.flag !== null && p.mode.flag !== undefined && ownBase) {
      tx = ownBase.x;
      ty = ownBase.y;
    } else if (fOwn.state === 'carried') {
      const c = fOwn.carrier ? room.playersMap.get(fOwn.carrier) : null;
      if (c) {
        tx = c.x;
        ty = c.y;
      }
    } else if (fOwn.state === 'dropped') {
      tx = fOwn.x;
      ty = fOwn.y;
    } else if (fEnemy.state === 'home' || fEnemy.state === 'dropped') {
      tx = fEnemy.x;
      ty = fEnemy.y;
    } else if (ownBase) {
      tx = ownBase.x;
      ty = ownBase.y;
    }
    const enemy = nearestEnemy(room, p, { aliveOnly: true });
    if (enemy && enemy.dist < 1.55 && p.mode.atkCd <= 0) this.attack(p);
    if (p.sup >= 100 && enemy && enemy.dist < 2.4) this.superActivate(p);
    botMoveTo(room, p, tx, ty, dt, { stopDist: 0.35, blockVoid: true });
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
    stepPlayers(room, dt, { speedMul: (p) => (p.mode.flag !== null && p.mode.flag !== undefined ? 0.92 : 1) });
    applyInteractives(room, dt);
    for (const p of room.playersMap.values()) {
      if (!p.alive || p.isBot || !p.con) continue;
      if (pressed(p, 'atk')) this.attack(p);
      if (pressed(p, 'sup')) this.superActivate(p);
    }
    this.updateFlags(dt);
    this.syncZones();
    if (room.phase !== 'playing') return;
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

  onQuestion(_p: ServerPlayer, _correct: boolean): void {}

  onKilled(victim: ServerPlayer, _killer?: ServerPlayer): void {
    if (victim.mode.flag !== null && victim.mode.flag !== undefined) this.dropFlag(victim);
    victim.respawnT = 3.0;
  }

  snapshot(): Record<string, any> {
    const room = this.room;
    return {
      scores: this.scores,
      flags: this.flags.map((f) => ({
        team: f.team,
        x: Math.round(f.x * 100) / 100,
        y: Math.round(f.y * 100) / 100,
        state: f.state,
        carrier: f.carrier,
        dropT: Math.round(f.dropT * 10) / 10,
        hx: f.hx,
        hy: f.hy,
      })),
      timeLeft: Math.max(0, room.settings.durationSec - room.modeTime),
    };
  }
}

export const ctfFactory = (room: Room): ModeInstance => new CtfMode(room);
