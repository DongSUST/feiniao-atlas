import { makeRng, hashSeed } from './rng';
import { clamp01, lerp } from './math';

/**
 * The adaptive landscape is a scalar fitness-relevant height field.
 * Basins are negative (valleys), ridges positive. Features drift very
 * slowly so the terrain is alive but calm, and two regimes (A / B) can
 * be mixed continuously to represent a regime shift.
 */

export interface LandscapeFeature {
  kind: 'basin' | 'ridge';
  x: number;
  y: number;
  amp: number;
  rx: number;
  ry: number;
  rot: number;
  driftX: number;
  driftY: number;
}

export interface LandscapeParams {
  features: LandscapeFeature[];
  waveAmp: number;
  waveK: number;
  waveSpeed: number;
}

export function defaultLandscape(seedStr: string): LandscapeParams {
  const rng = makeRng(hashSeed(seedStr));
  const j = (n: number) => (rng() - 0.5) * 2 * n;
  const features: LandscapeFeature[] = [
    { kind: 'basin', x: 0.30 + j(0.04), y: 0.36 + j(0.04), amp: 0.85, rx: 0.34, ry: 0.26, rot: 0.35 + j(0.2), driftX: 0.010, driftY: -0.006 },
    { kind: 'basin', x: 0.68 + j(0.04), y: 0.62 + j(0.04), amp: 0.72, rx: 0.28, ry: 0.22, rot: -0.3 + j(0.2), driftX: -0.008, driftY: 0.007 },
    { kind: 'ridge', x: 0.50 + j(0.04), y: 0.18 + j(0.03), amp: 0.80, rx: 0.30, ry: 0.14, rot: 0.05 + j(0.1), driftX: 0.005, driftY: 0.010 },
    { kind: 'ridge', x: 0.16 + j(0.04), y: 0.74 + j(0.04), amp: 0.62, rx: 0.24, ry: 0.12, rot: 0.9 + j(0.2), driftX: 0.006, driftY: -0.005 },
    { kind: 'basin', x: 0.84 + j(0.04), y: 0.22 + j(0.04), amp: 0.55, rx: 0.18, ry: 0.14, rot: 0.2 + j(0.15), driftX: -0.004, driftY: 0.008 },
    { kind: 'ridge', x: 0.36 + j(0.04), y: 0.88 + j(0.03), amp: 0.50, rx: 0.22, ry: 0.10, rot: -0.5 + j(0.15), driftX: 0.004, driftY: 0.004 },
  ];
  return { features, waveAmp: 0.10, waveK: 5.2, waveSpeed: 0.06 };
}

/** Regime B: mirrored, partly inverted terrain — a genuinely different generator. */
export function altLandscape(p: LandscapeParams): LandscapeParams {
  return {
    waveAmp: p.waveAmp * 1.35,
    waveK: p.waveK * 0.85,
    waveSpeed: -p.waveSpeed * 1.4,
    features: p.features.map((f, i) => ({
      kind: i % 3 === 0 ? (f.kind === 'basin' ? ('ridge' as const) : ('basin' as const)) : f.kind,
      x: 1 - f.x,
      y: 1 - f.y,
      amp: f.amp * (0.8 + (i % 3) * 0.25),
      rx: f.ry * 0.9,
      ry: f.rx * 1.1,
      rot: f.rot + 0.6,
      driftX: -f.driftX * 1.6,
      driftY: -f.driftY * 1.6,
    })),
  };
}

export function mixLandscape(a: LandscapeParams, b: LandscapeParams, m: number): LandscapeParams {
  const t = clamp01(m);
  const n = Math.min(a.features.length, b.features.length);
  const features: LandscapeFeature[] = [];
  for (let i = 0; i < n; i++) {
    const fa = a.features[i];
    const fb = b.features[i];
    features.push({
      kind: t < 0.5 ? fa.kind : fb.kind,
      x: lerp(fa.x, fb.x, t),
      y: lerp(fa.y, fb.y, t),
      amp: lerp(fa.amp, fb.amp, t),
      rx: lerp(fa.rx, fb.rx, t),
      ry: lerp(fa.ry, fb.ry, t),
      rot: lerp(fa.rot, fb.rot, t),
      driftX: lerp(fa.driftX, fb.driftX, t),
      driftY: lerp(fa.driftY, fb.driftY, t),
    });
  }
  return { features, waveAmp: lerp(a.waveAmp, b.waveAmp, t), waveK: lerp(a.waveK, b.waveK, t), waveSpeed: lerp(a.waveSpeed, b.waveSpeed, t) };
}

/** Field height at (x, y) in unit space, time t. */
export function heightAt(x: number, y: number, t: number, p: LandscapeParams): number {
  let h = Math.sin(x * p.waveK + t * p.waveSpeed) * Math.cos(y * p.waveK * 0.9 - t * p.waveSpeed * 0.7) * p.waveAmp;
  const fs = p.features;
  for (let i = 0; i < fs.length; i++) {
    const f = fs[i];
    const o = Math.sin(t * 0.028 + i * 1.9);
    const fx = f.x + f.driftX * 5 * o;
    const fy = f.y + f.driftY * 5 * o;
    const dx = x - fx;
    const dy = y - fy;
    const c = Math.cos(f.rot);
    const s = Math.sin(f.rot);
    const lx = dx * c + dy * s;
    const ly = -dx * s + dy * c;
    const g = Math.exp(-(lx * lx) / (f.rx * f.rx) - (ly * ly) / (f.ry * f.ry));
    h += (f.kind === 'basin' ? -f.amp : f.amp) * g;
  }
  return h;
}

export function gradientAt(x: number, y: number, t: number, p: LandscapeParams, eps = 0.008): { gx: number; gy: number } {
  return {
    gx: (heightAt(x + eps, y, t, p) - heightAt(x - eps, y, t, p)) / (2 * eps),
    gy: (heightAt(x, y + eps, t, p) - heightAt(x, y - eps, t, p)) / (2 * eps),
  };
}

/** Sample the field onto a flattened row-major grid (cols × rows). */
export function sampleHeightGrid(fn: (x: number, y: number) => number, cols: number, rows: number): Float32Array {
  const out = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      out[j * cols + i] = fn(i / (cols - 1), j / (rows - 1));
    }
  }
  return out;
}

/**
 * Marching squares over a flattened grid, emitting line segments
 * [x1,y1,x2,y2, ...] for one iso-level inside the unit square.
 */
export function contourSegments(
  h: Float32Array,
  cols: number,
  rows: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  level: number,
  out: number[] = [],
): number[] {
  const dx = (x1 - x0) / (cols - 1);
  const dy = (y1 - y0) / (rows - 1);
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const h00 = h[j * cols + i];
      const h10 = h[j * cols + i + 1];
      const h01 = h[(j + 1) * cols + i];
      const h11 = h[(j + 1) * cols + i + 1];
      let idx = 0;
      if (h00 >= level) idx |= 1;
      if (h10 >= level) idx |= 2;
      if (h11 >= level) idx |= 4;
      if (h01 >= level) idx |= 8;
      if (idx === 0 || idx === 15) continue;
      const ax = x0 + i * dx;
      const ay = y0 + j * dy;
      const bx = ax + dx;
      const cy = ay + dy;
      const tf = (a: number, b: number) => (level - a) / (b - a);
      const topP: [number, number] = [ax + dx * tf(h00, h10), ay];
      const rightP: [number, number] = [bx, ay + dy * tf(h10, h11)];
      const bottomP: [number, number] = [ax + dx * tf(h01, h11), cy];
      const leftP: [number, number] = [ax, ay + dy * tf(h00, h01)];
      const segs: [number, number][][] = [];
      switch (idx) {
        case 1: case 14: segs.push([leftP, topP]); break;
        case 2: case 13: segs.push([topP, rightP]); break;
        case 3: case 12: segs.push([leftP, rightP]); break;
        case 4: case 11: segs.push([bottomP, rightP]); break;
        case 5: segs.push([leftP, topP], [bottomP, rightP]); break;
        case 10: segs.push([leftP, bottomP], [topP, rightP]); break;
        case 6: case 9: segs.push([topP, bottomP]); break;
        case 7: case 8: segs.push([leftP, bottomP]); break;
        default: break;
      }
      for (const seg of segs) out.push(seg[0][0], seg[0][1], seg[1][0], seg[1][1]);
    }
  }
  return out;
}
