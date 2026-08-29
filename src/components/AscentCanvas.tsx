import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { MotionValue } from 'framer-motion';
import { EcologyEngine } from '../simulation/ecologyEngine';
import { renderEcology, canvasLabel, drawArrow } from '../simulation/renderEcology';
import { defaultLandscape, sampleHeightGrid, contourSegments, heightAt } from '../simulation/landscape';
import { makeRng, gaussian } from '../simulation/rng';
import { TAU, clamp01, lerp, smooth01 } from '../simulation/math';
import { stageWindow } from './ascentWindows';
import { soundscape } from '../audio/soundscape';

/**
 * The Bird's-eye Ascent: one sticky viewport, five observational scales.
 * A single ecology engine runs underneath stages 3 and 4, so the strategy
 * populations of stage 3 are literally the same system seen from higher up
 * in stage 4 — the zoom-out is the argument.
 */

const PRICE_SEED = 'feiniao-ascent-price';

function buildPriceWalk(seed: string): Float32Array {
  const rng = makeRng(seed);
  const n = 260;
  const out = new Float32Array(n);
  let v = 0;
  for (let i = 0; i < n; i++) {
    const seg = i / n;
    let drift = 0;
    let amp = 0.045;
    if (seg < 0.36) {
      drift = -0.004;
      amp = 0.055;
    } else if (seg < 0.56) {
      drift = 0.0003;
      amp = 0.009;
    } else if (seg < 0.82) {
      drift = 0.006;
      amp = 0.04;
    } else {
      drift = -0.002;
      amp = 0.05;
    }
    v = v * 0.965 + drift + gaussian(rng) * amp;
    out[i] = v;
  }
  let mn = Infinity;
  let mx = -Infinity;
  for (let i = 0; i < n; i++) {
    if (out[i] < mn) mn = out[i];
    if (out[i] > mx) mx = out[i];
  }
  const mid = (mn + mx) / 2;
  const r2 = Math.max(0.0001, (mx - mn) / 2);
  for (let i = 0; i < n; i++) out[i] = (out[i] - mid) / r2;
  return out;
}

interface GlobalLayer {
  contours: number[][];
  particles: { x: number; y: number; depth: number; phase: number }[];
}

function buildGlobalLayer(): GlobalLayer {
  const lp = defaultLandscape('feiniao-ascent-global');
  const g = sampleHeightGrid((x, y) => {
    let h = 0;
    const fs = lp.features;
    for (let i = 0; i < fs.length; i++) {
      const f = fs[i];
      const dx = x - f.x;
      const dy = y - f.y;
      const c = Math.cos(f.rot);
      const s = Math.sin(f.rot);
      const lx = dx * c + dy * s;
      const ly = -dx * s + dy * c;
      const gg = Math.exp(-(lx * lx) / (f.rx * f.rx) - (ly * ly) / (f.ry * f.ry));
      h += (f.kind === 'basin' ? -f.amp : f.amp) * gg;
    }
    return h;
  }, 42, 26);
  let mn = Infinity;
  let mx = -Infinity;
  for (let i = 0; i < g.length; i++) {
    if (g[i] < mn) mn = g[i];
    if (g[i] > mx) mx = g[i];
  }
  const contours: number[][] = [];
  for (const q of [0.34, 0.6]) {
    contours.push(contourSegments(g, 42, 26, 0, 0, 1, 1, mn + (mx - mn) * q));
  }
  const rng = makeRng('ascent-global-particles');
  const particles = Array.from({ length: 46 }, () => ({
    x: rng(),
    y: rng(),
    depth: 0.35 + rng() * 0.65,
    phase: rng() * TAU,
  }));
  return { contours, particles };
}

/* ---------------- stage draws (module-level, no React) ---------------- */

function drawS1(ctx: CanvasRenderingContext2D, w: number, h: number, p: number, t: number, _engine: EcologyEngine, walk: Float32Array): void {
  const z = smooth01((p - 0.155) / 0.065);
  const R2 = { x: w * 0.05, y: h * 0.2, w: w * 0.46, h: h * 0.6 };
  const x0 = lerp(w * 0.06, R2.x, z);
  const x1 = lerp(w * 0.94, R2.x + R2.w, z);
  const amp = lerp(Math.min(h * 0.3, w * 0.3), R2.h * 0.4, z);
  const cy = lerp(h * 0.55, R2.y + R2.h / 2, z);
  const n = walk.length;
  const X = (i: number) => x0 + (i / (n - 1)) * (x1 - x0);
  const Y = (i: number) => cy - walk[i] * amp + Math.sin(t * 1.7 + i * 0.35) * 1.4;
  const i0 = Math.floor(n * 0.36);
  const i1 = Math.floor(n * 0.56);
  const bx0 = X(i0);
  const bx1 = X(i1);
  const by0 = cy - amp * 0.42;
  const by1 = cy + amp * 0.42;
  // support / resistance zones
  ctx.strokeStyle = 'rgba(236,231,218,0.09)';
  ctx.setLineDash([3, 7]);
  ctx.lineWidth = 1;
  for (const ly of [cy - amp * 0.34, cy + amp * 0.34]) {
    ctx.beginPath();
    ctx.moveTo(x0, ly);
    ctx.lineTo(x1, ly);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  // consolidation basin
  ctx.fillStyle = 'rgba(134,207,218,0.05)';
  ctx.fillRect(bx0, by0, bx1 - bx0, by1 - by0);
  ctx.strokeStyle = 'rgba(134,207,218,0.38)';
  ctx.strokeRect(bx0, by0, bx1 - bx0, by1 - by0);
  if (z < 0.45) {
    canvasLabel(ctx, 'CONSOLIDATION BASIN', (bx0 + bx1) / 2, by0 - 14, { color: 'rgba(134,207,218,0.55)', spacing: '2px' });
  }
  // trace (glow + line)
  const path = new Path2D();
  path.moveTo(X(0), Y(0));
  for (let i = 1; i < n; i++) path.lineTo(X(i), Y(i));
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(134,207,218,0.12)';
  ctx.lineWidth = 9;
  ctx.stroke(path);
  ctx.strokeStyle = 'rgba(236,231,218,0.85)';
  ctx.lineWidth = 2;
  ctx.stroke(path);
  // moving head dot
  const hi = Math.floor(((t * 0.045) % 1) * n);
  ctx.fillStyle = '#ece7da';
  ctx.beginPath();
  ctx.arc(X(hi), Y(hi), 2.6, 0, TAU);
  ctx.fill();
}

function drawGeometry(ctx: CanvasRenderingContext2D, w: number, h: number, walk: Float32Array): void {
  const R = { x: w * 0.05, y: h * 0.2, w: w * 0.46, h: h * 0.6 };
  const n = walk.length;
  const X = (i: number) => R.x + (i / (n - 1)) * R.w;
  const Y = (i: number) => R.y + R.h / 2 - walk[i] * R.h * 0.4;
  const cy = R.y + R.h / 2;
  // trace
  const path = new Path2D();
  path.moveTo(X(0), Y(0));
  for (let i = 1; i < n; i++) path.lineTo(X(i), Y(i));
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(236,231,218,0.75)';
  ctx.lineWidth = 1.6;
  ctx.stroke(path);
  // consolidation basin (geometric object)
  const iB0 = Math.floor(n * 0.36);
  const iB1 = Math.floor(n * 0.56);
  const bx = (X(iB0) + X(iB1)) / 2;
  const by = cy;
  const rx = (X(iB1) - X(iB0)) / 2 + 10;
  const ry = R.h * 0.3;
  ctx.beginPath();
  ctx.ellipse(bx, by, rx, ry, 0, 0, TAU);
  ctx.fillStyle = 'rgba(134,207,218,0.05)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(134,207,218,0.5)';
  ctx.lineWidth = 1;
  ctx.stroke();
  canvasLabel(ctx, 'CONSOLIDATION', bx, by - ry - 14, { color: 'rgba(134,207,218,0.55)', spacing: '1.5px' });
  // trend channel + arrow
  const iT0 = Math.floor(n * 0.64);
  const iT1 = Math.floor(n * 0.82);
  const p0 = { x: X(iT0), y: Y(iT0) };
  const p1 = { x: X(iT1), y: Y(iT1) };
  const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
  const nx = -Math.sin(ang);
  const ny = Math.cos(ang);
  const off = R.h * 0.18;
  ctx.strokeStyle = 'rgba(236,231,218,0.26)';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 5]);
  for (const sgn of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(p0.x + nx * off * sgn, p0.y + ny * off * sgn);
    ctx.lineTo(p1.x + nx * off * sgn + Math.cos(ang) * 16, p1.y + ny * off * sgn + Math.sin(ang) * 16);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  drawArrow(ctx, p0.x, p0.y, p1.x, p1.y, 'rgba(134,207,218,0.7)');
  canvasLabel(ctx, 'TREND', (p0.x + p1.x) / 2 - ny * 26, (p0.y + p1.y) / 2 + nx * 26, {
    color: 'rgba(134,207,218,0.6)',
    spacing: '1.5px',
  });
  // divergence fan
  const iD = Math.floor(n * 0.9);
  const q = { x: X(iD), y: Y(iD) };
  const a1 = { x: q.x + Math.cos(ang + 0.5) * 30, y: q.y + Math.sin(ang + 0.5) * 30 };
  const a2 = { x: q.x + Math.cos(ang - 0.55) * 30, y: q.y + Math.sin(ang - 0.55) * 30 };
  drawArrow(ctx, q.x, q.y, a1.x, a1.y, 'rgba(236,231,218,0.5)');
  drawArrow(ctx, q.x, q.y, a2.x, a2.y, 'rgba(236,231,218,0.5)');
  canvasLabel(ctx, 'DIVERGENCE', q.x + 48, q.y - 26, { color: 'rgba(236,231,218,0.5)', spacing: '1.5px' });
  // state migration: dashed path from basin to trend
  ctx.strokeStyle = 'rgba(134,207,218,0.45)';
  ctx.setLineDash([3, 4]);
  ctx.beginPath();
  ctx.moveTo(bx + rx, by);
  ctx.bezierCurveTo(bx + rx + 46, by - 46, p0.x - 60, p0.y + 40, p0.x, p0.y);
  ctx.stroke();
  ctx.setLineDash([]);
  canvasLabel(ctx, 'STATE MIGRATION', (bx + rx + p0.x) / 2 + 20, by - 52, { color: 'rgba(134,207,218,0.5)', spacing: '1px' });
  // secondary faint traces
  for (let k = 0; k < 2; k++) {
    const rx0 = w * 0.58;
    const rx1 = w * 0.95;
    const ry0 = h * (0.15 + k * 0.34);
    const rh = h * 0.24;
    const ph = k === 0 ? 0.5 : -0.35;
    const p2 = new Path2D();
    p2.moveTo(rx0, ry0 + rh / 2 - walk[0] * rh * 0.3 * ph);
    for (let i = 1; i < n; i++) p2.lineTo(rx0 + (i / (n - 1)) * (rx1 - rx0), ry0 + rh / 2 - walk[i] * rh * 0.3 * ph);
    ctx.strokeStyle = 'rgba(236,231,218,0.13)';
    ctx.lineWidth = 1;
    ctx.stroke(p2);
  }
}

function drawS2(ctx: CanvasRenderingContext2D, w: number, h: number, p: number, _t: number, _engine: EcologyEngine, walk: Float32Array): void {
  const z = smooth01((p - 0.355) / 0.065);
  ctx.save();
  const s = lerp(1, 0.3, z);
  ctx.translate(w * 0.5 + lerp(0, w * 0.1, z), h * 0.5 + lerp(0, -h * 0.35, z));
  ctx.scale(s, s);
  ctx.translate(-w * 0.5, -h * 0.5);
  drawGeometry(ctx, w, h, walk);
  ctx.restore();
}

function drawS3(ctx: CanvasRenderingContext2D, w: number, h: number, p: number, t: number, engine: EcologyEngine, walk: Float32Array): void {
  const z = smooth01((p - 0.555) / 0.065);
  // translucent price geometry, compressed into the upper band
  ctx.save();
  ctx.translate(w * 0.45, 0);
  ctx.scale(0.3, 0.3);
  ctx.globalAlpha = 0.32;
  drawGeometry(ctx, w, h, walk);
  ctx.restore();
  ctx.globalAlpha = 1;
  // the strategy ecology field (same engine as stage 4 — only the camera changes)
  const tx = lerp(w * 0.04, w * 0.26, z);
  const ty = lerp(h * 0.27, h * 0.2, z);
  const sx = lerp(w * 0.92, w * 0.48, z);
  const sy = lerp(h * 0.68, h * 0.62, z);
  renderEcology(ctx, engine, {
    tx,
    ty,
    scaleX: sx,
    scaleY: sy,
    shadeAlpha: 0.45,
    contourAlpha: lerp(0.55, 1, z),
    flowAlpha: 0.5,
    agentScale: lerp(1.15, 0.5, z),
    showLinks: true,
    showAlpha: false,
    time: t,
    dimAgent: 1,
  });
}

const S4_LABELS = ['Liquidity', 'Interest Rates', 'Policy', 'Technology', 'Risk Appetite', 'Information Speed'];
const S4_ANCHORS: [number, number][] = [
  [0.055, 0.4],
  [0.085, 0.82],
  [0.3, 0.075],
  [0.705, 0.06],
  [0.955, 0.3],
  [0.905, 0.88],
];

function drawS4(ctx: CanvasRenderingContext2D, w: number, h: number, p: number, t: number, engine: EcologyEngine, _walk: Float32Array): void {
  const tx = w * 0.26;
  const ty = h * 0.2;
  const sx = w * 0.48;
  const sy = h * 0.62;
  // Micro-tilt: the map stands up for a moment, then settles back.
  const l = (p - 0.6) / 0.2;
  const tau = smooth01((l - 0.35) / 0.2) * (1 - smooth01((l - 0.75) / 0.15));
  const tilt = 0.09 * tau;
  const heightScale = sy * 0.17 * tau;
  ctx.save();
  ctx.translate(w * 0.5, h * 0.5);
  ctx.rotate(-tilt);
  ctx.translate(-w * 0.5, -h * 0.5);
  renderEcology(ctx, engine, {
    tx,
    ty,
    scaleX: sx,
    scaleY: sy,
    shadeAlpha: 0.6,
    contourAlpha: 1,
    flowAlpha: 0.7,
    agentScale: 0.5,
    showLinks: true,
    showAlpha: false,
    time: t,
    dimAgent: 1,
    heightScale,
  });
  ctx.restore();
  // slow field labels with leader lines to the terrain features
  const reveal = clamp01((p - 0.795) / 0.09);
  const feats = engine.landscape.features;
  for (let i = 0; i < S4_LABELS.length; i++) {
    const f = feats[i % feats.length];
    const fx = tx / w + f.x * (sx / w);
    const fy = ty / h + f.y * (sy / h) + heightAt(f.x, f.y, t, engine.landscape) * (heightScale / h);
    const [ax, ay] = S4_ANCHORS[i];
    ctx.globalAlpha = 0.6 * reveal;
    ctx.strokeStyle = 'rgba(236,231,218,0.3)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(ax * w, ay * h);
    ctx.lineTo(fx * w, fy * h);
    ctx.stroke();
    ctx.fillStyle = 'rgba(134,207,218,0.65)';
    ctx.beginPath();
    ctx.arc(fx * w, fy * h, 2.2, 0, TAU);
    ctx.fill();
    canvasLabel(ctx, S4_LABELS[i].toUpperCase(), ax * w + (ax > 0.5 ? -12 : 12), ay * h, {
      color: 'rgba(236,231,218,0.6)',
      align: ax > 0.5 ? 'right' : 'left',
      spacing: '2px',
    });
    ctx.globalAlpha = 1;
  }
}

const S5_WORDS = ['Selection', 'Feedback', 'Constraint', 'Adaptation', 'Difference', 'Recursion', 'Multiscale Coupling'];
const S5_NODES: [number, number][] = [
  [0, 0],
  [0, -1.05],
  [0.92, 0.42],
  [-0.92, 0.42],
  [0, -1.85],
  [1.35, 0.85],
  [-1.35, 0.85],
];
const S5_EDGES: [number, number, number][] = [
  [0, 1, 0.12],
  [0, 2, 0.12],
  [0, 3, 0.12],
  [1, 2, 0.14],
  [2, 3, 0.14],
  [3, 1, 0.14],
  [4, 1, -0.1],
  [4, 3, 0.1],
  [5, 1, 0.18],
  [5, 2, -0.1],
  [6, 3, -0.18],
  [6, 2, 0.1],
  [5, 5, 0],
  [6, 4, 0.22],
];

function drawS5(ctx: CanvasRenderingContext2D, w: number, h: number, p: number, t: number, _engine: EcologyEngine, _walk: Float32Array): void {
  const cx = w * 0.5;
  const cy = h * 0.47;
  const rx = w * 0.27;
  const ry = h * 0.235;
  const rt = t * 0.006 + Math.sin(t * 0.04) * 0.05;
  const pos = S5_NODES.map(([nx, ny]) => {
    const x = cx + nx * rx;
    const y = cy + ny * ry;
    const dx = x - cx;
    const dy = y - cy;
    const c = Math.cos(rt);
    const s = Math.sin(rt);
    return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c };
  });
  const reveal = clamp01((p - 0.815) / 0.1);
  const wordAlpha = (i: number) => clamp01(reveal * 7.5 - i * 1.15);
  // faint field rings
  ctx.strokeStyle = 'rgba(236,231,218,0.05)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx * 1.18, ry * 1.18, 0, 0, TAU);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx * 1.55, ry * 1.55, 0, 0, TAU);
  ctx.stroke();
  // edges
  ctx.lineWidth = 1;
  for (const [a, b, curve] of S5_EDGES) {
    const o = Math.min(wordAlpha(a), wordAlpha(b)) * 0.55;
    if (o <= 0.005) continue;
    ctx.strokeStyle = 'rgba(134,207,218,0.55)';
    ctx.globalAlpha = o;
    if (a === b) {
      ctx.beginPath();
      ctx.arc(pos[a].x, pos[a].y - 12, 9, 0, TAU);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(pos[a].x, pos[a].y);
      const mxp = (pos[a].x + pos[b].x) / 2 + curve * (pos[a].y - pos[b].y);
      const myp = (pos[a].y + pos[b].y) / 2 - curve * (pos[a].x - pos[b].x);
      ctx.quadraticCurveTo(mxp, myp, pos[b].x, pos[b].y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  // nodes + words
  for (let i = 0; i < S5_WORDS.length; i++) {
    const a = wordAlpha(i);
    if (a <= 0.005) continue;
    const pt = pos[i];
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(134,207,218,0.07)';
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 15, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#86cfda';
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 2.6, 0, TAU);
    ctx.fill();
    canvasLabel(ctx, S5_WORDS[i], pt.x, pt.y + (i === 4 ? -20 : 18), {
      color: 'rgba(236,231,218,0.75)',
      spacing: '2px',
      font: '500 10px ui-monospace, Consolas, monospace',
    });
    ctx.globalAlpha = 1;
  }
}

function drawGlobalLayer(ctx: CanvasRenderingContext2D, w: number, h: number, p: number, t: number, g: GlobalLayer): void {
  const sp = smooth01(p);
  const zoom = lerp(1.5, 0.82, sp);
  ctx.save();
  ctx.translate(w * 0.5 + Math.sin(t * 0.05) * 8, h * 0.5);
  ctx.scale(w * zoom, h * zoom);
  ctx.translate(-0.5, -0.5);
  ctx.strokeStyle = 'rgba(236,231,218,0.05)';
  ctx.lineWidth = 1.2 / (w * zoom);
  for (const c of g.contours) {
    ctx.beginPath();
    for (let i = 0; i < c.length; i += 4) {
      ctx.moveTo(c[i], c[i + 1]);
      ctx.lineTo(c[i + 2], c[i + 3]);
    }
    ctx.stroke();
  }
  ctx.restore();
  for (const pt of g.particles) {
    const x = (((pt.x + t * 0.012 * pt.depth + Math.sin(t * 0.1 + pt.phase) * 0.0004) % 1) + 1) % 1;
    const y = (((pt.y + t * 0.008 * pt.depth) % 1) + 1) % 1;
    const r = lerp(1.7, 0.7, sp) * (0.5 + pt.depth * 0.8);
    const a = (0.05 + pt.depth * 0.1) * (1 - sp * 0.5);
    ctx.fillStyle = 'rgba(134,207,218,' + a.toFixed(3) + ')';
    ctx.beginPath();
    ctx.arc(x * w, y * h, r, 0, TAU);
    ctx.fill();
  }
}

/* ---------------- component ---------------- */

interface Props {
  progress: MotionValue<number>;
  inView: boolean;
  reduced: boolean;
  budget: number;
}

export default function AscentCanvas({ progress, inView, reduced, budget }: Props) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<EcologyEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new EcologyEngine({ seed: 'feiniao-ascent', budget: Math.min(1, budget * 0.85), alphaEnabled: false });
  }
  const engine = engineRef.current;
  const walk = useMemo(() => buildPriceWalk(PRICE_SEED), []);
  const globals = useMemo(buildGlobalLayer, []);
  const pRef = useRef(0);
  const tRef = useRef(0);
  const lastRef = useRef(0);
  const dimsRef = useRef({ w: 0, h: 0, dpr: 1 });

  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { w, h, dpr } = dimsRef.current;
    if (!w || !h) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const p = pRef.current;
    const t = tRef.current;
    drawGlobalLayer(ctx, w, h, p, t, globals);
    for (let s = 0; s < 5; s++) {
      const o = stageWindow(s, p);
      if (o < 0.004) continue;
      ctx.save();
      ctx.globalAlpha = o;
      if (s === 0) drawS1(ctx, w, h, p, t, engine, walk);
      else if (s === 1) drawS2(ctx, w, h, p, t, engine, walk);
      else if (s === 2) drawS3(ctx, w, h, p, t, engine, walk);
      else if (s === 3) drawS4(ctx, w, h, p, t, engine, walk);
      else drawS5(ctx, w, h, p, t, engine, walk);
      ctx.restore();
    }
  }, [engine, walk, globals]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      dimsRef.current = { w, h, dpr };
      drawFrame();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [drawFrame]);

  useEffect(() => {
    const unsub = progress.on('change', (v: number) => {
      pRef.current = v;
      soundscape.updateAscent(v);
      if (reduced) drawFrame();
    });
    return unsub;
  }, [progress, reduced, drawFrame]);

  useEffect(() => {
    if (inView) soundscape.setSection('ascent');
  }, [inView]);

  useEffect(() => {
    if (reduced) {
      for (let i = 0; i < 160; i++) engine.step(0.05);
      drawFrame();
      return;
    }
    if (!inView) return;
    let raf = 0;
    let alive = true;
    const frame = (ts: number) => {
      if (!alive) return;
      const dt = Math.min(0.05, lastRef.current ? (ts - lastRef.current) / 1000 : 0.016);
      lastRef.current = ts;
      tRef.current += dt;
      engine.step(dt);
      soundscape.updateAscent(pRef.current);
      drawFrame();
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
  }, [inView, reduced, engine, drawFrame]);

  return (
    <div ref={wrapRef} className="ascent-canvas" aria-hidden>
      <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
    </div>
  );
}
