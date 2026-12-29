//! Settings live in a file so the window, quick downloads and agents all share them.

use crate::{download::AudioFormat, App};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Clone, Copy, PartialEq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Video,
    Audio,
}

#[derive(Clone, Copy, PartialEq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Sound {
    Pop,
    Game,
    Chime,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    /// Where finished downloads go.
    pub dir: PathBuf,
    pub kind: Kind,
    /// Highest video quality to pick; none means the best available.
    pub res: Option<u32>,
    pub audio: AudioFormat,
    /// Start downloading as soon as a link is pasted.
    pub quick: bool,
    /// Megabytes per second for each download; 0 means unlimited.
    pub speed_limit: u32,
    pub parallel: usize,
    /// Give each playlist its own folder.
    pub playlist_folder: bool,
    pub check_updates: bool,
    pub boot_animation: bool,
    pub agents: bool,
    /// Dress up on the days of Christmas.
    pub christmas: bool,
    /// Play something when a download or conversion is done.
    pub sound: bool,
    pub sound_kind: Sound,
    /// Soft pops and clicks for what you press.
    pub ui_sounds: bool,
    /// 0 to 100.
    pub volume: u8,
}

pub const MAX_PARALLEL: usize = 5;

impl Default for Settings {
    fn default() -> Self {
        Self {
            dir: PathBuf::new(),
            kind: Kind::Video,
            res: Some(1080),
            audio: AudioFormat::Mp3,
            quick: false,
            speed_limit: 0,
            parallel: 3,
            playlist_folder: true,
            check_updates: true,
            boot_animation: true,
            agents: false,
            christmas: true,
            sound: true,
            sound_kind: Sound::Pop,
            ui_sounds: true,
            volume: 60,
        }
    }
}

impl Settings {
    pub fn load(file: &std::path::Path, downloads: PathBuf) -> Self {
        let mut settings: Self =
            std::fs::read(file).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default();
        if settings.dir.as_os_str().is_empty() {
            settings.dir = downloads;
        }
        settings
    }

    pub fn check(&self) -> Result<(), String> {
        if !self.dir.is_absolute() {
            return Err("Choose a full folder path to save to, such as D:\\Videos.".into());
        }
        if !(1..=MAX_PARALLEL).contains(&self.parallel) {
            return Err(format!("Downloads at the same time must be between 1 and {MAX_PARALLEL}."));
        }
        if self.volume > 100 {
            return Err("The volume goes from 0 to 100.".into());
        }
        Ok(())
    }
}

/// Saves the settings and tells the window about them.
pub fn apply(handle: &AppHandle, settings: Settings) -> Result<(), String> {
    settings.check()?;
    let app = handle.state::<App>();
    let failed = |e: std::io::Error| format!("Couldn't save the settings: {e}");
    let text = serde_json::to_vec_pretty(&settings).map_err(|e| e.to_string())?;
    // Write beside the real file and swap, so a crash can't leave half a file.
    let temp = app.settings_file.with_extension("tmp");
    let mut current = app.settings.lock().unwrap();
    std::fs::create_dir_all(app.settings_file.parent().unwrap()).map_err(failed)?;
    std::fs::write(&temp, text).and_then(|_| std::fs::rename(&temp, &app.settings_file)).map_err(failed)?;
    *current = settings.clone();
    drop(current);
    // More room may have opened up for waiting downloads.
    app.slots.recheck();
    let _ = handle.emit("settings", settings);
    Ok(())
}

#[derive(Serialize)]
pub struct Loaded {
    settings: Settings,
    /// False until something is saved, so older choices can be carried over once.
    saved: bool,
    version: String,
    exe: PathBuf,
}

#[tauri::command]
pub fn get_settings(handle: AppHandle, app: State<'_, App>) -> Loaded {
    Loaded {
        settings: app.settings(),
        saved: app.settings_file.is_file(),
        version: handle.package_info().version.to_string(),
        exe: std::env::current_exe().unwrap_or_default(),
    }
}

#[tauri::command]
pub fn save_settings(handle: AppHandle, settings: Settings) -> Result<(), String> {
    apply(&handle, settings)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn older_or_partial_files_get_defaults() {
        let settings: Settings = serde_json::from_str(r#"{"res": null, "quick": true, "gone": 1}"#).unwrap();
        assert_eq!(settings, Settings { res: None, quick: true, ..Default::default() });
    }

    #[test]
    fn ui_sounds_are_on_until_turned_off() {
        // What 0.3.2 saved, before this setting existed.
        let mut older = serde_json::to_value(Settings { sound: false, volume: 25, ..Default::default() }).unwrap();
        older.as_object_mut().unwrap().remove("ui_sounds").unwrap();
        let settings: Settings = serde_json::from_value(older.clone()).unwrap();
        assert_eq!(settings, Settings { sound: false, volume: 25, ui_sounds: true, ..Default::default() });
        older["ui_sounds"] = false.into();
        assert!(!serde_json::from_value::<Settings>(older).unwrap().ui_sounds);
    }

    #[test]
    fn refuses_unusable_values() {
        let good = Settings { dir: "C:\\x".into(), ..Default::default() };
        assert!(good.check().is_ok());
        assert!(Settings { dir: "x".into(), ..good.clone() }.check().is_err());
        assert!(Settings { volume: 101, ..good.clone() }.check().is_err());
        assert!(Settings { parallel: 0, ..good }.check().is_err());
    }
}
