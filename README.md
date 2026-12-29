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
  <img src="docs/demo.gif" alt="Pasting a link, watching the download fill up like liquid, then converting a batch of files to MP3, then choosing a sound pack" width="736">
</p>

## What BMO can do

- **Videos** in any quality YouTube offers, up to 4K and beyond, with the file size shown before you download
- **Audio only** as MP3, M4A, Opus or WAV
- **Playlists**, where you tick the videos you want
- **Quick download**: paste a link and it starts right away with your defaults
- **Several downloads at once**, which you can cancel, resume and give a speed limit
- **Converts files** you already have between MP4, MKV, WebM, MOV, GIF, MP3, M4A, WAV, FLAC, OGG and Opus. Drag in as many as you like
- **Sound packs**: optional sound effects that you drag from BMO into your video editor, plus packs of your own. Choose a pack like a game on an old console, with the arrow keys, the D-pad or your mouse. [See every sound](sounds/README.md)
- **Works with Claude** and other AI agents
- **Updates itself**: when a new release is out, the green button turns yellow and says **New BMO!** Press it to update
- **Tidy saving**: only finished files land in your folder, and nothing is ever overwritten

BMO also has feelings: the eyes follow your mouse, and the face changes when BMO is searching, downloading, done or stuck.

## New in 0.3.3

- **Sound packs.** Four optional packs with 268 sounds, sorted into categories: Technically Funny, Fix It in Post, Skill Issue and the Glorbipack. All of them are free to use in your videos.
- **Drag to your editor.** Click a sound to hear it, then drag it from BMO onto your timeline.
- **Your own packs**, made from sounds on your PC, with an icon and a color you pick.
- **A select screen** for the packs, like choosing a game on an old console.
- **Soft pops and clicks** when you press things. You can turn them off in **Settings**.

[Full release notes](docs/releases/v0.3.3.md)

## Get BMO

1. Open the [latest release](https://github.com/Cyberwizard-V/bmo-ytdownloader/releases/latest).
2. Download **BMO-setup.exe** to install it, or **BMO-portable.exe** to run it without installing.
3. On first start, press **Download tools**. BMO fetches yt-dlp, FFmpeg and Deno (about 275 MB) from their official GitHub releases and verifies their checksums.

> [!NOTE]
> **Windows may warn you.** BMO isn't [code-signed](#code-signing-policy) yet, so Windows doesn't recognize it. If you downloaded it from this page, choose **More info**, then **Run anyway**. You can compare your file with `SHA256SUMS.txt` in the release first.

<p align="center"><img src="docs/installer.png" alt="The installer, with BMO waving and asking to move in" width="736"></p>

## The buttons

| On BMO | What it does |
| --- | --- |
| Red circle | Pastes the link from your clipboard. Ctrl+V and dropping a link work too |
| Cartridge slot | Shows where files from this tab are saved. Click it to pick another folder. On Sounds it opens the folder with your packs |
| Blue triangle | Opens that folder |
| Green circle | Updates BMO and its download engine. It turns yellow when a new BMO is out |
| Yellow D-pad | On Sounds it goes through the packs. Everywhere else it just looks nice |

<table>
  <tr>
    <td><img src="docs/home.png" alt="BMO's start screen with a large smiling face and a link field"></td>
    <td><img src="docs/downloading.png" alt="A download in progress, its thumbnail filling with yellow liquid"></td>
  </tr>
  <tr>
    <td><img src="docs/video.png" alt="A video with its available qualities and file sizes"></td>
    <td><img src="docs/playlist.png" alt="A playlist with checkboxes for picking videos"></td>
  </tr>
</table>

## Convert your own files

Drag videos, music or whole folders onto BMO, from any tab except Sounds, or open the **Converter** and choose files. Pick one format for the whole batch and press **Convert**.

<table>
  <tr>
    <td><img src="docs/convert.png" alt="A list of videos and songs waiting to be converted, with buttons for each format"></td>
    <td><img src="docs/converting.png" alt="Four files turning into MP3 at once, each showing its progress"></td>
  </tr>
</table>

- Results land next to the originals, or in one folder you pick. Originals are never changed or overwritten.
- When the new format can hold the video or sound as it is, BMO copies it, which is instant and loses nothing.
- **Make smaller files** lowers the quality and caps video at 720p, which is handy for sending.
- Turning a song into a video gives it a black picture.

Conversion happens on your PC. Nothing is uploaded.

## Sounds

The **Sounds** tab holds optional sound packs. Go through them with the arrow keys, the D-pad or your mouse, and press **Get** on the ones you like. Click a sound to hear it, and drag it from BMO onto the timeline of your video editor.

<p align="center"><img src="docs/sounds.png" alt="The Sounds tab, with sound packs as game cartridges and the Glorbipack's alien cat in front" width="736"></p>

- **Technically Funny** is for memes, **Fix It in Post** for video editing, **Skill Issue** for games and streams, and the **Glorbipack** is inspired by GlorbiVT's sound picks.
- Every sound in BMO's packs is free to use, also in videos that earn money. We checked every source, and left out what was or looked AI-made. [Where they come from](sounds/README.md)
- **Your own pack** is made from sounds or folders on your PC. Pick an icon and a color for its cartridge.
- Removed packs go to the Recycle Bin, and you can always get BMO's packs again.

## Settings

The **Settings** tab holds the save folder, your default format and quality, quick download, the speed limit and how many downloads run at once. It also has the sound BMO makes when something is done: a pop, a game sound or a chime. The soft pops and clicks when you press things have their own switch, and one volume goes for both. Home starts from those defaults. What you change on Home lasts until you close BMO, except the folder, which is always remembered.

<p align="center"><img src="docs/settings.png" alt="The Settings tab with the save folder, default quality, speed and sound" width="736"></p>

The **About** tab tells you why BMO exists, and has buttons to report a problem or share an idea.

<p align="center"><img src="docs/about.png" alt="The About tab with BMO's face and buttons to report a problem, share an idea or see the code" width="736"></p>

## Let Claude use BMO

BMO has a built-in [MCP](https://modelcontextprotocol.io) server, so an AI agent can look up links, download to a folder it picks, follow the progress and change your download defaults.

1. In BMO, open **Settings** and turn on **Let agents use BMO**.
2. Copy the command shown there and run it once in a terminal. For Claude Code it looks like this:

```sh
claude mcp add --scope user bmo -- "C:\path\to\BMO.exe" mcp
```

3. Start a new Claude session and ask for something like "Download this video as MP3 to D:\Music".

BMO opens by itself when the agent needs it, and its downloads show up in your window with an **Agent** label. Only programs running under your own Windows account, or as an administrator, can connect, nothing is opened to the network, and agents can only save to local drives. If you move `BMO.exe`, run the command again with the new path.

## Updates

BMO looks for new releases by itself. When there is one, the green **Update** button turns yellow and says **New BMO!** Press it, and BMO updates and restarts.

<p align="center"><img src="docs/update.png" alt="BMO offering a new version, with the update button turned yellow" width="736"></p>

## If something goes wrong

**"YouTube wants proof that this network isn't a bot."** YouTube often shows this to VPN addresses. BMO tries another way first, then waits with a countdown and tries again by itself. Turning off a VPN helps most: do that, then press **Try again**.

**Downloads suddenly stopped working.** YouTube changes often. Press the green button to update the engine. BMO also checks by itself every few days.

**Anything else?** Press **Report a problem** in the **About** tab, or the bug button next to a failed download. BMO shows its error log, and you can copy it or open a filled-in [issue](https://github.com/Cyberwizard-V/bmo-ytdownloader/issues) with it.

<p align="center"><img src="docs/report.png" alt="The error log, shown in full before anything is sent" width="736"></p>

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
| `src-tauri/src/convert.rs` | Converting files with FFmpeg |
| `src-tauri/src/sounds.rs` | Getting, making and removing sound packs |
| `src-tauri/src/settings.rs` | The settings file |
| `src-tauri/src/updater.rs` | Updating BMO from GitHub releases |
| `src-tauri/src/youtube.rs` | What to do when YouTube refuses this network |
| `src-tauri/src/problems.rs` | The error log and problem reports |
| `src-tauri/src/agent.rs` | The MCP server for AI agents |
| `src-tauri/src/tether.rs` | Makes sure nothing keeps running after BMO closes |
| `src/Bmo.tsx`, `src/Controls.tsx` | BMO's face and buttons |
| `public/boot.css`, `src/boot.ts` | The wake-up animation |
| `src/SoundsPage.tsx`, `src/PackSelect.tsx` | The Sounds tab and its select screen |
| `sounds/`, `public/ui/` | The sound packs, and the sounds of BMO's buttons |
| `src/styles.css` | The look, with BMO's colors at the top |
| `src/backend.ts` | The only file that talks to Rust |
| `src-tauri/installer/` | The installer's look and words |

Pushing a tag such as `v0.3.3`, or pressing **Run workflow** on the [Release workflow](https://github.com/Cyberwizard-V/bmo-ytdownloader/actions/workflows/release.yml), builds and publishes a release. Its notes come from `docs/releases/`, and so does the changelog behind BMO's **?** button, so every new version needs a file there.

</details>

## Code signing policy

Releases aren't signed yet. Until they are, compare your download with `SHA256SUMS.txt` in the release. Every release is built from this repository by [GitHub Actions](.github/workflows/release.yml), never on someone's own computer.

- **Author, reviewer and approver:** [Cyberwizard-V](https://github.com/Cyberwizard-V)
- **Error log:** BMO notes its last 30 errors on your own PC. Links, file and folder names, addresses and your account name are taken out before anything is written down. Nothing is sent unless you do it yourself, and you see all of it first.
- **Privacy:** BMO collects nothing about you. It contacts the site of the link you give it, and GitHub for its tools, updates and sound packs. You can turn off looking for new versions of BMO in **Settings**. The download engine still checks GitHub for updates every few days.

## Made with AI

BMO is mostly vibecoded: most of the code was written by AI, with a human steering. The code is open, so have a look, and [say so](https://github.com/Cyberwizard-V/bmo-ytdownloader/issues) if you spot something odd.

## Thanks

BMO stands on [yt-dlp](https://github.com/yt-dlp/yt-dlp), [FFmpeg](https://ffmpeg.org), [Deno](https://deno.com), [Tauri](https://tauri.app), [Motion](https://motion.dev) and the [Fredoka](https://fonts.google.com/specimen/Fredoka) typeface. The video in the screenshots is [Big Buck Bunny](https://peach.blender.org) by the Blender Foundation.

## License

The code is under the [MIT license](LICENSE).

This is an unofficial fan project. BMO and Adventure Time belong to Cartoon Network, which isn't involved, and the MIT license doesn't cover the character. Only download videos you own or have permission to save; YouTube's terms restrict downloading.
