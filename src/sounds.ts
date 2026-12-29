import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { backend } from "./backend";
import type { Look, Pack, Sound } from "./types";
import { playUi } from "./ui-sounds";

/** True while a sound is being dragged out, so BMO doesn't offer to convert it when it passes over its own window. */
export let draggingOut = false;
let over: ReturnType<typeof setTimeout> | undefined;

export function dragOut(sound: Sound) {
  // A second drag right after the first keeps this on.
  clearTimeout(over);
  draggingOut = true;
  // The window hears about the drop a moment after the drag itself has ended.
  return backend.dragSound(sound.path).finally(() => { over = setTimeout(() => (draggingOut = false), 300); });
}

/** Loudness is felt in proportions, so squaring makes the slider feel even. */
const loudness = (volume: number) => (volume / 100) ** 2;
const storedVolume = () => {
  const saved = Number(localStorage.getItem("sounds-volume") ?? 80);
  return saved >= 0 && saved <= 100 ? saved : 80;
};

/** Plays one sound at a time. `playing` is its path, and `seconds` how long it takes. */
export function usePlayer(onError: (e: unknown) => void) {
  const [playing, setPlaying] = useState<{ path: string; seconds: number } | null>(null);
  const current = useRef<HTMLAudioElement | null>(null);
  const turn = useRef(0);
  const [volume, setVolume] = useState(storedVolume);
  const [muted, setMuted] = useState(() => localStorage.getItem("sounds-muted") === "true");
  const loud = useRef(0);
  loud.current = muted ? 0 : loudness(volume);

  // Also changes the sound that's playing right now.
  useEffect(() => {
    if (current.current) current.current.volume = loud.current;
    localStorage.setItem("sounds-volume", String(volume));
    localStorage.setItem("sounds-muted", String(muted));
  }, [volume, muted]);

  const stop = useCallback(() => {
    turn.current++;
    const audio = current.current;
    current.current = null;
    if (audio) {
      audio.pause();
      URL.revokeObjectURL(audio.src);
      audio.removeAttribute("src");
    }
    setPlaying(null);
  }, []);
  useEffect(() => stop, [stop]);

  const play = useCallback(async (path: string) => {
    stop();
    const mine = turn.current;
    try {
      const file = new Blob([await backend.readSound(path)]);
      if (mine !== turn.current) return;
      // An audio element reads along as it plays, so even a song of an hour takes little memory.
      const audio = new Audio(URL.createObjectURL(file));
      current.current = audio;
      audio.volume = loud.current;
      audio.onended = () => mine === turn.current && stop();
      await audio.play();
      // The play/pause key on a keyboard pauses it too, and a damaged file stops halfway.
      audio.onpause = audio.onerror = () => mine === turn.current && stop();
      if (mine === turn.current) setPlaying({ path, seconds: Number.isFinite(audio.duration) ? audio.duration : 0 });
    } catch (e) {
      if (mine !== turn.current) return;
      stop();
      onError(e instanceof DOMException ? "BMO can't play this sound here, but you can still drag it." : e);
    }
  }, [stop, onError]);

  const changeVolume = useCallback((volume: number) => {
    setVolume(volume);
    setMuted(false);
  }, []);
  const toggleMute = useCallback(() => {
    // Unmuting at zero would still be silent.
    if (!volume) changeVolume(80);
    else setMuted((m) => !m);
  }, [volume, changeVolume]);

  return { playing, play, stop, volume: muted ? 0 : volume, changeVolume, toggleMute };
}

const drawn = new Map<string, Drawn>();
type Drawn = { seconds: number; shape: number[] };
let drawing: Promise<unknown> = Promise.resolve();

/** Draws a sound BMO's own side can't, like an MP3. One at a time, and only when you can see it. */
export function useDrawn(sound: Sound, tile: RefObject<HTMLElement | null>): Drawn | null {
  const [mine, setMine] = useState(() => drawn.get(sound.path) ?? null);
  useEffect(() => {
    if (sound.shape.length || drawn.has(sound.path)) return;
    let gone = false;
    const seen = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      seen.disconnect();
      drawing = drawing.then(async () => {
        if (gone) return;
        const bytes = await backend.readSound(sound.path);
        // A long song would take a lot of memory just for a drawing.
        if (bytes.byteLength > 3e6) return;
        const audio = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(bytes);
        const samples = audio.getChannelData(0), part = samples.length / 28;
        const shape = Array.from({ length: 28 }, (_, i) => Math.min(255, 255 * samples.subarray(i * part, (i + 1) * part).reduce((top, x) => Math.max(top, Math.abs(x)), 0)));
        const found = { seconds: audio.duration, shape };
        drawn.set(sound.path, found);
        if (!gone) setMine(found);
      }).catch(() => {});
    });
    seen.observe(tile.current!);
    return () => { gone = true; seen.disconnect(); };
  }, [sound, tile]);
  return mine;
}

/** The empty slot after the last pack, where you make your own. No folder can be called this. */
export const NEW = "/";

/** Lives as long as the window, so a pack keeps installing while you look at another tab. */
export function useSounds(onError: (e: unknown) => void) {
  const [packs, setPacks] = useState<Pack[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  /** How far each pack is that's being installed, in percent. */
  const [progress, setProgress] = useState<Record<string, number>>({});
  /** Files waiting for a name in the "your own pack" dialog. */
  const [making, setMaking] = useState<string[] | null>(null);

  /** The pack whose icon and color are being changed. */
  const [styling, setStyling] = useState<Pack | null>(null);

  /** The pack BMO asks about before it goes. */
  const [leaving, setLeaving] = useState<Pack | null>(null);
  /** The titles of packs that are on their way out. */
  const [removing, setRemoving] = useState<string[]>([]);
  /** The packs couldn't be read. */
  const [failed, setFailed] = useState(false);

  const load = useCallback((front?: string) => backend.soundPacks().then(
    (packs) => { setPacks(packs); setFailed(false); if (front) setSelected(front); },
    (e) => { setFailed(true); onError(e); },
  ), [onError]);

  useEffect(() => {
    const stop = backend.onPack(({ id, percent }) => setProgress((p) => (id in p ? { ...p, [id]: percent } : p)));
    return () => void stop.then((off) => off());
  }, []);

  const install = useCallback(async (pack: Pack) => {
    const id = pack.id!;
    // Now and not at the end, or you'd be pulled away from what you're looking at by then.
    setSelected(pack.title);
    setProgress((p) => ({ ...p, [id]: 0 }));
    try {
      await backend.installPack(id);
    } catch (e) {
      onError(e);
    }
    await load();
    setProgress(({ [id]: _, ...rest }) => rest);
  }, [load, onError]);

  /** True when it's gone. Part of it can be gone either way, so look again. */
  const remove = useCallback(async (pack: Pack) => {
    // Stay here, also when you never chose it yourself.
    setSelected((now) => now ?? pack.title);
    setRemoving((all) => [...all, pack.title]);
    const gone = await backend.removePack(pack.title).then(() => true, (e) => { onError(e); return false; });
    await load();
    if (gone) playUi("remove");
    setRemoving((all) => all.filter((title) => title !== pack.title));
    return gone;
  }, [load, onError]);

  const style = useCallback(async (pack: Pack, look: Look) => {
    try {
      await backend.stylePack(pack.title, look);
      await load();
      setStyling(null);
    } catch (e) {
      onError(e);
    }
  }, [load, onError]);

  /** How many times sounds are being copied into a pack right now. */
  const [copying, setCopying] = useState(0);
  const make = useCallback(async (name: string, paths: string[], look: Look | null) => {
    setCopying((n) => n + 1);
    try {
      const made = await backend.makePack(name, paths, look);
      // Adding can take a while, and by then you may be looking at another pack.
      await load(look ? made.title : undefined);
      setMaking(null);
      return made;
    } catch (e) {
      onError(e);
    } finally {
      setCopying((n) => n - 1);
    }
  }, [load, onError]);

  const installed = packs?.filter((p) => p.sounds.length) ?? [];
  // What you can stop at in the select screen: every pack, and then the empty slot.
  const slots = [...(packs ?? []).map((p) => p.title), NEW];
  const first = Math.max(0, slots.indexOf(installed[0]?.title));
  const at = selected !== null && slots.includes(selected) ? slots.indexOf(selected) : first;
  /** The pack in front, installed or not. Null at the empty slot. */
  const front = packs?.[at] ?? null;
  /** The pack in front when you have it, so its sounds can be shown. */
  const current = front?.sounds.length ? front : null;
  /** To the next or previous one, and around at the ends. */
  const step = (by: number) => setSelected(slots[(at + by + slots.length) % slots.length]);
  return { packs, failed, installed, slots, at, front, step, current, copying, progress, leaving, setLeaving, removing, making, styling, load, select: setSelected, install, remove, make, style, setMaking, setStyling };
}

export type Sounds = ReturnType<typeof useSounds>;
