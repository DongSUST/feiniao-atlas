/**
 * Strategy species definitions. Each species is identified by behavior
 * (motion signature, density, directionality, network structure) as well
 * as by a restrained color — behavior is the primary identity.
 */

export type SpeciesId = 'trend' | 'value' | 'revert' | 'arb' | 'maker' | 'event';

export interface SpeciesDef {
  id: SpeciesId;
  name: string;
  hint: string;
  color: string;
  count: number;
}

export const SPECIES: SpeciesDef[] = [
  { id: 'trend', name: 'Trend Followers', hint: 'Coherent directional swarms', color: '#8fd6e0', count: 35 },
  { id: 'value', name: 'Value / Anchoring', hint: 'Accumulate in deep basins', color: '#8aa3c2', count: 25 },
  { id: 'revert', name: 'Mean Reversion', hint: 'Oscillate around equilibrium', color: '#94ad99', count: 25 },
  { id: 'arb', name: 'Arbitrage', hint: 'Shuttle across transient gaps', color: '#d8d2c0', count: 15 },
  { id: 'maker', name: 'Market Makers', hint: 'Dense stabilizing networks', color: '#7d94b5', count: 20 },
  { id: 'event', name: 'Event Driven', hint: 'Rapid migration toward shocks', color: '#c98e63', count: 15 },
];

export const SPECIES_BY_ID: Record<SpeciesId, SpeciesDef> = {
  trend: SPECIES[0],
  value: SPECIES[1],
  revert: SPECIES[2],
  arb: SPECIES[3],
  maker: SPECIES[4],
  event: SPECIES[5],
};

export const TRAIL_LEN = 24;

export interface Agent {
  id: number;
  species: SpeciesId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  heading: number;
  anchorX: number;
  anchorY: number;
  /** Preferred contour level (mean reversion equilibrium). */
  level: number;
  /** Per-species phase timer. */
  state: number;
  flip: number;
  hasTarget: boolean;
  tx: number;
  ty: number;
  burst: number;
  fitness: number;
  informed: boolean;
  /** 1 → 0 right after an imitation-driven strategy switch (renderer halo). */
  switchFlash: number;
  trail: Float32Array;
  trailHead: number;
}
