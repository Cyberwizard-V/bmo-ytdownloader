import { Check, FolderOpen, Play, RotateCcw, TriangleAlert, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { formatEta, formatSize, formatSpeed } from "./format";
import { Liquid } from "./Liquid";
import type { Item } from "./types";

export const isActive = (item: Item) => ["queued", "starting", "downloading", "processing"].includes(item.state);

function status(item: Item): string {
  switch (item.state) {
    case "queued": return "Waiting for a free slot";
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

export function DownloadRow(props: {
  item: Item;
  onCancel: () => void;
  onRetry: () => void;
  onRemove: () => void;
  onOpen: () => void;
  onReveal: () => void;
}) {
  const { item } = props;
  const active = isActive(item);
  const percent = Math.floor(item.percent);

  return (
    <motion.li
      layout
      className="row"
      data-state={item.state}
      initial={{ opacity: 0, y: -20, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, x: 40, transition: { duration: 0.18 } }}
    >
      <div
        className="cover"
        {...(active && { role: "progressbar", "aria-label": item.title, "aria-valuenow": percent, "aria-valuemin": 0, "aria-valuemax": 100 })}
      >
        {item.thumbnail && <img src={item.thumbnail} alt="" referrerPolicy="no-referrer" />}
        <AnimatePresence>
          {active && <Liquid key="liquid" level={item.percent} calm={item.state === "queued"} />}
          {active && item.state !== "queued" && (
            <motion.span key="percent" className="percent" exit={{ opacity: 0 }}>{percent}%</motion.span>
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
        <h3 title={item.title}>{item.title}</h3>
        <p title={item.error ?? undefined}>{status(item)}</p>
      </div>
      <div className="row-actions">
        {active && <button aria-label="Cancel" title="Cancel" onClick={props.onCancel}><X size={18} /></button>}
        {item.state === "done" && item.path && (
          <>
            {!item.request.playlist && <button aria-label="Play" title="Play" onClick={props.onOpen}><Play size={18} /></button>}
            <button aria-label="Show in folder" title="Show in folder" onClick={props.onReveal}><FolderOpen size={18} /></button>
          </>
        )}
        {(item.state === "error" || item.state === "cancelled") && (
          <button aria-label="Try again" title="Try again" onClick={props.onRetry}><RotateCcw size={18} /></button>
        )}
        {!active && <button aria-label="Remove from list" title="Remove from list" onClick={props.onRemove}><X size={18} /></button>}
      </div>
    </motion.li>
  );
}
