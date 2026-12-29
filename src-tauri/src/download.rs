//! Runs downloads. Each job works in its own private folder and only finished
//! files are moved to the user's folder, so it never fills up with leftovers.

use crate::{
    check_url, friendly_error, problems,
    tether::tether,
    youtube::{is_youtube, no_connection, recover, refused},
    App, STREAM_ORDER,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    path::{Path, PathBuf},
    process::Stdio,
    sync::{atomic::{AtomicU32, Ordering}, Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::{
    io::{AsyncBufReadExt, AsyncRead, BufReader},
    sync::{mpsc, Notify},
};

#[derive(Default)]
pub struct Job {
    pub cancel: Notify,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AudioFormat {
    Mp3,
    M4a,
    Opus,
    Wav,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Output {
    /// `res` is the shorter side in pixels; none means the best available.
    Video { res: Option<u32> },
    Audio { format: AudioFormat },
}

impl AudioFormat {
    fn name(self) -> &'static str {
        match self {
            AudioFormat::Mp3 => "mp3",
            AudioFormat::M4a => "m4a",
            AudioFormat::Opus => "opus",
            AudioFormat::Wav => "wav",
        }
    }
}

impl Output {
    pub fn label(&self) -> String {
        match self {
            Output::Video { res: Some(res) } => format!("{res}p"),
            Output::Video { res: None } => "Best quality".into(),
            Output::Audio { format } => format.name().to_uppercase(),
        }
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Request {
    pub id: String,
    pub url: String,
    pub playlist: bool,
    /// Playlist numbers to download, starting at 1; none means all of them.
    pub items: Option<Vec<u32>>,
    pub output: Output,
    pub dir: PathBuf,
    /// Megabytes per second; 0 means unlimited.
    #[serde(default)]
    pub speed_limit: u32,
    /// What to show in lists. Title and picture may only be known once it starts.
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub thumbnail: Option<String>,
}

#[derive(Clone, Default, PartialEq, Serialize)]
pub struct Update {
    id: String,
    title: Option<String>,
    thumbnail: Option<String>,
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
    /// While waiting for YouTube: when it goes on, in milliseconds since 1970.
    resumes: Option<u64>,
    /// What yt-dlp itself said, for the error log.
    #[serde(skip)]
    detail: String,
}

/// A download of this session, for agents and for a window that opened late.
#[derive(Clone, Serialize)]
pub struct Entry {
    request: Request,
    update: Update,
}

const HISTORY: usize = 200;

/// Limits how many downloads run at once. The limit can change at any time.
#[derive(Default)]
pub struct Slots {
    used: Mutex<usize>,
    changed: Notify,
}

pub struct Slot<'a>(&'a Slots);

impl Slots {
    pub async fn acquire(&self, limit: impl Fn() -> usize) -> Slot<'_> {
        loop {
            let changed = self.changed.notified();
            tokio::pin!(changed);
            // Start listening before checking, so a slot freed in between isn't missed.
            changed.as_mut().enable();
            {
                let mut used = self.used.lock().unwrap();
                if *used < limit() {
                    *used += 1;
                    return Slot(self);
                }
            }
            changed.await;
        }
    }

    pub fn recheck(&self) {
        self.changed.notify_waiters();
    }
}

impl Drop for Slot<'_> {
    fn drop(&mut self) {
        *self.0.used.lock().unwrap() -= 1;
        self.0.recheck();
    }
}

const PROGRESS: &str = "@@P";
const PROCESSING: &str = "@@X";
const DETAILS: &str = "@@I";
const FILE: &str = "@@F";

pub fn job_dir(app: &App, id: &str) -> Result<PathBuf, String> {
    // The id becomes a folder name that is later deleted, so it must be a plain one.
    let plain = !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-');
    if plain { Ok(app.partial.join(id)) } else { Err("Invalid download id.".into()) }
}

#[tauri::command]
pub fn start_download(handle: AppHandle, request: Request) -> Result<(), String> {
    start(&handle, request)
}

pub fn new_id() -> String {
    static NEXT: AtomicU32 = AtomicU32::new(1);
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default();
    format!("agent-{}-{}", now.as_millis(), NEXT.fetch_add(1, Ordering::Relaxed))
}

pub fn start(handle: &AppHandle, request: Request) -> Result<(), String> {
    let app = handle.state::<App>();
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
    let mut update = Update {
        id: request.id.clone(),
        state: "queued",
        title: request.title.clone(),
        thumbnail: request.thumbnail.clone(),
        ..Default::default()
    };
    let entry = Entry { request: request.clone(), update: update.clone() };
    {
        let mut history = app.history.lock().unwrap();
        history.retain(|e| e.request.id != request.id);
        let excess = (history.len() + 1).saturating_sub(HISTORY);
        history.drain(..excess);
        history.push(entry.clone());
    }
    let _ = handle.emit("added", entry);
    let handle = handle.clone();
    tauri::async_runtime::spawn(async move {
        let app = handle.state::<App>();
        emit(&handle, &update);

        let started = Instant::now();
        let result = run(&handle, &app, &request, &job, &work, &mut update).await;
        update.speed = None;
        update.eta = None;
        // Said before the state changes, so it tells which step failed.
        let context = format!(
            "{}, {}, {}, failed while {} at {:.0}%, after {} s{}{}",
            problems::site(&request.url),
            if request.playlist { "playlist" } else { "single video" },
            request.output.label(),
            update.state,
            update.percent,
            started.elapsed().as_secs(),
            if request.speed_limit > 0 { format!(", limited to {} MB/s", request.speed_limit) } else { String::new() },
            if update.skipped > 0 { format!(", {} errors", update.skipped) } else { String::new() },
        );
        match result {
            Ok(true) => {
                if update.skipped > 0 {
                    problems::note_with("Downloading a playlist", "Some videos couldn't be downloaded.", &update.detail, &context);
                }
                update.state = "done";
                update.percent = 100.0;
                let _ = tokio::fs::remove_dir_all(&work).await;
            }
            Ok(false) => update.state = "cancelled",
            Err(message) => {
                problems::note_with("Downloading", &message, &update.detail, &context);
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
    cancel(&app, &id);
}

/// Returns whether there was anything to cancel.
pub fn cancel(app: &App, id: &str) -> bool {
    let jobs = app.jobs.lock().unwrap();
    let job = jobs.get(id);
    if let Some(job) = job {
        job.cancel.notify_one();
    }
    job.is_some()
}

#[tauri::command]
pub fn session_downloads(app: State<'_, App>) -> Vec<Entry> {
    app.history.lock().unwrap().clone()
}

/// The parts of each download that matter to an agent.
pub fn summaries(app: &App, ids: Option<&[String]>) -> Vec<Value> {
    let history = app.history.lock().unwrap();
    history
        .iter()
        .filter(|e| ids.is_none_or(|ids| ids.contains(&e.request.id)))
        .map(|Entry { request, update }| {
            serde_json::json!({
                "id": request.id,
                "title": update.title,
                "url": request.url,
                "format": request.label,
                "state": update.state,
                "active": !matches!(update.state, "done" | "cancelled" | "error"),
                "percent": update.percent.floor(),
                "eta_seconds": update.eta,
                "folder": request.dir,
                "path": update.path,
                "size": update.size,
                "error": update.error,
                "skipped": update.skipped,
            })
        })
        .collect()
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
    let mut command = std::process::Command::new(crate::system_tool("taskkill.exe"));
    command.args(["/F", "/T", "/PID", &pid.to_string()]).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0800_0000);
    command
}

fn emit(handle: &AppHandle, update: &Update) {
    if let Some(entry) =
        handle.state::<App>().history.lock().unwrap().iter_mut().rev().find(|e| e.request.id == update.id)
    {
        entry.update = update.clone();
    }
    let _ = handle.emit("download", update);
}

/// How often a download waits for YouTube by itself before it gives up.
const WAITS: u32 = 2;

/// Returns `Ok(false)` when the user cancelled.
async fn run(
    handle: &AppHandle,
    app: &App,
    request: &Request,
    job: &Job,
    work: &Path,
    update: &mut Update,
) -> Result<bool, String> {
    let youtube = is_youtube(&request.url);
    let mut lookup = if request.playlist { None } else { app.youtube.recall(&request.url) };
    let (mut saved, mut waits) = (0, 0);
    // After a refusal: what to say if another way doesn't help either.
    let mut other_way: Option<String> = None;
    let mut recovered = false;
    loop {
        if youtube && app.youtube.until().is_some() {
            update.state = "waiting";
            update.speed = None;
            update.eta = None;
            update.resumes = app.youtube.until_clock();
            emit(handle, update);
            tokio::select! {
                _ = app.youtube.wait() => {}
                _ = job.cancel.notified() => return Ok(false),
            }
            update.resumes = None;
            update.state = "queued";
            emit(handle, update);
        }
        let slot = tokio::select! {
            slot = app.slots.acquire(|| app.settings().parallel) => slot,
            _ = job.cancel.notified() => return Ok(false),
        };
        // Another download may have been refused while this one stood in line.
        if youtube && app.youtube.until().is_some() {
            continue;
        }
        let ipv4 = youtube && (other_way.is_some() || app.youtube.prefers_ipv4());
        let remembered = lookup.take();
        let from_memory = remembered.is_some();
        let outcome = download(handle, app, request, job, work, update, remembered, ipv4, &mut saved)
            .await
            .unwrap_or_else(|message| Outcome::Ended(Err(message)));
        drop(slot);
        let message = match (outcome, other_way.take()) {
            (Outcome::Refused(message), _) => message,
            (Outcome::Ended(Err(_)), Some(message)) if no_connection(&update.detail) => message,
            // The remembered details may just be stale, so look the link up again.
            (Outcome::Ended(Err(_)), _) if from_memory => continue,
            (Outcome::Ended(result), _) => {
                if youtube && result == Ok(true) {
                    app.youtube.answered(ipv4);
                }
                return result;
            }
        };
        if !recovered {
            recovered = true;
            let handle = handle.clone();
            // On its own, so cancelling can't stop an engine update halfway.
            let task = tauri::async_runtime::spawn(async move { recover(&handle.state::<App>()).await });
            let again = tokio::select! {
                again = task => again.unwrap_or(false),
                _ = job.cancel.notified() => return Ok(false),
            };
            if again {
                other_way = Some(message);
                continue;
            }
        }
        app.youtube.block();
        if waits == WAITS {
            return Err(message);
        }
        if waits == 0 {
            problems::note_with("Downloading", &message, &update.detail, "Waiting to try again");
        }
        waits += 1;
    }
}

enum Outcome {
    Ended(Result<bool, String>),
    /// YouTube refuses this network, so asking on would only make it worse.
    Refused(String),
}

/// Runs yt-dlp once.
#[allow(clippy::too_many_arguments)]
async fn download(
    handle: &AppHandle,
    app: &App,
    request: &Request,
    job: &Job,
    work: &Path,
    update: &mut Update,
    lookup: Option<Vec<u8>>,
    ipv4: bool,
    saved: &mut usize,
) -> Result<Outcome, String> {
    let youtube = is_youtube(&request.url);
    let _engine = app.engine_use.read().await;
    update.state = "starting";
    emit(handle, update);

    tokio::fs::create_dir_all(work).await.map_err(|e| format!("Couldn't create a working folder: {e}"))?;
    let archive = work.join("archive.txt");
    let mut command = app.ytdlp();
    let folder = request.playlist && app.settings().playlist_folder;
    command.args(arguments(&request.output, request.playlist, folder)).arg("--paths").arg(work);
    if ipv4 {
        command.arg("--force-ipv4");
    }
    if request.speed_limit > 0 {
        // The limit applies to each connection, so use just one to keep it exact.
        command.args(["--limit-rate", &format!("{}M", request.speed_limit), "--concurrent-fragments", "1"]);
    }
    if request.playlist {
        command.arg("--download-archive").arg(&archive);
        if let Some(items) = &request.items {
            command.arg("--playlist-items").arg(ranges(items));
        }
        if youtube {
            // A long list without pauses is what gets a network refused.
            command.args(["--sleep-requests", "0.75", "--sleep-interval", "2", "--max-sleep-interval", "4"]);
        }
    }
    let known = work.join("lookup.json");
    match lookup {
        Some(json) if tokio::fs::write(&known, &json).await.is_ok() => command.arg("--load-info-json").arg(&known),
        _ => command.args(["--", &request.url]),
    };
    let mut child = command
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
    let mut warnings = Vec::new();
    let mut refusal = None;
    let mut last = Instant::now() - Duration::from_secs(1);
    loop {
        let line = tokio::select! {
            line = lines.recv() => line,
            _ = job.cancel.notified() => {
                if let Some(pid) = pid {
                    let _ = tokio::task::spawn_blocking(move || kill_tree(pid).status()).await;
                }
                let _ = child.wait().await;
                return Ok(Outcome::Ended(Ok(false)));
            }
        };
        let Some(line) = line else { break };

        if let Some(json) = line.strip_prefix(DETAILS) {
            let Ok(json) = serde_json::from_str::<Value>(json) else { continue };
            let text = |key: &str| json[key].as_str().map(str::to_owned);
            if update.title.is_none() {
                update.title = if request.playlist { text("playlist_title") } else { None }.or_else(|| text("title"));
            }
            if update.thumbnail.is_none() {
                update.thumbnail = text("thumbnail");
            }
            emit(handle, update);
        } else if let Some(json) = line.strip_prefix(PROGRESS) {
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
                    *saved += 1;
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
            if youtube && refusal.is_none() && refused(&line) {
                refusal = Some(friendly_error(&line));
                // The rest of a playlist would be refused too. Finished files are still read below.
                if let Some(pid) = pid {
                    let _ = tokio::task::spawn_blocking(move || kill_tree(pid).status()).await;
                }
            }
            errors.push(line);
        } else if line.starts_with("WARNING:") && warnings.len() < 5 {
            warnings.push(line);
        }
    }
    let status = child.wait().await.map_err(|e| e.to_string())?;

    update.skipped = errors.len();
    warnings.extend_from_slice(&errors[errors.len().saturating_sub(3)..]);
    if let Some(code) = status.code() {
        warnings.push(format!("Exit code {code}"));
    }
    update.detail = warnings.join("\n");
    Ok(if let Some(message) = refusal {
        Outcome::Refused(message)
    } else if *saved > 0 || (request.playlist && status.success() && errors.is_empty()) {
        Outcome::Ended(Ok(true))
    } else {
        Outcome::Ended(Err(friendly_error(errors.last().map_or("", String::as_str))))
    })
}

pub async fn forward(source: Option<impl AsyncRead + Unpin>, sender: mpsc::UnboundedSender<String>) {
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

fn arguments(output: &Output, playlist: bool, folder: bool) -> Vec<String> {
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
        "--print",
        "before_dl:@@I%(.{title,thumbnail,playlist_title})j",
    ]
    .map(String::from)
    .into();

    let mut add = |items: &[&str]| args.extend(items.iter().map(|s| s.to_string()));
    if playlist {
        add(&["--yes-playlist", "--ignore-errors", "--output"]);
        let name = "%(playlist_index)03d - %(title).140B.%(ext)s";
        add(&[&if folder { format!("%(playlist_title,playlist_id)s/{name}") } else { name.into() }]);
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
            add(&["--format", "ba/b", "--extract-audio", "--audio-format", format.name(), "--audio-quality", "0"]);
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
pub fn deliver(source: &Path, work: &Path, dir: &Path) -> std::io::Result<PathBuf> {
    let relative = source.strip_prefix(work).map_err(std::io::Error::other)?;
    let target = dir.join(relative);
    std::fs::create_dir_all(target.parent().unwrap_or(dir))?;
    // One at a time, or two files finishing together could claim the same free name.
    static DELIVERING: Mutex<()> = Mutex::new(());
    let _turn = DELIVERING.lock().unwrap_or_else(|e| e.into_inner());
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

pub fn unused(path: &Path) -> PathBuf {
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

    #[tokio::test]
    async fn waiting_downloads_start_when_the_limit_rises() {
        let (slots, limit) = (Slots::default(), std::cell::Cell::new(1));
        let first = slots.acquire(|| limit.get()).await;
        let wait = Duration::from_millis(30);
        assert!(tokio::time::timeout(wait, slots.acquire(|| limit.get())).await.is_err());
        let raise = async {
            tokio::time::sleep(wait).await;
            limit.set(2);
            slots.recheck();
        };
        let (second, ()) = tokio::join!(tokio::time::timeout(wait * 20, slots.acquire(|| limit.get())), raise);
        assert!(second.is_ok());
        drop((first, second));
        assert_eq!(*slots.used.lock().unwrap(), 0);
    }

    #[test]
    fn selections_become_ranges() {
        assert_eq!(ranges(&[7, 1, 2, 3, 3, 9, 10]), "1-3,7,9-10");
    }

    #[test]
    fn delivering_never_overwrites() {
        let root = std::env::temp_dir().join(format!("bmo-test-{}", std::process::id()));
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
