import { motion } from "motion/react";
import type { ReactNode } from "react";

/** The release notes themselves, so a new release only has to be written down once. */
const FILES = import.meta.glob<string>("../docs/releases/v*.md", { query: "?raw", import: "default", eager: true });
const RELEASES = Object.entries(FILES)
  .map(([path, text]) => ({ version: path.match(/v([\d.]+)\.md$/)![1], text: text.replace(/\r/g, "").split("<!--")[0] }))
  .sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }));

/** Just the bits of Markdown the notes use: bold, code, lists and paragraphs. */
const inline = (text: string): ReactNode[] =>
  text.split(/(\*\*.+?\*\*|`.+?`)/).map((part, i) =>
    part.startsWith("**") ? <b key={i}>{part.slice(2, -2)}</b> : part.startsWith("`") ? <code key={i}>{part.slice(1, -1)}</code> : part);

const blocks = (text: string) =>
  text.trim().split(/\n{2,}/).map((block, i) =>
    block.startsWith("- ")
      ? <ul key={i}>{block.split("\n").map((line) => <li key={line}>{inline(line.slice(2))}</li>)}</ul>
      : <p key={i}>{inline(block)}</p>);

export function Changelog({ version, onClose }: { version?: string; onClose: () => void }) {
  return (
    <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <motion.div className="card dialog news" role="dialog" aria-modal aria-label="What's new in BMO" initial={{ scale: 0.94 }} animate={{ scale: 1 }} onKeyDown={(e) => e.key === "Escape" && onClose()}>
        <h2>What's new in BMO</h2>
        <div className="news-list" tabIndex={0}>
          {RELEASES.map((r) => (
            <section key={r.version}>
              <h3>{r.version} {r.version === version && <span className="tag">You have this one</span>}</h3>
              {blocks(r.text)}
            </section>
          ))}
        </div>
        <div className="actions"><button className="primary" autoFocus onClick={onClose}>Nice!</button></div>
      </motion.div>
    </motion.div>
  );
}
