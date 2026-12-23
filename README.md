<p align="center">
  <img src="docs/banner.svg" alt="BMO, a teal game console with a smiling, blinking face" width="100%">
</p>

<p align="center">
  <b>YT Downloader made in Rust.</b><br>
  Give BMO a link, and BMO gives you the video.
</p>

<p align="center">
  <a href="https://github.com/Cyberwizard-V/bmo-ytdownloader/releases/latest"><img src="https://img.shields.io/github/v/release/Cyberwizard-V/bmo-ytdownloader?style=for-the-badge&label=download&labelColor=12372f&color=dd1f4b" alt="Download the latest release"></a>
  <img src="https://img.shields.io/badge/windows-10%20%7C%2011-4fc0ec?style=for-the-badge&labelColor=12372f" alt="Windows 10 and 11">
  <img src="https://img.shields.io/badge/rust-tauri%202-ffd23c?style=for-the-badge&labelColor=12372f" alt="Rust and Tauri 2">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-45c04f?style=for-the-badge&labelColor=12372f" alt="MIT license"></a>
</p>

<p align="center">
  <img src="docs/demo.gif" alt="Pasting a link, choosing a quality and watching the download fill up like liquid" width="736">
</p>

## What BMO can do

- **Videos** in any quality YouTube offers, up to 4K and beyond, with the file size shown before you download
- **Audio only** as MP3, M4A, Opus or WAV
- **Playlists**, where you tick the videos you want
- **Up to three downloads at once**, which you can cancel and resume
- **Tidy saving**: only finished files land in your folder, and nothing is ever overwritten

BMO also has feelings: the eyes follow your mouse, and the face changes when BMO is searching, downloading, done or stuck.

## Get BMO

1. Open the [latest release](https://github.com/Cyberwizard-V/bmo-ytdownloader/releases/latest).
2. Download **BMO-setup.exe** to install it, or **BMO-portable.exe** to run it without installing.
3. On first start, press **Download tools**. BMO fetches yt-dlp, FFmpeg and Deno (about 275 MB) from their official GitHub releases and verifies their checksums.

Windows may say it doesn't recognize the app, because BMO isn't code-signed. If you downloaded it from this page, choose **More info**, then **Run anyway**. You can compare your file with `SHA256SUMS.txt` in the release first.

## The buttons

| On BMO | What it does |
| --- | --- |
| Red circle | Pastes the link from your clipboard. Ctrl+V and dropping a link work too |
| Cartridge slot | Shows where files are saved. Click it to pick another folder |
| Blue triangle | Opens that folder |
| Green circle | Updates the download engine |
| Yellow D-pad | Looks nice |

<table>
  <tr>
    <td><img src="docs/home.png" alt="BMO's start screen with a large smiling face and a link field"></td>
    <td><img src="docs/video.png" alt="A video with its available qualities and file sizes"></td>
  </tr>
  <tr>
    <td><img src="docs/playlist.png" alt="A playlist with checkboxes for picking videos"></td>
    <td><img src="docs/downloading.png" alt="A download in progress, its thumbnail filling with yellow liquid"></td>
  </tr>
</table>

## If something goes wrong

**"YouTube wants proof that this network isn't a bot."** YouTube often shows this to VPN addresses. Turn the VPN off and try again, or wait a while.

**Downloads suddenly stopped working.** YouTube changes often. Press the green button to update the engine. BMO also checks by itself every few days.

**Anything else?** [Open an issue](https://github.com/Cyberwizard-V/bmo-ytdownloader/issues) with the link you used and the message BMO showed.

## Build it yourself

You need [Node.js](https://nodejs.org), [Rust](https://rustup.rs) and Visual Studio's **Desktop development with C++** workload.

```sh
npm install
npm run tauri dev      # run with live reload
npm run tauri build    # app and installer, in src-tauri/target/release
```

To work on just the looks, `npm run dev` opens the interface in a browser with a pretend backend. Add `?setup` to the address to see the first-run screen.

Run the tests with `cargo test --manifest-path src-tauri/Cargo.toml`. If a build fails because a path is too long, move the project to a shorter path.

<details>
<summary><b>Where things live</b></summary>

| Path | What's inside |
| --- | --- |
| `src-tauri/src/engine.rs` | First-run setup and yt-dlp updates |
| `src-tauri/src/info.rs` | Looking up links |
| `src-tauri/src/download.rs` | Queue, progress, cancelling and saving |
| `src-tauri/src/tether.rs` | Makes sure nothing keeps running after BMO closes |
| `src/Bmo.tsx`, `src/Controls.tsx` | BMO's face and buttons |
| `src/styles.css` | The look, with BMO's colors at the top |
| `src/backend.ts` | The only file that talks to Rust |

Pushing a tag such as `v0.1.1` builds and publishes a release. Its notes come from `docs/releases/`.

</details>

## Thanks

BMO stands on [yt-dlp](https://github.com/yt-dlp/yt-dlp), [FFmpeg](https://ffmpeg.org), [Deno](https://deno.com), [Tauri](https://tauri.app), [Motion](https://motion.dev) and the [Fredoka](https://fonts.google.com/specimen/Fredoka) typeface. The video in the screenshots is [Big Buck Bunny](https://peach.blender.org) by the Blender Foundation.

## License

The code is under the [MIT license](LICENSE).

This is an unofficial fan project. BMO and Adventure Time belong to Cartoon Network, which isn't involved, and the MIT license doesn't cover the character. Only download videos you own or have permission to save; YouTube's terms restrict downloading.
