import { AnimatePresence, motion } from "motion/react";
import { playUi } from "./ui-sounds";

/** The front of BMO's body. The D-pad only does something when there's something to browse. */
export function Controls(props: {
  /** There's a popup over it. */
  covered: boolean;
  dir: string;
  /** Shown instead of a folder when there isn't a single one. */
  dirNote?: string;
  /** Says what the slot does when it isn't about saving. */
  dirLabel?: string;
  updating: boolean;
  /** A newer BMO is waiting. */
  updateReady: boolean;
  onPickDir: () => void;
  onOpenDir: () => void;
  onUpdate: () => void;
  onPaste: () => void;
  /** The D-pad's left and right go through something: -1 or 1. */
  onStep?: (by: number) => void;
}) {
  return (
    <footer className="controls" inert={props.covered}>
      <div className="dpad-pad">
        <svg className="dpad" viewBox="0 0 60 60" aria-hidden>
          <path d="M21 3h18v18h18v18H39v18H21V39H3V21h18Z" />
        </svg>
        {props.onStep && ([["left", -1, "M8 1v12L1 7Z"], ["right", 1, "M3 1v12l7-6Z"]] as const).map(([side, by, arrow]) => (
          <button key={side} className={`dpad-arm ${side}`} data-quiet aria-label={`D-pad ${side}`} title={by < 0 ? "Go to the previous pack" : "Go to the next pack"} onClick={() => { playUi("move"); props.onStep!(by); }}>
            <svg viewBox="0 0 11 14" aria-hidden><path d={arrow} /></svg>
          </button>
        ))}
      </div>
      <button className="slot" onClick={props.onPickDir} title={props.dirNote ?? props.dir}>
        <span className="slot-opening">
          {/* A new folder drops into the slot as the old cartridge ejects. */}
          <AnimatePresence initial={false}>
            <motion.span key={props.dirNote ?? props.dir} className="cartridge" initial={{ y: "-115%" }} animate={{ y: 0 }} exit={{ y: "115%" }} transition={{ type: "spring", stiffness: 300, damping: 26 }}>
              {/* Cut long paths at the front: the end is the part that matters. */}
              <bdo dir="rtl"><bdi dir="ltr">{props.dirNote ?? (props.dir || "No folder yet")}</bdi></bdo>
            </motion.span>
          </AnimatePresence>
        </span>
        <span className="control-label">{props.dirLabel ?? "Save to. Click to change"}</span>
      </button>
      <button className="control" onClick={props.onOpenDir} disabled={!props.dir || !!props.dirNote}>
        <svg viewBox="0 0 48 44" className="shape triangle" aria-hidden><path d="M24 4 45 40H3Z" /></svg>
        <span className="control-label">Open folder</span>
      </button>
      <button className="control" onClick={props.onUpdate} disabled={props.updating} title="Update BMO and its download engine">
        <span className="shape green" data-busy={props.updating || undefined} data-ready={props.updateReady || undefined} />
        <span className="control-label">{props.updating ? "Updating" : props.updateReady ? "New BMO!" : "Update"}</span>
      </button>
      <button className="control" onClick={props.onPaste}>
        <span className="shape red" />
        <span className="control-label">Paste link</span>
      </button>
    </footer>
  );
}

