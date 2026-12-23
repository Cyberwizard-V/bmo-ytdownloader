import { ListVideo } from "lucide-react";
import { motion } from "motion/react";
import { memo, useState, type Ref } from "react";
import { formatDuration, formatSize } from "./format";
import { AUDIO, outputLabel, outputOf, QUALITIES, type Choice as Now } from "./formats";
import { Choice } from "./inputs";
import { availableItems, PlaylistPicker } from "./PlaylistPicker";
import { SmoothHeight, Thumb } from "./smooth";
import type { MediaInfo, Output, Quality } from "./types";

const COMMON: Quality[] = QUALITIES.filter((q) => q.res !== 2160 && q.res !== 1440).map((q) => ({ res: q.res ?? Infinity, label: q.label, fps: 0, size: null }));

function pick(info: MediaInfo, preferred: number | null) {
  const options = info.qualities.length ? info.qualities.slice(0, 8) : COMMON;
  return { options, chosen: options.find((q) => q.res <= (preferred ?? Infinity)) ?? options[options.length - 1] };
}

/** What to ask the backend for, and how to describe it in the list. */
export function resolveOutput(info: MediaInfo, now: Now): { output: Output; label: string } {
  if (now.kind === "audio") {
    const output = outputOf(now);
    return { output, label: outputLabel(output) };
  }
  const { chosen } = pick(info, now.res);
  const output: Output = { kind: "video", res: chosen.res === Infinity ? null : chosen.res };
  return { output, label: output.res === null ? "Best quality" : chosen.label };
}

/** Memoized: a long playlist must not redraw every time a download makes progress. */
export const InfoCard = memo(function InfoCard(props: {
  ref?: Ref<HTMLElement>;
  info: MediaInfo;
  prefs: Now;
  /** Whether playlists get a folder of their own. */
  ownFolder: boolean;
  scope: "video" | "playlist" | null;
  onScope: (playlist: boolean) => void;
  onPrefs: (patch: Partial<Now>) => void;
  /** Receives the picked playlist numbers, or null for everything. */
  onDownload: (items: number[] | null) => void;
}) {
  const { info, prefs, scope, onPrefs } = props;
  const { options, chosen } = pick(info, prefs.res);
  const available = availableItems(info.entries ?? []);
  const [selected, setSelected] = useState(() => new Set(available));
  const picked = selected.size;
  const facts = [
    info.channel,
    info.entries ? `${info.entries.length} videos` : info.duration ? formatDuration(info.duration) : null,
  ].filter(Boolean);

  return (
    // layoutRoot: the highlights inside must ignore this card's own entrance movement.
    <motion.section
      ref={props.ref}
      layout="position"
      layoutRoot
      className="card"
      initial={{ opacity: 0, y: 24, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -12, scale: 0.98, transition: { duration: 0.15 } }}
    >
      <div className="summary">
        <div className="cover">
          {info.thumbnail ? <Thumb src={info.thumbnail} /> : <ListVideo />}
        </div>
        <div>
          <h2>{info.title}</h2>
          <p className="facts">{facts.join(", ")}</p>
          {scope && (
            <div className="tabs small" role="radiogroup" aria-label="What to download">
              <Choice group="scope" label="This video" selected={scope === "video"} onSelect={() => props.onScope(false)} />
              <Choice group="scope" label="The playlist" selected={scope === "playlist"} onSelect={() => props.onScope(true)} />
            </div>
          )}
        </div>
      </div>

      {info.live ? (
        <p className="problem">This is live right now. Come back when the stream has ended to download it.</p>
      ) : (
        <>
          <div className="tabs" role="radiogroup" aria-label="Type">
            <Choice group="kind" label="Video" selected={prefs.kind === "video"} onSelect={() => onPrefs({ kind: "video" })} />
            <Choice group="kind" label="Audio only" selected={prefs.kind === "audio"} onSelect={() => onPrefs({ kind: "audio" })} />
          </div>
          <SmoothHeight>
          <motion.div
            key={prefs.kind}
            className="options"
            role="radiogroup"
            aria-label={prefs.kind === "video" ? "Quality" : "Format"}
            initial={{ opacity: 0, x: prefs.kind === "video" ? -16 : 16 }}
            animate={{ opacity: 1, x: 0 }}
          >
            {prefs.kind === "video"
              ? options.map((q) => (
                  <Choice
                    key={q.res}
                    group="quality"
                    label={q.fps > 30 ? `${q.label} ${q.fps}` : q.label}
                    note={q.size ? formatSize(q.size) : undefined}
                    selected={q === chosen}
                    onSelect={() => onPrefs({ res: q.res === Infinity ? null : q.res })}
                  />
                ))
              : AUDIO.map((a) => (
                  <Choice
                    key={a.id}
                    group="quality"
                    label={a.label}
                    note={a.note}
                    selected={a.id === prefs.audio}
                    onSelect={() => onPrefs({ audio: a.id })}
                  />
                ))}
          </motion.div>
          </SmoothHeight>
          {info.entries && <PlaylistPicker entries={info.entries} selected={selected} onChange={setSelected} />}
          <div className="actions">
            <p>{info.entries && props.ownFolder && "Saved together in a folder named after the playlist."}</p>
            <button
              className="primary"
              onClick={() => props.onDownload(info.entries && picked < available.length ? [...selected].sort((a, b) => a - b) : null)}
              disabled={info.entries !== null && picked === 0}
            >
              {info.entries ? `Download ${picked} ${picked === 1 ? "video" : "videos"}` : "Download"}
            </button>
          </div>
        </>
      )}
    </motion.section>
  );
});
