import { makeRng, gaussian, type Rng } from './rng';
import { TAU, clamp01, lerp, easeInOutCubic } from './math';
import { defaultLandscape, altLandscape, mixLandscape, heightAt, gradientAt, type LandscapeParams } from './landscape';
import { SPECIES, TRAIL_LEN, type Agent, type SpeciesId } from './species';
import { AlphaLifecycle, type AlphaPhase } from './alphaLifecycle';

/**
 * The ecology engine. Pure simulation — no rendering, no DOM.
 * The world is normalized to the unit square [0,1]²; renderers map it
 * to any canvas rect. Deterministic: seeded rng, fixed rules.
 */

export interface EcologyParams {
  liquidity: number;
  trendPersistence: number;
  volatility: number;
  infoSpeed: number;
  crowding: number;
}

export const PARAM_KEYS: (keyof EcologyParams)[] = ['liquidity', 'trendPersistence', 'volatility', 'infoSpeed', 'crowding'];

export const DEFAULT_PARAMS: EcologyParams = {
  liquidity: 65,
  trendPersistence: 60,
  volatility: 45,
  infoSpeed: 55,
  crowding: 30,
};

export interface Shock {
  x: number;
  y: number;
  age: number;
  life: number;
  amp: number;
}

export interface EcologyMetrics {
  diversity: number;
  crowding: number;
  alphaIntensity: number;
}

export interface EcologyEngineOptions {
  seed: string;
  budget?: number;
  alphaEnabled?: boolean;
  /** Enables replicator dynamics, strategy switching and endogenous regime shifts. */
  evolutionEnabled?: boolean;
}

const CELL = 0.07;
const CELL_N = 16;

export class EcologyEngine {
  readonly seed: string;
  readonly rng: Rng;
  readonly alphaEnabled: boolean;
  agents: Agent[] = [];
  makers: Agent[] = [];
  shocks: Shock[] = [];
  alpha: AlphaLifecycle;
  landscapeA: LandscapeParams;
  landscapeB: LandscapeParams;
  landscape: LandscapeParams;
  regimeMix = 0;
  regimeTarget = 0;
  regimeActive = false;
  time = 0;
  timeScale = 1;
  params: EcologyParams = { ...DEFAULT_PARAMS };
  targetParams: EcologyParams = { ...DEFAULT_PARAMS };
  metrics: EcologyMetrics = { diversity: 0.55, crowding: 0.3, alphaIntensity: 0 };
  readonly evolutionEnabled: boolean;
  /** Strategy population shares (replicator dynamics), sum ≈ 1. */
  populationShares: Record<SpeciesId, number> = { trend: 0, value: 0, revert: 0, arb: 0, maker: 0, event: 0 };
  /** Structural strain 0 → 1; reaching 1 triggers an endogenous regime shift. */
  strain = 0;
  /** Number of regime flips (manual + endogenous) — UI polls this. */
  regimeCycles = 0;
  fitnessBySpecies: Record<SpeciesId, number> = { trend: 0.5, value: 0.5, revert: 0.5, arb: 0.5, maker: 0.5, event: 0.5 };
  private trendHeading = 0.6;
  private shockTimer = 4;
  private grid: Map<number, Agent[]> = new Map();

  constructor(opts: EcologyEngineOptions) {
    this.seed = opts.seed;
    this.alphaEnabled = opts.alphaEnabled ?? true;
    this.evolutionEnabled = opts.evolutionEnabled ?? false;
    this.rng = makeRng(opts.seed);
    this.landscapeA = defaultLandscape(opts.seed + ':A');
    this.landscapeB = altLandscape(this.landscapeA);
    this.landscape = mixLandscape(this.landscapeA, this.landscapeB, 0);
    this.alpha = new AlphaLifecycle(this.rng, this.mutateInformed);
    this.spawnAgents(opts.budget ?? 1);
    this.initShares();
  }

  private initShares(): void {
    const counts: Record<SpeciesId, number> = { trend: 0, value: 0, revert: 0, arb: 0, maker: 0, event: 0 };
    for (const a of this.agents) counts[a.species]++;
    const total = this.agents.length;
    for (const def of SPECIES) this.populationShares[def.id] = counts[def.id] / total;
  }

  /** Mean landscape altitude (3×3 sample) — drives the audio drone pitch. */
  sampleMeanHeight(): number {
    let sum = 0;
    for (let j = 0; j < 3; j++) {
      for (let i = 0; i < 3; i++) {
        sum += heightAt((i + 0.5) / 3, (j + 0.5) / 3, this.time, this.landscape);
      }
    }
    return sum / 9;
  }

  /** 0..1 aggregate agent speed — the field's kinetic energy (audio rustle). */
  sampleMeanSpeed(): number {
    if (this.agents.length === 0) return 0;
    let sum = 0;
    for (const a of this.agents) sum += Math.hypot(a.vx, a.vy);
    return clamp01(sum / this.agents.length / 0.3);
  }

  setParam(key: keyof EcologyParams, value: number): void {
    this.targetParams[key] = value;
  }

  setParams(p: EcologyParams): void {
    this.targetParams = { ...p };
  }

  triggerRegimeShift(): void {
    if (this.regimeActive) return;
    this.regimeTarget = this.regimeTarget < 0.5 ? 1 : 0;
    this.regimeActive = true;
    this.strain = 0;
    this.regimeCycles++;
    for (let i = 0; i < 4; i++) this.spawnShock();
    for (const a of this.agents) {
      a.vx += (this.rng() - 0.5) * 0.6;
      a.vy += (this.rng() - 0.5) * 0.6;
      if (a.species === 'event') a.burst = 1;
    }
  }

  private spawnShock(): void {
    this.shocks.push({
      x: this.rng(),
      y: this.rng(),
      age: 0,
      life: 2.6 + this.rng() * 1.6,
      amp: 0.5 + this.rng() * 0.7,
    });
    if (this.shocks.length > 7) this.shocks = this.shocks.slice(-7);
  }

  private pickAlphaSpawn(): { x: number; y: number } {
    const feats = this.landscape.features;
    const f = feats[Math.floor(this.rng() * feats.length) % feats.length];
    return { x: clamp01(f.x + (this.rng() - 0.5) * 0.16), y: clamp01(f.y + (this.rng() - 0.5) * 0.16) };
  }

  private mutateInformed = (agents: Agent[]): void => {
    for (const a of agents) {
      if (!a.informed) continue;
      a.heading = this.rng() * TAU;
      a.flip = this.rng() < 0.5 ? 1 : -1;
      a.vx += (this.rng() - 0.5) * 0.5;
      a.vy += (this.rng() - 0.5) * 0.5;
      if (this.rng() < 0.3) {
        a.anchorX = this.rng();
        a.anchorY = this.rng();
      }
    }
  };

  private makerHubs(): [number, number][] {
    const out: [number, number][] = [];
    const cols = 5;
    const rows = 4;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        out.push([
          0.12 + (i / (cols - 1)) * 0.76 + (this.rng() - 0.5) * 0.02,
          0.12 + (j / (rows - 1)) * 0.76 + (this.rng() - 0.5) * 0.02,
        ]);
      }
    }
    return out;
  }

  private spawnAgents(budget: number): void {
    const hubs = this.makerHubs();
    let id = 0;
    for (const def of SPECIES) {
      const count = Math.max(1, Math.round(def.count * budget));
      for (let i = 0; i < count; i++) {
        const a: Agent = {
          id: id++,
          species: def.id,
          x: this.rng(),
          y: this.rng(),
          vx: 0,
          vy: 0,
          heading: this.rng() * TAU,
          anchorX: this.rng(),
          anchorY: this.rng(),
          level: 0,
          state: this.rng() * 2,
          flip: this.rng() < 0.5 ? 1 : -1,
          hasTarget: false,
          tx: 0,
          ty: 0,
          burst: 0,
          fitness: 0.5,
          informed: false,
          switchFlash: 0,
          trail: new Float32Array(TRAIL_LEN * 2).fill(NaN),
          trailHead: 0,
        };
        if (def.id === 'maker') {
          const h = hubs[i % hubs.length];
          a.x = h[0];
          a.y = h[1];
          a.anchorX = h[0];
          a.anchorY = h[1];
          this.makers.push(a);
        }
        if (def.id === 'value' || def.id === 'revert') {
          a.level = heightAt(a.x, a.y, 0, this.landscape);
        }
        this.agents.push(a);
      }
    }
  }

  step(rawDt: number): void {
    const dt = Math.min(rawDt, 0.033) * this.timeScale;
    if (dt <= 0.0001) return;
    this.time += dt;

    const vol = this.params.volatility / 100;
    const liq = this.params.liquidity / 100;
    const tp = this.params.trendPersistence / 100;
    const isp = this.params.infoSpeed / 100;
    const cr = this.params.crowding / 100;

    // Parameters ease toward their targets (slider changes feel organic).
    const pk = 1 - Math.exp(-2.8 * dt);
    for (const key of PARAM_KEYS) this.params[key] = lerp(this.params[key], this.targetParams[key], pk);

    // Regime mixing.
    this.regimeMix += (this.regimeTarget - this.regimeMix) * (1 - Math.exp(-0.5 * dt));
    if (Math.abs(this.regimeTarget - this.regimeMix) < 0.015) {
      this.regimeMix = this.regimeTarget;
      this.regimeActive = false;
    }
    this.landscape = mixLandscape(this.landscapeA, this.landscapeB, easeInOutCubic(this.regimeMix));

    // Shocks.
    this.shockTimer -= dt;
    if (this.shockTimer <= 0) {
      this.shockTimer = 2.4 + (1 - vol) * 6 + this.rng() * 3;
      this.spawnShock();
    }
    for (const s of this.shocks) s.age += dt;
    this.shocks = this.shocks.filter((s) => s.age < s.life);

    // Alpha lifecycle.
    if (this.alphaEnabled) {
      this.alpha.step(dt, {
        infoSpeed: isp,
        crowding: cr,
        agents: this.agents,
        spawnPoint: () => this.pickAlphaSpawn(),
        rng: this.rng,
      });
    }

    // Trend heading evolves — slowly, faster when persistence is low.
    this.trendHeading += (this.rng() - 0.5) * (1 - tp * 0.85) * dt * 2.4;

    this.rebuildGrid();
    for (const a of this.agents) this.stepAgent(a, dt, vol, tp, liq, isp);
    this.makerSprings(dt);
    this.makerDamping(dt, liq);

    // Crowding: populations converge on popular regions.
    if (cr > 0.01) {
      for (const a of this.agents) {
        let cx = 0;
        let cy = 0;
        let n = 0;
        for (const b of this.neighborsOf(a, 0.06 + cr * 0.06)) {
          cx += b.x;
          cy += b.y;
          n++;
        }
        if (n > 0) {
          cx /= n;
          cy /= n;
          const dx = cx - a.x;
          const dy = cy - a.y;
          const d = Math.hypot(dx, dy) || 1;
          a.vx += (dx / d) * cr * 0.5 * dt;
          a.vy += (dy / d) * cr * 0.5 * dt;
        }
      }
    }

    // Alpha pull: capital migrates toward the niche; imitation accelerates.
    if (this.alphaEnabled && this.alpha.intensity > 0.02) {
      const al = this.alpha;
      const pullBase = (0.5 + cr) * al.intensity;
      for (const a of this.agents) {
        const dx = al.x - a.x;
        const dy = al.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d > 0.002 && d < 0.4) {
          const f = pullBase * (a.informed ? 1.9 : 0.65) * 0.55;
          a.vx += (dx / d) * f * dt;
          a.vy += (dy / d) * f * dt;
        }
      }
    }

    this.updateFitness(vol, liq, tp, isp, cr);
    this.updateMetrics(cr);
    if (this.evolutionEnabled) this.stepEvolution(dt, cr);
  }

  /**
   * Evolution: replicator dynamics with frequency-dependent selection.
   * fᵢ^eff = fᵢ·(1 − α·xᵢ) — a strategy's own success crowds its niche,
   * so no strategy can be permanently optimal. Shares drive imitation-based
   * strategy switching, and accumulated structural strain eventually
   * reorganizes the landscape endogenously.
   */
  private stepEvolution(dt: number, cr: number): void {
    const alpha = 0.5;
    const beta = 0.12;
    const S = SPECIES.length;
    let fAvg = 0;
    const fEff: Record<SpeciesId, number> = { trend: 0, value: 0, revert: 0, arb: 0, maker: 0, event: 0 };
    for (const def of SPECIES) {
      const x = this.populationShares[def.id];
      const fe = this.fitnessBySpecies[def.id] * (1 - alpha * x);
      fEff[def.id] = fe;
      fAvg += x * fe;
    }
    for (const def of SPECIES) {
      const x = this.populationShares[def.id];
      const dx = beta * x * (fEff[def.id] - fAvg) + 0.006 * (1 / S - x);
      this.populationShares[def.id] = clamp01(x + dx * dt);
    }
    // Re-normalize + floor/cap.
    let total = 0;
    for (const def of SPECIES) {
      this.populationShares[def.id] = Math.max(0.03, Math.min(0.45, this.populationShares[def.id]));
      total += this.populationShares[def.id];
    }
    for (const def of SPECIES) this.populationShares[def.id] /= total;

    this.applyStrategySwitching();

    // Structural strain: the ecology's own activity accumulates pressure.
    this.strain += dt * (0.0028 + cr * 0.006);
    if (this.alphaEnabled && this.alpha.intensity > 0.6) {
      const informedFrac = this.agents.length > 0 ? this.alpha.informedCount / this.agents.length : 0;
      this.strain += dt * this.alpha.intensity * (0.4 + informedFrac) * 0.01;
    }
    this.strain = clamp01(this.strain);
    if (this.strain >= 1 && !this.regimeActive && this.time > 60) {
      this.triggerRegimeShift();
    }
  }

  /** Imitation-driven strategy switching keeps counts aligned with shares. */
  private applyStrategySwitching(): void {
    const N = this.agents.length;
    const targets: Record<SpeciesId, number> = { trend: 1, value: 1, revert: 1, arb: 1, maker: 1, event: 1 };
    for (const def of SPECIES) targets[def.id] = Math.max(1, Math.round(this.populationShares[def.id] * N));
    const counts: Record<SpeciesId, number> = { trend: 0, value: 0, revert: 0, arb: 0, maker: 0, event: 0 };
    for (const a of this.agents) counts[a.species]++;
    let converted = 0;
    for (const def of SPECIES) {
      let need = targets[def.id] - counts[def.id];
      while (need > 0 && converted < 3) {
        let donorSp: SpeciesId | null = null;
        for (const other of SPECIES) {
          if (counts[other.id] > targets[other.id]) {
            donorSp = other.id;
            break;
          }
        }
        if (donorSp === null) break;
        let donor: Agent | null = null;
        for (const a of this.agents) {
          if (a.species === donorSp) {
            donor = a;
            break;
          }
        }
        if (donor === null) break;
        this.convertAgent(donor, def.id);
        counts[donorSp]--;
        counts[def.id]++;
        need--;
        converted++;
      }
    }
  }

  private convertAgent(a: Agent, to: SpeciesId): void {
    const wasMaker = a.species === 'maker';
    a.species = to;
    a.switchFlash = 1;
    a.trail.fill(NaN);
    a.heading = this.rng() * TAU;
    a.flip = this.rng() < 0.5 ? 1 : -1;
    a.hasTarget = false;
    if (to === 'maker') {
      a.anchorX = a.x;
      a.anchorY = a.y;
      this.makers.push(a);
    } else if (wasMaker) {
      const i = this.makers.indexOf(a);
      if (i >= 0) this.makers.splice(i, 1);
    }
    if (to === 'value' || to === 'revert') {
      a.level = heightAt(a.x, a.y, this.time, this.landscape);
    }
  }

  private stepAgent(a: Agent, dt: number, vol: number, tp: number, liq: number, isp: number): void {
    const speedScale = 0.55 + vol * 0.75;
    switch (a.species) {
      case 'trend': {
        const dirX = Math.cos(this.trendHeading);
        const dirY = Math.sin(this.trendHeading);
        const spd = 0.17 * speedScale * (0.7 + tp * 0.7);
        const k = 1.6;
        a.vx += (dirX * spd - a.vx) * (1 - Math.exp(-k * dt));
        a.vy += (dirY * spd - a.vy) * (1 - Math.exp(-k * dt));
        let cx = 0;
        let cy = 0;
        let n = 0;
        for (const b of this.neighborsOf(a, 0.055)) {
          if (b.species === 'trend') {
            cx += b.x;
            cy += b.y;
            n++;
          }
        }
        if (n > 0) {
          cx /= n;
          cy /= n;
          a.vx += (cx - a.x) * 0.7 * dt;
          a.vy += (cy - a.y) * 0.7 * dt;
        }
        a.vx += (this.rng() - 0.5) * 0.45 * (1 - tp * 0.75) * dt;
        a.vy += (this.rng() - 0.5) * 0.45 * (1 - tp * 0.75) * dt;
        a.heading = Math.atan2(a.vy, a.vx);
        break;
      }
      case 'value': {
        const g = gradientAt(a.anchorX, a.anchorY, this.time, this.landscape);
        a.anchorX = clamp01(a.anchorX - g.gx * 0.010 * dt * (0.6 + liq));
        a.anchorY = clamp01(a.anchorY - g.gy * 0.010 * dt * (0.6 + liq));
        const k = 2.4 * (0.5 + liq);
        a.vx += ((a.anchorX - a.x) * 2.0 - a.vx) * (1 - Math.exp(-k * dt));
        a.vy += ((a.anchorY - a.y) * 2.0 - a.vy) * (1 - Math.exp(-k * dt));
        a.vx += (this.rng() - 0.5) * 0.18 * dt;
        a.vy += (this.rng() - 0.5) * 0.18 * dt;
        break;
      }
      case 'revert': {
        const g = gradientAt(a.x, a.y, this.time, this.landscape);
        const h = heightAt(a.x, a.y, this.time, this.landscape);
        a.level = lerp(a.level, h, 1 - Math.exp(-0.05 * dt));
        const err = h - a.level;
        const gl = Math.hypot(g.gx, g.gy) + 1e-4;
        a.vx += -(g.gx / gl) * err * 3.2 * dt;
        a.vy += -(g.gy / gl) * err * 3.2 * dt;
        a.state -= dt;
        if (a.state <= 0) {
          a.state = 1.4 + this.rng() * 2.4;
          a.flip *= -1;
        }
        const txx = (-g.gy / gl) * a.flip;
        const tyy = (g.gx / gl) * a.flip;
        a.vx += txx * 0.15 * speedScale * dt;
        a.vy += tyy * 0.15 * speedScale * dt;
        a.vx *= Math.exp(-0.55 * dt);
        a.vy *= Math.exp(-0.55 * dt);
        a.heading = Math.atan2(a.vy, a.vx);
        break;
      }
      case 'arb': {
        if (!a.hasTarget) {
          const g = gradientAt(a.x, a.y, this.time, this.landscape);
          const gl = Math.hypot(g.gx, g.gy) + 1e-4;
          const d = 0.045 + vol * 0.05;
          const h1 = heightAt(a.x - (g.gx / gl) * d, a.y - (g.gy / gl) * d, this.time, this.landscape);
          const h2 = heightAt(a.x + (g.gx / gl) * d, a.y + (g.gy / gl) * d, this.time, this.landscape);
          const gap = Math.abs(h1 - h2);
          if (gap > 0.030 + vol * 0.085 - isp * 0.012) {
            a.hasTarget = true;
            a.tx = clamp01(a.x - (g.gx / gl) * d * 1.9 * a.flip);
            a.ty = clamp01(a.y - (g.gy / gl) * d * 1.9 * a.flip);
          } else {
            a.vx += (-g.gy / gl) * 0.05 * dt;
            a.vy += (g.gx / gl) * 0.05 * dt;
          }
        }
        if (a.hasTarget) {
          const dx = a.tx - a.x;
          const dy = a.ty - a.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 0.012) {
            a.hasTarget = false;
            a.flip *= -1;
          } else {
            const spd = 0.34 * (0.6 + vol * 0.9);
            a.vx += (dx / dist) * spd * 5.5 * dt;
            a.vy += (dy / dist) * spd * 5.5 * dt;
          }
        }
        a.vx *= Math.exp(-0.7 * dt);
        a.vy *= Math.exp(-0.7 * dt);
        a.heading = Math.atan2(a.vy, a.vx);
        break;
      }
      case 'maker': {
        const k = 2.0 * (0.5 + liq);
        a.vx += ((a.anchorX - a.x) * 1.4 - a.vx) * (1 - Math.exp(-k * dt));
        a.vy += ((a.anchorY - a.y) * 1.4 - a.vy) * (1 - Math.exp(-k * dt));
        break;
      }
      case 'event': {
        let shock: Shock | null = null;
        let bd = Infinity;
        for (const s of this.shocks) {
          if (s.age > s.life) continue;
          const d = Math.hypot(s.x - a.x, s.y - a.y);
          if (d < bd) {
            bd = d;
            shock = s;
          }
        }
        if (shock && bd > 0.022) {
          const dx = shock.x - a.x;
          const dy = shock.y - a.y;
          const spd = 0.24 * (1 + vol * 1.5) * (0.5 + a.burst);
          a.vx += (dx / bd) * spd * 3.4 * dt;
          a.vy += (dy / bd) * spd * 3.4 * dt;
          a.burst = Math.max(0.12, a.burst - 0.22 * dt);
        } else if (shock) {
          const dx = shock.x - a.x;
          const dy = shock.y - a.y;
          const ang = Math.atan2(dy, dx) + Math.PI / 2;
          a.vx += Math.cos(ang) * 0.07 * dt;
          a.vy += Math.sin(ang) * 0.07 * dt;
        } else {
          a.vx += ((a.anchorX - a.x) * 0.6 - a.vx) * (1 - Math.exp(-0.9 * dt));
          a.vy += ((a.anchorY - a.y) * 0.6 - a.vy) * (1 - Math.exp(-0.9 * dt));
        }
        a.vx *= Math.exp(-0.5 * dt);
        a.vy *= Math.exp(-0.5 * dt);
        a.heading = Math.atan2(a.vy, a.vx);
        break;
      }
      default:
        break;
    }

    a.switchFlash = Math.max(0, a.switchFlash - dt * 1.8);

    // Volatility jitter — global energy.
    const j = 0.05 + vol * 0.55;
    a.vx += gaussian(this.rng) * j * dt * 4;
    a.vy += gaussian(this.rng) * j * dt * 4;

    // Clamp speed.
    const v = Math.hypot(a.vx, a.vy);
    const vMax = 0.55 + vol * 0.85;
    if (v > vMax) {
      a.vx *= vMax / v;
      a.vy *= vMax / v;
    }

    a.x += a.vx * dt;
    a.y += a.vy * dt;

    // Trail ring buffer; NaN breaks polylines across wraps.
    a.trail[a.trailHead * 2] = a.x;
    a.trail[a.trailHead * 2 + 1] = a.y;
    a.trailHead = (a.trailHead + 1) % TRAIL_LEN;
    let wrapped = false;
    if (a.x < 0) {
      a.x += 1;
      wrapped = true;
    }
    if (a.x > 1) {
      a.x -= 1;
      wrapped = true;
    }
    if (a.y < 0) {
      a.y += 1;
      wrapped = true;
    }
    if (a.y > 1) {
      a.y -= 1;
      wrapped = true;
    }
    if (wrapped) {
      a.trail.fill(NaN);
      a.hasTarget = false;
    }
  }

  private makerSprings(dt: number): void {
    for (let i = 0; i < this.makers.length; i++) {
      const a = this.makers[i];
      let links = 0;
      for (let j = 0; j < this.makers.length && links < 2; j++) {
        if (i === j) continue;
        const b = this.makers[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d < 0.2 && d > 0.001) {
          const f = (d - 0.14) * 0.6;
          a.vx += (dx / d) * f * dt;
          a.vy += (dy / d) * f * dt;
          links++;
        }
      }
    }
  }

  /** Market makers dampen others nearby — liquidity's stabilizing hand. */
  private makerDamping(dt: number, liq: number): void {
    if (liq < 0.02) return;
    const r = 0.07 + liq * 0.06;
    const damp = 0.8 * liq * dt;
    for (const m of this.makers) {
      for (const b of this.neighborsOf(m, r)) {
        if (b.species === 'maker') continue;
        b.vx *= 1 - damp;
        b.vy *= 1 - damp;
      }
    }
  }

  private rebuildGrid(): void {
    this.grid.clear();
    for (const a of this.agents) {
      const ix = Math.min(CELL_N - 1, Math.max(0, Math.floor(a.x / CELL)));
      const iy = Math.min(CELL_N - 1, Math.max(0, Math.floor(a.y / CELL)));
      const key = ix * 4096 + iy;
      let cell = this.grid.get(key);
      if (!cell) {
        cell = [];
        this.grid.set(key, cell);
      }
      cell.push(a);
    }
  }

  private neighborsOf(a: Agent, radius: number): Agent[] {
    const out: Agent[] = [];
    const ix0 = Math.max(0, Math.floor((a.x - radius) / CELL));
    const ix1 = Math.min(CELL_N - 1, Math.floor((a.x + radius) / CELL));
    const iy0 = Math.max(0, Math.floor((a.y - radius) / CELL));
    const iy1 = Math.min(CELL_N - 1, Math.floor((a.y + radius) / CELL));
    for (let iy = iy0; iy <= iy1; iy++) {
      for (let ix = ix0; ix <= ix1; ix++) {
        const cell = this.grid.get(ix * 4096 + iy);
        if (!cell) continue;
        for (const b of cell) {
          if (b === a) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          if (dx * dx + dy * dy <= radius * radius) out.push(b);
        }
      }
    }
    return out;
  }

  private updateFitness(vol: number, liq: number, tp: number, isp: number, cr: number): void {
    let trendCx = 0;
    let trendCy = 0;
    let trendN = 0;
    let gapN = 0;
    let arbN = 0;
    let basinSum = 0;
    let valueN = 0;
    let shockActivity = 0;
    for (const a of this.agents) {
      if (a.species === 'trend') {
        trendCx += Math.cos(a.heading);
        trendCy += Math.sin(a.heading);
        trendN++;
      }
      if (a.species === 'arb') {
        arbN++;
        if (a.hasTarget) gapN++;
      }
      if (a.species === 'value') {
        basinSum += Math.max(0, -heightAt(a.anchorX, a.anchorY, this.time, this.landscape));
        valueN++;
      }
    }
    for (const s of this.shocks) shockActivity += s.amp * (1 - s.age / s.life);
    const coherence = trendN > 0 ? Math.hypot(trendCx, trendCy) / trendN : 0;
    const f: Record<SpeciesId, number> = {
      trend: clamp01(tp * 0.5 + coherence * 0.5),
      value: clamp01(liq * 0.55 + (valueN > 0 ? basinSum / valueN : 0) * 0.45),
      revert: clamp01(0.3 + vol * 0.7),
      // Per-capita gap opportunity: arbitrage crowding erodes its own niche.
      arb: clamp01(vol * 0.28 + isp * 0.16 + (arbN > 0 ? Math.min(0.5, gapN / arbN) : 0) * 0.6),
      maker: clamp01(liq * (1 - cr * 0.65)),
      event: clamp01(shockActivity * 1.1 + vol * 0.35),
    };
    this.fitnessBySpecies = f;
    for (const a of this.agents) {
      a.fitness = clamp01(f[a.species] * (a.informed ? 1.3 : 1));
    }
  }

  private updateMetrics(cr: number): void {
    const w: Record<SpeciesId, number> = { trend: 0.02, value: 0.02, revert: 0.02, arb: 0.02, maker: 0.02, event: 0.02 };
    for (const a of this.agents) w[a.species] += 0.06 + a.fitness;
    let total = 0;
    for (const s of SPECIES) total += w[s.id];
    let h = 0;
    for (const s of SPECIES) {
      const p = w[s.id] / total;
      h -= p * Math.log(p);
    }
    const diversity = clamp01(Math.exp(h) / SPECIES.length);
    let nc = 0;
    for (const a of this.agents) nc += this.neighborsOf(a, 0.09).length;
    const avgN = this.agents.length > 0 ? nc / this.agents.length : 0;
    const crowding = clamp01(avgN / (3.4 + cr * 9));
    this.metrics.diversity = lerp(this.metrics.diversity, diversity, 0.1);
    this.metrics.crowding = lerp(this.metrics.crowding, crowding, 0.1);
    this.metrics.alphaIntensity = this.alphaEnabled ? this.alpha.intensity : 0;
  }
}

export type { AlphaPhase };
