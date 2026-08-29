import { motion } from 'framer-motion';
import { useReducedMotion } from '../hooks/useReducedMotion';

/**
 * Abstract bird mark: two flowing arcs + an origin point.
 * Suggests perspective and ascent, never a literal animal.
 */
export default function BirdMark({ size = 96, className = '' }: { size?: number; className?: string }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      className={className}
      animate={reduced ? undefined : { y: [0, -6, 0] }}
      transition={{ duration: 7, repeat: Infinity, ease: 'easeInOut' }}
      aria-hidden
    >
      <svg width={size} height={size * 0.6} viewBox="0 0 120 72" fill="none">
        <motion.path
          d="M6 44 C 26 22, 52 10, 114 18"
          stroke="#86cfda"
          strokeWidth="2.2"
          initial={{ pathLength: 0, opacity: 0 }}
          animate={{ pathLength: 1, opacity: 0.9 }}
          transition={{ duration: 1.4, ease: 'easeOut', delay: 0.15 }}
        />
        <motion.path
          d="M6 48 C 28 40, 56 36, 114 50"
          stroke="#ece7da"
          strokeWidth="1.6"
          initial={{ pathLength: 0, opacity: 0 }}
          animate={{ pathLength: 1, opacity: 0.65 }}
          transition={{ duration: 1.6, ease: 'easeOut', delay: 0.35 }}
        />
        <path d="M20 30 L 26 32 L 20 34" stroke="#ece7da" strokeWidth="1.1" opacity="0.4" />
        <motion.circle
          cx="6"
          cy="46"
          r="2.4"
          fill="#ece7da"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.5 }}
        />
      </svg>
    </motion.div>
  );
}
