//! What to do when YouTube thinks this network is a bot: ask less, try once in another
//! way, and otherwise leave it alone for a while.

use crate::{engine, problems, App};
use std::{
    sync::{atomic::{AtomicBool, Ordering}, Mutex},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tokio::sync::Notify;

/// The first wait. Every next one is twice as long, up to four times this.
const WAIT: Duration = Duration::from_secs(if cfg!(debug_assertions) { 8 } else { 5 * 60 });
const UPDATE_AGAIN_AFTER: Duration = Duration::from_secs(60 * 60);
/// YouTube's download links work for about six hours, so this is well within that.
const LOOKUP_KEEPS: Duration = Duration::from_secs(60 * 60);
const LOOKUPS: usize = 5;

struct Lookup {
    url: String,
    at: Instant,
    json: Vec<u8>,
}

#[derive(Default)]
pub struct YouTube {
    until: Mutex<Option<Instant>>,
    strikes: Mutex<u32>,
    changed: Notify,
    /// IPv4 got through where the usual way didn't, so keep using it.
    ipv4: AtomicBool,
    engine_tried: Mutex<Option<Instant>>,
    lookups: Mutex<Vec<Lookup>>,
}

pub fn is_youtube(url: &str) -> bool {
    problems::site(url) != "another site"
}

/// Whether YouTube refused this network, rather than this one video.
pub fn refused(raw: &str) -> bool {
    let lower = raw.to_lowercase();
    ["not a bot", "http error 429", "rate-limited by youtube"].iter().any(|sign| lower.contains(sign))
}

/// Not every network has IPv4. Failing over it says nothing about the video.
pub fn no_connection(raw: &str) -> bool {
    let lower = raw.to_lowercase();
    ["getaddrinfo", "[errno", "[winerror", "timed out", "unreachable"].iter().any(|sign| lower.contains(sign))
}

impl YouTube {
    pub fn until(&self) -> Option<Instant> {
        self.until.lock().unwrap().filter(|until| *until > Instant::now())
    }

    /// The same moment on the clock, in milliseconds, for the window to count down to.
    pub fn until_clock(&self) -> Option<u64> {
        let left = self.until()?.saturating_duration_since(Instant::now());
        Some((SystemTime::now() + left).duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64)
    }

    /// Starts a wait. Several downloads failing together count as one.
    pub fn block(&self) {
        let mut until = self.until.lock().unwrap();
        if until.is_some_and(|until| until > Instant::now()) {
            return;
        }
        // If IPv4 was in use, it has stopped helping.
        self.ipv4.store(false, Ordering::Relaxed);
        let mut strikes = self.strikes.lock().unwrap();
        *until = Some(Instant::now() + WAIT * 2u32.pow((*strikes).min(2)));
        *strikes += 1;
    }

    /// Ends the wait early.
    pub fn try_now(&self) {
        *self.until.lock().unwrap() = None;
        self.changed.notify_waiters();
    }

    /// YouTube answered, so whatever was waiting can go on.
    pub fn answered(&self, over_ipv4: bool) {
        if over_ipv4 {
            self.ipv4.store(true, Ordering::Relaxed);
        }
        *self.strikes.lock().unwrap() = 0;
        self.try_now();
    }

    pub fn prefers_ipv4(&self) -> bool {
        self.ipv4.load(Ordering::Relaxed)
    }

    /// Returns once there's nothing to wait for any more.
    pub async fn wait(&self) {
        loop {
            let changed = self.changed.notified();
            tokio::pin!(changed);
            changed.as_mut().enable();
            let Some(until) = self.until() else { return };
            tokio::select! {
                _ = tokio::time::sleep_until(until.into()) => {}
                _ = changed => {}
            }
        }
    }

    pub fn remember(&self, url: &str, json: Vec<u8>) {
        let mut all = self.lookups.lock().unwrap();
        all.retain(|l| l.url != url && l.at.elapsed() < LOOKUP_KEEPS);
        let excess = (all.len() + 1).saturating_sub(LOOKUPS);
        all.drain(..excess);
        all.push(Lookup { url: url.into(), at: Instant::now(), json });
    }

    /// What was found for this link just now, so YouTube isn't asked twice.
    pub fn recall(&self, url: &str) -> Option<Vec<u8>> {
        let all = self.lookups.lock().unwrap();
        all.iter().find(|l| l.url == url && l.at.elapsed() < LOOKUP_KEEPS).map(|l| l.json.clone())
    }
}

/// Prepares for one more try after a refusal. Returns false when that has no use.
pub async fn recover(app: &App) -> bool {
    // Someone else just tried everything.
    if app.youtube.until().is_some() {
        return false;
    }
    let due = {
        let mut tried = app.youtube.engine_tried.lock().unwrap();
        let due = tried.is_none_or(|at| at.elapsed() > UPDATE_AGAIN_AFTER);
        if due {
            *tried = Some(Instant::now());
        }
        due
    };
    let updated = due && engine::renew(app).await.unwrap_or(false);
    updated || !app.youtube.prefers_ipv4()
}

/// When YouTube may be asked again, or nothing when it isn't refusing.
#[tauri::command]
pub fn youtube_wait(app: tauri::State<'_, App>) -> Option<u64> {
    app.youtube.until_clock()
}

#[tauri::command]
pub fn youtube_try_now(app: tauri::State<'_, App>) {
    app.youtube.try_now();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_a_refused_network_from_a_bad_video() {
        assert!(refused("ERROR: [youtube] x: Sign in to confirm you\u{2019}re not a bot. Use --cookies"));
        assert!(refused("ERROR: unable to download: HTTP Error 429: Too Many Requests"));
        assert!(!refused("ERROR: [youtube] x: Private video. Sign in if you've been granted access"));
        assert!(!refused("ERROR: [youtube] x: Sign in to confirm your age"));
        assert!(is_youtube("https://youtu.be/x") && !is_youtube("https://vimeo.com/1"));
    }

    #[test]
    fn waits_grow_and_an_answer_resets_them() {
        let youtube = YouTube::default();
        let left = |y: &YouTube| y.until().map_or(0.0, |u| (u - Instant::now()).as_secs_f64() / WAIT.as_secs_f64()).round();
        let mut seen = Vec::new();
        for _ in 0..4 {
            youtube.block();
            youtube.block();
            seen.push(left(&youtube));
            youtube.try_now();
        }
        assert_eq!(seen, [1.0, 2.0, 4.0, 4.0]);
        youtube.answered(false);
        assert!(youtube.until().is_none() && !youtube.prefers_ipv4());
        youtube.block();
        assert_eq!(left(&youtube), 1.0);
    }

    #[tokio::test]
    async fn trying_now_wakes_everything_that_waits() {
        let youtube = YouTube::default();
        youtube.wait().await;
        youtube.block();
        let quick = Duration::from_millis(50);
        assert!(tokio::time::timeout(quick, youtube.wait()).await.is_err());
        let soon = async {
            tokio::time::sleep(quick).await;
            youtube.try_now();
        };
        let (a, b, ()) = tokio::join!(
            tokio::time::timeout(quick * 20, youtube.wait()),
            tokio::time::timeout(quick * 20, youtube.wait()),
            soon
        );
        assert!(a.is_ok() && b.is_ok());
    }

    #[test]
    fn keeps_only_the_last_lookups() {
        let youtube = YouTube::default();
        for i in 0..7 {
            youtube.remember(&i.to_string(), vec![i]);
        }
        youtube.remember("6", vec![60]);
        assert_eq!((youtube.recall("1"), youtube.recall("6")), (None, Some(vec![60])));
        assert_eq!(youtube.lookups.lock().unwrap().len(), LOOKUPS);
    }
}
