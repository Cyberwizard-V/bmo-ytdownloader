import { Bug, Code, Heart, Lightbulb } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import type { Link } from "./backend";
import { Face } from "./Bmo";

export function AboutPage({ version, onLink, onReport, onPoke }: { version: string; onLink: (link: Link) => void; onReport: () => void; onPoke: () => void }) {
  const [pokes, setPokes] = useState(0);
  return (
    <motion.main className="stage about" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 24, transition: { duration: 0.12 } }}>
      <div className="about-hello">
        <motion.button
          className="about-face"
          aria-label="Poke BMO"
          whileTap={{ scale: 0.9 }}
          onClick={() => {
            setPokes(pokes + 1);
            onPoke();
          }}
        >
          <Face mood={pokes % 2 ? "cheering" : "happy"} />
          {pokes > 0 && (
            <motion.span key={pokes} className="about-heart" initial={{ opacity: 1, y: 0, scale: 0.4 }} animate={{ opacity: 0, y: -80, scale: 1.3 }} transition={{ duration: 1.1, ease: "easeOut" }}>
              <Heart size={40} fill="currentColor" />
            </motion.span>
          )}
        </motion.button>
        <h1>Be more!</h1>
        <p>That's what BMO stands for: <b>B</b>e <b>MO</b>re.</p>
      </div>

      <section className="card about-card">
        <h2>Made by Vik8</h2>
        <p>I made this because I love BMO. It's a little helper that does its job, smiles at you and tries to be more than just a downloader.</p>
      </section>

      <section className="card about-card">
        <h2>Tested by @glorbivt</h2>
        <p>Thank you for trying everything out and finding what BMO missed!</p>
      </section>

      <section className="card about-card">
        <h2>Something wrong, or want something changed?</h2>
        <p>Let me know! BMO keeps an error log on this PC, and you choose if you want to send it.</p>
        <div className="about-buttons">
          <button className="secondary" onClick={onReport}><Bug size={20} /> Report a problem</button>
          <button className="secondary" onClick={() => onLink("idea")}><Lightbulb size={20} /> Share an idea</button>
          <button className="secondary" onClick={() => onLink("code")}><Code size={20} /> See the code</button>
        </div>
      </section>

      <p className="hint">BMO {version}{import.meta.env.VITE_TEST_BUILD && ` (test build ${import.meta.env.VITE_TEST_BUILD})`}. An unofficial fan project. BMO and Adventure Time belong to Cartoon Network.</p>
    </motion.main>
  );
}
