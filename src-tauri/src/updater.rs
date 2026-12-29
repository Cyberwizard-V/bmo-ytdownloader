//! Updates BMO itself from its GitHub releases.

use crate::{engine, problems, App};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, State};

const REPO: &str = "Cyberwizard-V/bmo-ytdownloader";
/// The bare program. It is the same one the installer puts in place.
const FILE: &str = "BMO-portable.exe";

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    #[serde(default)]
    body: String,
}

#[derive(Serialize)]
pub struct Update {
    version: String,
    notes: String,
}

fn parse(version: &str) -> Option<[u32; 3]> {
    let parts: Vec<u32> = version.split('.').map(|p| p.parse().ok()).collect::<Option<_>>()?;
    parts.try_into().ok()
}

fn newer(candidate: &str, current: &str) -> bool {
    matches!((parse(candidate), parse(current)), (Some(a), Some(b)) if a > b)
}

/// Returns the latest release when it is newer than the running version.
#[tauri::command]
pub async fn check_app_update(handle: AppHandle) -> Result<Option<Update>, String> {
    let response = engine::client()?
        .get(format!("https://api.github.com/repos/{REPO}/releases/latest"))
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| "Couldn't reach GitHub to check for a new BMO. Try again later.")?;
    let bytes = response.bytes().await.map_err(|e| e.without_url().to_string())?;
    let release: Release = serde_json::from_slice(&bytes).map_err(|_| "GitHub sent an unexpected answer.")?;
    let version = release.tag_name.trim_start_matches('v').to_owned();
    let current = handle.package_info().version.to_string();
    Ok(newer(&version, &current).then_some(Update { version, notes: release.body }))
}

/// Downloads and verifies the given version, swaps it in and restarts.
#[tauri::command]
pub async fn install_app_update(handle: AppHandle, app: State<'_, App>, version: String) -> Result<(), String> {
    // The version becomes part of a web address, so accept nothing but numbers.
    if parse(&version).is_none() {
        return Err("Invalid version.".into());
    }
    let _guard = app.installing.try_lock().map_err(|_| "An update is already running.")?;
    if !app.jobs.lock().unwrap().is_empty() {
        return Err("Wait for running downloads to finish, then update.".into());
    }
    let _packs = app.packing.try_lock().map_err(|_| "Wait for the sound pack to finish, then update.")?;
    let dir = app.bin.with_file_name("update");
    tokio::fs::create_dir_all(&dir).await.map_err(|e| e.to_string())?;
    let base = format!("https://github.com/{REPO}/releases/download/v{version}");
    let fresh = dir.join(FILE);
    engine::fetch_verified(
        &engine::client()?,
        "BMO",
        &format!("{base}/{FILE}"),
        &format!("{base}/SHA256SUMS.txt"),
        &fresh,
        |received, total| {
            let _ = handle.emit("app-update", if total > 0 { received * 100 / total } else { 0 });
        },
    )
    .await
    .inspect_err(|e| problems::note("Updating BMO", e, ""))?;
    if !app.jobs.lock().unwrap().is_empty() {
        return Err("A download started meanwhile. Update again when it finishes.".into());
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    swap(&fresh, &exe).map_err(|e| {
        format!("Couldn't replace {}: {e}. You can get the new version from github.com/{REPO}/releases.", exe.display())
    })
    .inspect_err(|e| problems::note("Updating BMO", e, ""))?;
    note_installed_version(&exe, &version);
    handle.request_restart();
    Ok(())
}

fn old_copy(exe: &Path) -> PathBuf {
    let mut name = exe.as_os_str().to_owned();
    name.push(".old");
    name.into()
}

/// Windows won't overwrite a running program but does allow renaming it.
fn swap(fresh: &Path, exe: &Path) -> std::io::Result<()> {
    let old = old_copy(exe);
    if old.exists() {
        std::fs::remove_file(&old)?;
    }
    std::fs::rename(exe, &old)?;
    if let Err(e) = std::fs::copy(fresh, exe) {
        let _ = std::fs::remove_file(exe);
        std::fs::rename(&old, exe)?;
        return Err(e);
    }
    let _ = std::fs::remove_file(fresh);
    Ok(())
}

/// Keeps the version shown in Windows' list of apps right for installed copies.
fn note_installed_version(exe: &Path, version: &str) {
    if exe.with_file_name("uninstall.exe").is_file() {
        let key = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\BMO";
        let mut reg = std::process::Command::new(crate::system_tool("reg.exe"));
        reg.args(["add", key, "/v", "DisplayVersion", "/d", version, "/f"]);
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(&mut reg, 0x0800_0000);
        let _ = reg.status();
    }
}

/// Removes the previous version once its process has fully ended.
pub fn clean_up() {
    std::thread::spawn(|| {
        let Ok(exe) = std::env::current_exe() else { return };
        let old = old_copy(&exe);
        for _ in 0..20 {
            if !old.exists() || std::fs::remove_file(&old).is_ok() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(500));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_versions_as_numbers() {
        assert!(newer("0.10.0", "0.9.9"));
        assert!(!newer("0.2.0", "0.2.0"));
        assert!(!newer("0.1.9", "0.2.0"));
        assert!(!newer("../evil", "0.2.0"));
    }

    #[test]
    fn swapping_replaces_and_keeps_the_old_copy() {
        let dir = std::env::temp_dir().join(format!("bmo-swap-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let (fresh, exe) = (dir.join("new"), dir.join("app.exe"));
        std::fs::write(&fresh, "new").unwrap();
        std::fs::write(&exe, "old").unwrap();
        swap(&fresh, &exe).unwrap();
        assert_eq!(std::fs::read_to_string(&exe).unwrap(), "new");
        assert_eq!(std::fs::read_to_string(old_copy(&exe)).unwrap(), "old");
        // A failed copy must leave the working version in place.
        assert!(swap(&dir.join("missing"), &exe).is_err());
        assert_eq!(std::fs::read_to_string(&exe).unwrap(), "new");
        std::fs::remove_dir_all(dir).unwrap();
    }
}
