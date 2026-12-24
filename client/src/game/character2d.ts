// Procedural 2D character painter. The same rig & pose language is reused by
// the 3D character builder so heroes look and move consistently everywhere.
// Every hero wears a fabric balaclava + lower mask + glowing visor, so faces
// are obscured and the cast reads as stylised arena fighters.

import { computePose, getSkin, type SkinDef } from '../../../shared/characters';
import { ST_BOOST, ST_SHIELD, ST_SLOW, ST_INVULN, ST_STUN, ST_RAPID, ST_SUPER, ST_SLIDE } from '../../../shared/types';

type C2D = CanvasRenderingContext2D;

export interface CharRenderOpts {
  x: number;
  y: number;
  z?: number;
  skin: SkinDef | string;
  /** team colour for ring & scarf (pass a hex string, or null for neutral) */
  teamColor?: string | null;
  dir: number;
  phase: number;
  move: number;
  anim: number;
  animT: number;
  grounded: boolean;
  vz: number;
  stunned: boolean;
  time: number;
  /** status bits */
  st: number;
  /** hit flash 0..1 */
  flash?: number;
  scale?: number;
  shadow?: boolean;
  ring?: boolean;
  alpha?: number;
  /** optional hit blink (invulnerable spawn) */
  blink?: boolean;
}

export function hexToRgb(hex: string): [number, number, number] {
  let h = (hex || '#888888').replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (!isFinite(n)) return [136, 136, 136];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function shade(hex: string, amt: number): string {
  const [r, g, b] = hexToRgb(hex);
  const t = amt < 0 ? 0 : 255;
  const p = Math.abs(amt);
  const nr = Math.round(r + (t - r) * p);
  const ng = Math.round(g + (t - g) * p);
  const nb = Math.round(b + (t - b) * p);
  return `rgb(${nr},${ng},${nb})`;
}

export function rgba(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

export function roundRect(ctx: C2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

export function starPath(ctx: C2D, cx: number, cy: number, outer: number, inner: number, points = 5, rot = -Math.PI / 2): void {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = rot + (i * Math.PI) / points;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

const OUTLINE = 'rgba(12,16,38,0.55)';
const SHOE = '#1B2142';

function limb(ctx: C2D, x0: number, y0: number, x1: number, y1: number, width: number, color: string, cap: CanvasLineCap = 'round'): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = cap;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}

/**
 * Draw a hero with feet at (opts.x, opts.y). 1 drawing unit = 1 world unit,
 * character height ≈ 1.15 units (2D).
 */
export function drawCharacter2D(ctx: C2D, o: CharRenderOpts): void {
  const skin = typeof o.skin === 'string' ? getSkin(o.skin) : o.skin;
  if (!skin) return;
  const st = o.st;
  const stunned = o.stunned || !!(st & ST_STUN);
  const pose = computePose({
    phase: o.phase,
    move: o.move,
    anim: o.anim,
    animT: o.animT,
    grounded: o.grounded,
    vz: o.vz,
    stunned,
    time: o.time,
  });

  const flip = Math.cos(o.dir) < 0 ? -1 : 1;
  const frontness = Math.sin(o.dir);
  const px = (v: number) => v * flip;
  const team = o.teamColor || null;
  const sc = o.scale ?? 1;
  const zLift = (o.z || 0) * 0.52 * sc;
  const alpha = o.alpha ?? 1;
  const flash = Math.max(0, Math.min(1, o.flash || 0));
  const blink = o.blink ? 0.55 + 0.45 * Math.sin(o.time * 22) : 1;

  ctx.save();
  ctx.globalAlpha = alpha * blink;

  // ── ground ring & shadow ──
  const ringR = 0.39 * sc;
  if (o.ring && team) {
    ctx.save();
    ctx.strokeStyle = team;
    ctx.globalAlpha = alpha * 0.82;
    ctx.lineWidth = 0.06 * sc;
    ctx.beginPath();
    ctx.ellipse(o.x, o.y + 0.02, ringR, ringR * 0.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  if (o.shadow !== false) {
    ctx.save();
    ctx.fillStyle = `rgba(6,10,28,${0.3 / (1 + (o.z || 0) * 0.35)})`;
    ctx.beginPath();
    ctx.ellipse(o.x, o.y + 0.04, 0.35 * sc, 0.17 * sc, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // speed / super aura on the ground
  if (st & (ST_BOOST | ST_SUPER)) {
    const a = 0.22 + 0.12 * Math.sin(o.time * 12);
    ctx.save();
    ctx.strokeStyle = st & ST_SUPER ? '#FFD166' : skin.accent;
    ctx.globalAlpha = alpha * a;
    ctx.lineWidth = 0.05 * sc;
    ctx.beginPath();
    ctx.ellipse(o.x, o.y + 0.02, 0.45 * sc + 0.03 * Math.sin(o.time * 10), 0.22 * sc, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ctx.translate(o.x, o.y - zLift);
  if (sc !== 1) ctx.scale(sc, sc);
  ctx.lineJoin = 'round';

  const bob = -pose.bob * 0.35;

  // ── limbs ──
  const hipY = -0.44 + bob * 0.4;
  const legLen = 0.37;
  const drawLeg = (side: number, angle: number, front: boolean) => {
    const hx = side * 0.095;
    const ax = hx + px(Math.sin(angle) * legLen);
    const ay = hipY + Math.cos(angle) * legLen;
    limb(ctx, hx, hipY, ax, ay, 0.185, OUTLINE);
    limb(ctx, hx, hipY, ax, ay, 0.145, shade(skin.secondary, front ? 0.02 : -0.1));
    ctx.fillStyle = SHOE;
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 0.032;
    ctx.beginPath();
    ctx.ellipse(ax + px(0.03), ay + 0.02, 0.11, 0.072, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = skin.accent;
    ctx.beginPath();
    ctx.ellipse(ax + px(0.065), ay + 0.012, 0.035, 0.022, 0, 0, Math.PI * 2);
    ctx.fill();
  };

  const shoulderY = -0.82 + bob;
  const armLen = 0.32;
  const drawArm = (side: number, angle: number, front: boolean) => {
    const sx = side * 0.2;
    const hx = sx + px(Math.sin(angle) * armLen);
    const hy = shoulderY + Math.cos(angle) * armLen;
    limb(ctx, sx, shoulderY, hx, hy, 0.165, OUTLINE);
    limb(ctx, sx, shoulderY, hx, hy, 0.125, shade(skin.primary, front ? 0.06 : -0.1));
    const cx2 = sx + px(Math.sin(angle) * armLen * 0.82);
    const cy2 = shoulderY + Math.cos(angle) * armLen * 0.82;
    ctx.strokeStyle = skin.accent;
    ctx.lineWidth = 0.05;
    ctx.beginPath();
    ctx.moveTo(cx2 - 0.055, cy2);
    ctx.lineTo(cx2 + 0.055, cy2);
    ctx.stroke();
    ctx.fillStyle = skin.skin;
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 0.03;
    ctx.beginPath();
    ctx.arc(hx, hy, 0.072, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    return { hx, hy };
  };

  drawLeg(-1, pose.legA, false);
  drawLeg(1, pose.legB, true);
  drawArm(1, pose.armA, false);

  // scarf tail behind the body
  if (team) {
    const t = o.time * 8 + o.phase * 0.4;
    const wind = 0.25 + o.move * 0.55;
    ctx.strokeStyle = shade(team, -0.12);
    ctx.lineWidth = 0.105;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(px(-0.16), shoulderY + 0.03);
    ctx.quadraticCurveTo(px(-0.28) - wind * 0.1 * flip, shoulderY + 0.02 + Math.sin(t) * 0.05, px(-0.34) - wind * 0.22 * flip, shoulderY + 0.14 + Math.sin(t + 1) * 0.08 * wind);
    ctx.stroke();
  }

  // ── torso ──
  const torsoX = -0.2;
  const torsoW = 0.4;
  const torsoY = -0.86 + bob;
  const torsoH = 0.45;
  ctx.save();
  roundRect(ctx, torsoX, torsoY, torsoW, torsoH, 0.12);
  const grad = ctx.createLinearGradient(torsoX, 0, torsoX + torsoW, 0);
  grad.addColorStop(0, shade(skin.primary, -0.14));
  grad.addColorStop(0.55, skin.primary);
  grad.addColorStop(1, shade(skin.primary, 0.12));
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 0.035;
  ctx.stroke();
  ctx.fillStyle = skin.accent;
  roundRect(ctx, torsoX + 0.02, torsoY + torsoH - 0.11, torsoW - 0.04, 0.07, 0.025);
  ctx.fill();
  if (team) {
    ctx.fillStyle = team;
    roundRect(ctx, torsoX - 0.012, torsoY + 0.005, torsoW + 0.024, 0.115, 0.05);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 0.03;
    ctx.stroke();
    ctx.fillStyle = rgba('#ffffff', 0.22);
    roundRect(ctx, torsoX + 0.03, torsoY + 0.025, torsoW - 0.06, 0.028, 0.014);
    ctx.fill();
  } else {
    ctx.strokeStyle = skin.accent;
    ctx.lineWidth = 0.06;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-0.11, torsoY + 0.05);
    ctx.quadraticCurveTo(0, torsoY + 0.12, 0.11, torsoY + 0.05);
    ctx.stroke();
  }
  ctx.strokeStyle = rgba('#0c1026', 0.25);
  ctx.lineWidth = 0.025;
  ctx.beginPath();
  ctx.moveTo(px(0.015), torsoY + 0.11);
  ctx.lineTo(px(0.015), torsoY + torsoH - 0.13);
  ctx.stroke();
  ctx.restore();

  // ── head (masked fabric base, no facial features) ──
  const headX = px(0.015);
  const headY = -1.075 + bob;
  const R = 0.21;
  const fabric = shade(skin.secondary, -0.04);
  const maskColor = shade(skin.secondary, 0.1);

  // wrap drape behind the head (keffiyeh style)
  if (skin.hat === 'wrap') {
    ctx.fillStyle = shade(skin.primary, -0.1);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 0.035;
    ctx.beginPath();
    ctx.moveTo(headX - px(0.23), headY - 0.08);
    ctx.quadraticCurveTo(headX - px(0.34), headY + 0.12, headX - px(0.26), headY + 0.36 + Math.sin(o.time * 5 + o.phase) * 0.02);
    ctx.lineTo(headX - px(0.06), headY + 0.28);
    ctx.lineTo(headX - px(0.02), headY + 0.05);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = rgba('#0c1026', 0.2);
    ctx.lineWidth = 0.03;
    ctx.beginPath();
    ctx.moveTo(headX - px(0.24), headY + 0.02);
    ctx.lineTo(headX - px(0.1), headY + 0.24);
    ctx.stroke();
  }

  // hood back layer
  if (skin.hat === 'hood') {
    ctx.fillStyle = shade(skin.primary, -0.08);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 0.04;
    ctx.beginPath();
    ctx.arc(headX + px(-0.035), headY - 0.015, R + 0.07, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // back hair volume
  ctx.fillStyle = skin.hair;
  ctx.beginPath();
  ctx.arc(headX + px(-0.035), headY - 0.02, R + 0.014, 0, Math.PI * 2);
  ctx.fill();

  // balaclava head base (covers the whole head — no skin face visible)
  ctx.fillStyle = fabric;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 0.034;
  ctx.beginPath();
  ctx.arc(headX, headY, R, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // hair cap / fringe
  ctx.fillStyle = skin.hair;
  ctx.beginPath();
  ctx.arc(headX, headY, R + 0.006, Math.PI * 1.02, Math.PI * 1.98);
  ctx.quadraticCurveTo(headX - px(0.06), headY - 0.075, headX - px(0.185), headY - 0.03);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(headX + px(0.11), headY - 0.125, 0.105, 0.065, px(0.35), 0, Math.PI * 2);
  ctx.fill();

  // fabric mask over the lower face (neck gaiter) with a centre seam & vents
  ctx.save();
  ctx.fillStyle = maskColor;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 0.03;
  ctx.beginPath();
  ctx.arc(headX, headY + 0.01, R + 0.004, Math.PI * 0.1, Math.PI * 0.9);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = rgba('#0c1026', 0.4);
  ctx.lineWidth = 0.022;
  ctx.beginPath();
  ctx.moveTo(headX, headY + 0.06);
  ctx.lineTo(headX, headY + R + 0.012);
  ctx.stroke();
  ctx.strokeStyle = skin.accent;
  ctx.lineWidth = 0.026;
  for (const sx of [-0.075, 0.075]) {
    ctx.beginPath();
    ctx.moveTo(headX + px(sx * 0.5) - 0.03, headY + 0.115);
    ctx.lineTo(headX + px(sx * 0.5) + 0.03, headY + 0.115 + px(sx) * 0.06);
    ctx.stroke();
  }
  ctx.restore();

  // ── headgear (drawn before the visor so the glowing shield stays crisp) ──
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 0.03;
  switch (skin.hat) {
    case 'antenna': {
      ctx.strokeStyle = skin.accent;
      ctx.lineWidth = 0.045;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(headX + px(-0.04), headY - R + 0.01);
      ctx.quadraticCurveTo(headX + px(-0.08), headY - R - 0.16, headX + px(-0.01), headY - R - 0.25);
      ctx.stroke();
      ctx.fillStyle = skin.accent;
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 0.028;
      ctx.beginPath();
      ctx.arc(headX + px(-0.005), headY - R - 0.27, 0.075, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath();
      ctx.arc(headX + px(-0.03), headY - R - 0.295, 0.024, 0, Math.PI * 2);
      ctx.fill();
      // headset ear-cup
      ctx.fillStyle = shade(skin.primary, -0.15);
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 0.025;
      ctx.beginPath();
      ctx.arc(headX - px(0.205), headY + 0.02, 0.06, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'cap': {
      ctx.fillStyle = skin.accent;
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 0.032;
      ctx.beginPath();
      ctx.arc(headX, headY - 0.055, R + 0.008, Math.PI * 1.02, Math.PI * 1.98);
      ctx.quadraticCurveTo(headX + px(0.1), headY - 0.115, headX - px(0.16), headY - 0.1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = shade(skin.accent, -0.16);
      ctx.beginPath();
      ctx.ellipse(headX + px(0.2), headY - 0.088, 0.15, 0.05, px(0.1), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = shade(skin.accent, 0.28);
      ctx.beginPath();
      ctx.arc(headX, headY - R - 0.035, 0.042, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'hood': {
      ctx.strokeStyle = shade(skin.primary, 0.05);
      ctx.lineWidth = 0.095;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(headX + px(-0.02), headY, R + 0.05, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
      ctx.strokeStyle = rgba('#0c1026', 0.35);
      ctx.lineWidth = 0.028;
      ctx.beginPath();
      ctx.arc(headX + px(-0.02), headY, R + 0.098, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
      // hood peak / seam
      ctx.strokeStyle = shade(skin.primary, 0.18);
      ctx.lineWidth = 0.035;
      ctx.beginPath();
      ctx.moveTo(headX, headY - R - 0.05);
      ctx.lineTo(headX + px(0.08), headY - R + 0.02);
      ctx.stroke();
      ctx.strokeStyle = skin.accent;
      ctx.lineWidth = 0.035;
      ctx.beginPath();
      ctx.moveTo(-0.07, -0.82 + bob);
      ctx.lineTo(-0.08, -0.7 + bob);
      ctx.moveTo(0.07, -0.82 + bob);
      ctx.lineTo(0.08, -0.72 + bob);
      ctx.stroke();
      break;
    }
    case 'crest': {
      ctx.fillStyle = skin.primary;
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 0.03;
      const fins: [number, number, number][] = [
        [-0.02, -0.24, 0.08],
        [-0.13, -0.19, -0.2],
        [0.1, -0.2, 0.24],
      ];
      for (const [dx, dy, tipDx] of fins) {
        ctx.beginPath();
        ctx.moveTo(headX + dx - 0.085, headY - 0.13);
        ctx.quadraticCurveTo(headX + dx + tipDx * 0.5, headY + dy * 0.9, headX + dx + tipDx, headY + dy);
        ctx.quadraticCurveTo(headX + dx + tipDx * 0.5 + 0.06, headY + dy * 0.6, headX + dx + 0.075, headY - 0.13);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = skin.accent;
      ctx.beginPath();
      ctx.arc(headX + 0.04, headY - 0.34, 0.045, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'helmet': {
      // combat helmet: dome + cheek guards + accent ridge
      ctx.fillStyle = skin.primary;
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 0.038;
      ctx.beginPath();
      ctx.arc(headX, headY - 0.015, R + 0.05, Math.PI * 0.94, Math.PI * 2.06);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // cheek guards
      ctx.fillStyle = shade(skin.primary, -0.14);
      for (const side of [-1, 1]) {
        roundRect(ctx, headX + side * (R + 0.012) * (side < 0 ? -1 : 1) - 0.038, headY - 0.06, 0.076, 0.2, 0.035);
        ctx.fill();
        ctx.stroke();
      }
      // top ridge stripe
      ctx.fillStyle = skin.accent;
      roundRect(ctx, headX - 0.04, headY - R - 0.055, 0.08, 0.16, 0.035);
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 0.026;
      ctx.stroke();
      ctx.fillStyle = shade(skin.primary, 0.22);
      ctx.beginPath();
      ctx.ellipse(headX - px(0.09), headY - R + 0.015, 0.075, 0.035, -0.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'wreath': {
      // golden circlet crown
      ctx.fillStyle = skin.accent;
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 0.032;
      roundRect(ctx, headX - R - 0.02, headY - R - 0.005, R * 2 + 0.04, 0.085, 0.035);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = shade(skin.accent, -0.22);
      roundRect(ctx, headX - R - 0.02, headY + 0.05, R * 2 + 0.04, 0.022, 0.01);
      ctx.fill();
      // crest jewel
      ctx.fillStyle = '#FF5D73';
      ctx.beginPath();
      ctx.arc(headX + px(0.02), headY - R + 0.035, 0.052, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.beginPath();
      ctx.arc(headX + px(0.02) - 0.015, headY - R + 0.02, 0.018, 0, Math.PI * 2);
      ctx.fill();
      // small points on top
      ctx.fillStyle = skin.accent;
      for (const dx of [-0.14, 0.02, 0.15]) {
        ctx.beginPath();
        ctx.moveTo(headX + dx - 0.05, headY - R);
        ctx.lineTo(headX + dx, headY - R - 0.09);
        ctx.lineTo(headX + dx + 0.05, headY - R);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      break;
    }
    case 'wrap': {
      // keffiyeh cloth over the head + black agal cords + trailing tail
      ctx.fillStyle = skin.primary;
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 0.036;
      ctx.beginPath();
      ctx.arc(headX, headY - 0.03, R + 0.055, Math.PI * 0.86, Math.PI * 2.14);
      ctx.quadraticCurveTo(headX + px(0.1), headY - R + 0.02, headX - px(0.14), headY - R + 0.03);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // cloth folds
      ctx.strokeStyle = rgba('#0c1026', 0.22);
      ctx.lineWidth = 0.028;
      ctx.beginPath();
      ctx.moveTo(headX - 0.1, headY - R - 0.01);
      ctx.quadraticCurveTo(headX + 0.05, headY - R - 0.05, headX + 0.17, headY - 0.07);
      ctx.moveTo(headX - 0.18, headY - 0.08);
      ctx.quadraticCurveTo(headX - 0.1, headY - 0.17, headX + 0.02, headY - R - 0.01);
      ctx.stroke();
      // agal (double black cord)
      ctx.strokeStyle = '#14161F';
      ctx.lineWidth = 0.05;
      ctx.lineCap = 'round';
      for (const dy of [0.0, 0.06]) {
        ctx.beginPath();
        ctx.ellipse(headX, headY - R - 0.02 + dy, R + 0.035, 0.075, 0, Math.PI * 1.04, Math.PI * 1.96);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 0.016;
      ctx.beginPath();
      ctx.ellipse(headX, headY - R - 0.022, R + 0.035, 0.072, 0, Math.PI * 1.1, Math.PI * 1.6);
      ctx.stroke();
      // tail end
      ctx.fillStyle = shade(skin.primary, -0.06);
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 0.03;
      const wig = Math.sin(o.time * 6 + o.phase) * 0.03;
      ctx.beginPath();
      ctx.moveTo(headX - px(0.22), headY - 0.02);
      ctx.quadraticCurveTo(headX - px(0.34), headY + 0.1 + wig, headX - px(0.3), headY + 0.26 + wig);
      ctx.lineTo(headX - px(0.19), headY + 0.2);
      ctx.quadraticCurveTo(headX - px(0.22), headY + 0.08, headX - px(0.15), headY - 0.02);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = skin.accent;
      ctx.lineWidth = 0.035;
      ctx.beginPath();
      ctx.moveTo(headX - px(0.31), headY + 0.2 + wig);
      ctx.lineTo(headX - px(0.225), headY + 0.165);
      ctx.stroke();
      break;
    }
    default:
      break;
  }

  // ── glowing visor (obscures the eyes; fades when the hero faces away) ──
  const faceVis = Math.max(0, Math.min(1, (frontness + 0.62) / 0.5));
  if (faceVis > 0.02) {
    ctx.save();
    ctx.globalAlpha *= faceVis;
    const vx = headX + px(0.02) * (0.4 + 0.6 * Math.max(0, frontness));
    const vw = 0.365;
    const vh = 0.118;
    const vy = headY - 0.072;
    roundRect(ctx, vx - vw / 2, vy, vw, vh, 0.056);
    const vg = ctx.createLinearGradient(vx - vw / 2, vy, vx + vw / 2, vy + vh);
    vg.addColorStop(0, shade(skin.visor, 0.32));
    vg.addColorStop(0.45, skin.visor);
    vg.addColorStop(1, shade(skin.visor, -0.32));
    ctx.fillStyle = vg;
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 0.036;
    ctx.stroke();
    // glossy reflection
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    roundRect(ctx, vx - vw / 2 + 0.045, vy + 0.022, vw * 0.42, 0.024, 0.011);
    ctx.fill();
    // scan line shimmer
    const shimmer = (Math.sin(o.time * 2.2 + o.x) + 1) / 2;
    ctx.fillStyle = `rgba(255,255,255,${0.16 + shimmer * 0.14})`;
    roundRect(ctx, vx - vw / 2 + 0.05 + shimmer * vw * 0.5, vy + vh - 0.036, vw * 0.22, 0.016, 0.008);
    ctx.fill();
    // temple hinge
    ctx.fillStyle = shade(skin.primary, -0.1);
    roundRect(ctx, vx - vw / 2 - 0.035, vy + 0.02, 0.055, 0.078, 0.02);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 0.028;
    ctx.stroke();
    ctx.restore();
  }

  // front arm + hand
  drawArm(-1, pose.armB, true);

  // attack reach sparkle
  if (pose.reach > 0.25 && o.anim === 1) {
    const ang = pose.armB;
    const hx = -0.2 + px(Math.sin(ang) * (armLen + 0.12));
    const hy = shoulderY + Math.cos(ang) * (armLen + 0.12);
    ctx.fillStyle = rgba(skin.accent, 0.85 * pose.reach);
    ctx.beginPath();
    ctx.arc(hx, hy, 0.085 * pose.reach, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = rgba(skin.visor, 0.5 * pose.reach);
    ctx.beginPath();
    ctx.arc(hx, hy, 0.14 * pose.reach, 0, Math.PI * 2);
    ctx.fill();
  }

  // hit flash silhouette
  if (flash > 0.02) {
    ctx.save();
    ctx.globalAlpha = alpha * blink * Math.min(0.72, flash);
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, torsoX, torsoY, torsoW, torsoH, 0.12);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(headX, headY, R + 0.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // ── status effects ──
  if (st & ST_SHIELD) {
    const pulse = 1 + 0.03 * Math.sin(o.time * 7);
    ctx.save();
    ctx.strokeStyle = 'rgba(124,220,255,0.9)';
    ctx.fillStyle = 'rgba(77,195,255,0.12)';
    ctx.lineWidth = 0.045;
    ctx.beginPath();
    ctx.arc(0, -0.66 + bob, 0.62 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 0.035;
    ctx.beginPath();
    ctx.arc(0, -0.66 + bob, 0.52 * pulse, Math.PI * 1.08, Math.PI * 1.42);
    ctx.stroke();
    ctx.restore();
  } else if (st & ST_INVULN) {
    ctx.save();
    ctx.strokeStyle = `rgba(255,255,255,${0.35 + 0.25 * Math.sin(o.time * 10)})`;
    ctx.lineWidth = 0.04;
    ctx.setLineDash([0.1, 0.09]);
    ctx.beginPath();
    ctx.arc(0, -0.62 + bob, 0.56, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  if (stunned) {
    for (let k = 0; k < 3; k++) {
      const a = o.time * 6.5 + (k * Math.PI * 2) / 3;
      const sx = Math.cos(a) * 0.22;
      const sy = -1.45 + Math.sin(a) * 0.055;
      starPath(ctx, sx, sy, 0.065, 0.03, 5, a);
      ctx.fillStyle = '#FFE066';
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 0.022;
      ctx.stroke();
    }
  }

  if (st & ST_SLOW) {
    for (let k = 0; k < 3; k++) {
      const a = o.time * 2.2 + k * 2.1;
      const sx = Math.cos(a) * 0.3;
      const sy = -0.05 + Math.sin(a) * 0.1;
      ctx.fillStyle = 'rgba(160,225,255,0.85)';
      ctx.beginPath();
      ctx.moveTo(sx, sy - 0.07);
      ctx.lineTo(sx + 0.045, sy);
      ctx.lineTo(sx, sy + 0.07);
      ctx.lineTo(sx - 0.045, sy);
      ctx.closePath();
      ctx.fill();
    }
  }

  ctx.restore();
}

/** Convenience for UI avatars: draws a hero inside a canvas of the given CSS size. */
export function paintAvatar(canvas: HTMLCanvasElement, skinId: string, teamColor: string | null, time: number, size?: number): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssW = size || canvas.clientWidth || 96;
  const cssH = size || canvas.clientHeight || 96;
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  const skin = getSkin(skinId);
  const grad = ctx.createRadialGradient(cssW / 2, cssH * 0.78, 4, cssW / 2, cssH * 0.78, cssW * 0.46);
  grad.addColorStop(0, rgba(teamColor || skin.accent, 0.3));
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, cssW, cssH);
  // gentle idle sway + tiny bob so avatars feel alive
  const scale = cssW / 1.82;
  const bobY = Math.sin(time * 2.2) * cssH * 0.012;
  ctx.save();
  ctx.translate(cssW / 2, cssH * 0.93 + bobY);
  ctx.scale(scale, scale);
  drawCharacter2D(ctx, {
    x: 0,
    y: 0,
    skin,
    teamColor: teamColor || null,
    dir: Math.PI / 2 + Math.sin(time * 0.9) * 0.22,
    phase: 0,
    move: 0,
    anim: 0,
    animT: 0,
    grounded: true,
    vz: 0,
    stunned: false,
    time,
    st: 0,
    ring: true,
    shadow: true,
  });
  ctx.restore();
}
