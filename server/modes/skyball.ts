import type { Room } from '../rooms';
import type { ModeInstance } from '../modeTypes';
import type { ServerPlayer } from '../state';
import { ANIM_ATTACK, ANIM_DASH, ANIM_SUPER, GRAVITY } from '../../shared/types';
import {
  applyInteractives,
  botMoveTo,
  botTickStart,
  placeAtSpawn,
  pressed,
  setAnim,
  simulateBotQuestions,
  stepPlayers,
  trySuper,
} from './helpers';
import { hasLineOfSight, circleBlocked } from '../../shared/motion';

interface Goal {
  team: number; // team that OWNS (defends) this goal
  side: 'left' | 'right';
  x: number;
  y: number;
  half: number;
  depth: number;
}

interface Ball {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  r: number;
}

export class SkyballMode implements ModeInstance {
  room: Room;
  scores: [number, number] = [0, 0];
  goals: Goal[] = [];
  ball: Ball = { x: 0, y: 0, z: 1.05, vx: 0, vy: 0, vz: 0, r: 1.05 };
  freezeT = 0;
  private centerX = 0;
  private centerY = 0;
  private target = 5;

  constructor(room: Room) {
    this.room = room;
  }

  init(): void {
    const room = this.room;
    this.goals = ((room.map.meta.goals as Goal[]) || []).slice().sort((a, b) => a.team - b.team);
    this.centerX = room.map.meta.ball?.x ?? room.map.w / 2;
    this.centerY = room.map.meta.ball?.y ?? room.map.h / 2;
    this.ball = { x: this.centerX, y: this.centerY, z: 1.05, vx: 0, vy: 0, vz: 0, r: 1.05 };
  }

  onStart(): void {
    const room = this.room;
    room.bolts = [];
    room.pickups = [];
    room.zones = [];
    this.scores = [0, 0];
    this.target = room.settings.target;
    this.freezeT = 0.9;
    this.ball = { x: this.centerX, y: this.centerY, z: 1.05, vx: 0, vy: 0, vz: 0, r: 1.05 };
    for (const p of room.playersMap.values()) p.mode = { atkCd: 0, dashCd: 0 };
  }

  onPlayerAdded(p: ServerPlayer, _duringGame: boolean): void {
    if (p.mode.atkCd === undefined) p.mode.atkCd = 0;
    if (p.mode.dashCd === undefined) p.mode.dashCd = 0;
  }

  onPlayerRemoved(_p: ServerPlayer): void {}

  private goalForTeam(team: number): Goal {
    // the goal this team attacks is the opponent's goal
    return this.goals.find((g) => g.team !== team) || { team: 1 - team, side: team === 0 ? 'right' : 'left', x: team === 0 ? this.room.map.w - 3 : 3, y: this.room.map.h / 2, half: 4.4, depth: 1.6 };
  }

  private resetKickoff(teleportPlayers: boolean): void {
    const room = this.room;
    this.ball.x = this.centerX;
    this.ball.y = this.centerY;
    this.ball.z = 1.05;
    this.ball.vx = 0;
    this.ball.vy = 0;
    this.ball.vz = 0;
    this.freezeT = 1.7;
    if (teleportPlayers) {
      for (const p of room.playersMap.values()) {
        if (!p.alive || p.isBot || !p.con) {
          // bots and humans all return to their spawns
        }
        placeAtSpawn(room, p);
        p.vx = p.vy = p.vz = 0;
        p.z = 0;
        p.grounded = true;
        p.stunT = 0;
        p.slideT = 0;
        p.invulnT = Math.max(p.invulnT, 1.4);
      }
    }
  }

  private kick(p: ServerPlayer): void {
    const room = this.room;
    const b = this.ball;
    if (p.mode.atkCd > 0 || !p.alive || p.stunT > 0) return;
    p.mode.atkCd = 0.68;
    setAnim(p, ANIM_ATTACK, 0.26);
    const dx = b.x - p.x;
    const dy = b.y - p.y;
    const d = Math.hypot(dx, dy);
    if (d > 3.55) {
      room.fx({ t: 'swing', x: p.x, y: p.y, z: p.z, p: p.id });
      return;
    }
    let ang = p.dir;
    const moving = Math.hypot(p.input.mx, p.input.my) > 0.25 || p.slideT > 0;
    if (!moving && d > 0.05) {
      // stationary tap aims at the ball
      ang = Math.atan2(dy, dx);
      p.dir = ang;
    }
    const toBall = Math.atan2(dy, dx);
    const diff = Math.abs(Math.atan2(Math.sin(toBall - ang), Math.cos(toBall - ang)));
    if (diff > 1.12 && d > 2.05) {
      room.fx({ t: 'swing', x: p.x, y: p.y, z: p.z, p: p.id });
      return;
    }
    const sx = Math.cos(ang);
    const sy = Math.sin(ang);
    b.vx = b.vx * 0.22 + sx * 15.4;
    b.vy = b.vy * 0.22 + sy * 15.4;
    b.vz = Math.max(b.vz, 3.3);
    room.fx({ t: 'kick', x: b.x, y: b.y, z: b.z, p: p.id, c: p.team === 0 ? '#2BE3A4' : '#FF5D73', v: 1 });
  }

  private dash(p: ServerPlayer): void {
    const room = this.room;
    if (p.mode.dashCd > 0 || !p.alive || p.stunT > 0) return;
    p.mode.dashCd = 1.75;
    const sx = Math.cos(p.dir);
    const sy = Math.sin(p.dir);
    p.vx += sx * 8.6;
    p.vy += sy * 8.6;
    p.slideT = Math.max(p.slideT, 0.22);
    setAnim(p, ANIM_DASH, 0.3);
    room.fx({ t: 'dash', x: p.x, y: p.y, z: p.z, p: p.id });
  }

  private superActivate(p: ServerPlayer): void {
    const room = this.room;
    const b = this.ball;
    const d = Math.hypot(b.x - p.x, b.y - p.y);
    if (d > 6.8 || p.sup < 100 || !p.alive) return;
    if (!trySuper(p)) return;
    const g = this.goalForTeam(p.team);
    let gx = g.x - b.x;
    let gy = g.y - b.y;
    const gl = Math.hypot(gx, gy) || 1;
    gx /= gl;
    gy /= gl;
    b.vx = gx * 21.5;
    b.vy = gy * 21.5;
    b.vz = 4.6;
    p.boostT = Math.max(p.boostT, 2.3);
    setAnim(p, ANIM_SUPER, 0.6);
    room.fx({ t: 'super', x: p.x, y: p.y, z: p.z, p: p.id });
    room.fx({ t: 'kick', x: b.x, y: b.y, z: b.z, p: p.id, c: '#FFD166', v: 2 });
  }

  private botAI(p: ServerPlayer, dt: number): void {
    const room = this.room;
    botTickStart(p, dt);
    const b = this.ball;
    const g = this.goalForTeam(p.team);
    let gx = g.x - b.x;
    let gy = g.y - b.y;
    const gl = Math.hypot(gx, gy) || 1;
    gx /= gl;
    gy /= gl;
    const lane = ((p.spawnOrdinal % 3) - 1) * 0.9;
    const perpX = -gy;
    const perpY = gx;
    let bx = b.x - gx * (b.r + 1.3) + perpX * lane;
    let by = b.y - gy * (b.r + 1.3) + perpY * lane;
    if (circleBlocked(room.map, bx, by, 0.7, false)) {
      bx = b.x - gx * (b.r + 1.3);
      by = b.y - gy * (b.r + 1.3);
    }
    const relX = p.x - b.x;
    const relY = p.y - b.y;
    const ahead = relX * gx + relY * gy;
    const dBall = Math.hypot(relX, relY);
    let tx = bx;
    let ty = by;
    if (ahead > 0.45 && dBall < 6.0) {
      // on the wrong side of the ball: loop around it
      const side = lane >= 0 ? 1 : -1;
      tx = b.x - gx * 2.4 + perpX * side * 2.9;
      ty = b.y - gy * 2.4 + perpY * side * 2.9;
    }
    void lane;
    botMoveTo(room, p, tx, ty, dt, { stopDist: 0.35, blockVoid: true });
    // kick when the ball is in front
    const dxb = b.x - p.x;
    const dyb = b.y - p.y;
    const d = Math.hypot(dxb, dyb) || 0.001;
    const facingDot = (Math.cos(p.dir) * dxb + Math.sin(p.dir) * dyb) / d;
    if (p.mode.atkCd <= 0) {
      if (d < 3.15 && facingDot > 0.3) this.kick(p);
      else if (d < 1.95) this.kick(p);
    }
    if (p.sup >= 100 && d < 6.0) this.superActivate(p);
    if (p.mode.dashCd <= 0) {
      const dt2 = Math.hypot(tx - p.x, ty - p.y);
      if (dt2 > 5.2) {
        const ang = Math.atan2(ty - p.y, tx - p.x);
        const diff = Math.abs(Math.atan2(Math.sin(ang - p.dir), Math.cos(ang - p.dir)));
        if (diff < 0.5 && hasLineOfSight(room.map, p.x, p.y, p.x + Math.cos(ang) * 3, p.y + Math.sin(ang) * 3, true, 0.5)) this.dash(p);
      }
    }
  }

  private stepBall(dt: number): void {
    const room = this.room;
    const b = this.ball;
    // horizontal, axis separated with wall bounces
    const nx = b.x + b.vx * dt;
    if (circleBlocked(room.map, nx, b.y, b.r * 0.84, false)) {
      b.vx = -b.vx * 0.8;
    } else {
      b.x = nx;
    }
    const ny = b.y + b.vy * dt;
    if (circleBlocked(room.map, b.x, ny, b.r * 0.84, false)) {
      b.vy = -b.vy * 0.8;
    } else {
      b.y = ny;
    }
    // vertical
    b.vz -= GRAVITY * dt;
    b.z += b.vz * dt;
    if (b.z < b.r) {
      b.z = b.r;
      if (Math.abs(b.vz) > 1.3) b.vz = -b.vz * 0.52;
      else b.vz = 0;
    }
    if (b.z <= b.r + 0.03) {
      const sp = Math.hypot(b.vx, b.vy);
      if (sp > 0) {
        const dec = Math.min(sp, 1.65 * dt);
        b.vx -= (b.vx / sp) * dec;
        b.vy -= (b.vy / sp) * dec;
      }
    }
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > 26) {
      b.vx *= 26 / sp;
      b.vy *= 26 / sp;
    }
    // goal lines
    for (const g of this.goals) {
      if (Math.abs(b.y - g.y) > g.half) continue;
      if (b.z - b.r > 3.4) continue;
      const crossed = g.side === 'right' ? b.x + b.r * 0.55 >= g.x : b.x - b.r * 0.55 <= g.x;
      if (crossed) {
        this.goal(1 - g.team, g);
        return;
      }
    }
  }

  private goal(scoringTeam: number, g: Goal): void {
    const room = this.room;
    const t = scoringTeam === 1 ? 1 : 0;
    this.scores[t] += 1;
    room.fx({ t: 'goal', x: g.x, y: g.y, z: 1.6, v: t, c: t === 0 ? '#2BE3A4' : '#FF5D73' });
    if (this.scores[t] >= this.target) {
      room.finish({ winnerTeam: t, reason: 'target' });
      return;
    }
    this.resetKickoff(true);
  }

  tick(dt: number): void {
    const room = this.room;
    simulateBotQuestions(room, dt);
    if (this.freezeT > 0) {
      this.freezeT = Math.max(0, this.freezeT - dt);
      return;
    }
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
      if (pressed(p, 'atk')) this.kick(p);
      if (pressed(p, 'dash')) this.dash(p);
      if (pressed(p, 'sup')) this.superActivate(p);
      if (room.phase !== 'playing') return;
    }
    this.stepBall(dt);
    if (room.phase !== 'playing') return;
    this.dribble();
    if (room.modeTime >= room.settings.durationSec) {
      const a = this.scores[0];
      const b = this.scores[1];
      room.finish({ winnerTeam: a === b ? null : a > b ? 0 : 1, reason: 'time' });
    }
  }

  /** player <-> ball collisions: push the ball by running into it */
  private dribble(): void {
    const room = this.room;
    const b = this.ball;
    const minD = b.r + 0.56;
    for (const p of room.playersMap.values()) {
      if (!p.alive || p.z > 1.8) continue;
      const dx = b.x - p.x;
      const dy = b.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d >= minD) continue;
      const nx = d > 0.001 ? dx / d : 1;
      const ny = d > 0.001 ? dy / d : 0;
      // separate ball
      const push = minD - d;
      const tx = b.x + nx * push;
      const ty = b.y + ny * push;
      if (!circleBlocked(room.map, tx, b.y, b.r * 0.84, false)) b.x = tx;
      if (!circleBlocked(room.map, b.x, ty, b.r * 0.84, false)) b.y = ty;
      const rel = (p.vx - b.vx) * nx + (p.vy - b.vy) * ny;
      if (rel > 0) {
        let imp = rel * 1.14 + 0.85;
        if (p.slideT > 0) imp = rel * 1.38 + 1.6;
        imp = Math.min(imp, 15);
        b.vx += nx * imp;
        b.vy += ny * imp;
        if (imp > 2.5) room.fx({ t: 'bump', x: b.x, y: b.y, z: b.z, p: p.id, v: Math.round(imp) });
      }
    }
  }

  onQuestion(_p: ServerPlayer, _correct: boolean): void {}

  snapshot(): Record<string, any> {
    const room = this.room;
    return {
      scores: this.scores,
      ball: { x: Math.round(this.ball.x * 100) / 100, y: Math.round(this.ball.y * 100) / 100, z: Math.round(this.ball.z * 100) / 100, r: this.ball.r },
      freezeT: Math.max(0, Math.round(this.freezeT * 100) / 100),
      timeLeft: Math.max(0, room.settings.durationSec - room.modeTime),
      target: this.target,
    };
  }
}

export const skyballFactory = (room: Room): ModeInstance => new SkyballMode(room);
