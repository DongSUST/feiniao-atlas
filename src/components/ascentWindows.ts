import { smooth01 } from '../simulation/math';

/**
 * Scroll-driven visibility window for one ascent stage (0..4 over p in 0..1).
 * Stages crossfade around their shared boundaries so the camera motion
 * feels continuous rather than slide-like.
 */
export function stageWindow(s: number, p: number): number {
  const s0 = s / 5;
  const s1 = (s + 1) / 5;
  let fadeIn = 1;
  if (s > 0) fadeIn = smooth01((p - (s0 - 0.005)) / 0.04);
  let fadeOut = 1;
  if (s < 4) fadeOut = smooth01((s1 + 0.005 - p) / 0.04);
  return fadeIn * fadeOut;
}

/** Sampled version for framer-motion useTransform interpolation. */
export function sampleWindow(s: number, n = 26): { input: number[]; output: number[] } {
  const input: number[] = [];
  const output: number[] = [];
  for (let i = 0; i <= n; i++) {
    const p = i / n;
    input.push(p);
    output.push(stageWindow(s, p));
  }
  return { input, output };
}
