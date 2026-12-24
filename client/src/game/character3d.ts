// Procedural 3D hero rig built from primitives, sharing the exact palette,
// accessories, masked face + glowing visor and computePose() animation with
// the 2D painter.

import * as THREE from 'three';
import { computePose, getSkin, type SkinDef } from '../../../shared/characters';
import { ST_BOOST, ST_SHIELD, ST_INVULN, ST_SLOW, ST_STUN, ST_SUPER } from '../../../shared/types';

export interface Char3DState {
  x: number;
  y: number;
  z: number;
  dir: number;
  phase: number;
  move: number;
  anim: number;
  animT: number;
  grounded: boolean;
  vz: number;
  stunned: boolean;
  time: number;
  st: number;
  flash: number;
}

const GEO = {
  leg: new THREE.CapsuleGeometry(0.115, 0.34, 4, 10),
  arm: new THREE.CapsuleGeometry(0.09, 0.3, 4, 8),
  hand: new THREE.SphereGeometry(0.095, 10, 8),
  foot: new THREE.BoxGeometry(0.21, 0.13, 0.34),
  hips: new THREE.SphereGeometry(0.26, 14, 10),
  torso: new THREE.CapsuleGeometry(0.265, 0.3, 6, 14),
  head: new THREE.SphereGeometry(0.25, 20, 16),
  hair: new THREE.SphereGeometry(0.268, 18, 14),
  mask: new THREE.SphereGeometry(0.257, 20, 8, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.3),
  visor: new THREE.SphereGeometry(0.265, 20, 8, Math.PI / 2 - 1.02, 2.04, Math.PI * 0.31, Math.PI * 0.2),
  shadow: new THREE.CircleGeometry(0.52, 24),
  ring: new THREE.TorusGeometry(0.54, 0.05, 8, 36),
  bubble: new THREE.SphereGeometry(0.95, 20, 14),
  star: new THREE.OctahedronGeometry(0.08, 0),
};

const torusScarf = new THREE.TorusGeometry(0.275, 0.06, 8, 24);
const torusBelt = new THREE.TorusGeometry(0.262, 0.038, 8, 24);

function lam(color: string): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ color: new THREE.Color(color) });
}

function basic(color: string, opts: Partial<THREE.MeshBasicMaterialParameters> = {}): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(color), ...opts });
}

function makeLabel(name: string, color: string): { sprite: THREE.Sprite; texture: THREE.CanvasTexture } {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 112;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 112);
  ctx.font = '700 54px "Rubik Variable", "Rubik", "Segoe UI", system-ui, sans-serif';
  const tw = Math.min(430, ctx.measureText(name).width);
  const w = Math.min(500, tw + 84);
  const x = (512 - w) / 2;
  ctx.fillStyle = 'rgba(8,11,26,0.78)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  const r = 34;
  ctx.beginPath();
  ctx.moveTo(x + r, 14);
  ctx.lineTo(x + w - r, 14);
  ctx.quadraticCurveTo(x + w, 14, x + w, 14 + r);
  ctx.lineTo(x + w, 98 - r);
  ctx.quadraticCurveTo(x + w, 98, x + w - r, 98);
  ctx.lineTo(x + r, 98);
  ctx.quadraticCurveTo(x, 98, x, 98 - r);
  ctx.lineTo(x, 14 + r);
  ctx.quadraticCurveTo(x, 14, x + r, 14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x + 34, 56, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#F4F6FF';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(name, x + 58, 59, 400);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.7, 0.59, 1);
  sprite.position.set(0, 2.85, 0);
  sprite.renderOrder = 50;
  return { sprite, texture: tex };
}

export class Character3D {
  root = new THREE.Group();
  private rig = new THREE.Group();
  private upper = new THREE.Group();
  private legA = new THREE.Group();
  private legB = new THREE.Group();
  private armA = new THREE.Group();
  private armB = new THREE.Group();
  private headGroup = new THREE.Group();
  private shadow: THREE.Mesh;
  private shadowMat: THREE.MeshBasicMaterial;
  private ring: THREE.Mesh;
  private ringMat: THREE.MeshBasicMaterial;
  private bubble: THREE.Mesh;
  private bubbleMat: THREE.MeshBasicMaterial;
  private stars = new THREE.Group();
  private starMeshes: THREE.Mesh[] = [];
  private label: THREE.Sprite;
  private labelTex!: THREE.CanvasTexture;
  private mats: THREE.MeshLambertMaterial[] = [];
  private extraMats: THREE.Material[] = [];
  private teamHex: string;
  skinId: string;
  name: string;
  private built = false;

  constructor(skinId: string, name: string, teamHex: string | null) {
    this.skinId = skinId;
    this.name = name;
    this.teamHex = teamHex || '#F4F6FF';
    this.shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false });
    this.shadow = new THREE.Mesh(GEO.shadow, this.shadowMat);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.025;
    this.ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(this.teamHex), transparent: true, opacity: 0.85 });
    this.ring = new THREE.Mesh(GEO.ring, this.ringMat);
    this.ring.rotation.x = Math.PI / 2;
    this.ring.position.y = 0.04;
    this.bubbleMat = new THREE.MeshBasicMaterial({ color: 0x5fd3ff, transparent: true, opacity: 0.18, depthWrite: false });
    this.bubble = new THREE.Mesh(GEO.bubble, this.bubbleMat);
    this.bubble.position.y = 1.05;
    this.bubble.visible = false;
    this.label = new THREE.Sprite(new THREE.SpriteMaterial());
    this.build();
  }

  private rebuildIdentity(skinId: string, name: string, teamHex: string | null): void {
    this.disposeParts();
    this.skinId = skinId;
    this.name = name;
    this.teamHex = teamHex || '#F4F6FF';
    this.ringMat.color.set(this.teamHex);
    this.build();
  }

  private makeMat(color: string): THREE.MeshLambertMaterial {
    const m = lam(color);
    this.mats.push(m);
    return m;
  }

  private mesh(geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh {
    return new THREE.Mesh(geo, mat);
  }

  private build(): void {
    const skin: SkinDef = getSkin(this.skinId);
    this.mats = [];
    this.extraMats = [];
    const mPrimary = this.makeMat(skin.primary);
    const mSecondary = this.makeMat(skin.secondary);
    const mAccent = this.makeMat(skin.accent);
    const mSkin = this.makeMat(skin.skin);
    const mHair = this.makeMat(skin.hair);
    const mTeam = this.makeMat(this.teamHex);
    const mDark = basic('#141830');
    this.extraMats.push(mDark);
    // balaclava fabric + lower mask
    const fabric = `#${new THREE.Color(skin.secondary).multiplyScalar(0.82).getHexString()}`;
    const mFabric = this.makeMat(fabric);
    const maskTone = `#${new THREE.Color(skin.secondary).lerp(new THREE.Color('#ffffff'), 0.12).getHexString()}`;
    const mMask = this.makeMat(maskTone);
    const mVisor = basic(skin.visor);
    this.extraMats.push(mVisor);

    this.rig = new THREE.Group();
    this.upper = new THREE.Group();
    this.upper.position.y = 0.7;
    this.headGroup = new THREE.Group();
    this.headGroup.position.y = 1.0;

    // ── legs ──
    const mkLeg = (side: number, grp: THREE.Group) => {
      grp.position.set(side * 0.16, 0.68, 0);
      const leg = this.mesh(GEO.leg, mSecondary);
      leg.position.y = -0.27;
      const foot = this.mesh(GEO.foot, mDark);
      foot.position.set(0, -0.57, 0.07);
      const cap = this.mesh(new THREE.BoxGeometry(0.12, 0.05, 0.06), mAccent);
      cap.position.set(0, -0.55, 0.23);
      grp.add(leg, foot, cap);
      this.rig.add(grp);
    };
    mkLeg(-1, this.legA);
    mkLeg(1, this.legB);

    // ── hips & torso ──
    const hips = this.mesh(GEO.hips, mSecondary);
    hips.scale.set(1.05, 0.68, 0.92);
    hips.position.y = 0.04;
    const torso = this.mesh(GEO.torso, mPrimary);
    torso.position.y = 0.4;
    const scarf = this.mesh(torusScarf, mTeam);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = 0.6;
    const belt = this.mesh(torusBelt, mAccent);
    belt.rotation.x = Math.PI / 2;
    belt.position.y = 0.1;
    this.upper.add(hips, torso, scarf, belt);

    // chest badge
    const badge = this.mesh(new THREE.BoxGeometry(0.2, 0.14, 0.06), mTeam);
    badge.position.set(0, 0.44, 0.25);
    this.upper.add(badge);

    // ── arms ──
    const mkArm = (side: number, grp: THREE.Group) => {
      grp.position.set(side * 0.335, 0.62, 0);
      grp.rotation.z = side * 0.2;
      const sleeve = this.mesh(GEO.arm, mPrimary);
      sleeve.position.y = -0.23;
      const cuff = this.mesh(new THREE.TorusGeometry(0.093, 0.032, 6, 12), mAccent);
      cuff.rotation.x = Math.PI / 2;
      cuff.position.y = -0.4;
      const hand = this.mesh(GEO.hand, mSkin);
      hand.position.y = -0.47;
      grp.add(sleeve, cuff, hand);
      this.upper.add(grp);
    };
    mkArm(-1, this.armA);
    mkArm(1, this.armB);

    // ── head (masked, no exposed facial features) ──
    const hair = this.mesh(GEO.hair, mHair);
    hair.position.set(0, 0.135, -0.045);
    hair.scale.set(1.02, 0.86, 0.98);
    const head = this.mesh(GEO.head, mFabric);
    head.position.set(0, 0.1, 0.015);
    const mask = this.mesh(GEO.mask, mMask);
    mask.position.set(0, 0.1, 0.015);
    const visor = this.mesh(GEO.visor, mVisor);
    visor.position.set(0, 0.1, 0.015);
    this.headGroup.add(hair, head, mask);
    // glossy visor reflection bar
    const gloss = this.mesh(new THREE.BoxGeometry(0.11, 0.022, 0.02), basic('#ffffff', { transparent: true, opacity: 0.65 }));
    gloss.position.set(-0.06, 0.195, 0.262);
    gloss.rotation.z = 0.18;
    this.extraMats.push(gloss.material as THREE.Material);
    this.headGroup.add(gloss);

    // ── headgear ──
    if (skin.hat === 'antenna') {
      const stalk = this.mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.3, 6), mAccent);
      stalk.position.set(-0.03, 0.52, -0.02);
      stalk.rotation.z = 0.18;
      const ball = this.mesh(new THREE.SphereGeometry(0.075, 12, 10), basic(skin.accent));
      this.extraMats.push(ball.material as THREE.Material);
      ball.position.set(-0.08, 0.68, -0.02);
      const ear = this.mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.06, 12), mAccent);
      ear.rotation.z = Math.PI / 2;
      ear.position.set(-0.265, 0.1, 0.01);
      this.headGroup.add(stalk, ball, ear);
    } else if (skin.hat === 'cap') {
      const dome = this.mesh(new THREE.SphereGeometry(0.272, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52), mAccent);
      dome.position.set(0, 0.165, 0);
      const brim = this.mesh(new THREE.BoxGeometry(0.32, 0.05, 0.27), mAccent);
      brim.position.set(0, 0.235, 0.3);
      brim.rotation.x = 0.12;
      const btn = this.mesh(new THREE.SphereGeometry(0.045, 8, 8), mVisor);
      btn.position.set(0, 0.44, 0);
      this.headGroup.add(dome, brim, btn);
    } else if (skin.hat === 'hood') {
      const hood = this.mesh(new THREE.SphereGeometry(0.315, 18, 14), mPrimary);
      hood.position.set(0, 0.17, -0.065);
      hood.scale.set(1, 0.95, 0.95);
      const rim = this.mesh(new THREE.TorusGeometry(0.262, 0.058, 8, 24), mPrimary);
      rim.position.set(0, 0.21, 0.085);
      rim.rotation.x = 0.28;
      // light seam on the hood peak
      const seam = this.mesh(new THREE.BoxGeometry(0.02, 0.02, 0.3), mAccent);
      seam.position.set(0, 0.47, -0.02);
      this.headGroup.add(hood, rim, seam);
    } else if (skin.hat === 'crest') {
      for (let i = 0; i < 3; i++) {
        const fin = this.mesh(new THREE.ConeGeometry(0.105, 0.36, 8), mPrimary);
        const a = (i - 1) * 0.62;
        fin.position.set(Math.sin(a) * 0.13, 0.4 - Math.abs(a) * 0.03, Math.cos(a) * 0.04 - 0.07);
        fin.rotation.x = -0.3;
        fin.rotation.z = -a * 0.6;
        this.headGroup.add(fin);
      }
      const tip = this.mesh(new THREE.SphereGeometry(0.05, 10, 8), basic(skin.accent));
      this.extraMats.push(tip.material as THREE.Material);
      tip.position.set(0, 0.58, 0.1);
      this.headGroup.add(tip);
    } else if (skin.hat === 'helmet') {
      const dome = this.mesh(new THREE.SphereGeometry(0.288, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.56), mPrimary);
      dome.position.set(0, 0.15, 0.005);
      const ridge = this.mesh(new THREE.BoxGeometry(0.085, 0.055, 0.44), mAccent);
      ridge.position.set(0, 0.41, 0.01);
      const visorCap = this.mesh(new THREE.BoxGeometry(0.34, 0.05, 0.12), mAccent);
      visorCap.position.set(0, 0.315, 0.24);
      visorCap.rotation.x = -0.35;
      const cheekL = this.mesh(new THREE.BoxGeometry(0.065, 0.22, 0.17), mPrimary);
      cheekL.position.set(-0.255, 0.09, 0.035);
      cheekL.rotation.z = 0.08;
      const cheekR = cheekL.clone();
      cheekR.position.x = 0.255;
      cheekR.rotation.z = -0.08;
      this.headGroup.add(dome, ridge, visorCap, cheekL, cheekR);
    } else if (skin.hat === 'wreath') {
      const band = this.mesh(new THREE.TorusGeometry(0.258, 0.045, 8, 28), mAccent);
      band.position.set(0, 0.315, 0.005);
      band.rotation.x = Math.PI / 2 + 0.08;
      const gem = this.mesh(new THREE.OctahedronGeometry(0.062, 0), basic('#FF5D73'));
      this.extraMats.push(gem.material as THREE.Material);
      gem.position.set(0, 0.315, 0.268);
      this.headGroup.add(band, gem);
      for (const dx of [-0.14, 0, 0.14]) {
        const point = this.mesh(new THREE.ConeGeometry(0.05, 0.16, 6), mAccent);
        point.position.set(dx, 0.42, dx === 0 ? 0.04 : 0.0);
        this.headGroup.add(point);
      }
    } else if (skin.hat === 'wrap') {
      // keffiyeh cloth + black agal cords + trailing tail
      const cloth = this.mesh(new THREE.SphereGeometry(0.302, 20, 14), mPrimary);
      cloth.position.set(0, 0.165, -0.03);
      cloth.scale.set(1.02, 0.9, 1.0);
      const drapeL = this.mesh(new THREE.BoxGeometry(0.09, 0.3, 0.2), mPrimary);
      drapeL.position.set(-0.25, 0.04, -0.02);
      drapeL.rotation.z = 0.16;
      const drapeR = drapeL.clone();
      drapeR.position.x = 0.25;
      drapeR.rotation.z = -0.16;
      const tail = this.mesh(new THREE.BoxGeometry(0.17, 0.46, 0.06), mPrimary);
      tail.position.set(0.16, -0.14, -0.2);
      tail.rotation.z = 0.16;
      tail.rotation.x = 0.2;
      const cordMat = new THREE.MeshLambertMaterial({ color: 0x14161f });
      this.mats.push(cordMat);
      const cordA = this.mesh(new THREE.TorusGeometry(0.285, 0.024, 6, 28), cordMat);
      cordA.position.set(0, 0.386, -0.025);
      cordA.rotation.x = Math.PI / 2;
      const cordB = cordA.clone();
      cordB.position.y = 0.342;
      cordB.scale.setScalar(1.03);
      const tailStripe = this.mesh(new THREE.BoxGeometry(0.18, 0.05, 0.07), mAccent);
      tailStripe.position.set(0.19, -0.33, -0.22);
      tailStripe.rotation.z = 0.16;
      this.headGroup.add(cloth, drapeL, drapeR, tail, cordA, cordB, tailStripe);
    }
    // visor + gloss on top of everything
    this.headGroup.add(visor);

    this.upper.add(this.headGroup);
    this.rig.add(this.upper);

    // ── FX helpers ──
    this.stars = new THREE.Group();
    this.starMeshes = [];
    for (let i = 0; i < 3; i++) {
      const s = this.mesh(GEO.star, mbasic('#FFE066'));
      this.stars.add(s);
      this.starMeshes.push(s);
    }
    this.stars.position.y = 2.35;
    this.stars.visible = false;

    this.root.clear();
    this.root.add(this.shadow, this.ring, this.rig, this.stars, this.bubble);

    this.labelTex?.dispose();
    (this.label.material as THREE.SpriteMaterial).map?.dispose();
    const lb = makeLabel(this.name, this.teamHex);
    this.label = lb.sprite;
    this.labelTex = lb.texture;
    this.root.add(this.label);
    this.built = true;
  }

  private disposeParts(): void {
    for (const m of this.mats) m.dispose();
    for (const m of this.extraMats) m.dispose();
    this.mats = [];
    this.extraMats = [];
    this.labelTex?.dispose();
    const lm = this.label.material as THREE.SpriteMaterial;
    lm.map?.dispose();
    lm.dispose();
  }

  update(identity: { skinId: string; name: string; teamHex: string | null }, s: Char3DState, dt: number): void {
    if (!this.built || identity.skinId !== this.skinId || identity.name !== this.name || (identity.teamHex || '#F4F6FF') !== this.teamHex) {
      this.rebuildIdentity(identity.skinId, identity.name, identity.teamHex);
    }
    const st = s.st;
    const stunned = s.stunned || !!(st & ST_STUN);
    const pose = computePose({
      phase: s.phase,
      move: s.move,
      anim: s.anim,
      animT: s.animT,
      grounded: s.grounded,
      vz: s.vz,
      stunned,
      time: s.time,
    });
    this.legA.rotation.x = -pose.legA;
    this.legB.rotation.x = -pose.legB;
    this.armA.rotation.x = -pose.armA;
    this.armB.rotation.x = -pose.armB;
    this.upper.rotation.x = pose.lean * 0.36;
    this.upper.position.y = 0.7 + pose.bob * 0.5;
    this.upper.scale.set(1 / Math.sqrt(pose.squash), pose.squash, 1 / Math.sqrt(pose.squash));
    this.headGroup.rotation.x = -pose.lean * 0.18;

    this.root.position.set(s.x, 0, s.y);
    this.rig.position.y = s.z;
    this.root.rotation.y = Math.atan2(Math.cos(s.dir), Math.sin(s.dir));

    const zk = Math.max(0.45, 1 - s.z * 0.14);
    this.shadow.scale.setScalar(zk);
    this.shadowMat.opacity = 0.3 * Math.max(0.35, 1 - s.z * 0.2);

    const superOn = !!(st & ST_SUPER) || !!(st & ST_BOOST);
    if (superOn) {
      this.ringMat.color.set(st & ST_SUPER ? '#FFD166' : getSkin(this.skinId).accent);
      this.ring.scale.setScalar(1.06 + 0.06 * Math.sin(s.time * 12));
    } else {
      this.ringMat.color.set(this.teamHex);
      this.ring.scale.setScalar(1);
    }
    this.bubble.visible = !!(st & ST_SHIELD) || !!(st & ST_INVULN);
    if (st & ST_SHIELD) {
      this.bubbleMat.color.set(0x5fd3ff);
      this.bubbleMat.opacity = 0.16 + 0.05 * Math.sin(s.time * 6);
    } else if (st & ST_INVULN) {
      this.bubbleMat.color.set(0xffffff);
      this.bubbleMat.opacity = 0.08 + 0.05 * Math.sin(s.time * 14);
    }
    this.stars.visible = stunned;
    if (stunned) {
      this.stars.rotation.y = s.time * 6;
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        this.starMeshes[i].position.set(Math.cos(a) * 0.28, Math.sin(s.time * 8 + i) * 0.04, Math.sin(a) * 0.28);
        this.starMeshes[i].rotation.y = s.time * 5;
      }
    }
    const f = Math.max(0, Math.min(1, s.flash));
    for (const m of this.mats) m.emissive.setRGB(f * 0.95, f * 0.5, f * 0.45);
    void dt;
  }

  setVisible(v: boolean): void {
    this.root.visible = v;
  }

  dispose(): void {
    this.disposeParts();
    this.shadowMat.dispose();
    this.ringMat.dispose();
    this.bubbleMat.dispose();
    for (const s of this.starMeshes) (s.material as THREE.Material).dispose();
    this.root.removeFromParent();
  }
}

// shared basic material factory used by status stars
const _basicCache = new Map<string, THREE.MeshBasicMaterial>();
function mbasic(color: string): THREE.MeshBasicMaterial {
  let m = _basicCache.get(color);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color) });
    _basicCache.set(color, m);
  }
  return m;
}
