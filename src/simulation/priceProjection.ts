import { makeRng, gaussian } from './rng';
import { lerp } from './math';
import type { EcologyParams } from './ecologyEngine';

/**
 * Synthesizes the price story that the current ecology projects.
 * The series is not random noise: it is built from a structural script
 * (trend → acceleration → consolidation → divergence → decline →
 * partial recovery) whose parameters are shaped by the slider state —
 * the same way the visible ecology is shaped by it.
 */

export interface PriceSeriesResult {
  values: number[];
  segments: { index: number; label: string }[];
}

export function synthesizePriceSeries(p: EcologyParams, seedStr: string): PriceSeriesResult {
  const rng = makeRng(seedStr + '|' + JSON.stringify(p));
  const tp = p.trendPersistence / 100;
  const cr = p.crowding / 100;
  const vol = p.volatility / 100;
  const liq = p.liquidity / 100;
  const isp = p.infoSpeed / 100;

  const segs: { label: string; len: number; s0: number; s1: number; quiet?: boolean; whipsaw?: boolean }[] = [
    { label: 'Trend', len: 30 + Math.round(tp * 26), s0: 0.012 * (0.4 + tp * 1.2), s1: 0.016 * (0.4 + tp * 1.2) },
    { label: 'Acceleration', len: 22 + Math.round(cr * 30), s0: 0.016 * (0.4 + tp * 1.2), s1: 0.030 * (0.5 + cr * 0.9) },
    { label: 'Consolidation', len: Math.max(14, 26 + Math.round(liq * 22) - Math.round(vol * 12)), s0: 0.001, s1: 0.001, quiet: true },
    { label: 'Divergence', len: 20 + Math.round(isp * 14), s0: 0, s1: 0, whipsaw: true },
    { label: 'Decline', len: Math.max(12, 24 + Math.round(cr * 34) - Math.round(liq * 10)), s0: -0.018 * (0.5 + cr), s1: -0.028 * (0.5 + cr) },
    { label: 'Partial Recovery', len: 26 + Math.round(liq * 16), s0: 0.010, s1: 0.013 },
  ];

  const segments: { index: number; label: string }[] = [];
  const values: number[] = [0.5];
  let v = 0.5;
  let m = 0;
  let idx = 0;
  for (const seg of segs) {
    segments.push({ index: Math.max(0, idx), label: seg.label });
    for (let k = 0; k < seg.len; k++, idx++) {
      const u = k / Math.max(1, seg.len - 1);
      const slope = lerp(seg.s0, seg.s1, u);
      const amp = (0.004 + vol * 0.010) / (0.55 + liq * 0.8) * (seg.quiet ? 0.35 : 1);
      const noise = gaussian(rng) * amp;
      const whipsaw = seg.whipsaw ? Math.sin(k * 0.9 + idx * 0.31) * 0.006 * (0.4 + isp) : 0;
      const meanRev = -0.006 * (v - 0.5);
      const prev2 = idx >= 2 ? values[idx - 2] : values[idx - 1];
      const diff = idx >= 1 ? values[idx - 1] - prev2 : 0;
      m = cr > 0.45 ? m * 0.88 + diff * 0.35 : m * 0.8;
      m = Math.max(-0.02, Math.min(0.02, m));
      const fragility = cr > 0.5 && rng() < cr * 0.02 ? gaussian(rng) * 0.02 * cr : 0;
      v = 0.5 + (v + slope + meanRev + m + noise + whipsaw + fragility - 0.5) * 0.995;
      values.push(v);
    }
  }

  // Alpha spikes: more numerous and shorter-lived when information is fast.
  const spikes = Math.round(isp * 4);
  for (let s = 0; s < spikes; s++) {
    const c = 20 + Math.floor(rng() * Math.max(1, values.length - 40));
    const half = 3 + Math.round((1 - isp) * 6);
    const a = (0.012 + rng() * 0.012) * vol;
    for (let k = -half; k <= half; k++) {
      if (c + k >= 0 && c + k < values.length) {
        values[c + k] += a * Math.exp(-(k * k) / (2 * half));
      }
    }
  }

  // Liquidity smooths the projected behavior.
  const win = 1 + Math.round(liq * 5);
  const sm: number[] = [];
  for (let i = 0; i < values.length; i++) {
    let acc = 0;
    let n = 0;
    for (let k = -win; k <= win; k++) {
      const j = i + k;
      if (j >= 0 && j < values.length) {
        acc += values[j];
        n++;
      }
    }
    sm.push(acc / n);
  }

  let mn = Infinity;
  let mx = -Infinity;
  for (const x of sm) {
    if (x < mn) mn = x;
    if (x > mx) mx = x;
  }
  const norm = sm.map((x) => (x - mn) / Math.max(1e-4, mx - mn));
  return { values: norm, segments };
}
