// Character definitions & procedural rig pose shared by the 2D canvas painter
// and the 3D Three.js character builder. One skin = same colors, helmet/visor,
// proportions and animation language in both renderers.

export type HatKind = 'cap' | 'hood' | 'helmet' | 'crest' | 'antenna' | 'wreath' | 'wrap';

export interface SkinDef {
  id: string;
  nameEn: string;
  nameAr: string;
  primary: string; // jacket / armor
  secondary: string; // pants / mask fabric
  accent: string; // trim, accessories
  skin: string; // hands / neck tone
  hair: string;
  visor: string; // glowing face shield colour
  hat: HatKind;
}

// Ten hero styles. Every hero's face is covered by a mask and a glowing visor,
// so the cast stays stylised and consistent across 2D and 3D.
export const SKINS: SkinDef[] = [
  {
    id: 'omar',
    nameEn: 'Omar',
    nameAr: 'عمر',
    primary: '#2BE3A4',
    secondary: '#123B4C',
    accent: '#FFD166',
    skin: '#D9A079',
    hair: '#1E1E2A',
    visor: '#8CFFE0',
    hat: 'cap',
  },
  {
    id: 'zaid',
    nameEn: 'Zaid',
    nameAr: 'زيد',
    primary: '#FFB84D',
    secondary: '#4A2F14',
    accent: '#4DC3FF',
    skin: '#C98B62',
    hair: '#1B1612',
    visor: '#FFE2A1',
    hat: 'hood',
  },
  {
    id: 'salem',
    nameEn: 'Salem',
    nameAr: 'سالم',
    primary: '#8B7CFF',
    secondary: '#241C5E',
    accent: '#2BE3A4',
    skin: '#B77B55',
    hair: '#14121F',
    visor: '#CFC6FF',
    hat: 'crest',
  },
  {
    id: 'fahad',
    nameEn: 'Fahad',
    nameAr: 'فهد',
    primary: '#4DC3FF',
    secondary: '#14305E',
    accent: '#FFC857',
    skin: '#D9A079',
    hair: '#201A24',
    visor: '#B5ECFF',
    hat: 'antenna',
  },
  {
    id: 'rashid',
    nameEn: 'Rashid',
    nameAr: 'راشد',
    primary: '#FF5D73',
    secondary: '#3A1626',
    accent: '#FFC857',
    skin: '#C98B62',
    hair: '#19141C',
    visor: '#FFD2B0',
    hat: 'helmet',
  },
  {
    id: 'sultan',
    nameEn: 'Sultan',
    nameAr: 'سلطان',
    primary: '#F2C14E',
    secondary: '#232A5C',
    accent: '#FFF4D6',
    skin: '#B77B55',
    hair: '#181818',
    visor: '#FFEDBB',
    hat: 'wreath',
  },
  {
    id: 'tariq',
    nameEn: 'Tariq',
    nameAr: 'طارق',
    primary: '#EAE6D8',
    secondary: '#1C6B62',
    accent: '#FF7A3D',
    skin: '#C98B62',
    hair: '#1D1A18',
    visor: '#66F2D6',
    hat: 'wrap',
  },
  {
    id: 'yousef',
    nameEn: 'Yousef',
    nameAr: 'يوسف',
    primary: '#E63950',
    secondary: '#22263F',
    accent: '#FFD166',
    skin: '#D9A079',
    hair: '#15151F',
    visor: '#FFB8AD',
    hat: 'hood',
  },
  {
    id: 'majed',
    nameEn: 'Majed',
    nameAr: 'ماجد',
    primary: '#22B573',
    secondary: '#0E2E28',
    accent: '#F4E3A1',
    skin: '#B77B55',
    hair: '#171F1B',
    visor: '#93FFD6',
    hat: 'helmet',
  },
  {
    id: 'nawaf',
    nameEn: 'Nawaf',
    nameAr: 'نواف',
    primary: '#5B7CFA',
    secondary: '#1C2550',
    accent: '#E6ECFF',
    skin: '#D9A079',
    hair: '#161A2A',
    visor: '#C6D8FF',
    hat: 'cap',
  },
];

export const SKIN_MAP: Record<string, SkinDef> = Object.fromEntries(SKINS.map((s) => [s.id, s]));

export function getSkin(id: string | undefined): SkinDef {
  return (id && SKIN_MAP[id]) || SKINS[0];
}

/** True when the given id no longer belongs to the current roster. */
export function needsSkinRefresh(id: string | undefined): boolean {
  return !id || !SKIN_MAP[id];
}

// ─── Rig pose ───────────────────────────────────────────────────────────────
// All limb angles are in radians relative to "hanging down".
// Positive = swing forward (toward facing direction), negative = swing back.

export interface RigPose {
  legA: number;
  legB: number;
  armA: number;
  armB: number;
  /** forward lean of the torso */
  lean: number;
  /** vertical bob offset (in character heights, roughly -0.05..0.05) */
  bob: number;
  /** 0..1 squash & stretch */
  squash: number;
  /** true while airborne */
  air: boolean;
  /** 0..1 attack extension for extra effects (hand glow / snowball release) */
  reach: number;
}

export interface PoseInputs {
  /** walk cycle phase in radians (accumulated by distance) */
  phase: number;
  /** 0..1 how fast the character is moving */
  move: number;
  /** ANIM_* constant */
  anim: number;
  /** remaining time of the current action animation (seconds) */
  animT: number;
  grounded: boolean;
  vz: number;
  stunned: boolean;
  time: number;
}

const ANIM_DUR: Record<number, number> = { 1: 0.28, 2: 0.3, 3: 0.22, 4: 0.6 };

export function computePose(p: PoseInputs): RigPose {
  const m = Math.max(0, Math.min(1, p.move));
  const swing = Math.sin(p.phase) * 0.86 * m;
  let legA = swing;
  let legB = -swing;
  let armA = -swing * 0.9;
  let armB = swing * 0.9;
  let lean = 0.1 * m;
  let bob = Math.abs(Math.sin(p.phase)) * 0.055 * m + Math.sin(p.time * 2.4) * 0.012;
  let squash = 1;
  let air = false;
  let reach = 0;

  if (!p.grounded) {
    air = true;
    const rising = p.vz > 0;
    legA = rising ? 0.55 : 0.32;
    legB = rising ? -0.5 : 0.18;
    armA = rising ? 2.2 : 1.5;
    armB = rising ? 1.9 : 1.3;
    lean = 0.12;
    bob = 0;
    squash = 1.04;
  }

  if (p.animT > 0) {
    const dur = ANIM_DUR[p.anim] || 0.3;
    const t = Math.max(0, Math.min(1, 1 - p.animT / dur));
    const pulse = Math.sin(t * Math.PI);
    if (p.anim === 1) {
      // attack: dominant arm snaps forward
      armB = 0.4 + pulse * 1.9;
      armA = -0.3 - pulse * 0.4;
      lean += pulse * 0.18;
      reach = pulse;
    } else if (p.anim === 2) {
      // dash: streamlined
      lean += 0.42 * pulse;
      armA = -0.7 - pulse * 0.4;
      armB = -0.7 - pulse * 0.4;
      legA = -0.5 * pulse;
      legB = 0.55 * pulse;
      squash = 1 + 0.06 * pulse;
    } else if (p.anim === 3) {
      // hit reaction
      lean -= pulse * 0.35;
      armA = 0.9 * pulse;
      armB = 0.7 * pulse;
      bob += pulse * 0.03;
    } else if (p.anim === 4) {
      // super cast: both arms thrown up
      armA = 0.5 + pulse * 2.4;
      armB = 0.5 + pulse * 2.4;
      lean -= pulse * 0.12;
      bob += pulse * 0.07;
      reach = pulse;
      squash = 1 + 0.05 * pulse;
    }
  }

  if (p.stunned) {
    const wob = Math.sin(p.time * 18) * 0.12;
    armA = 0.25 + wob;
    armB = -0.2 - wob;
    lean = wob * 1.4;
    bob += Math.sin(p.time * 22) * 0.015;
    legA *= 0.3;
    legB *= 0.3;
  }

  return { legA, legB, armA, armB, lean, bob, squash, air, reach };
}

// ─── Bot names ──────────────────────────────────────────────────────────────

export const BOT_NAMES_EN = [
  'Bolt',
  'Zephyr',
  'Pixel',
  'Comet',
  'Echo',
  'Rocket',
  'Nimbus',
  'Turbo',
  'Titan',
  'Quartz',
  'Blitz',
  'Onyx',
  'Sonic',
  'Vortex',
  'Atlas',
  'Cosmo',
];

export const BOT_NAMES_AR = [
  'برق',
  'صاروخ',
  'نجم',
  'صقر',
  'ظل',
  'فهد',
  'نيزك',
  'عبقري',
  'شهاب',
  'رعد',
  'خبير',
  'سريع',
];

export const BOT_LEVEL_NAMES: Record<number, { en: string; ar: string }> = {
  0: { en: 'Rookie', ar: 'مبتدئ' },
  1: { en: 'Pro', ar: 'محترف' },
  2: { en: 'Legend', ar: 'أسطورة' },
};
