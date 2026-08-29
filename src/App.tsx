import { useEffect } from 'react';
import { motion, useScroll, useSpring } from 'framer-motion';
import HeaderBar from './components/HeaderBar';
import Hero from './components/Hero';
import BirdsEyeAscent from './components/BirdsEyeAscent';
import MarketEcology from './components/MarketEcology';
import MetaInvariants from './components/MetaInvariants';
import { soundscape } from './audio/soundscape';
import { useReducedMotion } from './hooks/useReducedMotion';

export default function App() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 140, damping: 32, mass: 0.4 });
  const reduced = useReducedMotion();
  useEffect(() => {
    soundscape.setReduced(reduced);
  }, [reduced]);
  return (
    <div className="page">
      <HeaderBar />
      <motion.div className="scroll-progress" style={{ scaleX }} aria-hidden />
      <Hero />
      <BirdsEyeAscent />
      <MarketEcology />
      <MetaInvariants />
    </div>
  );
}
