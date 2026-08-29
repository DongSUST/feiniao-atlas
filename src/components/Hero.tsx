import { useEffect } from 'react';
import { motion, type Variants } from 'framer-motion';
import HeroCanvas from './HeroCanvas';
import BirdMark from './BirdMark';
import { useInView } from '../hooks/useInView';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { soundscape } from '../audio/soundscape';

const EASE: [number, number, number, number] = [0.22, 0.61, 0.36, 1];

const container: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.14, delayChildren: 0.15 } },
};

const item: Variants = {
  hidden: { opacity: 0, y: 24 },
  show: { opacity: 1, y: 0, transition: { duration: 0.95, ease: EASE } },
};

export default function Hero() {
  const { ref, inView } = useInView<HTMLElement>('120px');
  const reduced = useReducedMotion();
  useEffect(() => {
    if (inView) soundscape.setSection('hero');
  }, [inView]);
  return (
    <section id="hero" className="hero" ref={ref}>
      <HeroCanvas inView={inView} reduced={reduced} />
      <motion.div className="hero-inner" variants={container} initial="hidden" animate="show">
        <motion.div variants={item} className="hero-bird">
          <BirdMark size={110} />
        </motion.div>
        <motion.p variants={item} className="hero-kicker">
          Feiniao Research Institute · 飞鸟研究院
        </motion.p>
        <motion.h1 variants={item} className="hero-title">
          FROM GEOMETRY
          <br />
          TO GENERATOR
        </motion.h1>
        <motion.p variants={item} className="hero-sub">
          A Bird&rsquo;s-eye Atlas of Market Ecology
        </motion.p>
        <motion.p variants={item} className="hero-line">
          Markets are stories projected by evolving strategy species on adaptive terrain.
        </motion.p>
        <motion.p variants={item} className="hero-small">
          Occupants change. Landscapes shift. Patterns persist.
        </motion.p>
      </motion.div>
      <motion.a
        href="#ascent"
        className="hero-scroll"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 1.7, duration: 1 }}
      >
        Begin the Ascent ↓
      </motion.a>
    </section>
  );
}
