import { useEffect, useRef } from 'react';
import type { EcologyEngine } from '../simulation/ecologyEngine';

/**
 * Live research metrics. Updated via a low-frequency interval and DOM
 * refs — deliberately outside the React render cycle so the simulation
 * never causes re-renders.
 */
export default function MetricsBox({ engine }: { engine: EcologyEngine }) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const values = Array.from(el.querySelectorAll('[data-metric-value]'));
    const bars = Array.from(el.querySelectorAll('[data-metric-bar-fill]'));
    const phaseEl = el.querySelector('[data-alpha-phase]');
    const id = window.setInterval(() => {
      const m = engine.metrics;
      const v = [m.diversity, m.crowding, m.alphaIntensity];
      values.forEach((n, i) => {
        n.textContent = v[i].toFixed(2);
      });
      bars.forEach((n, i) => {
        (n as HTMLElement).style.width = Math.round(v[i] * 100) + '%';
      });
      if (phaseEl) {
        phaseEl.textContent =
          engine.alpha.phase === 'IDLE' ? 'α dormant' : 'α · ' + engine.alpha.phase.toLowerCase();
      }
    }, 400);
    return () => window.clearInterval(id);
  }, [engine]);
  return (
    <div className="metrics" ref={boxRef}>
      <div className="metric">
        <p className="metric-label">Ecological Diversity</p>
        <p className="metric-value" data-metric-value>
          0.55
        </p>
        <div className="metric-bar">
          <span data-metric-bar-fill style={{ width: '55%' }} />
        </div>
      </div>
      <div className="metric">
        <p className="metric-label">Crowding</p>
        <p className="metric-value" data-metric-value>
          0.30
        </p>
        <div className="metric-bar">
          <span data-metric-bar-fill style={{ width: '30%' }} />
        </div>
      </div>
      <div className="metric">
        <p className="metric-label">Alpha Intensity</p>
        <p className="metric-value" data-metric-value>
          0.00
        </p>
        <div className="metric-bar gold">
          <span data-metric-bar-fill style={{ width: '0%' }} />
        </div>
        <p className="metric-note" data-alpha-phase>
          α dormant
        </p>
      </div>
    </div>
  );
}
