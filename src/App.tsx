import { ArrowRight, X } from "lucide-react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { backend } from "./backend";
import { Face, type Mood } from "./Bmo";
import { Controls } from "./Controls";
import { DownloadRow, isActive } from "./DownloadRow";
import { errorText, parseLink } from "./format";
import { defaultPreferences, InfoCard, resolveOutput, type Preferences } from "./InfoCard";
import { Setup } from "./Setup";
import { useStable } from "./smooth";
import { TitleBar } from "./TitleBar";
import type { DownloadRequest, Item, MediaInfo } from "./types";

type Lookup =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "ready"; url: string; info: MediaInfo; scope: "video" | "playlist" | null };

const HISTORY_LIMIT = 100;

function stored<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback;
  } catch {
    return fallback;
  }
}

const fresh = { state: "queued", percent: 0, speed: null, eta: null, item: null, items: null, path: null, size: null, skipped: 0, error: null } as const;

export function App() {
  const [ready, setReady] = useState<boolean | null>(null);
  const [link, setLink] = useState("");
  const [lookup, setLookup] = useState<Lookup>({ state: "idle" });
  const [prefs, setPrefs] = useState<Preferences>(() => ({ ...defaultPreferences, ...stored("prefs", {}) }));
  // Anything still running when the app last closed was stopped with it.
  const [items, setItems] = useState<Item[]>(() =>
    stored<Item[]>("items", []).map((i) => (isActive(i) ? { ...i, state: "cancelled" as const } : i)),
  );
  const [toast, setToast] = useState("");
  const [updating, setUpdating] = useState(false);
  const [confirmQuit, setConfirmQuit] = useState(false);
  const [cheering, setCheering] = useState(false);
  const request = useRef(0);
  const activeCount = items.filter(isActive).length;
  const activeRef = useRef(0);
  activeRef.current = activeCount;

  const report = useCallback((e: unknown) => setToast(errorText(e)), []);

  useEffect(() => localStorage.setItem("prefs", JSON.stringify(prefs)), [prefs]);
  // Progress ticks many times a second; only write history when a state changes.
  const signature = items.map((i) => i.id + i.state).join();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => localStorage.setItem("items", JSON.stringify(items.slice(0, HISTORY_LIMIT))), [signature]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!cheering) return;
    const timer = setTimeout(() => setCheering(false), 3500);
    return () => clearTimeout(timer);
  }, [cheering]);

  useEffect(() => {
    backend.engineReady().then(setReady, () => setReady(false));
    backend.defaultDir().then((dir) => setPrefs((p) => (p.dir ? p : { ...p, dir })), report);
    const stops = [
      backend.onDownload((u) => {
        setItems((all) => all.map((i) => (i.id === u.id ? { ...i, ...u } : i)));
        if (u.state === "done") setCheering(true);
      }),
      backend.onClose(() => {
        if (activeRef.current) setConfirmQuit(true);
        return activeRef.current > 0;
      }),
    ];
    return () => stops.forEach((stop) => void stop.then((off) => off()));
  }, [report]);

  // Quietly keep yt-dlp current; a failed background check isn't worth a message.
  useEffect(() => {
    if (ready) backend.updateEngine(false).catch(() => {});
  }, [ready]);

  const look = useCallback(async (text: string, playlist?: boolean) => {
    const url = parseLink(text);
    const ticket = ++request.current;
    if (!url) {
      setLookup({ state: "error", message: "That doesn't look like a link. Copy one from YouTube and paste it here." });
      return;
    }
    const inPlaylist = url.searchParams.has("list");
    const single = url.searchParams.has("v") || url.hostname.endsWith("youtu.be");
    const whole = playlist ?? (inPlaylist && !single);
    setLookup({ state: "loading" });
    try {
      const info = await backend.fetchInfo(url.href, whole);
      if (ticket !== request.current) return;
      const scope = inPlaylist && single ? (whole ? "playlist" : "video") : null;
      setLookup({ state: "ready", url: url.href, info, scope });
    } catch (e) {
      if (ticket === request.current) setLookup({ state: "error", message: errorText(e) });
    }
  }, []);

  const clear = useCallback(() => {
    request.current++;
    setLink("");
    setLookup({ state: "idle" });
  }, []);

  // Paste or drop a link anywhere in the window.
  useEffect(() => {
    if (!ready) return;
    const accept = (text: string) => {
      if (!parseLink(text)) return false;
      setLink(text.trim());
      void look(text);
      return true;
    };
    const onPaste = (e: ClipboardEvent) => {
      if (accept(e.clipboardData?.getData("text") ?? "")) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      accept(e.dataTransfer?.getData("text/uri-list") || e.dataTransfer?.getData("text") || "");
    };
    const onOver = (e: DragEvent) => e.preventDefault();
    window.addEventListener("paste", onPaste);
    window.addEventListener("drop", onDrop);
    window.addEventListener("dragover", onOver);
    return () => {
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("dragover", onOver);
    };
  }, [ready, look]);

  const pasteButton = async () => {
    try {
      const text = await backend.readClipboard();
      setLink(text.trim());
      void look(text);
    } catch {
      setToast("There's no link on your clipboard.");
    }
  };

  const start = async (request: DownloadRequest) => {
    try {
      await backend.startDownload(request);
    } catch (e) {
      setItems((all) => all.map((i) => (i.id === request.id ? { ...i, state: "error", error: errorText(e) } : i)));
    }
  };

  const download = useStable((picked: number[] | null) => {
    if (lookup.state !== "ready") return;
    const { url, info } = lookup;
    const { output, label } = resolveOutput(info, prefs);
    const request: DownloadRequest = { id: crypto.randomUUID(), url, playlist: info.entries !== null, items: picked, output, dir: prefs.dir };
    setItems((all) => [{ ...fresh, id: request.id, request, title: info.title, thumbnail: info.thumbnail, label }, ...all]);
    clear();
    void start(request);
  });

  const retry = useStable((item: Item) => {
    setItems((all) => all.map((i) => (i.id === item.id ? { ...i, ...fresh } : i)));
    void start(item.request);
  });
  const cancel = useStable((item: Item) => void backend.cancelDownload(item.id).catch(report));
  const open = useStable((item: Item) => void backend.openFile(item.path!).catch(report));
  const reveal = useStable((item: Item) => void backend.showInFolder(item.path!).catch(report));
  const removeOne = useStable((item: Item) => remove([item]));
  const changePrefs = useStable((patch: Partial<Preferences>) => setPrefs((p) => ({ ...p, ...patch })));
  const changeScope = useStable((whole: boolean) => {
    if (lookup.state === "ready") void look(lookup.url, whole);
  });

  const remove = (gone: Item[]) => {
    const ids = new Set(gone.map((i) => i.id));
    setItems((all) => all.filter((i) => !ids.has(i.id)));
    gone.filter((i) => i.state !== "done").forEach((i) => backend.discardPartial(i.id).catch(() => {}));
  };

  const pickDir = async () => {
    const dir = await backend.pickDir(prefs.dir).catch(report);
    if (typeof dir === "string") setPrefs((p) => ({ ...p, dir }));
  };

  const update = async () => {
    setUpdating(true);
    await backend.updateEngine(true).then(setToast, report);
    setUpdating(false);
  };

  const empty = lookup.state === "idle" && items.length === 0;
  const finished = items.filter((i) => !isActive(i));

  const [mood, line]: [Mood, string] =
    lookup.state === "loading" ? ["thinking", "BMO is looking"]
    : lookup.state === "error" ? ["sad", "Oh no"]
    : lookup.state === "ready" ? ["happy", lookup.info.entries ? "A playlist! Which videos?" : "Found it! How do you want it?"]
    : cheering ? ["cheering", "All done!"]
    : activeCount ? ["busy", activeCount === 1 ? "BMO is downloading" : `BMO is downloading ${activeCount} things`]
    : ["happy", empty ? "Give BMO a video!" : "Got another one for BMO?"];

  return (
    <>
      <TitleBar />
      <div className="screen">
      <AnimatePresence mode="wait">
        {ready === false && <Setup key="setup" onReady={() => setReady(true)} />}
        {ready && (
          <motion.main key="main" layoutScroll className="stage" data-empty={empty || undefined} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            <LayoutGroup>
              <motion.div layout="position" className="hero">
                <div className="greeting">
                  <motion.div layout className="face-frame"><Face mood={mood} /></motion.div>
                  <AnimatePresence mode="popLayout" initial={false}>
                    <motion.h1 key={line} role="status" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -14, transition: { duration: 0.14 } }}>{line}</motion.h1>
                  </AnimatePresence>
                </div>
                <form
                  className="linkbar"
                  data-loading={lookup.state === "loading" || undefined}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void look(link);
                  }}
                >
                  <input
                    value={link}
                    onChange={(e) => setLink(e.target.value)}
                    placeholder="youtube.com/watch?v="
                    aria-label="YouTube link"
                    spellCheck={false}
                    autoFocus
                  />
                  {link && (
                    <>
                      <button type="button" className="icon" aria-label="Clear" onClick={clear}><X size={18} /></button>
                      <button className="go" aria-label="Find video" disabled={lookup.state === "loading"}><ArrowRight size={20} /></button>
                    </>
                  )}
                </form>
                {empty && <p className="hint">Videos, Shorts and playlists. Press the red button or Ctrl+V to paste, or drop a link anywhere.</p>}
              </motion.div>

              <AnimatePresence mode="popLayout" initial={false}>
                {lookup.state === "loading" && (
                  <motion.section key="loading" className="card skeleton" role="status" aria-label="Finding your video" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.12 } }}>
                    <div className="summary">
                      <div className="cover" />
                      <div><i /><i /><i /></div>
                    </div>
                  </motion.section>
                )}
                {lookup.state === "error" && (
                  <motion.p key="error" role="alert" className="problem" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}>
                    {lookup.message}
                  </motion.p>
                )}
                {lookup.state === "ready" && (
                  <InfoCard
                    key={lookup.url + lookup.scope}
                    info={lookup.info}
                    scope={lookup.scope}
                    prefs={prefs}
                    onScope={changeScope}
                    onPrefs={changePrefs}
                    onDownload={download}
                  />
                )}
              </AnimatePresence>

              {items.length > 0 && (
                <motion.section layout="position" className="downloads">
                  <div className="downloads-head">
                    <h2>Downloads</h2>
                    {finished.length > 0 && <button className="quiet" onClick={() => remove(finished)}>Clear finished</button>}
                  </div>
                  <ul>
                    <AnimatePresence initial={false} mode="popLayout">
                      {items.map((item) => (
                        <DownloadRow
                          key={item.id}
                          item={item}
                          onCancel={cancel}
                          onRetry={retry}
                          onRemove={removeOne}
                          onOpen={open}
                          onReveal={reveal}
                        />
                      ))}
                    </AnimatePresence>
                  </ul>
                </motion.section>
              )}
            </LayoutGroup>
          </motion.main>
        )}
      </AnimatePresence>
      </div>
      {ready && (
        <Controls
          dir={prefs.dir}
          updating={updating}
          onPickDir={pickDir}
          onOpenDir={() => backend.openFile(prefs.dir).catch(() => setToast("That folder doesn't exist yet. BMO makes it with your first download."))}
          onUpdate={update}
          onPaste={pasteButton}
        />
      )}

      <AnimatePresence>
        {toast && (
          <motion.div key="toast" className="toast" role="status" initial={{ opacity: 0, y: 24, x: "-50%" }} animate={{ opacity: 1, y: 0, x: "-50%" }} exit={{ opacity: 0, y: 24, x: "-50%" }}>
            {toast}
          </motion.div>
        )}
        {confirmQuit && (
          <motion.div key="quit" className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <motion.div
              className="card dialog"
              role="alertdialog"
              aria-label="Quit BMO?"
              initial={{ scale: 0.94 }}
              animate={{ scale: 1 }}
              onKeyDown={(e) => e.key === "Escape" && setConfirmQuit(false)}
            >
              <h2>Stop downloading and quit?</h2>
              <p>Unfinished downloads will have to start over.</p>
              <div className="actions">
                <button className="secondary" onClick={() => backend.quit()}>Quit</button>
                <button className="primary" autoFocus onClick={() => setConfirmQuit(false)}>Keep downloading</button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
