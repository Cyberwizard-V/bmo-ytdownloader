import type { Settings } from "./types";

export const SOUNDS: { id: Settings["sound_kind"]; label: string; note: string }[] = [
  { id: "pop", label: "Pop", note: "A round bubble" },
  { id: "game", label: "Game", note: "BMO wins a coin" },
  { id: "chime", label: "Chime", note: "Soft and calm" },
];

/** A finished batch can end many files at once. Popcorn is nice, a machine gun isn't. */
const GAP = 110;
/** Pops this close together belong to one run, and each is a little higher. */
const RUN = 1500;

let context: AudioContext | undefined;
let last = 0;
let step = 0;

/** One note: a pitch that slides from one value to another while it fades. */
function note(out: AudioNode, type: OscillatorType, from: number, to: number, at: number, length: number, loud: number) {
  const oscillator = new OscillatorNode(out.context, { type, frequency: from });
  const gain = new GainNode(out.context, { gain: 0 });
  oscillator.frequency.setValueAtTime(from, at);
  oscillator.frequency.exponentialRampToValueAtTime(to, at + length * 0.6);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(loud, at + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  oscillator.connect(gain).connect(out);
  oscillator.start(at);
  oscillator.stop(at + length + 0.02);
}

/** The sounds are made on the spot, so there are no files to load. */
export function play({ sound_kind, volume }: Pick<Settings, "sound_kind" | "volume">, pitch = 1) {
  context ??= new AudioContext();
  void context.resume();
  // Loudness is felt in proportions, so squaring makes the slider feel even.
  const out = new GainNode(context, { gain: (volume / 100) ** 2 });
  out.connect(context.destination);
  const now = context.currentTime + 0.01;
  if (sound_kind === "pop") {
    note(out, "sine", 260 * pitch, 1150 * pitch, now, 0.12, 0.9);
    note(out, "triangle", 1500 * pitch, 500 * pitch, now, 0.025, 0.35);
  } else if (sound_kind === "game") {
    note(out, "square", 988 * pitch, 988 * pitch, now, 0.09, 0.22);
    note(out, "square", 1319 * pitch, 1319 * pitch, now + 0.08, 0.34, 0.22);
  } else {
    [659, 988, 1319].forEach((f, i) => note(out, "sine", f * pitch, f * pitch, now + i * 0.09, 0.7, 0.35));
  }
  setTimeout(() => out.disconnect(), 1500);
}

/** Something is done. */
export function celebrate(settings: Settings) {
  const now = performance.now();
  if (!settings.sound || !settings.volume || now - last < GAP) return;
  step = now - last < RUN ? Math.min(step + 1, 12) : 0;
  last = now;
  play(settings, 2 ** (step / 12));
}
