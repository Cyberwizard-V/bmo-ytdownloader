//! Sound packs to drag into a video editor. A pack is just a folder of sounds in
//! `Music\BMO sounds`, and its subfolders are the categories. They live there, and not
//! in BMO's own folder, because an editor keeps using the files after you drop them.

use crate::{download::unused, engine, problems, App};
use serde::{Deserialize, Serialize};
use std::{
    fs::File,
    path::{Component, Path, PathBuf},
};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;

struct Pack {
    id: &'static str,
    /// Also the name of its folder.
    title: &'static str,
    /// What it's for, because the title is a joke.
    kind: &'static str,
    /// What's in it.
    about: &'static str,
    count: usize,
    bytes: u64,
    sha256: &'static str,
}

/// The exact version of the packs, so they can't change behind BMO's back.
const FROM: &str =
    "https://raw.githubusercontent.com/Cyberwizard-V/bmo-ytdownloader/ce82897bc185b85277bd87cdcd4c05ea3fc7da96/sounds";
const PACKS: [Pack; 4] = [
    Pack {
        id: "memes",
        title: "Technically Funny",
        kind: "Memes and comedy",
        about: "Boings, fails, cats and silly voices",
        count: 66,
        bytes: 20_607_677,
        sha256: "584454c9a4a8da462d1b3a3d8b7f51c23de55c45cd9f755747f388fdd163eccb",
    },
    Pack {
        id: "editing",
        title: "Fix It in Post",
        kind: "Video editing",
        about: "Whooshes, booms, risers and pops",
        count: 62,
        bytes: 18_129_155,
        sha256: "caa6d91386339a736fd081a85e60a89e186e989b051fcc0bec615db8008efe61",
    },
    Pack {
        id: "games",
        title: "Skill Issue",
        kind: "Games and streams",
        about: "Coins, wins, lasers and an announcer",
        count: 64,
        bytes: 12_064_859,
        sha256: "ecc7ae593ebc33867d6353327912a17208f312b265a7bf3639263a1b63f055c5",
    },
    Pack {
        id: "glorbi",
        title: "Glorbipack",
        kind: "Inspired by GlorbiVT",
        about: "Adventures, memes, animals and horror",
        count: 76,
        bytes: 20_259_380,
        sha256: "49840d1d90c70ea26e5e8166e87db1142b5fe92917aced34074c9b3b641bc36b",
    },
];

const AUDIO: [&str; 9] = ["wav", "mp3", "ogg", "flac", "m4a", "aac", "opus", "aif", "aiff"];
/// Far more than a sound effect needs. Someone's whole music library shouldn't fit.
const MOST: usize = 1000;
const LARGEST: u64 = 60 * 1024 * 1024;

#[derive(Debug, PartialEq, Serialize)]
pub struct Sound {
    path: PathBuf,
    name: String,
    /// The subfolder it's in, if any.
    category: String,
    seconds: Option<f64>,
    /// How loud it is along the way, to draw it. Empty when that isn't quick to tell.
    shape: Vec<u8>,
}

/// What someone picked for the cartridge of their own pack. Kept in the pack's folder.
#[derive(Clone, Debug, Default, PartialEq, Deserialize, Serialize)]
pub struct Look {
    icon: String,
    color: String,
}

impl Look {
    const FILE: &str = "pack.json";

    fn of(dir: &Path) -> Option<Look> {
        use std::io::Read;
        let mut text = String::new();
        File::open(dir.join(Look::FILE)).ok()?.take(1000).read_to_string(&mut text).ok()?;
        serde_json::from_str::<Look>(&text).ok().filter(Look::plain)
    }

    /// Both are single words that the window knows. The rest is nonsense from an edited file.
    fn plain(&self) -> bool {
        [&self.icon, &self.color].iter().all(|w| (1..=20).contains(&w.len()) && w.bytes().all(|b| b.is_ascii_lowercase()))
    }

    fn save(&self, dir: &Path) -> Result<(), String> {
        if !self.plain() {
            return Err("BMO doesn't know that icon or color.".into());
        }
        let text = serde_json::to_string(self).map_err(|e| e.to_string())?;
        std::fs::write(dir.join(Look::FILE), text).map_err(|e| format!("Couldn't save the look of your pack: {e}"))
    }
}

#[derive(Serialize)]
pub struct Shelf {
    /// Set for the packs BMO can download.
    id: Option<&'static str>,
    title: String,
    kind: &'static str,
    about: String,
    count: usize,
    bytes: u64,
    /// Only packs of your own have one.
    look: Option<Look>,
    /// Empty when the pack isn't installed.
    sounds: Vec<Sound>,
}

#[derive(Clone, Serialize)]
struct Progress {
    id: &'static str,
    percent: f64,
}

fn root(handle: &AppHandle) -> Result<PathBuf, String> {
    let music = handle.path().audio_dir().map_err(|_| "Windows doesn't say where your Music folder is.")?;
    Ok(music.join("BMO sounds"))
}

fn is_audio(path: &Path) -> bool {
    path.extension().is_some_and(|e| AUDIO.iter().any(|a| e.eq_ignore_ascii_case(a)))
}

/// The files and folders directly inside, by name. Hidden ones are none of BMO's business.
fn inside(dir: &Path) -> Vec<PathBuf> {
    let mut all: Vec<PathBuf> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| !e.file_name().to_string_lossy().starts_with('.'))
        .map(|e| e.path())
        .collect();
    all.sort_by_key(|p| p.to_string_lossy().to_lowercase());
    all
}

/// Every sound in a pack with its category, the folder's own first. Unpacking a ZIP often
/// puts everything one folder deeper, and those sounds should still show up.
fn audio_in(dir: &Path) -> Vec<(String, PathBuf)> {
    let mut all = everything(dir);
    all.sort_by_key(|(category, _)| !category.is_empty());
    all.truncate(MOST);
    all
}

/// Every sound at any depth, with the folder it's directly in. Doesn't follow links to other places.
fn walk(dir: &Path, category: &str, depth: usize, found: &mut Vec<(String, PathBuf)>) {
    for path in inside(dir) {
        let Ok(kind) = path.symlink_metadata() else { continue };
        if kind.is_dir() && !kind.is_symlink() && depth > 0 {
            let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
            walk(&path, &name, depth - 1, found);
        } else if kind.is_file() && is_audio(&path) {
            found.push((category.into(), path));
        }
    }
}

fn everything(dir: &Path) -> Vec<(String, PathBuf)> {
    let mut found = Vec::new();
    walk(dir, "", 8, &mut found);
    found
}

/// How long a plain 16-bit WAV file is, and how loud along the way. Looks at a few
/// small parts instead of the whole file, so a full pack takes no time.
fn wav_shape(path: &Path) -> Option<(f64, Vec<u8>)> {
    use std::io::{Read, Seek, SeekFrom};
    use std::os::windows::fs::MetadataExt;
    use windows_sys::Win32::Storage::FileSystem::*;
    const ONLY_ONLINE: u32 = FILE_ATTRIBUTE_OFFLINE | FILE_ATTRIBUTE_RECALL_ON_OPEN | FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS;
    const BARS: u64 = 28;
    if !path.extension()?.eq_ignore_ascii_case("wav") {
        return None;
    }
    // OneDrive can keep a file only online. Reading it would download the whole thing.
    if path.metadata().ok()?.file_attributes() & ONLY_ONLINE != 0 {
        return None;
    }
    let mut file = File::open(path).ok()?;
    let length = file.metadata().ok()?.len();
    let mut head = [0u8; 44];
    file.read_exact(&mut head).ok()?;
    let rate = u32::from_le_bytes(head[28..32].try_into().ok()?);
    let bits = u16::from_le_bytes([head[34], head[35]]);
    if &head[..4] != b"RIFF" || &head[36..40] != b"data" || rate == 0 || bits != 16 {
        return None;
    }
    let bar = |n: u64| {
        let mut part = Vec::new();
        // Samples are two bytes, so start on an even one.
        file.seek(SeekFrom::Start(44 + (length - 44) * n / BARS / 2 * 2)).ok()?;
        (&file).take(4096).read_to_end(&mut part).ok()?;
        let peak = part.chunks_exact(2).map(|s| i16::from_le_bytes([s[0], s[1]]).unsigned_abs()).max();
        Some((peak.unwrap_or(0) / 129).min(255) as u8)
    };
    Some(((length - 44) as f64 / rate as f64, (0..BARS).map_while(bar).collect()))
}

fn sounds_in(dir: &Path) -> Vec<Sound> {
    audio_in(dir)
        .into_iter()
        .map(|(category, path)| {
            let (seconds, shape) = wav_shape(&path).unzip();
            let name = path.file_stem().unwrap_or_default().to_string_lossy().into_owned();
            Sound { name, category, seconds, shape: shape.unwrap_or_default(), path }
        })
        .collect()
}

/// Says what's in a pack of your own, from the names of its folders.
fn about(sounds: &[Sound]) -> String {
    let mut names: Vec<&str> = sounds.iter().map(|s| s.category.as_str()).filter(|c| !c.is_empty()).collect();
    names.dedup();
    match names.as_slice() {
        [] => "From sounds on your PC".into(),
        [one] => one.to_string(),
        [first @ .., last] if first.len() < 3 => format!("{} and {last}", first.join(", ")),
        [a, b, ..] => format!("{a}, {b} and more"),
    }
}

fn shelves(root: &Path) -> Vec<Shelf> {
    let known = PACKS.iter().map(|p| Shelf {
        id: Some(p.id),
        title: p.title.into(),
        kind: p.kind,
        about: p.about.into(),
        count: p.count,
        bytes: p.bytes,
        look: None,
        sounds: sounds_in(&root.join(p.title)),
    });
    let own = inside(root).into_iter().filter(|p| p.is_dir()).filter_map(|dir| {
        let title = dir.file_name()?.to_string_lossy().into_owned();
        if PACKS.iter().any(|p| p.title.eq_ignore_ascii_case(&title)) {
            return None;
        }
        let sounds = sounds_in(&dir);
        let look = Look::of(&dir);
        (!sounds.is_empty()).then(|| Shelf { id: None, title, kind: "Your own pack", about: about(&sounds), count: sounds.len(), bytes: 0, look, sounds })
    });
    known.chain(own).collect()
}

#[tauri::command]
pub async fn sound_packs(handle: AppHandle) -> Result<Vec<Shelf>, String> {
    let root = root(&handle)?;
    tokio::task::spawn_blocking(move || shelves(&root)).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn install_pack(handle: AppHandle, app: State<'_, App>, id: String) -> Result<(), String> {
    let pack = PACKS.iter().find(|p| p.id == id).ok_or("BMO doesn't know that pack.")?;
    // One at a time keeps this simple, and they're small.
    let _turn = app.packing.lock().await;
    let report = |percent| {
        let _ = handle.emit("pack", Progress { id: pack.id, percent });
    };
    get(pack, &root(&handle)?, report).await.inspect_err(|e| problems::note("Getting a sound pack", e, pack.id))
}

async fn get(pack: &Pack, root: &Path, report: impl Fn(f64)) -> Result<(), String> {
    std::fs::create_dir_all(root).map_err(|e| format!("Couldn't make a folder for the sounds: {e}"))?;
    let temp = root.join(format!(".{}.download", pack.id));
    let url = format!("{FROM}/{}.zip", pack.id);
    engine::fetch_checked(&engine::client()?, pack.title, &url, pack.sha256, &temp, |received, _| {
        report((received as f64 / pack.bytes as f64 * 100.0).min(100.0));
    })
    .await
    .inspect_err(|_| drop(std::fs::remove_file(&temp)))?;
    let target = root.join(pack.title);
    // Hidden until it's complete, so half a pack never looks like a whole one.
    let staging = root.join(format!(".{}.unpacking", pack.id));
    tokio::task::spawn_blocking(move || {
        let _ = std::fs::remove_dir_all(&staging);
        let unpacked = unpack(&temp, &staging).and_then(|_| settle(&staging, &target));
        let _ = std::fs::remove_dir_all(&staging);
        let _ = std::fs::remove_file(&temp);
        unpacked
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| format!("Couldn't unpack the sounds: {e}"))
}

fn unpack(archive: &Path, target: &Path) -> Result<(), String> {
    let mut zip = zip::ZipArchive::new(File::open(archive).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    for index in 0..zip.len() {
        let mut entry = zip.by_index(index).map_err(|e| e.to_string())?;
        let Some(name) = entry.enclosed_name().filter(|n| is_audio(n)) else { continue };
        let path = target.join(name);
        std::fs::create_dir_all(path.parent().unwrap_or(target)).map_err(|e| e.to_string())?;
        std::io::copy(&mut entry, &mut File::create(&path).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Moves an unpacked pack into place. When part of it is already there, only what's missing.
fn settle(staging: &Path, target: &Path) -> Result<(), String> {
    // A virus scanner or OneDrive often holds a new file for just a moment, and then the folder can't move.
    for wait in [0, 200, 400, 800] {
        std::thread::sleep(std::time::Duration::from_millis(wait));
        if target.exists() {
            break;
        }
        if std::fs::rename(staging, target).is_ok() {
            return Ok(());
        }
    }
    for (category, sound) in everything(staging) {
        let to = target.join(category).join(sound.file_name().unwrap_or_default());
        if !to.exists() {
            std::fs::create_dir_all(to.parent().unwrap_or(target)).map_err(|e| e.to_string())?;
            std::fs::rename(sound, to).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// A name Windows accepts for a folder.
fn folder_name(name: &str) -> Result<String, String> {
    let clean: String = name.chars().filter(|c| !c.is_control() && !r#"\/:*?"<>|"#.contains(*c)).take(50).collect();
    let clean = clean.trim_matches(['.', ' ']).to_owned();
    let stem = clean.split('.').next().unwrap_or_default().trim().to_ascii_uppercase();
    let numbered = |word: &str| stem.strip_prefix(word).is_some_and(|n| n.len() == 1 && n != "0" && n.as_bytes()[0].is_ascii_digit());
    if clean.is_empty() {
        Err("Give your pack a name first.".into())
    } else if ["CON", "PRN", "AUX", "NUL"].contains(&stem.as_str()) || numbered("COM") || numbered("LPT") {
        Err(format!("Windows keeps the name \"{clean}\" for itself. Pick another one."))
    } else {
        Ok(clean)
    }
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Made {
    /// Can differ from what was typed, because Windows doesn't allow every character.
    title: String,
    count: usize,
    /// Sounds left out for being too big, or too many.
    skipped: usize,
}

/// Copies files, or everything in a folder, into a pack. With a look it's a new pack,
/// and without one the sounds are added to a pack you already have.
#[tauri::command]
pub async fn make_pack(handle: AppHandle, app: State<'_, App>, name: String, paths: Vec<PathBuf>, look: Option<Look>) -> Result<Made, String> {
    // Not while a pack is being removed, and BMO doesn't update halfway through.
    let _turn = app.packing.lock().await;
    let root = root(&handle)?;
    // A pack you already have can be a folder you put there yourself, with any name.
    let title = if look.is_some() { folder_name(&name)? } else { find_pack(&root, &name)?.file_name().unwrap_or_default().to_string_lossy().into_owned() };
    if PACKS.iter().any(|p| p.title.eq_ignore_ascii_case(&title)) {
        return Err(format!("BMO already has a pack called {title}. Pick another name."));
    }
    if look.is_some() && find_pack(&root, &title).is_ok_and(|p| !everything(&p).is_empty()) {
        return Err(format!("You already have a pack called {title}. Open it and press Add sounds."));
    }
    let target = root.join(&title);
    let made = tokio::task::spawn_blocking(move || {
        let (count, skipped) = collect(&paths, &target)?;
        look.map_or(Ok(()), |look| look.save(&target))?;
        Ok(Made { title, count, skipped })
    });
    made.await.map_err(|e| e.to_string())?
}

/// Finds a pack by its title. Only real folders in the sounds folder count.
fn find_pack(root: &Path, title: &str) -> Result<PathBuf, String> {
    let folder = inside(root).into_iter().find(|p| p.is_dir() && p.file_name().is_some_and(|n| n.eq_ignore_ascii_case(title)));
    folder.ok_or("That pack is already gone.".into())
}

#[tauri::command]
pub fn style_pack(handle: AppHandle, title: String, look: Look) -> Result<(), String> {
    look.save(&find_pack(&root(&handle)?, &title)?)
}

/// Returns how many were copied and how many left out.
fn collect(paths: &[PathBuf], target: &Path) -> Result<(usize, usize), String> {
    let all: Vec<(String, PathBuf)> = paths
        .iter()
        .flat_map(|p| if p.is_dir() { everything(p) } else { vec![(String::new(), p.clone())] })
        .filter(|(_, p)| is_audio(p))
        .collect();
    let fits = |p: &Path| p.metadata().is_ok_and(|m| m.len() <= LARGEST);
    let found: Vec<_> = all.iter().filter(|(_, p)| fits(p)).take(MOST).collect();
    if found.is_empty() {
        let why = if all.is_empty() { "BMO found no sounds there." } else { "Those sounds are too big for a pack. 60 MB is the most." };
        return Err(why.into());
    }
    let mut copied = Vec::new();
    for (category, source) in &found {
        let folder = if category.is_empty() { target.to_owned() } else { target.join(category) };
        let to = unused(&folder.join(source.file_name().unwrap_or_default()));
        copied.push(to.clone());
        if let Err(e) = std::fs::create_dir_all(&folder).and_then(|_| std::fs::copy(source, to)) {
            // Or trying again would add these a second time.
            copied.iter().for_each(|c| drop(std::fs::remove_file(c)));
            return Err(format!("Couldn't copy a sound: {e}"));
        }
    }
    Ok((found.len(), all.len() - found.len()))
}

/// Moves a pack to the Recycle Bin, so sounds you added yourself are never lost.
#[tauri::command]
pub async fn remove_pack(handle: AppHandle, app: State<'_, App>, title: String) -> Result<(), String> {
    // Not while it's being installed, or already being removed.
    let _turn = app.packing.lock().await;
    let folder = find_pack(&root(&handle)?, &title)?;
    // The window that picks files can leave BMO "in" a pack, and Windows doesn't move a folder that's in use.
    let _ = std::env::set_current_dir(std::env::temp_dir());
    tokio::task::spawn_blocking(move || throw_away(&folder, recycle)).await.map_err(|e| e.to_string())?
}

/// Windows asked whether to delete for good, and the answer was no.
const CANCELLED: i32 = 1223;

/// One sound that's open in an editor keeps Windows from moving the whole folder.
/// Then everything else goes, and you hear which sound is still in use.
fn throw_away(folder: &Path, recycle: impl Fn(&Path) -> Result<(), i32>) -> Result<(), String> {
    let mut codes = Vec::new();
    // A virus scanner or the player often holds a file for just a moment.
    for wait in [0, 200, 400] {
        std::thread::sleep(std::time::Duration::from_millis(wait));
        match recycle(folder) {
            Ok(()) => return Ok(()),
            Err(CANCELLED) => return Err("Nothing was removed.".into()),
            Err(code) => codes.push(code),
        }
    }
    for (_, sound) in everything(folder) {
        match recycle(&sound) {
            Ok(()) => {}
            Err(CANCELLED) => return Err("BMO stopped removing. The rest of the pack is still here.".into()),
            Err(code) => codes.push(code),
        }
    }
    let stuck = everything(folder);
    let Some((_, first)) = stuck.first() else {
        // Only an empty folder can be left now, held by a window that shows it.
        let _ = recycle(folder);
        return Ok(());
    };
    codes.dedup();
    // The name of a sound is private, so the log only gets the numbers.
    let what = format!("Windows said {codes:?}, {} stuck", stuck.len());
    problems::note("Removing a sound pack", "Windows couldn't remove some of the sounds.", &what);
    let name = first.file_stem().unwrap_or_default().to_string_lossy();
    let which = match stuck.len() {
        1 => format!("\"{name}\""),
        n => format!("\"{name}\" and {} more", n - 1),
    };
    // Sharing and lock violations.
    Err(if codes.iter().any(|c| [32, 33].contains(c)) {
        format!("Another program still uses {which}, probably your editor. Close it and remove the pack again.")
    } else {
        format!("Windows couldn't remove {which}. Restart BMO and your editor, then try again.")
    })
}

/// The error is the code Windows gave.
fn recycle(path: &Path) -> Result<(), i32> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::Shell::*;
    // A list of paths, ended by an empty one.
    let from: Vec<u16> = path.as_os_str().encode_wide().chain([0, 0]).collect();
    let mut what: SHFILEOPSTRUCTW = unsafe { std::mem::zeroed() };
    what.wFunc = FO_DELETE;
    what.pFrom = from.as_ptr();
    what.fFlags = (FOF_ALLOWUNDO | FOF_WANTNUKEWARNING | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI) as u16;
    let code = unsafe { SHFileOperationW(&mut what) };
    match code {
        0 if what.fAnyOperationsAborted == 0 => Ok(()),
        0 => Err(CANCELLED),
        code => Err(code),
    }
}

#[tauri::command]
pub fn open_sounds(handle: AppHandle) -> Result<(), String> {
    let root = root(&handle)?;
    std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    handle.opener().open_path(root.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}

/// The window may only touch sounds from the packs, whatever it asks for.
fn allowed(root: &Path, path: &Path) -> Result<(), String> {
    let plain = path.components().all(|c| c != Component::ParentDir);
    if plain && path.starts_with(root) && is_audio(path) && path.is_file() {
        Ok(())
    } else {
        Err("That sound was moved or deleted.".into())
    }
}

/// The sound itself, for listening and for drawing its shape.
#[tauri::command]
pub async fn read_sound(handle: AppHandle, path: PathBuf) -> Result<tauri::ipc::Response, String> {
    allowed(&root(&handle)?, &path)?;
    if path.metadata().is_ok_and(|m| m.len() > LARGEST) {
        return Err("That sound is too big to play here.".into());
    }
    tokio::fs::read(path).await.map(tauri::ipc::Response::new).map_err(|e| e.to_string())
}

/// Drags the real file out of the window. Returns when it's dropped or cancelled.
#[tauri::command]
pub async fn drag_sound(window: tauri::WebviewWindow, path: PathBuf) -> Result<(), String> {
    allowed(&root(window.app_handle())?, &path)?;
    let (done, ended) = tokio::sync::oneshot::channel();
    let source = window.clone();
    // Windows only lets the thread that owns the window start a drag.
    window
        .run_on_main_thread(move || {
            let icon = drag::Image::Raw(include_bytes!("../icons/64x64.png").to_vec());
            let result = drag::start_drag(&source, drag::DragItem::Files(vec![path]), icon, |_, _| {}, Default::default());
            let _ = done.send(result.map_err(|e| e.to_string()));
        })
        .map_err(|e| e.to_string())?;
    let result = ended.await.map_err(|e| e.to_string())?;
    result.inspect_err(|e| problems::note("Dragging a sound", "Dragging the sound didn't work.", e))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("bmo-sounds-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn folders_become_packs_and_subfolders_categories() {
        let dir = folder("shelves");
        let source = dir.join("source");
        std::fs::create_dir_all(source.join("Cats/Loud")).unwrap();
        for file in ["b.MP3", "a.wav", "notes.txt", "Cats/meow.ogg", "Cats/Loud/roar.wav"] {
            std::fs::write(source.join(file), "x").unwrap();
        }
        let root = dir.join("root");
        assert_eq!(collect(&[source.clone()], &root.join("Mine")).unwrap(), (4, 0));
        // Adding again never overwrites.
        assert_eq!(collect(&[source.join("a.wav")], &root.join("Mine")).unwrap(), (1, 0));
        assert!(collect(&[source.join("notes.txt")], &root.join("Mine")).is_err());
        let all = shelves(&root);
        assert_eq!(all.iter().filter(|s| s.id.is_some() && s.sounds.is_empty()).count(), PACKS.len());
        let mine: Vec<_> = all.last().unwrap().sounds.iter().map(|s| (s.category.as_str(), s.name.as_str())).collect();
        assert_eq!(mine, [("", "a (2)"), ("", "a"), ("", "b"), ("Cats", "meow"), ("Loud", "roar")]);
        // An unpacked ZIP is often a folder in a folder.
        std::fs::create_dir_all(root.join("Zip/Zip/Dogs")).unwrap();
        std::fs::write(root.join("Zip/Zip/Dogs/woof.mp3"), "x").unwrap();
        let zip = shelves(&root).pop().unwrap();
        assert_eq!((zip.title.as_str(), zip.sounds[0].category.as_str(), zip.sounds.len()), ("Zip", "Dogs", 1));
        assert_eq!(zip.about, "Dogs");
        assert_eq!(all.last().unwrap().about, "Cats and Loud");
        std::fs::remove_dir_all(dir).unwrap();
    }

    /// Run with `--ignored` after changing the packs: it downloads all of them.
    #[tokio::test]
    #[ignore]
    async fn packs_install_and_go_to_the_recycle_bin() {
        let root = folder("packs");
        for pack in &PACKS {
            get(pack, &root, |_| {}).await.unwrap();
        }
        let started = std::time::Instant::now();
        for shelf in shelves(&root) {
            assert_eq!(shelf.sounds.len(), shelf.count, "{}", shelf.title);
            assert!(shelf.sounds.iter().all(|s| s.seconds.is_some_and(|s| s > 0.02) && s.shape.len() == 28 && !s.category.is_empty()));
        }
        println!("Listing took {:?}", started.elapsed());
        assert_eq!(std::fs::read_dir(&root).unwrap().count(), PACKS.len());
        for pack in &PACKS {
            recycle(&root.join(pack.title)).unwrap();
        }
        assert_eq!(std::fs::read_dir(&root).unwrap().count(), 0);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_sound_in_use_doesnt_keep_the_rest() {
        let root = folder("in-use");
        let pack = root.join("Mine");
        std::fs::create_dir_all(pack.join("Cats/deep")).unwrap();
        for file in ["a.wav", "b.wav", "Cats/meow.wav", "Cats/deep/er.wav"] {
            std::fs::write(pack.join(file), "x").unwrap();
        }
        // What Windows does while an editor has b.wav open.
        let held = |path: &Path| match path {
            p if p.ends_with("b.wav") || p.is_dir() => Err(32),
            p => std::fs::remove_file(p).map_err(|_| 1),
        };
        let error = throw_away(&pack, held).unwrap_err();
        assert!(error.contains("still uses \"b\","), "{error}");
        assert_eq!(everything(&pack).len(), 1);
        assert_eq!(throw_away(&pack, |_| Err(CANCELLED)).unwrap_err(), "Nothing was removed.");
        throw_away(&pack, recycle).unwrap();
        assert!(!pack.exists());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn looks_are_kept_and_checked() {
        let dir = folder("look");
        let look = |icon: &str, color: &str| Look { icon: icon.into(), color: color.into() };
        assert_eq!(Look::of(&dir), None);
        look("ghost", "purple").save(&dir).unwrap();
        assert_eq!(Look::of(&dir), Some(look("ghost", "purple")));
        assert!(look("ghost", "red;x").save(&dir).is_err() && look("", "red").save(&dir).is_err());
        std::fs::write(dir.join(Look::FILE), "{\"icon\":\"<b>\",\"color\":\"red\"}").unwrap();
        assert_eq!(Look::of(&dir), None);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn names_are_safe_folders() {
        assert_eq!(folder_name(" ..\\glorbi: pack?. ").unwrap(), "glorbi pack");
        for bad in ["../..", "con", "NUL.fx", "Com1"] {
            assert!(folder_name(bad).is_err(), "{bad}");
        }
        assert!(folder_name("Console").is_ok() && folder_name("Comedy").is_ok() && folder_name("com10").is_ok());
    }

    #[test]
    fn only_sounds_from_the_packs() {
        let dir = folder("allowed");
        let (root, sound) = (dir.join("root"), dir.join("root/p/a.wav"));
        std::fs::create_dir_all(sound.parent().unwrap()).unwrap();
        for file in [&sound, &dir.join("secret.wav"), &root.join("p/a.txt")] {
            std::fs::write(file, "x").unwrap();
        }
        assert!(allowed(&root, &sound).is_ok());
        for bad in [root.join("../secret.wav"), dir.join("secret.wav"), root.join("p/a.txt"), root.join("p/gone.wav")] {
            assert!(allowed(&root, &bad).is_err());
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn unpacks_sounds_and_nothing_else() {
        use std::io::Write;
        let dir = folder("unpack");
        let archive = dir.join("pack.zip");
        let mut zip = zip::ZipWriter::new(File::create(&archive).unwrap());
        for name in ["Cats/meow.wav", "run.exe", "../out.wav"] {
            zip.start_file(name, zip::write::SimpleFileOptions::default()).unwrap();
            zip.write_all(b"x").unwrap();
        }
        zip.finish().unwrap();
        unpack(&archive, &dir.join("to")).unwrap();
        assert_eq!(audio_in(&dir.join("to")).len(), 1);
        // Only what's missing is added to a pack that's partly there.
        let pack = dir.join("pack");
        std::fs::create_dir_all(pack.join("Cats")).unwrap();
        std::fs::write(pack.join("Cats/meow.wav"), "mine").unwrap();
        std::fs::create_dir_all(dir.join("to/Dogs")).unwrap();
        std::fs::write(dir.join("to/Dogs/bark.wav"), "x").unwrap();
        settle(&dir.join("to"), &pack).unwrap();
        assert_eq!(audio_in(&pack).len(), 2);
        assert_eq!(std::fs::read(pack.join("Cats/meow.wav")).unwrap(), b"mine");
        assert!(!dir.join("out.wav").exists() && !dir.join("to/run.exe").exists());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
