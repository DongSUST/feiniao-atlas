import { useEffect, useRef } from 'react';
import type { EcologyEngine, EcologyParams } from '../simulation/ecologyEngine';
import { renderEcology, MONO, setLetterSpacing } from '../simulation/renderEcology';
import { synthesizePriceSeries, type PriceSeriesResult } from '../simulation/priceProjection';
import { clamp01, easeInOutCubic, lerp, smooth01 } from '../simulation/math';
import { soundscape } from '../audio/soundscape';
import { SPECIES, type SpeciesId } from '../simulation/species';

/**
 * The living ecology field + the Ecology → Price projection machine.
 *
 * PROJECT TO PRICE runs five phases inside one canvas:
 *   1. the ecology slows down          (timeScale → 0.16)
 *   2. the field tilts / compresses    (2.5D → flat band)
 *   3. movements become trails         (trail persistence fades in)
 *   4. trails collapse onto a time axis (mapping lines to the price curve)
 *   5. the synthetic price story draws itself
 * RETURN TO ECOLOGY reverses the same path.
 */

export type ProjectionMode = 'ecology' | 'projecting' | 'projected';

export interface ProjectionApi {
  startProjection(): void;
  returnToEcology(): void;
}

interface Props {
  engine: EcologyEngine;
  params: EcologyParams;
  reduced: boolean;
  inView: boolean;
  onModeChange: (mode: ProjectionMode) => void;
  apiRef: React.MutableRefObject<ProjectionApi | null>;
}

interface ProjState {
  active: boolean;
  phase: number;
  dir: 1 | -1;
  series: PriceSeriesResult | null;
}

export default function EcologyCanvas({ engine, params, reduced, inView, onModeChange, apiRef }: Props) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dimsRef = useRef({ w: 0, h: 0, dpr: 1 });
  const lastRef = useRef(0);
  const audioAccumRef = useRef(0);
  const projRef = useRef<ProjState>({ active: false, phase: 0, dir: 1, series: null });
  const modeCbRef = useRef(onModeChange);
  modeCbRef.current = onModeChange;

  const settle = () => {
    for (let i = 0; i < 90; i++) engine.step(0.033);
  };

  useEffect(() => {
    engine.setParams(params);
    if (reduced) {
      settle();
      drawFrame();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, reduced]);

  const drawPrice = (ctx: CanvasRenderingContext2D, w: number, h: number, series: PriceSeriesResult, reveal: number) => {
    if (reveal <= 0) return;
    const N = series.values.length;
    const mX = w * 0.07;
    const pW = w * 0.86;
    const baseY = h * 0.845;
    const amp = h * 0.105;
    const X = (i: number) => mX + (i / (N - 1)) * pW;
    const Y = (i: number) => baseY - (series.values[i] - 0.5) * 2 * amp;
    const upto = Math.max(2, Math.min(N, Math.floor(reveal * N)));
    // axis
    ctx.strokeStyle = 'rgba(236,231,218,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(mX, baseY);
    ctx.lineTo(mX + pW, baseY);
    ctx.stroke();
    for (let i = 0; i <= 8; i++) {
      const xi = mX + (pW * i) / 8;
      ctx.beginPath();
      ctx.moveTo(xi, baseY);
      ctx.lineTo(xi, baseY + 3);
      ctx.stroke();
    }
    // area
    ctx.beginPath();
    ctx.moveTo(X(0), baseY);
    for (let i = 0; i < upto; i++) ctx.lineTo(X(i), Y(i));
    ctx.lineTo(X(upto - 1), baseY);
    ctx.closePath();
    ctx.fillStyle = 'rgba(134,207,218,0.06)';
    ctx.fill();
    // glow + line
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(X(0), Y(0));
    for (let i = 1; i < upto; i++) ctx.lineTo(X(i), Y(i));
    ctx.strokeStyle = 'rgba(134,207,218,0.14)';
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(236,231,218,0.9)';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    if (reveal > 0.85) {
      setLetterSpacing(ctx, '2.5px');
      ctx.font = '500 9px ' + MONO;
      ctx.fillStyle = 'rgba(236,231,218,0.5)';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('SYNTHETIC PRICE — PROJECTION OF THE CURRENT ECOLOGY', mX, baseY - amp * 2 - 30);
    }
    if (reveal > 0.75) {
      series.segments.forEach((seg, si) => {
        const i = seg.index;
        if (i >= upto) return;
        const xi = X(i);
        const labelY = baseY - amp * 2 - 12 - (si % 2) * 15;
        ctx.strokeStyle = 'rgba(134,207,218,0.3)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(xi, baseY - amp * 2 - 8);
        ctx.lineTo(xi, baseY);
        ctx.stroke();
        setLetterSpacing(ctx, '1.5px');
        ctx.font = '500 8.5px ' + MONO;
        ctx.fillStyle = 'rgba(134,207,218,0.55)';
        ctx.textAlign = 'center';
        ctx.fillText(seg.label.toUpperCase(), xi, labelY);
      });
    }
    setLetterSpacing(ctx, '0px');
  };

  const drawProjectionCaption = (ctx: CanvasRenderingContext2D, w: number, h: number, e: number) => {
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    setLetterSpacing(ctx, '2.5px');
    ctx.font = '500 10px ' + MONO;
    ctx.fillStyle = 'rgba(236,231,218,0.55)';
    let text = 'FREEZING THE ECOLOGY';
    if (e >= 0.16 && e < 0.4) text = 'TILTING THE FIELD';
    else if (e >= 0.4 && e < 0.62) text = 'MOVEMENTS BECOME TRAILS';
    else if (e >= 0.62 && e < 0.9) text = 'TRAILS COLLAPSE ONTO THE TIME AXIS';
    if (e < 0.9) {
      ctx.fillText(text, 24, h - 26);
      ctx.fillStyle = 'rgba(236,231,218,0.25)';
      ctx.fillText('ECO-PRICE PROJECTION', 24, h - 44);
    } else {
      setLetterSpacing(ctx, '1px');
      ctx.font = '500 13px ' + MONO;
      ctx.fillStyle = 'rgba(134,207,218,0.8)';
      ctx.fillText('Story = Projection(Species × Landscape × Interaction)', 24, h - 26);
    }
    ctx.restore();
    setLetterSpacing(ctx, '0px');
  };

  const projectPoint = (w: number, h: number, e: number, x: number, y: number): { x: number; y: number } => {
    const bandCy = h * 0.6;
    const sy = lerp(1, 0.13, e);
    const sx = lerp(1, 0.95, e);
    const rot = lerp(0, -0.09, e);
    const cx = w * 0.5;
    const ux = x * w - cx;
    const uy = y * h - bandCy;
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    return { x: cx + ux * sx * c - uy * sy * s, y: bandCy + ux * sx * s + uy * sy * c };
  };

  const drawProjection = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const proj = projRef.current;
    const e = easeInOutCubic(proj.phase);
    const bandCy = h * 0.6;
    const bandH = h * 0.13;
    const sy = lerp(1, bandH / h, e);
    const sx = lerp(1, 0.95, e);
    const rot = lerp(0, -0.09, e);
    const cx = w * 0.5;
    ctx.save();
    ctx.translate(cx, bandCy);
    ctx.rotate(rot);
    ctx.scale(sx, sy);
    ctx.translate(-cx, -bandCy);
    renderEcology(ctx, engine, {
      tx: 0,
      ty: 0,
      scaleX: w,
      scaleY: h,
      shadeAlpha: 0.5 - e * 0.3,
      contourAlpha: lerp(0.85, 0.5, e),
      flowAlpha: 0.6 * (1 - e),
      agentScale: lerp(1, 0.75, e),
      showLinks: e < 0.6,
      showAlpha: true,
      dimAgent: 1 - e * 0.35,
      trails: e > 0.3,
      trailAlpha: smooth01((e - 0.3) / 0.25),
      time: engine.time,
    });
    ctx.restore();
    if (proj.series) {
      // mapping lines: agents drop onto the emerging time axis
      if (e > 0.5 && e < 0.95) {
        const mapAlpha = smooth01((e - 0.5) / 0.12) * (1 - smooth01((e - 0.88) / 0.07));
        const N = proj.series.values.length;
        const mX = w * 0.07;
        const pW = w * 0.86;
        const baseY = h * 0.845;
        const amp = h * 0.105;
        ctx.strokeStyle = 'rgba(134,207,218,' + (0.07 * mapAlpha).toFixed(3) + ')';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (const a of engine.agents) {
          const from = projectPoint(w, h, e, a.x, a.y);
          const idx = Math.round(a.x * (N - 1));
          const vy = baseY - (proj.series.values[idx] - 0.5) * 2 * amp;
          ctx.moveTo(from.x, from.y);
          ctx.lineTo(mX + a.x * pW, vy);
        }
        ctx.stroke();
      }
      drawPrice(ctx, w, h, proj.series, smooth01((e - 0.6) / 0.3));
    }
    drawProjectionCaption(ctx, w, h, e);
  };

  const drawFrame = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { w, h, dpr } = dimsRef.current;
    if (!w || !h) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const proj = projRef.current;
    if (proj.active || proj.phase > 0) {
      drawProjection(ctx, w, h);
    } else {
      renderEcology(ctx, engine, {
        tx: 0,
        ty: 0,
        scaleX: w,
        scaleY: h,
        shadeAlpha: 0.7,
        contourAlpha: 0.85,
        flowAlpha: 0.5,
        agentScale: 1,
        showLinks: true,
        showAlpha: true,
        time: engine.time,
        dimAgent: 1,
        showLegend: true,
      });
    }
  };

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    apiRef.current = {
      startProjection: () => {
        const proj = projRef.current;
        if (proj.active) return;
        proj.series = synthesizePriceSeries(engine.targetParams, engine.seed + ':' + Math.floor(engine.time));
        proj.active = true;
        proj.dir = 1;
        proj.phase = 0;
        if (reduced) {
          proj.phase = 1;
          engine.timeScale = 0.16;
          drawFrame();
          modeCbRef.current('projected');
        } else {
          modeCbRef.current('projecting');
        }
      },
      returnToEcology: () => {
        const proj = projRef.current;
        if (!proj.active) return;
        proj.dir = -1;
        if (reduced) {
          proj.active = false;
          proj.phase = 0;
          engine.timeScale = 1;
          drawFrame();
          modeCbRef.current('ecology');
        } else {
          modeCbRef.current('projecting');
        }
      },
    };
  }, [engine, reduced, apiRef]);

  useEffect(() => {
    if (!inView || reduced) {
      drawFrame();
      return;
    }
    let raf = 0;
    let alive = true;
    const frame = (ts: number) => {
      if (!alive) return;
      const dt = Math.min(0.05, lastRef.current ? (ts - lastRef.current) / 1000 : 0.016);
      lastRef.current = ts;
      engine.step(dt);
      const proj = projRef.current;
      if (proj.active) {
        const dur = proj.dir === 1 ? 5.4 : 4.6;
        proj.phase = clamp01(proj.phase + (proj.dir * dt) / dur);
        engine.timeScale = 0.16;
        if (proj.dir === 1 && proj.phase >= 1) {
          modeCbRef.current('projected');
        } else if (proj.dir === -1 && proj.phase <= 0) {
          proj.active = false;
          engine.timeScale = 1;
          modeCbRef.current('ecology');
        }
      } else {
        engine.timeScale = 1;
      }
      // Sonification at ~10 Hz.
      audioAccumRef.current += dt;
      if (audioAccumRef.current >= 0.1) {
        audioAccumRef.current = 0;
        let leader: SpeciesId = 'trend';
        let best = -1;
        for (const def of SPECIES) {
          const share = engine.populationShares[def.id];
          if (share > best) {
            best = share;
            leader = def.id;
          }
        }
        soundscape.updateEcology(
          {
            params: {
              liquidity: engine.params.liquidity / 100,
              trendPersistence: engine.params.trendPersistence / 100,
              volatility: engine.params.volatility / 100,
              infoSpeed: engine.params.infoSpeed / 100,
              crowding: engine.params.crowding / 100,
            },
            meanHeight: engine.sampleMeanHeight(),
            activity: engine.sampleMeanSpeed(),
            alphaIntensity: engine.alpha.intensity,
            strain: engine.strain,
            regimeActive: engine.regimeActive,
            leader,
          },
          0.1,
        );
      }
      if (proj.active) soundscape.updateProjection(easeInOutCubic(proj.phase));
      drawFrame();
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inView, reduced, engine]);

  return (
    <div ref={wrapRef} className="ecology-canvas-wrap">
      <canvas ref={canvasRef} className="ecology-canvas" />
    </div>
  );
}
