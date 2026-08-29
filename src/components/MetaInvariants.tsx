import { useEffect } from 'react';
import { motion, type Variants } from 'framer-motion';
import BirdMark from './BirdMark';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useInView } from '../hooks/useInView';
import { soundscape } from '../audio/soundscape';

const EASE: [number, number, number, number] = [0.22, 0.61, 0.36, 1];

const HIERARCHY = ['PRICE STORY', 'STRATEGY ECOLOGY', 'ADAPTIVE LANDSCAPE', 'INTERACTION GRAMMAR', 'META-INVARIANTS'];

const INVARIANTS = ['Constraint', 'Difference', 'Feedback', 'Selection', 'Adaptation', 'Recursion', 'Multiscale Coupling'];

const FINAL_WORDS = ['Occupants', 'change.', 'Landscapes', 'shift.', 'Patterns', 'persist.'];

const fadeUp: Variants = {
  hidden: { opacity: 0, y: 26 },
  show: (i: number = 0) => ({ opacity: 1, y: 0, transition: { duration: 0.8, ease: EASE, delay: i * 0.12 } }),
};

const viewport = { once: true, margin: '-80px' } as const;

export default function MetaInvariants() {
  const reduced = useReducedMotion();
  const { ref, inView } = useInView<HTMLElement>('120px');
  useEffect(() => {
    if (inView) soundscape.setSection('meta');
  }, [inView]);
  return (
    <section className="meta" id="meta" ref={ref}>
      <p className="kicker">05 · Meta-Invariants</p>
      <h2 className="section-title">What remains when the occupants change?</h2>
      <p className="section-caption" style={{ marginLeft: 'auto', marginRight: 'auto' }}>
        Descend the hierarchy of structure — from the price story on the surface to the grammar that keeps
        generating new patterns.
      </p>

      <div className="hierarchy">
        {HIERARCHY.map((name, i) => (
          <div key={name} style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <motion.p
              className={i === HIERARCHY.length - 1 ? 'hier-item hier-item--apex' : 'hier-item'}
              custom={i}
              variants={fadeUp}
              initial="hidden"
              whileInView="show"
              viewport={viewport}
            >
              {name}
            </motion.p>
            {i < HIERARCHY.length - 1 && (
              <motion.span
                className="hier-connector"
                initial={{ opacity: 0 }}
                whileInView={{ opacity: 0.5 }}
                viewport={viewport}
                transition={{ delay: 0.3 + i * 0.12 }}
              >
                ↓
              </motion.span>
            )}
          </div>
        ))}
      </div>

      <motion.div
        className="invariants-wrap"
        initial="hidden"
        whileInView="show"
        viewport={viewport}
        variants={{ hidden: {}, show: { transition: { staggerChildren: 0.09 } } }}
      >
        {INVARIANTS.map((word, i) => (
          <motion.span
            key={word}
            className="invariant-chip"
            variants={fadeUp}
            custom={0}
            animate={
              reduced
                ? undefined
                : { y: [0, i % 2 === 0 ? -3 : 3, 0] }
            }
            transition={{ duration: 6 + (i % 4) * 1.4, repeat: Infinity, ease: 'easeInOut' }}
          >
            {word}
          </motion.span>
        ))}
      </motion.div>

      <motion.h3
        className="meta-final"
        initial="hidden"
        whileInView="show"
        viewport={viewport}
        variants={{ hidden: {}, show: { transition: { staggerChildren: 0.1 } } }}
      >
        {FINAL_WORDS.map((w) => (
          <motion.span key={w} className="word" variants={fadeUp} custom={0}>
            {w}
          </motion.span>
        ))}
      </motion.h3>
      <motion.p
        className="meta-secondary"
        initial={{ opacity: 0, y: 18 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={viewport}
        transition={{ delay: 0.7, duration: 0.9, ease: EASE }}
      >
        What persists is not the pattern itself, but the grammar that keeps generating new patterns.
      </motion.p>

      <footer className="footer">
        <div className="footer-brand">
          <BirdMark size={44} />
          <span>Feiniao Research Institute · 飞鸟研究院</span>
        </div>
        <div className="footer-right">
          <div>From Geometry to Generator.</div>
          <div>V0.1 · synthetic model · no market data</div>
        </div>
      </footer>
    </section>
  );
}
