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
    about: &'static str,
    count: usize,
    bytes: u64,
    sha256: &'static str,
}

/// The exact version of the packs, so they can't change behind BMO's back.
const FROM: &str =
    "https://raw.githubusercontent.com/Cyberwizard-V/bmo-ytdownloader/5e36e90302a3955cb271c4248cefedb586c10032/sounds";
const PACKS: [Pack; 4] = [
    Pack {
        id: "memes",
        title: "Memes and comedy",
        about: "Boings, fails, cats and silly voices",
        count: 68,
        bytes: 18_840_814,
        sha256: "e33ce92e1c68c43e09695214840d273f6698ad6b1ad097d699efa26a6c364ca3",
    },
    Pack {
        id: "editing",
        title: "Video editing",
        about: "Whooshes, booms, risers and pops",
        count: 62,
        bytes: 11_954_146,
        sha256: "2f9fe7622f09e17861545015ae7cc29a9ebb0046612043c027a5fc6f2d321208",
    },
    Pack {
        id: "games",
        title: "Games and streams",
        about: "Coins, wins, lasers and an announcer",
        count: 66,
        bytes: 7_374_701,
        sha256: "227a745ad14fe12c630ae0db869a9e158d0928b823a7d203af29c35c1c1c2014",
    },
    Pack {
        id: "glorbi",
        title: "Glorbipack",
        about: "Inspired by GlorbiVT's sound picks",
        count: 80,
        bytes: 17_684_559,
        sha256: "82893bcd5e3faac801b1291b2f3db8391681b7c163743330ec557b06dbc609dd",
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
        let text = std::fs::read_to_string(dir.join(Look::FILE)).ok()?;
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
    about: &'static str,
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

/// Every sound in a folder with its category: the folder's own first, then each subfolder's.
fn audio_in(dir: &Path) -> Vec<(String, PathBuf)> {
    let (folders, files): (Vec<_>, Vec<_>) = inside(dir).into_iter().partition(|p| p.is_dir());
    let loose = files.into_iter().map(|f| (String::new(), f));
    let sorted = folders.into_iter().flat_map(|folder| {
        let category = folder.file_name().unwrap_or_default().to_string_lossy().into_owned();
        inside(&folder).into_iter().filter(|p| p.is_file()).map(move |f| (category.clone(), f))
    });
    loose.chain(sorted).filter(|(_, f)| is_audio(f)).take(MOST).collect()
}

/// How long a plain 16-bit WAV file is, and how loud along the way. Looks at a few
/// small parts instead of the whole file, so a full pack takes no time.
fn wav_shape(path: &Path) -> Option<(f64, Vec<u8>)> {
    use std::io::{Read, Seek, SeekFrom};
    const BARS: u64 = 28;
    if !path.extension()?.eq_ignore_ascii_case("wav") {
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

fn shelves(root: &Path) -> Vec<Shelf> {
    let known = PACKS.iter().map(|p| Shelf {
        id: Some(p.id),
        title: p.title.into(),
        about: p.about,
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
        (!sounds.is_empty()).then(|| Shelf { id: None, title, about: "Your own pack", count: sounds.len(), bytes: 0, look, sounds })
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
    .await?;
    let target = root.join(pack.title);
    tokio::task::spawn_blocking(move || {
        let unpacked = unpack(&temp, &target);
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
        // A crash can't leave half a sound behind under its real name.
        let partial = path.with_extension("partial");
        std::fs::create_dir_all(path.parent().unwrap_or(target)).map_err(|e| e.to_string())?;
        std::io::copy(&mut entry, &mut File::create(&partial).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        std::fs::rename(&partial, &path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// A name Windows accepts for a folder.
fn folder_name(name: &str) -> Result<String, String> {
    let clean: String = name.chars().filter(|c| !c.is_control() && !r#"\/:*?"<>|"#.contains(*c)).take(50).collect();
    let clean = clean.trim_matches(['.', ' ']).to_owned();
    if clean.is_empty() { Err("Give your pack a name first.".into()) } else { Ok(clean) }
}

/// Copies files, or everything in a folder, into a pack. An existing pack gets them added.
/// Returns how many there were.
#[tauri::command]
pub async fn make_pack(handle: AppHandle, name: String, paths: Vec<PathBuf>, look: Option<Look>) -> Result<usize, String> {
    let target = root(&handle)?.join(folder_name(&name)?);
    let made = tokio::task::spawn_blocking(move || {
        let count = collect(&paths, &target)?;
        look.map_or(Ok(()), |look| look.save(&target))?;
        Ok(count)
    });
    made.await.map_err(|e| e.to_string())?
}

/// Finds a pack by its title. Only real folders in the sounds folder count.
fn find_pack(root: &Path, title: &str) -> Result<PathBuf, String> {
    let folder = inside(root).into_iter().find(|p| p.is_dir() && p.file_name().is_some_and(|n| n == title));
    folder.ok_or("That pack is already gone.".into())
}

#[tauri::command]
pub fn style_pack(handle: AppHandle, title: String, look: Look) -> Result<(), String> {
    look.save(&find_pack(&root(&handle)?, &title)?)
}

fn collect(paths: &[PathBuf], target: &Path) -> Result<usize, String> {
    let found: Vec<(String, PathBuf)> = paths
        .iter()
        .flat_map(|p| if p.is_dir() { audio_in(p) } else { vec![(String::new(), p.clone())] })
        .filter(|(_, p)| is_audio(p) && p.metadata().is_ok_and(|m| m.len() <= LARGEST))
        .take(MOST)
        .collect();
    if found.is_empty() {
        return Err("BMO found no sounds there.".into());
    }
    for (category, source) in &found {
        let folder = if category.is_empty() { target.to_owned() } else { target.join(category) };
        let to = unused(&folder.join(source.file_name().unwrap_or_default()));
        std::fs::create_dir_all(&folder)
            .and_then(|_| std::fs::copy(source, to))
            .map_err(|e| format!("Couldn't copy a sound: {e}"))?;
    }
    Ok(found.len())
}

/// Moves a pack to the Recycle Bin, so sounds you added yourself are never lost.
#[tauri::command]
pub async fn remove_pack(handle: AppHandle, title: String) -> Result<(), String> {
    let folder = find_pack(&root(&handle)?, &title)?;
    tokio::task::spawn_blocking(move || throw_away(&folder, recycle)).await.map_err(|e| e.to_string())?
}

/// One sound that's open in an editor keeps Windows from moving the whole folder.
/// Then everything else goes, and you hear which sound is still in use.
fn throw_away(folder: &Path, recycle: impl Fn(&Path) -> Result<(), i32>) -> Result<(), String> {
    let Err(whole) = recycle(folder) else { return Ok(()) };
    let mut stuck = Vec::new();
    let mut codes = vec![whole];
    for (_, sound) in audio_in(folder) {
        if let Err(code) = recycle(&sound) {
            codes.push(code);
            stuck.push(sound.file_stem().unwrap_or_default().to_string_lossy().into_owned());
        }
    }
    if stuck.is_empty() && recycle(folder).is_ok() {
        return Ok(());
    }
    codes.dedup();
    let message = match stuck.as_slice() {
        // The folder itself is held, usually by a window that shows it. It's empty, so the pack is gone.
        [] if audio_in(folder).is_empty() => return Ok(()),
        [one] => format!("\"{one}\" is still open in another program, like your editor. Close it there and remove the pack again."),
        [one, rest @ ..] => {
            let more = rest.len();
            format!("\"{one}\" and {more} more are still open in another program, like your editor. Close it and remove the pack again.")
        }
        [] => "Windows couldn't remove the pack. Close programs that use its sounds and try again.".into(),
    };
    problems::note("Removing a sound pack", &message, &format!("Windows said {codes:?}, {} stuck", stuck.len()));
    Err(message)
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
    what.fFlags = (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI) as u16;
    let code = unsafe { SHFileOperationW(&mut what) };
    if code == 0 && what.fAnyOperationsAborted == 0 {
        Ok(())
    } else {
        Err(code)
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
        std::fs::create_dir_all(source.join("Cats")).unwrap();
        for file in ["b.MP3", "a.wav", "notes.txt", "Cats/meow.ogg"] {
            std::fs::write(source.join(file), "x").unwrap();
        }
        let root = dir.join("root");
        assert_eq!(collect(&[source.clone()], &root.join("Mine")).unwrap(), 3);
        // Adding again never overwrites.
        assert_eq!(collect(&[source.join("a.wav")], &root.join("Mine")).unwrap(), 1);
        assert!(collect(&[source.join("notes.txt")], &root.join("Mine")).is_err());
        let all = shelves(&root);
        assert_eq!(all.iter().filter(|s| s.id.is_some() && s.sounds.is_empty()).count(), PACKS.len());
        let mine: Vec<_> = all.last().unwrap().sounds.iter().map(|s| (s.category.as_str(), s.name.as_str())).collect();
        assert_eq!(mine, [("", "a (2)"), ("", "a"), ("", "b"), ("Cats", "meow")]);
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
        std::fs::create_dir_all(pack.join("Cats")).unwrap();
        for file in ["a.wav", "b.wav", "Cats/meow.wav"] {
            std::fs::write(pack.join(file), "x").unwrap();
        }
        // What Windows does while an editor has b.wav open.
        let held = |path: &Path| match path {
            p if p.ends_with("b.wav") || p.is_dir() => Err(32),
            p => std::fs::remove_file(p).map_err(|_| 1),
        };
        let error = throw_away(&pack, held).unwrap_err();
        assert!(error.starts_with("\"b\" is still open"), "{error}");
        assert_eq!(audio_in(&pack).len(), 1);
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
        assert!(folder_name("../..").is_err());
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
        assert!(!dir.join("out.wav").exists() && !dir.join("to/run.exe").exists());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
