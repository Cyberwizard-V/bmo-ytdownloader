//! Runs downloads. Each job works in its own private folder and only finished
//! files are moved to the user's folder, so it never fills up with leftovers.

use crate::{tether::tether, check_url, friendly_error, App, STREAM_ORDER};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    path::{Path, PathBuf},
    process::Stdio,
    sync::Arc,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::{
    io::{AsyncBufReadExt, AsyncRead, BufReader},
    sync::{mpsc, Notify},
};

#[derive(Default)]
pub struct Job {
    cancel: Notify,
}

#[derive(Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AudioFormat {
    Mp3,
    M4a,
    Opus,
    Wav,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Output {
    /// `res` is the shorter side in pixels; none means the best available.
    Video { res: Option<u32> },
    Audio { format: AudioFormat },
}

#[derive(Deserialize)]
pub struct Request {
    id: String,
    url: String,
    playlist: bool,
    /// Playlist numbers to download, starting at 1; none means all of them.
    items: Option<Vec<u32>>,
    output: Output,
    dir: PathBuf,
}

#[derive(Clone, Default, PartialEq, Serialize)]
struct Update {
    id: String,
    state: &'static str,
    percent: f64,
    speed: Option<f64>,
    eta: Option<f64>,
    item: Option<u64>,
    items: Option<u64>,
    path: Option<PathBuf>,
    size: Option<u64>,
    skipped: usize,
    error: Option<String>,
}

const PROGRESS: &str = "@@P";
const PROCESSING: &str = "@@X";
const FILE: &str = "@@F";

fn job_dir(app: &App, id: &str) -> Result<PathBuf, String> {
    // The id becomes a folder name that is later deleted, so it must be a plain one.
    let plain = !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-');
    if plain { Ok(app.partial.join(id)) } else { Err("Invalid download id.".into()) }
}

#[tauri::command]
pub fn start_download(handle: AppHandle, app: State<'_, App>, request: Request) -> Result<(), String> {
    check_url(&request.url)?;
    let work = job_dir(&app, &request.id)?;
    if !request.dir.is_absolute() {
        return Err("Choose a folder to save to.".into());
    }
    if request.items.as_ref().is_some_and(|items| items.is_empty() || items.contains(&0)) {
        return Err("Pick at least one video.".into());
    }
    let job = Arc::new(Job::default());
    {
        let mut jobs = app.jobs.lock().unwrap();
        if jobs.contains_key(&request.id) {
            return Err("This download is already running.".into());
        }
        jobs.insert(request.id.clone(), job.clone());
    }
    tauri::async_runtime::spawn(async move {
        let app = handle.state::<App>();
        let mut update = Update { id: request.id.clone(), state: "queued", ..Default::default() };
        emit(&handle, &update);

        let result = run(&handle, &app, &request, &job, &work, &mut update).await;
        update.speed = None;
        update.eta = None;
        match result {
            Ok(true) => {
                update.state = "done";
                update.percent = 100.0;
                let _ = tokio::fs::remove_dir_all(&work).await;
            }
            Ok(false) => update.state = "cancelled",
            Err(message) => {
                update.state = "error";
                update.error = Some(message);
            }
        }
        // Free the id first, so a retry clicked right after this event is accepted.
        app.jobs.lock().unwrap().remove(&request.id);
        emit(&handle, &update);
    });
    Ok(())
}

#[tauri::command]
pub fn cancel_download(app: State<'_, App>, id: String) {
    if let Some(job) = app.jobs.lock().unwrap().get(&id) {
        job.cancel.notify_one();
    }
}

/// Drops the resumable leftovers of a cancelled or failed download.
#[tauri::command]
pub async fn discard_partial(app: State<'_, App>, id: String) -> Result<(), String> {
    let dir = job_dir(&app, &id)?;
    if !app.jobs.lock().unwrap().contains_key(&id) {
        let _ = tokio::fs::remove_dir_all(dir).await;
    }
    Ok(())
}

/// yt-dlp.exe runs its real work in child processes, so the whole tree has to go.
fn kill_tree(pid: u32) -> std::process::Command {
    let mut command = std::process::Command::new("taskkill");
    command.args(["/F", "/T", "/PID", &pid.to_string()]).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0800_0000);
    command
}

fn emit(handle: &AppHandle, update: &Update) {
    let _ = handle.emit("download", update);
}

/// Returns `Ok(false)` when the user cancelled.
async fn run(
    handle: &AppHandle,
    app: &App,
    request: &Request,
    job: &Job,
    work: &Path,
    update: &mut Update,
) -> Result<bool, String> {
    let _slot = tokio::select! {
        slot = app.slots.acquire() => slot.map_err(|e| e.to_string())?,
        _ = job.cancel.notified() => return Ok(false),
    };
    let _engine = app.engine_use.read().await;
    update.state = "starting";
    emit(handle, update);

    tokio::fs::create_dir_all(work).await.map_err(|e| format!("Couldn't create a working folder: {e}"))?;
    let archive = work.join("archive.txt");
    let mut command = app.ytdlp();
    command.args(arguments(&request.output, request.playlist)).arg("--paths").arg(work);
    if request.playlist {
        command.arg("--download-archive").arg(&archive);
        if let Some(items) = &request.items {
            command.arg("--playlist-items").arg(ranges(items));
        }
    }
    let mut child = command
        .args(["--", &request.url])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| format!("Couldn't start the download engine: {e}"))?;
    tether(&child);
    let pid = child.id();

    let (sender, mut lines) = mpsc::unbounded_channel();
    tokio::spawn(forward(child.stdout.take(), sender.clone()));
    tokio::spawn(forward(child.stderr.take(), sender));

    let mut errors = Vec::new();
    let mut saved = 0usize;
    let mut last = Instant::now() - Duration::from_secs(1);
    loop {
        let line = tokio::select! {
            line = lines.recv() => line,
            _ = job.cancel.notified() => {
                if let Some(pid) = pid {
                    let _ = tokio::task::spawn_blocking(move || kill_tree(pid).status()).await;
                }
                let _ = child.wait().await;
                return Ok(false);
            }
        };
        let Some(line) = line else { break };

        if let Some(json) = line.strip_prefix(PROGRESS) {
            let Ok(json) = serde_json::from_str(json) else { continue };
            apply_progress(update, &json, &request.output);
            if last.elapsed() > Duration::from_millis(100) {
                emit(handle, update);
                last = Instant::now();
            }
        } else if line.starts_with(PROCESSING) {
            if update.state != "processing" {
                update.state = "processing";
                update.speed = None;
                update.eta = None;
                emit(handle, update);
            }
        } else if let Some(json) = line.strip_prefix(FILE) {
            let Ok(source) = serde_json::from_str::<PathBuf>(json) else { continue };
            let (work, dir) = (work.to_owned(), request.dir.clone());
            let moved = tokio::task::spawn_blocking(move || deliver(&source, &work, &dir))
                .await
                .map_err(|e| e.to_string())?;
            match moved {
                Ok(path) => {
                    saved += 1;
                    let size = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
                    update.size = Some(update.size.unwrap_or(0) + size);
                    // For a playlist, point at its folder rather than one of its files.
                    update.path = if request.playlist { path.parent().map(Path::to_owned) } else { Some(path) };
                }
                Err(e) => {
                    let _ = std::fs::remove_file(&archive);
                    errors.push(format!("Couldn't save to that folder: {e}"));
                }
            }
        } else if line.starts_with("ERROR:") {
            errors.push(line);
        }
    }
    let status = child.wait().await.map_err(|e| e.to_string())?;

    update.skipped = errors.len();
    if saved > 0 || (request.playlist && status.success() && errors.is_empty()) {
        Ok(true)
    } else {
        Err(friendly_error(errors.last().map_or("", String::as_str)))
    }
}

async fn forward(source: Option<impl AsyncRead + Unpin>, sender: mpsc::UnboundedSender<String>) {
    let Some(source) = source else { return };
    let mut reader = BufReader::new(source);
    let mut buffer = Vec::new();
    while matches!(reader.read_until(b'\n', &mut buffer).await, Ok(n) if n > 0) {
        let _ = sender.send(String::from_utf8_lossy(&buffer).trim().to_owned());
        buffer.clear();
    }
}

/// Writes 1,2,3,7 as "1-3,7", which keeps huge selections within Windows' command limit.
fn ranges(items: &[u32]) -> String {
    let mut items = items.to_vec();
    items.sort_unstable();
    items.dedup();
    items
        .chunk_by(|a, b| a + 1 == *b)
        .map(|run| match run {
            [one] => one.to_string(),
            _ => format!("{}-{}", run[0], run[run.len() - 1]),
        })
        .collect::<Vec<_>>()
        .join(",")
}

fn arguments(output: &Output, playlist: bool) -> Vec<String> {
    let mut args: Vec<String> = [
        "--newline",
        "--progress",
        "--no-simulate",
        "--no-mtime",
        "--windows-filenames",
        "--embed-metadata",
        "--concurrent-fragments",
        "4",
        "--progress-template",
        "download:@@P{\"p\":%(progress.{downloaded_bytes,total_bytes,total_bytes_estimate,speed,eta})j,\
         \"i\":%(info.{vcodec,acodec,playlist_autonumber,n_entries})j}",
        "--progress-template",
        "postprocess:@@X",
        "--print",
        "after_move:@@F%(filepath)j",
    ]
    .map(String::from)
    .into();

    let mut add = |items: &[&str]| args.extend(items.iter().map(|s| s.to_string()));
    if playlist {
        add(&["--yes-playlist", "--ignore-errors", "--output"]);
        add(&["%(playlist_title,playlist_id)s/%(playlist_index)03d - %(title).140B.%(ext)s"]);
    } else {
        add(&["--no-playlist", "--output", "%(title).150B.%(ext)s"]);
    }
    match output {
        Output::Video { res } => {
            let limit = res.map_or("res".into(), |r| format!("res:{r}"));
            let sort = format!("{limit},{STREAM_ORDER}");
            add(&["--format", "bv*+ba/b", "--format-sort", &sort, "--merge-output-format", "mp4", "--remux-video", "mp4"]);
        }
        Output::Audio { format } => {
            let name = match format {
                AudioFormat::Mp3 => "mp3",
                AudioFormat::M4a => "m4a",
                AudioFormat::Opus => "opus",
                AudioFormat::Wav => "wav",
            };
            add(&["--format", "ba/b", "--extract-audio", "--audio-format", name, "--audio-quality", "0"]);
            if *format == AudioFormat::M4a {
                add(&["--format-sort", "acodec:m4a"]);
            }
            if *format != AudioFormat::Wav {
                add(&["--embed-thumbnail", "--convert-thumbnails", "jpg"]);
            }
        }
    }
    args
}

fn apply_progress(update: &mut Update, json: &Value, output: &Output) {
    let (p, i) = (&json["p"], &json["i"]);
    update.state = "downloading";
    update.speed = p["speed"].as_f64();
    update.eta = p["eta"].as_f64();
    let total = p["total_bytes"].as_f64().or_else(|| p["total_bytes_estimate"].as_f64());
    let done = p["downloaded_bytes"].as_f64().unwrap_or(0.0);
    let mut fraction = total.filter(|t| *t > 0.0).map_or(0.0, |t| (done / t).clamp(0.0, 1.0));

    // Video and sound usually arrive as two files; show them as one continuous climb.
    if matches!(output, Output::Video { .. }) {
        let has = |key: &str| i[key].as_str().is_some_and(|c| c != "none");
        match (has("vcodec"), has("acodec")) {
            (true, false) => fraction *= 0.9,
            (false, true) => fraction = 0.9 + fraction * 0.1,
            _ => {}
        }
    }
    if let (Some(item), Some(items)) = (i["playlist_autonumber"].as_u64(), i["n_entries"].as_u64().filter(|n| *n > 0)) {
        fraction = (item.saturating_sub(1) as f64 + fraction) / items as f64;
        update.item = Some(item);
        update.items = Some(items);
    }
    // Size estimates wobble; the bar should never move backwards.
    update.percent = update.percent.max(fraction * 100.0).min(100.0);
}

/// Moves a finished file into the user's folder without overwriting anything.
fn deliver(source: &Path, work: &Path, dir: &Path) -> std::io::Result<PathBuf> {
    let relative = source.strip_prefix(work).map_err(std::io::Error::other)?;
    let target = dir.join(relative);
    std::fs::create_dir_all(target.parent().unwrap_or(dir))?;
    let target = unused(&target);
    if std::fs::rename(source, &target).is_err() {
        // A different drive: copy under a temporary name, then swap it in.
        let mut partial = target.clone().into_os_string();
        partial.push(".partial");
        let partial = PathBuf::from(partial);
        let copied = std::fs::copy(source, &partial).and_then(|_| std::fs::rename(&partial, &target));
        if let Err(e) = copied {
            let _ = std::fs::remove_file(&partial);
            return Err(e);
        }
        let _ = std::fs::remove_file(source);
    }
    Ok(target)
}

fn unused(path: &Path) -> PathBuf {
    let stem = path.file_stem().unwrap_or_default().to_string_lossy();
    let extension = path.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    std::iter::once(path.to_owned())
        .chain((2..).map(|n| path.with_file_name(format!("{stem} ({n}){extension}"))))
        .find(|p| !p.exists())
        .expect("the sequence is endless")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn progress_climbs_across_video_and_audio() {
        let output = Output::Video { res: None };
        let mut update = Update::default();
        let mut step = |v: &str, a: &str, done: u64| {
            let json = json!({"p": {"downloaded_bytes": done, "total_bytes": 100}, "i": {"vcodec": v, "acodec": a}});
            apply_progress(&mut update, &json, &output);
            update.percent.round()
        };
        assert_eq!(step("avc1", "none", 50), 45.0);
        assert_eq!(step("avc1", "none", 40), 45.0);
        assert_eq!(step("none", "mp4a", 0), 90.0);
        assert_eq!(step("none", "mp4a", 100), 100.0);
    }

    #[test]
    fn progress_spans_a_playlist() {
        let mut update = Update::default();
        let json = json!({"p": {"downloaded_bytes": 50, "total_bytes": 100}, "i": {"playlist_autonumber": 2, "n_entries": 4}});
        apply_progress(&mut update, &json, &Output::Audio { format: AudioFormat::Mp3 });
        assert_eq!((update.percent, update.item, update.items), (37.5, Some(2), Some(4)));
    }

    #[test]
    fn selections_become_ranges() {
        assert_eq!(ranges(&[7, 1, 2, 3, 3, 9, 10]), "1-3,7,9-10");
    }

    #[test]
    fn delivering_never_overwrites() {
        let root = std::env::temp_dir().join(format!("siphon-test-{}", std::process::id()));
        let (work, dir) = (root.join("work"), root.join("out"));
        std::fs::create_dir_all(&work).unwrap();
        let source = work.join("a.b.mp4");
        for expected in ["a.b.mp4", "a.b (2).mp4"] {
            std::fs::write(&source, expected).unwrap();
            let target = deliver(&source, &work, &dir).unwrap();
            assert_eq!(target, dir.join(expected));
            assert_eq!(std::fs::read_to_string(target).unwrap(), expected);
        }
        std::fs::remove_dir_all(root).unwrap();
    }
}
