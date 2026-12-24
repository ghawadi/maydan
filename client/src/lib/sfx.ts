// Procedural sound effects engine (Web Audio API). Sound effects only — no music.
// Every sound is synthesized in the browser so there are zero audio assets.

type OscType = OscillatorType;

class SfxEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private lastPlay: Record<string, number> = {};
  enabled = true;

  constructor() {
    try {
      const saved = localStorage.getItem('maydan_sound');
      if (saved === 'off') this.enabled = false;
    } catch {
      /* ignore */
    }
  }

  /** Must be called from a user gesture at least once. */
  unlock(): void {
    if (!this.ctx) {
      try {
        const AC = window.AudioContext || (window as any).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.enabled ? 0.55 : 0;
        this.master.connect(this.ctx.destination);
        // 1s of white noise
        const len = Math.floor(this.ctx.sampleRate * 1.0);
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        this.noiseBuf = buf;
      } catch {
        this.ctx = null;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setEnabled(v: boolean): void {
    this.enabled = v;
    try {
      localStorage.setItem('maydan_sound', v ? 'on' : 'off');
    } catch {
      /* ignore */
    }
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(v ? 0.55 : 0, this.ctx.currentTime, 0.02);
    }
  }

  private tone(freq: number, dur: number, type: OscType = 'sine', vol = 0.25, freqEnd?: number, delay = 0, attack = 0.005): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (freqEnd !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  private noise(dur: number, vol = 0.2, filter: BiquadFilterType = 'lowpass', f0 = 1200, f1?: number, delay = 0, q = 1): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || !this.noiseBuf) return;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const flt = ctx.createBiquadFilter();
    flt.type = filter;
    flt.Q.value = q;
    flt.frequency.setValueAtTime(Math.max(40, f0), t0);
    if (f1 !== undefined) flt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(master);
    src.start(t0);
    src.stop(t0 + dur + 0.04);
  }

  private arp(freqs: number[], step = 0.07, dur = 0.14, type: OscType = 'triangle', vol = 0.2, delay = 0): void {
    freqs.forEach((f, i) => this.tone(f, dur, type, vol, undefined, delay + i * step));
  }

  /** Play a named UI or gameplay sound. */
  play(name: string, vol = 1): void {
    if (!this.enabled) return;
    if (!this.ctx) return;
    if (vol <= 0.02) return;
    const now = performance.now();
    if (now - (this.lastPlay[name] || 0) < 28) return;
    this.lastPlay[name] = now;
    const v = Math.min(1.2, vol);
    switch (name) {
      // ── UI ──
      case 'ui':
        this.tone(680, 0.045, 'triangle', 0.12 * v, 920);
        break;
      case 'uiBack':
        this.tone(480, 0.05, 'triangle', 0.1 * v, 320);
        break;
      case 'toggle':
        this.tone(520, 0.05, 'sine', 0.1 * v, 760);
        break;
      case 'join':
        this.arp([523, 659, 784], 0.06, 0.12, 'triangle', 0.16 * v);
        break;
      case 'leave':
        this.arp([523, 392], 0.07, 0.12, 'triangle', 0.14 * v);
        break;
      case 'error':
        this.tone(220, 0.14, 'square', 0.1 * v, 160);
        break;
      // ── round flow ──
      case 'countdown':
        this.tone(520, 0.14, 'square', 0.14 * v, 500);
        break;
      case 'go':
        this.tone(880, 0.3, 'square', 0.16 * v, 900);
        this.tone(1320, 0.32, 'triangle', 0.14 * v, 1320, 0.02);
        break;
      case 'win':
        this.arp([523, 659, 784, 1046, 1318], 0.11, 0.28, 'triangle', 0.22 * v);
        this.arp([523, 659, 784, 1046, 1318], 0.11, 0.3, 'sine', 0.12 * v, 0.01);
        break;
      case 'lose':
        this.arp([392, 330, 262], 0.14, 0.24, 'triangle', 0.16 * v);
        break;
      case 'superReady':
        this.arp([880, 1175, 1568], 0.06, 0.16, 'sine', 0.16 * v);
        break;
      case 'beep':
        this.tone(660, 0.07, 'square', 0.1 * v, 660);
        break;
      case 'bombTick':
        this.tone(1250, 0.035, 'square', 0.1 * v, 1250);
        break;
      // ── combat ──
      case 'hit':
        this.noise(0.07, 0.22 * v, 'bandpass', 1400, 600, 0, 0.8);
        this.tone(190, 0.1, 'square', 0.16 * v, 90);
        break;
      case 'splat':
        this.noise(0.14, 0.2 * v, 'lowpass', 1400, 500);
        this.tone(320, 0.1, 'sine', 0.14 * v, 130);
        break;
      case 'pop':
        this.tone(520, 0.08, 'sine', 0.14 * v, 180);
        break;
      case 'swing':
        this.noise(0.1, 0.14 * v, 'bandpass', 500, 1800, 0, 1.2);
        break;
      case 'shove':
        this.tone(160, 0.13, 'square', 0.16 * v, 70);
        this.noise(0.08, 0.16 * v, 'lowpass', 900, 300);
        break;
      case 'throw':
      case 'shoot':
        this.tone(900, 0.09, 'triangle', 0.13 * v, 340);
        this.noise(0.04, 0.08 * v, 'highpass', 1600);
        break;
      case 'tag':
        this.tone(660, 0.09, 'triangle', 0.2 * v, 990);
        this.tone(1320, 0.07, 'sine', 0.12 * v, 1320, 0.05);
        break;
      case 'pulse':
        this.tone(880, 0.16, 'sawtooth', 0.09 * v, 200);
        this.noise(0.12, 0.1 * v, 'bandpass', 2200, 600, 0, 1.5);
        break;
      case 'pulsehit':
        this.tone(330, 0.1, 'square', 0.12 * v, 160);
        break;
      case 'dash':
        this.noise(0.17, 0.16 * v, 'bandpass', 500, 2200, 0, 1.4);
        break;
      case 'kick':
        this.tone(150, 0.15, 'sine', 0.26 * v, 55);
        this.noise(0.06, 0.16 * v, 'lowpass', 900, 300);
        break;
      case 'bump':
        this.tone(220, 0.08, 'sine', 0.12 * v, 100);
        break;
      case 'bounce':
        this.tone(260, 0.09, 'sine', 0.1 * v, 130);
        break;
      case 'super':
        this.tone(220, 0.34, 'sawtooth', 0.12 * v, 960);
        this.noise(0.3, 0.14 * v, 'bandpass', 400, 3000, 0.02, 1.3);
        this.arp([660, 880, 1320], 0.05, 0.18, 'triangle', 0.14 * v, 0.16);
        break;
      case 'nova':
        this.noise(0.36, 0.3 * v, 'lowpass', 1600, 160);
        this.tone(110, 0.36, 'sine', 0.24 * v, 42);
        break;
      case 'explode':
        this.noise(0.65, 0.42 * v, 'lowpass', 2000, 110);
        this.tone(80, 0.55, 'sine', 0.34 * v, 28);
        this.noise(0.12, 0.22 * v, 'highpass', 1800);
        break;
      case 'fall':
        this.tone(640, 0.38, 'sine', 0.18 * v, 110);
        break;
      case 'elim':
        this.arp([392, 311, 233], 0.09, 0.16, 'square', 0.1 * v);
        break;
      case 'cool':
        this.noise(0.35, 0.15 * v, 'bandpass', 2400, 700, 0, 1.1);
        this.tone(1200, 0.2, 'sine', 0.08 * v, 500);
        break;
      // ── pickups ──
      case 'pickup':
        this.tone(660, 0.08, 'sine', 0.16 * v, 1100);
        break;
      case 'coin':
        this.tone(1320, 0.06, 'triangle', 0.14 * v, 1320);
        this.tone(1760, 0.09, 'triangle', 0.13 * v, 1760, 0.045);
        break;
      case 'steal':
        this.arp([880, 660, 440], 0.05, 0.08, 'triangle', 0.14 * v);
        break;
      case 'bank':
        this.arp([1318, 1568, 1976, 2637], 0.055, 0.14, 'triangle', 0.15 * v);
        this.noise(0.12, 0.07 * v, 'highpass', 3000, undefined, 0.1);
        break;
      case 'bonus':
        this.arp([988, 1318, 1568], 0.06, 0.12, 'sine', 0.14 * v);
        break;
      case 'crate':
        this.noise(0.12, 0.18 * v, 'bandpass', 900, 400, 0, 1.5);
        this.arp([440, 554, 659], 0.05, 0.1, 'triangle', 0.12 * v, 0.04);
        break;
      case 'rapid':
        this.tone(700, 0.06, 'square', 0.1 * v, 1300);
        this.tone(700, 0.06, 'square', 0.1 * v, 1300, 0.07);
        this.tone(700, 0.08, 'square', 0.1 * v, 1500, 0.14);
        break;
      case 'heal':
        this.tone(520, 0.2, 'sine', 0.14 * v, 800);
        this.tone(780, 0.22, 'sine', 0.09 * v, 1040, 0.06);
        break;
      case 'shield':
        this.tone(440, 0.2, 'triangle', 0.14 * v, 660);
        this.noise(0.2, 0.07 * v, 'highpass', 2500);
        break;
      case 'tp':
        this.tone(380, 0.2, 'sine', 0.14 * v, 1700);
        this.tone(1500, 0.22, 'sine', 0.09 * v, 320, 0.08);
        break;
      case 'spawn':
        this.tone(320, 0.14, 'sine', 0.1 * v, 640);
        break;
      // ── objectives ──
      case 'capture':
        this.arp([392, 523, 659, 784], 0.075, 0.16, 'triangle', 0.2 * v);
        break;
      case 'score':
        this.arp([784, 988], 0.07, 0.13, 'triangle', 0.18 * v);
        break;
      case 'goal':
        this.arp([523, 659, 784, 1046, 1318, 1568], 0.09, 0.22, 'triangle', 0.22 * v);
        this.noise(0.45, 0.1 * v, 'lowpass', 1800, 800, 0.05);
        break;
      case 'flag_take':
        this.arp([659, 880, 1100], 0.05, 0.1, 'triangle', 0.18 * v);
        break;
      case 'flag_drop':
        this.arp([440, 330], 0.07, 0.11, 'triangle', 0.16 * v);
        break;
      case 'flag_return':
        this.arp([523, 659, 784], 0.06, 0.12, 'triangle', 0.16 * v);
        break;
      case 'crown_take':
        this.arp([784, 988, 1175, 1568], 0.055, 0.16, 'triangle', 0.18 * v);
        break;
      case 'crown_drop':
        this.arp([988, 784, 523], 0.06, 0.12, 'triangle', 0.16 * v);
        break;
      case 'lap':
        this.arp([659, 880], 0.07, 0.12, 'square', 0.1 * v);
        break;
      case 'gate':
        this.tone(784, 0.07, 'sine', 0.12 * v, 1175);
        break;
      case 'finish':
        this.arp([523, 659, 784, 1046, 1318, 1568], 0.08, 0.24, 'triangle', 0.2 * v);
        break;
      case 'fuse_beep':
        this.tone(1040, 0.05, 'square', 0.1 * v, 1040);
        break;
      case 'bomb_take':
        this.tone(200, 0.16, 'sawtooth', 0.14 * v, 420);
        this.noise(0.1, 0.12 * v, 'bandpass', 700, 1200);
        break;
      case 'bomb_pass':
        this.tone(520, 0.09, 'triangle', 0.16 * v, 900);
        this.noise(0.08, 0.12 * v, 'lowpass', 900, 500);
        break;
      case 'storm':
        this.noise(0.9, 0.2 * v, 'lowpass', 220, 120);
        this.tone(70, 0.9, 'sawtooth', 0.1 * v, 55);
        break;
      case 'lava':
        this.noise(0.6, 0.16 * v, 'lowpass', 180, 90);
        this.tone(60, 0.5, 'sine', 0.18 * v, 40);
        break;
      case 'switch':
        this.tone(520, 0.06, 'sine', 0.1 * v, 720);
        break;
      // ── questions ──
      case 'qok':
        this.arp([659, 784, 1046], 0.065, 0.16, 'triangle', 0.18 * v);
        break;
      case 'qbad':
        this.arp([311, 233], 0.09, 0.16, 'square', 0.1 * v);
        break;
      default:
        this.tone(600, 0.05, 'sine', 0.08 * v);
    }
  }

  /** Map a server fx event type to a sound, with distance-based volume. */
  playFx(type: string, vol = 1): void {
    const map: Record<string, string> = {
      hit: 'hit',
      splat: 'splat',
      pop: 'pop',
      death: 'elim',
      throw: 'throw',
      shoot: 'shoot',
      swing: 'swing',
      shove: 'shove',
      tag: 'tag',
      capture: 'capture',
      score: 'score',
      goal: 'goal',
      kick: 'kick',
      bump: 'bump',
      pickup: 'pickup',
      coin: 'coin',
      steal: 'steal',
      bank: 'bank',
      bonus: 'bonus',
      crate: 'crate',
      rapid: 'rapid',
      heal: 'heal',
      shield: 'shield',
      super: 'super',
      nova: 'nova',
      dash: 'dash',
      explode: 'explode',
      fall: 'fall',
      tp: 'tp',
      spawn: 'spawn',
      flag_take: 'flag_take',
      flag_drop: 'flag_drop',
      flag_return: 'flag_return',
      crown_take: 'crown_take',
      crown_drop: 'crown_drop',
      pulse: 'pulse',
      pulsehit: 'pulsehit',
      lap: 'lap',
      gate: 'gate',
      finish: 'finish',
      elim: 'elim',
      storm: 'storm',
      stormhit: 'hit',
      lava: 'lava',
      bomb_take: 'bomb_take',
      bomb_pass: 'bomb_pass',
      bomb_spawn: 'beep',
      tick: 'bombTick',
      cool: 'cool',
      qok: 'qok',
      qbad: 'qbad',
      fuse: 'fuse_beep',
    };
    const s = map[type];
    if (s) this.play(s, vol);
  }
}

export const sfx = new SfxEngine();
