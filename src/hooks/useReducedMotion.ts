import { useEffect, useState } from 'react';
import { useReducedMotion as useFramerReducedMotion } from 'framer-motion';

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** True when the user prefers reduced motion — canvases render static states. */
export function useReducedMotion(): boolean {
  const framer = useFramerReducedMotion();
  const [reduced, setReduced] = useState<boolean>(() => prefersReducedMotion());
  useEffect(() => {
    setReduced(framer ?? prefersReducedMotion());
  }, [framer]);
  return reduced;
}
