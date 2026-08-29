import { TAU, clamp01, lerp, smooth01 } from './math';
import { contourSegments, sampleHeightGrid, heightAt, gradientAt } from './landscape';
import { SPECIES_BY_ID, TRAIL_LEN } from './species';
import { makeRng } from './rng';
import type { EcologyEngine } from './ecologyEngine';

/**
 * Shared 2.5D renderer for the ecology engine — used by the interactive
 * Market Ecology canvas and the Bird's-eye Ascent (stages 3 and 4).
 *
 * V0.2 terrain upgrade: the flat contour map becomes a shaded relief map.
 *   • hillshade (fixed NW light, drifting ~20° during a regime shift)
 *   • hypsometric altitude bands, incl. a faint cyan "equilibrium band"
 *     marking the altitude where mean-reversion agents anchor
 *   • index contours aligned to the band boundaries
 *   • downhill streamlines (terrain skeleton)
 *   • a small altitude legend (optional)
 *   • pre-flip structural strain: contours tremble, light flickers
 *   • optional vertical displacement (heightScale) for the S4 micro-tilt
 */

export const MONO = "ui-monospace, 'Cascadia Mono', 'JetBrains Mono', Consolas, 'SF Mono', monospace";

export interface RenderEcologyOpts {
  tx: number;
  ty: number;
  scaleX: number;
  scaleY: number;
  shadeAlpha?: number;
  contourAlpha?: number;
  flowAlpha?: number;
  agentScale?: number;
  showLinks?: boolean;
  showAlpha?: boolean;
  dimAgent?: number;
  trails?: boolean;
  trailAlpha?: number;
  time: number;
  /** Vertical displacement factor for 2.5D micro-tilt (0 = flat map). */
  heightScale?: number;
  showLegend?: boolean;
}

export function setLetterSpacing(ctx: CanvasRenderingContext2D, v: string): void {
  try {
    (ctx as unknown as { letterSpacing?: string }).letterSpacing = v;
  } catch {
    /* unsupported — ignore */
  }
}

export function hexToRgba(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

export function canvasLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  opts: { color?: string; font?: string; align?: CanvasTextAlign; spacing?: string; offsetY?: number } = {},
): void {
  ctx.save();
  ctx.fillStyle = opts.color ?? 'rgba(236,231,218,0.55)';
  ctx.font = opts.font ?? `500 9px ${MONO}`;
  ctx.textAlign = opts.align ?? 'center';
  ctx.textBaseline = 'middle';
  if (opts.spacing) setLetterSpacing(ctx, opts.spacing);
  ctx.fillText(text, x, y + (opts.offsetY ?? 0));
  ctx.restore();
}

export function drawArrow(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
  width = 1,
): void {
  const ang = Math.atan2(y1 - y0, x1 - x0);
  const len = Math.hypot(x1 - x0, y1 - y0);
  const head = Math.min(7, len * 0.4);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x1 - Math.cos(ang - 0.45) * head, y1 - Math.sin(ang - 0.45) * head);
  ctx.lineTo(x1 - Math.cos(ang + 0.45) * head, y1 - Math.sin(ang + 0.45) * head);
  ctx.closePath();
  ctx.fill();
}

/* ---------------- terrain palette ---------------- */

const ALT_MIN = -1.5;
const ALT_MAX = 1.2;
/** Brighter hypsometric ramp: deep navy basins → moonlit slate ridges. */
const BAND_COLORS: [number, number, number][] = [
  [16, 30, 52],
  [20, 38, 64],
  [25, 46, 76],
  [31, 56, 90],
  [40, 68, 106],
  [52, 84, 126],
];
const EQ_CYAN: [number, number, number] = [134, 207, 218];

function bandIndexOf(h: number): number {
  const step = (ALT_MAX - ALT_MIN) / BAND_COLORS.length;
  return clamp01(Math.floor((h - ALT_MIN) / step)) === 0 ? 0 : Math.min(BAND_COLORS.length - 1, Math.floor((h - ALT_MIN) / step));
}

/** The altitude band where mean-reversion agents anchor (live statistic). */
function equilibriumBand(engine: EcologyEngine): number {
  let mean = 0;
  let n = 0;
  for (const a of engine.agents) {
    if (a.species === 'revert') {
      mean += a.level;
      n++;
    }
  }
  return n === 0 ? 2 : bandIndexOf(mean / n);
}

/** Light azimuth: fixed NW, drifting briefly while a regime shift runs. */
function lightAzimuth(engine: EcologyEngine, time: number): number {
  let az = Math.PI * 1.75; // 315° = NW
  if (engine.regimeActive) {
    const frac = clamp01(engine.regimeTarget === 1 ? engine.regimeMix : 1 - engine.regimeMix);
    az += 0.35 * Math.sin(Math.PI * frac);
  }
  if (engine.strain > 0.7) {
    const t = (engine.strain - 0.7) / 0.3;
    az += Math.sin(time * 38) * 0.04 * t;
  }
  return az;
}

/* ---------------- hillshade offscreen ---------------- */

const SHADE_W = 220;
const SHADE_H = 140;
let shadeCanvas: HTMLCanvasElement | null = null;
let shadeForEngine: EcologyEngine | null = null;
let shadeTime = -999;
let grainCanvas: HTMLCanvasElement | null = null;

/** Tiled paper-grain: keeps the upscaled shading from looking mushy. */
function ensureGrain(): HTMLCanvasElement {
  if (grainCanvas) return grainCanvas;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  if (g) {
    const img = g.createImageData(128, 128);
    const rng = makeRng('terrain-grain');
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 128 + (rng() - 0.5) * 90;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }
  grainCanvas = c;
  return c;
}

/**
 * Relief shading: ambient + Lambert diffuse + specular glint on steep
 * NW-facing slopes, valley ambient-occlusion and ridge brightening —
 * the full set of cheap cartographic 3D cues, still pure software.
 */
function recomputeShade(engine: EcologyEngine, time: number, lightAz: number): void {
  if (!shadeCanvas) {
    shadeCanvas = document.createElement('canvas');
    shadeCanvas.width = SHADE_W;
    shadeCanvas.height = SHADE_H;
  }
  const sc = shadeCanvas.getContext('2d');
  if (!sc) return;
  const img = sc.createImageData(SHADE_W, SHADE_H);
  const eqBand = equilibriumBand(engine);
  const eps = 1 / (SHADE_W - 1);
  const cosEl = 0.7071;
  const lx = Math.cos(lightAz) * cosEl;
  const ly = Math.sin(lightAz) * cosEl;
  const lz = 0.7071;
  // half-vector between light and the (top-down) view for specular
  const hzn = (lz + 1);
  const hl = Math.sqrt(lx * lx + ly * ly + hzn * hzn);
  const hxn = lx / hl;
  const hyn = ly / hl;
  const hzv = hzn / hl;
  const bandStep = (ALT_MAX - ALT_MIN) / BAND_COLORS.length;
  for (let j = 0; j < SHADE_H; j++) {
    for (let i = 0; i < SHADE_W; i++) {
      const x = i / (SHADE_W - 1);
      const y = j / (SHADE_H - 1);
      const h = heightAt(x, y, time, engine.landscape);
      const hx = heightAt(Math.min(1, x + eps), y, time, engine.landscape);
      const hy = heightAt(x, Math.min(1, y + eps), time, engine.landscape);
      const gx = hx - h;
      const gy = hy - h;
      const nl = Math.sqrt(gx * gx + gy * gy + 1);
      const nx = -gx / nl;
      const ny = -gy / nl;
      const nz = 1 / nl;
      const lambert = Math.max(0, nx * lx + ny * ly + nz * lz);
      const spec = Math.pow(Math.max(0, nx * hxn + ny * hyn + nz * hzv), 22);
      const ao = 1 - 0.32 * smooth01((h + 1.3) / 1.15);
      const ridge = 1 + 0.15 * smooth01((h - 0.35) / 0.7);
      const f = (0.44 + 0.56 * lambert) * ao * ridge;
      // band color with a gentle upward blend (avoids posterization)
      const fp = (h - ALT_MIN) / bandStep;
      const bi = Math.min(BAND_COLORS.length - 1, Math.max(0, Math.floor(fp)));
      const frac = fp - Math.floor(fp);
      const bi2 = Math.min(BAND_COLORS.length - 1, bi + 1);
      const m = 0.18 * clamp01(frac);
      let r = BAND_COLORS[bi][0] * (1 - m) + BAND_COLORS[bi2][0] * m;
      let g = BAND_COLORS[bi][1] * (1 - m) + BAND_COLORS[bi2][1] * m;
      let b = BAND_COLORS[bi][2] * (1 - m) + BAND_COLORS[bi2][2] * m;
      if (bi === eqBand) {
        r += (EQ_CYAN[0] - r) * 0.16;
        g += (EQ_CYAN[1] - g) * 0.16;
        b += (EQ_CYAN[2] - b) * 0.16;
      }
      const k = (j * SHADE_W + i) * 4;
      img.data[k] = Math.min(255, Math.round(r * f + 30 * spec));
      img.data[k + 1] = Math.min(255, Math.round(g * f + 38 * spec));
      img.data[k + 2] = Math.min(255, Math.round(b * f + 46 * spec));
      img.data[k + 3] = 255;
    }
  }
  sc.putImageData(img, 0, 0);
  shadeForEngine = engine;
  shadeTime = time;
}

function drawShade(
  ctx: CanvasRenderingContext2D,
  engine: EcologyEngine,
  tx: number,
  ty: number,
  sx: number,
  sy: number,
  alpha: number,
  time: number,
  heightScale: number,
): void {
  if (alpha <= 0.01) return;
  if (shadeForEngine !== engine || time - shadeTime > 0.25 || engine.regimeActive) {
    recomputeShade(engine, time, lightAzimuth(engine, time));
  }
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = true;
  if (heightScale > 0.01) {
    // Strip-warp the shading so it follows the micro-tilted surface.
    const strips = 22;
    const step = 1 / strips;
    for (let j = 0; j < strips; j++) {
      const fy = (j + 0.5) * step;
      const hAvg =
        (heightAt(0.15, fy, time, engine.landscape) +
          heightAt(0.5, fy, time, engine.landscape) +
          heightAt(0.85, fy, time, engine.landscape)) /
        3;
      const dy = ty + j * step * sy + hAvg * heightScale;
      const srcY = Math.floor(j * step * SHADE_H);
      const srcH = Math.min(Math.ceil(step * SHADE_H) + 1, SHADE_H - srcY);
      ctx.drawImage(shadeCanvas!, 0, srcY, SHADE_W, srcH, tx, dy, sx, step * sy + 1);
    }
  } else {
    ctx.drawImage(shadeCanvas!, tx, ty, sx, sy);
  }
  // paper grain — hides upscale mush, gives print-map texture
  ctx.globalCompositeOperation = 'overlay';
  ctx.globalAlpha = 0.1;
  ctx.drawImage(ensureGrain(), tx, ty, sx, sy);
  ctx.restore();
}

/* ---------------- streamlines (terrain skeleton) ---------------- */

interface StreamPoint {
  x: number;
  y: number;
  h: number;
}

let streamCache: { engine: EcologyEngine | null; time: number; paths: StreamPoint[][] } = { engine: null, time: -999, paths: [] };

function computeStreams(engine: EcologyEngine, time: number): StreamPoint[][] {
  const seeds: [number, number][] = [];
  for (const f of engine.landscape.features) {
    if (f.kind === 'ridge') {
      seeds.push([clamp01(f.x), clamp01(f.y)]);
      seeds.push([clamp01(f.x + 0.05), clamp01(f.y - 0.05)]);
    }
  }
  const paths: StreamPoint[][] = [];
  for (const [sx0, sy0] of seeds) {
    const pts: StreamPoint[] = [];
    let x = sx0;
    let y = sy0;
    for (let k = 0; k < 70; k++) {
      const h = heightAt(x, y, time, engine.landscape);
      pts.push({ x, y, h });
      const g = gradientAt(x, y, time, engine.landscape);
      const gl = Math.hypot(g.gx, g.gy);
      if (gl < 0.12) break;
      x -= (g.gx / gl) * 0.018;
      y -= (g.gy / gl) * 0.018;
      if (x < 0 || x > 1 || y < 0 || y > 1) break;
    }
    if (pts.length > 8) paths.push(pts);
  }
  return paths;
}

function drawStreams(ctx: CanvasRenderingContext2D, engine: EcologyEngine, tx: number, ty: number, sx: number, sy: number, alpha: number, time: number, heightScale: number): void {
  if (alpha <= 0.01) return;
  if (streamCache.engine !== engine || time - streamCache.time > 0.25 || engine.regimeActive) {
    streamCache = { engine, time, paths: computeStreams(engine, time) };
  }
  ctx.save();
  ctx.strokeStyle = `rgba(236,231,218,${0.16 * alpha})`;
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 5]);
  ctx.lineDashOffset = -time * 8;
  for (const path of streamCache.paths) {
    ctx.beginPath();
    for (let i = 0; i < path.length; i++) {
      const px = tx + path[i].x * sx;
      const py = ty + path[i].y * sy + path[i].h * heightScale;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.restore();
}

/* ---------------- bilinear lookup for displaced contours ---------------- */

function bilinear(g: Float32Array, cols: number, rows: number, x: number, y: number): number {
  const fx = clamp01(x) * (cols - 1);
  const fy = clamp01(y) * (rows - 1);
  const i0 = Math.floor(fx);
  const j0 = Math.floor(fy);
  const i1 = Math.min(cols - 1, i0 + 1);
  const j1 = Math.min(rows - 1, j0 + 1);
  const tx = fx - i0;
  const ty = fy - j0;
  const a = g[j0 * cols + i0];
  const b = g[j0 * cols + i1];
  const c = g[j1 * cols + i0];
  const d = g[j1 * cols + i1];
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}

/* ---------------- main render ---------------- */

export function renderEcology(ctx: CanvasRenderingContext2D, engine: EcologyEngine, opts: RenderEcologyOpts): void {
  const { tx, ty, scaleX, scaleY } = opts;
  const shadeAlpha = opts.shadeAlpha ?? 0.5;
  const contourAlpha = opts.contourAlpha ?? 0.8;
  const flowAlpha = opts.flowAlpha ?? 0.5;
  const agentScale = opts.agentScale ?? 1;
  const heightScale = opts.heightScale ?? 0;
  const time = opts.time;

  drawShade(ctx, engine, tx, ty, scaleX, scaleY, shadeAlpha, time, heightScale);
  drawStreams(ctx, engine, tx, ty, scaleX, scaleY, flowAlpha, time, heightScale);

  // Index contours at the altitude-band boundaries (aligned with the tints).
  const cols = 46;
  const rows = 30;
  const grid = sampleHeightGrid((x, y) => heightAt(x, y, time, engine.landscape), cols, rows);
  const bandStep = (ALT_MAX - ALT_MIN) / BAND_COLORS.length;
  const tremble = engine.strain > 0.7 ? (engine.strain - 0.7) / 0.3 : 0;
  // Engraved contours: dark under-stroke seats the ivory line on the terrain.
  for (let pass = 0; pass < 2; pass++) {
    ctx.lineWidth = pass === 0 ? 2.6 : 1;
    ctx.strokeStyle = pass === 0 ? 'rgba(5,10,20,0.4)' : '';
    for (let k = 1; k < BAND_COLORS.length; k++) {
      let level = ALT_MIN + k * bandStep;
      if (tremble > 0) level += Math.sin(time * 26 + k * 2.1) * 0.012 * tremble;
      const segs = contourSegments(grid, cols, rows, 0, 0, 1, 1, level);
      if (pass === 1) {
        const isIndex = k % 2 === 1;
        ctx.strokeStyle = `rgba(236,231,218,${(0.1 + (isIndex ? 0.05 : 0)) * contourAlpha})`;
      }
      ctx.beginPath();
      for (let i = 0; i < segs.length; i += 4) {
        const x0 = segs[i];
        const y0 = segs[i + 1];
        const x1 = segs[i + 2];
        const y1 = segs[i + 3];
        ctx.moveTo(tx + x0 * scaleX, ty + y0 * scaleY + bilinear(grid, cols, rows, x0, y0) * heightScale);
        ctx.lineTo(tx + x1 * scaleX, ty + y1 * scaleY + bilinear(grid, cols, rows, x1, y1) * heightScale);
      }
      ctx.stroke();
    }
  }

  if (flowAlpha > 0.01) drawFlow(ctx, engine, tx, ty, scaleX, scaleY, flowAlpha, time, heightScale);
  if (opts.showAlpha && engine.alpha.intensity > 0.02) drawAlphaGlow(ctx, engine, tx, ty, scaleX, scaleY, time, heightScale);
  if (opts.showLinks) drawMakerLinks(ctx, engine, tx, ty, scaleX, scaleY, time, heightScale);
  if (opts.trails && (opts.trailAlpha ?? 0) > 0.01) drawTrails(ctx, engine, tx, ty, scaleX, scaleY, opts.trailAlpha ?? 0, time, heightScale);
  drawAgents(ctx, engine, tx, ty, scaleX, scaleY, agentScale, opts.dimAgent ?? 1, time, heightScale);
  drawShocks(ctx, engine, tx, ty, scaleX, scaleY, time, heightScale);
  if (opts.showAlpha && engine.alpha.intensity > 0.05) drawAlphaLabel(ctx, engine, tx, ty, scaleX, scaleY, time, heightScale);
  if (opts.showLegend) drawLegend(ctx, engine, tx, ty, time);
}

function drawFlow(
  ctx: CanvasRenderingContext2D,
  engine: EcologyEngine,
  tx: number,
  ty: number,
  sx: number,
  sy: number,
  alpha: number,
  time: number,
  heightScale: number,
): void {
  ctx.save();
  ctx.strokeStyle = `rgba(236,231,218,${0.09 * alpha})`;
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 6]);
  ctx.lineDashOffset = -time * 12;
  for (let j = 1; j < 4; j++) {
    for (let i = 1; i < 6; i++) {
      const x = i / 6;
      const y = j / 4;
      const g = gradientAt(x, y, time, engine.landscape);
      const gl = Math.hypot(g.gx, g.gy);
      if (gl < 0.15) continue;
      const dx = (-g.gx / gl) * 0.045;
      const dy = (-g.gy / gl) * 0.045;
      const h0 = heightAt(x - dx, y - dy, time, engine.landscape);
      const h1 = heightAt(x + dx, y + dy, time, engine.landscape);
      ctx.beginPath();
      ctx.moveTo(tx + (x - dx) * sx, ty + (y - dy) * sy + h0 * heightScale);
      ctx.lineTo(tx + (x + dx) * sx, ty + (y + dy) * sy + h1 * heightScale);
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);
  ctx.restore();
}

function drawAlphaGlow(
  ctx: CanvasRenderingContext2D,
  engine: EcologyEngine,
  tx: number,
  ty: number,
  sx: number,
  sy: number,
  time: number,
  heightScale: number,
): void {
  const al = engine.alpha;
  const x = tx + al.x * sx;
  const y = ty + al.y * sy + heightAt(al.x, al.y, time, engine.landscape) * heightScale;
  const I = al.intensity;
  const R = (0.05 + I * 0.1) * Math.min(sx, sy);
  const pulse = 1 + Math.sin(time * 2.2) * 0.05;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const grad = ctx.createRadialGradient(x, y, 0, x, y, R * pulse * 1.6);
  grad.addColorStop(0, `rgba(214,178,96,${0.34 * I})`);
  grad.addColorStop(0.4, `rgba(207,169,94,${0.14 * I})`);
  grad.addColorStop(1, 'rgba(207,169,94,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, R * pulse * 1.6, 0, TAU);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = `rgba(207,169,94,${0.5 * I})`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(x, y, R * pulse, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

function drawAlphaLabel(
  ctx: CanvasRenderingContext2D,
  engine: EcologyEngine,
  tx: number,
  ty: number,
  sx: number,
  sy: number,
  time: number,
  heightScale: number,
): void {
  const al = engine.alpha;
  const x = tx + al.x * sx;
  const y = ty + al.y * sy + heightAt(al.x, al.y, time, engine.landscape) * heightScale;
  const R = (0.05 + al.intensity * 0.1) * Math.min(sx, sy);
  ctx.fillStyle = 'rgba(207,169,94,0.85)';
  setLetterSpacing(ctx, '3px');
  ctx.font = `600 9px ${MONO}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText('ALPHA', x, y - R - 8);
  setLetterSpacing(ctx, '0px');
}

function drawMakerLinks(
  ctx: CanvasRenderingContext2D,
  engine: EcologyEngine,
  tx: number,
  ty: number,
  sx: number,
  sy: number,
  time: number,
  heightScale: number,
): void {
  const liq = engine.params.liquidity / 100;
  ctx.strokeStyle = `rgba(125,148,181,${0.1 + liq * 0.16})`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < engine.makers.length; i++) {
    for (let j = i + 1; j < engine.makers.length; j++) {
      const a = engine.makers[i];
      const b = engine.makers[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      if (dx * dx + dy * dy < 0.17 * 0.17) {
        ctx.moveTo(
          tx + a.x * sx,
          ty + a.y * sy + heightAt(a.x, a.y, time, engine.landscape) * heightScale,
        );
        ctx.lineTo(
          tx + b.x * sx,
          ty + b.y * sy + heightAt(b.x, b.y, time, engine.landscape) * heightScale,
        );
      }
    }
  }
  ctx.stroke();
}

function drawTrails(
  ctx: CanvasRenderingContext2D,
  engine: EcologyEngine,
  tx: number,
  ty: number,
  sx: number,
  sy: number,
  alpha: number,
  time: number,
  heightScale: number,
): void {
  ctx.lineWidth = 1;
  for (const a of engine.agents) {
    const def = SPECIES_BY_ID[a.species];
    ctx.strokeStyle = hexToRgba(def.color, 0.28 * alpha);
    ctx.beginPath();
    let pen = false;
    for (let k = 0; k < TRAIL_LEN; k++) {
      const idx = (a.trailHead + k) % TRAIL_LEN;
      const x = a.trail[idx * 2];
      const y = a.trail[idx * 2 + 1];
      if (Number.isNaN(x)) {
        pen = false;
        continue;
      }
      const px = tx + x * sx;
      const py = ty + y * sy + heightAt(x, y, time, engine.landscape) * heightScale;
      if (pen) ctx.lineTo(px, py);
      else {
        ctx.moveTo(px, py);
        pen = true;
      }
    }
    ctx.stroke();
  }
}

function drawAgents(
  ctx: CanvasRenderingContext2D,
  engine: EcologyEngine,
  tx: number,
  ty: number,
  sx: number,
  sy: number,
  scale: number,
  dim: number,
  time: number,
  heightScale: number,
): void {
  for (const a of engine.agents) {
    const hh = heightScale > 0 ? heightAt(a.x, a.y, time, engine.landscape) * heightScale : 0;
    const x = tx + a.x * sx;
    const y = ty + a.y * sy + hh;
    const fit = 0.75 + a.fitness * 0.7;
    if (a.switchFlash > 0) {
      ctx.strokeStyle = `rgba(236,231,218,${0.5 * a.switchFlash})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(x, y, 5.5 * (1.6 - a.switchFlash), 0, TAU);
      ctx.stroke();
    }
    switch (a.species) {
      case 'trend': {
        const len = 6.5 * scale * fit;
        const c = Math.cos(a.heading);
        const s = Math.sin(a.heading);
        ctx.strokeStyle = hexToRgba('#8fd6e0', 0.75 * dim);
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(x - c * len * 0.5, y - s * len * 0.5);
        ctx.lineTo(x + c * len * 0.3, y + s * len * 0.3);
        ctx.moveTo(x - c * len * 0.5 - s * len * 0.25, y - s * len * 0.5 + c * len * 0.25);
        ctx.lineTo(x - c * len * 0.5 + s * len * 0.25, y - s * len * 0.5 - c * len * 0.25);
        ctx.stroke();
        break;
      }
      case 'value': {
        ctx.fillStyle = hexToRgba('#8aa3c2', 0.8 * dim);
        ctx.beginPath();
        ctx.arc(x, y, 1.7 * scale * fit, 0, TAU);
        ctx.fill();
        break;
      }
      case 'revert': {
        ctx.strokeStyle = hexToRgba('#94ad99', 0.8 * dim);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(x, y, 1.6 * scale * fit, 0, TAU);
        ctx.stroke();
        break;
      }
      case 'arb': {
        const v = Math.hypot(a.vx, a.vy);
        ctx.strokeStyle = hexToRgba('#d8d2c0', clamp01(0.25 + v * 1.6) * dim);
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(x - a.vx * 0.05 * sx, y - a.vy * 0.05 * sy);
        ctx.lineTo(x, y);
        ctx.stroke();
        break;
      }
      case 'maker': {
        ctx.strokeStyle = hexToRgba('#7d94b5', 0.85 * dim);
        ctx.lineWidth = 1;
        const s2 = 2.2 * scale * fit;
        ctx.beginPath();
        ctx.moveTo(x - s2, y);
        ctx.lineTo(x + s2, y);
        ctx.moveTo(x, y - s2);
        ctx.lineTo(x, y + s2);
        ctx.stroke();
        break;
      }
      case 'event': {
        const al = clamp01(0.3 + a.burst * 0.6) * dim;
        ctx.fillStyle = hexToRgba('#c98e63', al);
        const c = Math.cos(a.heading);
        const s = Math.sin(a.heading);
        const r = 2.1 * scale * fit;
        ctx.beginPath();
        ctx.moveTo(x + c * r * 1.3, y + s * r * 1.3);
        ctx.lineTo(x - c * r * 0.8 + s * r * 0.7, y - s * r * 0.8 - c * r * 0.7);
        ctx.lineTo(x - c * r * 0.8 - s * r * 0.7, y - s * r * 0.8 + c * r * 0.7);
        ctx.closePath();
        ctx.fill();
        break;
      }
      default:
        break;
    }
  }
}

function drawShocks(
  ctx: CanvasRenderingContext2D,
  engine: EcologyEngine,
  tx: number,
  ty: number,
  sx: number,
  sy: number,
  time: number,
  heightScale: number,
): void {
  for (const s of engine.shocks) {
    const u = clamp01(1 - s.age / s.life);
    if (u <= 0) continue;
    const x = tx + s.x * sx;
    const y = ty + s.y * sy + heightAt(s.x, s.y, time, engine.landscape) * heightScale;
    const r = 3 + s.age * 0.02 * sx * (0.6 + s.amp);
    ctx.strokeStyle = `rgba(201,143,99,${0.3 * u})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.stroke();
  }
}

function drawLegend(ctx: CanvasRenderingContext2D, engine: EcologyEngine, tx: number, ty: number, time: number): void {
  const bx = tx + 14;
  const by = ty + 14;
  const bw = 9;
  const bh = 10;
  const eqBand = equilibriumBand(engine);
  for (let k = 0; k < BAND_COLORS.length; k++) {
    const c = BAND_COLORS[BAND_COLORS.length - 1 - k];
    ctx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
    ctx.fillRect(bx, by + k * bh, bw, bh);
  }
  ctx.strokeStyle = 'rgba(236,231,218,0.22)';
  ctx.lineWidth = 1;
  ctx.strokeRect(bx, by, bw, bh * BAND_COLORS.length);
  // equilibrium-band marker
  const ey = by + (BAND_COLORS.length - 1 - eqBand) * bh + bh / 2;
  ctx.strokeStyle = 'rgba(134,207,218,0.55)';
  ctx.beginPath();
  ctx.moveTo(bx + bw + 3, ey);
  ctx.lineTo(bx + bw + 9, ey);
  ctx.stroke();
  ctx.font = `8px ${MONO}`;
  ctx.fillStyle = 'rgba(236,231,218,0.4)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('+1.2', bx + bw + 12, by + 4);
  ctx.fillText('−1.5', bx + bw + 12, by + bh * BAND_COLORS.length - 4);
  void time;
}
