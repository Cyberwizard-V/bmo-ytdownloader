import { useEffect, useState } from "react";

/** Minutes and seconds until a moment, like 4:32. */
export function Countdown({ until, onDone }: { until: number; onDone?: () => void }) {
  const [now, setNow] = useState(Date.now);
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [until]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => void (left === 0 && onDone?.()), [left === 0]);
  return <span className="countdown">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>;
}
