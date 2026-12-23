import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { open } from "@tauri-apps/plugin-dialog";
import type { AppUpdate, DownloadRequest, DownloadUpdate, EngineProgress, LoadedSettings, MediaInfo, SessionDownload, Settings } from "./types";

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
  getSettings: () => invoke<LoadedSettings>("get_settings"),
  saveSettings: (settings: Settings) => invoke<void>("save_settings", { settings }),
  onSettings: (handler: (settings: Settings) => void) => listen<Settings>("settings", (e) => handler(e.payload)),
  sessionDownloads: () => invoke<SessionDownload[]>("session_downloads"),
  onAdded: (handler: (added: SessionDownload) => void) => listen<SessionDownload>("added", (e) => handler(e.payload)),
  checkAppUpdate: () => invoke<AppUpdate | null>("check_app_update"),
  installAppUpdate: (version: string) => invoke<void>("install_app_update", { version }),
  onAppUpdate: (handler: (percent: number) => void) => listen<number>("app-update", (e) => handler(e.payload)),
  copy: (text: string) => writeText(text),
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
