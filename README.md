# bmo-ytdownloader

YT Downloader made in Rust, themed as BMO. A fan project, not affiliated with Cartoon Network. Tauri 2 (Rust) drives [yt-dlp](https://github.com/yt-dlp/yt-dlp), FFmpeg and Deno; the UI is React with Motion.

Only download videos you own or have permission to save. YouTube's terms restrict downloading.

## Run and build

Needs Node, Rust, and Visual Studio's "Desktop development with C++" workload.

    npm install
    npm run tauri dev      # run with live reload
    npm run tauri build    # app and installer, in src-tauri/target/release
    npm run dev            # UI only, in a browser, with a fake backend (add ?setup for the first-run screen)
    cargo test --manifest-path src-tauri/Cargo.toml

If the build fails with "path too long", move the project to a shorter path or set `CARGO_TARGET_DIR`.

## Layout

- `src-tauri/src/engine.rs`: first-run setup and yt-dlp updates
- `src-tauri/src/info.rs`: link lookup
- `src-tauri/src/download.rs`: queue, progress, cancel, saving files
- `src/Bmo.tsx`, `src/Controls.tsx`: BMO's face and body; colours are at the top of `src/styles.css`
- `src/PlaylistPicker.tsx`: choosing videos from a playlist
- `src/`: the rest of the UI; `src/backend.ts` is the only file that talks to Rust

The tools live in `%LOCALAPPDATA%\app.siphon.desktop\bin`.
