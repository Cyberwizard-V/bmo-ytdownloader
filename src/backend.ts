import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { open } from "@tauri-apps/plugin-dialog";
import type { AppUpdate, ConvertRequest, ConvertUpdate, DownloadRequest, DownloadUpdate, EngineProgress, FoundFile, LoadedSettings, Look, Made, MediaInfo, Pack, SessionDownload, Settings } from "./types";

interface WebView2Window {
  chrome: { webview: { postMessageWithAdditionalObjects: (message: unknown, objects: FileList) => void } };
}

/** The pages BMO can open in your browser. */
export type Link = "idea" | "code" | "sounds";

const native = {
  engineReady: () => invoke<boolean>("engine_ready"),
  installEngine: () => invoke<void>("install_engine"),
  updateEngine: (force: boolean) => invoke<string>("update_engine", { force }),
  engineVersion: () => invoke<string | null>("engine_version"),
  /** When YouTube is refusing this network: until when it's best to leave it alone. */
  youtubeWait: () => invoke<number | null>("youtube_wait"),
  youtubeTryNow: () => invoke<void>("youtube_try_now"),
  fetchInfo: (url: string, playlist: boolean) => invoke<MediaInfo>("fetch_info", { url, playlist }),
  startDownload: (request: DownloadRequest) => invoke<void>("start_download", { request }),
  cancelDownload: (id: string) => invoke<void>("cancel_download", { id }),
  discardPartial: (id: string) => invoke<void>("discard_partial", { id }),
  openFile: (path: string) => invoke<void>("open_file", { path }),
  openLink: (link: Link) => invoke<void>("open_link", { link }),
  problemReport: () => invoke<string>("problem_report"),
  /** False when the form only holds part of it; the whole log is on the clipboard then. */
  sendReport: (text: string) => invoke<boolean>("send_report", { text }),
  clearProblems: () => invoke<void>("clear_problems"),
  noteWindowProblem: (detail: string) => invoke<void>("note_window_problem", { detail }),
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
  inspectFiles: (paths: string[]) => invoke<FoundFile[]>("inspect_files", { paths }),
  startConvert: (request: ConvertRequest) => invoke<void>("start_convert", { request }),
  onConvert: (handler: (update: ConvertUpdate) => void) => listen<ConvertUpdate>("convert", (e) => handler(e.payload)),
  /** Pages can't see where dropped files live. WebView2 can, and Rust answers with `onDropped`.
   *  The message must be text: Tauri also listens here, and fails on anything else. */
  handOver: (files: FileList) =>
    (window as unknown as WebView2Window).chrome.webview.postMessageWithAdditionalObjects("dropped", files),
  onDropped: (handler: (paths: string[]) => void) => listen<string[]>("dropped", (e) => handler(e.payload)),
  soundPacks: () => invoke<Pack[]>("sound_packs"),
  installPack: (id: string) => invoke<void>("install_pack", { id }),
  onPack: (handler: (progress: { id: string; percent: number }) => void) =>
    listen<{ id: string; percent: number }>("pack", (e) => handler(e.payload)),
  /** Without a look, an existing pack keeps the one it has. */
  makePack: (name: string, paths: string[], look: Look | null) => invoke<Made>("make_pack", { name, paths, look }),
  stylePack: (title: string, look: Look) => invoke<void>("style_pack", { title, look }),
  /** Opens GitHub to propose a pack for everybody. */
  offerPack: (name: string, look: string) => invoke<void>("offer_pack", { name, look }),
  removePack: (title: string) => invoke<void>("remove_pack", { title }),
  openSounds: () => invoke<void>("open_sounds"),
  readSound: (path: string) => invoke<ArrayBuffer>("read_sound", { path }),
  /** Hands the real file to Windows. Call it while the mouse button is down. */
  dragSound: (path: string) => invoke<void>("drag_sound", { path }),
  pickSounds: () =>
    open({ multiple: true, title: "Choose sounds", filters: [{ name: "Sounds", extensions: ["wav", "mp3", "ogg", "flac", "m4a", "aac", "opus", "aif", "aiff"] }] }),
  pickFiles: () => open({ multiple: true, title: "Choose videos or music" }),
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
