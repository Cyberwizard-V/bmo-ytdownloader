export type AudioFormat = "mp3" | "m4a" | "opus" | "wav";

export type Output = { kind: "video"; res: number | null } | { kind: "audio"; format: AudioFormat };

export interface Quality {
  res: number;
  label: string;
  fps: number;
  size: number | null;
}

export interface Entry {
  title: string;
  duration: number | null;
  thumbnail: string | null;
  available: boolean;
}

export interface MediaInfo {
  title: string;
  channel: string | null;
  thumbnail: string | null;
  duration: number | null;
  live: boolean;
  /** Set when the link is a playlist. */
  entries: Entry[] | null;
  qualities: Quality[];
  audio_size: number | null;
}

export interface Settings {
  dir: string;
  kind: "video" | "audio";
  /** Highest quality to pick; null means the best available. */
  res: number | null;
  audio: AudioFormat;
  quick: boolean;
  /** Megabytes per second for each download; 0 is unlimited. */
  speed_limit: number;
  parallel: number;
  playlist_folder: boolean;
  check_updates: boolean;
  boot_animation: boolean;
  agents: boolean;
  /** Dress up on the days of Christmas. */
  christmas: boolean;
  /** Play something when a download or conversion is done. */
  sound: boolean;
  sound_kind: "pop" | "game" | "chime";
  /** Soft pops and clicks for what you press. */
  ui_sounds: boolean;
  /** 0 to 100. */
  volume: number;
}

export interface LoadedSettings {
  settings: Settings;
  saved: boolean;
  version: string;
  exe: string;
}

export interface AppUpdate {
  version: string;
  notes: string;
}

export interface DownloadRequest {
  id: string;
  url: string;
  playlist: boolean;
  /** Playlist numbers to download; null means all. */
  items: number[] | null;
  output: Output;
  dir: string;
  speed_limit: number;
  label: string;
  title: string | null;
  thumbnail: string | null;
}

export type State = "queued" | "waiting" | "starting" | "downloading" | "processing" | "done" | "cancelled" | "error";

export interface DownloadUpdate {
  id: string;
  /** Null until known; quick and agent downloads learn it on the way. */
  title: string | null;
  thumbnail: string | null;
  state: State;
  percent: number;
  speed: number | null;
  eta: number | null;
  item: number | null;
  items: number | null;
  path: string | null;
  size: number | null;
  skipped: number;
  error: string | null;
  /** While waiting for YouTube: when it goes on by itself. */
  resumes: number | null;
}

/** A download as the backend remembers it. */
export interface SessionDownload {
  request: DownloadRequest;
  update: DownloadUpdate;
}

export interface Item extends DownloadUpdate {
  request: DownloadRequest;
  label: string;
}

export interface EngineProgress {
  name: "yt-dlp" | "ffmpeg" | "deno";
  received: number;
  total: number;
  phase: "downloading" | "unpacking" | "done";
}

export type ConvertFormat = "mp4" | "mkv" | "webm" | "mov" | "gif" | "mp3" | "m4a" | "wav" | "flac" | "ogg" | "opus";

export interface FoundFile {
  path: string;
  name: string;
  size: number;
  duration: number | null;
  video: boolean;
  audio: boolean;
  error: string | null;
}

export interface ConvertRequest {
  id: string;
  source: string;
  format: ConvertFormat;
  small: boolean;
  /** Null saves next to the original. */
  dir: string | null;
}

export type ConvertState = "queued" | "converting" | "done" | "cancelled" | "error";

export interface ConvertUpdate {
  id: string;
  state: ConvertState;
  /** Null when the length of the file isn't known. */
  percent: number | null;
  eta: number | null;
  path: string | null;
  size: number | null;
  error: string | null;
}

export interface Sound {
  path: string;
  name: string;
  category: string;
  /** Only known for WAV files, like everything in BMO's own packs. */
  seconds: number | null;
  /** How loud it is along the way, from 0 to 255. Empty when unknown. */
  shape: number[];
}

/** An icon and a color from `looks.ts`. */
/** What came of making a pack. The title can differ from what was typed. */
export interface Made { title: string; count: number; skipped: number }
export interface Look {
  icon: string;
  color: string;
}

export interface Pack {
  /** Null for packs you made yourself. */
  id: string | null;
  title: string;
  /** What it's for, because the title is a joke. */
  kind: string;
  /** What's in it. */
  about: string;
  count: number;
  bytes: number;
  look: Look | null;
  /** Empty when it isn't installed. */
  sounds: Sound[];
}
