/** Short sounds for what you do in BMO. The recordings are in public/ui. */
export type UiSound = "move" | "tap" | "on" | "off" | "insert" | "remove" | "open" | "close" | "error";

const NAMES: UiSound[] = ["move", "tap", "on", "off", "insert", "remove", "open", "close", "error"];
/** You hear these a lot, and a slightly different pitch each time keeps them natural. */
const VARIED = new Set<UiSound>(["move", "tap"]);
/** Something really happened. These may cut off the sound of the click that caused it. */
const RESULT = new Set<UiSound>(["insert", "remove", "error"]);
/** One action makes one sound. */
const GAP = 60;
/** When a whole list fails, once is enough. */
const ERROR_GAP = 1500;
const VOICES = 4;
/** A sound that's still loading by then would come too late to belong to the click. */
const LATE = 300;
/** An open speaker costs power, and BMO can be open all day. */
const IDLE = 10_000;

/** These make their own sound, or shouldn't make one. */
const QUIET = "[data-quiet], .navtabs, .tile-play, .window, .about-face";

type Voice = { source: AudioBufferSourceNode; gain: GainNode };

let on = false;
let loudness = 0;
let context: AudioContext | undefined;
let master: GainNode | undefined;
let loading: Promise<unknown> | undefined;
let idle: ReturnType<typeof setTimeout> | undefined;
let last: { name: UiSound; at: number } | undefined;
let failed = -ERROR_GAP;
const buffers = new Map<UiSound, AudioBuffer>();
const voices = new Set<Voice>();

/** On or off, and how loud from 0 to 100. */
export function setUiSounds(enabled: boolean, volume: number) {
  on = enabled && volume > 0;
  // Loudness is felt in proportions, so squaring makes the slider feel even.
  loudness = (volume / 100) ** 2;
  if (master) master.gain.value = on ? loudness : 0;
}

/** Opens the speaker and loads the sounds. Browsers only allow it after a first click or key. */
function wake() {
  if (!on || !navigator.userActivation.hasBeenActive) return;
  if (!context) {
    context = new AudioContext();
    master = new GainNode(context, { gain: loudness });
    master.connect(context.destination);
  }
  const opened = context;
  loading ??= Promise.all(NAMES.map(async (name) => {
    try {
      const file = await fetch(`/ui/${name}.wav`);
      buffers.set(name, await opened.decodeAudioData(await file.arrayBuffer()));
    } catch {
      // Without its file a sound is just silent.
    }
  }));
  if (context.state === "suspended") void context.resume();
  clearTimeout(idle);
  idle = setTimeout(() => void context?.suspend(), IDLE);
  return context;
}

function cut(voice: Voice) {
  const now = voice.source.context.currentTime;
  // A short fade, because stopping right away clicks.
  voice.gain.gain.setTargetAtTime(0, now, 0.005);
  voice.source.stop(now + 0.03);
  voices.delete(voice);
}

function start(name: UiSound, context: AudioContext) {
  const source = new AudioBufferSourceNode(context, {
    buffer: buffers.get(name),
    playbackRate: VARIED.has(name) ? 0.96 + Math.random() * 0.08 : 1,
  });
  const gain = new GainNode(context);
  const voice = { source, gain };
  source.connect(gain).connect(master!);
  source.onended = () => {
    voices.delete(voice);
    gain.disconnect();
  };
  voices.add(voice);
  if (voices.size > VOICES) cut(voices.values().next().value!);
  source.start();
}

export function playUi(name: UiSound) {
  const context = wake();
  if (!context) return;
  const at = performance.now();
  if (name === "error") {
    const again = at - failed < ERROR_GAP;
    failed = at;
    if (again) return;
  }
  if (last && at - last.at < GAP) {
    if (!RESULT.has(name) || RESULT.has(last.name)) return;
    voices.forEach(cut);
  }
  const mine = (last = { name, at });
  if (buffers.has(name)) return start(name, context);
  void loading?.then(() => {
    if (on && mine === last && buffers.has(name) && performance.now() - at < LATE) start(name, context);
  });
}

/** What pressing or changing this should sound like, if anything. */
function soundOf({ type, target }: Event): UiSound | undefined {
  if (!(target instanceof Element) || target.closest(QUIET)) return;
  if (type === "click") return target.closest("button, a[href]")?.matches(":enabled, a") ? "tap" : undefined;
  if (target instanceof HTMLSelectElement) return "tap";
  if (!(target instanceof HTMLInputElement)) return;
  if (target.type === "checkbox") return target.checked ? "on" : "off";
  if (target.type === "radio") return "tap";
}

/** Gives every button, link, switch and choice its sound. Popups get theirs in App, which knows when they change. Tabs are silent. */
export function listenForUi() {
  const onUse = (e: Event) => {
    // Look now, because a click can disable or remove its own button. Play once React
    // is done with it, so a sound that says more, like a popup opening, goes first.
    const name = soundOf(e);
    const before = last;
    if (name) setTimeout(() => { if (last === before) playUi(name); });
  };
  const listeners = { click: onUse, change: onUse, pointerdown: wake, keydown: wake };
  const names = Object.keys(listeners) as (keyof typeof listeners)[];
  names.forEach((n) => window.addEventListener(n, listeners[n], true));
  return () => {
    names.forEach((n) => window.removeEventListener(n, listeners[n], true));
    clearTimeout(idle);
    void context?.close();
    context = master = undefined;
    voices.clear();
  };
}
