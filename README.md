# Feiniao Research Institute · 飞鸟研究院

**From Geometry to Generator — A Bird's-eye Atlas of Market Ecology** · V0.1

An interactive conceptual atlas of markets as adaptive complex systems.
The viewer begins by seeing price, and ends by seeing the system that generates price.

> Markets are not merely price charts. Prices are low-dimensional projections of evolving
> strategy ecologies operating on adaptive landscapes.

---

## Quick start

```bash
npm install
npm run dev
```

Open the printed URL (default `http://localhost:5173`). Production build: `npm run build && npm run preview`.

No backend, no database, no external APIs. All dynamics are synthetic and deterministic
(seeded PRNG — the same seed always produces the same world).

## The three core experiences

1. **Bird's-eye Ascent** — a sticky viewport driven by scroll. The camera rises through five
   observational scales: PRICE → GEOMETRY → STRATEGY ECOLOGY → ADAPTIVE LANDSCAPE → GENERATOR.
   Stages 3 and 4 render the *same* ecology engine at two scales — the zoom-out is the argument.
2. **Living Market Ecology** — an interactive agent-field simulation. Six strategy species
   (Trend Followers, Value/Anchoring, Mean Reversion, Arbitrage, Market Makers, Event Driven)
   behave like populations competing on a slowly evolving topographic landscape.
3. **Ecology → Price Projection** — PROJECT TO PRICE freezes the ecology, tilts and compresses
   the field, turns movements into trails, collapses the trails onto a time axis, and draws the
   synthetic price story they project. RETURN TO ECOLOGY reverses the transformation.

Plus: golden **Alpha lifecycle** (Discovery → Profit → Replication → Crowding → Decay → Mutation),
five landscape sliders, live ecological metrics, and an optional **Regime Shift**.

## Project structure

```text
src/
  components/
    Hero.tsx / HeroCanvas.tsx        — hero field, abstract bird mark
    BirdsEyeAscent.tsx               — sticky scroll section + overlays
    AscentCanvas.tsx                 — 5-stage camera renderer
    ascentWindows.ts                 — scroll→stage window math
    MarketEcology.tsx                — interactive ecology section
    EcologyCanvas.tsx                — field renderer + projection machine
    EcologyControls.tsx / MetricsBox.tsx
    MetaInvariants.tsx               — closing hierarchy + invariants
    BirdMark.tsx / HeaderBar.tsx
  simulation/
    rng.ts / math.ts                 — seeded randomness, interpolation
    landscape.ts                     — height field, contours (marching squares), regimes
    species.ts                       — species definitions + agent type
    alphaLifecycle.ts                — golden Alpha niche state machine
    ecologyEngine.ts                 — agent behaviors, fitness, metrics, regime mixing
    priceProjection.ts               — ecology→price series synthesis
    renderEcology.ts                 — shared canvas renderer (ascent + ecology)
  hooks/
    useScrollProgress.ts / useReducedMotion.ts / useInView.ts / useViewport.ts
  styles/globals.css                 — design tokens + layout (no UI framework)
```

## Architecture notes

- **Simulation is fully separated from rendering.** The ecology world lives in normalized
  unit coordinates; renderers map it to any canvas rect. The same engine drives the ascent
  (stages 3–4) and the interactive section.
- **Canvas for particles/agents, HTML for typography.** Stage labels and captions are HTML
  driven by framer-motion MotionValues; thin linework, diagrams and canvas labels are canvas/SVG.
- **No React re-renders during animation.** Scroll progress and engine state live in refs;
  metrics update DOM text via a throttled interval.
- **Performance:** requestAnimationFrame, agent counts scaled on mobile, DPR capped at 2,
  animation loops pause off-screen (IntersectionObserver), prefers-reduced-motion swaps
  scroll-linked motion for static states and fades.

## Simulation logic (short)

- The **landscape** is a scalar height field: drifting Gaussian basins/ridges plus a slow wave.
  Two regimes (A/B) mix continuously; a regime shift animates the mix and shocks the ecology.
- Each **species** has its own behavioral rule: trend followers align to a shared evolving
  heading; value agents descend into basins and anchor there; mean reversion oscillates around
  a preferred contour level; arbitrage shuttles across local height gaps; market makers hold a
  hub network and dampen neighbors; event-driven agents migrate toward shocks.
- **Fitness** is computed per species from the current slider state and its own coherence —
  fitness is always conditional, and never permanently optimal for anyone.
- The **Alpha niche** spawns at a landscape feature; discovery, replication and crowding raise
  its intensity, then decay collapses it and the population disperses or mutates. Success
  destroys the opportunity that generated it.
- **Price projection** synthesizes the story structurally (trend → acceleration →
  consolidation → divergence → decline → partial recovery) with parameters shaped by the
  sliders: trend persistence lengthens trends, crowding adds momentum and fragility, volatility
  adds amplitude, liquidity smooths, information speed shortens alpha spikes.

## Design language

Deep navy · warm ivory · restrained cyan · rare metallic gold (Alpha / important energy flows).
Scientific linework, topographic contours, thin hairline UI, generous negative space —
a research-institute / complexity-science feeling. Motion is calm, continuous and explanatory;
every major animation encodes a concept (zoom-out = higher observational scale, gold fading =
alpha decay, field compression = ecology becoming observable price, slower motion at higher
levels = longer structural half-life).

## V0.1 priorities

P0 — the three core experiences above. P1 — Alpha lifecycle, landscape sliders.
P2 — regime shift, polish. Nothing decorative was added without a conceptual meaning.
