//! Before 0.3.1, BMO's folder had the name of an early prototype. Carry it over once,
//! so nobody loses their settings or has to download the tools again.

use std::{path::Path, time::Duration};

const BEFORE: &str = "app.siphon.desktop";

/// Must run before anything creates the new folder.
pub fn move_in(identifier: &str) {
    let Some(base) = std::env::var_os("LOCALAPPDATA") else { return };
    let base = Path::new(&base);
    carry_over(&base.join(BEFORE), &base.join(identifier), 20);
}

fn carry_over(old: &Path, new: &Path, tries: u32) {
    if new.exists() || !old.is_dir() {
        return;
    }
    // Right after an update, the previous BMO may need a moment to let go of its files.
    for _ in 0..tries {
        if std::fs::rename(old, new).is_ok() {
            return;
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    // Something is still in use, so take whatever does come along.
    let _ = std::fs::create_dir_all(new);
    for entry in std::fs::read_dir(old).into_iter().flatten().flatten() {
        let _ = std::fs::rename(entry.path(), new.join(entry.file_name()));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn carries_everything_over_once() {
        let root = std::env::temp_dir().join(format!("bmo-moving-{}", std::process::id()));
        let (old, new) = (root.join("old"), root.join("new"));
        std::fs::create_dir_all(old.join("bin")).unwrap();
        std::fs::write(old.join("settings.json"), "mine").unwrap();
        carry_over(&old, &new, 1);
        assert!(!old.exists() && new.join("bin").is_dir());

        // Newer settings are never replaced by old ones.
        std::fs::create_dir_all(&old).unwrap();
        std::fs::write(old.join("settings.json"), "stale").unwrap();
        carry_over(&old, &new, 1);
        assert_eq!(std::fs::read_to_string(new.join("settings.json")).unwrap(), "mine");
        std::fs::remove_dir_all(root).unwrap();
    }
}
