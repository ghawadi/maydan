// RoomClient: owns the socket connection, sends sampled inputs, predicts the
// local hero with the shared motion step, interpolates remote entities,
// feeds the active renderer and exposes a React-friendly UI snapshot.

import { io, type Socket } from 'socket.io-client';
import type {
  ClientQuestion,
  InputFrame,
  MapData,
  Phase,
  RoomMeta,
  Snapshot,
  FxEvent,
  PlayerView,
  BoltView,
  PickupView,
  ZoneView,
  ResultRow,
} from '../../../shared/types';
import {
  EMPTY_INPUT,
  INTERP_DELAY_MS,
  ST_SLIDE,
  SUPER_MAX,
} from '../../../shared/types';
import { stepMotion, type MotionActor } from '../../../shared/motion';
import { clamp, lerp, lerpAngle } from '../../../shared/rng';
import { Renderer2D } from './renderer2d';
import { Renderer3D } from './renderer3d';
import type { RFPlayer, RFFrame, Renderer } from './types';
import { sfx } from '../lib/sfx';

const STEP = 1 / 30; // return-to-step for pending-input replay & 30 Hz network samples

export interface UiPlayer {
  id: string;
  name: string;
  skin: string;
  isBot: boolean;
  connected: boolean;
  team: number;
  score: number;
  qs: number;
  alive: boolean;
  hp: number;
  maxHp: number;
  sup: number;
  st: number;
  ex?: Record<string, any>;
}

export interface HudView {
  focusId: string | null;
  focusName: string;
  focusSkin: string;
  focusAlive: boolean;
  focusIsLocal: boolean;
  focusTeam: number;
  hp: number;
  maxHp: number;
  sup: number;
  st: number;
  score: number;
  qs: number;
  timeLeft: number;
  mode: any;
  players: UiPlayer[];
  countdownT: number;
  localId: string | null;
  localAlive: boolean;
  localSup: number;
  localHp: number;
  localMaxHp: number;
  localScore: number;
}

export interface UiState {
  connected: boolean;
  connecting: boolean;
  fatal: string | null;
  code: string;
  meta: RoomMeta | null;
  questions: ClientQuestion[];
  pid: string | null;
  isHost: boolean;
  hud: HudView | null;
  spectate: { overview: boolean; selId: string | null; focusId: string | null };
  localStreak: number;
}

export interface AnswerAck {
  ok: boolean;
  error?: string;
  correct?: boolean;
  points?: number;
  streak?: number;
  answerText?: string;
}

export interface SnapshotRef {
  a: Snapshot;
  b: Snapshot;
  t: number;
}

interface SnapEntry {
  recv: number;
  snap: Snapshot;
}

interface PendingInput {
  seq: number;
  input: InputFrame;
  jumpEdge: boolean;
}

export interface RoomClientOptions {
  code: string;
  role: 'host' | 'player';
  player?: { name: string; skin: string; key: string };
  onRemoved?: (reason: string) => void;
}

function zeroInput(seq: number): InputFrame {
  return { seq, mx: 0, my: 0, atk: false, jump: false, dash: false, sup: false };
}

function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
}

export class RoomClient {
  readonly opts: RoomClientOptions;
  private socket: Socket | null = null;
  private destroyed = false;
  private joinedOnce = false;

  // ui state
  private ui: UiState;
  private listeners = new Set<() => void>();
  private meta: RoomMeta | null = null;
  private questions: ClientQuestion[] = [];
  private pid: string | null = null;
  private isHost: boolean;
  private hud: HudView | null = null;
  private overview = true;
  private selId: string | null = null;

  // snapshot buffer
  private snaps: SnapEntry[] = [];
  private latest: Snapshot | null = null;
  private lastOwn: PlayerView | null = null;
  private frameEvents: FxEvent[] = [];
  private map: MapData | null = null;
  private mapVersion = -1;

  // prediction
  private pred: MotionActor = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, grounded: true, dir: 0, padT: 0 };
  private predInit = false;
  private pending: PendingInput[] = [];
  private errX = 0;
  private errY = 0;
  private errZ = 0;
  private inputSeq = 0;
  private prevSentJump = false;
  private prevPredJump = false;

  // input state
  private keys = new Set<string>();
  private joy = { x: 0, y: 0 };
  private buttons = { atk: false, dash: false, sup: false };
  private mouseAtk = false;
  private jumpPulseUntil = 0;
  private inputDisabled = false;

  // questions
  private recentQ: string[] = [];
  private qCooldownUntil = 0;
  private localStreak = 0;

  // rendering
  private stage: HTMLElement | null = null;
  private canvas2d: HTMLCanvasElement | null = null;
  private host3d: HTMLElement | null = null;
  private renderer: Renderer | null = null;
  private rendererEngine: '2d' | '3d' | null = null;
  private width = 0;
  private height = 0;
  private dpr = 1;
  private ro: ResizeObserver | null = null;
  private raf = 0;
  private lastNow = 0;
  private elapsed = 0;
  private lastHudPush = 0;
  private sendAcc = 0;
  private simTime = 0;
  private serverOffset = 0;
  private lastBeepSec = -1;
  private followPos = { x: 0, y: 0 };
  private detachFns: (() => void)[] = [];

  // external callbacks (question modal)
  onQuestionKey: (() => void) | null = null;
  onEscapeKey: (() => void) | null = null;

  constructor(opts: RoomClientOptions) {
    this.opts = opts;
    this.isHost = opts.role === 'host';
    this.ui = {
      connected: false,
      connecting: true,
      fatal: null,
      code: opts.code,
      meta: null,
      questions: [],
      pid: null,
      isHost: this.isHost,
      hud: null,
      spectate: { overview: true, selId: null, focusId: null },
      localStreak: 0,
    };
  }

  // ─── React integration ────────────────────────────────────────────────────

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getUi = (): UiState => this.ui;

  private notify(): void {
    for (const fn of [...this.listeners]) fn();
  }

  private patchUi(patch: Partial<UiState>): void {
    this.ui = { ...this.ui, ...patch };
    this.notify();
  }

  private syncSpectateUi(): void {
    const f = this.resolveFocus();
    this.ui = { ...this.ui, spectate: { overview: f.overview, selId: this.selId, focusId: f.focusId } };
  }

  // ─── connection ───────────────────────────────────────────────────────────

  connect(): Promise<boolean> {
    return new Promise((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (!settled) {
          settled = true;
          resolve(ok);
        }
      };
      try {
        const socket = io({
          withCredentials: true,
          transports: ['websocket', 'polling'],
          reconnection: true,
          reconnectionAttempts: Infinity,
          reconnectionDelay: 500,
          reconnectionDelayMax: 4000,
          timeout: 12000,
        });
        this.socket = socket;
        let wasDisconnected = false;

        socket.on('connect', () => {
          this.patchUi({ connected: true, connecting: false });
          this.doJoin(socket)
            .then((ok) => {
              if (ok && wasDisconnected) {
                // fresh welcome on reconnect
              }
              done(ok);
            })
            .catch(() => done(false));
          wasDisconnected = true;
        });
        socket.on('disconnect', () => {
          this.patchUi({ connected: false });
        });
        socket.on('connect_error', () => {
          if (!this.joinedOnce) this.patchUi({ connecting: false, fatal: 'network' });
        });
        socket.on('room:meta', (meta: RoomMeta) => this.onMeta(meta));
        socket.on('snap', (snap: Snapshot) => this.onSnapshot(snap));
        socket.on('room:questions', (p: { questions: ClientQuestion[] }) => {
          this.questions = p.questions || [];
          this.recentQ = [];
          this.patchUi({ questions: this.questions });
        });
        socket.on('room:you', (p: { pid: string | null }) => {
          this.pid = p.pid || null;
          if (this.isHost) {
            this.overview = false;
            this.selId = this.pid;
            this.resetPrediction();
          }
          this.patchUi({ pid: this.pid });
          this.syncSpectateUi();
          this.notify();
        });
        socket.on('room:removed', () => {
          this.opts.onRemoved?.('removed');
          this.patchUi({ fatal: 'removed' });
        });
        socket.on('room:closed', () => {
          this.patchUi({ fatal: 'closed' });
        });
        socket.on('room:replaced', () => {
          this.patchUi({ fatal: 'replaced' });
        });
        socket.on('question:result', () => {
          /* results come through the ack promise */
        });
        setTimeout(() => done(false), 13000);
      } catch {
        this.patchUi({ connecting: false, fatal: 'network' });
        done(false);
      }
    });
  }

  private doJoin(socket: Socket): Promise<boolean> {
    return new Promise((resolve) => {
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        resolve(ok);
      };
      const timeout = setTimeout(() => finish(false), 9000);
      const cb = (res: any) => {
        clearTimeout(timeout);
        if (!res || !res.ok) {
          if (!this.joinedOnce) {
            this.patchUi({ fatal: (res && res.error) || 'notfound', connecting: false });
          }
          finish(false);
          return;
        }
        this.joinedOnce = true;
        const meta = res.meta as RoomMeta;
        this.questions = res.questions || [];
        this.pid = res.pid || null;
        this.isHost = !!res.isHost;
        this.overview = this.initialOverview(meta);
        this.selId = this.initialSel(meta);
        this.resetPrediction();
        this.snaps = [];
        this.latest = null;
        this.lastOwn = null;
        this.frameEvents = [];
        this.map = null;
        this.mapVersion = -1;
        this.serverOffset = meta.serverNow - Date.now();
        this.meta = meta;
        this.ui = {
          ...this.ui,
          connected: true,
          connecting: false,
          fatal: null,
          meta,
          questions: this.questions,
          pid: this.pid,
          isHost: this.isHost,
          localStreak: this.localStreak,
          spectate: {
            overview: this.overview,
            selId: this.selId,
            focusId: this.resolveFocus().focusId,
          },
        };
        this.notify();
        // if the welcome came with a snapshot (reconnect), push it
        if (res.snap) this.onSnapshot(res.snap as Snapshot);
        finish(true);
      };
      if (this.opts.role === 'host' && this.joinedOnce === false) {
        socket.emit('host:join', { code: this.opts.code }, cb);
      } else if (this.opts.role === 'player' && this.opts.player) {
        socket.emit(
          'player:join',
          { code: this.opts.code, name: this.opts.player.name, skin: this.opts.player.skin, key: this.opts.player.key },
          cb,
        );
      } else {
        // reconnect as host
        socket.emit('host:join', { code: this.opts.code }, cb);
      }
    });
  }

  private initialOverview(meta: RoomMeta): boolean {
    if (!this.isHost) return false;
    if (meta.phase === 'lobby') return !(this.pid && meta.players.some((p) => p.id === this.pid));
    return false;
  }

  private initialSel(meta: RoomMeta): string | null {
    if (!this.isHost) return null;
    if (this.pid && meta.players.some((p) => p.id === this.pid)) return this.pid;
    return null;
  }

  /** Explicitly leave the room and close the socket. */
  leave(): void {
    try {
      this.socket?.emit('leave');
    } catch {
      /* ignore */
    }
    this.disconnect();
  }

  private emitZeroInput(): void {
    if (!this.socket || !this.socket.connected || !this.pid) return;
    this.inputSeq++;
    try {
      this.socket.emit('input', zeroInput(this.inputSeq));
    } catch {
      /* ignore */
    }
  }

  disconnect(): void {
    if (this.socket) {
      try {
        this.socket.emit('leave');
      } catch {
        /* ignore */
      }
      try {
        this.socket.disconnect();
      } catch {
        /* ignore */
      }
    }
    this.socket = null;
    this.destroyed = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.ro) this.ro.disconnect();
    this.ro = null;
    for (const fn of this.detachFns) fn();
    this.detachFns = [];
    if (this.renderer) {
      try {
        this.renderer.dispose();
      } catch {
        /* ignore */
      }
      this.renderer = null;
      this.rendererEngine = null;
    }
    this.listeners.clear();
  }

  // ─── meta updates ─────────────────────────────────────────────────────────

  private onMeta(meta: RoomMeta): void {
    const prev = this.meta;
    this.serverOffset = meta.serverNow - Date.now();
    this.meta = meta;
    this.isHost = this.ui.isHost;
    if (prev) {
      const prevPhase = prev.phase;
      if (meta.mapVersion !== prev.mapVersion) {
        this.map = null;
        this.mapVersion = -1;
        this.resetPrediction();
      }
      if (meta.phase !== prevPhase) {
        if (meta.phase === 'countdown') {
          this.resetPrediction();
          this.lastBeepSec = -1;
          if (this.isHost) {
            this.overview = false;
            if (this.selId && !meta.players.some((p) => p.id === this.selId)) this.selId = null;
          }
        } else if (meta.phase === 'playing') {
          this.resetPrediction();
          sfx.play('go');
        } else if (meta.phase === 'lobby') {
          this.resetPrediction();
          if (this.isHost) {
            const hasSelf = !!this.pid && meta.players.some((p) => p.id === this.pid);
            this.overview = !hasSelf;
            this.selId = hasSelf ? this.pid : null;
          }
          this.recentQ = [];
        } else if (meta.phase === 'ended') {
          this.resetPrediction();
          this.playEndSound(meta);
        }
      }
      // host player id may change
      if (this.isHost && meta.hostPlayerId && this.pid && meta.hostPlayerId !== this.pid) {
        // host rejoined on another tab (ignored)
      }
    }
    this.ui = {
      ...this.ui,
      meta,
      questions: this.questions,
      isHost: this.isHost,
      spectate: {
        overview: this.overview,
        selId: this.selId,
        focusId: this.resolveFocus().focusId,
      },
    };
    this.notify();
    this.pushHud(true);
  }

  private playEndSound(meta: RoomMeta): void {
    const rows = meta.results?.standings || [];
    if (!rows.length) return;
    if (this.pid) {
      const mine = rows.find((r) => r.id === this.pid);
      if (mine) sfx.play(mine.winner ? 'win' : 'lose');
    } else {
      sfx.play('win');
    }
  }

  private resetPrediction(): void {
    this.predInit = false;
    this.pending = [];
    this.errX = this.errY = this.errZ = 0;
    this.prevSentJump = false;
    this.prevPredJump = false;
  }

  // ─── snapshots ────────────────────────────────────────────────────────────

  private sfxVolumeFor(ev: FxEvent, snap: Snapshot): number {
    const loud = new Set(['goal', 'capture', 'finish', 'explode', 'storm', 'lava', 'super', 'nova', 'elim', 'score', 'bank', 'bomb_spawn', 'lap', 'qok']);
    if (loud.has(ev.t)) return 1;
    if (ev.p && ev.p === this.pid) return 1;
    if (ev.x !== undefined && ev.y !== undefined) {
      const d = Math.hypot(ev.x - this.followPos.x, ev.y - this.followPos.y);
      return clamp(1.05 - d / 13, 0.12, 1);
    }
    if (ev.p) {
      const pv = snap.players.find((q) => q.id === ev.p);
      if (pv) {
        const d = Math.hypot(pv.x - this.followPos.x, pv.y - this.followPos.y);
        return clamp(1.05 - d / 13, 0.12, 1);
      }
    }
    return 0.7;
  }

  private onSnapshot(snap: Snapshot): void {
    const recv = performance.now();
    this.snaps.push({ recv, snap });
    if (this.snaps.length > 26) this.snaps.splice(0, this.snaps.length - 26);
    const twoSecAgo = recv - 2200;
    while (this.snaps.length > 2 && this.snaps[0].recv < twoSecAgo) this.snaps.shift();
    this.latest = snap;

    // fx events: resolve positions for players and queue for renderer + sfx
    if (snap.fx && snap.fx.length) {
      for (const ev of snap.fx) {
        const e: FxEvent = { ...ev };
        if (e.p && e.x === undefined) {
          const pv = snap.players.find((q) => q.id === e.p);
          if (pv) {
            e.x = pv.x;
            e.y = pv.y;
            e.z = pv.z;
          }
        }
        this.frameEvents.push(e);
        if (e.t !== 'qok' && e.t !== 'qbad') {
          sfx.playFx(e.t, this.sfxVolumeFor(e, snap));
        }
      }
      if (this.frameEvents.length > 80) this.frameEvents.splice(0, this.frameEvents.length - 80);
    }

    // own view for prediction
    if (this.pid) {
      const view = snap.players.find((p) => p.id === this.pid) || null;
      this.lastOwn = view;
      if (view) {
        if (!view.alive) {
          this.predInit = false;
          this.pending = [];
        } else if (!this.predInit) {
          this.initPredFromView(view);
        } else {
          this.reconcile(view);
        }
      }
    }
  }

  private motionParams(view: PlayerView) {
    const meta = this.meta!;
    const engine = meta.game.engine;
    const blockVoid = meta.phase === 'lobby' || meta.phase === 'countdown';
    return {
      engine,
      speed: meta.game.speed * view.sp,
      radius: engine === '3d' ? 0.5 : 0.33,
      canJump: engine === '3d',
      blockVoid,
      slide: (view.st & ST_SLIDE) !== 0,
    };
  }

  private initPredFromView(view: PlayerView): void {
    this.pred = {
      x: view.x,
      y: view.y,
      z: view.z,
      vx: view.vx,
      vy: view.vy,
      vz: view.vz,
      grounded: this.meta?.game.engine === '3d' ? !!view.g : true,
      dir: view.dir,
      padT: 0,
    };
    this.pending = [];
    this.errX = this.errY = this.errZ = 0;
    this.prevPredJump = false;
    this.predInit = true;
  }

  private reconcile(view: PlayerView): void {
    if (!this.map) return;
    const ack = view.ack ?? 0;
    while (this.pending.length && this.pending[0].seq <= ack) this.pending.shift();
    const oldX = this.pred.x + this.errX;
    const oldY = this.pred.y + this.errY;
    const oldZ = this.pred.z + this.errZ;
    const actor: MotionActor = {
      x: view.x,
      y: view.y,
      z: view.z,
      vx: view.vx,
      vy: view.vy,
      vz: view.vz,
      grounded: this.meta?.game.engine === '3d' ? !!view.g : true,
      dir: view.dir,
      padT: this.pred.padT,
    };
    const params = this.motionParams(view);
    for (const pe of this.pending) {
      stepMotion(actor, { mx: pe.input.mx, my: pe.input.my, jump: pe.jumpEdge }, STEP, this.map, params);
    }
    const ex = oldX - actor.x;
    const ey = oldY - actor.y;
    const ez = oldZ - actor.z;
    this.pred = actor;
    if (Math.hypot(ex, ey) > 2.4) {
      this.errX = this.errY = this.errZ = 0;
    } else {
      this.errX = ex;
      this.errY = ey;
      this.errZ = ez;
    }
  }

  /** Local prediction advances every display frame for buttery-smooth control. */
  private simulateContinuous(now: number, dt: number): void {
    if (!this.map) return;
    const view = this.lastOwn;
    if (!view || !view.alive) return;
    const raw = this.readInput(now);
    const jumpEdge = raw.jump && !this.prevPredJump;
    this.prevPredJump = raw.jump;
    const params = this.motionParams(view);
    stepMotion(this.pred, { mx: raw.mx, my: raw.my, jump: jumpEdge }, dt, this.map, params);
  }

  // ─── input ────────────────────────────────────────────────────────────────

  setKey(code: string, down: boolean): void {
    if (down) this.keys.add(code);
    else this.keys.delete(code);
  }

  setJoystick(x: number, y: number): void {
    this.joy.x = clamp(x, -1, 1);
    this.joy.y = clamp(y, -1, 1);
  }

  setButton(name: 'atk' | 'dash' | 'sup', down: boolean): void {
    this.buttons[name] = down;
  }

  pressJump(): void {
    this.jumpPulseUntil = performance.now() + 90;
  }

  setMouseAttack(down: boolean): void {
    this.mouseAtk = down;
  }

  setInputDisabled(v: boolean): void {
    this.inputDisabled = v;
    if (v) {
      this.keys.clear();
      this.joy.x = 0;
      this.joy.y = 0;
      this.buttons.atk = this.buttons.dash = this.buttons.sup = false;
      this.mouseAtk = false;
      this.jumpPulseUntil = 0;
    }
  }

  private clearInputs(): void {
    this.keys.clear();
    this.joy.x = 0;
    this.joy.y = 0;
    this.buttons.atk = this.buttons.dash = this.buttons.sup = false;
    this.mouseAtk = false;
    this.jumpPulseUntil = 0;
  }

  private resolveFocus(): { overview: boolean; focusId: string | null } {
    const meta = this.meta;
    if (!meta) return { overview: true, focusId: null };
    if (!this.isHost) return { overview: false, focusId: this.pid };
    if (this.overview) return { overview: true, focusId: null };
    const players = meta.players;
    if (this.selId && players.some((p) => p.id === this.selId)) return { overview: false, focusId: this.selId };
    const auto = this.pid && players.some((p) => p.id === this.pid) ? this.pid : players.find((p) => !p.isBot && p.connected)?.id ?? players[0]?.id ?? null;
    return { overview: false, focusId: auto };
  }

  private canControl(): boolean {
    const meta = this.meta;
    if (!meta || !this.pid || this.inputDisabled) return false;
    if (meta.phase !== 'lobby' && meta.phase !== 'playing') return false;
    const f = this.resolveFocus();
    return !f.overview && f.focusId === this.pid;
  }

  /** Pure read of the current controls (used by both prediction and the 30 Hz network sampler). */
  private readInput(now: number): InputFrame {
    let mx = 0;
    let my = 0;
    const k = this.keys;
    if (k.has('KeyD') || k.has('ArrowRight')) mx += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1;
    if (k.has('KeyW') || k.has('ArrowUp')) my += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) my -= 1;
    mx += this.joy.x;
    my += this.joy.y;
    const len = Math.hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }
    const engine = this.meta?.game.engine || '2d';
    const space = k.has('Space');
    const atk = k.has('KeyJ') || k.has('KeyF') || this.mouseAtk || this.buttons.atk;
    const dash = k.has('KeyK') || k.has('ShiftLeft') || k.has('ShiftRight') || this.buttons.dash || (engine === '2d' && space && !this.inputDisabled);
    const jump = engine === '3d' && (space || now < this.jumpPulseUntil);
    const sup = k.has('KeyE') || k.has('KeyL') || this.buttons.sup;
    return { seq: 0, mx, my, atk, jump, dash, sup };
  }

  private buildInput(seq: number, now: number): InputFrame {
    if (!this.canControl()) return zeroInput(seq);
    const raw = this.readInput(now);
    raw.seq = seq;
    return raw;
  }

  private sampleInput(now: number): void {
    const meta = this.meta;
    const sock = this.socket;
    if (!meta || !sock || !sock.connected) return;
    if (!this.pid) return;
    this.inputSeq++;
    const frame = this.buildInput(this.inputSeq, now);
    if (meta.phase === 'lobby' || meta.phase === 'playing') {
      try {
        sock.emit('input', frame);
      } catch {
        /* ignore */
      }
      const jumpEdge = frame.jump && !this.prevSentJump;
      this.prevSentJump = frame.jump;
      if (this.canControl() && this.predInit) {
        this.pending.push({ seq: frame.seq, input: frame, jumpEdge });
        if (this.pending.length > 100) this.pending.shift();
      }
    }
  }

  // ─── questions ────────────────────────────────────────────────────────────

  pickQuestion(): ClientQuestion | null {
    const qs = this.questions;
    if (!qs.length) return null;
    let pool = qs.filter((q) => !this.recentQ.includes(q.id));
    if (!pool.length) {
      this.recentQ = [];
      pool = qs;
    }
    const q = pool[Math.floor(Math.random() * pool.length)];
    this.recentQ.push(q.id);
    if (this.recentQ.length > Math.min(10, Math.max(3, qs.length - 1))) this.recentQ.shift();
    return q;
  }

  answerCooldownLeft(): number {
    return Math.max(0, this.qCooldownUntil - Date.now());
  }

  answer(qid: string, answer: string): Promise<AnswerAck> {
    return new Promise((resolve) => {
      const sock = this.socket;
      if (!sock || !sock.connected) {
        resolve({ ok: false, error: 'offline' });
        return;
      }
      let done = false;
      const timer = setTimeout(() => {
        if (!done) {
          done = true;
          resolve({ ok: false, error: 'timeout' });
        }
      }, 4000);
      sock.emit('question:answer', { qid, answer }, (res: AnswerAck) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (res && res.ok) {
          this.qCooldownUntil = Date.now() + 1500;
          this.localStreak = res.correct ? res.streak || 0 : 0;
          this.ui = { ...this.ui, localStreak: this.localStreak };
          this.notify();
        }
        resolve(res || { ok: false, error: 'unknown' });
      });
    });
  }

  // ─── host actions ─────────────────────────────────────────────────────────

  hostEmit(event: string, payload: unknown = {}): Promise<any> {
    return new Promise((resolve) => {
      const sock = this.socket;
      if (!sock || !sock.connected) {
        resolve({ ok: false, error: 'offline' });
        return;
      }
      let done = false;
      const timer = setTimeout(() => {
        if (!done) {
          done = true;
          resolve({ ok: false, error: 'timeout' });
        }
      }, 5000);
      sock.emit(event, payload, (res: any) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(res || { ok: true });
      });
    });
  }

  setOverview(v: boolean): void {
    if (!this.isHost) return;
    this.overview = v;
    if (!v) {
      // pick a focus right away
      if (!this.selId || !this.meta?.players.some((p) => p.id === this.selId)) {
        this.selId = this.pid && this.meta?.players.some((p) => p.id === this.pid) ? this.pid : null;
      }
    }
    this.resetPrediction();
    this.syncSpectateUi();
    this.notify();
  }

  setSpectate(id: string | null): void {
    if (!this.isHost) return;
    this.selId = id;
    this.overview = false;
    this.resetPrediction();
    this.syncSpectateUi();
    this.notify();
  }

  cycleSpectate(dir: 1 | -1): void {
    const meta = this.meta;
    if (!meta || !this.isHost) return;
    const players = meta.players;
    if (!players.length) return;
    const cur = this.resolveFocus().focusId;
    const idx = players.findIndex((p) => p.id === cur);
    let next: number;
    if (idx < 0) next = 0;
    else next = (idx + dir + players.length) % players.length;
    this.setSpectate(players[next].id);
  }

  // ─── renderer & loop ──────────────────────────────────────────────────────

  attach(stage: HTMLElement | null, canvas2d: HTMLCanvasElement | null, host3d: HTMLElement | null): void {
    this.stage = stage;
    this.canvas2d = canvas2d;
    this.host3d = host3d;
    this.measure();
    if (typeof ResizeObserver !== 'undefined' && stage) {
      this.ro = new ResizeObserver(() => this.measure());
      this.ro.observe(stage);
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (isTypingTarget(e.target)) return;
      if (e.code === 'KeyQ' || e.code === 'Slash') {
        if (!isTypingTarget(e.target)) {
          if (this.onQuestionKey) {
            e.preventDefault();
            this.onQuestionKey();
          }
        }
        return;
      }
      if (e.code === 'Escape') {
        this.onEscapeKey?.();
        return;
      }
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      this.setKey(e.code, true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      this.setKey(e.code, false);
    };
    const onBlur = () => this.clearInputs();
    const onVis = () => {
      if (document.hidden) {
        this.clearInputs();
        this.emitZeroInput();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVis);
    this.detachFns.push(() => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVis);
    });
    this.lastNow = performance.now();
    const loop = (nowMs: number) => {
      if (this.destroyed) return;
      this.raf = requestAnimationFrame(loop);
      this.tick(nowMs);
    };
    this.raf = requestAnimationFrame(loop);
  }

  private measure(): void {
    if (!this.stage) return;
    const r = this.stage.getBoundingClientRect();
    this.width = Math.max(1, Math.round(r.width));
    this.height = Math.max(1, Math.round(r.height));
    const coarse = (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) || (navigator.maxTouchPoints || 0) > 0;
    this.dpr = Math.min(coarse ? 1.5 : 2, window.devicePixelRatio || 1);
  }

  private ensureRenderer(engine: '2d' | '3d'): void {
    if (this.renderer && this.rendererEngine === engine) return;
    if (this.renderer) {
      try {
        this.renderer.dispose();
      } catch {
        /* ignore */
      }
      this.renderer = null;
    }
    try {
      if (engine === '2d' && this.canvas2d) {
        this.renderer = new Renderer2D(this.canvas2d);
        this.rendererEngine = '2d';
      } else if (engine === '3d' && this.host3d) {
        this.renderer = new Renderer3D(this.host3d);
        this.rendererEngine = '3d';
      }
    } catch (err) {
      console.error('[maydan] renderer init failed', err);
      this.renderer = null;
      this.rendererEngine = null;
    }
  }

  private tick(nowMs: number): void {
    const now = performance.now();
    const dt = Math.min(0.06, Math.max(0.001, (now - this.lastNow) / 1000));
    this.lastNow = now;
    this.elapsed += dt;
    this.simTime += dt;

    const metaEarly = this.meta;
    // continuous local prediction at display refresh rate (reconciled on every server snapshot)
    if (metaEarly && this.map && this.canControl() && this.predInit && this.lastOwn && this.lastOwn.alive) {
      const pdt = Math.min(0.05, dt);
      this.simulateContinuous(now, pdt);
    }
    // network input frames at 30 Hz
    this.sendAcc += dt;
    let steps = 0;
    while (this.sendAcc >= STEP && steps < 3) {
      this.sampleInput(now);
      this.sendAcc -= STEP;
      steps++;
    }
    if (steps >= 3) this.sendAcc = 0;

    // decay prediction error offset
    const dec = Math.exp(-dt * 11);
    this.errX *= dec;
    this.errY *= dec;
    this.errZ *= dec;
    if (Math.abs(this.errX) < 0.002) this.errX = 0;
    if (Math.abs(this.errY) < 0.002) this.errY = 0;
    if (Math.abs(this.errZ) < 0.002) this.errZ = 0;

    // countdown beeps
    const meta = this.meta;
    if (meta && meta.phase === 'countdown' && meta.countdownEnds) {
      const rem = (meta.countdownEnds - (Date.now() + this.serverOffset)) / 1000;
      const sec = Math.ceil(rem);
      if (sec >= 1 && sec <= 3 && sec !== this.lastBeepSec) {
        this.lastBeepSec = sec;
        sfx.play('countdown');
      }
    }

    if (meta && this.snaps.length > 0 && this.width > 0 && this.height > 0) {
      this.ensureRenderer(meta.game.engine);
      if (this.renderer) {
        const frame = this.buildFrame(meta, now, dt);
        if (frame) {
          try {
            this.renderer.render(frame);
          } catch (err) {
            if (!this.warnedRender) {
              this.warnedRender = true;
              console.error('[maydan] render error', err);
            }
          }
        }
      }
    }

    // throttled HUD push
    if (now - this.lastHudPush > 110) {
      this.lastHudPush = now;
      this.pushHud(false);
    }
  }
  private warnedRender = false;

  private buildFrame(meta: RoomMeta, now: number, dt: number): RFFrame | null {
    const latestEntry = this.snaps[this.snaps.length - 1];
    const latest = latestEntry.snap;
    if (this.mapVersion !== meta.mapVersion || !this.map) {
      this.map = meta.map;
      this.mapVersion = meta.mapVersion;
      this.resetPrediction();
    }
    const map = this.map;
    if (!map) return null;
    // interpolation pair
    const rt = now - INTERP_DELAY_MS;
    const s = this.snaps;
    let a = s[0].snap;
    let b = latest;
    let t = 1;
    if (s.length === 1 || rt <= s[0].recv) {
      a = s[0].snap;
      b = s[0].snap;
      t = 0;
    } else {
      let found = false;
      for (let i = 0; i < s.length - 1; i++) {
        if (rt >= s[i].recv && rt <= s[i + 1].recv) {
          const span = s[i + 1].recv - s[i].recv || 1;
          a = s[i].snap;
          b = s[i + 1].snap;
          t = clamp((rt - s[i].recv) / span, 0, 1);
          found = true;
          break;
        }
      }
      if (!found) {
        a = s[s.length - 2].snap;
        b = s[s.length - 1].snap;
        const span = s[s.length - 1].recv - s[s.length - 2].recv || 1;
        t = clamp(1 + (rt - s[s.length - 1].recv) / span, 1, 1.2);
      }
    }
    const aMap = new Map<string, PlayerView>();
    for (const p of a.players) aMap.set(p.id, p);
    const aBolt = new Map<string, BoltView>();
    for (const bl of a.bolts) aBolt.set(bl.id, bl);

    const f = this.resolveFocus();
    const focusId = f.focusId;
    const controlled = this.canControl();
    const predOK = this.predInit && controlled && (meta.phase === 'playing' || meta.phase === 'lobby') && !!this.lastOwn?.alive && latest.players.some((p) => p.id === this.pid && p.alive);

    const players: RFPlayer[] = [];
    for (const p of b.players) {
      const pa = aMap.get(p.id);
      let x = p.x;
      let y = p.y;
      let z = p.z;
      let vx = p.vx;
      let vy = p.vy;
      let vz = p.vz;
      let dir = p.dir;
      if (pa && pa.alive === p.alive) {
        x = lerp(pa.x, p.x, t);
        y = lerp(pa.y, p.y, t);
        z = lerp(pa.z, p.z, t);
        vx = lerp(pa.vx, p.vx, t);
        vy = lerp(pa.vy, p.vy, t);
        vz = lerp(pa.vz, p.vz, t);
        dir = lerpAngle(pa.dir, p.dir, Math.min(1, t));
      }
      const rp: RFPlayer = {
        id: p.id,
        name: p.n,
        skin: p.sk,
        isBot: p.b,
        connected: p.con,
        team: p.team,
        x,
        y,
        z,
        vx,
        vy,
        vz,
        dir,
        hp: p.hp,
        maxHp: p.mhp,
        alive: p.alive,
        score: p.score,
        qs: p.qs,
        sup: p.sup,
        st: p.st,
        anim: p.anim,
        sp: p.sp,
        grounded: !!p.g,
        ex: p.ex,
        isLocal: p.id === this.pid,
      };
      if (p.id === this.pid && predOK) {
        rp.x = this.pred.x + this.errX;
        rp.y = this.pred.y + this.errY;
        rp.z = this.pred.z + (this.errZ || 0);
        rp.vx = this.pred.vx;
        rp.vy = this.pred.vy;
        rp.vz = this.pred.vz;
        rp.dir = this.pred.dir;
        rp.grounded = this.pred.grounded;
      }
      players.push(rp);
    }
    const bolts: BoltView[] = [];
    for (const bl of latest.bolts) {
      const ba = aBolt.get(bl.id);
      if (ba && t < 1.05) {
        bolts.push({
          ...bl,
          x: lerp(ba.x, bl.x, t),
          y: lerp(ba.y, bl.y, t),
          z: lerp(ba.z, bl.z, t),
        });
      } else if (ba && t > 1) {
        // linear extrapolation
        const lead = (t - 1) * 0.033;
        bolts.push({ ...bl, x: bl.x + bl.vx * lead, y: bl.y + bl.vy * lead, z: bl.z + bl.vz * lead });
      } else {
        bolts.push(bl);
      }
    }
    let follow: RFPlayer | null = focusId ? players.find((p) => p.id === focusId) || null : null;
    let overview = f.overview || !focusId;
    if (!overview && !follow) {
      // followed player vanished: fall back to overview for this frame
      overview = true;
      follow = null;
    }
    if (follow) {
      this.followPos.x = follow.x;
      this.followPos.y = follow.y;
    } else {
      this.followPos.x = map.w / 2;
      this.followPos.y = map.h / 2;
    }
    const events = this.frameEvents;
    this.frameEvents = [];
    const countdownT = meta.phase === 'countdown' && meta.countdownEnds ? Math.max(0, (meta.countdownEnds - (Date.now() + this.serverOffset)) / 1000) : 0;

    return {
      dt,
      time: this.elapsed,
      phase: meta.phase,
      engine: meta.game.engine,
      gameId: meta.gameId,
      map,
      mapVersion: meta.mapVersion,
      players,
      localId: this.pid,
      focusId: follow ? follow.id : null,
      overview,
      follow,
      bolts,
      pickups: latest.pickups,
      zones: latest.zones,
      mode: latest.mode,
      events,
      teamsOn: meta.settings.teams && meta.game.teams !== 'none',
      lobby: meta.phase === 'lobby',
      countdownT,
      width: this.width,
      height: this.height,
      dpr: this.dpr,
    };
  }

  // ─── HUD ──────────────────────────────────────────────────────────────────

  private pushHud(force: boolean): void {
    const meta = this.meta;
    const snap = this.latest;
    if (!meta) return;
    const playersSrc = snap?.players || [];
    const players: UiPlayer[] = playersSrc.map((p) => ({
      id: p.id,
      name: p.n,
      skin: p.sk,
      isBot: p.b,
      connected: p.con,
      team: p.team,
      score: p.score,
      qs: p.qs,
      alive: p.alive,
      hp: p.hp,
      maxHp: p.mhp,
      sup: p.sup,
      st: p.st,
      ex: p.ex,
    }));
    players.sort((x, y) => y.score - x.score || y.qs - x.qs);
    const f = this.resolveFocus();
    const fv = f.focusId ? playersSrc.find((p) => p.id === f.focusId) || null : null;
    const local = this.pid ? playersSrc.find((p) => p.id === this.pid) || null : null;
    const mode = snap?.mode || {};
    const countdownT = meta.phase === 'countdown' && meta.countdownEnds ? Math.max(0, (meta.countdownEnds - (Date.now() + this.serverOffset)) / 1000) : 0;
    const hud: HudView = {
      focusId: f.focusId,
      focusName: fv ? fv.n : meta.hostName,
      focusSkin: fv ? fv.sk : 'omar',
      focusAlive: fv ? fv.alive : true,
      focusIsLocal: !!f.focusId && f.focusId === this.pid,
      focusTeam: fv ? fv.team : -1,
      hp: fv ? fv.hp : 0,
      maxHp: fv ? fv.mhp : 100,
      sup: fv ? fv.sup : 0,
      st: fv ? fv.st : 0,
      score: fv ? fv.score : 0,
      qs: fv ? fv.qs : 0,
      timeLeft: typeof mode.timeLeft === 'number' ? mode.timeLeft : Math.max(0, meta.settings.durationSec - (meta.startedAt ? (Date.now() + this.serverOffset - meta.startedAt) / 1000 : 0)),
      mode,
      players,
      countdownT,
      localId: this.pid,
      localAlive: local ? local.alive : false,
      localSup: local ? local.sup : 0,
      localHp: local ? local.hp : 0,
      localMaxHp: local ? local.mhp : 100,
      localScore: local ? local.score : 0,
    };
    if (!force) {
      // avoid re-render storms: only push every ~110ms (caller throttles) — compare shallow count & important fields
      this.hud = hud;
      this.ui = { ...this.ui, hud };
      this.notify();
    } else {
      this.hud = hud;
      this.ui = { ...this.ui, hud };
      this.notify();
    }
  }
}
