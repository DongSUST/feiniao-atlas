import type { Rng } from './rng';
import type { Agent } from './species';

/**
 * The golden Alpha niche follows a lifecycle:
 * Discovery → Profit → Replication → Crowding → Decay → Mutation.
 * Success gradually destroys the opportunity that generated the success —
 * intensity rises with crowding and decays faster when information is fast.
 */

export type AlphaPhase = 'IDLE' | 'DISCOVERY' | 'PROFIT' | 'REPLICATION' | 'CROWDING' | 'DECAY' | 'MUTATION';

export interface AlphaContext {
  infoSpeed: number;
  crowding: number;
  agents: Agent[];
  spawnPoint: () => { x: number; y: number };
  rng: Rng;
}

export class AlphaLifecycle {
  phase: AlphaPhase = 'IDLE';
  x = 0.5;
  y = 0.5;
  radius = 0.09;
  intensity = 0;
  informedCount = 0;
  age = 0;
  cycle = 0;
  private timer = 5;

  constructor(private rng: Rng, private onMutate?: (agents: Agent[]) => void) {}

  step(dt: number, ctx: AlphaContext): void {
    this.age += dt;
    if (this.phase === 'IDLE') {
      this.intensity = Math.max(0, this.intensity - dt * 0.5);
      this.timer -= dt;
      if (this.timer <= 0) this.begin(ctx);
      return;
    }
    const speed = 1.35 - ctx.infoSpeed * 0.55;
    this.timer -= dt;
    const pullRadius = this.radius * (this.phase === 'REPLICATION' || this.phase === 'CROWDING' ? 3.4 : 2.4);
    switch (this.phase) {
      case 'DISCOVERY': {
        for (const a of ctx.agents) {
          if (!a.informed && Math.hypot(a.x - this.x, a.y - this.y) < pullRadius && this.rng() < dt * (0.30 + ctx.infoSpeed * 1.2)) {
            a.informed = true;
          }
        }
        this.intensity = Math.min(0.55, this.intensity + dt * 0.28 * speed);
        if (this.timer <= 0) this.enter(ctx, 'PROFIT', 1.6 + this.rng() * 0.8);
        break;
      }
      case 'PROFIT': {
        this.intensity = Math.min(0.85, this.intensity + dt * 0.16 * speed);
        if (this.timer <= 0) this.enter(ctx, 'REPLICATION', 2.2 + this.rng());
        break;
      }
      case 'REPLICATION': {
        for (const a of ctx.agents) {
          if (!a.informed && Math.hypot(a.x - this.x, a.y - this.y) < pullRadius && this.rng() < dt * (0.10 + ctx.infoSpeed * 0.75 + ctx.crowding * 0.45)) {
            a.informed = true;
          }
        }
        this.intensity = Math.min(1, this.intensity + dt * 0.10 * speed);
        if (this.timer <= 0) this.enter(ctx, 'CROWDING', 1.4 + this.rng() * 0.8);
        break;
      }
      case 'CROWDING': {
        this.intensity = Math.max(0.45, this.intensity - dt * 0.04);
        if (this.timer <= 0) this.enter(ctx, 'DECAY', 1.8 + this.rng());
        break;
      }
      case 'DECAY': {
        this.intensity -= dt * (0.20 + ctx.infoSpeed * 0.40) * speed;
        if (this.intensity <= 0.03 || this.timer <= 0) {
          this.intensity = 0;
          this.enter(ctx, 'MUTATION', 0.9);
        }
        break;
      }
      case 'MUTATION': {
        if (this.timer <= 0) {
          for (const a of ctx.agents) a.informed = false;
          this.phase = 'IDLE';
          this.timer = 7 + this.rng() * 8;
        }
        break;
      }
      default:
        break;
    }
    this.informedCount = 0;
    for (const a of ctx.agents) if (a.informed) this.informedCount++;
  }

  private begin(ctx: AlphaContext): void {
    const p = ctx.spawnPoint();
    this.x = p.x;
    this.y = p.y;
    this.radius = 0.07 + this.rng() * 0.03;
    this.intensity = 0.06;
    this.phase = 'DISCOVERY';
    this.timer = 1.1 + this.rng() * 0.8;
    this.cycle++;
  }

  private enter(ctx: AlphaContext, phase: AlphaPhase, dur: number): void {
    this.phase = phase;
    this.timer = dur;
    if (phase === 'MUTATION' && this.onMutate) {
      // The population disperses or mutates.
      this.onMutate(ctx.agents);
    }
  }
}
