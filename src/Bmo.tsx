import { motion, useMotionValue, useReducedMotion, useSpring } from "motion/react";
import { useEffect, useRef } from "react";

export type Mood = "happy" | "thinking" | "busy" | "cheering" | "sad";

// Every mouth has the same path structure, so one can morph into another.
const MOUTHS: Record<Mood, string> = {
  happy: "M 74 66 Q 100 88 126 66 Q 100 88 74 66 Z",
  thinking: "M 90 74 Q 100 70 110 74 Q 100 78 90 74 Z",
  busy: "M 84 66 Q 100 58 116 66 Q 100 98 84 66 Z",
  cheering: "M 66 62 Q 100 62 134 62 Q 100 122 66 62 Z",
  sad: "M 78 82 Q 100 62 122 82 Q 100 62 78 82 Z",
};

/** BMO's face. The eyes blink and follow the pointer. */
export function Face({ mood }: { mood: Mood }) {
  const svg = useRef<SVGSVGElement>(null);
  const still = useReducedMotion();
  const x = useSpring(useMotionValue(0), { stiffness: 160, damping: 18 });
  const y = useSpring(useMotionValue(0), { stiffness: 160, damping: 18 });

  useEffect(() => {
    if (still) return;
    const follow = (e: PointerEvent) => {
      const box = svg.current?.getBoundingClientRect();
      if (!box) return;
      const reach = (distance: number, max: number) => Math.max(-max, Math.min(max, distance / 40));
      x.set(reach(e.clientX - (box.left + box.width / 2), 7));
      y.set(reach(e.clientY - (box.top + box.height / 2), 5));
    };
    window.addEventListener("pointermove", follow);
    return () => window.removeEventListener("pointermove", follow);
  }, [still, x, y]);

  return (
    <svg ref={svg} className="face" data-mood={mood} viewBox="40 10 120 96" aria-hidden>
      <motion.g style={{ x, y }}>
        <g className="eyes">
          <ellipse cx="62" cy="38" rx="5.500" ry="8.500" />
          <ellipse cx="138" cy="38" rx="5.500" ry="8.500" />
        </g>
      </motion.g>
      <motion.path className="mouth" initial={false} animate={{ d: MOUTHS[mood] }} transition={{ type: "spring", stiffness: 260, damping: 20 }} />
      {/* Only shown at Christmas, by styles.css. */}
      <g className="hat" transform="translate(0 -5)">
        <path className="hat-red" d="M60 18C64 -14 88 -34 112 -32C136 -30 150 -14 154 2C144 -4 136 -6 128 -4C134 2 138 10 140 18Z" />
        <circle className="hat-white" cx="155" cy="6" r="9" />
        <rect className="hat-white" x="52" y="11" width="96" height="15" rx="7.500" />
      </g>
    </svg>
  );
}
