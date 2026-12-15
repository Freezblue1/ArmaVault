//! Where the library lives, per-PC settings for automatic backups, paths the person picked in a
//! dialog (the only places outside the library Rust writes to), and restarting into another library.
//! Round D design §5, §7.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;

pub const LOCATION_FILE: &str = "library-location.json";
const NOT_PICKED: &str = "Not a path you picked";

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BackupError {
    pub at: String,
    pub message: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct BackupSettings {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folder: Option<String>,
    pub every: String,
    pub keep: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_error: Option<BackupError>,
}

impl Default for BackupSettings {
    fn default() -> Self {
        BackupSettings { folder: None, every: "week".into(), keep: 4, last_error: None }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct LibraryConfig {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    pub previous: Vec<String>,
    pub backup: BackupSettings,
}

pub fn location_file(app_data: &Path) -> PathBuf {
    app_data.join(LOCATION_FILE)
}

/// A missing or broken file reads as the defaults.
pub fn read_config(app_data: &Path) -> LibraryConfig {
    std::fs::read_to_string(location_file(app_data))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn write_config(app_data: &Path, c: &LibraryConfig) -> Result<(), String> {
    std::fs::create_dir_all(app_data).map_err(|e| e.to_string())?;
    let file = location_file(app_data);
    let tmp = file.with_extension("json.tmp");
    let json = serde_json::to_string_pretty(c).map_err(|e| e.to_string())?;
    std::fs::write(&tmp, json).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &file).map_err(|e| e.to_string())
}

pub fn has_library(dir: &Path) -> bool {
    dir.join("armory.db").is_file()
}

/// The configured folder when it holds a library; otherwise the default (and whether a moved library went missing).
pub fn pick_library_dir(config: &LibraryConfig, default_dir: &Path) -> (PathBuf, bool) {
    match &config.path {
        Some(p) if has_library(Path::new(p)) => (PathBuf::from(p), false),
        Some(_) => (default_dir.to_path_buf(), true),
        None => (default_dir.to_path_buf(), false),
    }
}

/// Cloud-synced folders: OneDrive, Dropbox, Google Drive, iCloud Drive (by name or under the OneDrive variables).
pub fn is_synced_folder(path: &Path, env: &dyn Fn(&str) -> Option<String>) -> bool {
    let p = norm(path);
    let by_name = p.split('\\').any(|part| {
        part.starts_with("onedrive") || part == "dropbox" || part.starts_with("dropbox (") || part == "google drive"
            || part == "my drive" || part == "icloud drive" || part == "iclouddrive"
    });
    by_name
        || ["OneDrive", "OneDriveConsumer", "OneDriveCommercial"].iter().any(|k| {
            env(k).filter(|v| !v.trim().is_empty()).is_some_and(|root| {
                let r = norm(Path::new(&root));
                p == r || p.starts_with(&format!("{r}\\"))
            })
        })
}

/// Lower-case, backslashes, no trailing separator: Windows paths compare case-insensitively.
pub fn norm(p: &Path) -> String {
    let s = p.to_string_lossy().replace('/', "\\").to_lowercase();
    s.trim_end_matches('\\').to_string()
}

/// Whether `inner` is `outer` itself or a folder or file inside it.
pub fn is_within(inner: &Path, outer: &Path) -> bool {
    let (i, o) = (norm(inner), norm(outer));
    i == o || i.starts_with(&format!("{o}\\"))
}

/// A move target may neither sit inside the library in use nor hold it.
pub fn move_target_ok(current: &Path, dest: &Path) -> Result<(), String> {
    if is_within(dest, current) || is_within(current, dest) {
        return Err("Pick a folder outside the library in use.".into());
    }
    Ok(())
}

/// Whether `p` is one of the old library folders the app moved or restored away from.
pub fn is_previous(config: &LibraryConfig, p: &Path) -> bool {
    config.previous.iter().any(|x| norm(Path::new(x)) == norm(p))
}

/// Paths picked in a dialog this session. A picked folder covers itself and the files directly in it.
#[derive(Default)]
pub struct Grants(Mutex<Vec<(String, bool)>>);

impl Grants {
    pub fn grant_file(&self, p: &Path) {
        self.0.lock().unwrap().push((norm(p), false));
    }
    pub fn grant_folder(&self, p: &Path) {
        self.0.lock().unwrap().push((norm(p), true));
    }
    pub fn is_granted(&self, p: &Path) -> bool {
        let target = norm(p);
        let parent = p.parent().map(norm);
        self.0.lock().unwrap().iter().any(|(g, folder)| {
            *g == target || (*folder && parent.as_deref() == Some(g.as_str()))
        })
    }
    pub fn check(&self, p: &Path) -> Result<(), String> {
        if self.is_granted(p) { Ok(()) } else { Err(NOT_PICKED.into()) }
    }
}

/// E2E switches, honoured only in debug builds.
pub fn debug_env(k: &str) -> Option<String> {
    if !cfg!(debug_assertions) {
        return None;
    }
    std::env::var(k).ok().filter(|v| !v.trim().is_empty())
}

pub fn app_data_dir<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> Result<PathBuf, String> {
    match debug_env("ARMORY_APPDATA_DIR") {
        Some(d) => Ok(PathBuf::from(d)),
        None => app.path().app_data_dir().map_err(|e| e.to_string()),
    }
}

pub struct Resolved {
    pub dir: PathBuf,
    pub moved_missing: bool,
}

static RESOLVED: OnceLock<Resolved> = OnceLock::new();

/// The library folder for this run, decided once at start: the configured location when it holds a
/// library, else the default (`ARMORY_LIBRARY_DIR` in debug builds, else `<app data>/library`).
pub fn resolved<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> Result<&'static Resolved, String> {
    if let Some(r) = RESOLVED.get() {
        return Ok(r);
    }
    let app_data = app_data_dir(app)?;
    let default_dir = debug_env("ARMORY_LIBRARY_DIR").map(PathBuf::from).unwrap_or_else(|| app_data.join("library"));
    let (dir, moved_missing) = pick_library_dir(&read_config(&app_data), &default_dir);
    Ok(RESOLVED.get_or_init(|| Resolved { dir, moved_missing }))
}

/// Total size of the files under a folder.
pub fn dir_bytes(dir: &Path) -> u64 {
    let Ok(rd) = std::fs::read_dir(dir) else { return 0 };
    rd.flatten()
        .map(|e| match e.file_type() {
            Ok(t) if t.is_dir() => dir_bytes(&e.path()),
            Ok(_) => e.metadata().map(|m| m.len()).unwrap_or(0),
            Err(_) => 0,
        })
        .sum()
}

/// Deletes an old library folder the app moved or restored away from; never the current library.
pub fn delete_previous(config: &mut LibraryConfig, current: &Path, path: &Path) -> Result<(), String> {
    if is_within(current, path) {
        return Err("That folder holds the library in use.".into());
    }
    if config.backup.folder.as_deref().is_some_and(|f| is_within(Path::new(f), path)) {
        return Err("That folder holds your automatic backups.".into());
    }
    if !config.previous.iter().any(|p| norm(Path::new(p)) == norm(path)) {
        return Err("That folder isn't one of your old library folders.".into());
    }
    if path.exists() {
        if !has_library(path) {
            return Err("That folder doesn't hold an Armory Codex library.".into());
        }
        std::fs::remove_dir_all(path).map_err(|e| e.to_string())?;
    }
    config.previous.retain(|p| norm(Path::new(p)) != norm(path));
    Ok(())
}

/// Points the config at `new_dir`, remembering the current folder as a previous one.
pub fn switch_config(config: &mut LibraryConfig, current: &Path, new_dir: &Path) {
    let cur = current.to_string_lossy().into_owned();
    config.previous.retain(|p| norm(Path::new(p)) != norm(new_dir));
    if norm(current) != norm(new_dir) && !config.previous.iter().any(|p| norm(Path::new(p)) == norm(current)) {
        config.previous.push(cur);
    }
    config.path = Some(new_dir.to_string_lossy().into_owned());
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

fn filter_name(filter: &str) -> Result<(&'static str, &'static str), String> {
    match filter {
        "png" => Ok(("PNG image", "png")),
        "zip" => Ok(("Armory Codex backup", "zip")),
        _ => Err(format!("Unknown file kind {filter}")),
    }
}

#[tauri::command]
pub async fn pick_save(app: tauri::AppHandle, default_name: String, filter: String) -> Result<Option<String>, String> {
    let forced = debug_env("ARMORY_PICK_SAVE").or_else(|| (filter == "png").then(|| debug_env("ARMORY_EXPORT_PATH")).flatten());
    let path = match forced {
        Some(p) => Some(PathBuf::from(p)),
        None => {
            let (name, ext) = filter_name(&filter)?;
            let a = app.clone();
            blocking(move || {
                Ok(a.dialog().file().set_file_name(&default_name).add_filter(name, &[ext]).blocking_save_file()
                    .and_then(|f| f.into_path().ok()))
            })
            .await?
        }
    };
    Ok(path.map(|p| {
        app.state::<Grants>().grant_file(&p);
        p.to_string_lossy().into_owned()
    }))
}

#[tauri::command]
pub async fn pick_open(app: tauri::AppHandle, filter: String) -> Result<Option<String>, String> {
    let path = match debug_env("ARMORY_PICK_OPEN") {
        Some(p) => Some(PathBuf::from(p)),
        None => {
            let (name, ext) = filter_name(&filter)?;
            let a = app.clone();
            blocking(move || Ok(a.dialog().file().add_filter(name, &[ext]).blocking_pick_file().and_then(|f| f.into_path().ok()))).await?
        }
    };
    Ok(path.map(|p| {
        app.state::<Grants>().grant_file(&p);
        p.to_string_lossy().into_owned()
    }))
}

#[tauri::command]
pub async fn pick_folder(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let path = match debug_env("ARMORY_PICK_FOLDER") {
        Some(p) => {
            std::fs::create_dir_all(&p).map_err(|e| e.to_string())?;
            Some(PathBuf::from(p))
        }
        None => {
            let a = app.clone();
            blocking(move || Ok(a.dialog().file().blocking_pick_folder().and_then(|f| f.into_path().ok()))).await?
        }
    };
    Ok(path.map(|p| {
        app.state::<Grants>().grant_folder(&p);
        p.to_string_lossy().into_owned()
    }))
}

#[tauri::command(async)]
pub fn config_read(app: tauri::AppHandle) -> Result<LibraryConfig, String> {
    Ok(read_config(&app_data_dir(&app)?))
}

fn update_config(app: &tauri::AppHandle, f: impl FnOnce(&mut LibraryConfig) -> Result<(), String>) -> Result<LibraryConfig, String> {
    static LOCK: Mutex<()> = Mutex::new(());
    let _g = LOCK.lock().map_err(|_| "config lock poisoned")?;
    let dir = app_data_dir(app)?;
    let mut c = read_config(&dir);
    f(&mut c)?;
    write_config(&dir, &c)?;
    Ok(c)
}

#[tauri::command(async)]
pub fn config_set_backup(app: tauri::AppHandle, every: String, keep: u32) -> Result<LibraryConfig, String> {
    if !["day", "week", "month"].contains(&every.as_str()) || ![2, 4, 8, 12].contains(&keep) {
        return Err("Unknown backup schedule".into());
    }
    update_config(&app, |c| {
        c.backup.every = every;
        c.backup.keep = keep;
        Ok(())
    })
}

#[tauri::command(async)]
pub fn config_set_backup_folder(app: tauri::AppHandle, path: Option<String>) -> Result<LibraryConfig, String> {
    if let Some(p) = &path {
        app.state::<Grants>().check(Path::new(p))?;
    }
    update_config(&app, |c| {
        c.backup.folder = path;
        c.backup.last_error = None;
        Ok(())
    })
}

#[tauri::command(async)]
pub fn config_set_backup_error(app: tauri::AppHandle, error: Option<BackupError>) -> Result<(), String> {
    update_config(&app, |c| {
        c.backup.last_error = error;
        Ok(())
    })
    .map(|_| ())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviousFolder {
    path: String,
    bytes: u64,
    exists: bool,
}

#[tauri::command(async)]
pub fn library_previous(app: tauri::AppHandle) -> Result<Vec<PreviousFolder>, String> {
    let c = read_config(&app_data_dir(&app)?);
    Ok(c.previous
        .into_iter()
        .map(|p| {
            let dir = PathBuf::from(&p);
            PreviousFolder { bytes: dir_bytes(&dir), exists: has_library(&dir), path: p }
        })
        .collect())
}

#[tauri::command(async)]
pub fn library_delete_previous(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let current = resolved(&app)?.dir.clone();
    update_config(&app, |c| delete_previous(c, &current, Path::new(&path))).map(|_| ())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryInfo {
    path: String,
    bytes: u64,
    moved_missing: bool,
    synced: bool,
}

#[tauri::command(async)]
pub fn library_info(app: tauri::AppHandle) -> Result<LibraryInfo, String> {
    let r = resolved(&app)?;
    let env = |k: &str| std::env::var(k).ok();
    Ok(LibraryInfo {
        path: r.dir.to_string_lossy().into_owned(),
        bytes: dir_bytes(&r.dir),
        moved_missing: r.moved_missing,
        synced: is_synced_folder(&r.dir, &env),
    })
}

/// Switches to another library folder (picked, or made by restore) and restarts into it.
#[tauri::command(async)]
pub fn library_switch(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let new_dir = PathBuf::from(&path);
    // A picked or unpacked folder, or going back to an old library (from the startup error screen).
    if !app.state::<Grants>().is_granted(&new_dir) && !is_previous(&read_config(&app_data_dir(&app)?), &new_dir) {
        return Err(NOT_PICKED.into());
    }
    if !has_library(&new_dir) {
        return Err("That folder doesn't hold an Armory Codex library.".into());
    }
    let current = resolved(&app)?.dir.clone();
    update_config(&app, |c| {
        switch_config(c, &current, &new_dir);
        Ok(())
    })?;
    restart(&app)
}

#[tauri::command(async)]
pub fn app_restart(app: tauri::AppHandle) -> Result<(), String> {
    restart(&app)
}

fn restart(app: &tauri::AppHandle) -> Result<(), String> {
    if let Some(db) = app.try_state::<crate::db::DbState>() {
        db.0.lock().map_err(|_| "database lock poisoned")?.take();
    }
    app.restart()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn no_env(_: &str) -> Option<String> {
        None
    }

    #[test]
    fn config_round_trips_with_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let c = read_config(dir.path());
        assert_eq!(c.backup.every, "week");
        assert_eq!(c.backup.keep, 4);
        assert!(c.path.is_none() && c.previous.is_empty() && c.backup.folder.is_none());
        let mut c2 = c.clone();
        c2.path = Some(r"D:\Мои файлы\Armory Codex".into());
        c2.backup.folder = Some(r"D:\Backups".into());
        c2.backup.last_error = Some(BackupError { at: "2026-12-15".into(), message: "x".into() });
        write_config(dir.path(), &c2).unwrap();
        assert_eq!(read_config(dir.path()), c2);
        let json = std::fs::read_to_string(location_file(dir.path())).unwrap();
        assert!(json.contains("\"lastError\""), "{json}");
    }

    #[test]
    fn broken_or_partial_json_reads_as_defaults() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(location_file(dir.path()), "{ not json").unwrap();
        assert_eq!(read_config(dir.path()), LibraryConfig::default());
        std::fs::write(location_file(dir.path()), r#"{"previous":["C:\\old"]}"#).unwrap();
        let c = read_config(dir.path());
        assert_eq!(c.previous, vec![r"C:\old".to_string()]);
        assert_eq!(c.backup.keep, 4);
    }

    #[test]
    fn uses_the_configured_folder_only_when_it_holds_a_library() {
        let dir = tempfile::tempdir().unwrap();
        let moved = dir.path().join("moved library");
        let default_dir = dir.path().join("library");
        let config = LibraryConfig { path: Some(moved.to_string_lossy().into_owned()), ..Default::default() };
        assert_eq!(pick_library_dir(&config, &default_dir), (default_dir.clone(), true));
        std::fs::create_dir_all(&moved).unwrap();
        std::fs::write(moved.join("armory.db"), b"x").unwrap();
        assert_eq!(pick_library_dir(&config, &default_dir), (moved, false));
        assert_eq!(pick_library_dir(&LibraryConfig::default(), &default_dir), (default_dir, false));
    }

    #[test]
    fn knows_synced_folders() {
        assert!(is_synced_folder(Path::new(r"C:\Users\Miche\OneDrive\Документы\Armory Codex"), &no_env));
        assert!(is_synced_folder(Path::new(r"D:\Dropbox\x"), &no_env));
        assert!(is_synced_folder(Path::new(r"G:\My Drive\lib"), &no_env));
        assert!(!is_synced_folder(Path::new(r"D:\Backups"), &no_env));
        let env = |k: &str| (k == "OneDriveCommercial").then(|| r"C:\Users\Miche\Contoso Ltd".to_string());
        assert!(is_synced_folder(Path::new(r"c:\users\miche\contoso ltd\Lib"), &env));
        assert!(!is_synced_folder(Path::new(r"C:\Users\Miche\Contoso Ltd2\Lib"), &env));
    }

    #[test]
    fn a_picked_folder_covers_only_files_directly_inside_it() {
        let g = Grants::default();
        g.grant_folder(Path::new(r"D:\Backups\Armory"));
        g.grant_file(Path::new(r"C:\Users\Miche\Документы\export.png"));
        assert!(g.is_granted(Path::new(r"d:\backups\armory\a.zip")));
        assert!(g.is_granted(Path::new(r"D:\Backups\Armory")));
        assert!(!g.is_granted(Path::new(r"D:\Backups\Armory\sub\a.zip")));
        assert!(!g.is_granted(Path::new(r"D:\Backups\Armory2\a.zip")));
        assert!(g.is_granted(Path::new(r"C:\Users\Miche\Документы\export.png")));
        assert_eq!(g.check(Path::new(r"C:\Windows\x.png")), Err("Not a path you picked".to_string()));
    }

    #[test]
    fn deleting_a_previous_folder_refuses_the_current_library_and_non_libraries() {
        let dir = tempfile::tempdir().unwrap();
        let current = dir.path().join("current");
        let old = dir.path().join("old");
        let stranger = dir.path().join("stranger");
        for d in [&current, &old, &stranger] {
            std::fs::create_dir_all(d).unwrap();
        }
        std::fs::write(old.join("armory.db"), b"x").unwrap();
        let mut c = LibraryConfig {
            previous: vec![old.to_string_lossy().into(), stranger.to_string_lossy().into(), current.to_string_lossy().into()],
            ..Default::default()
        };
        assert!(delete_previous(&mut c, &current, &current).is_err());
        assert!(delete_previous(&mut c, &current, &stranger).is_err());
        assert!(stranger.exists());
        assert!(delete_previous(&mut c, &current, &dir.path().join("unlisted")).is_err());
        delete_previous(&mut c, &current, &old).unwrap();
        assert!(!old.exists());
        assert_eq!(c.previous.len(), 2);
    }

    #[test]
    fn never_deletes_a_folder_holding_the_library_in_use_or_the_backups() {
        let dir = tempfile::tempdir().unwrap();
        let old = dir.path().join("Armory");
        let current = old.join("New folder");
        std::fs::create_dir_all(current.join("media")).unwrap();
        std::fs::write(old.join("armory.db"), b"x").unwrap();
        std::fs::write(current.join("armory.db"), b"x").unwrap();
        let mut c = LibraryConfig { previous: vec![old.to_string_lossy().into()], ..Default::default() };
        assert!(delete_previous(&mut c, &current, &old).is_err());
        assert!(current.join("media").is_dir());

        let elsewhere = dir.path().join("Elsewhere");
        let lib = dir.path().join("Other");
        std::fs::create_dir_all(elsewhere.join("Backups")).unwrap();
        std::fs::write(elsewhere.join("armory.db"), b"x").unwrap();
        let mut c = LibraryConfig { previous: vec![elsewhere.to_string_lossy().into()], ..Default::default() };
        c.backup.folder = Some(elsewhere.join("Backups").to_string_lossy().into());
        assert!(delete_previous(&mut c, &lib, &elsewhere).is_err());
        assert!(elsewhere.join("Backups").is_dir());
    }

    #[test]
    fn a_move_target_may_not_hold_or_sit_in_the_library() {
        let lib = Path::new(r"D:\Armory");
        assert!(move_target_ok(lib, Path::new(r"D:\Armory\New folder")).is_err());
        assert!(move_target_ok(lib, Path::new(r"d:/armory")).is_err());
        assert!(move_target_ok(Path::new(r"D:\Armory\lib"), Path::new(r"D:\Armory")).is_err());
        assert!(move_target_ok(lib, Path::new(r"D:\Armory Codex")).is_ok());
        assert!(move_target_ok(lib, Path::new(r"E:\Мои\Armory")).is_ok());
    }

    #[test]
    fn switching_back_is_allowed_only_to_a_listed_old_folder() {
        let c = LibraryConfig { previous: vec![r"C:\Users\Miche\AppData\Roaming\x\library".into()], ..Default::default() };
        assert!(is_previous(&c, Path::new(r"c:/users/miche/appdata/roaming/x/library")));
        assert!(!is_previous(&c, Path::new(r"C:\Users\Miche\AppData\Roaming\x")));
    }

    #[test]
    fn switching_remembers_the_old_folder_once() {
        let mut c = LibraryConfig::default();
        switch_config(&mut c, Path::new(r"C:\a"), Path::new(r"D:\b"));
        switch_config(&mut c, Path::new(r"D:\b"), Path::new(r"C:\A"));
        assert_eq!(c.path.as_deref(), Some(r"C:\A"));
        assert_eq!(c.previous, vec![r"D:\b".to_string()]);
    }
}
