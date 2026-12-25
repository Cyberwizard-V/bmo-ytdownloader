import { Bug, Check, FolderOpen, Play, RotateCcw, TriangleAlert, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { memo, type ReactNode, type Ref } from "react";
import { Countdown } from "./Countdown";
import { formatEta, formatSize, formatSpeed } from "./format";
import { Liquid } from "./Liquid";
import { RollingNumber, Thumb } from "./smooth";
import type { Item } from "./types";

export const isActive = (item: Item) => ["queued", "waiting", "starting", "downloading", "processing"].includes(item.state);

function status(item: Item): ReactNode {
  switch (item.state) {
    case "queued": return "Waiting for a free slot";
    case "waiting": return <>YouTube is refusing this network. BMO tries again in {item.resumes && <Countdown until={item.resumes} />}</>;
    case "starting": return "Starting";
    case "processing": return "Finishing up";
    case "cancelled": return "Cancelled";
    case "error": return item.error ?? "Something went wrong. Try again.";
    case "done":
      return [
        item.label,
        item.size ? formatSize(item.size) : null,
        item.skipped ? `${item.skipped} couldn't be downloaded` : null,
      ].filter(Boolean).join(", ");
    case "downloading":
      return [
        item.items ? `${item.item} of ${item.items}` : null,
        item.speed ? formatSpeed(item.speed) : null,
        item.eta ? formatEta(item.eta) : null,
      ].filter(Boolean).join(", ") || "Downloading";
  }
}

/** Memoized: progress on one download must not redraw the others. */
export const DownloadRow = memo(function DownloadRow(props: {
  /** Lets the list measure the row, so its neighbours glide when it leaves. */
  ref?: Ref<HTMLLIElement>;
  item: Item;
  onCancel: (item: Item) => void;
  onRetry: (item: Item) => void;
  onTryNow: () => void;
  onRemove: (item: Item) => void;
  onOpen: (item: Item) => void;
  onReveal: (item: Item) => void;
  onReport: () => void;
}) {
  const { item } = props;
  const active = isActive(item);
  const percent = Math.floor(item.percent);

  return (
    <motion.li
      ref={props.ref}
      layout="position"
      className="row"
      data-state={item.state}
      initial={{ opacity: 0, y: -20, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, x: 40, transition: { duration: 0.18 } }}
    >
      <div
        className="cover"
        {...(active && { role: "progressbar", "aria-label": item.title ?? item.request.url, "aria-valuenow": percent, "aria-valuemin": 0, "aria-valuemax": 100 })}
      >
        {item.thumbnail && <Thumb src={item.thumbnail} />}
        <AnimatePresence>
          {active && <Liquid key="liquid" level={item.percent} calm={item.state === "queued" || item.state === "waiting"} />}
          {active && item.state !== "queued" && (
            <motion.span key="percent" className="percent" initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.6 }}>
              <RollingNumber value={percent} />%
            </motion.span>
          )}
          {item.state === "done" && (
            <motion.span
              key="check"
              className="badge"
              initial={{ scale: 0, rotate: -40 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ type: "spring", stiffness: 420, damping: 16, delay: 0.25 }}
            >
              <Check size={18} strokeWidth={3} />
            </motion.span>
          )}
          {item.state === "error" && (
            <motion.span key="alert" className="badge bad" initial={{ scale: 0 }} animate={{ scale: 1 }}>
              <TriangleAlert size={16} />
            </motion.span>
          )}
        </AnimatePresence>
      </div>
      <div className="row-text">
        <h3 title={item.title ?? item.request.url}>
          {item.id.startsWith("agent-") && <span className="tag">Agent</span>}
          {item.title ?? item.request.url}
        </h3>
        <p title={item.error ?? undefined}>{status(item)}</p>
      </div>
      <div className="row-actions">
        {item.state === "waiting" && <button aria-label="Try now" title="Try now" onClick={props.onTryNow}><RotateCcw size={18} /></button>}
        {active && <button aria-label="Cancel" title="Cancel" onClick={() => props.onCancel(item)}><X size={18} /></button>}
        {item.state === "done" && item.path && (
          <>
            {!item.request.playlist && <button aria-label="Play" title="Play" onClick={() => props.onOpen(item)}><Play size={18} /></button>}
            <button aria-label="Show in folder" title="Show in folder" onClick={() => props.onReveal(item)}><FolderOpen size={18} /></button>
          </>
        )}
        {item.state === "error" && <button aria-label="Report this problem" title="Report this problem" onClick={props.onReport}><Bug size={18} /></button>}
        {(item.state === "error" || item.state === "cancelled") && (
          <button aria-label="Try again" title="Try again" onClick={() => props.onRetry(item)}><RotateCcw size={18} /></button>
        )}
        {!active && <button aria-label="Remove from list" title="Remove from list" onClick={() => props.onRemove(item)}><X size={18} /></button>}
      </div>
    </motion.li>
  );
});
