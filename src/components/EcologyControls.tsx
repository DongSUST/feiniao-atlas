import { useEffect, useRef } from 'react';
import type { EcologyEngine, EcologyParams } from '../simulation/ecologyEngine';
import { SPECIES } from '../simulation/species';

const SLIDERS: { key: keyof EcologyParams; label: string; low: string; high: string }[] = [
  { key: 'liquidity', label: 'Liquidity', low: 'Low', high: 'High' },
  { key: 'trendPersistence', label: 'Trend Persistence', low: 'Low', high: 'High' },
  { key: 'volatility', label: 'Volatility', low: 'Low', high: 'High' },
  { key: 'infoSpeed', label: 'Information Speed', low: 'Slow', high: 'Fast' },
  { key: 'crowding', label: 'Crowding', low: 'Low', high: 'High' },
];

interface Props {
  engine: EcologyEngine;
  params: EcologyParams;
  onChange: (key: keyof EcologyParams, value: number) => void;
  disabled: boolean;
}

export default function EcologyControls({ engine, params, onChange, disabled }: Props) {
  const panelRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    const spans = Array.from(el.querySelectorAll('[data-share]'));
    const id = window.setInterval(() => {
      spans.forEach((n) => {
        const sp = n.getAttribute('data-share');
        if (sp) n.textContent = Math.round(engine.populationShares[sp as keyof typeof engine.populationShares] * 100) + '%';
      });
    }, 500);
    return () => window.clearInterval(id);
  }, [engine]);
  return (
    <aside className="controls-panel" ref={panelRef}>
      <div className="panel-head">
        <p className="panel-title">Landscape Parameters</p>
        <p className="panel-sub">
          Each slider shifts the adaptive terrain — and with it the relative fitness of the species living on it.
        </p>
      </div>
      {SLIDERS.map((s) => (
        <div className="slider-row" key={s.key}>
          <div className="slider-head">
            <span className="slider-label">{s.label}</span>
            <span className="slider-value">{Math.round(params[s.key])}</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={params[s.key]}
            disabled={disabled}
            onChange={(e) => onChange(s.key, Number(e.target.value))}
            style={{ '--fill': Math.round(params[s.key]) + '%' } as React.CSSProperties}
          />
          <div className="slider-scale">
            <span>{s.low}</span>
            <span>{s.high}</span>
          </div>
        </div>
      ))}
      <div className="controls-legend">
        <p className="legend-title">Strategy Species</p>
        {SPECIES.map((sp) => (
          <div className="legend-item" key={sp.id}>
            <span className="legend-dot" style={{ background: sp.color }} />
            <span className="legend-name">{sp.name}</span>
            <span className="legend-share" data-share={sp.id}>
              —
            </span>
            <span className="legend-hint">{sp.hint}</span>
          </div>
        ))}
      </div>
    </aside>
  );
}
