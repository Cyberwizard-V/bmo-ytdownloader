import { motion } from "motion/react";

const WAVE = "M0 10 C 50 0 100 0 150 10 S 250 20 300 10 S 400 0 450 10 S 550 20 600 10 V 40 H 0 Z";

/** Fills its parent from the bottom like a vessel. `level` is 0 to 100. */
export function Liquid({ level, calm = false }: { level: number; calm?: boolean }) {
  return (
    <motion.div
      className="liquid"
      data-calm={calm || undefined}
      aria-hidden
      initial={{ y: "112%" }}
      animate={{ y: level > 0 ? `${100 - level}%` : "112%" }}
      exit={{ y: "112%" }}
      transition={{ type: "spring", stiffness: 60, damping: 18 }}
    >
      <svg className="wave back" viewBox="0 0 600 40" preserveAspectRatio="none"><path d={WAVE} /></svg>
      <svg className="wave" viewBox="0 0 600 40" preserveAspectRatio="none"><path d={WAVE} /></svg>
    </motion.div>
  );
}
