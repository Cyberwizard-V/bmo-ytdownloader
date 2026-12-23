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

export interface DownloadRequest {
  id: string;
  url: string;
  playlist: boolean;
  /** Playlist numbers to download; null means all. */
  items: number[] | null;
  output: Output;
  dir: string;
}

export type State = "queued" | "starting" | "downloading" | "processing" | "done" | "cancelled" | "error";

export interface DownloadUpdate {
  id: string;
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

export interface Item extends DownloadUpdate {
  request: DownloadRequest;
  title: string;
  thumbnail: string | null;
  label: string;
}

export interface EngineProgress {
  name: "yt-dlp" | "ffmpeg" | "deno";
  received: number;
  total: number;
  phase: "downloading" | "unpacking" | "done";
}
