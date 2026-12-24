// Canvas 2D world renderer: themes, walls with pseudo-3D tops, decor, pads,
// pickups, particles, animated heroes, mode overlays and screen-space labels.

import type { MapData, PickupView } from '../../../shared/types';
import { ST_BOOST, ST_SHIELD, ST_SLOW, ST_INVULN, ST_STUN, ST_RAPID, ST_SUPER, ST_CARRY } from '../../../shared/types';
import { getTheme, type ThemeDef } from '../../../shared/themes';
import { drawCharacter2D, roundRect, starPath, shade, rgba, hexToRgb } from './character2d';
import type { RFPlayer, RFFrame, Renderer } from './types';
import { fxText, currentLangIsAr } from './types';

const TEAM = ['#2BE3A4', '#FF5D73'];
const FONT = '"Rubik Variable", "Rubik", "Segoe UI", system-ui, sans-serif';

function h2(cx: number, cy: number): number {
  let n = (cx * 374761393 + cy * 668265263) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177) | 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  max: number;
  size: number;
  color: string;
  grav: number;
  kind: 'dot' | 'square' | 'glow';
}

interface Ring {
  x: number;
  y: number;
  color: string;
  r0: number;
  r1: number;
  life: number;
  max: number;
  width: number;
}

interface Floater {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  max: number;
  size: number;
}

interface AnimState {
  phase: number;
  lastX: number;
  lastY: number;
  anim: number;
  animT: number;
  flash: number;
  speed: number;
}

export class Renderer2D implements Renderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private W = 0;
  private H = 0;
  private dpr = 1;
  private map: MapData | null = null;
  private mapVersion = -1;
  private theme: ThemeDef = getTheme('neon');
  private cam = { x: 0, y: 0, zoom: 40 };
  private camInit = false;
  private shake = 0;
  private time = 0;
  private anims = new Map<string, AnimState>();
  private particles: Particle[] = [];
  private rings: Ring[] = [];
  private floaters: Floater[] = [];
  private destroyed = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D is not supported');
    this.ctx = ctx;
  }

  resize(w: number, h: number, dpr: number): void {
    this.W = Math.max(1, w);
    this.H = Math.max(1, h);
    this.dpr = dpr;
    const cw = Math.round(w * dpr);
    const ch = Math.round(h * dpr);
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
    }
  }

  dispose(): void {
    this.destroyed = true;
    this.particles = [];
    this.rings = [];
    this.floaters = [];
  }

  // ─── particles / feedback ────────────────────────────────────────────────

  private burst(x: number, y: number, z: number, color: string, count: number, speed: number, size = 0.09, grav = 4, kind: Particle['kind'] = 'dot'): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.35 + Math.random() * 0.85);
      this.particles.push({
        x,
        y,
        z: z + 0.3 + Math.random() * 0.3,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s * 0.7,
        vz: 1.5 + Math.random() * 3.5,
        life: 0,
        max: 0.35 + Math.random() * 0.4,
        size: size * (0.6 + Math.random() * 0.8),
        color,
        grav,
        kind,
      });
    }
    if (this.particles.length > 420) this.particles.splice(0, this.particles.length - 420);
  }

  private ring(x: number, y: number, color: string, r0: number, r1: number, max = 0.4, width = 0.09): void {
    this.rings.push({ x, y, color, r0, r1, life: 0, max, width });
    if (this.rings.length > 40) this.rings.shift();
  }

  private floater(x: number, y: number, text: string, color: string, size = 15): void {
    this.floaters.push({ x, y, text, color, life: 0, max: 1.1, size });
    if (this.floaters.length > 40) this.floaters.shift();
  }

  private shakeFor(x: number | undefined, y: number | undefined, amount: number): void {
    if (!this.map || x === undefined || y === undefined) {
      this.shake = Math.min(1.2, this.shake + amount * 0.5);
      return;
    }
    const d = Math.hypot(x - this.cam.x, y - this.cam.y);
    const prox = Math.max(0, 1 - d / 12);
    this.shake = Math.min(1.2, this.shake + amount * prox);
  }

  private getAnim(p: RFPlayer, dt: number): AnimState {
    let a = this.anims.get(p.id);
    if (!a) {
      a = { phase: 0, lastX: p.x, lastY: p.y, anim: 0, animT: 0, flash: 0, speed: 0 };
      this.anims.set(p.id, a);
    }
    const moved = Math.hypot(p.x - a.lastX, p.y - a.lastY);
    if (moved > 2.5) {
      a.phase = 0;
      a.speed = 0;
    } else {
      a.speed = moved / Math.max(0.001, dt);
      a.phase += moved * 4.2;
    }
    a.lastX = p.x;
    a.lastY = p.y;
    if (p.anim > 0 && a.anim !== p.anim) {
      a.animT = p.anim === 1 ? 0.28 : p.anim === 2 ? 0.3 : p.anim === 3 ? 0.22 : 0.6;
    }
    if (p.anim === 0) a.animT = 0;
    a.anim = p.anim;
    a.animT = Math.max(0, a.animT - dt);
    a.flash = Math.max(0, a.flash - dt * 4.5);
    return a;
  }

  private processEvents(frame: RFFrame): void {
    for (const ev of frame.events) {
      const x = ev.x ?? 0;
      const y = ev.y ?? 0;
      const z = ev.z ?? 0;
      const teamColor = ev.v === 0 ? TEAM[0] : ev.v === 1 ? TEAM[1] : ev.c || '#FFD166';
      switch (ev.t) {
        case 'hit': {
          const a = ev.p ? this.anims.get(ev.p) : null;
          if (a) a.flash = 1;
          this.burst(x, y, z, '#FFFFFF', 7, 5, 0.07, 3);
          this.ring(x, y, 'rgba(255,255,255,0.75)', 0.15, 0.6, 0.25, 0.06);
          if (ev.v && ev.v > 0) this.floater(x, y - 1.0, `-${ev.v}`, '#FFE3E3', 15);
          break;
        }
        case 'death': {
          const c = ev.c || '#FFFFFF';
          this.burst(x, y, z, c, 16, 6.5, 0.1, 3);
          this.ring(x, y, c, 0.2, 1.1, 0.4, 0.1);
          this.shakeFor(x, y, 0.5);
          break;
        }
        case 'splat':
          this.burst(x, y, z, '#EAF6FF', 8, 4.5, 0.08, 3);
          break;
        case 'pop':
          this.ring(x, y, ev.c || '#FFFFFF', 0.08, 0.42, 0.22, 0.06);
          this.burst(x, y, z, ev.c || '#FFFFFF', 4, 2.5, 0.06, 2);
          break;
        case 'shove': {
          const a = ev.p ? this.anims.get(ev.p) : null;
          if (a) a.flash = 0.8;
          this.burst(x, y, z, '#FFD166', 7, 5, 0.08, 3);
          this.ring(x, y, 'rgba(255,209,102,0.9)', 0.2, 1.0, 0.3, 0.08);
          break;
        }
        case 'swing':
          this.ring(x, y, 'rgba(255,255,255,0.45)', 0.25, 0.62, 0.18, 0.05);
          break;
        case 'throw':
        case 'shoot':
          this.burst(x, y, z + 0.5, '#FFFFFF', 3, 2, 0.05, 1);
          break;
        case 'tag':
          this.burst(x, y, z, '#FFE066', 10, 5.5, 0.08, 2);
          this.ring(x, y, 'rgba(255,224,102,0.95)', 0.2, 1.0, 0.32, 0.09);
          break;
        case 'capture':
          this.ring(x, y, teamColor, 0.4, 2.9, 0.65, 0.16);
          this.burst(x, y, z, teamColor, 22, 7, 0.11, 2, 'square');
          this.shakeFor(x, y, 0.35);
          this.floater(x, y - 2.0, fxText('capture')[currentLangIsAr() ? 'ar' : 'en'], teamColor, 19);
          break;
        case 'score':
          this.burst(x, y, z + 0.6, '#FFD166', 9, 5, 0.08, 2);
          this.floater(x, y - 1.0, '+1', '#FFD166', 17);
          break;
        case 'pickup':
          this.ring(x, y, ev.c || '#FFFFFF', 0.15, 0.85, 0.3, 0.07);
          this.burst(x, y, z + 0.3, ev.c || '#FFD166', 9, 4.5, 0.08, 2.5);
          break;
        case 'coin':
          this.burst(x, y, z + 0.5, '#FFD166', 6, 3.5, 0.07, 2);
          this.floater(x + 0.2, y - 0.9, '+1', '#FFD166', 14);
          break;
        case 'steal':
          if (ev.v && ev.v > 0) this.floater(x, y - 1.0, `-${ev.v}`, '#FF8A8A', 15);
          this.burst(x, y, z + 0.5, '#FFD166', 8, 4.5, 0.08, 2);
          break;
        case 'bank':
          this.ring(x, y, '#FFD166', 0.4, 2.4, 0.55, 0.14);
          this.burst(x, y, z + 0.5, '#FFD166', 20, 6.5, 0.1, 2.5, 'square');
          if (ev.v) this.floater(x, y - 1.5, `+${ev.v}`, '#FFD166', 22);
          this.shakeFor(x, y, 0.25);
          break;
        case 'bonus':
          this.floater(x, y - 1.1, '+2 ★', '#FFD166', 16);
          break;
        case 'crate':
          this.burst(x, y, z + 0.3, '#E0B36A', 12, 5, 0.09, 3, 'square');
          this.ring(x, y, '#E0B36A', 0.15, 0.95, 0.3, 0.07);
          break;
        case 'heal':
          this.burst(x, y, z + 0.5, '#2BE3A4', 10, 3.5, 0.08, -1.5);
          this.floater(x, y - 1.0, '+HP', '#5CFFC4', 15);
          break;
        case 'shield':
          this.ring(x, y, '#4DC3FF', 0.2, 0.95, 0.35, 0.08);
          this.floater(x, y - 1.0, 'SHIELD', '#7FDBFF', 14);
          break;
        case 'rapid':
          this.ring(x, y, '#FFD166', 0.2, 0.95, 0.35, 0.08);
          this.floater(x, y - 1.0, 'RAPID!', '#FFE066', 14);
          break;
        case 'super': {
          const c = ev.c || '#FFD166';
          this.ring(x, y, c, 0.4, 2.0, 0.45, 0.13);
          this.burst(x, y, z, c, 18, 7, 0.1, 2);
          this.shakeFor(x, y, 0.3);
          this.floater(x, y - 1.6, fxText('super')[currentLangIsAr() ? 'ar' : 'en'], c, 18);
          break;
        }
        case 'nova': {
          const r = ev.v || 3.2;
          const c = ev.c || '#FFFFFF';
          this.ring(x, y, c, 0.4, r, 0.5, 0.18);
          this.burst(x, y, z, c, 24, 8.5, 0.11, 2.5);
          this.shakeFor(x, y, 0.6);
          break;
        }
        case 'dash':
          this.burst(x, y, z + 0.2, '#FFFFFF', 5, 3, 0.07, 1);
          break;
        case 'explode': {
          const r = ev.v || 2.3;
          this.ring(x, y, '#FFD166', 0.4, r * 1.15, 0.5, 0.24);
          this.ring(x, y, '#FF5D3A', 0.2, r, 0.42, 0.34);
          this.burst(x, y, z + 0.4, '#FF8A3D', 26, 10, 0.13, 5);
          this.burst(x, y, z + 0.4, '#FFE066', 14, 7, 0.1, 4);
          this.burst(x, y, z + 0.4, '#3A3440', 12, 6, 0.16, 2, 'square');
          this.shakeFor(x, y, 1.1);
          break;
        }
        case 'tp':
          this.ring(x, y, '#A79BFF', 0.1, 0.8, 0.35, 0.08);
          this.burst(x, y, z + 0.3, '#A79BFF', 10, 4.5, 0.08, 1.5);
          break;
        case 'spawn':
          this.ring(x, y, 'rgba(255,255,255,0.7)', 0.1, 0.75, 0.4, 0.07);
          break;
        case 'flag_take':
        case 'flag_return':
        case 'crown_take': {
          const c = ev.t === 'crown_take' ? '#FFC857' : teamColor;
          this.ring(x, y, c, 0.25, 1.7, 0.45, 0.12);
          this.burst(x, y, z + 0.5, c, 14, 6, 0.09, 2.5, 'square');
          this.floater(x, y - 1.6, fxText(ev.t)[currentLangIsAr() ? 'ar' : 'en'], c, 17);
          break;
        }
        case 'flag_drop':
        case 'crown_drop': {
          const c = ev.t === 'crown_drop' ? '#FFC857' : teamColor;
          this.ring(x, y, c, 0.2, 1.2, 0.4, 0.1);
          this.floater(x, y - 1.5, fxText(ev.t)[currentLangIsAr() ? 'ar' : 'en'], c, 15);
          break;
        }
        case 'lap':
        case 'gate':
          this.ring(x, y, '#FFD166', 0.3, 1.5, 0.4, 0.12);
          this.burst(x, y, z + 0.5, '#FFD166', 10, 5, 0.09, 2);
          if (ev.t === 'lap') this.floater(x, y - 1.5, fxText('lap')[currentLangIsAr() ? 'ar' : 'en'], '#FFD166', 18);
          break;
        case 'finish':
          this.ring(x, y, '#FFD166', 0.4, 2.6, 0.55, 0.16);
          this.burst(x, y, z + 0.4, '#FFD166', 26, 8, 0.11, 3, 'square');
          this.floater(x, y - 1.8, fxText('finish')[currentLangIsAr() ? 'ar' : 'en'], '#FFD166', 22);
          break;
        case 'goal': {
          const c = ev.v === 0 ? TEAM[0] : TEAM[1];
          this.ring(x, y, c, 0.5, 4.2, 0.8, 0.22);
          this.burst(x, y, z, '#FFD166', 26, 9, 0.12, 3, 'square');
          this.burst(x, y, z, c, 26, 9, 0.12, 3, 'square');
          this.burst(x, y, z, '#FFFFFF', 14, 7, 0.1, 3, 'square');
          this.shakeFor(x, y, 0.9);
          this.floater(x, y - 2.2, fxText('goal')[currentLangIsAr() ? 'ar' : 'en'], '#FFD166', 26);
          break;
        }
        case 'kick':
          this.ring(x, y, ev.c || '#FFFFFF', 0.4, 1.4, 0.28, 0.1);
          this.burst(x, y, z, ev.c || '#FFFFFF', 8, 5, 0.08, 2);
          if (ev.v === 2) this.shakeFor(x, y, 0.4);
          break;
        case 'bump':
          this.ring(x, y, 'rgba(255,255,255,0.6)', 0.3, 0.9, 0.2, 0.06);
          break;
        case 'pulse':
          this.ring(x, y, ev.c || '#4DC3FF', 0.4, 3.9, 0.38, 0.12);
          this.ring(x, y, 'rgba(255,255,255,0.7)', 0.2, 2.0, 0.28, 0.08);
          break;
        case 'pulsehit': {
          const a = ev.p ? this.anims.get(ev.p) : null;
          if (a) a.flash = 0.9;
          this.burst(x, y, z + 0.6, '#4DC3FF', 8, 4, 0.08, 2);
          this.ring(x, y, '#4DC3FF', 0.2, 0.9, 0.3, 0.08);
          break;
        }
        case 'elim':
          this.burst(x, y, z, '#FF5D73', 14, 6, 0.1, 3);
          this.ring(x, y, '#FF5D73', 0.2, 1.3, 0.45, 0.1);
          break;
        case 'bomb_take':
        case 'bomb_pass':
          this.ring(x, y, '#FF7A3D', 0.2, 1.2, 0.35, 0.1);
          this.burst(x, y, z + 0.4, '#FF7A3D', 8, 4.5, 0.08, 2);
          break;
        case 'bomb_spawn':
          this.ring(x, y, '#FF7A3D', 0.3, 2.2, 0.55, 0.14);
          this.burst(x, y, 0.4, '#FF7A3D', 14, 6, 0.09, 2);
          this.floater(x, y - 1.3, fxText('bomb_spawn')[currentLangIsAr() ? 'ar' : 'en'], '#FF9E5A', 16);
          break;
        case 'tick':
          this.burst(x, y, 1.0, '#FFD166', 4, 3, 0.06, 4);
          break;
        case 'cool':
          this.ring(x, y, '#7FDBFF', 0.3, 1.6, 0.4, 0.1);
          this.burst(x, y, z + 0.5, '#7FDBFF', 14, 5, 0.09, -1);
          break;
        case 'fall':
          this.burst(x, y, 0.2, '#FFFFFF', 6, 2.5, 0.07, 1);
          break;
        case 'storm':
          this.ring(x, y, '#B79BFF', 1, ev.v || 12, 0.8, 0.2);
          this.ring(x, y, 'rgba(255,255,255,0.6)', 1, (ev.v || 12) * 0.96, 0.8, 0.08);
          this.shakeFor(x, y, 0.3);
          break;
        case 'shrink':
          this.ring(x, y, '#FF9E7A', 0.5, ev.v || 10, 0.9, 0.2);
          this.ring(x, y, 'rgba(255,255,255,0.75)', 0.3, (ev.v || 10) * 0.95, 0.8, 0.08);
          this.shakeFor(x, y, 0.35);
          break;
        case 'lava':
          this.shakeFor(undefined, undefined, 0.45);
          break;
        case 'qok':
          this.burst(x, y, z + 0.9, '#FFD166', 8, 3.5, 0.07, -2);
          break;
        case 'qbad':
          this.burst(x, y, z + 0.9, '#9AA3C7', 5, 2, 0.07, 1);
          break;
        default:
          break;
      }
    }
  }

  // ─── main render ─────────────────────────────────────────────────────────

  render(frame: RFFrame): void {
    if (this.destroyed) return;
    const ctx = this.ctx;
    const dt = Math.max(0.001, Math.min(0.05, frame.dt));
    this.time = frame.time;
    if (frame.mapVersion !== this.mapVersion || !this.map) {
      this.map = frame.map;
      this.mapVersion = frame.mapVersion;
      this.theme = getTheme(frame.map.theme);
      this.anims.clear();
      this.particles = [];
      this.rings = [];
      this.floaters = [];
      this.camInit = false;
    }
    const map = this.map;
    this.W = frame.width;
    this.H = frame.height;
    this.dpr = frame.dpr;
    if (this.canvas.width !== Math.round(this.W * this.dpr) || this.canvas.height !== Math.round(this.H * this.dpr)) {
      this.canvas.width = Math.round(this.W * this.dpr);
      this.canvas.height = Math.round(this.H * this.dpr);
    }

    // animation states before processing events (so flash applies this frame)
    for (const p of frame.players) this.getAnim(p, dt);
    this.processEvents(frame);

    // ── camera ──
    const overviewZoom = Math.min(this.W / (map.w + 2.6), this.H / (map.h + 2.6));
    let targetZoom: number;
    let tx: number;
    let ty: number;
    if (frame.overview || !frame.follow) {
      targetZoom = Math.max(5, Math.min(72, overviewZoom));
      tx = map.w / 2;
      ty = map.h / 2;
    } else {
      const f = frame.follow;
      const aspect = this.W / this.H;
      const z = aspect < 1.1 ? Math.min(this.W / 10.6, this.H / 15.5) : Math.min(this.W / 22.5, this.H / 13.5);
      targetZoom = Math.max(27, Math.min(70, z));
      tx = f.x + Math.max(-0.9, Math.min(0.9, f.vx * 0.16));
      ty = f.y + Math.max(-0.9, Math.min(0.9, f.vy * 0.16)) - 0.25;
    }
    if (!this.camInit) {
      this.cam.x = tx;
      this.cam.y = ty;
      this.cam.zoom = targetZoom;
      this.camInit = true;
    } else {
      const k = 1 - Math.exp(-dt * 11);
      this.cam.zoom += (targetZoom - this.cam.zoom) * (1 - Math.exp(-dt * 6));
      // keep camera inside the map when zoomed in
      const hw = this.W / (2 * this.cam.zoom);
      const hh = this.H / (2 * this.cam.zoom);
      let ctx2 = tx;
      let cty = ty;
      if (map.w > hw * 2 + 1) ctx2 = Math.max(hw - 0.6, Math.min(map.w - hw + 0.6, ctx2));
      else ctx2 = map.w / 2;
      if (map.h > hh * 2 + 1) cty = Math.max(hh - 0.6, Math.min(map.h - hh + 0.6, cty));
      else cty = map.h / 2;
      this.cam.x += (ctx2 - this.cam.x) * k;
      this.cam.y += (cty - this.cam.y) * k;
    }
    this.shake = Math.max(0, this.shake - dt * 3.2);
    const sh = this.shake * this.shake;
    const shX = (Math.random() - 0.5) * 26 * sh;
    const shY = (Math.random() - 0.5) * 22 * sh;
    const zoom = this.cam.zoom;
    const offX = this.W / 2 - this.cam.x * zoom + shX;
    const offY = this.H / 2 - this.cam.y * zoom + shY;
    const w2s = (x: number, y: number) => ({ x: x * zoom + offX, y: y * zoom + offY });

    // ── background ──
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (this.theme.id === 'island') {
      const g = ctx.createLinearGradient(0, 0, 0, this.H);
      g.addColorStop(0, this.theme.skyTop);
      g.addColorStop(0.62, '#7A4B8A');
      g.addColorStop(1, this.theme.skyBottom);
      ctx.fillStyle = g;
    } else {
      ctx.fillStyle = this.theme.dark;
    }
    ctx.fillRect(0, 0, this.W, this.H);

    // ── world transform ──
    ctx.setTransform(this.dpr * zoom, 0, 0, this.dpr * zoom, this.dpr * offX, this.dpr * offY);

    const vx0 = Math.max(0, Math.floor((this.cam.x - this.W / (2 * zoom)) / map.tile) - 1);
    const vy0 = Math.max(0, Math.floor((this.cam.y - this.H / (2 * zoom)) / map.tile) - 1);
    const vx1 = Math.min(map.cols - 1, Math.ceil((this.cam.x + this.W / (2 * zoom)) / map.tile) + 1);
    const vy1 = Math.min(map.rows - 1, Math.ceil((this.cam.y + this.H / (2 * zoom)) / map.tile) + 1);

    if (this.theme.id === 'island') this.drawClouds(map);
    this.drawFloor(map, vx0, vy0, vx1, vy1);
    this.drawGroundZones(frame, map);
    this.drawInteractives(map, vx0, vy0, vx1, vy1);
    this.drawPickups(frame);
    this.drawWalls(map, vx0, vy0, vx1, vy1);

    if (frame.phase !== 'lobby' || frame.mode) {
      // drawn mode objects below entities
    }
    // free/held items for modes (flags, bomb)
    this.drawModeGround(frame);

    // entities sorted by depth (y)
    const players = frame.players.filter((p) => p.alive).sort((a, b) => a.y - b.y);
    for (const p of players) this.drawPlayer(frame, p, map);
    // carried mode items above heroes
    this.drawCarried(frame);

    this.drawBolts(frame);

    // particles
    this.updateParticles(dt);
    this.drawParticles();
    this.drawRings();
    // mode overlays above characters
    if (frame.phase === 'playing') this.drawModeOverlay(frame, map);

    // ── screen space: name labels, floaters, vignette ──
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawNameplates(frame, w2s);
    this.drawFloaters(dt, w2s);
    this.drawVignette(frame);

    // subtle hint for the next camera target etc. omitted
  }

  // ─── floor & decorations ─────────────────────────────────────────────────

  private drawClouds(map: MapData): void {
    const ctx = this.ctx;
    const t = this.time * 0.018;
    ctx.save();
    for (let i = 0; i < 7; i++) {
      const bx = ((i * 9.7 + t * (1 + (i % 3) * 0.3)) % (map.w + 10)) - 5;
      const by = 2 + ((i * 5.3) % (map.h - 2));
      const s = 1.4 + (i % 3) * 0.6;
      ctx.fillStyle = `rgba(255,255,255,${0.1 + (i % 2) * 0.04})`;
      ctx.beginPath();
      ctx.ellipse(bx, by, 2.6 * s, 1.0 * s, 0, 0, Math.PI * 2);
      ctx.ellipse(bx + 1.6 * s, by + 0.3 * s, 1.8 * s, 0.8 * s, 0, 0, Math.PI * 2);
      ctx.ellipse(bx - 1.7 * s, by + 0.35 * s, 1.6 * s, 0.7 * s, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawFloor(map: MapData, vx0: number, vy0: number, vx1: number, vy1: number): void {
    const ctx = this.ctx;
    const th = this.theme;
    const t = map.tile;
    const pat = th.pattern;
    for (let cy = vy0; cy <= vy1; cy++) {
      for (let cx = vx0; cx <= vx1; cx++) {
        const i = cy * map.cols + cx;
        const wv = map.walls[i];
        if (wv !== 0) continue;
        const r = h2(cx, cy);
        const x = cx * t;
        const y = cy * t;
        // base tile
        const base = (cx + cy) % 2 === 0 ? th.floorA : th.floorB;
        ctx.fillStyle = r > 0.86 ? shade(base, 0.035) : r < 0.12 ? shade(base, -0.035) : base;
        ctx.fillRect(x - 0.015, y - 0.015, t + 0.03, t + 0.03);
        // pattern details
        switch (pat) {
          case 'snow': {
            if (r > 0.55) {
              ctx.fillStyle = 'rgba(255,255,255,0.35)';
              ctx.beginPath();
              ctx.ellipse(x + t * (0.25 + r * 0.5), y + t * (0.3 + ((r * 7) % 0.4)), 0.16, 0.085, 0, 0, Math.PI * 2);
              ctx.fill();
            }
            if (r < 0.1) {
              ctx.fillStyle = 'rgba(110,170,225,0.5)';
              ctx.beginPath();
              ctx.arc(x + t * 0.5, y + t * 0.5, 0.07, 0, Math.PI * 2);
              ctx.fill();
            }
            break;
          }
          case 'grass': {
            if (r > 0.62) {
              ctx.strokeStyle = th.id === 'volcano' ? 'rgba(0,0,0,0.15)' : 'rgba(20,70,40,0.28)';
              ctx.lineWidth = 0.045;
              ctx.lineCap = 'round';
              const gx = x + t * (0.2 + r * 0.6);
              const gy = y + t * (0.3 + ((r * 9) % 0.5));
              ctx.beginPath();
              ctx.moveTo(gx - 0.07, gy - 0.09);
              ctx.lineTo(gx, gy);
              ctx.lineTo(gx + 0.08, gy - 0.11);
              ctx.stroke();
            }
            if (r < 0.055) {
              ctx.fillStyle = th.accent;
              ctx.beginPath();
              ctx.arc(x + 0.3, y + 0.3, 0.055, 0, Math.PI * 2);
              ctx.arc(x + 0.45, y + 0.32, 0.045, 0, Math.PI * 2);
              ctx.fill();
            }
            if (th.id === 'island' && r > 0.14 && r < 0.2) {
              ctx.fillStyle = 'rgba(255,214,102,0.75)';
              ctx.beginPath();
              ctx.arc(x + t * 0.5, y + t * 0.5, 0.07, 0, Math.PI * 2);
              ctx.fill();
            }
            break;
          }
          case 'grid': {
            ctx.strokeStyle = rgba(th.floorLine, 0.34);
            ctx.lineWidth = 0.035;
            ctx.strokeRect(x, y, t, t);
            if (r > 0.9) {
              ctx.fillStyle = rgba(th.accent2, 0.4);
              ctx.beginPath();
              ctx.arc(x + t, y + t, 0.075, 0, Math.PI * 2);
              ctx.fill();
            }
            break;
          }
          case 'tile': {
            ctx.strokeStyle = rgba('#FFFFFF', 0.05);
            ctx.lineWidth = 0.03;
            ctx.strokeRect(x + 0.1, y + 0.1, t - 0.2, t - 0.2);
            if (r > 0.82) {
              ctx.fillStyle = rgba(th.accent, 0.35);
              ctx.beginPath();
              ctx.moveTo(x + t / 2, y + t / 2 - 0.1);
              ctx.lineTo(x + t / 2 + 0.1, y + t / 2);
              ctx.lineTo(x + t / 2, y + t / 2 + 0.1);
              ctx.lineTo(x + t / 2 - 0.1, y + t / 2);
              ctx.closePath();
              ctx.fill();
            }
            break;
          }
          case 'stone': {
            if (r > 0.45) {
              ctx.strokeStyle = rgba(th.floorLine, 0.55);
              ctx.lineWidth = 0.04;
              ctx.beginPath();
              ctx.moveTo(x + 0.06, y + t * (r > 0.7 ? 0.5 : 0.25));
              ctx.lineTo(x + t - 0.06, y + t * (r > 0.7 ? 0.5 : 0.25));
              ctx.stroke();
              if (r > 0.75) {
                ctx.beginPath();
                ctx.moveTo(x + t * 0.5, y + 0.02);
                ctx.lineTo(x + t * 0.5, y + t * 0.25);
                ctx.stroke();
              }
            }
            break;
          }
          case 'crack': {
            if (r > 0.78) {
              ctx.strokeStyle = 'rgba(255,122,61,0.42)';
              ctx.lineWidth = 0.05;
              ctx.beginPath();
              ctx.moveTo(x + 0.15, y + 0.2);
              ctx.lineTo(x + 0.45, y + 0.48);
              ctx.lineTo(x + 0.68, y + 0.42);
              ctx.lineTo(x + 0.86, y + 0.74);
              ctx.stroke();
            }
            break;
          }
          case 'pitch': {
            if (cy % 2 === 0) {
              ctx.fillStyle = 'rgba(255,255,255,0.045)';
              ctx.fillRect(x, y, t, t);
            }
            break;
          }
          default:
            break;
        }
      }
    }
  }

  private drawGroundZones(frame: RFFrame, map: MapData): void {
    const ctx = this.ctx;
    const time = this.time;
    for (const z of frame.zones) {
      const { x, y, r } = z;
      if (!isFinite(x) || !isFinite(y) || !isFinite(r)) continue;
      ctx.save();
      if (z.k === 'zone') {
        const owner = z.o ?? -1;
        const capTeam = z.team ?? -1;
        const ownColor = owner === 0 || owner === 1 ? TEAM[owner] : null;
        // base disc
        ctx.fillStyle = ownColor ? rgba(ownColor, 0.16 + 0.04 * Math.sin(time * 3)) : 'rgba(255,255,255,0.06)';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        // inner pattern ring
        ctx.strokeStyle = ownColor ? rgba(ownColor, 0.45) : 'rgba(255,255,255,0.2)';
        ctx.lineWidth = 0.05;
        ctx.setLineDash([0.28, 0.28]);
        ctx.beginPath();
        ctx.arc(x, y, r * 0.58, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        // outer ring
        ctx.strokeStyle = ownColor || 'rgba(255,255,255,0.45)';
        ctx.lineWidth = 0.11;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
        if (ownColor) {
          ctx.strokeStyle = rgba(ownColor, 0.25);
          ctx.lineWidth = 0.28;
          ctx.beginPath();
          ctx.arc(x, y, r - 0.05, 0, Math.PI * 2);
          ctx.stroke();
        }
        // capture progress (toward the capturing team)
        if (capTeam === 0 || capTeam === 1) {
          const p = Math.max(0, Math.min(1, z.p ?? 0));
          if (p > 0.01 && owner !== capTeam) {
            ctx.strokeStyle = TEAM[capTeam];
            ctx.lineWidth = 0.14;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.arc(x, y, r * 0.8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p);
            ctx.stroke();
          }
        }
        // contested dashes
        if (z.v === 1) {
          ctx.strokeStyle = 'rgba(255,255,255,0.95)';
          ctx.lineWidth = 0.09;
          ctx.setLineDash([0.4, 0.3]);
          ctx.lineDashOffset = -time * 2.2;
          ctx.beginPath();
          ctx.arc(x, y, r + 0.16, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        // center emblem
        const pulse = 0.16 + 0.02 * Math.sin(time * 5);
        ctx.fillStyle = ownColor ? rgba(ownColor, 0.85) : 'rgba(255,255,255,0.45)';
        starPath(ctx, x, y, pulse * 1.5, pulse * 0.62, 4, time * 0.6);
        ctx.fill();
      } else if (z.k === 'vault') {
        // dark pedestal disc
        ctx.fillStyle = 'rgba(8,12,30,0.6)';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,200,87,0.9)';
        ctx.lineWidth = 0.1;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,200,87,0.35)';
        ctx.lineWidth = 0.045;
        ctx.beginPath();
        ctx.arc(x, y, r * 0.74, 0, Math.PI * 2);
        ctx.stroke();
        // team colour glow
        const tc = TEAM[z.team === 1 ? 1 : 0];
        ctx.fillStyle = rgba(tc, 0.14 + 0.05 * Math.sin(time * 3.5 + x));
        ctx.beginPath();
        ctx.arc(x, y, r * 0.7, 0, Math.PI * 2);
        ctx.fill();
        // progress arc
        const p = Math.max(0, Math.min(1, z.p ?? 0));
        if (p > 0.005) {
          ctx.strokeStyle = tc;
          ctx.lineWidth = 0.16;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(x, y, r - 0.2, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p);
          ctx.stroke();
        }
        // coin emblem
        ctx.fillStyle = '#FFC857';
        ctx.beginPath();
        ctx.arc(x, y, 0.33, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#8A5A12';
        ctx.lineWidth = 0.06;
        ctx.beginPath();
        ctx.arc(x, y, 0.22, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#8A5A12';
        starPath(ctx, x, y, 0.13, 0.055, 4);
        ctx.fill();
      } else if (z.k === 'base') {
        const tc = TEAM[z.team === 1 ? 1 : 0];
        ctx.fillStyle = rgba(tc, 0.12);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = rgba(tc, 0.85);
        ctx.lineWidth = 0.09;
        ctx.setLineDash([0.3, 0.22]);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = rgba(tc, 0.35);
        starPath(ctx, x, y, r * 0.35, r * 0.15, 4, Math.PI / 4);
        ctx.fill();
      } else {
        // generic / custom zone
        const col = z.color || (z.team === 0 || z.team === 1 ? TEAM[z.team] : z.o === 0 || z.o === 1 ? TEAM[z.o] : '#4DC3FF');
        ctx.fillStyle = rgba(col, 0.14 + 0.03 * Math.sin(time * 3));
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = col;
        ctx.lineWidth = 0.09;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = rgba('#ffffff', 0.5);
        starPath(ctx, x, y, 0.22, 0.1, 4, time * 0.5);
        ctx.fill();
      }
      ctx.restore();
    }
    void map;
  }

  private drawInteractives(map: MapData, vx0: number, vy0: number, vx1: number, vy1: number): void {
    const ctx = this.ctx;
    const time = this.time;
    const th = this.theme;
    for (const it of map.interactives) {
      const cx = Math.floor(it.x / map.tile);
      const cy = Math.floor(it.y / map.tile);
      if (cx < vx0 - 1 || cx > vx1 + 1 || cy < vy0 - 1 || cy > vy1 + 1) continue;
      const { x, y, r } = it;
      ctx.save();
      if (it.type === 'boost') {
        ctx.fillStyle = rgba(th.accent2, 0.15);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = rgba(th.accent2, 0.8);
        ctx.lineWidth = 0.055;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.translate(x, y);
        ctx.rotate(it.dir ?? 0);
        ctx.strokeStyle = '#9BE7FF';
        ctx.lineWidth = 0.085;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let k = 0; k < 2; k++) {
          const ph = ((time * 1.4 + k * 0.5) % 1 + 1) % 1;
          const off = -r * 0.5 + ph * r * 0.85;
          ctx.globalAlpha = 0.3 + 0.7 * Math.sin(ph * Math.PI);
          ctx.beginPath();
          ctx.moveTo(off - 0.13, -r * 0.34);
          ctx.lineTo(off + 0.06, 0);
          ctx.lineTo(off - 0.13, r * 0.34);
          ctx.stroke();
        }
      } else if (it.type === 'jumppad') {
        ctx.fillStyle = rgba(th.accent, 0.22);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = th.accent;
        ctx.lineWidth = 0.06;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.translate(x, y);
        ctx.rotate(it.dir ?? 0);
        const pulse = 1 + 0.12 * Math.sin(time * 5 + x);
        ctx.scale(pulse, pulse);
        ctx.fillStyle = th.light;
        ctx.beginPath();
        ctx.moveTo(r * 0.62, 0);
        ctx.lineTo(-r * 0.1, -r * 0.5);
        ctx.lineTo(-r * 0.1, -r * 0.18);
        ctx.lineTo(-r * 0.56, -r * 0.18);
        ctx.lineTo(-r * 0.56, r * 0.18);
        ctx.lineTo(-r * 0.1, r * 0.18);
        ctx.lineTo(-r * 0.1, r * 0.5);
        ctx.closePath();
        ctx.fill();
      } else if (it.type === 'tp') {
        ctx.fillStyle = 'rgba(139,124,255,0.22)';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#A79BFF';
        ctx.lineWidth = 0.06;
        ctx.setLineDash([0.16, 0.12]);
        ctx.lineDashOffset = -time * 1.6;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.translate(x, y);
        ctx.rotate(time * 2.2);
        ctx.strokeStyle = 'rgba(220,214,255,0.9)';
        ctx.lineWidth = 0.06;
        for (let k = 0; k < 2; k++) {
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.52, k * Math.PI, k * Math.PI + Math.PI * 0.75);
          ctx.stroke();
        }
        ctx.rotate(-time * 4.4);
        ctx.fillStyle = '#FFFFFF';
        starPath(ctx, 0, 0, r * 0.22, r * 0.09, 4, 0);
        ctx.fill();
      } else if (it.type === 'heal') {
        const pulse = 0.5 + 0.5 * Math.sin(time * 3 + y);
        ctx.fillStyle = `rgba(43,227,164,${0.14 + 0.08 * pulse})`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(43,227,164,0.85)';
        ctx.lineWidth = 0.055;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
        const s = r * 0.46;
        ctx.fillStyle = 'rgba(180,255,228,0.95)';
        roundRect(ctx, x - s * 0.36, y - s, s * 0.72, s * 2, 0.05);
        ctx.fill();
        roundRect(ctx, x - s, y - s * 0.36, s * 2, s * 0.72, 0.05);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawPickups(frame: RFFrame): void {
    const ctx = this.ctx;
    const time = this.time;
    for (const pk of frame.pickups) {
      const seed = (pk.id.charCodeAt(pk.id.length - 1) || 0) + (pk.x * 3.1 + pk.y * 1.7);
      const bob = Math.sin(time * 3 + seed) * 0.06;
      const { x, y } = pk;
      const zLift = (pk.z || 0) * 0.6;
      ctx.save();
      ctx.translate(x, y - zLift);
      // shadow / glow
      ctx.fillStyle = 'rgba(6,10,28,0.28)';
      ctx.beginPath();
      ctx.ellipse(0, 0.06 + zLift, 0.26, 0.11, 0, 0, Math.PI * 2);
      ctx.fill();
      drawPickupGlyph(ctx, pk, time, bob, seed);
      ctx.restore();
    }
  }

  private drawWalls(map: MapData, vx0: number, vy0: number, vx1: number, vy1: number): void {
    const ctx = this.ctx;
    const th = this.theme;
    const t = map.tile;
    const time = this.time;
    // pass 1: drop shadows
    ctx.fillStyle = 'rgba(4,7,20,0.28)';
    for (let cy = vy0; cy <= vy1; cy++) {
      for (let cx = vx0; cx <= vx1; cx++) {
        if (map.walls[cy * map.cols + cx] !== 1) continue;
        roundRect(ctx, cx * t - 0.04 + 0.1, cy * t - 0.02 + 0.14, t + 0.08, t + 0.08, 0.14);
        ctx.fill();
      }
    }
    // pass 2: blocks
    for (let cy = vy0; cy <= vy1; cy++) {
      for (let cx = vx0; cx <= vx1; cx++) {
        if (map.walls[cy * map.cols + cx] !== 1) continue;
        const x = cx * t;
        const y = cy * t;
        const r = h2(cx + 100, cy + 55);
        // side / base
        ctx.fillStyle = th.wallSide;
        roundRect(ctx, x + 0.02, y - 0.02, t - 0.04, t + 0.06, 0.13);
        ctx.fill();
        // top
        const topY = y - 0.11;
        const g = ctx.createLinearGradient(x, topY, x, topY + t - 0.08);
        g.addColorStop(0, shade(th.wallTop, 0.07));
        g.addColorStop(1, shade(th.wallTop, -0.07));
        ctx.fillStyle = g;
        roundRect(ctx, x + 0.05, topY, t - 0.1, t - 0.06, 0.12);
        ctx.fill();
        ctx.strokeStyle = rgba(th.wallEdge, 0.55);
        ctx.lineWidth = 0.035;
        roundRect(ctx, x + 0.05, topY, t - 0.1, t - 0.06, 0.12);
        ctx.stroke();
        // per-theme accents
        if (th.id === 'neon') {
          if (r > 0.4) {
            ctx.fillStyle = rgba(th.accent2, 0.55);
            ctx.beginPath();
            ctx.arc(x + t * (0.3 + r * 0.4), topY + t * (0.3 + ((r * 5) % 0.3)), 0.055, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (th.id === 'fortress' || th.id === 'foundry') {
          ctx.strokeStyle = 'rgba(0,0,0,0.18)';
          ctx.lineWidth = 0.035;
          ctx.beginPath();
          ctx.moveTo(x + 0.12, topY + (t - 0.06) * 0.5);
          ctx.lineTo(x + t - 0.12, topY + (t - 0.06) * 0.5);
          ctx.stroke();
          if (r > 0.5) {
            ctx.beginPath();
            ctx.moveTo(x + t * 0.5, topY + 0.08);
            ctx.lineTo(x + t * 0.5, topY + (t - 0.06) * 0.5);
            ctx.stroke();
          }
        } else if (th.id === 'vault') {
          ctx.fillStyle = rgba('#FFC857', 0.85);
          for (const [dx, dy] of [
            [0.15, 0.15],
            [t - 0.15, 0.15],
            [0.15, t - 0.15],
            [t - 0.15, t - 0.15],
          ]) {
            ctx.beginPath();
            ctx.arc(x + dx, topY + dy - 0.04, 0.045, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (th.id === 'snow') {
          if (r > 0.45) {
            ctx.fillStyle = 'rgba(255,255,255,0.75)';
            ctx.beginPath();
            ctx.ellipse(x + t * 0.5, topY + t * 0.25, 0.24, 0.11, 0, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (th.id === 'volcano') {
          if (r > 0.35) {
            ctx.strokeStyle = 'rgba(255,122,61,0.65)';
            ctx.lineWidth = 0.045;
            ctx.beginPath();
            ctx.moveTo(x + 0.18, topY + 0.2);
            ctx.lineTo(x + t * 0.45, topY + t * 0.42);
            ctx.lineTo(x + t - 0.2, topY + t * 0.5);
            ctx.stroke();
          }
        } else if (th.id === 'wild') {
          if (r > 0.42) {
            ctx.fillStyle = 'rgba(127,214,154,0.55)';
            ctx.beginPath();
            ctx.arc(x + t * (0.3 + r * 0.3), topY + t * 0.38, 0.13, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (th.id === 'temple') {
          ctx.strokeStyle = 'rgba(80,60,150,0.25)';
          ctx.lineWidth = 0.04;
          for (const dx of [0.28, 0.5, 0.72]) {
            ctx.beginPath();
            ctx.moveTo(x + t * dx, topY + 0.12);
            ctx.lineTo(x + t * dx, topY + t - 0.18);
            ctx.stroke();
          }
        }
        // decor on top of some walls
        this.drawWallDecor(map, cx, cy, x + t * 0.5, topY + t * 0.32, r, time);
      }
    }
  }

  private drawWallDecor(map: MapData, cx: number, cy: number, px: number, py: number, r: number, time: number): void {
    const th = this.theme;
    if (th.decor === 'none') return;
    const isBorder = cx === 0 || cy === 0 || cx === map.cols - 1 || cy === map.rows - 1;
    const threshold = isBorder ? 0.55 : 0.72;
    if (r < threshold) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(px, py);
    const sway = Math.sin(time * 1.4 + cx * 1.7 + cy) * 0.035;
    if (th.decor === 'trees') {
      ctx.rotate(sway);
      ctx.fillStyle = '#6B4A36';
      roundRect(ctx, -0.06, -0.12, 0.12, 0.34, 0.04);
      ctx.fill();
      if (th.id === 'snow') {
        ctx.fillStyle = '#5FA8D8';
        ctx.beginPath();
        ctx.moveTo(0, -0.92);
        ctx.lineTo(0.34, -0.36);
        ctx.lineTo(-0.34, -0.36);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#EAF6FF';
        ctx.beginPath();
        ctx.moveTo(0, -0.95);
        ctx.lineTo(0.24, -0.56);
        ctx.lineTo(0.08, -0.62);
        ctx.lineTo(0, -0.5);
        ctx.lineTo(-0.1, -0.62);
        ctx.lineTo(-0.24, -0.56);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#78BCE6';
        ctx.beginPath();
        ctx.moveTo(0, -0.66);
        ctx.lineTo(0.4, -0.1);
        ctx.lineTo(-0.4, -0.1);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#F4FAFF';
        ctx.beginPath();
        ctx.ellipse(0, -0.32, 0.3, 0.12, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = '#2E9B60';
        ctx.beginPath();
        ctx.moveTo(0, -0.88);
        ctx.lineTo(0.38, -0.28);
        ctx.lineTo(-0.38, -0.28);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#3FB673';
        ctx.beginPath();
        ctx.moveTo(0, -0.66);
        ctx.lineTo(0.46, -0.02);
        ctx.lineTo(-0.46, -0.02);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        ctx.beginPath();
        ctx.moveTo(0, -0.88);
        ctx.lineTo(0.1, -0.62);
        ctx.lineTo(-0.1, -0.6);
        ctx.closePath();
        ctx.fill();
      }
    } else if (th.decor === 'rocks' || th.decor === 'crystals') {
      const gold = th.decor === 'crystals';
      ctx.fillStyle = gold ? '#FFC857' : '#9A8FB8';
      ctx.strokeStyle = 'rgba(10,14,35,0.4)';
      ctx.lineWidth = 0.04;
      const shards: [number, number, number][] = [
        [-0.16, 0.02, -0.42],
        [0.14, 0.02, -0.32],
        [0, 0.06, -0.56],
      ];
      for (const [dx, dy, hh] of shards) {
        ctx.beginPath();
        ctx.moveTo(dx - 0.13, dy);
        ctx.lineTo(dx - 0.06, dy + hh * 0.72);
        ctx.lineTo(dx + Math.sin(time * 1.5 + dx * 8) * 0.02, dy + hh);
        ctx.lineTo(dx + 0.09, dy + hh * 0.6);
        ctx.lineTo(dx + 0.14, dy);
        ctx.closePath();
        ctx.fillStyle = gold ? (dx < 0 ? '#FFD166' : '#FFB84D') : dx < 0 ? '#8E86B5' : '#A9A2C9';
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.beginPath();
        ctx.moveTo(dx - 0.06, dy + hh * 0.72);
        ctx.lineTo(dx, dy + hh);
        ctx.lineTo(dx - 0.01, dy + hh * 0.55);
        ctx.closePath();
        ctx.fill();
      }
    } else if (th.decor === 'pillars') {
      // column with glowing orb or banner
      ctx.fillStyle = th.id === 'temple' ? '#D9CFFF' : '#C9B391';
      roundRect(ctx, -0.16, -0.5, 0.32, 0.52, 0.05);
      ctx.fill();
      ctx.fillStyle = th.id === 'temple' ? '#F4EFFF' : '#E5D3B3';
      roundRect(ctx, -0.21, -0.6, 0.42, 0.13, 0.04);
      ctx.fill();
      roundRect(ctx, -0.2, -0.04, 0.4, 0.1, 0.04);
      ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.14)';
      ctx.fillRect(-0.06, -0.46, 0.05, 0.36);
      ctx.fillRect(0.04, -0.46, 0.05, 0.36);
      ctx.fillStyle = th.accent;
      ctx.beginPath();
      ctx.arc(0, -0.68, 0.095 + Math.sin(time * 3 + cx) * 0.012, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath();
      ctx.arc(-0.03, -0.71, 0.03, 0, Math.PI * 2);
      ctx.fill();
    } else if (th.decor === 'neon') {
      // floating holo diamond
      const fy = -0.5 + Math.sin(time * 2 + cx + cy) * 0.07;
      ctx.fillStyle = r > 0.86 ? rgba(th.accent, 0.9) : rgba(th.accent2, 0.9);
      ctx.beginPath();
      ctx.moveTo(0, fy - 0.24);
      ctx.lineTo(0.17, fy);
      ctx.lineTo(0, fy + 0.24);
      ctx.lineTo(-0.17, fy);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.beginPath();
      ctx.moveTo(0, fy - 0.24);
      ctx.lineTo(0.1, fy - 0.04);
      ctx.lineTo(0, fy + 0.02);
      ctx.lineTo(-0.08, fy - 0.05);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  private drawModeGround(frame: RFFrame): void {
    const ctx = this.ctx;
    const mode = frame.mode;
    if (!mode || frame.phase === 'lobby') return;
    const time = this.time;
    // CTF flags (not carried)
    if (Array.isArray(mode.flags)) {
      for (const f of mode.flags) {
        if (f.state === 'carried') continue;
        const tc = TEAM[f.team === 1 ? 1 : 0];
        const bob = f.state === 'dropped' ? Math.sin(time * 6) * 0.06 : Math.sin(time * 2.4) * 0.03;
        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.fillStyle = 'rgba(6,10,28,0.3)';
        ctx.beginPath();
        ctx.ellipse(0, 0.06, 0.3, 0.13, 0, 0, Math.PI * 2);
        ctx.fill();
        // pulse ring (dropped more urgent)
        ctx.strokeStyle = rgba(tc, 0.8);
        ctx.lineWidth = 0.06;
        ctx.globalAlpha = 0.55 + 0.35 * Math.sin(time * (f.state === 'dropped' ? 9 : 4));
        ctx.beginPath();
        ctx.ellipse(0, 0.04, 0.48, 0.22, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
        // pole
        ctx.strokeStyle = '#E8ECF8';
        ctx.lineWidth = 0.075;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -1.15);
        ctx.stroke();
        ctx.fillStyle = '#FFD166';
        ctx.beginPath();
        ctx.arc(0, -1.2, 0.075, 0, Math.PI * 2);
        ctx.fill();
        // cloth
        const wave = Math.sin(time * 5.5) * 0.07;
        ctx.fillStyle = tc;
        ctx.beginPath();
        ctx.moveTo(0.03, -1.12 + bob);
        ctx.quadraticCurveTo(0.34, -1.12 + wave + bob, 0.62, -1.02 - wave + bob);
        ctx.lineTo(0.62, -0.66 - wave + bob);
        ctx.quadraticCurveTo(0.34, -0.76 + wave + bob, 0.03, -0.76 + bob);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        ctx.beginPath();
        ctx.moveTo(0.05, -1.08 + bob);
        ctx.quadraticCurveTo(0.3, -1.06 + wave + bob, 0.55, -0.99 - wave + bob);
        ctx.lineTo(0.55, -0.9 - wave + bob);
        ctx.quadraticCurveTo(0.3, -0.97 + wave + bob, 0.05, -0.98 + bob);
        ctx.closePath();
        ctx.fill();
        if (f.state === 'dropped') {
          ctx.fillStyle = '#FFFFFF';
          ctx.font = `700 0.34px ${FONT}`;
          ctx.textAlign = 'center';
          ctx.fillText(`${Math.ceil(f.dropT || 0)}`, 0, 0.42);
        }
        ctx.restore();
      }
    }
    // Crown 2D (custom/general)
    if (mode.crown && mode.crown.state === 'free' && !mode.crown.holder) {
      this.drawCrown2D(mode.crown.x, mode.crown.y - 0.4 + Math.sin(time * 3) * 0.08, 1);
    }
    // Bomb (fuse): free or respawning
    if (mode.bomb) {
      const b = mode.bomb;
      if (b.state === 'free') this.drawBomb2D(b.x, b.y - 0.4 + Math.sin(time * 4) * 0.06, b.fuse, b.maxFuse, time);
    }
    // Zone wait texts handled by DOM; nothing else
  }

  private drawCrown2D(x: number, y: number, s: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.fillStyle = '#FFD166';
    ctx.strokeStyle = '#7A4E00';
    ctx.lineWidth = 0.055;
    ctx.beginPath();
    ctx.moveTo(-0.3, 0.16);
    ctx.lineTo(-0.34, -0.16);
    ctx.lineTo(-0.14, 0);
    ctx.lineTo(0, -0.26);
    ctx.lineTo(0.14, 0);
    ctx.lineTo(0.34, -0.16);
    ctx.lineTo(0.3, 0.16);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FF5D73';
    ctx.beginPath();
    ctx.arc(0, 0.06, 0.06, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#4DC3FF';
    ctx.beginPath();
    ctx.arc(-0.17, 0.07, 0.04, 0, Math.PI * 2);
    ctx.arc(0.17, 0.07, 0.04, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawBomb2D(x: number, y: number, fuse: number, maxFuse: number, time: number): void {
    const ctx = this.ctx;
    const urgent = fuse < 3.5;
    const pulse = urgent ? 0.5 + 0.5 * Math.sin(time * 16) : 0.5 + 0.5 * Math.sin(time * 6);
    ctx.save();
    ctx.translate(x, y);
    // glow
    const g = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 1.15);
    g.addColorStop(0, `rgba(255,140,70,${0.55 + 0.3 * pulse})`);
    g.addColorStop(1, 'rgba(255,122,61,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1.15, 0, Math.PI * 2);
    ctx.fill();
    // body
    ctx.fillStyle = '#343A5C';
    ctx.strokeStyle = '#FF9E5A';
    ctx.lineWidth = 0.07;
    ctx.beginPath();
    ctx.arc(0, 0, 0.36, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath();
    ctx.ellipse(-0.12, -0.13, 0.1, 0.06, -0.6, 0, Math.PI * 2);
    ctx.fill();
    // cap & fuse
    ctx.fillStyle = '#FF7A3D';
    roundRect(ctx, -0.09, -0.42, 0.18, 0.14, 0.04);
    ctx.fill();
    ctx.strokeStyle = '#FFD166';
    ctx.lineWidth = 0.055;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0.02, -0.42);
    ctx.quadraticCurveTo(0.2, -0.62, 0.1 + Math.sin(time * 10) * 0.05, -0.72);
    ctx.stroke();
    // spark
    const sx = 0.1 + Math.sin(time * 10) * 0.05;
    starPath(ctx, sx, -0.76, 0.11 + pulse * 0.05, 0.045, 5, time * 7);
    ctx.fillStyle = '#FFE066';
    ctx.fill();
    ctx.fillStyle = '#FF7A3D';
    ctx.beginPath();
    ctx.arc(sx, -0.76, 0.045, 0, Math.PI * 2);
    ctx.fill();
    // fuse arc under it
    ctx.strokeStyle = 'rgba(255,255,255,0.2)';
    ctx.lineWidth = 0.08;
    ctx.beginPath();
    ctx.arc(0, 0.06, 0.62, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = urgent ? '#FF5D3A' : '#FFD166';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0.06, 0.62, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.01, Math.min(1, fuse / Math.max(1, maxFuse))));
    ctx.stroke();
    ctx.restore();
  }

  // ─── characters & projectiles ────────────────────────────────────────────

  private drawPlayer(frame: RFFrame, p: RFPlayer, map: MapData): void {
    const ctx = this.ctx;
    const a = this.anims.get(p.id) || this.getAnim(p, 0.016);
    const teamColor = frame.teamsOn && (p.team === 0 || p.team === 1) ? TEAM[p.team] : null;
    const isFocus = frame.focusId === p.id;
    const speedMax = map.engine === '3d' ? 4.5 : 3.0;
    const move = Math.max(0, Math.min(1, a.speed / speedMax));
    drawCharacter2D(ctx, {
      x: p.x,
      y: p.y,
      z: p.z,
      skin: p.skin,
      teamColor,
      dir: p.dir,
      phase: a.phase,
      move,
      anim: p.anim,
      animT: a.animT,
      grounded: p.grounded,
      vz: p.vz,
      stunned: !!(p.st & ST_STUN),
      time: this.time + (p.x + p.y) * 0.13,
      st: p.st,
      flash: a.flash,
      ring: true,
      shadow: true,
      alpha: p.alpha ?? 1,
      blink: !!(p.st & ST_INVULN) && p.alpha === undefined,
    });
    if (isFocus && frame.focusId) {
      // soft focus chevron under the followed hero
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 0.06;
      ctx.setLineDash([0.22, 0.18]);
      ctx.lineDashOffset = this.time * 1.5;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + 0.07, 0.5, 0.26, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawCarried(frame: RFFrame): void {
    const ctx = this.ctx;
    const mode = frame.mode;
    if (!mode || frame.phase === 'lobby') return;
    const time = this.time;
    const byId = new Map<string, RFPlayer>();
    for (const p of frame.players) byId.set(p.id, p);
    // CTF carried flags
    if (Array.isArray(mode.flags)) {
      for (const f of mode.flags) {
        if (f.state !== 'carried' || !f.carrier) continue;
        const c = byId.get(f.carrier);
        if (!c || !c.alive) continue;
        const tc = TEAM[f.team === 1 ? 1 : 0];
        ctx.save();
        ctx.translate(c.x, c.y - (c.z || 0) * 0.52 - 0.7);
        ctx.strokeStyle = '#E8ECF8';
        ctx.lineWidth = 0.07;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0.18, 0.32);
        ctx.lineTo(0.28, -0.95);
        ctx.stroke();
        ctx.fillStyle = '#FFD166';
        ctx.beginPath();
        ctx.arc(0.285, -1.0, 0.07, 0, Math.PI * 2);
        ctx.fill();
        const wave = Math.sin(time * 7) * 0.07;
        ctx.fillStyle = tc;
        ctx.beginPath();
        ctx.moveTo(0.3, -0.94);
        ctx.quadraticCurveTo(0.6, -0.96 + wave, 0.84, -0.84 - wave);
        ctx.lineTo(0.84, -0.5 - wave);
        ctx.quadraticCurveTo(0.6, -0.62 + wave, 0.3, -0.58);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
    // Crown held
    if (mode.crown && mode.crown.state === 'held' && mode.crown.holder) {
      const c = byId.get(mode.crown.holder);
      if (c && c.alive) {
        this.drawCrown2D(c.x, c.y - (c.z || 0) * 0.52 - 1.38 + Math.sin(time * 4) * 0.035, 0.92);
      }
    }
    // Bomb held
    if (mode.bomb && mode.bomb.state === 'held' && mode.bomb.holder) {
      const c = byId.get(mode.bomb.holder);
      if (c && c.alive) {
        this.drawBomb2D(c.x, c.y - (c.z || 0) * 0.52 - 1.32, mode.bomb.fuse, mode.bomb.maxFuse, time);
      }
    }
  }

  private drawBolts(frame: RFFrame): void {
    const ctx = this.ctx;
    const time = this.time;
    for (const b of frame.bolts) {
      const color = b.c || (b.k === 0 ? '#EAF6FF' : b.k === 1 ? '#A79BFF' : b.k === 2 ? '#FF8A3D' : '#4DC3FF');
      const r = b.r || 0.22;
      const x = b.x;
      const y = b.y - (b.z || 0) * 0.6;
      ctx.save();
      // trail
      const sp = Math.hypot(b.vx, b.vy) || 1;
      const tx = -b.vx / sp;
      const ty = -b.vy / sp;
      ctx.strokeStyle = rgba(color, 0.35);
      ctx.lineWidth = r * 1.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + tx * 0.55, y + ty * 0.55);
      ctx.stroke();
      ctx.strokeStyle = rgba(color, 0.75);
      ctx.lineWidth = r * 0.9;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + tx * 0.3, y + ty * 0.3);
      ctx.stroke();
      // glow
      const g = ctx.createRadialGradient(x, y, r * 0.2, x, y, r * 2.4);
      g.addColorStop(0, rgba(color, 0.5));
      g.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r * 2.4, 0, Math.PI * 2);
      ctx.fill();
      // core
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.72, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.52, 0, Math.PI * 2);
      ctx.fill();
      if (b.k === 1) {
        starPath(ctx, x, y, r * 1.0, r * 0.45, 4, time * 8 + b.x);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
      } else if (b.k === 2) {
        ctx.fillStyle = '#FFE066';
        ctx.beginPath();
        ctx.arc(x - tx * r * 0.8 + (Math.random() - 0.5) * 0.1, y - ty * r * 0.8 - 0.05, r * 0.32, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // ─── particles ───────────────────────────────────────────────────────────

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.max) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vz -= p.grav * dt;
      if (p.z < 0) {
        p.z = 0;
        p.vz *= -0.35;
        p.vx *= 0.7;
        p.vy *= 0.7;
      }
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life += dt;
      if (r.life >= r.max) this.rings.splice(i, 1);
    }
  }

  private drawParticles(): void {
    const ctx = this.ctx;
    for (const p of this.particles) {
      const t = p.life / p.max;
      const alpha = 1 - t;
      const sz = p.size * (1 - t * 0.55);
      const y = p.y - p.z * 0.62;
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.fillStyle = p.color;
      if (p.kind === 'square') {
        ctx.save();
        ctx.translate(p.x, y);
        ctx.rotate(p.life * 8 + p.x);
        ctx.fillRect(-sz / 2, -sz / 2, sz, sz);
        ctx.restore();
      } else if (p.kind === 'glow') {
        ctx.beginPath();
        ctx.arc(p.x, y, sz * 1.6, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, y, sz, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawRings(): void {
    const ctx = this.ctx;
    for (const r of this.rings) {
      const t = r.life / r.max;
      const rad = r.r0 + (r.r1 - r.r0) * (1 - (1 - t) * (1 - t));
      const [cr, cg, cb] = parseColor(r.color);
      ctx.strokeStyle = `rgba(${cr},${cg},${cb},${Math.max(0, 1 - t)})`;
      ctx.lineWidth = Math.max(0.02, r.width * (1 - t * 0.6));
      ctx.beginPath();
      ctx.arc(r.x, r.y, Math.max(0.02, rad), 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // ─── mode overlays ───────────────────────────────────────────────────────

  private drawModeOverlay(frame: RFFrame, map: MapData): void {
    const ctx = this.ctx;
    const mode = frame.mode;
    if (!mode) return;
    const time = this.time;
    const viewL = this.cam.x - this.W / (2 * this.cam.zoom) - 2;
    const viewR = this.cam.x + this.W / (2 * this.cam.zoom) + 2;
    const viewT = this.cam.y - this.H / (2 * this.cam.zoom) - 2;
    const viewB = this.cam.y + this.H / (2 * this.cam.zoom) + 2;

    // Battle Royale storm
    if (mode.storm) {
      const s = mode.storm;
      const r = Math.max(0.1, s.r);
      ctx.save();
      // storm sheet outside the circle (even-odd hole)
      ctx.beginPath();
      ctx.rect(viewL, viewT, viewR - viewL, viewB - viewT);
      ctx.arc(s.x, s.y, r, 0, Math.PI * 2, true);
      ctx.fillStyle = `rgba(96,52,190,${0.46 + 0.06 * Math.sin(time * 4)})`;
      ctx.fill('evenodd');
      // inner darkening near edge
      const g = ctx.createRadialGradient(s.x, s.y, r * 0.82, s.x, s.y, r);
      g.addColorStop(0, 'rgba(120,80,230,0)');
      g.addColorStop(1, 'rgba(120,80,230,0.35)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
      ctx.fill();
      // swirling lightning arcs
      ctx.strokeStyle = 'rgba(220,200,255,0.55)';
      ctx.lineWidth = 0.1;
      ctx.setLineDash([0.8, 0.55]);
      ctx.lineDashOffset = time * 2;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.lineWidth = 0.09;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
      ctx.stroke();
      // next zone outline
      if (s.phase === 'wait' || s.phase === 'shrink') {
        ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        ctx.lineWidth = 0.07;
        ctx.setLineDash([0.35, 0.3]);
        ctx.lineDashOffset = -time;
        ctx.beginPath();
        ctx.arc(s.tx ?? s.x, s.ty ?? s.y, Math.max(0.1, s.tr ?? r * 0.62), 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    }

    // Floor is Lava
    if (mode.safe) {
      const s = mode.safe;
      ctx.save();
      ctx.beginPath();
      ctx.rect(viewL, viewT, viewR - viewL, viewB - viewT);
      ctx.rect(s.x0, s.y0, s.x1 - s.x0, s.y1 - s.y0);
      ctx.fillStyle = '#FF5A1F';
      ctx.fill('evenodd');
      // animated lava glow blobs
      ctx.save();
      ctx.clip('evenodd');
      const g = ctx.createLinearGradient(viewL, viewT, viewR, viewB);
      g.addColorStop(0, 'rgba(255,122,61,0.55)');
      g.addColorStop(0.5, 'rgba(255,60,20,0.25)');
      g.addColorStop(1, 'rgba(255,200,60,0.55)');
      ctx.fillStyle = g;
      ctx.fillRect(viewL, viewT, viewR - viewL, viewB - viewT);
      for (let i = 0; i < 26; i++) {
        const bx = viewL + ((i * 7.3 + Math.sin(time * 0.6 + i) * 1.5) % (viewR - viewL));
        const by = viewT + ((i * 4.7 + time * 0.4 * (i % 3) + Math.cos(time * 0.8 + i) * 1.2) % (viewB - viewT));
        const rr = 0.35 + (i % 4) * 0.22;
        ctx.fillStyle = i % 3 === 0 ? 'rgba(255,224,102,0.55)' : 'rgba(255,150,60,0.45)';
        ctx.beginPath();
        ctx.ellipse(bx, by, rr, rr * 0.6, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      // safe rect border glow
      ctx.strokeStyle = 'rgba(255,224,102,0.95)';
      ctx.lineWidth = 0.12;
      ctx.shadowColor = '#FF9E3D';
      ctx.shadowBlur = 14;
      ctx.strokeRect(s.x0, s.y0, s.x1 - s.x0, s.y1 - s.y0);
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 0.04;
      ctx.strokeRect(s.x0 + 0.1, s.y0 + 0.1, s.x1 - s.x0 - 0.2, s.y1 - s.y0 - 0.2);
      ctx.restore();
    }
    // Knockback — the sky island dissolves inward over time
    if (mode.island) {
      const s = mode.island;
      const r = Math.max(0.5, s.r);
      ctx.save();
      ctx.beginPath();
      ctx.rect(viewL, viewT, viewR - viewL, viewB - viewT);
      ctx.arc(s.x, s.y, r, 0, Math.PI * 2, true);
      const g = ctx.createLinearGradient(viewL, viewT, viewL, viewB);
      g.addColorStop(0, '#2B1B5A');
      g.addColorStop(0.55, '#7A4B8A');
      g.addColorStop(1, '#FF8F6B');
      ctx.fillStyle = g;
      ctx.globalAlpha = 0.9;
      ctx.fill('evenodd');
      ctx.globalAlpha = 1;
      ctx.save();
      ctx.clip('evenodd');
      for (let i = 0; i < 18; i++) {
        const a = i * 2.4 + time * (0.25 + (i % 3) * 0.08);
        const rr = r + 1.6 + (i % 4) * 0.9 + Math.sin(time * 0.8 + i) * 0.3;
        const bx = s.x + Math.cos(a) * rr;
        const by = s.y + Math.sin(a) * rr;
        const sz = 2.2 + (i % 3) * 0.8;
        ctx.fillStyle = `rgba(255,255,255,${0.13 + (i % 3) * 0.04})`;
        ctx.beginPath();
        ctx.ellipse(bx, by, sz, sz * 0.42, a, 0, Math.PI * 2);
        ctx.ellipse(bx + Math.cos(a + 1.4) * sz * 0.6, by + Math.sin(a + 1.4) * sz * 0.6, sz * 0.65, sz * 0.32, a, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      const eg = ctx.createRadialGradient(s.x, s.y, r * 0.78, s.x, s.y, r);
      eg.addColorStop(0, 'rgba(255,143,107,0)');
      eg.addColorStop(1, 'rgba(255,143,107,0.35)');
      ctx.fillStyle = eg;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineWidth = 0.14;
      ctx.shadowColor = '#FFE9A8';
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = s.phase === 'shrink' ? '#FFB08A' : 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 0.08;
      ctx.setLineDash([0.5, 0.4]);
      ctx.lineDashOffset = -time * 1.6;
      ctx.beginPath();
      ctx.arc(s.x, s.y, Math.max(0.2, r - 0.22), 0, Math.PI * 2);
      ctx.stroke();
      if (s.nextR && s.nextR < r - 0.15) {
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 0.09;
        ctx.setLineDash([0.35, 0.3]);
        ctx.lineDashOffset = time * 1.2;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.nextR, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
    }
    void map;
  }

  private drawNameplates(frame: RFFrame, w2s: (x: number, y: number) => { x: number; y: number }): void {
    const ctx = this.ctx;
    const zoom = this.cam.zoom;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    for (const p of frame.players) {
      if (!p.alive) continue;
      const sp = w2s(p.x, p.y - (p.z || 0) * 0.52 - 1.42);
      if (sp.x < -80 || sp.x > this.W + 80 || sp.y < -40 || sp.y > this.H + 60) continue;
      const zoomK = Math.max(0.82, Math.min(1.15, zoom / 42));
      const nameSize = Math.round(12 * zoomK);
      const teamColor = frame.teamsOn && (p.team === 0 || p.team === 1) ? TEAM[p.team] : null;
      const isLocal = p.id === frame.localId;
      const isFocus = p.id === frame.focusId;
      ctx.font = `700 ${nameSize}px ${FONT}`;
      const nameW = ctx.measureText(p.name).width;
      const hasStar = p.sup >= 100;
      const botW = p.isBot ? Math.round(nameSize * 1.45) : 0;
      const dotW = 11;
      const padX = 7;
      const w = padX * 2 + dotW + nameW + botW + (hasStar ? 13 : 0);
      const h = nameSize + 9;
      const x = Math.round(sp.x - w / 2);
      const y = Math.round(sp.y - h);
      // pill
      ctx.fillStyle = isFocus ? 'rgba(16,22,50,0.88)' : 'rgba(8,11,26,0.72)';
      ctx.strokeStyle = teamColor ? rgba(teamColor, isFocus ? 0.95 : 0.6) : 'rgba(255,255,255,0.22)';
      ctx.lineWidth = isFocus ? 1.6 : 1;
      roundRect(ctx, x, y, w, h, 8);
      ctx.fill();
      ctx.stroke();
      // team dot
      ctx.fillStyle = teamColor || '#F4F6FF';
      ctx.beginPath();
      ctx.arc(x + padX + 4, y + h / 2, 3.5, 0, Math.PI * 2);
      ctx.fill();
      // name
      ctx.fillStyle = isLocal ? '#FFE9A8' : '#F4F6FF';
      ctx.fillText(p.name, x + padX + dotW, y + h / 2 + 0.5);
      if (p.isBot) {
        ctx.font = `700 ${Math.round(nameSize * 0.72)}px ${FONT}`;
        ctx.fillStyle = 'rgba(154,163,199,0.95)';
        ctx.fillText('BOT', x + padX + dotW + nameW + 4, y + h / 2 + 0.5);
      }
      if (hasStar) {
        starPath(ctx, x + w - padX - 5, y + h / 2, 5.5, 2.4, 5, -Math.PI / 2);
        ctx.fillStyle = '#FFD166';
        ctx.fill();
      }
      // HP bar
      const bw = 42;
      const bh = 4.5;
      const bx = Math.round(sp.x - bw / 2);
      const by = y + h + 3;
      ctx.fillStyle = 'rgba(6,9,22,0.65)';
      roundRect(ctx, bx, by, bw, bh, 2.2);
      ctx.fill();
      const frac = Math.max(0, Math.min(1, p.hp / Math.max(1, p.maxHp)));
      ctx.fillStyle = frac > 0.5 ? '#2BE3A4' : frac > 0.25 ? '#FFC857' : '#FF5D73';
      roundRect(ctx, bx, by, Math.max(2, bw * frac), bh, 2.2);
      ctx.fill();
      // extra chips (coins)
      if (p.ex && typeof p.ex.coins === 'number' && p.ex.coins > 0) {
        const txt = `● ${p.ex.coins}`;
        ctx.font = `800 ${Math.round(11 * zoomK)}px ${FONT}`;
        const cw = ctx.measureText(txt).width + 12;
        const cx2 = Math.round(sp.x - cw / 2);
        const cy2 = by + bh + 3;
        ctx.fillStyle = 'rgba(40,28,4,0.85)';
        roundRect(ctx, cx2, cy2, cw, 16, 8);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,200,87,0.8)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#FFD166';
        ctx.fillText(txt, cx2 + 6, cy2 + 8.5);
      }
    }
  }

  private drawFloaters(_dt: number, w2s: (x: number, y: number) => { x: number; y: number }): void {
    const ctx = this.ctx;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      if (_dt > 0) f.life += Math.min(0.05, _dt);
      if (f.life >= f.max) {
        this.floaters.splice(i, 1);
        continue;
      }
      const t = f.life / f.max;
      const sp = w2s(f.x, f.y - t * 0.9);
      ctx.globalAlpha = Math.max(0, 1 - t * t);
      ctx.font = `800 ${Math.round(f.size * (1 + 0.15 * Math.sin(Math.min(1, t * 4) * Math.PI)))}px ${FONT}`;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(6,9,22,0.85)';
      ctx.strokeText(f.text, sp.x, sp.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, sp.x, sp.y);
    }
    ctx.globalAlpha = 1;
  }

  private drawVignette(frame: RFFrame): void {
    const ctx = this.ctx;
    // soft corner darkening
    const g = ctx.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.42, this.W / 2, this.H / 2, Math.max(this.W, this.H) * 0.72);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(3,5,16,0.42)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.W, this.H);
    // low HP alert for the focused player
    const f = frame.follow;
    if (f && frame.phase === 'playing' && f.alive && f.hp / Math.max(1, f.maxHp) < 0.34) {
      const a = 0.22 + 0.12 * Math.sin(this.time * 7);
      const r = ctx.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.32, this.W / 2, this.H / 2, Math.max(this.W, this.H) * 0.66);
      r.addColorStop(0, 'rgba(255,40,70,0)');
      r.addColorStop(1, `rgba(255,40,70,${a})`);
      ctx.fillStyle = r;
      ctx.fillRect(0, 0, this.W, this.H);
    }
  }
}

function parseColor(c: string): [number, number, number] {
  if (c.startsWith('rgba') || c.startsWith('rgb')) {
    const m = c.match(/[\d.]+/g);
    if (m && m.length >= 3) return [Number(m[0]), Number(m[1]), Number(m[2])];
  }
  return hexToRgb(c);
}

/** Draws the glyph for a pickup (shared by world items). Called translated to the item pos. */
export function drawPickupGlyph(ctx: CanvasRenderingContext2D, pk: PickupView, time: number, bob: number, seed: number): void {
  const halo = (color: string, r = 0.62) => {
    const g = ctx.createRadialGradient(0, -0.22 + bob, 0.05, 0, -0.22 + bob, r);
    g.addColorStop(0, rgba(color, 0.45));
    g.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, -0.22 + bob, r, 0, Math.PI * 2);
    ctx.fill();
  };
  if (pk.k === 'crate') {
    halo('#FFD166', 0.7);
    ctx.save();
    ctx.translate(0, -0.2 + bob);
    ctx.fillStyle = '#3D4B7C';
    ctx.strokeStyle = '#FFD166';
    ctx.lineWidth = 0.07;
    roundRect(ctx, -0.32, -0.3, 0.64, 0.6, 0.1);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,209,102,0.65)';
    ctx.lineWidth = 0.06;
    ctx.beginPath();
    ctx.moveTo(0, -0.3);
    ctx.lineTo(0, 0.3);
    ctx.moveTo(-0.32, -0.02);
    ctx.lineTo(0.32, -0.02);
    ctx.stroke();
    ctx.fillStyle = '#FFD166';
    roundRect(ctx, -0.1, -0.11, 0.2, 0.2, 0.05);
    ctx.fill();
    ctx.fillStyle = '#3D4B7C';
    ctx.beginPath();
    ctx.arc(0, -0.01, 0.035, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (pk.k === 'coin') {
    halo('#FFD166', 0.55);
    const spin = 0.45 + 0.55 * Math.abs(Math.cos(time * 4 + seed));
    ctx.save();
    ctx.translate(0, -0.26 + bob);
    ctx.scale(spin, 1);
    ctx.fillStyle = '#FFC857';
    ctx.strokeStyle = '#8A5A12';
    ctx.lineWidth = 0.06;
    ctx.beginPath();
    ctx.arc(0, 0, 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(138,90,18,0.7)';
    ctx.lineWidth = 0.04;
    ctx.beginPath();
    ctx.arc(0, 0, 0.17, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#8A5A12';
    starPath(ctx, 0, 0, 0.11, 0.045, 4);
    ctx.fill();
    ctx.restore();
  } else if (pk.k === 'heal' || pk.k === 'shield' || pk.k === 'rapid') {
    const col = pk.k === 'heal' ? '#2BE3A4' : pk.k === 'shield' ? '#4DC3FF' : '#FFD166';
    halo(col, 0.6);
    ctx.save();
    ctx.translate(0, -0.26 + bob);
    ctx.fillStyle = col;
    ctx.strokeStyle = 'rgba(6,10,28,0.6)';
    ctx.lineWidth = 0.055;
    ctx.beginPath();
    ctx.arc(0, 0, 0.27, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    if (pk.k === 'heal') {
      roundRect(ctx, -0.055, -0.16, 0.11, 0.32, 0.03);
      ctx.fill();
      roundRect(ctx, -0.16, -0.055, 0.32, 0.11, 0.03);
      ctx.fill();
    } else if (pk.k === 'shield') {
      ctx.beginPath();
      ctx.moveTo(0, -0.17);
      ctx.lineTo(0.14, -0.1);
      ctx.lineTo(0.13, 0.06);
      ctx.lineTo(0, 0.18);
      ctx.lineTo(-0.13, 0.06);
      ctx.lineTo(-0.14, -0.1);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(0.05, -0.19);
      ctx.lineTo(-0.1, 0.02);
      ctx.lineTo(-0.01, 0.02);
      ctx.lineTo(-0.06, 0.19);
      ctx.lineTo(0.11, -0.04);
      ctx.lineTo(0.02, -0.04);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  } else if (pk.k === 'gem' || pk.k === 'custom') {
    const isStar = pk.s === 'star';
    const col = isStar ? '#FFD166' : pk.k === 'gem' ? (pk.s === 'gem' ? '#4DFFE0' : '#7FE3FF') : '#8B7CFF';
    halo(col, 0.62);
    ctx.save();
    ctx.translate(0, -0.3 + bob);
    ctx.rotate(Math.sin(time * 2 + seed) * 0.18);
    ctx.strokeStyle = 'rgba(6,10,28,0.55)';
    ctx.lineWidth = 0.05;
    if (isStar) {
      starPath(ctx, 0, 0, 0.3, 0.14, 5, -Math.PI / 2 + Math.sin(time * 1.5 + seed) * 0.2);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.stroke();
      starPath(ctx, -0.02, -0.03, 0.12, 0.055, 5, -Math.PI / 2);
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.fill();
    } else {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(0, -0.28);
      ctx.lineTo(0.22, -0.04);
      ctx.lineTo(0, 0.28);
      ctx.lineTo(-0.22, -0.04);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath();
      ctx.moveTo(0, -0.28);
      ctx.lineTo(0.1, -0.08);
      ctx.lineTo(0, 0.02);
      ctx.lineTo(-0.1, -0.08);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
}
