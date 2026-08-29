import { useCallback } from 'react';
import { motion, useTransform, type MotionValue } from 'framer-motion';
import AscentCanvas from './AscentCanvas';
import { sampleWindow } from './ascentWindows';
import { SPECIES } from '../simulation/species';
import { useScrollProgress } from '../hooks/useScrollProgress';
import { useInView } from '../hooks/useInView';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useViewport } from '../hooks/useViewport';

interface StageOverlayDef {
  kicker: string;
  title: string;
  caption: string;
  formula?: string;
}

const STAGES: StageOverlayDef[] = [
  { kicker: 'The Ascent — 01 / 05', title: 'PRICE', caption: 'Local movement dominates perception.' },
  {
    kicker: 'The Ascent — 02 / 05',
    title: 'GEOMETRY',
    caption: 'Patterns emerge when local noise is compressed into structure.',
  },
  {
    kicker: 'The Ascent — 03 / 05',
    title: 'STRATEGY ECOLOGY',
    caption: 'Strategies behave like populations competing for ecological niches.',
  },
  {
    kicker: 'The Ascent — 04 / 05',
    title: 'ADAPTIVE LANDSCAPE',
    caption: 'Strategy fitness is conditional on the landscape.',
    formula: 'Fitnessᵢ = f(Strategyᵢ, Landscapeₜ)',
  },
  {
    kicker: 'The Ascent — 05 / 05',
    title: 'GENERATOR',
    caption: 'The deeper the scale, the longer the half-life of the structure.',
  },
];

function StageOverlay({ progress, stage }: { progress: MotionValue<number>; stage: number }) {
  const def = STAGES[stage];
  const { input, output } = sampleWindow(stage);
  const opacity = useTransform(progress, input, output);
  const y = useTransform(
    progress,
    input,
    output.map((v) => 22 - v * 22),
  );
  return (
    <motion.div className="ascent-overlay" style={{ opacity, y }}>
      <p className="stage-kicker">{def.kicker}</p>
      <h3 className="stage-title">{def.title}</h3>
      <p className="stage-caption">{def.caption}</p>
      {def.formula && <p className="stage-formula">{def.formula}</p>}
      {stage === 2 && (
        <div className="stage-legend">
          {SPECIES.map((sp) => (
            <span key={sp.id} className="stage-chip">
              <i className="chip-dot" style={{ background: sp.color }} />
              {sp.name}
            </span>
          ))}
        </div>
      )}
    </motion.div>
  );
}

function FinaleOverlay({ progress }: { progress: MotionValue<number> }) {
  const opacity = useTransform(progress, [0.845, 0.885, 0.965, 0.985], [0, 1, 1, 0]);
  return (
    <motion.div className="ascent-finale" style={{ opacity }}>
      <p>FROM GEOMETRY TO GENERATOR</p>
    </motion.div>
  );
}

function Rail({ progress }: { progress: MotionValue<number> }) {
  const top = useTransform(progress, [0, 1], ['0%', '100%']);
  return (
    <div className="ascent-rail" aria-hidden>
      {[1, 2, 3, 4, 5].map((n) => (
        <div className="rail-step" key={n} style={{ top: ((n - 1) / 4) * 100 + '%' }}>
          <span className="rail-num">{String(n).padStart(2, '0')}</span>
          <span className="rail-dot" />
        </div>
      ))}
      <motion.span className="rail-active" style={{ top }} />
    </div>
  );
}

export default function BirdsEyeAscent() {
  const { ref: scrollRef, progress } = useScrollProgress<HTMLDivElement>();
  const { ref: viewRef, inView } = useInView<HTMLDivElement>('240px');
  const reduced = useReducedMotion();
  const { budget } = useViewport();
  const setRef = useCallback(
    (node: HTMLDivElement | null) => {
      scrollRef(node);
      viewRef(node);
    },
    [scrollRef, viewRef],
  );
  return (
    <section id="ascent" className="ascent" ref={setRef} style={{ height: '500vh' }}>
      <div className="ascent-sticky">
        <p className="ascent-section-label">02 · Bird&rsquo;s-eye Ascent</p>
        <AscentCanvas progress={progress} inView={inView} reduced={reduced} budget={budget} />
        {STAGES.map((_, s) => (
          <StageOverlay key={s} progress={progress} stage={s} />
        ))}
        <FinaleOverlay progress={progress} />
        <Rail progress={progress} />
      </div>
    </section>
  );
}
