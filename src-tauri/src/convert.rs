//! Converts files that are already on this PC. The original is never touched:
//! FFmpeg writes to a private folder and only a finished file is moved out of it.

use crate::{
    problems,
    command,
    download::{deliver, forward, job_dir, Job},
    tether::tether,
    App,
};
use futures_util::{stream, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    ffi::OsString,
    path::{Path, PathBuf},
    process::Stdio,
    sync::Arc,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::mpsc;

/// Encoding already uses every core, so more at once would only slow each one down.
const PARALLEL: usize = 2;
/// A dropped folder can be a whole drive; stop somewhere sensible.
const MAX_FILES: usize = 1000;
const MAX_DEPTH: usize = 8;

/// What BMO picks out of a dropped folder. Files dropped by themselves can be anything.
const MEDIA: [&str; 30] = [
    "mp4", "mkv", "webm", "mov", "avi", "wmv", "flv", "m4v", "mpg", "mpeg", "ts", "mts", "m2ts", "3gp", "ogv", "vob",
    "gif", "mp3", "m4a", "m4b", "aac", "wav", "flac", "ogg", "oga", "opus", "wma", "aif", "aiff", "ac3",
];

#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    Mp4,
    Mkv,
    Webm,
    Mov,
    Gif,
    Mp3,
    M4a,
    Wav,
    Flac,
    Ogg,
    Opus,
}

impl Format {
    fn extension(self) -> &'static str {
        match self {
            Format::Mp4 => "mp4",
            Format::Mkv => "mkv",
            Format::Webm => "webm",
            Format::Mov => "mov",
            Format::Gif => "gif",
            Format::Mp3 => "mp3",
            Format::M4a => "m4a",
            Format::Wav => "wav",
            Format::Flac => "flac",
            Format::Ogg => "ogg",
            Format::Opus => "opus",
        }
    }

    fn is_video(self) -> bool {
        matches!(self, Format::Mp4 | Format::Mkv | Format::Webm | Format::Mov)
    }
}

#[derive(Clone, Deserialize)]
pub struct Request {
    id: String,
    source: PathBuf,
    format: Format,
    /// Trade quality for size.
    small: bool,
    /// None saves next to the original.
    dir: Option<PathBuf>,
}

#[derive(Clone, Default, Serialize)]
pub struct Update {
    id: String,
    state: &'static str,
    /// None when the length of the file isn't known.
    percent: Option<f64>,
    eta: Option<f64>,
    path: Option<PathBuf>,
    size: Option<u64>,
    error: Option<String>,
    /// What kind of file it is, for the error log.
    #[serde(skip)]
    source: String,
    /// What FFmpeg itself said, for the error log.
    #[serde(skip)]
    detail: String,
}

#[derive(Clone, Debug, Default, PartialEq)]
struct Media {
    container: String,
    duration: Option<f64>,
    video: Option<String>,
    audio: Vec<String>,
    channels: u64,
    /// Album art inside a music file.
    cover: bool,
    /// Text subtitles by stream number. Picture subtitles can't move between formats.
    subtitles: Vec<u64>,
}

#[derive(Serialize)]
pub struct Found {
    path: PathBuf,
    name: String,
    size: u64,
    duration: Option<f64>,
    video: bool,
    audio: bool,
    error: Option<String>,
}

/// `file:` keeps FFmpeg from reading odd names as options or web addresses.
fn input(path: &Path) -> OsString {
    let mut input = OsString::from("file:");
    input.push(path);
    input
}

fn parse_media(json: &Value) -> Option<Media> {
    let container = json["format"]["format_name"].as_str()?.to_owned();
    // FFmpeg also opens pictures and plain text as if they were very short films.
    if container.ends_with("_pipe") || ["image2", "tty"].contains(&container.as_str()) {
        return None;
    }
    let mut media = Media {
        duration: json["format"]["duration"].as_str().and_then(|d| d.parse().ok()).filter(|d| *d > 0.0),
        container,
        ..Default::default()
    };
    for stream in json["streams"].as_array()? {
        let codec = stream["codec_name"].as_str().unwrap_or_default().to_owned();
        match stream["codec_type"].as_str() {
            Some("video") if stream["disposition"]["attached_pic"] == 1 => media.cover = true,
            Some("video") if media.video.is_none() => media.video = Some(codec),
            Some("audio") => {
                if media.audio.is_empty() {
                    media.channels = stream["channels"].as_u64().unwrap_or(2);
                }
                media.audio.push(codec);
            }
            Some("subtitle") if ["subrip", "ass", "ssa", "mov_text", "webvtt", "text"].contains(&codec.as_str()) => {
                media.subtitles.push(stream["index"].as_u64()?);
            }
            _ => {}
        }
    }
    (media.video.is_some() || !media.audio.is_empty()).then_some(media)
}

async fn probe(app: &App, path: &Path) -> Result<Media, String> {
    let run = command(&app.bin.join("ffprobe.exe"))
        .args(["-v", "error", "-protocol_whitelist", "file", "-print_format", "json", "-show_format", "-show_streams"])
        .arg(input(path))
        .kill_on_drop(true)
        .output();
    let output = tokio::time::timeout(Duration::from_secs(30), run)
        .await
        .map_err(|_| "BMO couldn't read this file in time.")?
        .map_err(|e| format!("Couldn't start FFmpeg: {e}"))?;
    let json: Value = serde_json::from_slice(&output.stdout).unwrap_or_default();
    parse_media(&json).ok_or_else(|| "BMO found no video or sound in this file.".into())
}

/// Lists the media in the given files and folders, in order and without repeats.
fn expand(paths: Vec<PathBuf>) -> Vec<PathBuf> {
    fn walk(dir: &Path, depth: usize, found: &mut Vec<PathBuf>) {
        let Ok(entries) = std::fs::read_dir(dir) else { return };
        let mut entries: Vec<_> = entries.flatten().collect();
        entries.sort_by_key(|e| e.file_name().to_ascii_lowercase());
        for entry in entries {
            if found.len() >= MAX_FILES {
                return;
            }
            let (path, Ok(kind)) = (entry.path(), entry.file_type()) else { continue };
            let media = path.extension().is_some_and(|e| MEDIA.contains(&&*e.to_string_lossy().to_ascii_lowercase()));
            if kind.is_dir() && depth < MAX_DEPTH {
                walk(&path, depth + 1, found);
            } else if kind.is_file() && media {
                found.push(path);
            }
        }
    }
    let mut found = Vec::new();
    for path in paths {
        if path.is_dir() {
            walk(&path, 0, &mut found);
        } else {
            found.push(path);
        }
    }
    let mut seen = std::collections::HashSet::new();
    found.retain(|p| seen.insert(p.clone()));
    found.truncate(MAX_FILES);
    found
}

#[tauri::command]
pub async fn inspect_files(app: State<'_, App>, paths: Vec<PathBuf>) -> Result<Vec<Found>, String> {
    let paths = tokio::task::spawn_blocking(move || expand(paths)).await.map_err(|e| e.to_string())?;
    let app = &*app;
    Ok(stream::iter(paths)
        .map(|path| async move {
            let media = if path.is_absolute() { probe(app, &path).await } else { Err("BMO can't open this file.".into()) };
            let (media, error) = match media {
                Ok(media) => (media, None),
                Err(e) => (Media::default(), Some(e)),
            };
            Found {
                name: path.file_name().unwrap_or_default().to_string_lossy().into_owned(),
                size: std::fs::metadata(&path).map_or(0, |m| m.len()),
                duration: media.duration,
                video: media.video.is_some(),
                audio: !media.audio.is_empty(),
                error,
                path,
            }
        })
        .buffered(8)
        .collect()
        .await)
}

#[tauri::command]
pub fn start_convert(handle: AppHandle, request: Request) -> Result<(), String> {
    let app = handle.state::<App>();
    let work = job_dir(&app, &request.id)?;
    if !request.source.is_absolute() || request.dir.as_ref().is_some_and(|d| !d.is_absolute()) {
        return Err("BMO needs the full path of the file and folder.".into());
    }
    let job = Arc::new(Job::default());
    {
        let mut jobs = app.jobs.lock().unwrap();
        if jobs.contains_key(&request.id) {
            return Err("This file is already being converted.".into());
        }
        jobs.insert(request.id.clone(), job.clone());
    }
    let handle = handle.clone();
    tauri::async_runtime::spawn(async move {
        let app = handle.state::<App>();
        let mut update = Update { id: request.id.clone(), state: "queued", ..Default::default() };
        let result = run(&handle, &app, &request, &job, &work, &mut update).await;
        let _ = tokio::fs::remove_dir_all(&work).await;
        update.eta = None;
        match result {
            Ok(true) => update.state = "done",
            Ok(false) => update.state = "cancelled",
            Err(message) => {
                let from = request.source.extension().unwrap_or_default().to_string_lossy();
                let context = format!(
                    "From .{from} ({}){}, failed while {} at {:.0}%",
                    if update.source.is_empty() { "unreadable" } else { &update.source },
                    if request.small { ", smaller file" } else { "" },
                    update.state,
                    update.percent.unwrap_or(0.0),
                );
                problems::note_with(&format!("Converting to {}", request.format.extension()), &message, &update.detail, &context);
                update.state = "error";
                update.error = Some(message);
            }
        }
        // Free the id first, so a retry clicked right after this event is accepted.
        app.jobs.lock().unwrap().remove(&request.id);
        let _ = handle.emit("convert", update);
    });
    Ok(())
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
        slot = app.convert_slots.acquire(|| PARALLEL) => slot,
        _ = job.cancel.notified() => return Ok(false),
    };
    if !request.source.is_file() {
        return Err("That file was moved or deleted.".into());
    }
    let media = probe(app, &request.source).await?;
    update.source = format!("{}, video {}, audio {}", media.container, media.video.as_deref().unwrap_or("none"), media.audio.join("+"));
    let arguments = arguments(&media, request.format, request.small)?;
    update.state = "converting";
    update.percent = media.duration.map(|_| 0.0);
    let _ = handle.emit("convert", &*update);

    tokio::fs::create_dir_all(work).await.map_err(|e| format!("Couldn't create a working folder: {e}"))?;
    let stem = request.source.file_stem().unwrap_or_default();
    let mut name = stem.to_owned();
    name.push(format!(".{}", request.format.extension()));
    let target = work.join(name);

    let mut ffmpeg = command(&app.bin.join("ffmpeg.exe"));
    #[cfg(windows)]
    ffmpeg.creation_flags(0x0800_0000 | 0x0000_4000); // No window, and give way to other programs.
    let mut child = ffmpeg
        .args(["-hide_banner", "-nostdin", "-v", "error", "-nostats", "-stats_period", "0.2", "-progress", "pipe:1"])
        .args(["-protocol_whitelist", "file", "-i"])
        .arg(input(&request.source))
        .args(arguments)
        .arg(input(&target))
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| format!("Couldn't start FFmpeg: {e}"))?;
    tether(&child);

    let (sender, mut progress) = mpsc::unbounded_channel();
    let (error_sender, mut errors) = mpsc::unbounded_channel();
    tokio::spawn(forward(child.stdout.take(), sender));
    tokio::spawn(forward(child.stderr.take(), error_sender));

    let started = Instant::now();
    let mut last_error = String::new();
    loop {
        let line = tokio::select! {
            line = progress.recv() => line,
            Some(line) = errors.recv() => {
                last_error = line;
                continue;
            }
            _ = job.cancel.notified() => {
                let _ = child.kill().await;
                return Ok(false);
            }
        };
        let Some(line) = line else { break };
        let Some(done) = line.strip_prefix("out_time_us=").and_then(|t| t.parse::<f64>().ok()) else { continue };
        if let Some(total) = media.duration {
            let fraction = (done / 1e6 / total).clamp(0.0, 1.0);
            update.percent = Some(update.percent.unwrap_or(0.0).max(fraction * 100.0));
            let spent = started.elapsed().as_secs_f64();
            update.eta = (fraction > 0.02 && spent > 1.0).then(|| spent / fraction - spent);
            let _ = handle.emit("convert", &*update);
        }
    }
    let status = child.wait().await.map_err(|e| e.to_string())?;
    while let Some(line) = errors.recv().await {
        last_error = line;
    }
    if !status.success() {
        let message = explain(&last_error);
        update.detail = format!("{last_error}\nExit code {}", status.code().unwrap_or(-1));
        return Err(message);
    }

    let dir = match &request.dir {
        Some(dir) => dir.clone(),
        None => request.source.parent().unwrap_or(Path::new("")).to_owned(),
    };
    let work = work.to_owned();
    let path = tokio::task::spawn_blocking(move || deliver(&target, &work, &dir))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("Couldn't save to that folder: {e}"))?;
    update.percent = Some(100.0);
    update.size = std::fs::metadata(&path).ok().map(|m| m.len());
    update.path = Some(path);
    Ok(true)
}

fn explain(raw: &str) -> String {
    let lower = raw.to_lowercase();
    if lower.contains("no space left") {
        "Your disk is full.".into()
    } else if lower.contains("permission denied") {
        "Windows doesn't let BMO open this file. Another program may be using it.".into()
    } else if lower.contains("invalid data") || raw.is_empty() {
        "BMO can't read this file. It may be damaged.".into()
    } else {
        format!("The conversion failed: {}", raw.chars().take(200).collect::<String>())
    }
}

/// Everything between FFmpeg's input and output. Sound and picture are copied
/// as they are when the new format allows it, which is instant and loses nothing.
fn arguments(media: &Media, format: Format, small: bool) -> Result<Vec<String>, String> {
    let mut args: Vec<String> = Vec::new();
    let mut add = |items: &[&str]| args.extend(items.iter().map(|s| s.to_string()));
    // AVI files often lack the timing information other formats need.
    let may_copy = !small && media.container != "avi";
    let copy_audio = |codecs: &[&str]| may_copy && media.audio.iter().all(|a| codecs.contains(&a.as_str()));

    if format == Format::Gif {
        if media.video.is_none() {
            return Err("There's no picture in this file to make a GIF from.".into());
        }
        let (rate, width) = if small { (10, 320) } else { (15, 480) };
        let filter = format!(
            "[0:V:0]fps={rate},scale='min({width},iw)':-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4"
        );
        add(&["-filter_complex", &filter, "-loop", "0"]);
        return Ok(args);
    }

    if !format.is_video() {
        if media.audio.is_empty() {
            return Err("There's no sound in this file.".into());
        }
        add(&["-map", "0:a:0", "-map_metadata", "0"]);
        // Copy only looks at the first track, the one that is kept.
        let copy = |codec: &str| may_copy && media.audio[0] == codec;
        let (same, encoder): (&str, &[&str]) = match (format, small) {
            (Format::Mp3, false) => ("mp3", &["libmp3lame", "-q:a", "0"]),
            (Format::Mp3, true) => ("", &["libmp3lame", "-b:a", "128k"]),
            (Format::M4a, false) => ("aac", &["aac", "-b:a", "256k"]),
            (Format::M4a, true) => ("", &["aac", "-b:a", "128k"]),
            (Format::Ogg, false) => ("vorbis", &["libvorbis", "-q:a", "7"]),
            (Format::Ogg, true) => ("", &["libvorbis", "-q:a", "3"]),
            (Format::Opus, false) => ("opus", &["libopus", "-b:a", "160k"]),
            (Format::Opus, true) => ("", &["libopus", "-b:a", "96k"]),
            (Format::Flac, _) => ("flac", &["flac"]),
            _ => ("", &["pcm_s16le"]),
        };
        if copy(same) {
            add(&["-c:a", "copy"]);
        } else {
            add(&["-c:a"]);
            add(encoder);
            if media.channels > 2 && matches!(format, Format::Mp3 | Format::Opus | Format::Ogg) {
                add(&["-ac", "2"]);
            }
        }
        if media.cover && media.video.is_none() && matches!(format, Format::Mp3 | Format::M4a | Format::Flac) {
            add(&["-map", "0:v:0", "-c:v", "mjpeg", "-disposition:v:0", "attached_pic"]);
        }
        if format == Format::Mp3 {
            add(&["-id3v2_version", "3"]);
        }
        if format == Format::M4a {
            add(&["-movflags", "+faststart"]);
        }
        return Ok(args);
    }

    let webm = format == Format::Webm;
    if let Some(video) = &media.video {
        add(&["-map", "0:V:0", "-map", "0:a?"]);
        let copyable: &[&str] = match format {
            Format::Webm => &["vp8", "vp9", "av1"],
            Format::Mov => &["h264", "hevc"],
            Format::Mkv => &["h264", "hevc", "av1", "vp8", "vp9"],
            _ => &["h264", "hevc", "av1"],
        };
        if may_copy && copyable.contains(&video.as_str()) {
            add(&["-c:v", "copy"]);
            if video == "hevc" && format != Format::Mkv {
                add(&["-tag:v", "hvc1"]); // Apple players insist on this name.
            }
        } else {
            // These codecs need even sizes. The smaller choice also caps the short side at 720.
            let scale = if small {
                "scale='if(gt(iw,ih),-2,trunc(min(720,iw)/2)*2)':'if(gt(iw,ih),trunc(min(720,ih)/2)*2,-2)'"
            } else {
                "scale='trunc(iw/2)*2':'trunc(ih/2)*2'"
            };
            add(&["-vf", scale, "-pix_fmt", "yuv420p"]);
            match (webm, small) {
                (true, _) => add(&["-c:v", "libvpx-vp9", "-b:v", "0", "-crf", if small { "37" } else { "30" }, "-deadline", "good", "-cpu-used", "4", "-row-mt", "1"]),
                (false, false) => add(&["-c:v", "libx264", "-preset", "veryfast", "-crf", "18"]),
                (false, true) => add(&["-c:v", "libx264", "-preset", "medium", "-crf", "27"]),
            }
        }
        for index in &media.subtitles {
            add(&["-map", &format!("0:{index}")]);
        }
        if !media.subtitles.is_empty() {
            add(&["-c:s", match format {
                Format::Webm => "webvtt",
                Format::Mkv => "srt",
                _ => "mov_text",
            }]);
        }
    } else {
        // Only sound: put it under a black picture, so it can go where only videos are allowed.
        let length = media.duration.map_or(String::new(), |d| format!(":d={d}"));
        let codec = if webm { "libvpx-vp9" } else { "libx264" };
        add(&["-f", "lavfi", "-i", &format!("color=black:s=1280x720:r=5{length}"), "-map", "1:v", "-map", "0:a:0", "-shortest"]);
        add(&["-c:v", codec, "-pix_fmt", "yuv420p", "-crf", "35"]);
        add(if webm { &["-b:v", "0", "-deadline", "realtime", "-cpu-used", "8"] } else { &["-preset", "veryfast", "-tune", "stillimage"] });
    }

    let same: &[&str] = match format {
        Format::Webm => &["opus", "vorbis"],
        Format::Mkv => &["aac", "mp3", "opus", "vorbis", "flac", "ac3", "eac3", "dts"],
        _ => &["aac", "mp3"],
    };
    if copy_audio(same) {
        add(&["-c:a", "copy"]);
    } else if webm {
        add(&["-c:a", "libopus", "-b:a", if small { "96k" } else { "160k" }, "-ac", "2"]);
    } else {
        add(&["-c:a", "aac", "-b:a", if small { "128k" } else { "256k" }]);
    }
    add(&["-map_metadata", "0"]);
    if matches!(format, Format::Mp4 | Format::Mov) {
        add(&["-movflags", "+faststart"]);
    }
    Ok(args)
}

/// Web pages never learn where a dropped file lives, so the page hands its files
/// to WebView2, which knows. The answer comes back as a "dropped" event.
#[cfg(windows)]
pub fn listen_for_drops(window: &tauri::WebviewWindow) {
    use webview2_com::{Microsoft::Web::WebView2::Win32::*, WebMessageReceivedEventHandler};
    use windows_core::{Interface, PWSTR};

    unsafe fn paths(args: &ICoreWebView2WebMessageReceivedEventArgs) -> windows_core::Result<Vec<PathBuf>> {
        let mut paths = Vec::new();
        let args = args.cast::<ICoreWebView2WebMessageReceivedEventArgs2>()?;
        let objects = args.AdditionalObjects()?;
        let mut count = 0;
        objects.Count(&mut count)?;
        for index in 0..count {
            let Ok(file) = objects.GetValueAtIndex(index).and_then(|o| o.cast::<ICoreWebView2File>()) else { continue };
            let mut path = PWSTR::null();
            file.Path(&mut path)?;
            paths.push(webview2_com::take_pwstr(path).into());
        }
        Ok(paths)
    }

    let handle = window.app_handle().clone();
    let _ = window.with_webview(move |webview| unsafe {
        let Ok(core) = webview.controller().CoreWebView2() else { return };
        let mut token = 0;
        let handler = WebMessageReceivedEventHandler::create(Box::new(move |_, args| {
            // Ordinary messages carry no files and belong to Tauri.
            if let Some(paths) = args.and_then(|args| paths(&args).ok()).filter(|p| !p.is_empty()) {
                let _ = handle.emit("dropped", paths);
            }
            Ok(())
        }));
        let _ = core.add_WebMessageReceived(&handler, &mut token);
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn film(video: &str, audio: &[&str]) -> Media {
        Media {
            container: "mov,mp4".into(),
            duration: Some(10.0),
            video: Some(video.into()),
            audio: audio.iter().map(|a| a.to_string()).collect(),
            channels: 2,
            ..Default::default()
        }
    }

    fn line(media: &Media, format: Format, small: bool) -> String {
        arguments(media, format, small).unwrap().join(" ")
    }

    #[test]
    fn copies_only_what_the_new_format_can_hold() {
        let film = film("h264", &["aac"]);
        let mkv = line(&film, Format::Mkv, false);
        assert!(mkv.contains("-c:v copy") && mkv.contains("-c:a copy"));
        let webm = line(&film, Format::Webm, false);
        assert!(webm.contains("libvpx-vp9") && webm.contains("libopus"));
        assert!(line(&film, Format::M4a, false).contains("-c:a copy"));
        assert!(!line(&film, Format::Mp4, true).contains("copy"));
        let avi = Media { container: "avi".into(), ..film };
        assert!(!line(&avi, Format::Mp4, false).contains("copy"));
    }

    #[test]
    fn explains_impossible_conversions() {
        assert!(arguments(&film("h264", &[]), Format::Mp3, false).unwrap_err().contains("no sound"));
        let song = Media { video: None, ..film("", &["mp3"]) };
        assert!(arguments(&song, Format::Gif, false).unwrap_err().contains("no picture"));
        assert!(line(&song, Format::Mp4, false).contains("color=black"));
    }

    #[test]
    fn album_art_is_not_a_video() {
        let song = parse_media(&json!({
            "format": {"format_name": "mp3", "duration": "3.5"},
            "streams": [
                {"codec_type": "audio", "codec_name": "mp3", "channels": 2},
                {"codec_type": "video", "codec_name": "mjpeg", "disposition": {"attached_pic": 1}},
            ],
        }))
        .unwrap();
        assert_eq!((song.video, song.cover, song.duration), (None, true, Some(3.5)));
        let picture = json!({"format": {"format_name": "png_pipe"}, "streams": [{"codec_type": "video"}]});
        assert_eq!(parse_media(&picture), None);
    }

    #[test]
    fn folders_give_only_their_media() {
        let root = std::env::temp_dir().join(format!("bmo-expand-{}", std::process::id()));
        std::fs::create_dir_all(root.join("sub")).unwrap();
        for name in ["b.MP3", "a.mp4", "notes.txt", "sub/c.wav"] {
            std::fs::write(root.join(name), "").unwrap();
        }
        let found = expand(vec![root.clone(), root.join("a.mp4"), root.join("notes.txt")]);
        let expected: Vec<_> = ["a.mp4", "b.MP3", "sub/c.wav", "notes.txt"].iter().map(|n| root.join(n)).collect();
        assert_eq!(found.iter().map(|p| p.components().collect::<PathBuf>()).collect::<Vec<_>>(), expected.iter().map(|p| p.components().collect::<PathBuf>()).collect::<Vec<_>>());
        std::fs::remove_dir_all(root).unwrap();
    }
}
