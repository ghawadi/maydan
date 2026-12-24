import type { MapData, Phase, FxEvent, PickupView, ZoneView, BoltView, Engine } from '../../../shared/types';

/** Player render state resolved by the runtime (interpolated or locally predicted). */
export interface RFPlayer {
  id: string;
  name: string;
  skin: string;
  isBot: boolean;
  connected: boolean;
  team: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  dir: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  score: number;
  qs: number;
  sup: number;
  st: number;
  anim: number;
  sp: number;
  grounded: boolean;
  ex?: Record<string, any>;
  /** true for the locally controlled player (uses predicted position) */
  isLocal?: boolean;
  /** 0..1 opacity multiplier (respawn fade etc.) */
  alpha?: number;
}

export interface RFFrame {
  dt: number;
  time: number;
  phase: Phase;
  engine: Engine;
  gameId: string;
  map: MapData;
  mapVersion: number;
  players: RFPlayer[];
  localId: string | null;
  /** id of the player whose POV is shown (null when overview) */
  focusId: string | null;
  overview: boolean;
  follow: RFPlayer | null;
  bolts: BoltView[];
  pickups: PickupView[];
  zones: ZoneView[];
  mode: any;
  /** new fx events since the last frame, with positions resolved */
  events: FxEvent[];
  teamsOn: boolean;
  lobby: boolean;
  countdownT: number;
  width: number;
  height: number;
  dpr: number;
}

export interface Renderer {
  render(frame: RFFrame): void;
  dispose(): void;
}

export function fxText(t: string): { en: string; ar: string } {
  switch (t) {
    case 'goal':
      return { en: 'GOAL!', ar: 'هدف!' };
    case 'capture':
      return { en: 'CAPTURED!', ar: 'سيطرة!' };
    case 'finish':
      return { en: 'FINISH!', ar: 'النهاية!' };
    case 'lap':
      return { en: 'LAP!', ar: 'لفة!' };
    case 'flag_take':
      return { en: 'FLAG TAKEN!', ar: 'أخذ الراية!' };
    case 'flag_return':
      return { en: 'FLAG RETURNED', ar: 'عادت الراية' };
    case 'crown_take':
      return { en: 'CROWN!', ar: 'التاج!' };
    case 'crown_drop':
      return { en: 'CROWN DROPPED', ar: 'سقط التاج' };
    case 'super':
      return { en: 'SUPER!', ar: 'قدرة خاصة!' };
    case 'bomb_spawn':
      return { en: 'NEW BOMB', ar: 'قنبلة جديدة' };
    case 'finish_lap':
      return { en: 'LAP COMPLETE', ar: 'اكتملت اللفة' };
    default:
      return { en: t.toUpperCase(), ar: t };
  }
}

export function currentLangIsAr(): boolean {
  return typeof document !== 'undefined' && document.documentElement.lang === 'ar';
}
