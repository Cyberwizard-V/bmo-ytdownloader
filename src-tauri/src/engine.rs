//! Fetches and updates the three tools BMO drives: yt-dlp, FFmpeg and Deno.

use crate::{command, problems, App};
use futures_util::StreamExt;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    fs::File,
    path::{Path, PathBuf},
    time::{Duration, Instant, SystemTime},
};
use tauri::{AppHandle, Emitter, State};
use tokio::io::AsyncWriteExt;

struct Tool {
    name: &'static str,
    url: &'static str,
    sums: &'static str,
    /// Files the tool provides, looked up by file name inside a zip.
    files: &'static [&'static str],
}

const TOOLS: [Tool; 3] = [
    Tool {
        name: "yt-dlp",
        url: "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe",
        sums: "https://github.com/yt-dlp/yt-dlp/releases/latest/download/SHA2-256SUMS",
        files: &["yt-dlp.exe"],
    },
    Tool {
        name: "ffmpeg",
        url: "https://github.com/yt-dlp/FFmpeg-Builds/releases/latest/download/ffmpeg-master-latest-win64-gpl.zip",
        sums: "https://github.com/yt-dlp/FFmpeg-Builds/releases/latest/download/checksums.sha256",
        files: &["ffmpeg.exe", "ffprobe.exe"],
    },
    Tool {
        name: "deno",
        url: "https://github.com/denoland/deno/releases/latest/download/deno-x86_64-pc-windows-msvc.zip",
        sums: "https://github.com/denoland/deno/releases/latest/download/deno-x86_64-pc-windows-msvc.zip.sha256sum",
        files: &["deno.exe"],
    },
];

const UPDATE_EVERY: Duration = Duration::from_secs(3 * 24 * 60 * 60);

impl Tool {
    fn installed(&self, bin: &Path) -> bool {
        self.files.iter().all(|f| bin.join(f).is_file())
    }
}

#[derive(Clone, Serialize)]
struct Progress {
    name: &'static str,
    received: u64,
    total: u64,
    phase: &'static str,
}

#[tauri::command]
pub fn engine_ready(app: State<'_, App>) -> bool {
    is_ready(&app)
}

pub fn is_ready(app: &App) -> bool {
    TOOLS.iter().all(|t| t.installed(&app.bin))
}

#[tauri::command]
pub async fn install_engine(handle: AppHandle, app: State<'_, App>) -> Result<(), String> {
    let _guard = app.installing.try_lock().map_err(|_| "Setup is already running.")?;
    std::fs::create_dir_all(&app.bin).map_err(|e| format!("Couldn't create the app folder: {e}"))?;
    let client = client()?;
    let [a, b, c] = &TOOLS;
    tokio::try_join!(
        install(&handle, &client, &app.bin, a),
        install(&handle, &client, &app.bin, b),
        install(&handle, &client, &app.bin, c),
    )
    .inspect_err(|e| problems::note("Setting up the tools", e, ""))?;
    Ok(())
}

pub fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("bmo-ytdownloader")
        .connect_timeout(Duration::from_secs(20))
        .read_timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| e.to_string())
}

/// Downloads a file and keeps it only if it matches its published SHA-256 checksum.
pub async fn fetch_verified(
    client: &reqwest::Client,
    name: &str,
    url: &str,
    sums: &str,
    target: &Path,
    report: impl Fn(u64, u64),
) -> Result<(), String> {
    let net = |e: reqwest::Error| {
        format!("Couldn't download {name}. Check your connection and try again. ({})", e.without_url())
    };
    let sums = client.get(sums).send().await.and_then(|r| r.error_for_status()).map_err(net)?;
    let sums = sums.text().await.map_err(net)?;
    let file_name = url.rsplit('/').next().unwrap_or_default();
    let expected = find_checksum(&sums, file_name)
        .ok_or_else(|| format!("No checksum was published for {name}, so it wasn't installed."))?;
    fetch_checked(client, name, url, &expected, target, report).await
}

/// Downloads a file and keeps it only if it has this SHA-256 checksum.
pub async fn fetch_checked(
    client: &reqwest::Client,
    name: &str,
    url: &str,
    expected: &str,
    target: &Path,
    report: impl Fn(u64, u64),
) -> Result<(), String> {
    let net = |e: reqwest::Error| {
        format!("Couldn't download {name}. Check your connection and try again. ({})", e.without_url())
    };
    let response = client.get(url).send().await.and_then(|r| r.error_for_status()).map_err(net)?;
    let total = response.content_length().unwrap_or(0);
    let disk = |e: std::io::Error| format!("Couldn't save {name}: {e}");
    let mut file = tokio::fs::File::create(target).await.map_err(disk)?;
    let mut hasher = Sha256::new();
    let mut received = 0u64;
    let mut last = Instant::now();
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(net)?;
        hasher.update(&chunk);
        file.write_all(&chunk).await.map_err(disk)?;
        received += chunk.len() as u64;
        if last.elapsed() > Duration::from_millis(80) {
            report(received, total);
            last = Instant::now();
        }
    }
    file.flush().await.map_err(disk)?;
    drop(file);

    if format!("{:x}", hasher.finalize()) != expected {
        let _ = std::fs::remove_file(target);
        return Err(format!("The {name} download didn't match its checksum, so it was discarded. Try again."));
    }
    Ok(())
}

async fn install(
    handle: &AppHandle,
    client: &reqwest::Client,
    bin: &Path,
    tool: &'static Tool,
) -> Result<(), String> {
    let report = |received, total, phase| {
        let _ = handle.emit("engine", Progress { name: tool.name, received, total, phase });
    };
    if tool.installed(bin) {
        report(1, 1, "done");
        return Ok(());
    }
    let temp = bin.join(format!("{}.download", tool.name));
    fetch_verified(client, tool.name, tool.url, tool.sums, &temp, |received, total| {
        report(received, total, "downloading")
    })
    .await?;

    report(1, 1, "unpacking");
    let bin: PathBuf = bin.to_owned();
    tokio::task::spawn_blocking(move || unpack(&temp, &bin, tool))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("Couldn't unpack {}: {e}", tool.name))?;
    report(1, 1, "done");
    Ok(())
}

fn unpack(temp: &Path, bin: &Path, tool: &Tool) -> Result<(), String> {
    let err = |e: std::io::Error| e.to_string();
    if !tool.url.ends_with(".zip") {
        return std::fs::rename(temp, bin.join(tool.files[0])).map_err(err);
    }
    let mut zip = zip::ZipArchive::new(File::open(temp).map_err(err)?).map_err(|e| e.to_string())?;
    for wanted in tool.files {
        let entry = zip
            .file_names()
            .filter_map(Result::ok)
            .find(|n| n.rsplit('/').next() == Some(*wanted))
            .map(|n| n.into_owned())
            .ok_or_else(|| format!("{wanted} is missing from the archive"))?;
        let mut source = zip.by_name(&entry).map_err(|e| e.to_string())?;
        // Write under a temporary name so a crash can't leave a half-written tool behind.
        let partial = bin.join(format!("{wanted}.partial"));
        std::io::copy(&mut source, &mut File::create(&partial).map_err(err)?).map_err(err)?;
        std::fs::rename(&partial, bin.join(wanted)).map_err(err)?;
    }
    drop(zip);
    std::fs::remove_file(temp).map_err(err)
}

/// Handles both `hash  file` lists and Deno's PowerShell-style single-hash file.
fn find_checksum(text: &str, file_name: &str) -> Option<String> {
    let hash_in = |line: &str| {
        line.split_whitespace()
            .find(|w| w.len() == 64 && w.bytes().all(|b| b.is_ascii_hexdigit()))
            .map(str::to_ascii_lowercase)
    };
    let listed = text
        .lines()
        .find(|l| l.split_whitespace().last().map(|w| w.trim_start_matches('*')) == Some(file_name))
        .and_then(hash_in);
    listed.or_else(|| {
        let mut all = text.lines().filter_map(hash_in);
        let only = all.next()?;
        all.next().is_none().then_some(only)
    })
}

/// YouTube changes often, so yt-dlp needs regular updates to keep working.
/// Unless forced, this does nothing when an update check ran recently.
#[tauri::command]
pub async fn update_engine(app: State<'_, App>, force: bool) -> Result<String, String> {
    let exe = app.bin.join("yt-dlp.exe");
    let stamp = app.bin.join("last-update-check");
    let recent = std::fs::metadata(&stamp)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| SystemTime::now().duration_since(t).ok())
        .is_some_and(|age| age < UPDATE_EVERY);
    if !exe.is_file() || (recent && !force) {
        return Ok(String::new());
    }
    Ok(if renew(&app).await? {
        "The download engine was updated.".into()
    } else {
        "The download engine is already up to date.".into()
    })
}

/// Lets yt-dlp replace itself. Returns whether there was something newer.
pub async fn renew(app: &App) -> Result<bool, String> {
    let _guard = app
        .engine_use
        .try_write()
        .map_err(|_| "Wait for running downloads to finish, then update.")?;
    let run = command(&app.bin.join("yt-dlp.exe")).args(["--ignore-config", "--update"]).output();
    let output = tokio::time::timeout(Duration::from_secs(120), run)
        .await
        .map_err(|_| "The update took too long. Try again later.")?
        .map_err(|e| format!("Couldn't start yt-dlp: {e}"))?;
    if !output.status.success() {
        let message = "Couldn't update the download engine. Check your connection and try again.";
        problems::note("Updating the download engine", message, &String::from_utf8_lossy(&output.stderr));
        return Err(message.into());
    }
    let _ = std::fs::write(app.bin.join("last-update-check"), "");
    Ok(!String::from_utf8_lossy(&output.stdout).contains("is up to date"))
}

/// yt-dlp's version is a date, which says how fresh it is.
#[tauri::command]
pub async fn engine_version(app: State<'_, App>) -> Result<Option<String>, String> {
    Ok(problems::engine_version(&app).await)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unpacks_only_the_wanted_files() {
        use std::io::Write;
        let bin = std::env::temp_dir().join(format!("bmo-unpack-{}", std::process::id()));
        std::fs::create_dir_all(&bin).unwrap();
        let temp = bin.join("ffmpeg.download");
        let mut zip = zip::ZipWriter::new(File::create(&temp).unwrap());
        for name in ["build/bin/ffmpeg.exe", "build/bin/ffprobe.exe", "../evil.exe"] {
            zip.start_file(name, zip::write::SimpleFileOptions::default()).unwrap();
            zip.write_all(name.repeat(50).as_bytes()).unwrap();
        }
        zip.finish().unwrap();
        unpack(&temp, &bin, &TOOLS[1]).unwrap();
        assert_eq!(std::fs::read_to_string(bin.join("ffmpeg.exe")).unwrap(), "build/bin/ffmpeg.exe".repeat(50));
        assert_eq!(std::fs::read_dir(&bin).unwrap().count(), 2);
        assert!(!bin.with_file_name("evil.exe").exists());
        std::fs::remove_dir_all(bin).unwrap();
    }

    #[test]
    fn reads_both_checksum_formats() {
        let (a, b) = ("a".repeat(64), "B".repeat(64));
        let list = format!("{a}  other.exe\n{b}  yt-dlp.exe\n");
        assert_eq!(find_checksum(&list, "yt-dlp.exe"), Some(b.to_lowercase()));
        assert_eq!(find_checksum(&list, "missing.exe"), None);
        let deno = format!("\r\nAlgorithm : SHA256\r\nHash      : {b}\r\nPath      : C:\\a\\deno.zip\r\n");
        assert_eq!(find_checksum(&deno, "deno.zip"), Some(b.to_lowercase()));
    }
}
