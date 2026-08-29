import { smooth01 } from '../simulation/math';
import type { SpeciesId } from '../simulation/species';

/**
 * An ethereal field — no noise sources anywhere.
 *
 * Every element is pitched (sine-based):
 *   • COSMIC BED — Am add9 ⇄ Fmaj7 pads on detuned sine pairs, a soft
 *     sub drone, a sparse pentatonic "music-box in fog" melody, and
 *     occasional passing stars — all through a darkening hall delay.
 *   • RAIN — tonal droplets only: pentatonic plinks and pitch-falling
 *     drips, random pan, gentle patter.
 *   • BOWLS — singing bowls from inharmonic sine partials; Alpha rings
 *     a small high bell, a regime shift strikes one deep bowl.
 *
 * Default muted, gesture-gated, tab-aware. reduced-motion: bed only.
 */

export type SoundSection = 'hero' | 'ascent' | 'ecology' | 'meta';

export interface EcologyAudioState {
  params: {
    liquidity: number;
    trendPersistence: number;
    volatility: number;
    infoSpeed: number;
    crowding: number;
  };
  meanHeight: number;
  activity: number;
  alphaIntensity: number;
  strain: number;
  regimeActive: boolean;
  leader: SpeciesId;
}

const BOWL_PITCHES: number[] = [146.83, 164.81, 196, 220];

/** Cosmic pad voicings: Am add9 ⇄ Fmaj7, airy registers. */
const COSMIC_CHORDS: number[][] = [
  [220, 261.63, 329.63, 493.88], // Am add9
  [174.61, 220, 261.63, 329.63], // Fmaj7
];

/** A minor pentatonic, mid-high register — the music-box in fog. */
const MELODY_POOL: number[] = [440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5];

/** Tonal rain droplets live in the same scale, one octave up. */
const RAIN_POOL: number[] = [1046.5, 1174.66, 1318.5, 1567.98, 1760];

const STAR_PITCHES: number[] = [659.25, 880, 1174.66];

class Soundscape {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private masterFilter: BiquadFilterNode | null = null;
  private clock: number | null = null;

  // cosmic bed
  private cosmicDelay: DelayNode | null = null;
  private bowlSend: GainNode | null = null;
  private padBusA: GainNode | null = null;
  private padBusB: GainNode | null = null;
  private padIdx = 0;
  private padNextAt = 0;
  private melodyGain: GainNode | null = null;
  private melodyAccum = 0;
  private melodyInterval = 8;
  private starAccum = 0;
  private starInterval = 45;

  // state
  private enabled = false;
  private reduced = false;
  private section: SoundSection = 'hero';
  private lastAlpha = 0;
  private lastRegime = false;
  private lastVol = 0.45;
  private lastActivity = 0;
  private dropAccum = 0;
  private bowlAccum = 0;
  private bowlInterval = 30;
  private fadeTimer: number | null = null;
  private metaBowlTimer: number | null = null;

  isEnabled(): boolean {
    return this.enabled;
  }

  setReduced(v: boolean): void {
    this.reduced = v;
  }

  setSection(s: SoundSection): void {
    const changed = this.section !== s;
    this.section = s;
    if (!this.enabled) return;
    if (changed && s === 'meta') {
      if (this.metaBowlTimer !== null) window.clearTimeout(this.metaBowlTimer);
      this.metaBowlTimer = window.setTimeout(() => {
        this.playBowl(220, 0.055, 9);
      }, 2600);
      // pads resolve back to the tonic Am9
      if (this.ctx) {
        this.padIdx = Math.ceil(this.padIdx / 2) * 2;
        this.padNextAt = this.ctx.currentTime + 2.5;
      }
    }
  }

  toggle(): boolean {
    if (this.enabled) {
      this.disable();
      return false;
    }
    this.enable();
    return true;
  }

  enable(): void {
    if (!this.ctx) this.build();
    const ctx = this.ctx;
    if (!ctx) return;
    void ctx.resume();
    this.enabled = true;
    const t = ctx.currentTime;
    if (this.master) this.master.gain.setTargetAtTime(0.5, t, 0.8);
    this.bowlAccum = 0;
    this.bowlInterval = 8;
    this.padNextAt = 0;
    if (this.clock === null) {
      this.clock = window.setInterval(() => this.tick(), 100);
    }
  }

  disable(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    this.enabled = false;
    if (this.master) this.master.gain.setTargetAtTime(0, ctx.currentTime, 0.25);
    if (this.clock !== null) {
      window.clearInterval(this.clock);
      this.clock = null;
    }
    if (this.metaBowlTimer !== null) {
      window.clearTimeout(this.metaBowlTimer);
      this.metaBowlTimer = null;
    }
    if (this.fadeTimer !== null) window.clearTimeout(this.fadeTimer);
    this.fadeTimer = window.setTimeout(() => {
      void ctx.suspend();
    }, 600);
  }

  /* ---------------- graph ---------------- */

  private build(): void {
    const Ctor: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = 0;
    const masterFilter = ctx.createBiquadFilter();
    masterFilter.type = 'lowpass';
    masterFilter.frequency.value = 12000;
    masterFilter.Q.value = 0.7;
    master.connect(masterFilter);
    masterFilter.connect(ctx.destination);
    this.master = master;
    this.masterFilter = masterFilter;

    // shared space: a darkening feedback delay (cathedral halo)
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.52;
    const fbFilter = ctx.createBiquadFilter();
    fbFilter.type = 'lowpass';
    fbFilter.frequency.value = 2400;
    const fb = ctx.createGain();
    fb.gain.value = 0.3;
    const wet = ctx.createGain();
    wet.gain.value = 0.13;
    delay.connect(fbFilter);
    fbFilter.connect(fb);
    fb.connect(delay);
    delay.connect(wet);
    wet.connect(master);
    this.cosmicDelay = delay;

    const bowlSend = ctx.createGain();
    bowlSend.gain.value = 0.1;
    bowlSend.connect(delay);
    this.bowlSend = bowlSend;

    // sub drone: the quiet ground beneath the pads
    const sub1 = ctx.createOscillator();
    sub1.type = 'sine';
    sub1.frequency.value = 55;
    const sub2 = ctx.createOscillator();
    sub2.type = 'sine';
    sub2.frequency.value = 110;
    const subGain = ctx.createGain();
    subGain.gain.value = 0;
    const sub2Gain = ctx.createGain();
    sub2Gain.gain.value = 0.3;
    sub1.connect(subGain);
    sub2.connect(sub2Gain);
    sub2Gain.connect(subGain);
    subGain.connect(master);
    sub1.start();
    sub2.start();
    this.subGain = subGain;

    // pad bed with a very slow breathing lowpass
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 1900;
    padFilter.Q.value = 0.5;
    const padGain = ctx.createGain();
    padGain.gain.value = 0.9;
    padFilter.connect(padGain);
    padGain.connect(master);
    padGain.connect(delay);
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.045;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 320;
    lfo.connect(lfoGain);
    lfoGain.connect(padFilter.frequency);
    lfo.start();

    const busA = ctx.createGain();
    busA.gain.value = 0;
    busA.connect(padFilter);
    const busB = ctx.createGain();
    busB.gain.value = 0;
    busB.connect(padFilter);
    this.padBusA = busA;
    this.padBusB = busB;

    // melody bus (music-box notes go through the hall)
    const melodyGain = ctx.createGain();
    melodyGain.gain.value = 0.9;
    melodyGain.connect(master);
    melodyGain.connect(delay);
    this.melodyGain = melodyGain;

    document.addEventListener('visibilitychange', this.onVisibility);
  }

  private onVisibility = (): void => {
    if (!this.ctx || !this.enabled) return;
    if (document.hidden) void this.ctx.suspend();
    else void this.ctx.resume();
  };

  /* ---------------- clock (100 ms, always while enabled) ---------------- */

  private tick(): void {
    const ctx = this.ctx;
    if (!ctx || !this.enabled) return;
    const t = ctx.currentTime;
    const eco = this.section === 'ecology';

    // grounding sub
    if (this.subGain) this.subGain.gain.setTargetAtTime(0.024, t, 2);

    // cosmic pad bed: two chords alternating very slowly
    if (this.padNextAt === 0) this.padNextAt = t + 0.6;
    if (t >= this.padNextAt && this.padBusA && this.padBusB) {
      const even = this.padIdx % 2 === 0;
      const busIn = even ? this.padBusA : this.padBusB;
      const busOut = even ? this.padBusB : this.padBusA;
      this.playPadChord(COSMIC_CHORDS[this.padIdx % COSMIC_CHORDS.length], busIn, busOut);
      this.padIdx++;
      this.padNextAt = t + 45;
    }

    if (!this.reduced) {
      // sparse melody — the music-box in fog
      this.melodyAccum += 0.1 / this.melodyInterval;
      if (this.melodyAccum >= 1 && this.melodyGain) {
        this.melodyAccum = 0;
        const f = MELODY_POOL[Math.floor(Math.random() * MELODY_POOL.length)];
        this.playMelodyNote(f);
      }
      this.melodyInterval =
        this.section === 'hero'
          ? 10 + Math.random() * 6
          : this.section === 'ascent'
            ? 7 + Math.random() * 5
            : this.section === 'meta'
              ? 12 + Math.random() * 8
              : 4.5 + Math.random() * 4.5;

      // a passing star
      this.starAccum += 0.1 / this.starInterval;
      if (this.starAccum >= 1) {
        this.starAccum = 0;
        this.starInterval = 40 + Math.random() * 30;
        const f = STAR_PITCHES[Math.floor(Math.random() * STAR_PITCHES.length)];
        this.playStar(f);
      }

      // tonal rain — pentatonic plinks and drips
      const rate = 4 + this.lastVol * 4 + this.lastActivity * 2.5 + (eco ? 1 : 0);
      this.dropAccum += 0.1 * rate;
      while (this.dropAccum >= 1) {
        this.dropAccum -= 1;
        this.playDroplet();
      }
    }

    // occasional bowl
    this.bowlAccum += 0.1 / this.bowlInterval;
    if (this.bowlAccum >= 1) {
      this.bowlAccum = 0;
      this.bowlInterval = 26 + Math.random() * 30;
      const f = BOWL_PITCHES[Math.floor(Math.random() * BOWL_PITCHES.length)];
      this.playBowl(f, 0.05, 6.5 + Math.random() * 3);
    }
  }

  /* ---------------- ecology events (10 Hz) ---------------- */

  updateEcology(s: EcologyAudioState, dt: number): void {
    if (!this.ctx || !this.enabled) return;
    this.lastVol = s.params.volatility;
    this.lastActivity = s.activity;

    if (!this.reduced && s.alphaIntensity > 0.18 && this.lastAlpha <= 0.18) {
      this.playBowl(880, 0.022, 2.4);
    }
    this.lastAlpha = s.alphaIntensity;

    if (s.regimeActive && !this.lastRegime) {
      if (!this.reduced) this.playBowl(110, 0.07, 9);
    }
    this.lastRegime = s.regimeActive;
  }

  updateAscent(p: number): void {
    void p;
  }

  /** Projection: the world audibly collapses into a muffled line. */
  updateProjection(e: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.enabled || this.reduced) return;
    const t = ctx.currentTime;
    const sweep = smooth01((e - 0.4) / 0.25) * (1 - smooth01((e - 0.85) / 0.1));
    if (this.masterFilter) this.masterFilter.frequency.setTargetAtTime(12000 - 11600 * sweep, t, 0.08);
    if (this.master) this.master.gain.setTargetAtTime(0.5 * (1 - 0.2 * sweep), t, 0.15);
  }

  /* ---------------- voices (all pitched — zero noise) ---------------- */

  /** Music-box note: pitch settles after a soft strike, long halo. */
  private playMelodyNote(freq: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.melodyGain) return;
    const t = ctx.currentTime;
    const jitter = (Math.random() - 0.5) * 8;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq, t);
    o.detune.setValueAtTime(jitter + 3, t);
    o.detune.linearRampToValueAtTime(jitter, t + 0.12);
    const p2 = ctx.createOscillator();
    p2.type = 'sine';
    p2.frequency.setValueAtTime(freq * 2, t);
    const p2g = ctx.createGain();
    p2g.gain.value = 0.14;
    const g = ctx.createGain();
    const vel = 0.014 * (0.7 + Math.random() * 0.6);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vel, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 3.4);
    o.connect(g);
    p2.connect(p2g);
    p2g.connect(g);
    let out: AudioNode = g;
    if (typeof ctx.createStereoPanner === 'function') {
      const sp = ctx.createStereoPanner();
      sp.pan.value = (Math.random() - 0.5) * 0.9;
      g.connect(sp);
      out = sp;
    }
    out.connect(this.melodyGain);
    o.start(t);
    p2.start(t);
    o.stop(t + 3.5);
    p2.stop(t + 3.5);
  }

  private playPadChord(freqs: number[], busIn: GainNode, busOut: GainNode): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    for (const f of freqs) {
      for (const det of [-4, 4]) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = f;
        o.detune.value = det;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.007, t + 9);
        g.gain.setValueAtTime(0.007, t + 36);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 46);
        const v = ctx.createOscillator();
        v.frequency.value = 0.11;
        const vg = ctx.createGain();
        vg.gain.value = 3;
        v.connect(vg);
        vg.connect(o.detune);
        o.connect(g);
        g.connect(busIn);
        o.start(t);
        v.start(t);
        o.stop(t + 47);
        v.stop(t + 47);
      }
    }
    busIn.gain.cancelScheduledValues(t);
    busIn.gain.setValueAtTime(busIn.gain.value, t);
    busIn.gain.linearRampToValueAtTime(1, t + 10);
    busOut.gain.cancelScheduledValues(t);
    busOut.gain.setValueAtTime(busOut.gain.value, t);
    busOut.gain.linearRampToValueAtTime(0, t + 10);
  }

  private playStar(freq: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = freq;
    o.detune.value = 6;
    const p = ctx.createOscillator();
    p.type = 'sine';
    p.frequency.value = freq * 2.003;
    const pg = ctx.createGain();
    pg.gain.value = 0.3;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.0065, t + 5);
    g.gain.setValueAtTime(0.0065, t + 8);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 14);
    o.connect(g);
    p.connect(pg);
    pg.connect(g);
    g.connect(this.master);
    if (this.cosmicDelay) g.connect(this.cosmicDelay);
    o.start(t);
    p.start(t);
    o.stop(t + 14.5);
    p.stop(t + 14.5);
  }

  /** Tonal droplet: pentatonic plink or pitch-falling drip, random pan. */
  private playDroplet(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    const pan = (Math.random() - 0.5) * 1.4;
    const base = RAIN_POOL[Math.floor(Math.random() * RAIN_POOL.length)];
    const o = ctx.createOscillator();
    o.type = 'sine';
    const g = ctx.createGain();
    const vel = 0.007 * (0.5 + Math.random());
    if (Math.random() < 0.5) {
      // plink — a clean struck note
      const dur = 0.09 + Math.random() * 0.09;
      o.frequency.setValueAtTime(base, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vel, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      let out: AudioNode = g;
      if (typeof ctx.createStereoPanner === 'function') {
        const sp = ctx.createStereoPanner();
        sp.pan.value = pan;
        g.connect(sp);
        out = sp;
      }
      out.connect(this.master);
      o.start(t);
      o.stop(t + dur + 0.02);
    } else {
      // drip — a falling droplet
      const dur = 0.07 + Math.random() * 0.08;
      o.frequency.setValueAtTime(base * 1.25, t);
      o.frequency.exponentialRampToValueAtTime(base * 0.72, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vel, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      let out: AudioNode = g;
      if (typeof ctx.createStereoPanner === 'function') {
        const sp = ctx.createStereoPanner();
        sp.pan.value = pan;
        g.connect(sp);
        out = sp;
      }
      out.connect(this.master);
      o.start(t);
      o.stop(t + dur + 0.02);
    }
  }

  /**
   * Singing bowl: inharmonic sine partials (1, 2.01, 2.74, 5.42).
   * The 2.01 partial beats against the fundamental — the bowl's "wah".
   */
  private playBowl(freq: number, level: number, dur: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    const partials: [number, number][] = [
      [1, dur],
      [2.01, dur * 0.55],
      [2.74, dur * 0.35],
      [5.42, dur * 0.15],
    ];
    for (const [ratio, d] of partials) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(freq * ratio, t);
      const g = ctx.createGain();
      const pl = level * (ratio === 1 ? 1 : 0.42 / Math.sqrt(ratio));
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(pl, t + 0.014);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g);
      g.connect(this.master);
      if (this.bowlSend) g.connect(this.bowlSend);
      o.start(t);
      o.stop(t + d + 0.05);
    }
  }

  private subGain: GainNode | null = null;
}

export const soundscape = new Soundscape();
