import { motion } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** A callback whose identity never changes, so memoized children can skip re-rendering. */
export function useStable<A extends unknown[], R>(callback: (...args: A) => R): (...args: A) => R {
  const latest = useRef(callback);
  useLayoutEffect(() => {
    latest.current = callback;
  });
  return useCallback((...args: A) => latest.current(...args), []);
}

/** Glides to its content's height instead of snapping when the content changes. */
export function SmoothHeight({ children }: { children: ReactNode }) {
  const content = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | "auto">("auto");
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => setHeight(content.current!.offsetHeight));
    observer.observe(content.current!);
    return () => observer.disconnect();
  }, []);
  return (
    <motion.div className="smooth-height" initial={false} animate={{ height }}>
      <div ref={content}>{children}</div>
    </motion.div>
  );
}

/** A thumbnail that fades in once decoded, so pictures never pop in or stall a frame. */
export function Thumb({ src, lazy }: { src: string; lazy?: boolean }) {
  const [shown, setShown] = useState(false);
  return (
    <img
      src={src}
      alt=""
      decoding="async"
      loading={lazy ? "lazy" : undefined}
      referrerPolicy="no-referrer"
      data-shown={shown || undefined}
      onLoad={() => setShown(true)}
    />
  );
}

/** Digits that roll like a counter. Only transforms move, so the GPU does the work. */
export function RollingNumber({ value }: { value: number }) {
  // Fast downloads change this many times a second. Let each number come to rest first.
  const [shown, setShown] = useState(value);
  const latest = useRef(value);
  latest.current = value;
  useEffect(() => {
    const timer = setInterval(() => setShown(latest.current), 600);
    return () => clearInterval(timer);
  }, []);
  const digits = [...String(shown)];
  return (
    <span className="rolling" aria-hidden>
      {digits.map((digit, index) => (
        // Keyed by place, so the ones stay the ones when 99 becomes 100.
        <span key={digits.length - index} className="digit">
          <span style={{ transform: `translateY(${Number(digit) * -10}%)` }}>
            {"0123456789".split("").map((d) => <span key={d}>{d}</span>)}
          </span>
        </span>
      ))}
    </span>
  );
}
