import { Copy, ExternalLink } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { backend } from "./backend";

/** Shows exactly what a report holds, so nobody sends something they haven't seen. */
export function ReportDialog(props: { onClose: () => void; onError: (e: unknown) => void; onCopied: (note: string) => void }) {
  const { onClose, onError } = props;
  const [text, setText] = useState("");
  const load = () => backend.problemReport().then(setText, onError);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => void load(), []);

  return (
    <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <motion.div className="card dialog report" role="dialog" aria-modal aria-label="Report a problem" initial={{ scale: 0.94 }} animate={{ scale: 1 }} onKeyDown={(e) => e.key === "Escape" && onClose()}>
        <h2>Tell BMO's maker what went wrong</h2>
        <p>This is all BMO noted. Links, file names and your name are left out, and nothing is sent until you press Submit on GitHub.</p>
        <pre tabIndex={0} aria-label="Error log" aria-busy={!text}>{text || "BMO is looking through its notes"}</pre>
        <p>GitHub is public and needs a free account. No account? Copy the log and send it another way.</p>
        <div className="actions">
          <button className="secondary" autoFocus onClick={onClose}>Close</button>
          <button className="secondary" disabled={!text} onClick={() => backend.copy(text).then(() => props.onCopied("Copied."), onError)}><Copy size={18} /> Copy</button>
          <button className="primary" disabled={!text} onClick={() => backend.sendReport(text).then((complete) => { onClose(); if (!complete) props.onCopied("The full log is copied too. Press Ctrl+V in the form to add it."); }, onError)}><ExternalLink size={18} /> Open GitHub</button>
        </div>
        <button className="quiet" disabled={!text} onClick={() => backend.clearProblems().then(load).catch(onError)}>Clear the log</button>
      </motion.div>
    </motion.div>
  );
}
