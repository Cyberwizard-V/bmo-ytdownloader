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

export type State = "queued" | "starting" | "downloading" | "processing" | "done" | "cancelled" | "error";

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
