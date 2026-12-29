import { ArrowRight, Bug, RotateCcw, X } from "lucide-react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { backend } from "./backend";
import { finishBoot } from "./boot";
import { Face, type Mood } from "./Bmo";
import { AboutPage } from "./AboutPage";
import { Controls } from "./Controls";
import { useConvert } from "./convert";
import { Changelog } from "./Changelog";
import { Countdown } from "./Countdown";
import { Decorations, isChristmas } from "./Christmas";
import { ConvertPage } from "./ConvertPage";
import { DownloadRow, isActive } from "./DownloadRow";
import { errorText, parseLink } from "./format";
import { choiceOf, outputLabel, outputOf, type Choice } from "./formats";
import { InfoCard, resolveOutput } from "./InfoCard";
import { QuickBar } from "./QuickBar";
import { ReportDialog } from "./ReportDialog";
import { SaveTo } from "./SaveTo";
import { SettingsPage } from "./SettingsPage";
import { Setup } from "./Setup";
import { useStable } from "./smooth";
import { draggingOut, useSounds } from "./sounds";
import { LookDialog, PackDialog, RemoveDialog, SoundsPage } from "./SoundsPage";
import { celebrate, play } from "./sound";
import { TitleBar, type Tab } from "./TitleBar";
import { listenForUi, playUi, setUiSounds } from "./ui-sounds";
import type { AppUpdate, DownloadRequest, DownloadUpdate, Item, LoadedSettings, MediaInfo, SessionDownload, Settings } from "./types";

type Lookup =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "error"; message: string; logged?: boolean; until?: number | null }
  | { state: "ready"; url: string; info: MediaInfo; scope: "video" | "playlist" | null };

const HISTORY_LIMIT = 100;

function stored<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback;
  } catch {
    return fallback;
  }
}

/** Before 0.2 the window kept these itself. Carry them over once. */
function legacySettings(): Partial<Settings> {
  const old = stored<{ kind?: Settings["kind"]; res?: number; audio?: Settings["audio"]; dir?: string }>("prefs", {});
  return {
    ...(old.kind && { kind: old.kind }),
    ...(old.res && { res: old.res > 9999 ? null : old.res }),
    ...(old.audio && { audio: old.audio }),
    ...(old.dir && { dir: old.dir }),
  };
}

/** The title and picture may arrive later than the download itself, but never disappear. */
const merge = (item: Item, update: DownloadUpdate): Item => ({
  ...item,
  ...update,
  title: update.title ?? item.title,
  thumbnail: update.thumbnail ?? item.thumbnail,
});

const add = (items: Item[], { request, update }: SessionDownload): Item[] =>
  items.some((i) => i.id === request.id)
    ? items.map((i) => (i.id === request.id ? merge(i, update) : i))
    : [{ ...update, request, label: request.label }, ...items];

const fresh = { state: "queued", percent: 0, speed: null, eta: null, item: null, items: null, path: null, size: null, skipped: 0, error: null, resumes: null } as const;

export function App() {
  const [ready, setReady] = useState<boolean | null>(null);
  const [link, setLink] = useState("");
  const [lookup, setLookup] = useState<Lookup>({ state: "idle" });
  const [loaded, setLoaded] = useState<LoadedSettings | null>(null);
  const settings = loaded?.settings ?? null;
  // What the home screen is set to. It follows the defaults until changed there.
  const [now, setNow] = useState<Choice | null>(null);
  const [tab, setTab] = useState<Tab>("home");
  const [newer, setNewer] = useState<AppUpdate | null>(null);
  const [offer, setOffer] = useState<{ percent: number | null } | null>(null);
  // Anything still running when the app last closed was stopped with it.
  const [items, setItems] = useState<Item[]>(() =>
    stored<Item[]>("items", []).map((i) => (isActive(i) ? { ...i, state: "cancelled" as const } : i)),
  );
  const [toast, setToast] = useState("");
  const [updating, setUpdating] = useState(false);
  const [confirmQuit, setConfirmQuit] = useState(false);
  const [news, setNews] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [cheering, setCheering] = useState(false);
  const [dropping, setDropping] = useState(false);
  const request = useRef(0);
  const activeCount = items.filter(isActive).length;
  const activeRef = useRef(0);

  const openReport = useCallback(() => setReporting(true), []);
  const report = useCallback((e: unknown) => {
    setToast(errorText(e));
    playUi("error");
  }, []);
  const pop = useStable(() => void (settings && celebrate(settings)));
  const convert = useConvert(settings?.dir ?? "", report);
  const sounds = useSounds(report);
  // Files dropped on the Sounds tab become a pack, and anywhere else they get converted.
  const forPack = useStable(() => tab === "sounds" || sounds.making !== null);
  const addFiles = useStable((paths: string[]) => {
    if (forPack()) {
      if (sounds.copying) return report("BMO is still copying sounds. Drop these again in a moment.");
      sounds.setStyling(null);
      sounds.setLeaving(null);
      sounds.setMaking([...new Set((sounds.making ?? []).concat(paths))]);
    }
    else void convert.add(paths);
  });
  activeRef.current = activeCount + convert.active + Object.keys(sounds.progress).length + sounds.copying;

  useEffect(listenForUi, []);
  useEffect(() => {
    if (settings) setUiSounds(settings.ui_sounds, settings.volume);
  }, [settings]);
  // Every popup in BMO. One that's fading out is still in the page, so its sound can't wait for that.
  const popups = [offer && newer, sounds.making, sounds.styling, sounds.leaving, news, reporting, confirmQuit].filter(Boolean).length;
  const before = useRef(popups);
  useEffect(() => {
    if (popups !== before.current) playUi(popups > before.current ? "open" : "close");
    before.current = popups;
  }, [popups]);
  // Behind a popup nothing can be reached. Afterwards you're back where you were.
  const lastFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const onFocus = (e: FocusEvent) => { if (!(e.target as Element).closest(".scrim")) lastFocus.current = e.target as HTMLElement; };
    window.addEventListener("focusin", onFocus);
    return () => window.removeEventListener("focusin", onFocus);
  }, []);
  const covered = popups > 0;
  useEffect(() => {
    if (!covered) return;
    return () => {
      const back = lastFocus.current?.isConnected ? lastFocus.current : document.querySelector<HTMLElement>(".deck-mark[aria-current]");
      back?.focus({ preventScroll: true });
    };
  }, [covered]);
  // With two popups you only see the last one. When it goes, the one under it takes over.
  useEffect(() => {
    const top = [...document.querySelectorAll(".scrim")].at(-1);
    if (top && !top.contains(document.activeElement)) top.querySelector<HTMLElement>("input, button:enabled")?.focus();
  }, [popups]);
  // Escape does what the popup's own button does, wherever the focus is.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.repeat) [...document.querySelectorAll(".scrim")].at(-1)?.querySelector<HTMLElement>("[data-escape]")?.click();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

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
    if (convert.finished) setCheering(true);
  }, [convert.finished]);

  useEffect(() => {
    backend.engineReady().then(setReady, () => setReady(false));
    backend.getSettings().then((found) => {
      const settings = found.saved ? found.settings : { ...found.settings, ...legacySettings() };
      setLoaded({ ...found, settings });
      if (!found.saved) backend.saveSettings(settings).catch(report);
    }, report);
    // Agents can start downloads before this window has finished opening.
    backend.sessionDownloads().then((all) => setItems((items) => all.reduce(add, items)), () => {});
    const stops = [
      backend.onDownload((u) => {
        setItems((all) => all.map((i) => (i.id === u.id ? merge(i, u) : i)));
        if (u.state === "done") {
          setCheering(true);
          pop();
        } else if (u.state === "error") playUi("error");
      }),
      backend.onConvert((u) => {
        if (u.state === "done") pop();
        else if (u.state === "error") playUi("error");
      }),
      backend.onDropped((paths) => addFiles(paths)),
      backend.onAdded((added) => setItems((all) => add(all, added))),
      backend.onSettings((settings) => setLoaded((l) => l && { ...l, settings })),
      backend.onAppUpdate((percent) => setOffer((o) => o && { percent })),
      backend.onClose(() => {
        if (activeRef.current) setConfirmQuit(true);
        return activeRef.current > 0;
      }),
    ];
    return () => stops.forEach((stop) => void stop.then((off) => off()));
  }, [report, addFiles, pop]);

  // New defaults replace whatever the home screen was set to.
  const defaults = settings && JSON.stringify(choiceOf(settings));
  useEffect(() => {
    if (defaults) setNow(JSON.parse(defaults));
  }, [defaults]);

  const started = ready !== null && now !== null;
  const bootAnimation = settings?.boot_animation ?? true;
  useEffect(() => {
    if (started) finishBoot(bootAnimation);
  }, [started, bootAnimation]);

  const festive = isChristmas() && (settings?.christmas ?? false);
  useEffect(() => void document.documentElement.toggleAttribute("data-christmas", festive), [festive]);

  const checkOnStart = started && settings?.check_updates;
  useEffect(() => {
    if (checkOnStart) backend.checkAppUpdate().then(setNewer, () => {});
  }, [checkOnStart]);

  const changeSettings = useStable((patch: Partial<Settings>) => {
    if (!loaded) return;
    const settings = { ...loaded.settings, ...patch };
    setLoaded({ ...loaded, settings });
    backend.saveSettings(settings).catch(report);
  });

  // Quietly keep yt-dlp current; a failed background check isn't worth a message.
  useEffect(() => {
    if (ready) backend.updateEngine(false).catch(() => {});
  }, [ready]);

  const quick = useRef(false);
  quick.current = now?.quick ?? false;
  const quickStart = useStable((url: string) => {
    if (!settings || !now) return;
    const output = outputOf(now);
    begin({ url, playlist: false, items: null, output, label: outputLabel(output), title: null, thumbnail: null });
  });

  const look = useCallback(async (text: string, playlist?: boolean) => {
    const url = parseLink(text);
    const ticket = ++request.current;
    if (!url) {
      playUi("error");
      setLookup({ state: "error", message: "That doesn't look like a link. Copy one from YouTube and paste it here." });
      return;
    }
    const inPlaylist = url.searchParams.has("list");
    const single = url.searchParams.has("v") || url.hostname.endsWith("youtu.be");
    const whole = playlist ?? (inPlaylist && !single);
    if (quick.current && !whole && playlist === undefined) {
      quickStart(url.href);
      return;
    }
    setLookup({ state: "loading" });
    try {
      const info = await backend.fetchInfo(url.href, whole);
      if (ticket !== request.current) return;
      const scope = inPlaylist && single ? (whole ? "playlist" : "video") : null;
      setLookup({ state: "ready", url: url.href, info, scope });
    } catch (e) {
      const until = await backend.youtubeWait().catch(() => null);
      if (ticket !== request.current) return;
      playUi("error");
      setLookup({ state: "error", message: errorText(e), logged: true, until });
    }
  }, [quickStart]);

  const clear = useCallback(() => {
    request.current++;
    setLink("");
    setLookup({ state: "idle" });
  }, []);

  // Paste or drop a link, or drop files, anywhere in the window.
  useEffect(() => {
    if (!ready) return;
    const accept = (text: string) => {
      // Behind an open popup you wouldn't see it.
      if (!parseLink(text) || document.querySelector(".scrim")) return false;
      setTab("home");
      setLink(text.trim());
      void look(text);
      return true;
    };
    const onPaste = (e: ClipboardEvent) => {
      if ((e.target as Element).closest?.(".search")) return;
      if (accept(e.clipboardData?.getData("text") ?? "")) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      setDropping(false);
      if (draggingOut) return;
      // Dragging a picture from a web page also carries a file, but then the link is what counts.
      if (e.dataTransfer?.files.length && !e.dataTransfer.getData("text/uri-list")) {
        if (!forPack()) setTab("convert");
        backend.handOver(e.dataTransfer.files);
        return;
      }
      accept(e.dataTransfer?.getData("text/uri-list") || e.dataTransfer?.getData("text") || "");
    };
    const onOver = (e: DragEvent) => {
      e.preventDefault();
      if (draggingOut) {
        // BMO already has this sound.
        if (e.dataTransfer) e.dataTransfer.dropEffect = "none";
        return;
      }
      const types = e.dataTransfer?.types ?? [];
      setDropping(types.includes("Files") && !types.includes("text/uri-list"));
    };
    // Leaving the window is the only leave without somewhere new to go.
    const onLeave = (e: DragEvent) => e.relatedTarget === null && setDropping(false);
    window.addEventListener("paste", onPaste);
    window.addEventListener("drop", onDrop);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    return () => {
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
    };
  }, [ready, look, forPack]);

  const pasteButton = async () => {
    try {
      const text = await backend.readClipboard();
      setLink(text.trim());
      void look(text);
    } catch {
      setToast("There's no link on your clipboard.");
    }
  };

  const begin = (what: Omit<DownloadRequest, "id" | "dir" | "speed_limit">) => {
    if (!settings || !now) return;
    const request: DownloadRequest = { ...what, id: crypto.randomUUID(), dir: settings.dir, speed_limit: now.speed_limit };
    setItems((all) => [{ ...fresh, id: request.id, request, title: what.title, thumbnail: what.thumbnail, label: what.label }, ...all]);
    clear();
    void start(request);
  };

  const start = async (request: DownloadRequest) => {
    try {
      await backend.startDownload(request);
    } catch (e) {
      setItems((all) => all.map((i) => (i.id === request.id ? { ...i, state: "error", error: errorText(e) } : i)));
      playUi("error");
    }
  };

  const download = useStable((picked: number[] | null) => {
    if (lookup.state !== "ready" || !now) return;
    const { url, info } = lookup;
    begin({ url, playlist: info.entries !== null, items: picked, ...resolveOutput(info, now), title: info.title, thumbnail: info.thumbnail });
  });

  const retry = useStable((item: Item) => {
    setItems((all) => all.map((i) => (i.id === item.id ? { ...i, ...fresh } : i)));
    void start(item.request);
  });
  const cancel = useStable((item: Item) => void backend.cancelDownload(item.id).catch(report));
  const tryNow = useStable(() => void backend.youtubeTryNow().catch(report));
  const open = useStable((item: Item) => void backend.openFile(item.path!).catch(report));
  const reveal = useStable((item: Item) => void backend.showInFolder(item.path!).catch(report));
  const openPath = useStable((path: string) => void backend.openFile(path).catch(report));
  const revealPath = useStable((path: string) => void backend.showInFolder(path).catch(report));
  const removeOne = useStable((item: Item) => remove([item]));
  const changeNow = useStable((patch: Partial<Choice>) => setNow((n) => n && { ...n, ...patch }));
  const changeScope = useStable((whole: boolean) => {
    if (lookup.state !== "ready") return;
    playUi("tap");
    void look(lookup.url, whole);
  });

  const remove = (gone: Item[]) => {
    const ids = new Set(gone.map((i) => i.id));
    setItems((all) => all.filter((i) => !ids.has(i.id)));
    gone.filter((i) => i.state !== "done").forEach((i) => backend.discardPartial(i.id).catch(() => {}));
  };

  const pickFiles = async () => {
    const paths = await backend.pickFiles().catch(report);
    if (paths) void convert.add(paths);
  };

  const pickDir = async () => {
    const dir = await backend.pickDir(settings?.dir ?? "").catch(report);
    if (typeof dir === "string") changeSettings({ dir });
  };

  /** The Converter keeps its own folder, so picking one there never moves your downloads. */
  const pickConvertDir = async () => {
    const dir = await backend.pickDir(convert.folder).catch(report);
    if (typeof dir === "string") convert.change({ dir, beside: false });
  };

  const openSounds = () => void backend.openSounds().catch(report);

  const update = async () => {
    if (newer) return setOffer({ percent: null });
    setUpdating(true);
    try {
      const [engine, app] = await Promise.all([backend.updateEngine(true), backend.checkAppUpdate()]);
      setNewer(app);
      if (app) setOffer({ percent: null });
      else setToast(engine.includes("already") ? "BMO and its download engine are up to date." : `BMO is up to date. ${engine}`);
    } catch (e) {
      report(e);
    }
    setUpdating(false);
  };

  const installUpdate = async () => {
    setOffer({ percent: 0 });
    try {
      // On success BMO restarts, so there's nothing to do afterwards.
      await backend.installAppUpdate(newer!.version);
    } catch (e) {
      setOffer(null);
      report(e);
    }
  };

  const empty = lookup.state === "idle" && items.length === 0;
  const finished = items.filter((i) => !isActive(i));

  const [mood, line]: [Mood, string] =
    lookup.state === "loading" ? ["thinking", "BMO is looking"]
    : lookup.state === "error" ? ["sad", "Oh no"]
    : lookup.state === "ready" ? ["happy", lookup.info.entries ? "A playlist! Which videos?" : "Found it! How do you want it?"]
    : cheering ? ["cheering", festive ? "Ho ho ho, all done!" : "All done!"]
    : activeCount && items.every((i) => !isActive(i) || i.state === "waiting") ? ["thinking", "BMO is waiting for YouTube"]
    : activeCount ? ["busy", activeCount === 1 ? "BMO is downloading" : `BMO is downloading ${activeCount} things`]
    : ["happy", empty ? (festive ? "Merry Christmas! Give BMO a video!" : "Give BMO a video!") : "Got another one for BMO?"];

  return (
    <>
      <TitleBar covered={covered} tab={tab} onTab={ready ? setTab : undefined} onNews={() => setNews(true)} />
      <div className="screen" inert={covered}>
      {festive && <Decorations />}
      <AnimatePresence mode="wait">
        {ready === false && <Setup key="setup" onReady={() => setReady(true)} onReport={openReport} />}
        {ready && loaded && tab === "settings" && (
          <SettingsPage
            key="settings"
            settings={loaded.settings}
            version={loaded.version}
            exe={loaded.exe}
            onChange={changeSettings}
            onPickDir={pickDir}
            onReport={openReport}
            onCopy={(text) => backend.copy(text).then(() => setToast("Copied."), report)}
          />
        )}
        {ready && loaded && tab === "about" && (
          <AboutPage key="about" version={loaded.version} onLink={(link) => void backend.openLink(link).catch(report)} onReport={openReport} onPoke={() => { if (loaded.settings.sound) play(loaded.settings); }} />
        )}
        {ready && settings && tab === "convert" && (
          <ConvertPage key="convert" convert={convert} cheering={cheering} onPickDir={pickConvertDir} onPickFiles={pickFiles} onReport={openReport} onOpen={openPath} onReveal={revealPath} />
        )}
        {ready && settings && tab === "sounds" && <SoundsPage key="sounds" sounds={sounds} onError={report} onNote={setToast} />}
        {ready && settings && now && tab === "home" && (
          <motion.main key="main" layoutScroll className="stage" data-empty={empty || undefined} initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24, transition: { duration: 0.12 } }}>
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
                <QuickBar now={now} onChange={changeNow} />
                <SaveTo dir={settings.dir} onPick={pickDir} />
                {empty && <p className="hint">{now.quick ? "Paste a video link and BMO starts right away." : "Videos, Shorts and playlists."} Press the red button or Ctrl+V to paste, or drop a link anywhere.</p>}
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
                  <motion.div key="error" role="alert" className="problem" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}>
                    <p>{lookup.message}</p>
                    {lookup.until && <p className="wait">BMO already tried another way. Best to wait <Countdown until={lookup.until} onDone={() => setLookup((l) => (l.state === "error" ? { ...l, until: null } : l))} /></p>}
                    {lookup.logged && (
                      <div className="line">
                        <button className="report-this" onClick={() => void look(link)}><RotateCcw size={18} /> Try again</button>
                        <button className="report-this plain" onClick={openReport}><Bug size={18} /> Report this</button>
                      </div>
                    )}
                  </motion.div>
                )}
                {lookup.state === "ready" && (
                  <InfoCard
                    key={lookup.url + lookup.scope}
                    info={lookup.info}
                    scope={lookup.scope}
                    prefs={now}
                    ownFolder={settings.playlist_folder}
                    onScope={changeScope}
                    onPrefs={changeNow}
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
                          onTryNow={tryNow}
                          onRemove={removeOne}
                          onOpen={open}
                          onReveal={reveal}
                          onReport={openReport}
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
      <AnimatePresence>
        {dropping && (
          <motion.div key="dropping" className="dropping" initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, transition: { duration: 0.12 } }}>
            <Face mood="cheering" />
            <h2>Drop it in!</h2>
          </motion.div>
        )}
      </AnimatePresence>
      </div>
      {ready && settings && (
        <Controls
          covered={covered}
          dir={tab === "convert" ? convert.folder : tab === "sounds" ? "Music\\BMO sounds" : settings.dir}
          dirNote={tab === "convert" && convert.choice.beside ? "Next to the originals" : undefined}
          dirLabel={tab === "sounds" ? "Your sounds. Click to open" : undefined}
          updateReady={newer !== null}
          updating={updating}
          onPickDir={tab === "convert" ? pickConvertDir : tab === "sounds" ? openSounds : pickDir}
          onOpenDir={() => tab === "sounds" ? openSounds() : backend.openFile(tab === "convert" ? convert.folder : settings.dir).catch(() => setToast("That folder doesn't exist yet. BMO makes it when the first file is done."))}
          onUpdate={update}
          onPaste={() => {
            setTab("home");
            void pasteButton();
          }}
          onStep={tab === "sounds" && sounds.packs ? sounds.step : undefined}
        />
      )}

      <AnimatePresence>
        {toast && (
          <motion.div key="toast" className="toast" role="status" initial={{ opacity: 0, y: 24, x: "-50%" }} animate={{ opacity: 1, y: 0, x: "-50%" }} exit={{ opacity: 0, y: 24, x: "-50%" }}>
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
      {/* Only the dark behind a popup fades out. A fading popup would still be there when you open it again. */}
      <AnimatePresence>
        {covered && <motion.div key="shade" className="shade" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />}
      </AnimatePresence>
      {offer && newer && (
        <motion.div key="offer" className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          <motion.div className="card dialog" role="alertdialog" aria-modal aria-describedby="offer-text" aria-label="Update BMO" initial={{ scale: 0.94 }} animate={{ scale: 1 }}>
            <h2>BMO {newer.version} is here</h2>
            <p id="offer-text">{offer.percent === null ? "BMO downloads it from GitHub, then restarts." : `Downloading, ${offer.percent}%. BMO restarts by itself.`}</p>
            <div className="actions">
              <button data-escape className="secondary" disabled={offer.percent !== null} onClick={() => setOffer(null)}>Later</button>
              <button className="primary" autoFocus disabled={offer.percent !== null} onClick={installUpdate}>Update and restart</button>
            </div>
          </motion.div>
        </motion.div>
      )}
      {sounds.making && <PackDialog key="pack" sounds={sounds} onError={report} onNote={setToast} />}
      {sounds.styling && <LookDialog key="look" sounds={sounds} />}
      {sounds.leaving && <RemoveDialog key="remove" sounds={sounds} onNote={setToast} />}
      {news && <Changelog key="news" version={loaded?.version} onClose={() => setNews(false)} />}
      {reporting && <ReportDialog key="report" onClose={() => setReporting(false)} onError={report} onCopied={setToast} />}
      {confirmQuit && (
        <motion.div key="quit" className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          <motion.div
            className="card dialog"
            role="alertdialog"
            aria-modal
            aria-describedby="quit-text"
            aria-label="Quit BMO?"
            initial={{ scale: 0.94 }}
            animate={{ scale: 1 }}
          >
            <h2>BMO is still busy. Quit anyway?</h2>
            <p id="quit-text">Unfinished downloads, conversions and sound packs will have to start over.</p>
            <div className="actions">
              <button className="secondary" onClick={() => backend.quit()}>Quit</button>
              <button data-escape className="primary" autoFocus onClick={() => setConfirmQuit(false)}>Keep going</button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </>
  );
}
