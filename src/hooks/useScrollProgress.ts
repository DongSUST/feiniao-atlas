import { useCallback, useRef } from 'react';
import { useScroll, type MotionValue } from 'framer-motion';

/**
 * 0 → 1 scroll progress over an element's traversal of the viewport,
 * used to drive the sticky Bird's-eye Ascent camera.
 * Exposes a callback ref (universally JSX-compatible) that feeds an
 * internal RefObject consumed by framer-motion.
 */
export function useScrollProgress<T extends HTMLElement>(): {
  ref: (node: T | null) => void;
  progress: MotionValue<number>;
} {
  const elRef = useRef<T | null>(null);
  const { scrollYProgress } = useScroll({
    target: elRef as unknown as React.RefObject<HTMLElement>,
    offset: ['start start', 'end end'],
  });
  const ref = useCallback((node: T | null) => {
    (elRef as React.MutableRefObject<T | null>).current = node;
  }, []);
  return { ref, progress: scrollYProgress };
}
