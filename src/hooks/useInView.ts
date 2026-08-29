import { useCallback, useEffect, useRef, useState } from 'react';

/** IntersectionObserver-based visibility — pauses off-screen animation loops. */
export function useInView<T extends HTMLElement>(rootMargin = '200px'): {
  ref: (node: T | null) => void;
  inView: boolean;
} {
  const elRef = useRef<T | null>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) setInView(e.isIntersecting);
      },
      { rootMargin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [rootMargin]);
  const ref = useCallback((node: T | null) => {
    (elRef as React.MutableRefObject<T | null>).current = node;
  }, []);
  return { ref, inView };
}
