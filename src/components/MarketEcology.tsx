import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import EcologyCanvas, { type ProjectionApi, type ProjectionMode } from './EcologyCanvas';
import EcologyControls from './EcologyControls';
import MetricsBox from './MetricsBox';
import { EcologyEngine, DEFAULT_PARAMS, type EcologyParams } from '../simulation/ecologyEngine';
import { useInView } from '../hooks/useInView';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useViewport } from '../hooks/useViewport';
import { soundscape } from '../audio/soundscape';

export default function MarketEcology() {
  const engineRef = useRef<EcologyEngine | null>(null);
  const { budget } = useViewport();
  if (!engineRef.current) {
    engineRef.current = new EcologyEngine({ seed: 'feiniao-market', budget, alphaEnabled: true, evolutionEnabled: true });
  }
  const engine = engineRef.current;
  const [params, setParams] = useState<EcologyParams>({ ...DEFAULT_PARAMS });
  const [mode, setMode] = useState<ProjectionMode>('ecology');
  const [regimeOn, setRegimeOn] = useState(false);
  const regimeTimer = useRef<number | null>(null);
  const apiRef = useRef<ProjectionApi | null>(null);
  const { ref, inView } = useInView<HTMLDivElement>('240px');
  const reduced = useReducedMotion();

  useEffect(() => {
    if (inView) soundscape.setSection('ecology');
  }, [inView]);

  useEffect(() => {
    return () => {
      if (regimeTimer.current !== null) window.clearTimeout(regimeTimer.current);
    };
  }, []);

  // Endogenous regime flips also surface the overlay: poll the flip counter.
  useEffect(() => {
    let lastCycles = engine.regimeCycles;
    const id = window.setInterval(() => {
      if (engine.regimeCycles !== lastCycles) {
        lastCycles = engine.regimeCycles;
        setRegimeOn(true);
        if (regimeTimer.current !== null) window.clearTimeout(regimeTimer.current);
        regimeTimer.current = window.setTimeout(() => setRegimeOn(false), 5400);
      }
    }, 400);
    return () => window.clearInterval(id);
  }, [engine]);

  const handleRegime = () => {
    engine.triggerRegimeShift();
    setRegimeOn(true);
    if (regimeTimer.current !== null) window.clearTimeout(regimeTimer.current);
    regimeTimer.current = window.setTimeout(() => setRegimeOn(false), 5400);
  };

  return (
    <section id="ecology" className="section ecology" ref={ref}>
      <div className="section-head">
        <p className="kicker">03 · Living Market Ecology</p>
        <h2 className="section-title">A living field of competing strategies</h2>
        <p className="section-caption">
          Six strategy species inhabit an adaptive terrain. Move the landscape parameters and watch the ecology
          reorganize — fitness is always conditional, and success reshapes the conditions that produced it.
        </p>
      </div>
      <div className="ecology-grid">
        <div className="ecology-stage">
          <EcologyCanvas
            engine={engine}
            params={params}
            reduced={reduced}
            inView={inView}
            onModeChange={setMode}
            apiRef={apiRef}
          />
          <AnimatePresence>
            {regimeOn && (
              <motion.div
                className="regime-overlay"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.45 }}
              >
                <div>
                  <motion.p
                    className="regime-title"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.55 }}
                  >
                    REGIME SHIFT
                  </motion.p>
                  <motion.p
                    className="regime-sub"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: 1.5, duration: 0.8 }}
                  >
                    The generator has changed. Historical priors lose weight.
                  </motion.p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          <MetricsBox engine={engine} />
          <div className="projection-block">
            <p className="kicker">04 · Ecology → Price Projection</p>
            <h3 className="projection-title">What story does this field project?</h3>
            <p className="section-caption projection-caption">Species + Landscape + Interaction ↓ Price Story</p>
            <div className="ecology-actions">
              <AnimatePresence mode="wait">
                {mode === 'ecology' && (
                  <motion.div
                    key="idle"
                    className="action-row"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                  >
                    <button className="btn btn-primary" onClick={() => apiRef.current?.startProjection()}>
                      PROJECT TO PRICE
                    </button>
                    <button className="btn" onClick={handleRegime}>
                      TRIGGER REGIME SHIFT
                    </button>
                  </motion.div>
                )}
                {mode === 'projecting' && (
                  <motion.p
                    key="busy"
                    className="action-note"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                  >
                    projecting ecology → price …
                  </motion.p>
                )}
                {mode === 'projected' && (
                  <motion.div
                    key="done"
                    className="action-row"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                  >
                    <button className="btn" onClick={() => apiRef.current?.returnToEcology()}>
                      RETURN TO ECOLOGY
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
        <EcologyControls
          engine={engine}
          params={params}
          onChange={(key, value) => setParams((prev) => ({ ...prev, [key]: value }))}
          disabled={mode !== 'ecology'}
        />
      </div>
    </section>
  );
}
