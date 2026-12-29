import { Bug } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { Face } from "./Bmo";
import { backend } from "./backend";
import { errorText, formatSize } from "./format";
import { Liquid } from "./Liquid";
import type { EngineProgress } from "./types";
import { playUi } from "./ui-sounds";

const TOOLS = [
  { name: "yt-dlp", role: "Finds and fetches videos" },
  { name: "ffmpeg", role: "Joins picture and sound" },
  { name: "deno", role: "Reads YouTube's player" },
] as const;

export function Setup({ onReady, onReport }: { onReady: () => void; onReport: () => void }) {
  const [progress, setProgress] = useState<Partial<Record<EngineProgress["name"], EngineProgress>>>({});
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const stop = backend.onEngine((p) => setProgress((all) => ({ ...all, [p.name]: p })));
    return () => void stop.then((off) => off());
  }, []);

  const start = async () => {
    setRunning(true);
    setError("");
    try {
      await backend.installEngine();
      setTimeout(onReady, 700);
    } catch (e) {
      setError(errorText(e));
      setRunning(false);
      playUi("error");
    }
  };

  return (
    <motion.main className="setup" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -16 }}>
      <Face mood={error ? "sad" : running ? "busy" : "happy"} />
      <h1>One quick setup</h1>
      <p className="lede">BMO needs three free, open-source tools. They download once from GitHub, about 275 MB in total.</p>
      <ul className="vessels">
        {TOOLS.map(({ name, role }) => {
          const p = progress[name];
          const level = !p ? 0 : p.phase === "downloading" ? (p.total ? (p.received / p.total) * 100 : 0) : 100;
          return (
            <li key={name}>
              <div className="vessel"><Liquid level={level} calm={p?.phase === "done"} /></div>
              <strong>{name}</strong>
              <span>
                {!p ? role
                  : p.phase === "done" ? "Ready"
                  : p.phase === "unpacking" ? "Unpacking"
                  : p.total ? `${formatSize(p.received)} of ${formatSize(p.total)}` : formatSize(p.received)}
              </span>
            </li>
          );
        })}
      </ul>
      <button className="primary" onClick={start} disabled={running}>
        {running ? "Setting up" : error ? "Try again" : "Download tools"}
      </button>
      <AnimatePresence>
        {error && <motion.div role="alert" className="problem" initial={{ opacity: 0 }} animate={{ opacity: 1 }}><p>{error}</p><button className="report-this" onClick={onReport}><Bug size={18} /> Report this</button></motion.div>}
      </AnimatePresence>
    </motion.main>
  );
}
