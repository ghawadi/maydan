import type { Room } from '../rooms';
import type { ModeInstance } from '../modeTypes';
import type { ServerPlayer, Pickup } from '../state';
import { ANIM_ATTACK, ST_CARRY } from '../../shared/types';
import {
  applyInteractives,
  botMoveTo,
  botTickStart,
  circleFree,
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

interface Vault {
  team: number;
  x: number;
  y: number;
  r: number;
}

const MAX_CARRY = 10;
const MAX_COINS = 26;

export class HeistMode implements ModeInstance {
  room: Room;
  scores: [number, number] = [0, 0];
  vaults: Vault[] = [];
  private coinT = 0.6;
  private crateT = 10;
  private target: number;

  constructor(room: Room) {
    this.room = room;
    this.target = room.settings.target;
  }

  init(): void {
    this.vaults = (((this.room.map.meta.vaults as Vault[]) || []).slice()).sort((a, b) => a.team - b.team);
    this.syncZones();
  }

  private syncZones(): void {
    const t = Math.max(1, this.target || this.room.settings.target);
    this.room.zones = this.vaults.map((v) => ({
      id: `vault${v.team}`,
      k: 'vault',
      x: v.x,
      y: v.y,
      r: v.r,
      team: v.team,
      p: Math.max(0, Math.min(1, this.scores[v.team] / t)),
    }));
  }

  onStart(): void {
    const room = this.room;
    room.bolts = [];
    room.pickups = [];
    this.scores = [0, 0];
    this.target = room.settings.target;
    this.coinT = 0.5;
    this.crateT = 9;
    for (const p of room.playersMap.values()) p.mode = { coins: 0, atkCd: 0, magnetT: 0 };
    this.syncZones();
    for (let i = 0; i < 18; i++) this.spawnCoinRandom();
    for (let i = 0; i < 3; i++) this.spawnCrateRandom();
  }

  onPlayerAdded(p: ServerPlayer, _duringGame: boolean): void {
    if (p.mode.coins === undefined) p.mode.coins = 0;
    if (p.mode.atkCd === undefined) p.mode.atkCd = 0;
    if (p.mode.magnetT === undefined) p.mode.magnetT = 0;
  }

  onPlayerRemoved(_p: ServerPlayer): void {}

  private dropCoins(room: Room, x: number, y: number, n: number): void {
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = 0.65 + Math.random() * 0.95;
      let px = x + Math.cos(ang) * rad;
      let py = y + Math.sin(ang) * rad;
      if (!circleFree(room.map, px, py, 0.3)) {
        px = x + Math.cos(ang) * 0.3;
        py = y + Math.sin(ang) * 0.3;
      }
      room.pickups.push({ id: room.newId('k'), x: px, y: py, z: 0, k: 'coin' });
    }
  }

  private spawnCoinRandom(): void {
    const room = this.room;
    for (let t = 0; t < 25; t++) {
      const pt = randomFloorPoint(room, Math.random, 0.55);
      if (this.vaults.some((v) => Math.hypot(v.x - pt.x, v.y - pt.y) < v.r + 2.0)) continue;
      if (room.pickups.some((q) => Math.hypot(q.x - pt.x, q.y - pt.y) < 0.75)) continue;
      room.pickups.push({ id: room.newId('k'), x: pt.x, y: pt.y, z: 0, k: 'coin' });
      return;
    }
  }

  private spawnCrateRandom(): void {
    const room = this.room;
    for (let t = 0; t < 25; t++) {
      const pt = randomFloorPoint(room, Math.random, 0.7);
      if (this.vaults.some((v) => Math.hypot(v.x - pt.x, v.y - pt.y) < v.r + 2.0)) continue;
      if (room.pickups.some((q) => Math.hypot(q.x - pt.x, q.y - pt.y) < 1.5)) continue;
      room.pickups.push({ id: room.newId('k'), x: pt.x, y: pt.y, z: 0, k: 'crate', s: 'coins' });
      return;
    }
  }

  private attack(p: ServerPlayer): void {
    const room = this.room;
    if (p.mode.atkCd > 0 || !p.alive || p.stunT > 0) return;
    p.mode.atkCd = 0.9;
    setAnim(p, ANIM_ATTACK, 0.26);
    let best: ServerPlayer | null = null;
    let bestD = Infinity;
    for (const q of room.playersMap.values()) {
      if (!q.alive || !isEnemy(room, p, q) || q.invulnT > 0) continue;
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d <= 1.58 && d < bestD) {
        bestD = d;
        best = q;
      }
    }
    if (!best) {
      room.fx({ t: 'swing', x: p.x, y: p.y, p: p.id });
      return;
    }
    const ang = Math.atan2(best.y - p.y, best.x - p.x);
    knock(best, Math.cos(ang) * 6.6, Math.sin(ang) * 6.6, { stun: 0.3, slide: 0.42 });
    best.lastHitBy = p.id;
    best.lastHitAt = room.modeTime;
    best.hitT = 0.16;
    const stolen = Math.ceil((best.mode.coins || 0) * 0.45);
    if (stolen > 0) {
      best.mode.coins -= stolen;
      this.dropCoins(room, best.x, best.y, stolen);
    }
    room.fx({ t: 'steal', x: best.x, y: best.y, p: best.id, v: stolen });
  }

  private superActivate(p: ServerPlayer): void {
    if (!trySuper(p)) return;
    p.mode.magnetT = 3.6;
    p.boostT = Math.max(p.boostT, 2.2);
    this.room.fx({ t: 'super', x: p.x, y: p.y, p: p.id });
  }

  private botAI(p: ServerPlayer, dt: number): void {
    const room = this.room;
    botTickStart(p, dt);
    const b = p.brain;
    const coins = p.mode.coins || 0;
    const vault = this.vaults.find((v) => v.team === p.team) || this.vaults[0];
    const dv = vault ? Math.hypot(vault.x - p.x, vault.y - p.y) : 999;
    const enemy = nearestEnemy(room, p, { aliveOnly: true });
    if (enemy && enemy.dist < 1.5 && p.mode.atkCd <= 0) this.attack(p);
    let tx = room.map.w / 2;
    let ty = room.map.h / 2;
    const goBank = vault && (coins >= 5 || coins >= MAX_CARRY || (coins > 0 && dv < 4.2));
    if (goBank && vault) {
      tx = vault.x;
      ty = vault.y;
    } else {
      // nearest coin
      let best: Pickup | null = null;
      let bd = Infinity;
      for (const pk of room.pickups) {
        if (pk.k !== 'coin') continue;
        const d = Math.hypot(pk.x - p.x, pk.y - p.y);
        if (d < bd) {
          bd = d;
          best = pk;
        }
      }
      if (best) {
        tx = best.x;
        ty = best.y;
      } else if (vault) {
        tx = vault.x + (p.id.charCodeAt(p.id.length - 1) % 5 - 2) * 1.2;
        ty = vault.y + 2.2;
      }
    }
    if (p.sup >= 100) {
      if (coins >= 6 && enemy && enemy.dist < 4) this.superActivate(p);
      else if (coins > 0 && room.pickups.filter((pk) => pk.k === 'coin' && Math.hypot(pk.x - p.x, pk.y - p.y) < 5).length >= 3) this.superActivate(p);
    }
    botMoveTo(room, p, tx, ty, dt, { stopDist: 0.3, blockVoid: true });
    void b;
  }

  tick(dt: number): void {
    const room = this.room;
    simulateBotQuestions(room, dt);
    for (const p of room.playersMap.values()) {
      if (p.mode.atkCd > 0) p.mode.atkCd = Math.max(0, p.mode.atkCd - dt);
      if (p.mode.magnetT > 0) p.mode.magnetT = Math.max(0, p.mode.magnetT - dt);
    }
    for (const p of room.playersMap.values()) {
      if (p.alive && (p.isBot || !p.con)) this.botAI(p, dt);
    }
    stepPlayers(room, dt, {
      speedMul: (p) => 1 - Math.min(MAX_CARRY, p.mode.coins || 0) * 0.022,
    });
    applyInteractives(room, dt);
    for (const p of room.playersMap.values()) {
      if (!p.alive || p.isBot || !p.con) continue;
      if (pressed(p, 'atk')) this.attack(p);
      if (pressed(p, 'sup')) this.superActivate(p);
    }
    // carry visuals
    for (const p of room.playersMap.values()) {
      if ((p.mode.coins || 0) > 0) {
        p.extraBits |= ST_CARRY;
        p.ex = { ...(p.ex || {}), coins: p.mode.coins };
      } else if (p.ex && p.ex.coins) {
        p.ex = { ...p.ex, coins: 0 };
      }
    }
    // magnet super: pull nearby coins toward the player
    for (const p of room.playersMap.values()) {
      if (!p.alive || !(p.mode.magnetT > 0)) continue;
      for (let i = room.pickups.length - 1; i >= 0; i--) {
        const pk = room.pickups[i];
        if (pk.k !== 'coin') continue;
        const dx = p.x - pk.x;
        const dy = p.y - pk.y;
        const d = Math.hypot(dx, dy);
        if (d > 5.8) continue;
        if (d < 0.72) {
          if ((p.mode.coins || 0) < MAX_CARRY) {
            p.mode.coins++;
            room.pickups.splice(i, 1);
            room.fx({ t: 'coin', x: p.x, y: p.y, p: p.id });
          }
          continue;
        }
        const step = Math.min(d, 12.5 * dt);
        pk.x += (dx / d) * step;
        pk.y += (dy / d) * step;
      }
    }
    // coin & crate pickups
    for (const p of room.playersMap.values()) {
      if (!p.alive) continue;
      for (let i = room.pickups.length - 1; i >= 0; i--) {
        const pk = room.pickups[i];
        const d = Math.hypot(pk.x - p.x, pk.y - p.y);
        if (pk.k === 'coin') {
          if (d < 0.72 && (p.mode.coins || 0) < MAX_CARRY) {
            p.mode.coins++;
            room.pickups.splice(i, 1);
            room.fx({ t: 'coin', x: p.x, y: p.y, p: p.id });
          }
        } else if (pk.k === 'crate') {
          if (d < 0.78) {
            room.pickups.splice(i, 1);
            p.hp = Math.min(p.maxHp, p.hp + 15);
            this.dropCoins(room, pk.x, pk.y, 3);
            room.fx({ t: 'crate', x: pk.x, y: pk.y, p: p.id });
          }
        }
      }
    }
    // vault deposits
    for (const p of room.playersMap.values()) {
      if (!p.alive || !(p.mode.coins > 0)) continue;
      for (const v of this.vaults) {
        if (v.team !== p.team) continue;
        if (Math.hypot(v.x - p.x, v.y - p.y) <= v.r + 0.25) {
          const bank = p.mode.coins as number;
          this.scores[p.team === 1 ? 1 : 0] += bank;
          p.score += bank;
          p.mode.coins = 0;
          room.fx({ t: 'bank', x: v.x, y: v.y, p: p.id, v: bank });
          break;
        }
      }
    }
    // respawn coins & crates
    const coinCount = room.pickups.filter((q) => q.k === 'coin').length;
    if (coinCount < MAX_COINS) {
      this.coinT -= dt;
      if (this.coinT <= 0) {
        this.spawnCoinRandom();
        this.coinT = 0.8;
      }
    }
    const crateCount = room.pickups.filter((q) => q.k === 'crate').length;
    if (crateCount < 3) {
      this.crateT -= dt;
      if (this.crateT <= 0) {
        this.spawnCrateRandom();
        this.crateT = 12;
      }
    }
    updateRespawns(room, dt, (p) => {
      p.mode.atkCd = 0.2;
    });
    this.syncZones();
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

  onQuestion(p: ServerPlayer, correct: boolean): void {
    if (!correct) return;
    const room = this.room;
    if (room.phase !== 'playing' || !p.alive) return;
    this.dropCoins(room, p.x, p.y, 2);
    room.fx({ t: 'bonus', x: p.x, y: p.y, p: p.id });
  }

  onKilled(victim: ServerPlayer, _killer?: ServerPlayer): void {
    const room = this.room;
    const n = Math.ceil((victim.mode.coins || 0) * 0.5);
    if (n > 0) this.dropCoins(room, victim.x, victim.y, n);
    victim.mode.coins = 0;
    victim.respawnT = 3.2;
  }

  snapshot(): Record<string, any> {
    const room = this.room;
    const t = Math.max(1, this.target);
    return {
      scores: this.scores,
      vaults: this.vaults.map((v) => ({ team: v.team, x: v.x, y: v.y, r: v.r, p: Math.min(1, this.scores[v.team] / t) })),
      timeLeft: Math.max(0, room.settings.durationSec - room.modeTime),
    };
  }
}

export const heistFactory = (room: Room): ModeInstance => new HeistMode(room);
