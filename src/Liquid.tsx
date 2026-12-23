import { motion } from "motion/react";

const WAVE = "M0 10 C 50 0 100 0 150 10 S 250 20 300 10 S 400 0 450 10 S 550 20 600 10 V 40 H 0 Z";

/**
 * Fills its parent from the bottom like a vessel. `level` is 0 to 100.
 * The level and the waves are plain CSS transforms, so the GPU keeps them flowing
 * even while the page is busy. Motion only handles the final drain.
 */
export function Liquid({ level, calm = false }: { level: number; calm?: boolean }) {
  return (
    <motion.div className="vessel-fill" aria-hidden exit={{ transform: "translateY(115%)" }} transition={{ duration: 0.7, ease: [0.5, 0, 0.75, 0] }}>
      <div className="liquid" data-calm={calm || undefined} style={{ transform: `translateY(${level > 0 ? 100 - level : 115}%)` }}>
        <svg className="wave back" viewBox="0 0 600 40" preserveAspectRatio="none"><path d={WAVE} /></svg>
        <svg className="wave" viewBox="0 0 600 40" preserveAspectRatio="none"><path d={WAVE} /></svg>
      </div>
    </motion.div>
  );
}
