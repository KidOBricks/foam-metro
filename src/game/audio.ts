import type { BlasterMod } from './blaster';

const PENTATONIC_HZ = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98];

/**
 * Mastered procedural Foley & Arcade Web Audio synthesizer:
 * - DynamicsCompressorNode limiter prevents clipping in Minigun/Scatter
 * - Underground tiled subway reverb tail + subtle station HVAC ambience
 * - Organic +/-7% pitch variation, live Mega-Dart charge hum, Boss whistle, and Parry ding
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private chargeOsc: OscillatorNode | null = null;
  private chargeGain: GainNode | null = null;
  private muted: boolean;

  constructor() {
    this.muted = localStorage.getItem('foam-metro-muted') === '1';
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    localStorage.setItem('foam-metro-muted', m ? '1' : '0');
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.02);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    if (!this.muted) this.unlock();
    return this.muted;
  }

  public unlock(): void {
    if (this.muted) return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.setupGraph(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private setupGraph(ctx: AudioContext): void {
    // Master brickwall-style compressor/limiter so rapid Scatter + Minigun never clips
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.knee.value = 10;
    comp.ratio.value = 6;
    comp.attack.value = 0.004;
    comp.release.value = 0.12;
    comp.connect(ctx.destination);

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.85;
    master.connect(comp);
    this.masterGain = master;

    const dry = ctx.createGain();
    dry.gain.value = 0.88;
    dry.connect(master);
    this.dryGain = dry;

    // Subway concourse reverb impulse
    const convolver = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 0.58);
    const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.8) * 0.36;
      }
    }
    convolver.buffer = impulse;

    const wetFilter = ctx.createBiquadFilter();
    wetFilter.type = 'lowpass';
    wetFilter.frequency.value = 2400;

    const wet = ctx.createGain();
    wet.gain.value = 0.22;
    wet.connect(convolver);
    convolver.connect(wetFilter);
    wetFilter.connect(master);
    this.reverbSend = wet;

    // Reusable noise buffer
    const nLen = Math.floor(ctx.sampleRate * 0.5);
    const nBuf = ctx.createBuffer(1, nLen, ctx.sampleRate);
    const nData = nBuf.getChannelData(0);
    for (let i = 0; i < nLen; i++) nData[i] = Math.random() * 2 - 1;
    this.noiseBuffer = nBuf;

    // Subtle warm underground concourse ambience (-30 dB)
    const amb = ctx.createBufferSource();
    amb.buffer = nBuf;
    amb.loop = true;
    const ambLp = ctx.createBiquadFilter();
    ambLp.type = 'lowpass';
    ambLp.frequency.value = 140;
    const ambG = ctx.createGain();
    ambG.gain.value = 0.025;
    amb.connect(ambLp);
    ambLp.connect(ambG);
    ambG.connect(master);
    amb.start();

    // Live Mega-Dart Charge Hum oscillator (silent until charging)
    const cOsc = ctx.createOscillator();
    const cGain = ctx.createGain();
    cOsc.type = 'triangle';
    cOsc.frequency.value = 220;
    cGain.gain.value = 0;
    cOsc.connect(cGain);
    cGain.connect(master);
    cOsc.start();
    this.chargeOsc = cOsc;
    this.chargeGain = cGain;
  }

  private ready(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) this.unlock();
    if (!this.ctx || this.ctx.state !== 'running' || !this.dryGain) return null;
    return this.ctx;
  }

  private route(node: AudioNode, wetAmount = 0.22): void {
    if (this.dryGain) node.connect(this.dryGain);
    if (this.reverbSend && wetAmount > 0) {
      const g = this.ctx!.createGain();
      g.gain.value = wetAmount;
      node.connect(g);
      g.connect(this.reverbSend);
    }
  }

  private jitter(): number {
    return 0.93 + Math.random() * 0.14;
  }

  /** Live rising turbine hum while holding Mega-Dart charge */
  public updateChargeHum(ratio: number): void {
    if (!this.ctx || !this.chargeOsc || !this.chargeGain) return;
    const now = this.ctx.currentTime;
    if (this.muted || ratio <= 0.04) {
      this.chargeGain.gain.setTargetAtTime(0, now, 0.03);
      return;
    }
    this.chargeOsc.frequency.setTargetAtTime(190 + ratio * 520, now, 0.04);
    this.chargeGain.gain.setTargetAtTime(0.06 + ratio * 0.08, now, 0.04);
  }

  /** Layered foam blaster THWOP with organic +/-7% pitch variation */
  public playShot(opts: { frenzy: boolean; isMega: boolean; mod: BlasterMod }): void {
    const ctx = this.ready();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const j = this.jitter();

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = opts.isMega ? 'sawtooth' : 'triangle';
    const startHz = (opts.isMega ? 195 : opts.mod === 'minigun' ? 305 : opts.frenzy ? 285 : 235) * j;
    const endHz = (opts.isMega ? 40 : 62) * j;
    const dur = opts.isMega ? 0.24 : 0.105;

    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(endHz, now + dur);

    g.gain.setValueAtTime(opts.isMega ? 0.34 : 0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.02);

    osc.connect(g);
    this.route(g, opts.isMega ? 0.5 : 0.2);
    osc.start(now);
    osc.stop(now + dur + 0.03);

    // Crisp filtered air-piston snap transient (no 8-bit square beep!)
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime((opts.isMega ? 950 : 1750) * j, now);
    bp.Q.value = 1.8;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(opts.isMega ? 0.28 : 0.18, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + (opts.isMega ? 0.15 : 0.055));
    noise.connect(bp);
    bp.connect(ng);
    this.route(ng, 0.28);
    noise.start(now);
    noise.stop(now + (opts.isMega ? 0.16 : 0.065));
  }

  public playChargeReady(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    [659.25, 987.77].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + i * 0.05);
      g.gain.setValueAtTime(0.14, now + i * 0.05);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.05 + 0.18);
      osc.connect(g);
      this.route(g, 0.45);
      osc.start(now + i * 0.05);
      osc.stop(now + i * 0.05 + 0.2);
    });
  }

  public playBossWhistle(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Authentic dual-tone brass subway conductor whistle!
    for (const f of [1380, 1540]) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.linearRampToValueAtTime(f * 1.04, now + 0.12);
      osc.frequency.linearRampToValueAtTime(f * 0.98, now + 0.42);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.14, now + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
      osc.connect(g);
      this.route(g, 0.7);
      osc.start(now);
      osc.stop(now + 0.5);
    }
  }

  public playParry(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    [1046.5, 1567.98].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + i * 0.04);
      g.gain.setValueAtTime(0.18, now + i * 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.04 + 0.22);
      osc.connect(g);
      this.route(g, 0.5);
      osc.start(now + i * 0.04);
      osc.stop(now + i * 0.04 + 0.24);
    });
  }

  public playDash(): void {
    const ctx = this.ready();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(380, now);
    filter.frequency.exponentialRampToValueAtTime(1450, now + 0.14);
    filter.Q.value = 2.0;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.2, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    src.connect(filter);
    filter.connect(g);
    this.route(g, 0.2);
    src.start(now);
    src.stop(now + 0.2);
  }

  public playReload(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    for (const step of [
      { t: 0, f: 480 },
      { t: 0.075, f: 640 },
      { t: 0.19, f: 880 },
      { t: 0.29, f: 1120 },
    ]) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(step.f, now + step.t);
      g.gain.setValueAtTime(0.08, now + step.t);
      g.gain.exponentialRampToValueAtTime(0.001, now + step.t + 0.045);
      osc.connect(g);
      this.route(g, 0.15);
      osc.start(now + step.t);
      osc.stop(now + step.t + 0.05);
    }
  }

  public playWallThwack(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const j = this.jitter();
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280 * j, now);
    osc.frequency.exponentialRampToValueAtTime(110 * j, now + 0.045);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(g);
    this.route(g, 0.35);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playUmbrellaBoing(broke: boolean): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(broke ? 520 : 210, now);
    osc.frequency.exponentialRampToValueAtTime(broke ? 130 : 480, now + 0.12);
    osc.frequency.exponentialRampToValueAtTime(broke ? 880 : 280, now + 0.24);
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(g);
    this.route(g, 0.4);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  public playSignClang(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    [680, 1020, 1590].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now);
      g.gain.setValueAtTime(0.1 / (i + 1), now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc.connect(g);
      this.route(g, 0.65);
      osc.start(now);
      osc.stop(now + 0.38);
    });
  }

  public playVendingClunk(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    [330, 523.25, 659.25, 1046.5].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = i === 0 ? 'square' : 'triangle';
      osc.frequency.setValueAtTime(f, now + i * 0.065);
      g.gain.setValueAtTime(i === 0 ? 0.12 : 0.16, now + i * 0.065);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.065 + 0.22);
      osc.connect(g);
      this.route(g, 0.45);
      osc.start(now + i * 0.065);
      osc.stop(now + i * 0.065 + 0.24);
    });
  }

  /** Wet jelly squish + clamped ascending pentatonic combo chime (never wraps downward!) */
  public playGhostHit(streak: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const j = this.jitter();

    const squish = ctx.createOscillator();
    const sg = ctx.createGain();
    squish.type = 'sine';
    squish.frequency.setValueAtTime(290 * j, now);
    squish.frequency.exponentialRampToValueAtTime(590 * j, now + 0.065);
    squish.frequency.exponentialRampToValueAtTime(340 * j, now + 0.13);
    sg.gain.setValueAtTime(0.2, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    squish.connect(sg);
    this.route(sg, 0.25);
    squish.start(now);
    squish.stop(now + 0.16);

    const idx = Math.min(PENTATONIC_HZ.length - 1, Math.max(0, streak));
    const bell = ctx.createOscillator();
    const bg = ctx.createGain();
    bell.type = 'triangle';
    bell.frequency.setValueAtTime(PENTATONIC_HZ[idx], now);
    bg.gain.setValueAtTime(0.14, now);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    bell.connect(bg);
    this.route(bg, 0.4);
    bell.start(now);
    bell.stop(now + 0.22);
  }

  public playGhostPop(bigBoss = false): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;

    const pop = ctx.createOscillator();
    const pg = ctx.createGain();
    pop.type = 'sine';
    pop.frequency.setValueAtTime(220, now);
    pop.frequency.exponentialRampToValueAtTime(940, now + 0.06);
    pg.gain.setValueAtTime(0.25, now);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    pop.connect(pg);
    this.route(pg, 0.35);
    pop.start(now);
    pop.stop(now + 0.09);

    const chord = bigBoss ? [523.25, 659.25, 783.99, 1046.5, 1318.5] : [587.33, 739.99, 880];
    chord.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.03);
      g.gain.setValueAtTime(0.16, now + idx * 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.03 + 0.28);
      osc.connect(g);
      this.route(g, 0.55);
      osc.start(now + idx * 0.03);
      osc.stop(now + idx * 0.03 + 0.3);
    });
  }

  public playCommuterDuck(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(790, now + 0.09);
    g.gain.setValueAtTime(0.07, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(g);
    this.route(g, 0.3);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  public playFriendlyHit(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.linearRampToValueAtTime(155, now + 0.24);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 840;
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(lp);
    lp.connect(g);
    this.route(g, 0.3);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  public playBalloonPop(isGold: boolean): void {
    const ctx = this.ready();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    const snap = ctx.createBufferSource();
    snap.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1200;
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.28, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    snap.connect(hp);
    hp.connect(sg);
    this.route(sg, 0.4);
    snap.start(now);
    snap.stop(now + 0.05);

    if (isGold) {
      [784, 987.77, 1174.66, 1567.98].forEach((f, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now + 0.03 + i * 0.042);
        g.gain.setValueAtTime(0.14, now + 0.03 + i * 0.042);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.24 + i * 0.042);
        osc.connect(g);
        this.route(g, 0.55);
        osc.start(now + 0.03 + i * 0.042);
        osc.stop(now + 0.26 + i * 0.042);
      });
    }
  }

  public playStationChime(withTrain = false): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;

    for (const n of [
      { f: 659.25, t: 0, d: 0.26 },
      { f: 783.99, t: 0.16, d: 0.26 },
      { f: 659.25, t: 0.32, d: 0.26 },
      { f: 523.25, t: 0.48, d: 0.52 },
    ]) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.f, now + n.t);
      g.gain.setValueAtTime(0.15, now + n.t);
      g.gain.exponentialRampToValueAtTime(0.001, now + n.t + n.d);
      osc.connect(g);
      this.route(g, 0.72);
      osc.start(now + n.t);
      osc.stop(now + n.t + n.d + 0.04);
    }

    if (withTrain && this.noiseBuffer) {
      const rumble = ctx.createBufferSource();
      rumble.buffer = this.noiseBuffer;
      rumble.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(160, now);
      lp.frequency.linearRampToValueAtTime(340, now + 0.8);
      lp.frequency.linearRampToValueAtTime(120, now + 1.5);
      const rg = ctx.createGain();
      rg.gain.setValueAtTime(0.001, now);
      rg.gain.linearRampToValueAtTime(0.18, now + 0.45);
      rg.gain.exponentialRampToValueAtTime(0.001, now + 1.55);
      rumble.connect(lp);
      lp.connect(rg);
      this.route(rg, 0.3);
      rumble.start(now);
      rumble.stop(now + 1.6);
    }
  }

  public playFrenzyStart(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    [440, 554.37, 659.25, 880, 1108.73].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + i * 0.05);
      g.gain.setValueAtTime(0.15, now + i * 0.05);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.05 + 0.24);
      osc.connect(g);
      this.route(g, 0.5);
      osc.start(now + i * 0.05);
      osc.stop(now + i * 0.05 + 0.26);
    });
  }

  public playCountdownTick(urgent: boolean): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(urgent ? 980 : 740, now);
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(g);
    this.route(g, 0.2);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  public playGameOver(victory: boolean): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = victory ? [523.25, 659.25, 783.99, 1046.5] : [493.88, 440, 392];
    notes.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + i * 0.09);
      g.gain.setValueAtTime(0.16, now + i * 0.09);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.36);
      osc.connect(g);
      this.route(g, 0.55);
      osc.start(now + i * 0.09);
      osc.stop(now + i * 0.09 + 0.4);
    });
  }
}
