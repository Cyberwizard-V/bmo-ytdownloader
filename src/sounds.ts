import { useCallback, useEffect, useRef, useState } from "react";
import { backend } from "./backend";
import type { Look, Pack, Sound } from "./types";

/** True while a sound is being dragged out, so BMO doesn't offer to convert it when it passes over its own window. */
export let draggingOut = false;

export function dragOut(sound: Sound) {
  draggingOut = true;
  // The window hears about the drop a moment after the drag itself has ended.
  return backend.dragSound(sound.path).finally(() => setTimeout(() => (draggingOut = false), 300));
}

let context: AudioContext | undefined;
let gain: GainNode | undefined;

/** Loudness is felt in proportions, so squaring makes the slider feel even. */
const loudness = (volume: number) => (volume / 100) ** 2;
const storedVolume = () => {
  const saved = Number(localStorage.getItem("sounds-volume") ?? 80);
  return saved >= 0 && saved <= 100 ? saved : 80;
};

/** Plays one sound at a time. `playing` is its path, and `seconds` how long it takes. */
export function usePlayer(onError: (e: unknown) => void) {
  const [playing, setPlaying] = useState<{ path: string; seconds: number } | null>(null);
  const source = useRef<AudioBufferSourceNode | null>(null);
  const turn = useRef(0);
  const [volume, setVolume] = useState(storedVolume);
  const [muted, setMuted] = useState(false);
  const loud = useRef(0);
  loud.current = muted ? 0 : loudness(volume);

  // Also changes the sound that's playing right now.
  useEffect(() => {
    if (gain) gain.gain.value = loud.current;
    localStorage.setItem("sounds-volume", String(volume));
  }, [volume, muted]);

  const stop = useCallback(() => {
    turn.current++;
    source.current?.stop();
    source.current = null;
    setPlaying(null);
  }, []);
  useEffect(() => stop, [stop]);

  const play = useCallback(async (path: string) => {
    stop();
    const mine = turn.current;
    context ??= new AudioContext();
    if (!gain) {
      gain = new GainNode(context);
      gain.connect(context.destination);
    }
    gain.gain.value = loud.current;
    void context.resume();
    try {
      const buffer = await context.decodeAudioData(await backend.readSound(path));
      if (mine !== turn.current) return;
      const node = new AudioBufferSourceNode(context, { buffer });
      node.connect(gain);
      node.onended = () => mine === turn.current && stop();
      node.start();
      source.current = node;
      setPlaying({ path, seconds: buffer.duration });
    } catch (e) {
      if (mine === turn.current) onError(e instanceof DOMException ? "BMO can't play this sound here, but you can still drag it." : e);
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

  const load = useCallback(() => backend.soundPacks().then(setPacks, onError), [onError]);

  useEffect(() => {
    const stop = backend.onPack(({ id, percent }) => setProgress((p) => (id in p ? { ...p, [id]: percent } : p)));
    return () => void stop.then((off) => off());
  }, []);

  const install = useCallback(async (pack: Pack) => {
    const id = pack.id!;
    setProgress((p) => ({ ...p, [id]: 0 }));
    try {
      await backend.installPack(id);
      await load();
      setSelected(pack.title);
    } catch (e) {
      onError(e);
    }
    setProgress(({ [id]: _, ...rest }) => rest);
  }, [load, onError]);

  /** True when it's gone. Part of it can be gone either way, so look again. */
  const remove = useCallback(async (pack: Pack) => {
    const gone = await backend.removePack(pack.title).then(() => true, (e) => { onError(e); return false; });
    await load();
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

  const make = useCallback(async (name: string, paths: string[], look: Look | null) => {
    try {
      const count = await backend.makePack(name, paths, look);
      await load();
      setSelected(name.trim());
      setMaking(null);
      return count;
    } catch (e) {
      onError(e);
    }
  }, [load, onError]);

  const installed = packs?.filter((p) => p.sounds.length) ?? [];
  const current = installed.find((p) => p.title === selected) ?? installed[0] ?? null;
  return { packs, installed, current, progress, making, styling, load, select: setSelected, install, remove, make, style, setMaking, setStyling };
}

export type Sounds = ReturnType<typeof useSounds>;
