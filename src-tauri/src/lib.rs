mod agent;
mod convert;
mod download;
mod engine;
mod info;
mod moving;
mod problems;
mod settings;
mod sounds;
mod tether;
mod updater;
mod youtube;

pub use agent::bridge;

use std::{collections::HashMap, path::{Path, PathBuf}, sync::{Arc, Mutex}};
use tauri::Manager;
use tauri_plugin_opener::OpenerExt;
use tokio::{process::Command, sync::{Mutex as AsyncMutex, RwLock}};

/// How yt-dlp ranks streams of equal resolution. H.264 + AAC wins because it plays
/// everywhere. Lookups and downloads must share this so quoted sizes are honest.
const STREAM_ORDER: &str = "fps,vcodec:h264,acodec:m4a";

pub struct App {
    /// Where yt-dlp, FFmpeg and Deno live.
    bin: PathBuf,
    /// Unfinished downloads, one folder per job.
    partial: PathBuf,
    jobs: Mutex<HashMap<String, Arc<download::Job>>>,
    /// Everything downloaded since the app started, newest last.
    history: Mutex<Vec<download::Entry>>,
    slots: download::Slots,
    convert_slots: download::Slots,
    settings: Mutex<settings::Settings>,
    settings_file: PathBuf,
    installing: AsyncMutex<()>,
    youtube: youtube::YouTube,
    /// Held while a sound pack is being installed.
    packing: AsyncMutex<()>,
    /// Read-held while yt-dlp runs, write-held while it replaces itself.
    engine_use: RwLock<()>,
}

/// A child process that never flashes a console window.
fn command(program: &Path) -> Command {
    let mut command = Command::new(program);
    command.stdin(std::process::Stdio::null());
    #[cfg(windows)]
    command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    command
}

/// Windows' own copy of one of its tools. By name alone, a program of the same name
/// sitting next to BMO, say in the Downloads folder, would run instead.
fn system_tool(name: &str) -> PathBuf {
    use std::os::windows::ffi::OsStringExt;
    let mut buffer = [0u16; 260];
    let length = unsafe {
        windows_sys::Win32::System::SystemInformation::GetSystemDirectoryW(buffer.as_mut_ptr(), buffer.len() as u32)
    } as usize;
    let folder = match length {
        1..=260 => PathBuf::from(std::ffi::OsString::from_wide(&buffer[..length])),
        _ => PathBuf::from(r"C:\Windows\System32"),
    };
    folder.join(name)
}

impl App {
    fn settings(&self) -> settings::Settings {
        self.settings.lock().unwrap().clone()
    }

    fn ytdlp(&self) -> Command {
        let mut runtime = std::ffi::OsString::from("deno:");
        runtime.push(self.bin.join("deno.exe"));
        let mut command = command(&self.bin.join("yt-dlp.exe"));
        command
            .args(["--ignore-config", "--encoding", "utf-8", "--color", "never", "--socket-timeout", "20"])
            .arg("--ffmpeg-location")
            .arg(&self.bin)
            .arg("--js-runtimes")
            .arg(runtime);
        command
    }
}

fn check_url(url: &str) -> Result<(), String> {
    let lower = url.to_ascii_lowercase();
    let valid = lower.starts_with("https://") || lower.starts_with("http://");
    if valid && !url.contains(char::is_whitespace) { Ok(()) } else { Err("That doesn't look like a link.".into()) }
}

/// Turns yt-dlp's technical errors into something a person can act on.
fn friendly_error(raw: &str) -> String {
    const KNOWN: [(&str, &str); 11] = [
        ("private video", "This video is private."),
        ("confirm your age", "This video is age-restricted and needs a signed-in account."),
        ("not a bot", "YouTube wants proof that this network isn't a bot. If you use a VPN, turn it off, or try again later."),
        ("members-only", "This video is for channel members only."),
        ("join this channel", "This video is for channel members only."),
        ("not available in your country", "This video isn't available in your country."),
        ("video unavailable", "This video is unavailable."),
        ("unsupported url", "There's no video at this link."),
        ("http error 429", "YouTube is limiting requests. Wait a few minutes and try again."),
        ("getaddrinfo", "Can't reach the internet. Check your connection and try again."),
        ("no space left", "Your disk is full."),
    ];
    let lower = raw.to_lowercase();
    if let Some((_, message)) = KNOWN.iter().find(|(needle, _)| lower.contains(needle)) {
        return (*message).into();
    }
    let line = raw.lines().rev().find(|l| l.starts_with("ERROR:")).unwrap_or(raw).trim_start_matches("ERROR:").trim();
    // yt-dlp appends bug-report instructions that mean nothing in this app.
    let line = line.split("; please report this issue").next().unwrap_or(line);
    if line.is_empty() { "Something went wrong. Try again.".into() } else { line.chars().take(240).collect() }
}

#[tauri::command]
fn open_file(handle: tauri::AppHandle, path: PathBuf) -> Result<(), String> {
    if !path.exists() {
        return Err("That file was moved or deleted.".into());
    }
    handle.opener().open_path(path.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}

const REPO: &str = "https://github.com/Cyberwizard-V/bmo-ytdownloader";

/// The questions in the issue that proposes a public sound pack.
/// No hidden comments: people type inside them, and then GitHub hides their answer.
const PACK_ISSUE: &str = "\
**Name of the pack**
{name}

**Icon and color** (for example ghost, purple)
{look}

**What is it for?** (for example memes, horror games or cooking videos)


**Download link** (your pack is in Music > BMO sounds: right-click its folder, choose Compress to ZIP file, \
put it on Google Drive or Dropbox and paste the link here)


**Who made the sounds, and may BMO share them?** (your own recordings are perfect; for others, link to the page \
that says they're free to share. Clips from games, shows and songs can't be added)


";

/// Only these pages can be opened, whatever the window asks for.
#[tauri::command]
fn open_link(handle: tauri::AppHandle, link: &str) -> Result<(), String> {
    let repo = REPO;
    let url = match link {
        "idea" => format!("{repo}/issues/new?title=Idea%3A%20"),
        "code" => repo.into(),
        "sounds" => format!("{repo}/blob/main/sounds/README.md"),
        _ => return Err("BMO doesn't know that page.".into()),
    };
    handle.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

/// Opens the issue that proposes a pack for everybody, with what BMO already knows filled in.
#[tauri::command]
fn offer_pack(handle: tauri::AppHandle, name: &str, look: &str) -> Result<(), String> {
    handle.opener().open_url(pack_issue(name, look)?, None::<&str>).map_err(|e| e.to_string())
}

fn pack_issue(name: &str, look: &str) -> Result<String, String> {
    let short = |text: &str| text.chars().filter(|c| !c.is_control()).take(60).collect::<String>();
    let (name, look) = (short(name), short(look));
    // As code, or a name like "@someone" would send that person a message.
    let code = |text: &str| if text.is_empty() { String::new() } else { format!("`{}`", text.replace('`', "'")) };
    let body = PACK_ISSUE.replace("{look}", &code(&look)).replace("{name}", &code(&name));
    let fields = [("title", format!("Sound pack: {name}")), ("body", body)];
    tauri::Url::parse_with_params(&format!("{REPO}/issues/new"), fields).map(Into::into).map_err(|e| e.to_string())
}

#[tauri::command]
fn show_in_folder(handle: tauri::AppHandle, path: PathBuf) -> Result<(), String> {
    if !path.exists() {
        return Err("That file was moved or deleted.".into());
    }
    handle.opener().reveal_item_in_dir(path).map_err(|e| e.to_string())
}

pub fn run() {
    let context = tauri::generate_context!();
    moving::move_in(&context.config().identifier);
    tauri::Builder::default()
        // Must be registered first: a second launch just focuses the running window.
        .plugin(tauri_plugin_single_instance::init(|handle, _, _| {
            if let Some(window) = handle.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let data = app.path().app_local_data_dir()?;
            let _ = std::fs::create_dir_all(&data);
            problems::open(data.join("problems.json"));
            let partial = data.join("partial");
            // Jobs don't survive a restart, so neither should their leftovers.
            let _ = std::fs::remove_dir_all(&partial);
            let settings_file = data.join("settings.json");
            let downloads = app.path().download_dir().unwrap_or_default();
            app.manage(App {
                settings: Mutex::new(settings::Settings::load(&settings_file, downloads)),
                settings_file,
                history: Mutex::default(),
                bin: data.join("bin"),
                partial,
                jobs: Mutex::default(),
                slots: download::Slots::default(),
                convert_slots: download::Slots::default(),
                installing: AsyncMutex::default(),
                youtube: youtube::YouTube::default(),
                packing: AsyncMutex::default(),
                engine_use: RwLock::default(),
            });
            updater::clean_up();
            if let Some(window) = app.get_webview_window("main") {
                convert::listen_for_drops(&window);
            }
            tauri::async_runtime::spawn(agent::serve(app.handle().clone()));
            // Opened for an agent: stay out of the way.
            if std::env::args().any(|a| a == "--background") {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.minimize();
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            engine::engine_ready,
            engine::install_engine,
            engine::update_engine,
            engine::engine_version,
            youtube::youtube_wait,
            youtube::youtube_try_now,
            info::fetch_info,
            download::start_download,
            download::cancel_download,
            download::discard_partial,
            download::session_downloads,
            sounds::sound_packs,
            sounds::install_pack,
            sounds::make_pack,
            sounds::remove_pack,
            sounds::style_pack,
            offer_pack,
            sounds::open_sounds,
            sounds::read_sound,
            sounds::drag_sound,
            convert::inspect_files,
            convert::start_convert,
            settings::get_settings,
            settings::save_settings,
            updater::check_app_update,
            updater::install_app_update,
            problems::problem_report,
            problems::send_report,
            problems::clear_problems,
            problems::note_window_problem,
            open_file,
            open_link,
            show_in_folder,
        ])
        .run(context)
        .expect("failed to start BMO");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn explains_errors() {
        assert_eq!(friendly_error("ERROR: [youtube] x: Private video. Sign in"), "This video is private.");
        assert_eq!(friendly_error("WARNING: a\nERROR: Odd thing; please report this issue on ..."), "Odd thing");
        assert_eq!(friendly_error(""), "Something went wrong. Try again.");
    }

    #[test]
    fn asks_for_everything_a_pack_needs() {
        let url = pack_issue("My & pack", "Ghost, purple").unwrap();
        assert!(url.starts_with("https://github.com/Cyberwizard-V/bmo-ytdownloader/issues/new?title=Sound+pack") && url.len() < 2000, "{url}");
        let body = tauri::Url::parse(&url).unwrap().query_pairs().find(|(k, _)| k == "body").unwrap().1.into_owned();
        for question in ["Name of the pack**\n`My & pack`\n", "`Ghost, purple`\n", "What is it for?", "Download link", "may BMO share them?"] {
            assert!(body.contains(question), "{question}");
        }
    }

    #[test]
    fn finds_windows_own_tools() {
        for name in ["cmd.exe", "reg.exe", "taskkill.exe"] {
            let tool = system_tool(name);
            assert!(tool.is_absolute() && tool.is_file(), "{}", tool.display());
        }
    }

    #[test]
    fn rejects_non_links() {
        assert!(check_url("https://youtu.be/abc").is_ok());
        assert!(check_url("--exec calc").is_err());
        assert!(check_url("file:///c:/x").is_err());
    }
}
