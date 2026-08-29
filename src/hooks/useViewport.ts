import { useState } from 'react';

/** Coarse viewport classification — used for agent budgets and DPR caps. */
export function useViewport(): { isMobile: boolean; budget: number } {
  const [vp] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return { isMobile: false, budget: 1 };
    }
    const m = window.matchMedia('(max-width: 760px)').matches;
    return { isMobile: m, budget: m ? 0.55 : 1 };
  });
  return vp;
}
