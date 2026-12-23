import type { AudioFormat, Output, Settings } from "./types";

/** The part of the settings that can be changed for the moment on the home screen. */
export type Choice = Pick<Settings, "quick" | "kind" | "res" | "audio" | "speed_limit">;

export const choiceOf = ({ quick, kind, res, audio, speed_limit }: Settings): Choice => ({ quick, kind, res, audio, speed_limit });

export const QUALITIES: { res: number | null; label: string }[] = [
  { res: null, label: "Best" },
  { res: 2160, label: "2160p" },
  { res: 1440, label: "1440p" },
  { res: 1080, label: "1080p" },
  { res: 720, label: "720p" },
  { res: 480, label: "480p" },
];

export const AUDIO: { id: AudioFormat; label: string; note: string }[] = [
  { id: "mp3", label: "MP3", note: "Plays anywhere" },
  { id: "m4a", label: "M4A", note: "Apple devices" },
  { id: "opus", label: "Opus", note: "Original sound" },
  { id: "wav", label: "WAV", note: "For editing" },
];

const SPEEDS = [0, 1, 2, 5, 10, 20, 50];
/** Includes the current value even if an agent picked an unusual one. */
export const speedOptions = (current: number) => [...new Set([...SPEEDS, current])].sort((a, b) => a - b);
export const speedLabel = (speed: number) => (speed ? `${speed} MB/s` : "Full speed");

export const outputOf = (c: Pick<Choice, "kind" | "res" | "audio">): Output =>
  c.kind === "audio" ? { kind: "audio", format: c.audio } : { kind: "video", res: c.res };

export const outputLabel = (o: Output) =>
  o.kind === "audio" ? AUDIO.find((a) => a.id === o.format)!.label : o.res === null ? "Best quality" : `${o.res}p`;
