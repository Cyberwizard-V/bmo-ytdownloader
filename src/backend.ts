import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { downloadDir } from "@tauri-apps/api/path";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { readText } from "@tauri-apps/plugin-clipboard-manager";
import { open } from "@tauri-apps/plugin-dialog";
import type { DownloadRequest, DownloadUpdate, EngineProgress, MediaInfo } from "./types";

const native = {
  engineReady: () => invoke<boolean>("engine_ready"),
  installEngine: () => invoke<void>("install_engine"),
  updateEngine: (force: boolean) => invoke<string>("update_engine", { force }),
  fetchInfo: (url: string, playlist: boolean) => invoke<MediaInfo>("fetch_info", { url, playlist }),
  startDownload: (request: DownloadRequest) => invoke<void>("start_download", { request }),
  cancelDownload: (id: string) => invoke<void>("cancel_download", { id }),
  discardPartial: (id: string) => invoke<void>("discard_partial", { id }),
  openFile: (path: string) => invoke<void>("open_file", { path }),
  showInFolder: (path: string) => invoke<void>("show_in_folder", { path }),
  onDownload: (handler: (update: DownloadUpdate) => void) =>
    listen<DownloadUpdate>("download", (e) => handler(e.payload)),
  onEngine: (handler: (progress: EngineProgress) => void) =>
    listen<EngineProgress>("engine", (e) => handler(e.payload)),
  defaultDir: () => downloadDir(),
  pickDir: (current: string) => open({ directory: true, defaultPath: current || undefined }),
  readClipboard: () => readText(),
  minimize: () => getCurrentWindow().minimize(),
  toggleMaximize: () => getCurrentWindow().toggleMaximize(),
  close: () => getCurrentWindow().close(),
  quit: () => getCurrentWindow().destroy(),
  /** The handler returns true to keep the window open. */
  onClose: (handler: () => boolean) =>
    getCurrentWindow().onCloseRequested((e) => {
      if (handler()) e.preventDefault();
    }),
};

export type Backend = typeof native;

// Any non-production build opened in a plain browser gets a fake backend for working on the UI.
export const backend: Backend =
  import.meta.env.MODE !== "production" && !isTauri() ? (await import("./mock")).mock : native;
