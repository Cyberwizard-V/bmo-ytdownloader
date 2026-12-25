//! Remembers what went wrong, on this PC only. People can read it all in BMO and
//! choose to send it. Whatever could tell who they are or what they watch is left out.

use crate::App;
use regex::{Regex, Replacer};
use serde::{Deserialize, Serialize};
use std::{
    path::PathBuf,
    sync::{LazyLock, Mutex},
    time::Duration,
};
use tauri::{State, Url};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_opener::OpenerExt;

const KEEP: usize = 30;
const LONGEST: usize = 1500;
/// Windows can cut off web addresses longer than about 2,000 characters.
const LONGEST_LINK: usize = 1950;
const ISSUES: &str = "https://github.com/Cyberwizard-V/bmo-ytdownloader/issues/new";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct Problem {
    time: String,
    version: String,
    /// What BMO was doing.
    task: String,
    /// What the person saw.
    message: String,
    /// How far it was and what was asked for.
    #[serde(default)]
    context: String,
    /// What the tool behind it said.
    detail: String,
    times: u32,
}

#[derive(Default)]
struct Log {
    file: PathBuf,
    /// Oldest first.
    problems: Vec<Problem>,
}

static LOG: Mutex<Option<Log>> = Mutex::new(None);

impl Log {
    fn add(&mut self, problem: Problem) {
        let same = |p: &Problem| {
            (&p.version, &p.task, &p.message, &p.detail)
                == (&problem.version, &problem.task, &problem.message, &problem.detail)
        };
        let before = self.problems.iter().position(same).map_or(0, |i| self.problems.remove(i).times);
        self.problems.push(Problem { times: before + 1, ..problem });
        let excess = self.problems.len().saturating_sub(KEEP);
        self.problems.drain(..excess);
        self.save();
    }

    fn save(&self) {
        if let Ok(json) = serde_json::to_vec_pretty(&self.problems) {
            let _ = std::fs::write(&self.file, json);
        }
    }
}

/// Starts remembering, crashes included.
pub fn open(file: PathBuf) {
    let problems = std::fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    *LOG.lock().unwrap_or_else(|e| e.into_inner()) = Some(Log { file, problems });
    let usual = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        // The crash may have happened while the log was in use, so never wait for it.
        if let Ok(mut log) = LOG.try_lock() {
            if let Some(log) = log.as_mut() {
                log.add(problem("Crash", "BMO ran into a bug.", &info.to_string()));
            }
        }
        usual(info);
    }));
}

pub fn note(task: &str, message: &str, detail: &str) {
    note_with(task, message, detail, "");
}

/// The context says how far it was and what was asked for.
pub fn note_with(task: &str, message: &str, detail: &str, context: &str) {
    if let Some(log) = LOG.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
        log.add(Problem { context: scrub(context), ..problem(task, message, detail) });
    }
}

/// Names the site only when it is YouTube. Anything else is nobody's business.
pub fn site(url: &str) -> &'static str {
    let host = Url::parse(url).ok().and_then(|u| u.host_str().map(str::to_owned)).unwrap_or_default();
    match host.trim_start_matches("www.") {
        "music.youtube.com" => "YouTube Music",
        "youtu.be" | "youtube.com" => "YouTube",
        h if h.ends_with(".youtube.com") => "YouTube",
        _ => "another site",
    }
}

fn problem(task: &str, message: &str, detail: &str) -> Problem {
    let now = time::OffsetDateTime::now_utc();
    let short = |text: &str| -> String {
        let clean = scrub(text);
        // The real error comes last, after any warnings.
        let skip = clean.trim().chars().count().saturating_sub(LONGEST);
        clean.trim().chars().skip(skip).collect()
    };
    Problem {
        time: format!("{} {:02}:{:02} UTC", now.date(), now.hour(), now.minute()),
        version: env!("CARGO_PKG_VERSION").into(),
        task: task.into(),
        message: short(message),
        context: String::new(),
        detail: short(detail),
        times: 1,
    }
}

/// Takes out links, video ids, file and folder names, addresses and the account name.
/// When in doubt it removes too much: these logs can end up on a public page.
fn scrub(text: &str) -> String {
    static RULES: LazyLock<Vec<(Regex, &str)>> = LazyLock::new(|| {
        [
            (r#"(?i)\b(?:https?|wss?)://[^\s"'<>]+"#, "<link>"),
            (r"(?i)\b[\w.+-]+@[\w-]+\.[\w.-]+", "<email>"),
            // A file name can hold spaces and quotes, so take all until something it can't hold.
            (r#"(?i)(?:\b[a-z]:[\\/]|\\\\)[^"<>|:*?\r\n]*"#, "<path>"),
            (r"(?m)(\[[\w:+.-]+\]) [^\s:]+: ", "$1 <video>: "),
            (r"\b\d{1,3}(?:\.\d{1,3}){3}\b", "<ip>"),
            (r"(?i)\b(?:[0-9a-f]{1,4}:){2,7}(?::?[0-9a-f]{1,4}){1,7}\b", "<ip>"),
        ]
        .map(|(rule, with)| (Regex::new(rule).unwrap(), with))
        .into()
    });
    let mut text = text.replace("```", "'''");
    for (rule, with) in RULES.iter() {
        text = replace(rule, &text, *with);
    }
    match std::env::var("USERNAME") {
        Ok(name) if name.chars().count() > 2 => {
            let name = Regex::new(&format!(r"(?i)\b{}\b", regex::escape(&name))).unwrap();
            replace(&name, &text, "<user>")
        }
        _ => text,
    }
}

fn replace(rule: &Regex, text: &str, with: impl Replacer) -> String {
    rule.replace_all(text, with).into_owned()
}

/// Everything a report holds, newest problem first, as plain text.
#[tauri::command]
pub async fn problem_report(app: State<'_, App>) -> Result<String, String> {
    let engine = engine_version(&app).await.unwrap_or_else(|| "not found".into());
    let installed = std::env::current_exe().is_ok_and(|exe| exe.with_file_name("uninstall.exe").is_file());
    let has = |tool: &str| if app.bin.join(tool).is_file() { "ok" } else { "missing" };
    let settings = app.settings();
    let head = format!(
        "BMO {} ({}), yt-dlp {engine}, FFmpeg {}, Deno {}\nWindows {}, WebView2 {}\nSettings: {} at once, {}, quick download {}, agents {}",
        env!("CARGO_PKG_VERSION"),
        if installed { "installed" } else { "portable" },
        has("ffmpeg.exe"),
        has("deno.exe"),
        windows_version(),
        tauri::webview_version().unwrap_or_else(|_| "unknown".into()),
        settings.parallel,
        if settings.speed_limit > 0 { format!("limited to {} MB/s", settings.speed_limit) } else { "full speed".into() },
        if settings.quick { "on" } else { "off" },
        if settings.agents { "on" } else { "off" },
    );
    let log = LOG.lock().unwrap_or_else(|e| e.into_inner());
    Ok(write_report(&head, log.as_ref().map_or(&[], |l| &l.problems)))
}

fn write_report(head: &str, problems: &[Problem]) -> String {
    if problems.is_empty() {
        return format!("{head}\n\nNo errors so far.");
    }
    let mut text = head.to_owned();
    for p in problems.iter().rev() {
        let times = if p.times > 1 { format!(", {} times", p.times) } else { String::new() };
        text += &format!("\n\n{}, BMO {}, {}{times}", p.time, p.version, p.task);
        for line in p.message.lines().chain(p.context.lines()).chain(p.detail.lines()).filter(|l| !l.trim().is_empty()) {
            text += &format!("\n  {line}");
        }
    }
    text
}

pub async fn engine_version(app: &App) -> Option<String> {
    let _engine = app.engine_use.try_read().ok()?;
    let run = app.ytdlp().arg("--version").kill_on_drop(true).output();
    let output = tokio::time::timeout(Duration::from_secs(15), run).await.ok()?.ok()?;
    let version = String::from_utf8_lossy(&output.stdout).trim().to_owned();
    (output.status.success() && !version.is_empty()).then_some(version)
}

fn windows_version() -> String {
    use windows_sys::{Wdk::System::SystemServices::RtlGetVersion, Win32::System::SystemInformation::OSVERSIONINFOW};
    let mut info: OSVERSIONINFOW = unsafe { std::mem::zeroed() };
    info.dwOSVersionInfoSize = std::mem::size_of::<OSVERSIONINFOW>() as u32;
    unsafe { RtlGetVersion(&mut info) };
    // Windows 11 still calls itself 10, but its builds start at 22000.
    let name = if info.dwBuildNumber >= 22000 { 11 } else { info.dwMajorVersion };
    format!("{name} ({})", info.dwBuildNumber)
}

/// Opens a filled-in form on GitHub. Nothing is sent until the person submits it there.
/// Returns false when not everything fitted. The whole log is on the clipboard then.
#[tauri::command]
pub fn send_report(handle: tauri::AppHandle, text: &str) -> Result<bool, String> {
    let (link, complete) = issue_link(text);
    if !complete {
        handle.clipboard().write_text(text).map_err(|e| e.to_string())?;
    }
    handle.opener().open_url(link, None::<&str>).map_err(|e| e.to_string())?;
    Ok(complete)
}

/// The newest problem's message, so a list of reports can be read at a glance.
fn title(text: &str) -> String {
    let newest = text.split("\n\n").nth(1).and_then(|p| p.lines().nth(1)).unwrap_or_default().trim();
    format!("Problem: {}", newest.chars().take(90).collect::<String>())
}

/// The link, and whether the whole text fitted in it.
fn issue_link(text: &str) -> (String, bool) {
    let title = title(text);
    let link = |log: &str| {
        let more = if log == text { "" } else { "\n\n**More** (BMO copied the full log, press Ctrl+V here)\n" };
        let body = format!("**What were you doing?**\n\n\n**What BMO noted**\n```text\n{log}\n```{more}");
        String::from(Url::parse_with_params(ISSUES, [("title", &title), ("body", &body)]).unwrap())
    };
    let parts: Vec<&str> = text.split("\n\n").collect();
    // As many problems as fit, newest first.
    for keep in (2..=parts.len()).rev() {
        let mut log = parts[..keep].join("\n\n");
        if keep < parts.len() {
            log += "\n\n(older problems left out)";
        }
        let link = link(&log);
        if link.len() <= LONGEST_LINK {
            return (link, keep == parts.len());
        }
    }
    // Even one is too much, so cut it short.
    let mut log: String = parts[..parts.len().min(2)].join("\n\n");
    loop {
        let link = link(&log);
        if link.len() <= LONGEST_LINK || log.is_empty() {
            return (link, false);
        }
        log = log.chars().take(log.chars().count() * 9 / 10).collect();
    }
}

#[tauri::command]
pub fn clear_problems() {
    if let Some(log) = LOG.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
        log.problems.clear();
        log.save();
    }
}

/// Bugs in the window itself.
#[tauri::command]
pub fn note_window_problem(detail: &str) {
    note("Window", "Something in BMO's window broke.", detail);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn leaves_out_private_things() {
        for (raw, clean) in [
            ("ERROR: [youtube] dQw4w9WgXcQ: Sign in to confirm", "ERROR: [youtube] <video>: Sign in to confirm"),
            ("ERROR: [youtube:tab] PLabc_-12: Not found", "ERROR: [youtube:tab] <video>: Not found"),
            ("Unsupported URL: https://a.com/me?x=1&y=2 ok", "Unsupported URL: <link> ok"),
            (r"C:\Users\Jan Smit\It's mine.mp4: Invalid data", "<path>: Invalid data"),
            (r"[Errno 13] Permission denied: 'D:\\Films\\My film.mp4'", "[Errno 13] Permission denied: '<path>"),
            (r"file:C:/Users/jan/a b.mkv: No such file", "file:<path>: No such file"),
            (r"\\nas\private\x.mp4: gone", "<path>: gone"),
            ("connect 192.168.1.20 failed, mail me@home.nl", "connect <ip> failed, mail <email>"),
            ("to 2a02:a45f:12ab::1 failed", "to <ip> failed"),
            ("HTTP Error 403: Forbidden", "HTTP Error 403: Forbidden"),
            ("yt-dlp 2026.12.12 at 12:30", "yt-dlp 2026.12.12 at 12:30"),
        ] {
            assert_eq!(scrub(raw), clean);
        }
    }

    #[test]
    fn reports_the_bot_check() {
        let raw = "ERROR: [youtube] dQw4w9WgXcQ: Sign in to confirm you\u{2019}re not a bot. Use --cookies-from-browser or --cookies for the authentication. See https://github.com/yt-dlp/yt-dlp/wiki/FAQ for more";
        let message = crate::friendly_error(raw);
        let text = write_report("BMO", &[problem("Looking up a link", &message, raw)]);
        assert!(text.contains("isn't a bot") && text.contains("[youtube] <video>: Sign in to confirm"));
        assert!(!text.contains("dQw4") && !text.contains("http"));
        let (link, complete) = issue_link(&text);
        assert!(complete && link.contains("title=Problem%3A+YouTube+wants+proof") && link.contains("Sign+in+to+confirm"));
    }

    fn sample(n: usize) -> Problem {
        problem("Download", &format!("Message {n}"), &"ERROR: something odd & long ".repeat(8))
    }

    #[test]
    fn counts_repeats_and_forgets_the_oldest() {
        let file = std::env::temp_dir().join(format!("bmo-problems-{}.json", std::process::id()));
        let mut log = Log { file: file.clone(), problems: Vec::new() };
        (0..KEEP + 5).for_each(|n| log.add(sample(n)));
        log.add(sample(20));
        assert_eq!(log.problems.len(), KEEP);
        assert_eq!((log.problems[KEEP - 1].message.as_str(), log.problems[KEEP - 1].times), ("Message 20", 2));
        let saved: Vec<Problem> = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
        assert_eq!(saved, log.problems);
        std::fs::remove_file(file).unwrap();
    }

    #[test]
    fn links_stay_short_and_keep_the_newest() {
        let problems: Vec<_> = (0..KEEP).map(sample).collect();
        let (link, complete) = issue_link(&write_report("BMO", &problems));
        assert!(!complete && link.len() <= LONGEST_LINK && link.contains("Message+29") && link.contains("left+out"));

        let huge = problem("Download", &"é".repeat(LONGEST), &"ü".repeat(LONGEST));
        let (link, complete) = issue_link(&write_report("BMO", &[huge]));
        assert!(!complete && link.len() <= LONGEST_LINK && link.contains("BMO"));

        assert!(issue_link(&write_report("BMO", &[])).0.contains("No+errors+so+far"));
        assert_eq!((site("https://m.youtube.com/watch?v=x"), site("https://example.com/youtube.com")), ("YouTube", "another site"));
        assert!(windows_version().contains('('));
    }
}
