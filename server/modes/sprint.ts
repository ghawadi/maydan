import type { Room } from '../rooms';
import type { ModeInstance } from '../modeTypes';
import type { ServerPlayer } from '../state';
import { ANIM_ATTACK, ANIM_DASH, ANIM_SUPER, ST_SUPER } from '../../shared/types';
import {
  angleBetween,
  applyInteractives,
  knock,
  pressed,
  setAnim,
  simulateBotQuestions,
  stepPlayers,
  trySuper,
} from './helpers';

interface Pt {
  x: number;
  y: number;
}

export class SprintMode implements ModeInstance {
  room: Room;
  path: Pt[] = [];
  checkpoints: Pt[] = [];
  laps = 3;
  gateR = 3.6;
  finishers: string[] = [];
  finishT = 0;

  constructor(room: Room) {
    this.room = room;
  }

  init(): void {
    const meta = this.room.map.meta;
    this.path = (meta.path as Pt[]) || [];
    this.checkpoints = (meta.checkpoints as Pt[]) || [];
    this.laps = (meta.laps as number) || 3;
    this.gateR = (meta.gateR as number) || 3.6;
  }

  private initRacer(p: ServerPlayer): void {
    p.mode = { lap: 0, cp: 1, finished: false, finishOrder: 0, overdriveT: 0, pulseCd: 0, dashCd: 0 };
  }

  onStart(): void {
    const room = this.room;
    room.bolts = [];
    room.pickups = [];
    room.zones = [];
    this.finishers = [];
    this.finishT = 0;
    for (const p of room.playersMap.values()) {
      this.initRacer(p);
      p.speedMul = 1;
    }
  }

  onPlayerAdded(p: ServerPlayer, duringGame: boolean): void {
    if (p.mode.cp === undefined) this.initRacer(p);
    if (duringGame) {
      p.speedMul = 1;
    }
  }

  onPlayerRemoved(_p: ServerPlayer): void {}

  private gatesPassed(st: any): number {
    const n = this.checkpoints.length;
    return st.cp === 0 ? n - 1 : st.cp - 1;
  }

  private progress(p: ServerPlayer): number {
    const st = p.mode;
    if (st.finished) return 100000 - st.finishOrder * 10;
    const n = Math.max(1, this.checkpoints.length);
    const cp = this.checkpoints[st.cp] || this.checkpoints[0];
    const d = cp ? Math.hypot(cp.x - p.x, cp.y - p.y) : 0;
    const frac = Math.max(0, 1 - d / 40);
    return st.lap * 1000 + this.gatesPassed(st) * 100 + frac * 90 + st.cp * 0.1;
  }

  private pulse(p: ServerPlayer): void {
    const room = this.room;
    if (p.mode.pulseCd > 0 || !p.alive || p.stunT > 0) return;
    p.mode.pulseCd = 1.45;
    setAnim(p, ANIM_ATTACK, 0.28);
    let hits = 0;
    for (const q of room.playersMap.values()) {
      if (!q.alive || q.id === p.id) continue;
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d > 4.0) continue;
      if (d > 1.6 && angleBetween(Math.atan2(dy, dx), p.dir) > 0.62) continue;
      q.slowT = Math.max(q.slowT, 1.35);
      q.lastHitBy = p.id;
      q.lastHitAt = room.modeTime;
      hits++;
      room.fx({ t: 'pulsehit', x: q.x, y: q.y, z: q.z, p: q.id, v: Math.round(d * 10) / 10 });
    }
    room.fx({ t: 'pulse', x: p.x, y: p.y, z: p.z, p: p.id, v: hits, c: p.team === 0 ? '#2BE3A4' : p.team === 1 ? '#FF5D73' : '#4DC3FF' });
  }

  private dash(p: ServerPlayer): void {
    const room = this.room;
    if (p.mode.dashCd > 0 || !p.alive || p.stunT > 0) return;
    p.mode.dashCd = 2.0;
    knock(p, Math.cos(p.dir) * 9.2, Math.sin(p.dir) * 9.2, { slide: 0.22 });
    setAnim(p, ANIM_DASH, 0.3);
    room.fx({ t: 'dash', x: p.x, y: p.y, z: p.z, p: p.id });
  }

  private superActivate(p: ServerPlayer): void {
    const room = this.room;
    if (!trySuper(p)) return;
    p.mode.overdriveT = 3.1;
    room.fx({ t: 'super', x: p.x, y: p.y, z: p.z, p: p.id });
  }

  private botAI(p: ServerPlayer, dt: number): void {
    const room = this.room;
    const st = p.mode;
    const path = this.path;
    const n = path.length;
    if (n < 8) return;
    const b = p.brain;
    // find the nearest path sample within a window around the last index
    let bestI = b.pathIdx;
    let bestD = Infinity;
    for (let off = -3; off <= 20; off++) {
      const i = (((b.pathIdx + off) % n) + n) % n;
      const d = Math.hypot(path[i].x - p.x, path[i].y - p.y);
      if (d < bestD) {
        bestD = d;
        bestI = i;
      }
    }
    b.pathIdx = bestI;
    // look ahead along the track
    const look = 6 + Math.round(Math.min(4, Math.hypot(p.vx, p.vy) * 0.35));
    const ti = (bestI + look) % n;
    const target = path[ti];
    const near = path[(bestI + 2) % n];
    const tanX = target.x - near.x;
    const tanY = target.y - near.y;
    const tl = Math.hypot(tanX, tanY) || 1;
    const perpX = -tanY / tl;
    const perpY = tanX / tl;
    const lane = (((p.spawnOrdinal % 3) - 1) * 1.15) * (0.85 + 0.15 * Math.sin(st.lap + p.spawnOrdinal));
    const tx = target.x + perpX * lane;
    const ty = target.y + perpY * lane;
    let dx = tx - p.x;
    let dy = ty - p.y;
    const dl = Math.hypot(dx, dy) || 1;
    dx /= dl;
    dy /= dl;
    p.input.mx = dx;
    p.input.my = -dy;
    const moveAng = Math.atan2(dy, dx);
    // straightness check: compare direction with the tangent far ahead
    const far = path[(bestI + 16) % n];
    const bend = angleBetween(Math.atan2(far.y - p.y, far.x - p.x), moveAng);
    const straight = bend < 0.32;
    if (st.dashCd <= 0 && straight && Math.hypot(p.vx, p.vy) > 3.0) {
      p.dir = moveAng;
      this.dash(p);
    }
    // pulse rivals right ahead
    if (st.pulseCd <= 0) {
      for (const q of room.playersMap.values()) {
        if (!q.alive || q.id === p.id) continue;
        const qx = q.x - p.x;
        const qy = q.y - p.y;
        const qd = Math.hypot(qx, qy);
        if (qd < 4.0 && angleBetween(Math.atan2(qy, qx), moveAng) < 0.5) {
          p.dir = moveAng;
          this.pulse(p);
          break;
        }
      }
    }
    if (p.sup >= 100 && st.overdriveT <= 0 && straight) {
      p.dir = moveAng;
      this.superActivate(p);
    }
    void dt;
  }

  private finishRacer(p: ServerPlayer): void {
    const room = this.room;
    const st = p.mode;
    if (st.finished) return;
    st.finished = true;
    st.finishOrder = this.finishers.length + 1;
    this.finishers.push(p.id);
    p.score = 1000 - (st.finishOrder - 1) * 5;
    room.fx({ t: 'finish', x: p.x, y: p.y, z: p.z, p: p.id, v: st.finishOrder, c: '#FFD166' });
    if (this.finishers.length === 1) {
      this.finishT = 9.0;
    }
  }

  private updateGates(): void {
    const room = this.room;
    const cps = this.checkpoints;
    const n = cps.length;
    if (n < 3) return;
    for (const p of room.playersMap.values()) {
      if (!p.alive) continue;
      const st = p.mode;
      if (st.finished) continue;
      const idx = st.cp;
      const c = cps[idx];
      if (!c) continue;
      if (Math.hypot(p.x - c.x, p.y - c.y) > this.gateR) continue;
      if (idx === 0) {
        st.lap += 1;
        st.cp = 1;
        if (st.lap >= this.laps) {
          this.finishRacer(p);
        } else {
          room.fx({ t: 'lap', x: p.x, y: p.y, z: p.z, p: p.id, v: st.lap });
        }
      } else {
        st.cp = (idx + 1) % n;
        room.fx({ t: 'gate', x: c.x, y: c.y, p: p.id, v: st.cp });
      }
    }
  }

  private updateScores(): void {
    const room = this.room;
    for (const p of room.playersMap.values()) {
      const st = p.mode;
      if (st.finished) continue;
      // walking pace score used by the leaderboard
      p.score = st.lap * 10 + this.gatesPassed(st) + Math.max(0, 0.9 - Math.hypot(p.x - (this.checkpoints[st.cp]?.x ?? 0), p.y - (this.checkpoints[st.cp]?.y ?? 0)) / 40) * 0.8;
    }
    void room;
  }

  private endRace(reason: string): void {
    const room = this.room;
    if (room.phase !== 'playing') return;
    let winnerId: string | null = null;
    if (this.finishers.length > 0) winnerId = this.finishers[0];
    else {
      const sorted = [...room.playersMap.values()].sort((a, b) => this.progress(b) - this.progress(a));
      winnerId = sorted[0]?.id ?? null;
    }
    room.finish({ winnerId, reason: this.finishers.length > 0 ? 'target' : reason });
  }

  tick(dt: number): void {
    const room = this.room;
    simulateBotQuestions(room, dt);
    for (const p of room.playersMap.values()) {
      const st = p.mode;
      if (st.pulseCd > 0) st.pulseCd = Math.max(0, st.pulseCd - dt);
      if (st.dashCd > 0) st.dashCd = Math.max(0, st.dashCd - dt);
      if (st.overdriveT > 0) {
        st.overdriveT = Math.max(0, st.overdriveT - dt);
        p.speedMul = 1.42;
        p.extraBits |= ST_SUPER;
        p.ex = { ...(p.ex || {}), od: 1 };
      } else {
        p.speedMul = 1;
      }
    }
    for (const p of room.playersMap.values()) {
      if (p.alive && !p.mode.finished && (p.isBot || !p.con)) this.botAI(p, dt);
    }
    stepPlayers(room, dt, {
      speedMul: (p) => (p.mode.finished ? 0 : 1),
    });
    applyInteractives(room, dt);
    for (const p of room.playersMap.values()) {
      if (!p.alive || p.isBot || !p.con || p.mode.finished) continue;
      if (pressed(p, 'atk')) this.pulse(p);
      if (pressed(p, 'dash')) this.dash(p);
      if (pressed(p, 'sup')) this.superActivate(p);
    }
    this.updateGates();
    if (room.phase !== 'playing') return;
    this.updateScores();
    // finish countdown
    if (this.finishT > 0) {
      this.finishT -= dt;
      if (this.finishT <= 0) {
        this.endRace('target');
        return;
      }
    }
    const racers = [...room.playersMap.values()];
    if (racers.length > 0 && racers.every((p) => p.mode.finished)) {
      this.endRace('target');
      return;
    }
    if (room.modeTime >= room.settings.durationSec) {
      this.endRace('time');
    }
  }

  onQuestion(_p: ServerPlayer, _correct: boolean): void {}

  snapshot(): Record<string, any> {
    const room = this.room;
    const racers = [...room.playersMap.values()].map((p) => ({
      id: p.id,
      lap: p.mode.lap ?? 0,
      cp: p.mode.cp ?? 1,
      finished: !!p.mode.finished,
      place: p.mode.finishOrder || 0,
      prog: Math.round(this.progress(p)),
    }));
    return {
      racers,
      laps: this.laps,
      finishT: Math.max(0, Math.round(this.finishT * 10) / 10),
      timeLeft: Math.max(0, room.settings.durationSec - room.modeTime),
      gates: this.checkpoints.length,
    };
  }
}

export const sprintFactory = (room: Room): ModeInstance => new SprintMode(room);
