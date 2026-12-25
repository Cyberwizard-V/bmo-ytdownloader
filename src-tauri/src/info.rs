//! Looks up what's behind a link before anything is downloaded.

use crate::{
    check_url, friendly_error, problems,
    tether::tether,
    youtube::{is_youtube, no_connection, recover, refused},
    App, STREAM_ORDER,
};
use serde::Serialize;
use serde_json::Value;
use std::{collections::BTreeMap, process::Stdio, time::Duration};
use tauri::State;

#[derive(Debug, Serialize)]
pub struct Quality {
    /// What yt-dlp calls "res": the shorter side in pixels.
    res: u64,
    label: String,
    fps: u64,
    size: Option<u64>,
}

/// One video in a playlist. Its position in the list is its playlist number.
#[derive(Debug, Serialize)]
pub struct Entry {
    title: String,
    duration: Option<f64>,
    thumbnail: Option<String>,
    /// Private and deleted videos stay listed but can't be downloaded.
    available: bool,
}

#[derive(Debug, Serialize)]
pub struct MediaInfo {
    title: String,
    channel: Option<String>,
    thumbnail: Option<String>,
    duration: Option<f64>,
    live: bool,
    /// The videos, when the link is a playlist.
    entries: Option<Vec<Entry>>,
    qualities: Vec<Quality>,
    audio_size: Option<u64>,
}

const TASK: &str = "Looking up a link";

#[tauri::command]
pub async fn fetch_info(app: State<'_, App>, url: String, playlist: bool) -> Result<MediaInfo, String> {
    look_up(&app, &url, playlist).await
}

pub async fn look_up(app: &App, url: &str, playlist: bool) -> Result<MediaInfo, String> {
    check_url(url)?;
    let started = std::time::Instant::now();
    let youtube = is_youtube(url);
    let mut ipv4 = youtube && app.youtube.prefers_ipv4();
    let mut found = ask(app, url, playlist, ipv4).await;
    let mut tries = 1;
    if let Err(first) = &found {
        if youtube && refused(&first.raw) && recover(app).await {
            ipv4 = true;
            tries = 2;
            match ask(app, url, playlist, ipv4).await {
                Err(second) if no_connection(&second.raw) => {}
                second => found = second,
            }
        }
    }
    let json = found.map_err(|Failure { message, raw, code }| {
        if youtube && refused(&raw) {
            app.youtube.block();
        }
        let context = format!(
            "{}, {}, {code}, after {} s and {tries} tries{}",
            problems::site(url),
            if playlist { "playlist" } else { "single video" },
            started.elapsed().as_secs(),
            if ipv4 { ", IPv4" } else { "" },
        );
        problems::note_with(TASK, &message, &raw, &context);
        message
    })?;
    if youtube {
        app.youtube.answered(ipv4);
    }
    let info = parse(&serde_json::from_slice(&json).map_err(|_| "Couldn't read the video details. Try again.")?);
    if !playlist && info.entries.is_none() {
        app.youtube.remember(url, json);
    }
    Ok(info)
}

struct Failure {
    message: String,
    /// What yt-dlp itself said.
    raw: String,
    code: String,
}

/// Asks once and returns yt-dlp's own description of the link.
async fn ask(app: &App, url: &str, playlist: bool, ipv4: bool) -> Result<Vec<u8>, Failure> {
    let failure = |message: String| Failure { message, raw: String::new(), code: "no exit code".into() };
    let _engine = app.engine_use.read().await;
    let mut command = app.ytdlp();
    if ipv4 {
        command.arg("--force-ipv4");
    }
    let child = command
        .args(["--dump-single-json", "--flat-playlist", "--format-sort"])
        .arg(format!("res,{STREAM_ORDER}"))
        .arg(if playlist { "--yes-playlist" } else { "--no-playlist" })
        .args(["--", url])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| failure(format!("Couldn't start the download engine: {e}")))?;
    tether(&child);
    let output = tokio::time::timeout(Duration::from_secs(90), child.wait_with_output())
        .await
        .map_err(|_| failure("This is taking too long. Check your connection and try again.".into()))?
        .map_err(|e| failure(e.to_string()))?;
    if output.status.success() {
        return Ok(output.stdout);
    }
    let raw = String::from_utf8_lossy(&output.stderr).into_owned();
    // Warnings are only for the error log: they could be mistaken for the reason.
    let errors: Vec<&str> = raw.lines().filter(|l| !l.starts_with("WARNING:")).collect();
    let message = friendly_error(&errors.join("\n"));
    Err(Failure { message, raw, code: format!("exit code {}", output.status.code().unwrap_or(-1)) })
}

fn text(v: &Value, key: &str) -> Option<String> {
    v[key].as_str().filter(|s| !s.is_empty()).map(str::to_owned)
}

fn has(format: &Value, codec: &str) -> bool {
    format[codec].as_str().is_some_and(|c| c != "none")
}

fn size_of(format: &Value, duration: Option<f64>) -> Option<u64> {
    let exact = format["filesize"].as_f64().or_else(|| format["filesize_approx"].as_f64());
    exact
        .or_else(|| Some(format["tbr"].as_f64()? * 1000.0 / 8.0 * duration?))
        .map(|n| n as u64)
}

fn parse(json: &Value) -> MediaInfo {
    let entries = json["entries"].as_array();
    let duration = json["duration"].as_f64();
    let none = Vec::new();
    let formats = json["formats"].as_array().unwrap_or(&none);

    // yt-dlp lists formats from worst to best, so the last match is what it will download.
    let audio_size = formats
        .iter()
        .filter(|f| has(f, "acodec") && !has(f, "vcodec"))
        .next_back()
        .and_then(|f| size_of(f, duration));

    let mut best: BTreeMap<u64, &Value> = BTreeMap::new();
    for format in formats.iter().filter(|f| has(f, "vcodec")) {
        let (Some(w), Some(h)) = (format["width"].as_u64(), format["height"].as_u64()) else { continue };
        best.insert(w.min(h), format);
    }
    let qualities = best
        .iter()
        .rev()
        .map(|(&res, format)| {
            let audio = if has(format, "acodec") { 0 } else { audio_size.unwrap_or(0) };
            Quality {
                res,
                label: label(format, res),
                fps: format["fps"].as_f64().unwrap_or(0.0).round() as u64,
                size: size_of(format, duration).map(|s| s + audio),
            }
        })
        .collect();

    MediaInfo {
        title: text(json, "title").unwrap_or_else(|| "Untitled".into()),
        channel: text(json, "channel").or_else(|| text(json, "uploader")),
        thumbnail: thumbnail(json).or_else(|| entries.and_then(|e| e.iter().find_map(thumbnail))),
        duration,
        live: json["is_live"].as_bool().unwrap_or(false),
        entries: entries.map(|all| all.iter().map(entry).collect()),
        qualities,
        audio_size,
    }
}

fn entry(json: &Value) -> Entry {
    let title = text(json, "title");
    let available = !matches!(title.as_deref(), Some("[Private video]" | "[Deleted video]"));
    // Lists can be long, so use the smallest picture instead of the largest.
    let thumbnail = json["thumbnails"].as_array().and_then(|all| all.iter().find_map(|t| text(t, "url")));
    Entry {
        title: title.or_else(|| text(json, "url")).unwrap_or_else(|| "Untitled".into()),
        duration: json["duration"].as_f64(),
        thumbnail: thumbnail.or_else(|| text(json, "thumbnail")),
        available,
    }
}

/// YouTube names wide films by their nominal size, so 1920x800 is still "1080p".
fn label(format: &Value, res: u64) -> String {
    let note = format["format_note"].as_str().unwrap_or_default();
    let digits: String = note.chars().take_while(char::is_ascii_digit).collect();
    if !digits.is_empty() && note[digits.len()..].starts_with('p') {
        format!("{digits}p")
    } else {
        format!("{res}p")
    }
}

fn thumbnail(json: &Value) -> Option<String> {
    text(json, "thumbnail").or_else(|| json["thumbnails"].as_array()?.iter().rev().find_map(|t| text(t, "url")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn picks_one_format_per_resolution() {
        let info = parse(&json!({
            "title": "T", "duration": 10.0,
            "formats": [
                {"vcodec": "none", "acodec": "opus", "filesize": 100},
                {"vcodec": "avc1", "acodec": "none", "width": 1920, "height": 800, "fps": 30, "tbr": 9000.0},
                {"vcodec": "avc1", "acodec": "none", "width": 1920, "height": 800, "fps": 30, "filesize": 700, "format_note": "1080p"},
                {"vcodec": "avc1", "acodec": "mp4a", "width": 360, "height": 640, "fps": 30, "tbr": 8.0},
                {"vcodec": "none", "acodec": "none", "width": 48, "height": 27, "format_note": "storyboard"}
            ]
        }));
        let got: Vec<_> = info.qualities.iter().map(|q| (q.label.as_str(), q.res, q.size)).collect();
        assert_eq!(got, [("1080p", 800, Some(800)), ("360p", 360, Some(10_000))]);
        assert!(info.entries.is_none());
    }

    #[test]
    fn reads_playlists() {
        let info = parse(&json!({"title": "P", "entries": [{"title": "A", "thumbnails": [{"url": "https://x/a.jpg"}]}, {"title": "[Private video]"}]}));
        let got: Vec<_> = info.entries.unwrap().into_iter().map(|e| (e.title, e.available)).collect();
        assert_eq!(got, [("A".into(), true), ("[Private video]".into(), false)]);
        assert_eq!(info.thumbnail.as_deref(), Some("https://x/a.jpg"));
    }
}
