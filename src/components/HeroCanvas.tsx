import { useEffect, useMemo, useRef } from 'react';
import { TAU } from '../simulation/math';
import { makeRng, gaussian } from '../simulation/rng';
import { contourSegments, defaultLandscape, sampleHeightGrid, type LandscapeParams } from '../simulation/landscape';
import { clamp01, lerp } from '../simulation/math';

/**
 * Quiet animated field behind the hero:
 * faint topographic contours, drifting particles, sparse network nodes
 * and one abstract market trajectory — with mouse parallax.
 */

interface HeroLayer {
  contours: number[][];
  trajectory: Float32Array;
  nodes: { x: number; y: number; phase: number }[];
  edgesA: [number, number][];
  edgesB: [number, number][];
  particles: { x: number; y: number; depth: number; phase: number; hue: number }[];
}

function staticHeight(x: number, y: number, lp: LandscapeParams): number {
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
}

function buildHeroLayer(): HeroLayer {
  const lp = defaultLandscape('feiniao-hero');
  const g = sampleHeightGrid((x, y) => staticHeight(x, y, lp), 44, 28);
  let mn = Infinity;
  let mx = -Infinity;
  for (let i = 0; i < g.length; i++) {
    if (g[i] < mn) mn = g[i];
    if (g[i] > mx) mx = g[i];
  }
  const contours: number[][] = [];
  for (const q of [0.35, 0.62]) {
    contours.push(contourSegments(g, 44, 28, 0, 0, 1, 1, mn + (mx - mn) * q));
  }
  const rng = makeRng('hero-layer');
  const n = 300;
  const trajectory = new Float32Array(n);
  let v = 0;
  for (let i = 0; i < n; i++) {
    v = v * 0.985 + 0.0011 + gaussian(rng) * 0.011;
    trajectory[i] = v;
  }
  let tmin = Infinity;
  let tmax = -Infinity;
  for (let i = 0; i < n; i++) {
    if (trajectory[i] < tmin) tmin = trajectory[i];
    if (trajectory[i] > tmax) tmax = trajectory[i];
  }
  const mid = (tmin + tmax) / 2;
  const r2 = Math.max(0.0001, (tmax - tmin) / 2);
  for (let i = 0; i < n; i++) trajectory[i] = (trajectory[i] - mid) / r2;

  const nodes = Array.from({ length: 10 }, () => ({ x: rng(), y: rng(), phase: rng() * TAU }));
  const near = (i: number): [number, number][] => {
    const ds = nodes
      .map((nd, j) => ({ j, d: Math.hypot(nd.x - nodes[i].x, nd.y - nodes[i].y) }))
      .filter((o) => o.j !== i)
      .sort((a, b) => a.d - b.d);
    return ds.slice(0, 2).map((o) => [i, o.j] as [number, number]);
  };
  const edgesA: [number, number][] = [];
  const edgesB: [number, number][] = [];
  for (let i = 0; i < nodes.length; i++) {
    for (const e of near(i)) {
      (i % 2 === 0 ? edgesA : edgesB).push(e);
    }
  }
  const particles = Array.from({ length: 42 }, () => ({
    x: rng(),
    y: rng(),
    depth: 0.35 + rng() * 0.65,
    phase: rng() * TAU,
    hue: rng() < 0.55 ? 0 : 1,
  }));
  return { contours, trajectory, nodes, edgesA, edgesB, particles };
}

interface Props {
  inView: boolean;
  reduced: boolean;
}

export default function HeroCanvas({ inView, reduced }: Props) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const layer = useMemo(buildHeroLayer, []);
  const dimsRef = useRef({ w: 0, h: 0, dpr: 1 });
  const tRef = useRef(2.5);
  const lastRef = useRef(0);
  const mouseTarget = useRef({ x: 0, y: 0 });
  const mouseCur = useRef({ x: 0, y: 0 });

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
      draw();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);

  useEffect(() => {
    if (reduced) return;
    const onMove = (e: MouseEvent) => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      mouseTarget.current = { x: (e.clientX / w - 0.5) * 2, y: (e.clientY / h - 0.5) * 2 };
    };
    window.addEventListener('mousemove', onMove, { passive: true });
    return () => window.removeEventListener('mousemove', onMove);
  }, [reduced]);

  const draw = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { w, h, dpr } = dimsRef.current;
    if (!w || !h) return;
    const t = tRef.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const cur = mouseCur.current;
    const target = mouseTarget.current;
    cur.x += (target.x - cur.x) * 0.05;
    cur.y += (target.y - cur.y) * 0.05;

    // Layer 1 (deep): contours + trajectory
    ctx.save();
    ctx.translate(cur.x * 12, cur.y * 8);
    ctx.scale(1.12, 1.12);
    drawContours(ctx, w, h, layer);
    drawTrajectory(ctx, w, h, t, layer);
    ctx.restore();

    // Layer 2: network
    ctx.save();
    ctx.translate(cur.x * 7, cur.y * 5);
    drawNetwork(ctx, w, h, t, layer);
    ctx.restore();

    // Layer 3: particles
    ctx.save();
    ctx.translate(cur.x * 4, cur.y * 3);
    drawParticles(ctx, w, h, t, layer);
    ctx.restore();
  };

  useEffect(() => {
    if (!inView || reduced) {
      draw();
      return;
    }
    let raf = 0;
    let alive = true;
    const frame = (ts: number) => {
      if (!alive) return;
      const dt = Math.min(0.05, lastRef.current ? (ts - lastRef.current) / 1000 : 0.016);
      lastRef.current = ts;
      tRef.current += dt;
      draw();
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inView, reduced]);

  return (
    <div ref={wrapRef} className="hero-canvas" aria-hidden>
      <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
    </div>
  );
}

function drawContours(ctx: CanvasRenderingContext2D, w: number, h: number, layer: HeroLayer): void {
  ctx.strokeStyle = 'rgba(236,231,218,0.045)';
  ctx.lineWidth = 1;
  for (const c of layer.contours) {
    ctx.beginPath();
    for (let i = 0; i < c.length; i += 4) {
      ctx.moveTo(c[i] * w, c[i + 1] * h);
      ctx.lineTo(c[i + 2] * w, c[i + 3] * h);
    }
    ctx.stroke();
  }
}

function drawTrajectory(ctx: CanvasRenderingContext2D, w: number, h: number, t: number, layer: HeroLayer): void {
  const n = layer.trajectory.length;
  const X = (i: number) => w * (0.08 + (0.84 * i) / (n - 1));
  const Y = (i: number) => h * (0.68 - layer.trajectory[i] * 0.3);
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(236,231,218,0.34)';
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const x = X(i);
    const y = Y(i);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  const hi = Math.floor(((t * 0.05) % 1) * n);
  for (let k = 0; k < 30; k++) {
    const i = hi - k;
    if (i < 0) continue;
    const a = clamp01(1 - k / 30);
    ctx.fillStyle = `rgba(134,207,218,${0.5 * a})`;
    ctx.beginPath();
    ctx.arc(X(i), Y(i), k === 0 ? 2.6 : 1.4, 0, TAU);
    ctx.fill();
  }
}

function drawNetwork(ctx: CanvasRenderingContext2D, w: number, h: number, t: number, layer: HeroLayer): void {
  const set = Math.floor(t / 8) % 2 === 0 ? layer.edgesA : layer.edgesB;
  const fade = clamp01(1 - Math.abs(((t % 8) - 4) / 2));
  ctx.strokeStyle = `rgba(134,207,218,${0.08 + fade * 0.1})`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const [a, b] of set) {
    ctx.moveTo(layer.nodes[a].x * w, layer.nodes[a].y * h);
    ctx.lineTo(layer.nodes[b].x * w, layer.nodes[b].y * h);
  }
  ctx.stroke();
  for (const nd of layer.nodes) {
    const r = 1.5 + Math.sin(t * 0.5 + nd.phase) * 0.7;
    ctx.strokeStyle = 'rgba(236,231,218,0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(nd.x * w, nd.y * h, r + 3.4, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = 'rgba(236,231,218,0.55)';
    ctx.beginPath();
    ctx.arc(nd.x * w, nd.y * h, r, 0, TAU);
    ctx.fill();
  }
}

function drawParticles(ctx: CanvasRenderingContext2D, w: number, h: number, t: number, layer: HeroLayer): void {
  for (const pt of layer.particles) {
    const x = (((pt.x + t * 0.012 * pt.depth + Math.sin(t * 0.1 + pt.phase) * 0.0006) % 1) + 1) % 1;
    const y = (((pt.y + t * 0.008 * pt.depth) % 1) + 1) % 1;
    const r = lerp(0.7, 1.8, pt.depth);
    const a = 0.05 + pt.depth * 0.12;
    ctx.fillStyle = pt.hue === 0 ? `rgba(134,207,218,${a})` : `rgba(236,231,218,${a * 0.8})`;
    ctx.beginPath();
    ctx.arc(x * w, y * h, r, 0, TAU);
    ctx.fill();
  }
}
