// Three.js world renderer for the 3D modes (Crown Keepers, Skyball, Sky Sprint
// and 3D custom modes). Built entirely from primitives & procedural textures.

import * as THREE from 'three';
import type { MapData, PickupView, ZoneView } from '../../../shared/types';
import { ST_BOOST, ST_INVULN, ST_SHIELD, ST_SLOW, ST_STUN, ST_SUPER } from '../../../shared/types';
import { getTheme, type ThemeDef } from '../../../shared/themes';
import { Character3D, type Char3DState } from './character3d';
import { drawPickupGlyph } from './renderer2d';
import type { RFPlayer, RFFrame, Renderer } from './types';
import { fxText, currentLangIsAr } from './types';

const TEAM = ['#2BE3A4', '#FF5D73'];
const FONT = '"Rubik Variable", "Rubik", "Segoe UI", system-ui, sans-serif';

// ─── shared caches ──────────────────────────────────────────────────────────

const matCache = new Map<string, THREE.MeshLambertMaterial>();
function mlam(color: string, emissive?: string, emissiveIntensity = 0.4, doubleSide = false): THREE.MeshLambertMaterial {
  const key = `${color}|${emissive || ''}|${emissiveIntensity}|${doubleSide ? 1 : 0}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color: new THREE.Color(color) });
    if (emissive) {
      m.emissive = new THREE.Color(emissive);
      m.emissiveIntensity = emissiveIntensity;
    }
    if (doubleSide) m.side = THREE.DoubleSide;
    matCache.set(key, m);
  }
  return m;
}

const basicCache = new Map<string, THREE.MeshBasicMaterial>();
function mbasic(color: string, opacity = 1, doubleSide = false): THREE.MeshBasicMaterial {
  const key = `${color}|${opacity}|${doubleSide ? 1 : 0}`;
  let m = basicCache.get(key);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color), transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });
    if (doubleSide) m.side = THREE.DoubleSide;
    basicCache.set(key, m);
  }
  return m;
}

const geoCache = new Map<string, THREE.BufferGeometry>();
function G(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g;
}

const glowTexCache = new Map<string, THREE.CanvasTexture>();
function glowTexture(color: string): THREE.CanvasTexture {
  let t = glowTexCache.get(color);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const col = new THREE.Color(color);
  const rr = Math.round(col.r * 255);
  const gg = Math.round(col.g * 255);
  const bb = Math.round(col.b * 255);
  const grad = x.createRadialGradient(64, 64, 2, 64, 64, 64);
  grad.addColorStop(0, `rgba(${rr},${gg},${bb},0.95)`);
  grad.addColorStop(0.35, `rgba(${rr},${gg},${bb},0.5)`);
  grad.addColorStop(1, `rgba(${rr},${gg},${bb},0)`);
  x.fillStyle = grad;
  x.fillRect(0, 0, 128, 128);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  glowTexCache.set(color, t);
  return t;
}

const spriteMatCache = new Map<string, THREE.SpriteMaterial>();
function glowSprite(color: string, scale = 2): THREE.Sprite {
  let m = spriteMatCache.get(color);
  if (!m) {
    m = new THREE.SpriteMaterial({ map: glowTexture(color), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    spriteMatCache.set(color, m);
  }
  const s = new THREE.Sprite(m);
  s.scale.set(scale, scale, 1);
  return s;
}

const SHARED = {
  sphere: new THREE.SphereGeometry(1, 16, 12),
  sphereLow: new THREE.SphereGeometry(1, 8, 6),
  box: new THREE.BoxGeometry(1, 1, 1),
  octa: new THREE.OctahedronGeometry(1, 0),
  dodeca: new THREE.DodecahedronGeometry(1, 0),
  cone: new THREE.ConeGeometry(1, 1, 8),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 12),
  circle: new THREE.CircleGeometry(1, 36),
  torus: new THREE.TorusGeometry(1, 0.07, 8, 36),
  torusThin: new THREE.TorusGeometry(1, 0.035, 6, 28),
  coin: new THREE.CylinderGeometry(0.34, 0.34, 0.09, 22),
  plane: new THREE.PlaneGeometry(1, 1),
};

// ─── procedural textures ────────────────────────────────────────────────────

function srgbTex(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function makeFloorTexture(theme: ThemeDef): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d')!;
  const s = 64; // 4x4 tiles
  for (let ty = 0; ty < 4; ty++) {
    for (let tx = 0; tx < 4; tx++) {
      x.fillStyle = (tx + ty) % 2 === 0 ? theme.floorA : theme.floorB;
      x.fillRect(tx * s, ty * s, s, s);
      const r = Math.abs(Math.sin((tx + 1) * 12.9898 + (ty + 3) * 78.233)) % 1;
      if (theme.pattern === 'snow' && r > 0.5) {
        x.fillStyle = 'rgba(255,255,255,0.45)';
        x.beginPath();
        x.ellipse(tx * s + 18 + r * 24, ty * s + 22 + ((r * 7) % 1) * 22, 11, 6, 0, 0, Math.PI * 2);
        x.fill();
      } else if (theme.pattern === 'grass' && r > 0.55) {
        x.strokeStyle = theme.id === 'volcano' ? 'rgba(0,0,0,0.25)' : 'rgba(18,70,40,0.35)';
        x.lineWidth = 3;
        const gx = tx * s + 14 + r * 34;
        const gy = ty * s + 20 + ((r * 9) % 1) * 28;
        x.beginPath();
        x.moveTo(gx - 6, gy - 7);
        x.lineTo(gx, gy);
        x.lineTo(gx + 7, gy - 9);
        x.stroke();
      } else if (theme.pattern === 'crack' && r > 0.62) {
        x.strokeStyle = 'rgba(255,122,61,0.5)';
        x.lineWidth = 3.5;
        x.beginPath();
        x.moveTo(tx * s + 8, ty * s + 14);
        x.lineTo(tx * s + 30, ty * s + 34);
        x.lineTo(tx * s + 48, ty * s + 28);
        x.lineTo(tx * s + 58, ty * s + 50);
        x.stroke();
      } else if (theme.pattern === 'stone' && r > 0.4) {
        x.strokeStyle = 'rgba(80,60,40,0.32)';
        x.lineWidth = 3;
        x.beginPath();
        x.moveTo(tx * s + 4, ty * s + 32);
        x.lineTo(tx * s + 60, ty * s + 32);
        x.stroke();
        if (r > 0.7) {
          x.beginPath();
          x.moveTo(tx * s + 32, ty * s + 2);
          x.lineTo(tx * s + 32, ty * s + 32);
          x.stroke();
        }
      } else if (theme.pattern === 'tile' && r > 0.78) {
        x.fillStyle = `rgba(255,255,255,0.12)`;
        x.beginPath();
        x.moveTo(tx * s + 32, ty * s + 20);
        x.lineTo(tx * s + 44, ty * s + 32);
        x.lineTo(tx * s + 32, ty * s + 44);
        x.lineTo(tx * s + 20, ty * s + 32);
        x.closePath();
        x.fill();
      }
    }
  }
  // grid / seams
  x.lineWidth = 2;
  if (theme.pattern === 'grid' || theme.pattern === 'tile') {
    x.strokeStyle = theme.pattern === 'grid' ? 'rgba(120,150,255,0.3)' : 'rgba(255,255,255,0.08)';
    for (let i = 0; i <= 4; i++) {
      x.beginPath();
      x.moveTo(i * s, 0);
      x.lineTo(i * s, 256);
      x.moveTo(0, i * s);
      x.lineTo(256, i * s);
      x.stroke();
    }
    if (theme.pattern === 'grid') {
      x.fillStyle = 'rgba(77,195,255,0.42)';
      for (let i = 0; i <= 4; i++) {
        for (let j = 0; j <= 4; j++) {
          x.beginPath();
          x.arc(i * s, j * s, 3, 0, Math.PI * 2);
          x.fill();
        }
      }
    }
  } else {
    x.strokeStyle = 'rgba(0,0,0,0.08)';
    for (let i = 0; i <= 4; i++) {
      x.beginPath();
      x.moveTo(i * s, 0);
      x.lineTo(i * s, 256);
      x.moveTo(0, i * s);
      x.lineTo(256, i * s);
      x.stroke();
    }
  }
  const t = srgbTex(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  return t;
}

function makeCheckerTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 32;
  const x = c.getContext('2d')!;
  const s = 16;
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 2; j++) {
      x.fillStyle = (i + j) % 2 === 0 ? '#FFFFFF' : '#161A33';
      x.fillRect(i * s, j * s, s, s);
    }
  }
  return srgbTex(c);
}

function makeGridNetTexture(color = '#FFFFFF'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  x.clearRect(0, 0, 128, 128);
  x.strokeStyle = color;
  x.lineWidth = 3;
  for (let i = 0; i <= 8; i++) {
    x.globalAlpha = 0.55;
    x.beginPath();
    x.moveTo(i * 16, 0);
    x.lineTo(i * 16, 128);
    x.stroke();
    x.beginPath();
    x.moveTo(0, i * 16);
    x.lineTo(128, i * 16);
    x.stroke();
  }
  return srgbTex(c);
}

function makeBallTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const x = c.getContext('2d')!;
  x.fillStyle = '#F4F7FF';
  x.fillRect(0, 0, 256, 128);
  // bands & panels
  x.fillStyle = '#2B6BE6';
  x.fillRect(0, 0, 256, 14);
  x.fillStyle = '#FF5D73';
  for (let i = 0; i < 6; i++) {
    const px = 14 + i * 42;
    x.beginPath();
    x.moveTo(px, 62);
    x.lineTo(px + 22, 44);
    x.lineTo(px + 44, 62);
    x.lineTo(px + 22, 82);
    x.closePath();
    x.fill();
  }
  x.fillStyle = '#4DC3FF';
  for (let i = 0; i < 12; i++) {
    x.beginPath();
    x.arc(i * 24 + 8, 108, 7, 0, Math.PI * 2);
    x.fill();
  }
  return srgbTex(c);
}

// ─── renderer ───────────────────────────────────────────────────────────────

interface PadAnim {
  obj: THREE.Object3D;
  kind: string;
  baseY: number;
  phase: number;
}

interface BurstParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  max: number;
  grav: number;
  size: number;
}

interface BurstRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  max: number;
  r0: number;
  r1: number;
}

interface ZoneObj {
  disc: THREE.Mesh;
  discMat: THREE.MeshBasicMaterial;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  arc: THREE.Mesh | null;
  arcMat: THREE.MeshBasicMaterial;
  arcP: number;
  key: string;
  r: number;
}

const SKY_VERT = `varying vec3 vWorld; void main(){ vWorld = (modelMatrix * vec4(position,1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const SKY_FRAG = `uniform vec3 topColor; uniform vec3 bottomColor; uniform float offset; varying vec3 vWorld;
void main(){ float h = normalize(vWorld).y; float t = clamp((h + offset) / (1.0 + offset), 0.0, 1.0); gl_FragColor = vec4(mix(bottomColor, topColor, pow(t, 0.8)), 1.0); }`;

export class Renderer3D implements Renderer {
  private host: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private skyMat: THREE.ShaderMaterial;
  private W = 0;
  private H = 0;
  private dpr = 1;
  private map: MapData | null = null;
  private mapVersion = -1;
  private theme: ThemeDef = getTheme('temple');
  private mapGroup: THREE.Group | null = null;
  private modeGroup = new THREE.Group();
  private padAnims: PadAnim[] = [];
  private checkpointGlow: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
  private chars = new Map<string, Character3D>();
  private anims = new Map<string, { phase: number; lastX: number; lastY: number; anim: number; animT: number; flash: number; speed: number }>();
  private pickups = new Map<string, THREE.Object3D>();
  private bolts = new Map<string, { obj: THREE.Object3D; mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }>();
  private burstParts: BurstParticle[] = [];
  private burstRings: BurstRing[] = [];
  private zones = new Map<string, ZoneObj>();
  private crown: THREE.Group | null = null;
  private ball: THREE.Mesh | null = null;
  private ballGlow: THREE.Sprite | null = null;
  private time = 0;
  private shake = 0;
  private camPos = new THREE.Vector3(0, 22, 30);
  private camLook = new THREE.Vector3();
  private orbit = 0.6;
  private camInit = false;
  private disposed = false;
  private tmpColor = new THREE.Color();

  constructor(host: HTMLElement) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', alpha: false });
    this.renderer.setPixelRatio(1);
    this.renderer.domElement.className = 'game-canvas-3d';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.touchAction = 'none';
    host.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(58, 1, 0.1, 600);
    this.camera.position.copy(this.camPos);
    this.scene.fog = new THREE.Fog(0x101030, 70, 260);
    const hemi = new THREE.HemisphereLight(0xffffff, 0x3a3f6b, 1.15);
    this.scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xffffff, 1.35);
    dir.position.set(16, 30, 12);
    this.scene.add(dir);
    const fill = new THREE.DirectionalLight(0x9fb4ff, 0.35);
    fill.position.set(-14, 12, -18);
    this.scene.add(fill);
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        topColor: { value: new THREE.Color('#0b1b3a') },
        bottomColor: { value: new THREE.Color('#4a6fa5') },
        offset: { value: 0.15 },
      },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(280, 24, 16), this.skyMat);
    sky.renderOrder = -10;
    this.scene.add(sky);
    this.scene.add(this.modeGroup);
  }

  dispose(): void {
    this.disposed = true;
    try {
      this.clearMap();
      for (const c of this.chars.values()) c.dispose();
      this.chars.clear();
      this.renderer.dispose();
      this.renderer.domElement.remove();
    } catch {
      /* ignore */
    }
  }

  // ─── map building ─────────────────────────────────────────────────────────

  private clearMap(): void {
    if (this.mapGroup) {
      this.scene.remove(this.mapGroup);
      this.mapGroup.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry && m.geometry.userData.unique) m.geometry.dispose();
        const mat = (m as any).material;
        if (mat && mat.userData?.unique) {
          (Array.isArray(mat) ? mat : [mat]).forEach((mm: any) => {
            if (mm.map && mm.map.userData?.unique) mm.map.dispose();
            mm.dispose();
          });
        }
      });
      this.mapGroup = null;
    }
    this.padAnims = [];
    this.checkpointGlow = [];
  }

  private buildMap(map: MapData): void {
    this.clearMap();
    const theme = getTheme(map.theme);
    this.theme = theme;
    this.skyMat.uniforms.topColor.value.set(theme.skyTop);
    this.skyMat.uniforms.bottomColor.value.set(theme.skyBottom);
    (this.scene.fog as THREE.Fog).color.set(theme.fog);
    (this.scene.fog as THREE.Fog).near = 80;
    (this.scene.fog as THREE.Fog).far = map.theme === 'race' ? 240 : 250;
    this.renderer.setClearColor(new THREE.Color(theme.skyBottom), 1);

    const g = new THREE.Group();
    const tile = map.tile;
    const cols = map.cols;
    const rows = map.rows;
    const wallH = theme.wallHeight || 2.4;
    const wallAt = (cx: number, cy: number) => (cx < 0 || cy < 0 || cx >= cols || cy >= rows ? 1 : map.walls[cy * cols + cx]);

    if (theme.id === 'race') {
      // floating neon track: instanced floor tiles + glowing rails
      const floorCells: [number, number][] = [];
      for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) if (map.walls[cy * cols + cx] === 0) floorCells.push([cx, cy]);
      const tileGeo = new THREE.BoxGeometry(tile * 0.96, 0.26, tile * 0.96);
      const tileMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
      const tiles = new THREE.InstancedMesh(tileGeo, tileMat, floorCells.length);
      const dummy = new THREE.Object3D();
      floorCells.forEach(([cx, cy], i) => {
        dummy.position.set((cx + 0.5) * tile, -0.14, (cy + 0.5) * tile);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        tiles.setMatrixAt(i, dummy.matrix);
        this.tmpColor.set((cx + cy) % 2 === 0 ? theme.floorA : theme.floorB);
        tiles.setColorAt(i, this.tmpColor);
      });
      tiles.instanceMatrix.needsUpdate = true;
      if (tiles.instanceColor) tiles.instanceColor.needsUpdate = true;
      g.add(tiles);
      // rails along edges next to walls / borders
      const railMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#4DC3FF') });
      const railMat2 = new THREE.MeshBasicMaterial({ color: new THREE.Color('#FF4FD8') });
      const railsX: THREE.Matrix4[] = [];
      const railsZ: THREE.Matrix4[] = [];
      const d2 = new THREE.Object3D();
      for (const [cx, cy] of floorCells) {
        // right / left edges
        if (wallAt(cx + 1, cy) !== 0) {
          d2.position.set((cx + 1) * tile - 0.07, 0.12, (cy + 0.5) * tile);
          d2.rotation.set(0, 0, 0);
          d2.scale.set(0.14, 0.2, tile * 0.98);
          d2.updateMatrix();
          railsX.push(d2.matrix.clone());
        }
        if (wallAt(cx - 1, cy) !== 0) {
          d2.position.set(cx * tile + 0.07, 0.12, (cy + 0.5) * tile);
          d2.rotation.set(0, 0, 0);
          d2.scale.set(0.14, 0.2, tile * 0.98);
          d2.updateMatrix();
          railsX.push(d2.matrix.clone());
        }
        if (wallAt(cx, cy + 1) !== 0) {
          d2.position.set((cx + 0.5) * tile, 0.12, (cy + 1) * tile - 0.07);
          d2.rotation.set(0, 0, 0);
          d2.scale.set(tile * 0.98, 0.2, 0.14);
          d2.updateMatrix();
          railsZ.push(d2.matrix.clone());
        }
        if (wallAt(cx, cy - 1) !== 0) {
          d2.position.set((cx + 0.5) * tile, 0.12, cy * tile + 0.07);
          d2.rotation.set(0, 0, 0);
          d2.scale.set(tile * 0.98, 0.2, 0.14);
          d2.updateMatrix();
          railsZ.push(d2.matrix.clone());
        }
      }
      const boxGeo = new THREE.BoxGeometry(1, 1, 1);
      for (const [mats, mat] of [
        [railsX, railMat],
        [railsZ, railMat2],
      ] as [THREE.Matrix4[], THREE.MeshBasicMaterial][]) {
        if (!mats.length) continue;
        const im = new THREE.InstancedMesh(boxGeo, mat, mats.length);
        mats.forEach((m, i) => im.setMatrixAt(i, m));
        im.instanceMatrix.needsUpdate = true;
        g.add(im);
      }
      // checkpoint gates + start line
      const cps = (map.meta.checkpoints as { x: number; y: number }[]) || [];
      const n = cps.length;
      for (let i = 0; i < n; i++) {
        const c = cps[i];
        const prev = cps[(i - 1 + n) % n];
        const next = cps[(i + 1) % n];
        let tx = next.x - prev.x;
        let ty = next.y - prev.y;
        const tl = Math.hypot(tx, ty) || 1;
        tx /= tl;
        ty /= tl;
        const px = -ty;
        const py = tx;
        const half = 4.35;
        const col = i === 0 ? '#FF4FD8' : i % 2 === 0 ? '#FFC857' : '#4DC3FF';
        const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(col) });
        const grp = new THREE.Group();
        const postGeo = new THREE.CylinderGeometry(0.13, 0.13, 4.6, 8);
        for (const s of [-1, 1]) {
          const post = new THREE.Mesh(postGeo, mat);
          post.position.set(c.x + px * half * s, 2.3, c.y + py * half * s);
          grp.add(post);
          const orb = new THREE.Mesh(SHARED.sphere, mat);
          orb.scale.setScalar(0.24);
          orb.position.set(c.x + px * half * s, 4.75, c.y + py * half * s);
          grp.add(orb);
          this.checkpointGlow.push({ mesh: orb, mat });
        }
        const beam = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
        beam.scale.set(half * 2, 0.14, 0.14);
        beam.position.set(c.x, 4.55, c.y);
        beam.rotation.y = Math.atan2(-py, px);
        grp.add(beam);
        g.add(grp);
        // chevron arrows on the track pointing forward
        const arrowMat = mbasic(col, 0.85);
        for (let k = 0; k < 2; k++) {
          const a1 = new THREE.Mesh(SHARED.box, arrowMat);
          a1.scale.set(1.1, 0.04, 0.18);
          const along = -1.2 - k * 0.75;
          a1.position.set(c.x + tx * along + px * 1.1, 0.035, c.y + ty * along + py * 1.1);
          a1.rotation.y = Math.atan2(-ty, tx) + 0.6;
          grp.add(a1);
          const a2 = a1.clone();
          a2.position.set(c.x + tx * along - px * 1.1, 0.035, c.y + ty * along - py * 1.1);
          a2.rotation.y = Math.atan2(-ty, tx) - 0.6;
          grp.add(a2);
        }
        if (i === 0) {
          // checkered start line
          const checkTex = makeCheckerTexture();
          checkTex.userData.unique = true;
          const checkMat = new THREE.MeshBasicMaterial({ map: checkTex, transparent: true });
          checkMat.userData = { unique: true };
          const line = new THREE.Mesh(new THREE.PlaneGeometry(tile * 4.1, tile * 0.7), checkMat);
          line.geometry.rotateX(-Math.PI / 2);
          line.position.set(c.x, 0.03, c.y);
          line.rotation.y = Math.atan2(-py, px);
          grp.add(line);
        }
      }
    } else {
      // standard arena floor
      const floorTex = makeFloorTexture(theme);
      floorTex.userData.unique = true;
      floorTex.repeat.set(map.w / (tile * 4), map.h / (tile * 4));
      const floorGeo = new THREE.PlaneGeometry(map.w, map.h);
      floorGeo.rotateX(-Math.PI / 2);
      const floorMat = new THREE.MeshLambertMaterial({ map: floorTex });
      floorMat.userData = { unique: true };
      const floor = new THREE.Mesh(floorGeo, floorMat);
      floor.position.set(map.w / 2, 0, map.h / 2);
      g.add(floor);

      if (theme.id === 'sky') {
        // stadium markings
        const white = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.82 });
        const cx = map.w / 2;
        const cy = map.h / 2;
        const addStrip = (x: number, z: number, lx: number, lz: number) => {
          const m = new THREE.Mesh(SHARED.box, white);
          m.scale.set(lx, 0.03, lz);
          m.position.set(x, 0.03, z);
          g.add(m);
        };
        addStrip(cx, cy, 0.24, map.h - tile * 2);
        const circle = new THREE.Mesh(SHARED.torusThin, white);
        circle.scale.set(5.2, 5.2, 5.2);
        circle.rotation.x = Math.PI / 2;
        circle.position.set(cx, 0.05, cy);
        g.add(circle);
        const spot = new THREE.Mesh(SHARED.circle, white);
        spot.scale.set(0.45, 0.45, 1);
        spot.rotation.x = -Math.PI / 2;
        spot.position.set(cx, 0.045, cy);
        g.add(spot);
        // goal boxes
        const gHalf = 4.4;
        const boxX = 13;
        for (const side of [-1, 1]) {
          const gx = side > 0 ? map.w - 3.0 : 3.0;
          const inward = side > 0 ? -1 : 1;
          addStrip(gx + inward * boxX * 0.5, cy, boxX, 0.22);
          addStrip(gx + inward * boxX, cy + gHalf + 1.6, 0.2, (gHalf + 1.6) * 2);
          addStrip(gx + inward * 2.2, cy + gHalf + 1.6, 4.4, 0.2);
          addStrip(gx + inward * 2.2, cy - gHalf - 1.6, 4.4, 0.2);
        }
        // goals
        const goals = (map.meta.goals as { team: number; side: 'left' | 'right'; x: number; y: number; half: number }[]) || [];
        const netTex = makeGridNetTexture('#FFFFFF');
        netTex.wrapS = netTex.wrapT = THREE.RepeatWrapping;
        netTex.repeat.set(4, 2);
        netTex.userData.unique = true;
        for (const goal of goals) {
          const side = goal.side === 'right' ? 1 : -1;
          const teamCol = goal.team === 1 ? TEAM[1] : TEAM[0];
          const grp = new THREE.Group();
          const postMat = new THREE.MeshLambertMaterial({ color: 0xf4f7ff });
          const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(teamCol) });
          for (const s of [-1, 1]) {
            const post = new THREE.Mesh(SHARED.cyl, postMat);
            post.scale.set(0.14, 3.5, 0.14);
            post.position.set(goal.x, 1.75, goal.y + s * goal.half);
            grp.add(post);
            const cap = new THREE.Mesh(SHARED.sphere, glowMat);
            cap.scale.setScalar(0.24);
            cap.position.set(goal.x, 3.62, goal.y + s * goal.half);
            grp.add(cap);
          }
          const bar = new THREE.Mesh(SHARED.box, postMat);
          bar.scale.set(0.16, 0.16, goal.half * 2);
          bar.position.set(goal.x, 3.5, goal.y);
          grp.add(bar);
          // net
          const netMat = new THREE.MeshBasicMaterial({ map: netTex, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
          const net = new THREE.Mesh(new THREE.PlaneGeometry(goal.half * 2, 3.5), netMat);
          net.position.set(goal.x + side * 1.9, 1.75, goal.y);
          net.rotation.y = Math.PI / 2;
          grp.add(net);
          const netSideMat = new THREE.MeshBasicMaterial({ map: netTex, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false });
          for (const s of [-1, 1]) {
            const ns = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 3.5), netSideMat);
            ns.position.set(goal.x + side * 0.95, 1.75, goal.y + s * goal.half);
            ns.rotation.y = 0;
            grp.add(ns);
          }
          // team coloured goal arc on the pitch
          const arcMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(teamCol), transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
          const arcGeo = new THREE.RingGeometry(goal.half + 0.5, goal.half + 0.85, 40, 1, side > 0 ? Math.PI / 2 : -Math.PI / 2, Math.PI);
          arcGeo.rotateX(-Math.PI / 2);
          const arc = new THREE.Mesh(arcGeo, arcMat);
          arc.position.set(goal.x + side * 2.6, 0.04, goal.y);
          grp.add(arc);
          g.add(grp);
        }
      }

      // walls (instanced blocks + top caps)
      if (!theme.invisibleWalls) {
        const cells: [number, number][] = [];
        for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) if (map.walls[cy * cols + cx] === 1) cells.push([cx, cy]);
        if (cells.length) {
          const wallGeo = new THREE.BoxGeometry(tile * 0.985, wallH, tile * 0.985);
          const wallMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
          const walls = new THREE.InstancedMesh(wallGeo, wallMat, cells.length);
          const capGeo = new THREE.BoxGeometry(tile * 0.88, 0.16, tile * 0.88);
          const capMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
          const caps = new THREE.InstancedMesh(capGeo, capMat, cells.length);
          const dummy = new THREE.Object3D();
          const sideBase = new THREE.Color(theme.wallSide);
          const topBase = new THREE.Color(theme.wallTop);
          cells.forEach(([cx, cy], i) => {
            dummy.position.set((cx + 0.5) * tile, wallH / 2, (cy + 0.5) * tile);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            walls.setMatrixAt(i, dummy.matrix);
            const r = Math.abs(Math.sin(cx * 12.9898 + cy * 78.233)) % 1;
            const side = sideBase.clone().offsetHSL(0, 0, (r - 0.5) * 0.05);
            walls.setColorAt(i, side);
            dummy.position.y = wallH + 0.07;
            dummy.updateMatrix();
            caps.setMatrixAt(i, dummy.matrix);
            const top = topBase.clone().offsetHSL(0, 0, (r - 0.5) * 0.06);
            caps.setColorAt(i, top);
          });
          walls.instanceMatrix.needsUpdate = true;
          caps.instanceMatrix.needsUpdate = true;
          if (walls.instanceColor) walls.instanceColor.needsUpdate = true;
          if (caps.instanceColor) caps.instanceColor.needsUpdate = true;
          g.add(walls, caps);

          // decor on top of a subset of walls
          this.addWallDecor(g, map, cells, wallH);
        }
      }
    }

    this.addPads(g, map);
    this.mapGroup = g;
    this.scene.add(g);
  }

  private addWallDecor(g: THREE.Group, map: MapData, cells: [number, number][], wallH: number): void {
    const theme = this.theme;
    if (theme.decor === 'none') return;
    const tile = map.tile;
    const picked: { x: number; z: number; r: number }[] = [];
    for (const [cx, cy] of cells) {
      const border = cx === 0 || cy === 0 || cx === map.cols - 1 || cy === map.rows - 1;
      const r = Math.abs(Math.sin(cx * 12.9898 + cy * 78.233)) % 1;
      const rare = theme.decor === 'pillars' || theme.decor === 'crystals';
      const thr = border ? (rare ? 0.72 : 0.58) : rare ? 0.88 : 0.74;
      if (r < thr) continue;
      picked.push({ x: (cx + 0.5) * tile, z: (cy + 0.5) * tile, r });
    }
    if (!picked.length) return;
    const d = new THREE.Object3D();
    if (theme.decor === 'trees') {
      const snow = theme.id === 'snow';
      const trunkMat = mlam('#6B4A36');
      const coneMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
      const cones = new THREE.InstancedMesh(SHARED.cone, coneMat, picked.length * 2);
      const trunks = new THREE.InstancedMesh(SHARED.cyl, trunkMat, picked.length);
      let ci = 0;
      picked.forEach((p, i) => {
        const s = 0.85 + p.r * 0.5;
        d.position.set(p.x, wallH + 0.22, p.z);
        d.rotation.set(0, p.r * 6, 0);
        d.scale.set(0.15 * s, 0.5, 0.15 * s);
        d.updateMatrix();
        trunks.setMatrixAt(i, d.matrix);
        // lower cone
        d.position.set(p.x, wallH + 0.68 * s + 0.15, p.z);
        d.scale.set(0.95 * s, 1.35 * s, 0.95 * s);
        d.updateMatrix();
        cones.setMatrixAt(ci, d.matrix);
        cones.setColorAt(ci, new THREE.Color(snow ? '#3F86C4' : '#2E9B60'));
        ci++;
        // upper cone
        d.position.set(p.x, wallH + 1.32 * s + 0.15, p.z);
        d.scale.set(0.66 * s, 1.05 * s, 0.66 * s);
        d.updateMatrix();
        cones.setMatrixAt(ci, d.matrix);
        cones.setColorAt(ci, new THREE.Color(snow ? '#EAF6FF' : '#3FB673'));
        ci++;
      });
      cones.instanceMatrix.needsUpdate = true;
      trunks.instanceMatrix.needsUpdate = true;
      if (cones.instanceColor) cones.instanceColor.needsUpdate = true;
      g.add(trunks, cones);
    } else if (theme.decor === 'crystals') {
      const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
      const im = new THREE.InstancedMesh(SHARED.octa, mat, picked.length);
      picked.forEach((p, i) => {
        const s = 0.35 + p.r * 0.4;
        d.position.set(p.x, wallH + 0.45 + s * 0.4, p.z);
        d.rotation.set(0.15, p.r * 6, 0.1);
        d.scale.set(s, s * 1.7, s);
        d.updateMatrix();
        im.setMatrixAt(i, d.matrix);
        im.setColorAt(i, new THREE.Color(i % 2 === 0 ? theme.accent : theme.accent2));
      });
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      g.add(im);
    } else if (theme.decor === 'rocks') {
      const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
      const im = new THREE.InstancedMesh(SHARED.dodeca, mat, picked.length);
      picked.forEach((p, i) => {
        const s = 0.4 + p.r * 0.35;
        d.position.set(p.x, wallH + 0.18, p.z);
        d.rotation.set(p.r * 2, p.r * 6, p.r);
        d.scale.set(s * 1.2, s * 0.75, s * 1.1);
        d.updateMatrix();
        im.setMatrixAt(i, d.matrix);
        im.setColorAt(i, new THREE.Color(theme.wallTop).offsetHSL(0, 0, 0.08));
      });
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      g.add(im);
    } else if (theme.decor === 'pillars') {
      const colMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
      const orbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.2, 10, 8), mbasic(theme.accent), picked.length);
      const cols = new THREE.InstancedMesh(SHARED.cyl, colMat, picked.length);
      picked.forEach((p, i) => {
        d.position.set(p.x, wallH + 0.4, p.z);
        d.rotation.set(0, p.r * 5, 0);
        d.scale.set(0.22, 0.8, 0.22);
        d.updateMatrix();
        cols.setMatrixAt(i, d.matrix);
        cols.setColorAt(i, new THREE.Color(theme.id === 'temple' ? '#D9CFFF' : '#C9B391'));
        d.position.set(p.x, wallH + 0.95, p.z);
        d.scale.setScalar(1);
        d.updateMatrix();
        orbs.setMatrixAt(i, d.matrix);
      });
      cols.instanceMatrix.needsUpdate = true;
      orbs.instanceMatrix.needsUpdate = true;
      if (cols.instanceColor) cols.instanceColor.needsUpdate = true;
      g.add(cols, orbs);
    } else if (theme.decor === 'neon') {
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(theme.accent) });
      const mat2 = new THREE.MeshBasicMaterial({ color: new THREE.Color(theme.accent2) });
      const im = new THREE.InstancedMesh(SHARED.octa, mat, picked.length);
      const im2 = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 0.7, 0.14), mat2, picked.length);
      picked.forEach((p, i) => {
        d.position.set(p.x, wallH + 0.55, p.z);
        d.rotation.set(0, p.r * 3, 0);
        d.scale.set(0.24, 0.36, 0.24);
        d.updateMatrix();
        im.setMatrixAt(i, d.matrix);
        d.position.set(p.x + 0.28, wallH + 0.38, p.z + 0.28);
        d.rotation.set(0, 0, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        im2.setMatrixAt(i, d.matrix);
      });
      im.instanceMatrix.needsUpdate = true;
      im2.instanceMatrix.needsUpdate = true;
      g.add(im, im2);
    }
  }

  private addPads(g: THREE.Group, map: MapData): void {
    const theme = this.theme;
    for (const it of map.interactives) {
      const grp = new THREE.Group();
      grp.position.set(it.x, 0, it.y);
      const r = it.r;
      if (it.type === 'boost') {
        const dir = it.dir ?? 0;
        const base = new THREE.Mesh(SHARED.circle, mbasic(theme.accent2, 0.28));
        base.rotation.x = -Math.PI / 2;
        base.scale.set(r, r, 1);
        base.position.y = 0.04;
        const ring = new THREE.Mesh(SHARED.torusThin, mbasic(theme.accent2, 0.95));
        ring.rotation.x = Math.PI / 2;
        ring.scale.set(r, r, r * 2.2);
        ring.position.y = 0.06;
        grp.add(base, ring);
        // chevrons
        const chevMat = mbasic('#C6F4FF', 0.95);
        const dx = Math.cos(dir);
        const dz = Math.sin(dir);
        for (let k = 0; k < 2; k++) {
          const cg = new THREE.Group();
          const a = new THREE.Mesh(SHARED.box, chevMat);
          a.scale.set(r * 0.7, 0.05, 0.13);
          a.position.set(0.16 * r, 0, 0);
          a.rotation.y = 0.66;
          const b = new THREE.Mesh(SHARED.box, chevMat);
          b.scale.set(r * 0.7, 0.05, 0.13);
          b.position.set(0.16 * r, 0, 0);
          b.rotation.y = -0.66;
          cg.add(a, b);
          cg.position.set(dx * r * (k === 0 ? -0.15 : 0.35), 0.08, dz * r * (k === 0 ? -0.15 : 0.35));
          cg.rotation.y = Math.atan2(-dz, dx);
          grp.add(cg);
        }
        this.padAnims.push({ obj: grp, kind: 'boost', baseY: 0, phase: it.x + it.y });
      } else if (it.type === 'jumppad') {
        const base = new THREE.Mesh(SHARED.circle, mbasic(theme.accent, 0.42));
        base.rotation.x = -Math.PI / 2;
        base.scale.set(r, r, 1);
        base.position.y = 0.04;
        const ring = new THREE.Mesh(SHARED.torus, mbasic(theme.accent, 0.95));
        ring.rotation.x = Math.PI / 2;
        ring.scale.set(r, r, 2);
        ring.position.y = 0.07;
        const arrow = new THREE.Mesh(SHARED.cone, mbasic(theme.light, 0.95));
        arrow.scale.set(r * 0.55, r * 0.85, r * 0.55);
        arrow.position.y = r * 0.55;
        arrow.rotation.y = -(it.dir ?? 0) + Math.PI / 2;
        grp.add(base, ring, arrow);
        this.padAnims.push({ obj: arrow, kind: 'jump', baseY: arrow.position.y, phase: it.x * 1.3 + it.y });
      } else if (it.type === 'tp') {
        const base = new THREE.Mesh(SHARED.circle, mbasic('#8B7CFF', 0.35));
        base.rotation.x = -Math.PI / 2;
        base.scale.set(r, r, 1);
        base.position.y = 0.04;
        const ring = new THREE.Mesh(SHARED.torus, mbasic('#B9AEFF', 0.95));
        ring.rotation.x = Math.PI / 2;
        ring.scale.set(r, r, 1.6);
        ring.position.y = 0.07;
        const swirl = new THREE.Mesh(SHARED.torus, mbasic('#F1EEFF', 0.9));
        swirl.rotation.x = Math.PI / 2;
        swirl.scale.set(r * 0.55, r * 0.55, 2.5);
        swirl.position.y = 0.35;
        grp.add(base, ring, swirl);
        this.padAnims.push({ obj: swirl, kind: 'tp', baseY: 0.35, phase: it.x + it.y });
      } else if (it.type === 'heal') {
        const base = new THREE.Mesh(SHARED.circle, mbasic('#2BE3A4', 0.3));
        base.rotation.x = -Math.PI / 2;
        base.scale.set(r, r, 1);
        base.position.y = 0.04;
        const ring = new THREE.Mesh(SHARED.torusThin, mbasic('#7CFFD2', 0.9));
        ring.rotation.x = Math.PI / 2;
        ring.scale.set(r, r, 2);
        ring.position.y = 0.06;
        const c1 = new THREE.Mesh(SHARED.box, mbasic('#D8FFF2', 0.95));
        c1.scale.set(r * 0.32, 0.08, r * 0.95);
        c1.position.y = 0.09;
        const c2 = c1.clone();
        c2.scale.set(r * 0.95, 0.08, r * 0.32);
        grp.add(base, ring, c1, c2);
        this.padAnims.push({ obj: grp, kind: 'heal', baseY: 0, phase: it.x + it.y });
      }
      g.add(grp);
    }
  }

  // ─── per-pickup meshes ────────────────────────────────────────────────────

  private buildPickup(pk: PickupView): THREE.Object3D {
    const grp = new THREE.Group();
    const addGlow = (color: string, size: number, y = 0.2) => {
      const s = glowSprite(color, size);
      s.position.y = y;
      grp.add(s);
    };
    if (pk.k === 'crate') {
      const box = new THREE.Mesh(SHARED.box, mlam('#3D4B7C', '#1A2242', 0.35));
      box.scale.set(0.78, 0.62, 0.78);
      box.position.y = 0.32;
      const strap1 = new THREE.Mesh(SHARED.box, mbasic('#FFD166'));
      strap1.scale.set(0.84, 0.1, 0.16);
      strap1.position.y = 0.33;
      const strap2 = new THREE.Mesh(SHARED.box, mbasic('#FFD166'));
      strap2.scale.set(0.16, 0.1, 0.84);
      strap2.position.y = 0.34;
      grp.add(box, strap1, strap2);
      addGlow('#FFD166', 2.4, 0.35);
    } else if (pk.k === 'coin') {
      const coin = new THREE.Mesh(SHARED.coin, mlam('#FFC857', '#8A5A12', 0.55));
      coin.rotation.x = Math.PI / 2;
      coin.position.y = 0.52;
      const g2 = glowSprite('#FFD166', 1.5);
      g2.position.y = 0.52;
      const inner = new THREE.Mesh(SHARED.torusThin, mbasic('#FFF3C4'));
      inner.scale.setScalar(0.2);
      inner.position.set(0, 0.52, 0.05);
      grp.add(coin, inner, g2);
      grp.userData.spin = true;
    } else if (pk.k === 'heal' || pk.k === 'shield' || pk.k === 'rapid') {
      const col = pk.k === 'heal' ? '#2BE3A4' : pk.k === 'shield' ? '#4DC3FF' : '#FFD166';
      const orb = new THREE.Mesh(SHARED.sphere, mlam(col, col, 0.45));
      orb.scale.setScalar(0.3);
      orb.position.y = 0.6;
      grp.add(orb);
      const iconMat = mbasic('#FFFFFF');
      if (pk.k === 'heal') {
        const a = new THREE.Mesh(SHARED.box, iconMat);
        a.scale.set(0.11, 0.34, 0.36);
        a.position.y = 0.6;
        const b = new THREE.Mesh(SHARED.box, iconMat);
        b.scale.set(0.34, 0.11, 0.36);
        b.position.y = 0.6;
        grp.add(a, b);
      } else if (pk.k === 'shield') {
        const ico = new THREE.Mesh(SHARED.octa, iconMat);
        ico.scale.set(0.17, 0.21, 0.05);
        ico.position.set(0, 0.6, 0.26);
        grp.add(ico);
      } else {
        const bolt = new THREE.Mesh(SHARED.cone, iconMat);
        bolt.scale.set(0.13, 0.3, 0.05);
        bolt.position.set(0, 0.6, 0.26);
        bolt.rotation.z = -0.35;
        grp.add(bolt);
      }
      addGlow(col, 1.9, 0.6);
      grp.userData.spin = true;
    } else if (pk.k === 'gem' || pk.k === 'custom') {
      const isStar = pk.s === 'star';
      const col = isStar ? '#FFD166' : pk.k === 'gem' ? (pk.s === 'gem' ? '#4DFFE0' : '#7FE3FF') : '#8B7CFF';
      const gem = new THREE.Mesh(SHARED.octa, mlam(col, col, 0.55, true));
      gem.scale.set(0.28, isStar ? 0.42 : 0.4, 0.28);
      gem.position.y = 0.62;
      grp.add(gem);
      addGlow(col, 1.9, 0.62);
      grp.userData.spin = true;
    } else {
      const ico = new THREE.Mesh(SHARED.octa, mlam('#8B7CFF', '#8B7CFF', 0.5, true));
      ico.scale.setScalar(0.3);
      ico.position.y = 0.55;
      grp.add(ico);
      addGlow('#8B7CFF', 1.6, 0.55);
      grp.userData.spin = true;
    }
    return grp;
  }

  private syncPickups(frame: RFFrame): void {
    const seen = new Set<string>();
    for (const pk of frame.pickups) {
      seen.add(pk.id);
      let obj = this.pickups.get(pk.id);
      if (!obj) {
        obj = this.buildPickup(pk);
        this.pickups.set(pk.id, obj);
        this.scene.add(obj);
      }
      obj.position.set(pk.x, (pk.z || 0) + Math.sin(this.time * 3 + pk.x * 1.7 + pk.y) * 0.07, pk.y);
      if (obj.userData.spin) obj.rotation.y = this.time * 2.4 + pk.x;
    }
    for (const [id, obj] of this.pickups) {
      if (!seen.has(id)) {
        this.scene.remove(obj);
        this.pickups.delete(id);
      }
    }
  }

  private syncBolts(frame: RFFrame): void {
    const seen = new Set<string>();
    for (const b of frame.bolts) {
      seen.add(b.id);
      const color = b.c || (b.k === 0 ? '#EAF6FF' : b.k === 1 ? '#A79BFF' : b.k === 2 ? '#FF8A3D' : '#4DC3FF');
      let entry = this.bolts.get(b.id);
      if (!entry) {
        const grp = new THREE.Group();
        const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color) });
        const mesh = new THREE.Mesh(SHARED.sphere, mat);
        mesh.scale.setScalar(Math.max(0.18, (b.r || 0.22) * 1.25));
        grp.add(mesh);
        const glow = glowSprite(color, 2.0);
        grp.add(glow);
        this.scene.add(grp);
        entry = { obj: grp, mesh, mat };
        this.bolts.set(b.id, entry);
      }
      entry.obj.position.set(b.x, Math.max(0.3, b.z || 0.45), b.y);
      const pulse = 1 + 0.12 * Math.sin(this.time * 20 + b.x);
      entry.mesh.scale.setScalar(Math.max(0.18, (b.r || 0.22) * 1.25) * pulse);
    }
    for (const [id, entry] of this.bolts) {
      if (!seen.has(id)) {
        this.scene.remove(entry.obj);
        entry.mat.dispose();
        this.bolts.delete(id);
      }
    }
  }

  // ─── characters ───────────────────────────────────────────────────────────

  private getAnim(p: RFPlayer, dt: number) {
    let a = this.anims.get(p.id);
    if (!a) {
      a = { phase: 0, lastX: p.x, lastY: p.y, anim: 0, animT: 0, flash: 0, speed: 0 };
      this.anims.set(p.id, a);
    }
    const moved = Math.hypot(p.x - a.lastX, p.y - a.lastY);
    if (moved > 3) {
      a.phase = 0;
      a.speed = 0;
    } else {
      a.speed = moved / Math.max(0.001, dt);
      a.phase += moved * 2.6;
    }
    a.lastX = p.x;
    a.lastY = p.y;
    if (p.anim > 0 && a.anim !== p.anim) a.animT = p.anim === 1 ? 0.28 : p.anim === 2 ? 0.3 : p.anim === 3 ? 0.22 : 0.6;
    if (p.anim === 0) a.animT = 0;
    a.anim = p.anim;
    a.animT = Math.max(0, a.animT - dt);
    a.flash = Math.max(0, a.flash - dt * 4.5);
    return a;
  }

  private syncCharacters(frame: RFFrame, dt: number): void {
    const seen = new Set<string>();
    const maxSpeed = 4.4;
    for (const p of frame.players) {
      seen.add(p.id);
      const teamHex = frame.teamsOn && (p.team === 0 || p.team === 1) ? TEAM[p.team] : p.isBot ? '#9AA3C7' : '#F4F6FF';
      let c = this.chars.get(p.id);
      if (!c) {
        c = new Character3D(p.skin, p.name, teamHex);
        this.chars.set(p.id, c);
        this.scene.add(c.root);
      }
      const a = this.anims.get(p.id) || this.getAnim(p, dt);
      c.update(
        { skinId: p.skin, name: p.name, teamHex },
        {
          x: p.x,
          y: p.y,
          z: p.z,
          dir: p.dir,
          phase: a.phase,
          move: Math.max(0, Math.min(1, a.speed / maxSpeed)),
          anim: p.anim,
          animT: a.animT,
          grounded: p.grounded,
          vz: p.vz,
          stunned: !!(p.st & ST_STUN),
          time: this.time + p.x * 0.1,
          st: p.st,
          flash: a.flash,
        },
        dt,
      );
      c.setVisible(p.alive);
      if (frame.localId === p.id) {
        // subtle bob of the label not needed; focus handled by camera
      }
    }
    for (const [id, c] of this.chars) {
      if (!seen.has(id)) {
        this.scene.remove(c.root);
        c.dispose();
        this.chars.delete(id);
      }
    }
  }

  // ─── mode objects (crown, ball, zones) ────────────────────────────────────

  private ensureCrown(): THREE.Group {
    if (this.crown) return this.crown;
    const g = new THREE.Group();
    const gold = new THREE.MeshLambertMaterial({ color: 0xffd166, emissive: new THREE.Color('#8a5a12'), emissiveIntensity: 0.45 });
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 0.3, 16, 1, true), new THREE.MeshLambertMaterial({ color: 0xffd166, emissive: new THREE.Color('#8a5a12'), emissiveIntensity: 0.45, side: THREE.DoubleSide }));
    band.position.y = 0.15;
    g.add(band);
    const bottom = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.055, 8, 20), gold);
    bottom.rotation.x = Math.PI / 2;
    bottom.position.y = 0.02;
    g.add(bottom);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.34, 8), gold);
      spike.position.set(Math.cos(a) * 0.37, 0.46, Math.sin(a) * 0.37);
      g.add(spike);
      const jewel = new THREE.Mesh(SHARED.sphere, mbasic(i % 2 === 0 ? '#FF5D73' : '#4DC3FF'));
      jewel.scale.setScalar(0.07);
      jewel.position.set(Math.cos(a) * 0.41, 0.16, Math.sin(a) * 0.41);
      g.add(jewel);
    }
    g.add(glowSprite('#FFD166', 3.2));
    this.crown = g;
    this.modeGroup.add(g);
    return g;
  }

  private ensureBall(): THREE.Mesh {
    if (this.ball) return this.ball;
    const tex = makeBallTexture();
    const mat = new THREE.MeshLambertMaterial({ map: tex, emissive: new THREE.Color('#223366'), emissiveIntensity: 0.25 });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1.05, 28, 20), mat);
    mesh.add(glowSprite('#7FD4FF', 3.6));
    // soft blob shadow
    const sh = new THREE.Mesh(SHARED.circle, new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }));
    sh.rotation.x = -Math.PI / 2;
    sh.scale.set(1.15, 1.15, 1);
    sh.position.y = 0.02;
    mesh.userData.shadow = sh;
    this.scene.add(sh);
    this.ball = mesh;
    this.ballGlow = null;
    this.modeGroup.add(mesh);
    return mesh;
  }

  private syncZones(frame: RFFrame): void {
    const seen = new Set<string>();
    for (const z of frame.zones) {
      seen.add(z.id);
      const teamCol = z.o === 0 || z.o === 1 ? TEAM[z.o] : z.team === 0 || z.team === 1 ? TEAM[z.team] : null;
      const col = z.color || teamCol || '#4DC3FF';
      const key = `${col}|${z.o ?? ''}|${z.team ?? ''}`;
      let obj = this.zones.get(z.id);
      if (!obj) {
        const discMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(col), transparent: true, opacity: 0.2, depthWrite: false });
        const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 44), discMat);
        disc.rotation.x = -Math.PI / 2;
        disc.position.set(z.x, 0.035, z.y);
        disc.scale.set(z.r, z.r, 1);
        const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(col), transparent: true, opacity: 0.9 });
        const ring = new THREE.Mesh(SHARED.torus, ringMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(z.x, 0.06, z.y);
        ring.scale.set(z.r, z.r, 2.4);
        const arcMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(col), side: THREE.DoubleSide, transparent: true, opacity: 0.95, depthWrite: false });
        this.modeGroup.add(disc, ring);
        obj = { disc, discMat, ring, ringMat, arc: null, arcMat, arcP: -1, key, r: z.r };
        this.zones.set(z.id, obj);
      }
      // update transforms & colours
      obj.disc.position.set(z.x, 0.035, z.y);
      obj.ring.position.set(z.x, 0.06, z.y);
      if (obj.r !== z.r) {
        obj.r = z.r;
        obj.disc.scale.set(z.r, z.r, 1);
        obj.ring.scale.set(z.r, z.r, 2.4);
      }
      if (obj.key !== key) {
        obj.key = key;
        obj.discMat.color.set(col);
        obj.ringMat.color.set(col);
        obj.arcMat.color.set(col);
      }
      const p = Math.max(0, Math.min(1, z.p ?? 0));
      if (p > 0.02 && Math.abs(p - obj.arcP) > 0.04) {
        obj.arcP = p;
        if (obj.arc) {
          this.modeGroup.remove(obj.arc);
          obj.arc.geometry.dispose();
        }
        const geo = new THREE.RingGeometry(0.82, 0.97, 40, 1, Math.PI / 2, Math.max(0.03, Math.PI * 2 * p));
        geo.rotateX(-Math.PI / 2);
        const arc = new THREE.Mesh(geo, obj.arcMat);
        arc.position.set(z.x, 0.075, z.y);
        arc.scale.set(z.r, 1, z.r);
        this.modeGroup.add(arc);
        obj.arc = arc;
      } else if (obj.arc) {
        obj.arc.position.set(z.x, 0.075, z.y);
      }
    }
    for (const [id, obj] of this.zones) {
      if (!seen.has(id)) {
        this.modeGroup.remove(obj.disc, obj.ring);
        if (obj.arc) {
          this.modeGroup.remove(obj.arc);
          obj.arc.geometry.dispose();
        }
        (obj.disc.geometry as THREE.BufferGeometry).dispose();
        obj.discMat.dispose();
        obj.ringMat.dispose();
        obj.arcMat.dispose();
        this.zones.delete(id);
      }
    }
  }

  private syncMode(frame: RFFrame, dt: number): void {
    const mode = frame.mode;
    const playing = frame.phase !== 'lobby' && frame.phase !== 'ended';
    // zones
    this.syncZones(frame);
    // crown
    if (mode && mode.crown && frame.phase !== 'lobby') {
      const c = this.ensureCrown();
      c.visible = true;
      const cr = mode.crown;
      if (cr.state === 'held' && cr.holder) {
        const holder = frame.players.find((p) => p.id === cr.holder);
        if (holder && holder.alive) {
          c.position.set(holder.x, (holder.z || 0) + 2.45 + Math.sin(this.time * 4) * 0.04, holder.y);
        } else c.position.set(cr.x, 1.3, cr.y);
      } else {
        c.position.set(cr.x, 1.25 + Math.sin(this.time * 3) * 0.12, cr.y);
      }
      c.rotation.y = this.time * 1.8;
    } else if (this.crown && frame.phase === 'lobby') {
      this.crown.visible = false;
    }
    // skyball
    if (mode && mode.ball && frame.phase !== 'lobby') {
      const ball = this.ensureBall();
      ball.visible = true;
      const b = mode.ball;
      ball.position.set(b.x, Math.max(b.r, b.z || b.r || 1.05), b.y);
      // rolling rotation based on velocity between frames
      const ud = ball.userData as { px?: number; py?: number; spinQ?: THREE.Quaternion; shadow?: THREE.Mesh };
      const dx = b.x - (ud.px ?? b.x);
      const dy = b.y - (ud.py ?? b.y);
      const dist = Math.hypot(dx, dy);
      if (dist > 0.001 && dist < 5) {
        const axis = new THREE.Vector3(-dy, 0, dx).normalize();
        const q = new THREE.Quaternion().setFromAxisAngle(axis, dist / (b.r || 1.05));
        ball.quaternion.premultiply(q);
      }
      ud.px = b.x;
      ud.py = b.y;
      const sh = ud.shadow as THREE.Mesh | undefined;
      if (sh) {
        sh.position.set(b.x, 0.025, b.y);
        const hgt = Math.max(0, (b.z || b.r) - b.r);
        const sc = Math.max(0.5, 1.15 - hgt * 0.12);
        sh.scale.set(sc, sc, 1);
      }
    } else if (this.ball) {
      this.ball.visible = false;
      const sh = this.ball.userData.shadow as THREE.Mesh | undefined;
      if (sh) sh.visible = frame.phase !== 'lobby';
    }
    void playing;
    void dt;
  }

  // ─── particles / fx ───────────────────────────────────────────────────────

  private spawnBurst(x: number, y: number, z: number, color: string, count: number, speed: number, size = 0.12, grav = 9): void {
    const mat = mbasic(color);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.3 + Math.random() * 0.9);
      const mesh = new THREE.Mesh(SHARED.sphereLow, mat);
      const sz = size * (0.6 + Math.random() * 0.9);
      mesh.scale.setScalar(sz);
      mesh.position.set(x, z + 0.4 + Math.random() * 0.4, y);
      this.scene.add(mesh);
      this.burstParts.push({
        mesh,
        vx: Math.cos(a) * s,
        vy: 2.5 + Math.random() * 5,
        vz: Math.sin(a) * s,
        life: 0,
        max: 0.4 + Math.random() * 0.45,
        grav,
        size: sz,
      });
    }
    if (this.burstParts.length > 260) {
      const cut = this.burstParts.splice(0, this.burstParts.length - 260);
      for (const p of cut) this.scene.remove(p.mesh);
    }
  }

  private spawnRing(x: number, y: number, color: string, r0: number, r1: number, max = 0.4): void {
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color), transparent: true, opacity: 0.9, depthWrite: false });
    const mesh = new THREE.Mesh(SHARED.torus, mat);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.set(x, 0.2, y);
    mesh.scale.set(r0, r0, 2.4);
    this.scene.add(mesh);
    this.burstRings.push({ mesh, mat, life: 0, max, r0, r1 });
    if (this.burstRings.length > 36) {
      const old = this.burstRings.shift()!;
      this.scene.remove(old.mesh);
      old.mat.dispose();
    }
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
          this.spawnBurst(x, y, z, '#FFFFFF', 6, 4, 0.09, 8);
          this.spawnRing(x, y, '#FFFFFF', 0.2, 0.7, 0.25);
          break;
        }
        case 'death':
        case 'elim':
          this.spawnBurst(x, y, z, '#FFFFFF', 14, 6, 0.12, 8);
          this.spawnRing(x, y, '#FF5D73', 0.3, 1.6, 0.45);
          this.shake = Math.min(1, this.shake + 0.35);
          break;
        case 'shove':
          this.spawnBurst(x, y, z, '#FFD166', 8, 5, 0.11, 9);
          this.spawnRing(x, y, '#FFD166', 0.3, 1.4, 0.3);
          break;
        case 'swing':
          this.spawnRing(x, y, '#FFFFFF', 0.4, 1.0, 0.2);
          break;
        case 'kick':
        case 'bump':
          this.spawnRing(x, y, ev.c || '#FFFFFF', 0.5, 1.9, 0.28);
          this.spawnBurst(x, y, z, ev.c || '#FFFFFF', 8, 5, 0.1, 6);
          break;
        case 'goal':
          this.spawnBurst(x, y, 1.4, '#FFD166', 26, 9, 0.14, 9);
          this.spawnBurst(x, y, 1.4, teamColor, 22, 9, 0.13, 9);
          this.spawnBurst(x, y, 1.4, '#FFFFFF', 16, 7, 0.11, 9);
          this.spawnRing(x, y, teamColor, 0.6, 5.2, 0.7);
          this.shake = Math.min(1.2, this.shake + 0.85);
          break;
        case 'super':
          this.spawnRing(x, y, ev.c || '#FFD166', 0.5, 2.8, 0.45);
          this.spawnBurst(x, y, z, ev.c || '#FFD166', 18, 7, 0.12, 6);
          this.shake = Math.min(1, this.shake + 0.3);
          break;
        case 'nova':
          this.spawnRing(x, y, ev.c || '#FFFFFF', 0.5, ev.v || 3.2, 0.5);
          this.spawnBurst(x, y, z, ev.c || '#FFFFFF', 22, 8, 0.12, 8);
          this.shake = Math.min(1.2, this.shake + 0.55);
          break;
        case 'crown_take':
        case 'crown_drop':
          this.spawnRing(x, y, '#FFC857', 0.4, 2.4, 0.5);
          this.spawnBurst(x, y, z, '#FFD166', 16, 6, 0.11, 3);
          break;
        case 'capture':
          this.spawnRing(x, y, teamColor, 0.5, 3.4, 0.65);
          this.spawnBurst(x, y, z, teamColor, 22, 7, 0.12, 7);
          this.shake = Math.min(1, this.shake + 0.35);
          break;
        case 'score':
        case 'coin':
        case 'pickup':
          this.spawnBurst(x, y, z, ev.c || '#FFD166', 8, 4.5, 0.09, 6);
          this.spawnRing(x, y, ev.c || '#FFD166', 0.2, 1.0, 0.28);
          break;
        case 'bank':
          this.spawnRing(x, y, '#FFD166', 0.6, 3.4, 0.55);
          this.spawnBurst(x, y, z, '#FFD166', 22, 7, 0.12, 7);
          this.shake = Math.min(1, this.shake + 0.25);
          break;
        case 'heal':
          this.spawnBurst(x, y, z, '#2BE3A4', 8, 3.5, 0.09, -1);
          break;
        case 'shield':
        case 'rapid':
          this.spawnBurst(x, y, z, ev.t === 'shield' ? '#4DC3FF' : '#FFD166', 8, 4, 0.09, 2);
          break;
        case 'tag':
        case 'pulse':
        case 'pulsehit':
          this.spawnBurst(x, y, z, ev.c || '#FFE066', 8, 4.5, 0.1, 5);
          break;
        case 'dash':
          this.spawnBurst(x, y, z, '#FFFFFF', 5, 3, 0.08, 2);
          break;
        case 'explode':
          this.spawnBurst(x, y, 0.6, '#FF8A3D', 28, 10, 0.15, 10);
          this.spawnBurst(x, y, 0.6, '#FFE066', 16, 7, 0.12, 8);
          this.spawnRing(x, y, '#FF5D3A', 0.5, (ev.v || 2.3) * 1.3, 0.55);
          this.shake = Math.min(1.4, this.shake + 1.1);
          break;
        case 'fall':
          this.spawnBurst(x, y, 0.4, '#FFFFFF', 6, 3, 0.09, 4);
          break;
        case 'spawn':
        case 'tp':
          this.spawnRing(x, y, ev.t === 'tp' ? '#A79BFF' : '#FFFFFF', 0.2, 1.1, 0.35);
          break;
        case 'finish':
          this.spawnBurst(x, y, z, '#FFD166', 26, 8, 0.13, 6);
          this.spawnRing(x, y, '#FFD166', 0.6, 3.6, 0.6);
          this.shake = Math.min(1, this.shake + 0.4);
          break;
        case 'qok':
          this.spawnBurst(x, y, z + 1, '#FFD166', 7, 3.5, 0.08, -2);
          break;
        default:
          break;
      }
    }
  }

  private stepBursts(dt: number): void {
    for (let i = this.burstParts.length - 1; i >= 0; i--) {
      const p = this.burstParts[i];
      p.life += dt;
      if (p.life >= p.max) {
        this.scene.remove(p.mesh);
        this.burstParts.splice(i, 1);
        continue;
      }
      p.vy -= p.grav * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.position.y += p.vy * dt;
      if (p.mesh.position.y < 0.08) {
        p.mesh.position.y = 0.08;
        p.vy *= -0.35;
      }
      const t = p.life / p.max;
      p.mesh.scale.setScalar(p.size * (1 - t * 0.7));
    }
    for (let i = this.burstRings.length - 1; i >= 0; i--) {
      const r = this.burstRings[i];
      r.life += dt;
      if (r.life >= r.max) {
        this.scene.remove(r.mesh);
        r.mat.dispose();
        this.burstRings.splice(i, 1);
        continue;
      }
      const t = r.life / r.max;
      const rad = r.r0 + (r.r1 - r.r0) * (1 - (1 - t) * (1 - t));
      r.mesh.scale.set(rad, rad, 2.4);
      r.mat.opacity = Math.max(0, 1 - t);
    }
  }

  // ─── main render ──────────────────────────────────────────────────────────

  render(frame: RFFrame): void {
    if (this.disposed) return;
    const dt = Math.max(0.001, Math.min(0.05, frame.dt));
    this.time = frame.time;
    // resize
    if (frame.width !== this.W || frame.height !== this.H || frame.dpr !== this.dpr) {
      this.W = Math.max(1, frame.width);
      this.H = Math.max(1, frame.height);
      this.dpr = frame.dpr;
      this.renderer.setPixelRatio(Math.min(frame.dpr, 1.5));
      this.renderer.setSize(this.W, this.H, false);
      this.camera.aspect = this.W / this.H;
      this.camera.fov = this.W / this.H < 0.85 ? 66 : 58;
      this.camera.updateProjectionMatrix();
    }
    if (frame.mapVersion !== this.mapVersion || !this.map) {
      this.mapVersion = frame.mapVersion;
      this.map = frame.map;
      this.buildMap(frame.map);
      this.camInit = false;
      // clear stale dynamic objects
      for (const [, obj] of this.pickups) this.scene.remove(obj);
      this.pickups.clear();
      for (const [, b] of this.bolts) {
        this.scene.remove(b.obj);
        b.mat.dispose();
      }
      this.bolts.clear();
      for (const [, z] of this.zones) {
        this.modeGroup.remove(z.disc, z.ring);
        if (z.arc) this.modeGroup.remove(z.arc);
      }
      this.zones.clear();
      this.anims.clear();
    }
    const map = this.map;

    // animation states once per frame (never re-sample after positions were stored)
    for (const p of frame.players) this.getAnim(p, dt);
    this.processEvents(frame);

    this.syncCharacters(frame, dt);
    this.syncPickups(frame);
    this.syncBolts(frame);
    this.syncMode(frame, dt);
    this.stepBursts(dt);

    // pad animations
    for (const a of this.padAnims) {
      if (a.kind === 'jump') {
        a.obj.position.y = a.baseY + Math.sin(this.time * 5 + a.phase) * 0.16;
        a.obj.rotation.y += dt * 0.8;
      } else if (a.kind === 'tp') {
        a.obj.rotation.z += dt * 2.2;
        a.obj.position.y = a.baseY + Math.sin(this.time * 3 + a.phase) * 0.08;
      }
    }
    // checkpoint beams gentle pulse
    for (let i = 0; i < this.checkpointGlow.length; i++) {
      const c = this.checkpointGlow[i];
      c.mesh.scale.setScalar(0.22 + 0.06 * Math.sin(this.time * 5 + i * 1.3));
    }

    // ── camera ──
    const desiredPos = new THREE.Vector3();
    const desiredLook = new THREE.Vector3();
    if (frame.overview || !frame.follow) {
      this.orbit += dt * 0.12;
      const cx = map.w / 2;
      const cz = map.h / 2;
      const span = Math.max(map.w, map.h);
      const rad = span * 0.82;
      desiredPos.set(cx + Math.cos(this.orbit) * rad, span * 0.72 + 6, cz + Math.sin(this.orbit) * rad);
      desiredLook.set(cx, 0, cz);
    } else {
      const f = frame.follow;
      // slight velocity lookahead keeps the hero away from the screen edges
      const fx = f.x + Math.max(-1.2, Math.min(1.2, f.vx * 0.16));
      const fz = f.y + Math.max(-1.2, Math.min(1.2, f.vy * 0.16));
      const fzUp = Math.max(0, f.z || 0) * 0.55;
      // high three-quarter chase camera that clears 2.4-unit walls and tall decor
      desiredPos.set(fx, fzUp + 6.8, fz + 6.6);
      desiredLook.set(fx, fzUp + 0.85, fz - 0.8);
    }
    if (!this.camInit) {
      this.camPos.copy(desiredPos);
      this.camLook.copy(desiredLook);
      this.camInit = true;
    } else {
      const k = 1 - Math.exp(-dt * (frame.overview ? 3.5 : 11));
      // snap when the followed player changes drastically (respawn / spectator switch)
      if (this.camPos.distanceTo(desiredPos) > 26) {
        this.camPos.copy(desiredPos);
        this.camLook.copy(desiredLook);
      } else {
        this.camPos.lerp(desiredPos, k);
        this.camLook.lerp(desiredLook, 1 - Math.exp(-dt * 14));
      }
    }
    this.shake = Math.max(0, this.shake - dt * 3.0);
    const sh = this.shake * this.shake;
    this.camera.position.copy(this.camPos);
    if (sh > 0.001) {
      this.camera.position.x += (Math.random() - 0.5) * sh * 0.9;
      this.camera.position.y += (Math.random() - 0.5) * sh * 0.7;
    }
    this.camera.lookAt(this.camLook.x, this.camLook.y, this.camLook.z);

    this.renderer.render(this.scene, this.camera);
    void ST_SLOW;
    void ST_BOOST;
    void ST_SHIELD;
    void ST_INVULN;
    void ST_SUPER;
    void fxText;
    void currentLangIsAr;
    void drawPickupGlyph;
    void FONT;
  }
}
