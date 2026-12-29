import { useEffect, useRef, useState } from "react";
import { backend } from "./backend";
import { errorText } from "./format";
import { useStable } from "./smooth";
import type { ConvertFormat, ConvertState, ConvertUpdate, FoundFile } from "./types";
import { playUi } from "./ui-sounds";

export const FORMATS: { id: ConvertFormat; label: string; kind: "video" | "audio" }[] = [
  { id: "mp4", label: "MP4", kind: "video" },
  { id: "mkv", label: "MKV", kind: "video" },
  { id: "webm", label: "WebM", kind: "video" },
  { id: "mov", label: "MOV", kind: "video" },
  { id: "gif", label: "GIF", kind: "video" },
  { id: "mp3", label: "MP3", kind: "audio" },
  { id: "m4a", label: "M4A", kind: "audio" },
  { id: "wav", label: "WAV", kind: "audio" },
  { id: "flac", label: "FLAC", kind: "audio" },
  { id: "ogg", label: "OGG", kind: "audio" },
  { id: "opus", label: "Opus", kind: "audio" },
];

export const formatLabel = (id: ConvertFormat) => FORMATS.find((f) => f.id === id)!.label;

/** Lossless formats have no smaller version. */
export const hasSizes = (id: ConvertFormat) => id !== "wav" && id !== "flac";

export interface ConvertChoice {
  format: ConvertFormat;
  small: boolean;
  /** Save next to the original instead of in one folder. */
  beside: boolean;
  /** The Converter's own folder. Empty until picked; then it starts at the download folder. */
  dir: string;
}

export interface ConvertItem extends FoundFile {
  id: string;
  state: ConvertState | "ready";
  /** What it is being, or was, converted to. */
  format: ConvertFormat | null;
  percent: number | null;
  eta: number | null;
  output: string | null;
  outputSize: number | null;
}

export const isConverting = (item: ConvertItem) => item.state === "queued" || item.state === "converting";

const extension = (name: string) => name.slice(name.lastIndexOf(".") + 1).toLowerCase();

/** Why a file will be left out with the current choice, or null when it's good to go. */
export function skipReason(item: FoundFile, { format, small }: ConvertChoice): string | null {
  if (item.error) return item.error;
  if (extension(item.name) === format && !(small && hasSizes(format))) return `Already ${formatLabel(format)}`;
  if (format === "gif" && !item.video) return "No picture to make a GIF from";
  if (FORMATS.find((f) => f.id === format)!.kind === "audio" && !item.audio) return "This video has no sound";
  return null;
}

function savedChoice(): ConvertChoice {
  const fallback: ConvertChoice = { format: "mp3", small: false, beside: true, dir: "" };
  try {
    const saved = { ...fallback, ...JSON.parse(localStorage.getItem("convert") ?? "{}") };
    return FORMATS.some((f) => f.id === saved.format) ? saved : fallback;
  } catch {
    return fallback;
  }
}

/** Lives above the tabs, so conversions carry on while you look at something else. */
export function useConvert(downloads: string, report: (error: unknown) => void) {
  const [items, setItems] = useState<ConvertItem[]>([]);
  const [choice, setChoice] = useState(savedChoice);
  const [reading, setReading] = useState(0);
  const [finished, setFinished] = useState(0);
  const folder = choice.dir || downloads;
  const active = items.filter(isConverting);
  const wasActive = useRef(0);

  useEffect(() => {
    const stop = backend.onConvert((u: ConvertUpdate) =>
      setItems((all) => all.map((i) => (i.id === u.id ? { ...i, state: u.state, percent: u.percent, eta: u.eta, output: u.path, outputSize: u.size, error: u.error } : i))),
    );
    return () => void stop.then((off) => off());
  }, []);

  useEffect(() => localStorage.setItem("convert", JSON.stringify(choice)), [choice]);

  // BMO is happy when the whole batch is through, not at every file.
  useEffect(() => {
    if (wasActive.current && !active.length && items.some((i) => i.state === "done")) setFinished((n) => n + 1);
    wasActive.current = active.length;
  }, [active.length, items]);

  const add = useStable(async (paths: string[]) => {
    if (!paths.length) return;
    setReading((n) => n + 1);
    try {
      const found = await backend.inspectFiles(paths);
      setItems((all) => {
        const known = new Set(all.filter((i) => i.state === "ready" || isConverting(i)).map((i) => i.path));
        const fresh = found.filter((f) => !known.has(f.path));
        return [...fresh.map((f) => ({ ...f, id: crypto.randomUUID(), state: f.error ? "error" as const : "ready" as const, format: null, percent: null, eta: null, output: null, outputSize: null })), ...all];
      });
      if (!found.length) report("BMO found no videos or music in there.");
    } catch (e) {
      report(e);
    }
    setReading((n) => n - 1);
  });

  const start = async (list: ConvertItem[]) => {
    const ids = new Set(list.map((i) => i.id));
    const { format, small, beside } = choice;
    setItems((all) => all.map((i) => (ids.has(i.id) ? { ...i, state: "queued", format, percent: null, eta: null, output: null, outputSize: null, error: null } : i)));
    for (const item of list) {
      try {
        await backend.startConvert({ id: item.id, source: item.path, format, small: small && hasSizes(format), dir: beside ? null : folder });
      } catch (e) {
        setItems((all) => all.map((i) => (i.id === item.id ? { ...i, state: "error", error: errorText(e) } : i)));
        playUi("error");
      }
    }
  };

  const waiting = items.filter((i) => i.state === "ready" && !skipReason(i, choice));
  return {
    items,
    choice,
    folder,
    waiting,
    active: active.length,
    reading: reading > 0,
    finished,
    add,
    change: (patch: Partial<ConvertChoice>) => setChoice((c) => ({ ...c, ...patch })),
    convertAll: () => void start(waiting),
    /** Puts a file back in line, for another try or another format. */
    again: useStable((item: ConvertItem) => setItems((all) => all.map((i) => (i.id === item.id ? { ...i, state: "ready", error: null, percent: null } : i)))),
    cancel: useStable((item: ConvertItem) => void backend.cancelDownload(item.id).catch(report)),
    cancelAll: () => active.forEach((i) => void backend.cancelDownload(i.id).catch(report)),
    remove: useStable((item: ConvertItem) => setItems((all) => all.filter((i) => i.id !== item.id))),
    clear: () => setItems((all) => all.filter(isConverting)),
  };
}

export type Convert = ReturnType<typeof useConvert>;
