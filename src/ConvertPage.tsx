import { Bug, Film, FolderOpen, Music, Play, Plus, RotateCcw, TriangleAlert, Check, X } from "lucide-react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { memo, type Ref } from "react";
import { Face, type Mood } from "./Bmo";
import { FORMATS, formatLabel, hasSizes, isConverting, skipReason, type Convert, type ConvertItem } from "./convert";
import { formatDuration, formatEta, formatSize } from "./format";
import { SaveTo } from "./SaveTo";
import { Choice, Switch } from "./inputs";
import { Liquid } from "./Liquid";
import { RollingNumber, SmoothHeight } from "./smooth";

const files = (n: number) => (n === 1 ? "1 file" : `${n} files`);

function status(item: ConvertItem, skip: string | null): string {
  switch (item.state) {
    case "ready": return skip ?? ([item.duration ? formatDuration(item.duration) : null, formatSize(item.size)].filter(Boolean).join(", "));
    case "queued": return `Waiting to become ${formatLabel(item.format!)}`;
    case "converting": return [`Turning into ${formatLabel(item.format!)}`, item.eta ? formatEta(item.eta) : null].filter(Boolean).join(", ");
    case "done": return `${formatLabel(item.format!)}, ${formatSize(item.outputSize ?? 0)} (was ${formatSize(item.size)})`;
    case "cancelled": return "Cancelled";
    case "error": return item.error ?? "Something went wrong. Try again.";
  }
}

const ConvertRow = memo(function ConvertRow(props: {
  ref?: Ref<HTMLLIElement>;
  item: ConvertItem;
  skip: string | null;
  onCancel: (item: ConvertItem) => void;
  onAgain: (item: ConvertItem) => void;
  onRemove: (item: ConvertItem) => void;
  onOpen: (path: string) => void;
  onReveal: (path: string) => void;
  onReport: () => void;
}) {
  const { item } = props;
  const active = isConverting(item);
  const percent = Math.floor(item.percent ?? 0);
  const Icon = item.video ? Film : Music;
  return (
    <motion.li
      ref={props.ref}
      layout="position"
      className="row file"
      data-state={item.state}
      data-skip={(item.state === "ready" && props.skip) || undefined}
      initial={{ opacity: 0, y: -14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: 40, transition: { duration: 0.18 } }}
    >
      <div className="cover" {...(active && { role: "progressbar", "aria-label": item.name, "aria-valuenow": item.percent === null ? undefined : percent, "aria-valuemin": 0, "aria-valuemax": 100 })}>
        {!active && <Icon size={24} />}
        <AnimatePresence>
          {active && <Liquid key="liquid" level={item.percent ?? 0} calm={item.state === "queued"} />}
          {item.state === "converting" && item.percent !== null && (
            <motion.span key="percent" className="percent" initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.6 }}>
              <RollingNumber value={percent} />%
            </motion.span>
          )}
          {item.state === "done" && (
            <motion.span key="check" className="badge" initial={{ scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 420, damping: 16 }}>
              <Check size={16} strokeWidth={3} />
            </motion.span>
          )}
          {item.state === "error" && (
            <motion.span key="alert" className="badge bad" initial={{ scale: 0 }} animate={{ scale: 1 }}><TriangleAlert size={14} /></motion.span>
          )}
        </AnimatePresence>
      </div>
      <div className="row-text">
        <h3 title={item.path}>{item.name}</h3>
        <p title={item.error ?? undefined}>{status(item, props.skip)}</p>
      </div>
      <div className="row-actions">
        {item.state === "done" && item.output && (
          <>
            <button aria-label="Play" title="Play" onClick={() => props.onOpen(item.output!)}><Play size={18} /></button>
            <button aria-label="Show in folder" title="Show in folder" onClick={() => props.onReveal(item.output!)}><FolderOpen size={18} /></button>
          </>
        )}
        {item.state === "error" && item.format && <button aria-label="Report this problem" title="Report this problem" onClick={props.onReport}><Bug size={18} /></button>}
        {(item.state === "done" || item.state === "cancelled" || (item.state === "error" && item.format)) && (
          <button aria-label="Convert again" title="Convert again" onClick={() => props.onAgain(item)}><RotateCcw size={18} /></button>
        )}
        {active
          ? <button aria-label="Cancel" title="Cancel" onClick={() => props.onCancel(item)}><X size={18} /></button>
          : <button aria-label="Remove from list" title="Remove from list" onClick={() => props.onRemove(item)}><X size={18} /></button>}
      </div>
    </motion.li>
  );
});

export function ConvertPage(props: {
  convert: Convert;
  cheering: boolean;
  onPickDir: () => void;
  onPickFiles: () => void;
  onReport: () => void;
  onOpen: (path: string) => void;
  onReveal: (path: string) => void;
}) {
  const { convert: c } = props;
  const { choice, items } = c;
  const empty = items.length === 0;
  const idle = items.length - c.active;

  const [mood, line]: [Mood, string] =
    c.reading ? ["thinking", "BMO is reading your files"]
    : c.active ? ["busy", `BMO is converting ${files(c.active)}`]
    : props.cheering ? ["cheering", "All done!"]
    : c.waiting.length ? ["happy", "What should they become?"]
    : ["happy", empty ? "Drop files on BMO!" : "Got more for BMO?"];

  return (
    <motion.main layoutScroll className="stage convert" data-empty={empty || undefined} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 24, transition: { duration: 0.12 } }}>
      <LayoutGroup>
        <motion.div layout="position" className="hero">
          <div className="greeting">
            <motion.div layout className="face-frame"><Face mood={mood} /></motion.div>
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.h1 key={line} role="status" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -14, transition: { duration: 0.14 } }}>{line}</motion.h1>
            </AnimatePresence>
          </div>
          <button className="dropzone" onClick={props.onPickFiles}><Plus size={22} strokeWidth={2.6} /> Choose files</button>
          {empty && <p className="hint">Drag in videos, music or whole folders, as many as you like. Your originals stay as they are.</p>}
        </motion.div>

        {!empty && (
          <motion.section layout="position" className="card" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }}>
            <div className="formats" role="radiogroup" aria-label="Convert to">
              {(["video", "audio"] as const).map((kind) => (
                <div key={kind} className="format-row">
                  <span>{kind === "video" ? "Video" : "Audio"}</span>
                  {FORMATS.filter((f) => f.kind === kind).map((f) => (
                    <Choice key={f.id} group="convert-format" label={f.label} selected={choice.format === f.id} onSelect={() => c.change({ format: f.id })} />
                  ))}
                </div>
              ))}
            </div>
            {hasSizes(choice.format) && (
              <Switch on={choice.small} onChange={(small) => c.change({ small })} note="Easier to send, a little less sharp.">Make smaller files</Switch>
            )}
            <div className="where">
              <div className="where-head">
                <span>Where should they go?</span>
                <div className="tabs" role="radiogroup" aria-label="Where to save">
                  <Choice group="convert-where" label="Next to the originals" selected={choice.beside} onSelect={() => c.change({ beside: true })} />
                  <Choice group="convert-where" label="In one folder" selected={!choice.beside} onSelect={() => c.change({ beside: false })} />
                </div>
              </div>
              <SmoothHeight>{!choice.beside && <SaveTo dir={c.folder} onPick={props.onPickDir} />}</SmoothHeight>
            </div>
            <div className="actions">
              <p>{c.waiting.length ? "Nothing gets overwritten." : c.active ? "You can add more in the meantime." : "Add files to convert."}</p>
              <button className="primary" disabled={!c.waiting.length} onClick={c.convertAll}>
                {c.waiting.length ? `Convert ${files(c.waiting.length)}` : "Convert"}
              </button>
            </div>
          </motion.section>
        )}

        {!empty && (
          <motion.section layout="position" className="downloads">
            <div className="downloads-head">
              <h2>{files(items.length)}</h2>
              <span>
                {c.active > 1 && <button className="quiet" onClick={c.cancelAll}>Cancel all</button>}
                {idle > 0 && <button className="quiet" onClick={c.clear}>Clear list</button>}
              </span>
            </div>
            <ul>
              <AnimatePresence initial={false} mode="popLayout">
                {items.map((item) => (
                  <ConvertRow key={item.id} item={item} skip={skipReason(item, choice)} onCancel={c.cancel} onAgain={c.again} onRemove={c.remove} onOpen={props.onOpen} onReveal={props.onReveal} onReport={props.onReport} />
                ))}
              </AnimatePresence>
            </ul>
          </motion.section>
        )}
      </LayoutGroup>
    </motion.main>
  );
}
