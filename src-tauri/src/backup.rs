//! Backup zips, restoring into a new folder, copying the library for a move, and checking a
//! library before switching to it (Round D design §5, §7). Long jobs report `job-progress` events
//! and stop when `job_cancel` is called.

use crate::library::{debug_env, norm, read_config, app_data_dir, has_library, move_target_ok, Grants};
use crate::media::is_media_path;
use rusqlite::{Connection, OpenFlags};
use serde::Serialize;
use std::collections::HashMap;
use std::fs::File;
use std::io::{BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{Emitter, Manager};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

pub const NOT_A_BACKUP: &str = "Not an Armory Codex backup";
const CANCELLED: &str = "Cancelled";
const DAMAGED: &str = "This backup is damaged and can’t be restored.";

#[derive(Default)]
pub struct Jobs(Mutex<HashMap<String, Arc<AtomicBool>>>);

impl Jobs {
    fn start(&self, job: &str) -> Arc<AtomicBool> {
        let flag = Arc::new(AtomicBool::new(false));
        self.0.lock().unwrap().insert(job.to_string(), flag.clone());
        flag
    }
    fn end(&self, job: &str) {
        self.0.lock().unwrap().remove(job);
    }
}

fn partial(p: &Path) -> PathBuf {
    let mut s = p.as_os_str().to_owned();
    s.push(".partial");
    PathBuf::from(s)
}

pub fn options(method: CompressionMethod) -> SimpleFileOptions {
    SimpleFileOptions::default().compression_method(method).large_file(true)
}

/// Writes `dest` via `dest.partial`: the database copy and manifest (deflated), then each picture (stored).
/// Removes `db_copy` whatever happens. Returns how many picture originals were missing.
pub fn write_zip(
    dest: &Path,
    db_copy: &Path,
    manifest_json: &str,
    media_dir: &Path,
    files: &[String],
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(u64, u64),
) -> Result<u64, String> {
    let tmp = partial(dest);
    let result = (|| -> Result<u64, String> {
        let total = files.len() as u64 + 1;
        let mut zip = ZipWriter::new(BufWriter::new(File::create(&tmp).map_err(|e| e.to_string())?));
        zip.start_file("armory.db", options(CompressionMethod::Deflated)).map_err(|e| e.to_string())?;
        std::io::copy(&mut File::open(db_copy).map_err(|e| e.to_string())?, &mut zip).map_err(|e| e.to_string())?;
        zip.start_file("backup.json", options(CompressionMethod::Deflated)).map_err(|e| e.to_string())?;
        zip.write_all(manifest_json.as_bytes()).map_err(|e| e.to_string())?;
        progress(1, total);
        let mut missing = 0;
        for (i, rel) in files.iter().enumerate() {
            if cancel.load(Ordering::Relaxed) {
                return Err(CANCELLED.into());
            }
            if !is_media_path(rel) {
                progress(i as u64 + 2, total);
                continue;
            }
            match File::open(media_dir.join(rel)) {
                Ok(mut f) => {
                    zip.start_file(format!("media/{rel}"), options(CompressionMethod::Stored)).map_err(|e| e.to_string())?;
                    std::io::copy(&mut f, &mut zip).map_err(|e| e.to_string())?;
                }
                Err(_) if !rel.starts_with("thumbs/") => missing += 1,
                Err(_) => {}
            }
            progress(i as u64 + 2, total);
        }
        // On disk before the rename: a drive pulled right after must not leave a broken .zip under the final name.
        let file = zip.finish().map_err(|e| e.to_string())?.into_inner().map_err(|e| e.to_string())?;
        file.sync_all().map_err(|e| e.to_string())?;
        Ok(missing)
    })();
    let _ = std::fs::remove_file(db_copy);
    match result {
        Ok(missing) => {
            std::fs::rename(&tmp, dest).map_err(|e| {
                let _ = std::fs::remove_file(&tmp);
                e.to_string()
            })?;
            Ok(missing)
        }
        Err(e) => {
            let _ = std::fs::remove_file(&tmp);
            Err(e)
        }
    }
}

/// The manifest of a backup, or an error when the file isn't one.
pub fn read_manifest(path: &Path) -> Result<serde_json::Value, String> {
    let mut zip = ZipArchive::new(File::open(path).map_err(|e| e.to_string())?).map_err(|_| NOT_A_BACKUP.to_string())?;
    let mut s = String::new();
    zip.by_name("backup.json").map_err(|_| NOT_A_BACKUP.to_string())?.read_to_string(&mut s).map_err(|_| NOT_A_BACKUP.to_string())?;
    let v: serde_json::Value = serde_json::from_str(&s).map_err(|_| NOT_A_BACKUP.to_string())?;
    if v.get("format").and_then(|f| f.as_u64()) != Some(1) {
        return Err(NOT_A_BACKUP.into());
    }
    zip.by_name("armory.db").map_err(|_| NOT_A_BACKUP.to_string())?;
    Ok(v)
}

/// A new folder name beside the library: `library-restored-2026-12-15`, then ` (2)`, ….
pub fn restore_dir(parent: &Path, day: &str) -> PathBuf {
    let base = format!("library-restored-{day}");
    let first = parent.join(&base);
    if !first.exists() {
        return first;
    }
    (2..).map(|n| parent.join(format!("{base} ({n})"))).find(|p| !p.exists()).unwrap()
}

/// Unpacks the database and pictures (nothing else) into `dir`; returns how many pictures lack a file.
pub fn extract_zip(path: &Path, dir: &Path, cancel: &AtomicBool, progress: &mut dyn FnMut(u64, u64)) -> Result<u64, String> {
    read_manifest(path)?;
    let mut zip = ZipArchive::new(File::open(path).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    std::fs::create_dir_all(dir.join("media")).map_err(|e| e.to_string())?;
    let total = zip.len() as u64;
    for i in 0..zip.len() {
        if cancel.load(Ordering::Relaxed) {
            return Err(CANCELLED.into());
        }
        let mut f = zip.by_index(i).map_err(|e| e.to_string())?;
        let name = f.name().to_string();
        let out = if name == "armory.db" {
            Some(dir.join("armory.db"))
        } else {
            name.strip_prefix("media/").filter(|rel| is_media_path(rel)).map(|rel| dir.join("media").join(rel))
        };
        if let Some(out) = out {
            if let Some(p) = out.parent() {
                std::fs::create_dir_all(p).map_err(|e| e.to_string())?;
            }
            let mut w = BufWriter::new(File::create(&out).map_err(|e| e.to_string())?);
            std::io::copy(&mut f, &mut w).map_err(|e| e.to_string())?;
            w.flush().map_err(|e| e.to_string())?;
        }
        progress(i as u64 + 1, total);
    }
    if !has_library(dir) || !check_library(dir).ok {
        return Err(DAMAGED.into());
    }
    missing_pictures(dir)
}

/// Pictures the library's database names whose original file isn't in its media folder.
pub fn missing_pictures(dir: &Path) -> Result<u64, String> {
    let c = Connection::open_with_flags(dir.join("armory.db"), OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|e| e.to_string())?;
    let mut stmt = c
        .prepare("SELECT sha256, ext FROM media m WHERE EXISTS (SELECT 1 FROM card_media cm WHERE cm.media_id = m.id)")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .map_err(|e| e.to_string())?;
    let mut missing = 0;
    for row in rows {
        let (sha, ext) = row.map_err(|e| e.to_string())?;
        if sha.len() < 2 || !crate::media::original_path(&dir.join("media"), &sha, &ext).is_file() {
            missing += 1;
        }
    }
    Ok(missing)
}

/// Copies the library into an empty folder: `db_copy` (already in `dest`) becomes `armory.db`, then the pictures.
pub fn copy_library(
    dest: &Path,
    db_copy: &Path,
    media_dir: &Path,
    files: &[String],
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(u64, u64),
) -> Result<(), String> {
    let others = std::fs::read_dir(dest)
        .map_err(|e| e.to_string())
        .map(|rd| rd.flatten().filter(|e| norm(&e.path()) != norm(db_copy)).count());
    match others {
        Ok(0) => {}
        Ok(_) => {
            let _ = std::fs::remove_file(db_copy);
            return Err("Pick an empty folder for the library.".into());
        }
        Err(e) => {
            let _ = std::fs::remove_file(db_copy);
            return Err(e);
        }
    }
    // From here on everything in `dest` is ours: on failure it all goes, the picked folder stays.
    let result = (|| -> Result<(), String> {
        let total = files.len() as u64;
        for (i, rel) in files.iter().enumerate() {
            if cancel.load(Ordering::Relaxed) {
                return Err(CANCELLED.into());
            }
            if !is_media_path(rel) {
                continue;
            }
            let from = media_dir.join(rel);
            if let Some(meta) = std::fs::metadata(&from).ok().filter(|m| m.is_file()) {
                let to = dest.join("media").join(rel);
                std::fs::create_dir_all(to.parent().unwrap()).map_err(|e| e.to_string())?;
                let copied = std::fs::copy(&from, &to).map_err(|e| e.to_string())?;
                if copied != meta.len() || std::fs::metadata(&to).map(|m| m.len()).ok() != Some(meta.len()) {
                    return Err(format!("{rel} wasn’t copied whole"));
                }
            }
            progress(i as u64 + 1, total);
        }
        std::fs::create_dir_all(dest.join("media")).map_err(|e| e.to_string())?;
        std::fs::rename(db_copy, dest.join("armory.db")).map_err(|e| e.to_string())?;
        let check = check_library(dest);
        if !check.ok {
            return Err(format!(
                "The copy in {} didn’t check out ({}). Your library stays where it is.",
                dest.display(),
                check.error.unwrap_or_default()
            ));
        }
        Ok(())
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(db_copy);
        let _ = std::fs::remove_dir_all(dest.join("media"));
        for f in ["armory.db", "armory.db-wal", "armory.db-shm", "armory.db-journal"] {
            let _ = std::fs::remove_file(dest.join(f));
        }
    }
    result
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Check {
    ok: bool,
    schema: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

/// Opens a library read-only: integrity check and schema version.
pub fn check_library(dir: &Path) -> Check {
    let bad = |e: String| Check { ok: false, schema: 0, error: Some(e) };
    if !has_library(dir) {
        return bad("No armory.db in that folder".into());
    }
    let c = match Connection::open_with_flags(dir.join("armory.db"), OpenFlags::SQLITE_OPEN_READ_ONLY) {
        Ok(c) => c,
        Err(e) => return bad(e.to_string()),
    };
    let integrity: Result<String, _> = c.query_row("PRAGMA integrity_check", [], |r| r.get(0));
    let schema: Result<i64, _> = c.query_row("PRAGMA user_version", [], |r| r.get(0));
    match (integrity, schema) {
        (Ok(i), Ok(s)) if i == "ok" => Check { ok: true, schema: s, error: None },
        (Err(e), _) | (_, Err(e)) => bad(e.to_string()),
        (Ok(i), Ok(_)) => bad(i),
    }
}

/// A `YYYY-MM-DD` day, as the page passes for a restore folder's name.
pub fn valid_day(day: &str) -> bool {
    day.len() == 10 && day.bytes().enumerate().all(|(i, b)| if i == 4 || i == 7 { b == b'-' } else { b.is_ascii_digit() })
}

/// The database copy of a backup is `<zip>.db.partial`, beside the zip.
pub fn db_copy_of_backup(dest: &Path, db_copy: &Path) -> bool {
    norm(db_copy) == format!("{}.db.partial", norm(dest))
}

/// The database copy of a move is `<folder>\armory.db.partial`.
pub fn db_copy_of_move(dest: &Path, db_copy: &Path) -> bool {
    norm(db_copy) == norm(&dest.join("armory.db.partial"))
}

/// Where the page asks for a copy of the database to go.
#[derive(Debug, PartialEq)]
pub enum DbCopy {
    Snapshot,
    Backup(PathBuf),
    Move(PathBuf),
    Other,
}

pub fn db_copy_target(library: &Path, dest: &Path) -> DbCopy {
    if dest.components().any(|c| matches!(c, std::path::Component::ParentDir)) {
        return DbCopy::Other;
    }
    let (Some(parent), Some(name)) = (dest.parent(), dest.file_name()) else { return DbCopy::Other };
    let name = name.to_string_lossy();
    if norm(parent) == norm(&library.join("snapshots")) {
        DbCopy::Snapshot
    } else if name == "armory.db.partial" {
        DbCopy::Move(parent.to_path_buf())
    } else if let Some(zip) = name.strip_suffix(".db.partial").filter(|z| z.to_lowercase().ends_with(".zip")) {
        DbCopy::Backup(parent.join(zip))
    } else {
        DbCopy::Other
    }
}

/// Only automatic backups and the app's leftovers may be removed from the backup folder.
pub fn removable_backup_name(name: &str) -> bool {
    if name.contains(['/', '\\']) || name.contains("..") {
        return false;
    }
    let auto = name
        .strip_prefix("Armory Codex auto-backup ")
        .and_then(|r| r.strip_suffix(".zip"))
        .is_some_and(|d| d.len() == 10 && d.bytes().enumerate().all(|(i, b)| if i == 4 || i == 7 { b == b'-' } else { b.is_ascii_digit() }));
    auto || (name.starts_with("Armory Codex") && name.ends_with(".partial"))
}

// ---- Commands -------------------------------------------------------------------------------

#[derive(Serialize, Clone)]
struct JobProgress<'a> {
    job: &'a str,
    done: u64,
    total: u64,
}

fn backup_folder(app: &tauri::AppHandle) -> Result<Option<String>, String> {
    Ok(read_config(&app_data_dir(app)?).backup.folder)
}

/// A backup may go to a picked file or into the configured automatic-backup folder.
fn may_write_backup(app: &tauri::AppHandle, dest: &Path) -> Result<(), String> {
    if app.state::<Grants>().is_granted(dest) {
        return Ok(());
    }
    match (backup_folder(app)?, dest.parent()) {
        (Some(f), Some(parent)) if norm(Path::new(&f)) == norm(parent) => Ok(()),
        _ => Err("Not a path you picked".into()),
    }
}

fn media_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(crate::fs::resolve_library_dir(app)?.join("media"))
}

async fn run_job<T: Send + 'static>(
    app: tauri::AppHandle,
    job: String,
    f: impl FnOnce(&AtomicBool, &mut dyn FnMut(u64, u64)) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let flag = app.state::<Jobs>().start(&job);
    let a = app.clone();
    let j = job.clone();
    let out = tauri::async_runtime::spawn_blocking(move || {
        let mut progress = |done: u64, total: u64| {
            let _ = a.emit("job-progress", JobProgress { job: &j, done, total });
        };
        f(&flag, &mut progress)
    })
    .await
    .map_err(|e| e.to_string())?;
    app.state::<Jobs>().end(&job);
    out
}

#[tauri::command]
pub async fn backup_write(
    app: tauri::AppHandle,
    dest: String,
    db_copy: String,
    manifest_json: String,
    media_files: Vec<String>,
    job: String,
) -> Result<serde_json::Value, String> {
    let dest = PathBuf::from(dest);
    let db_copy = PathBuf::from(db_copy);
    // Nothing the page names is deleted unless it is this backup's own database copy.
    if !db_copy_of_backup(&dest, &db_copy) {
        return Err("Not this backup's database copy".into());
    }
    may_write_backup(&app, &dest)?;
    let media = media_dir(&app)?;
    let missing = run_job(app, job, move |cancel, progress| {
        write_zip(&dest, &db_copy, &manifest_json, &media, &media_files, cancel, progress)
    })
    .await?;
    Ok(serde_json::json!({ "missing": missing }))
}

#[tauri::command]
pub async fn backup_inspect(app: tauri::AppHandle, path: String) -> Result<Option<serde_json::Value>, String> {
    app.state::<Grants>().check(Path::new(&path))?;
    Ok(tauri::async_runtime::spawn_blocking(move || read_manifest(Path::new(&path)).ok()).await.map_err(|e| e.to_string())?)
}

#[tauri::command]
pub async fn backup_extract(app: tauri::AppHandle, path: String, day: String, job: String) -> Result<serde_json::Value, String> {
    app.state::<Grants>().check(Path::new(&path))?;
    if !valid_day(&day) {
        return Err("Not a day".into());
    }
    let library = crate::fs::resolve_library_dir(&app)?;
    let parent = library.parent().ok_or("The library folder has no parent folder")?.to_path_buf();
    let dir = restore_dir(&parent, &day);
    let d = dir.clone();
    let result = run_job(app.clone(), job, move |cancel, progress| extract_zip(Path::new(&path), &d, cancel, progress)).await;
    match result {
        Ok(missing) => {
            app.state::<Grants>().grant_folder(&dir);
            app.state::<Extracted>().0.lock().unwrap().push(norm(&dir));
            Ok(serde_json::json!({ "dir": dir.to_string_lossy(), "missing": missing }))
        }
        Err(e) => {
            let _ = std::fs::remove_dir_all(&dir);
            Err(e)
        }
    }
}

#[tauri::command]
pub async fn library_copy(app: tauri::AppHandle, dest: String, db_copy: String, media_files: Vec<String>, job: String) -> Result<(), String> {
    let dest = PathBuf::from(dest);
    let db_copy = PathBuf::from(db_copy);
    if !db_copy_of_move(&dest, &db_copy) {
        return Err("Not this move's database copy".into());
    }
    app.state::<Grants>().check(&dest)?;
    move_target_ok(&crate::fs::resolve_library_dir(&app)?, &dest)?;
    let media = media_dir(&app)?;
    run_job(app, job, move |cancel, progress| copy_library(&dest, &db_copy, &media, &media_files, cancel, progress)).await
}

/// Folders `backup_extract` made this session: the only ones `restore_discard` may remove.
#[derive(Default)]
pub struct Extracted(pub Mutex<Vec<String>>);

/// Removes a folder a backup was unpacked into, when the owner didn't go ahead with it.
#[tauri::command]
pub async fn restore_discard(app: tauri::AppHandle, dir: String) -> Result<(), String> {
    let dir = PathBuf::from(dir);
    let key = norm(&dir);
    {
        let state = app.state::<Extracted>();
        let mut made = state.0.lock().unwrap();
        if !made.contains(&key) {
            return Err("Not a folder this app unpacked".into());
        }
        made.retain(|d| *d != key);
    }
    if norm(&crate::fs::resolve_library_dir(&app)?) == key {
        return Err("That's the library in use.".into());
    }
    tauri::async_runtime::spawn_blocking(move || std::fs::remove_dir_all(&dir).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

/// May the page have a copy of the database written to `dest`? Snapshots, a backup's or a move's copy.
pub fn may_copy_db(app: &tauri::AppHandle, dest: &Path) -> Result<(), String> {
    let library = crate::fs::resolve_library_dir(app)?;
    match db_copy_target(&library, dest) {
        DbCopy::Snapshot => Ok(()),
        DbCopy::Backup(zip) => may_write_backup(app, &zip),
        DbCopy::Move(dir) => {
            app.state::<Grants>().check(&dir)?;
            move_target_ok(&library, &dir)
        }
        DbCopy::Other => Err("Not a path you picked".into()),
    }
}

#[tauri::command]
pub async fn library_check(dir: String) -> Result<Check, String> {
    tauri::async_runtime::spawn_blocking(move || Ok(check_library(Path::new(&dir)))).await.map_err(|e| e.to_string())?
}

#[derive(Serialize)]
pub struct FolderFile {
    name: String,
    bytes: u64,
}

/// Files directly in the automatic-backup folder (or a picked folder); an error when it isn't there.
#[tauri::command]
pub async fn folder_list(app: tauri::AppHandle, path: String) -> Result<Vec<FolderFile>, String> {
    let p = PathBuf::from(&path);
    let allowed = app.state::<Grants>().is_granted(&p) || backup_folder(&app)?.is_some_and(|f| norm(Path::new(&f)) == norm(&p));
    if !allowed {
        return Err("Not a folder you picked".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let rd = std::fs::read_dir(&p).map_err(|e| e.to_string())?;
        Ok(rd
            .flatten()
            .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
            .map(|e| FolderFile { name: e.file_name().to_string_lossy().into_owned(), bytes: e.metadata().map(|m| m.len()).unwrap_or(0) })
            .collect())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Removes an old automatic backup (or a leftover) from the automatic-backup folder; nothing else.
#[tauri::command(async)]
pub fn folder_remove(app: tauri::AppHandle, folder: String, name: String) -> Result<(), String> {
    let Some(f) = backup_folder(&app)? else { return Err("No automatic-backup folder".into()) };
    if norm(Path::new(&f)) != norm(Path::new(&folder)) || !removable_backup_name(&name) {
        return Err("Only old automatic backups can be removed".into());
    }
    std::fs::remove_file(Path::new(&folder).join(name)).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn job_cancel(app: tauri::AppHandle, job: String) {
    if let Some(flag) = app.state::<Jobs>().0.lock().unwrap().get(&job) {
        flag.store(true, Ordering::Relaxed);
    }
}

#[tauri::command(async)]
pub fn show_in_folder(path: String) -> Result<(), String> {
    if debug_env("ARMORY_LIBRARY_DIR").is_some() {
        return Ok(()); // E2E: no Explorer windows
    }
    tauri_plugin_opener::reveal_item_in_dir(path).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const SHA: &str = "ab00000000000000000000000000000000000000000000000000000000000001";

    fn library(dir: &Path) -> (PathBuf, PathBuf) {
        let media = dir.join("media");
        std::fs::create_dir_all(media.join("ab")).unwrap();
        std::fs::create_dir_all(media.join("thumbs")).unwrap();
        std::fs::write(media.join(format!("ab/{SHA}.jpg")), vec![7u8; 5000]).unwrap();
        std::fs::write(media.join(format!("thumbs/{SHA}_320.jpg")), vec![3u8; 100]).unwrap();
        let db = dir.join("armory.db");
        let c = crate::db::open_connection(db.to_str().unwrap()).unwrap();
        c.execute_batch(&format!(
            "CREATE TABLE media (id TEXT, sha256 TEXT, ext TEXT);
             CREATE TABLE card_media (id TEXT, media_id TEXT);
             INSERT INTO media VALUES ('m1', '{SHA}', 'jpg');
             INSERT INTO card_media VALUES ('cm1', 'm1');
             PRAGMA user_version = 9;"
        ))
        .unwrap();
        (db, media)
    }

    fn copy_db(db: &Path, to: &Path) {
        let c = crate::db::open_connection(db.to_str().unwrap()).unwrap();
        crate::db::backup_to(&c, to.to_str().unwrap()).unwrap();
    }

    fn files() -> Vec<String> {
        vec![format!("ab/{SHA}.jpg"), format!("thumbs/{SHA}_320.jpg"), format!("thumbs/{SHA}_1600.jpg"), "../evil.txt".into()]
    }

    #[test]
    fn writes_a_backup_and_restores_the_same_files() {
        let tmp = tempfile::tempdir().unwrap();
        let lib = tmp.path().join("Мой library");
        let (db, media) = library(&lib);
        let out = tmp.path().join("out folder");
        std::fs::create_dir_all(&out).unwrap();
        let dest = out.join("Armory Codex backup 2026-12-15.zip");
        let copy = out.join("Armory Codex backup 2026-12-15.zip.db.partial");
        copy_db(&db, &copy);
        let mut seen = vec![];
        let missing = write_zip(&dest, &copy, r#"{"format":1,"schema":9}"#, &media, &files(), &AtomicBool::new(false), &mut |d, t| seen.push((d, t))).unwrap();
        assert_eq!(missing, 0);
        assert!(dest.is_file() && !copy.exists() && !partial(&dest).exists());
        assert_eq!(seen.last(), Some(&(5, 5)));

        let mut zip = ZipArchive::new(File::open(&dest).unwrap()).unwrap();
        let entry = zip.by_name(&format!("media/ab/{SHA}.jpg")).unwrap();
        assert_eq!(entry.compression(), CompressionMethod::Stored);
        drop(entry);
        assert_eq!(zip.by_name("armory.db").unwrap().compression(), CompressionMethod::Deflated);
        assert!(zip.by_name("media/../evil.txt").is_err());
        assert_eq!(read_manifest(&dest).unwrap()["schema"], 9);

        let restored = restore_dir(tmp.path(), "2026-12-15");
        assert_eq!(restored.file_name().unwrap(), "library-restored-2026-12-15");
        assert_eq!(extract_zip(&dest, &restored, &AtomicBool::new(false), &mut |_, _| {}).unwrap(), 0);
        assert_eq!(std::fs::read(restored.join(format!("media/ab/{SHA}.jpg"))).unwrap(), vec![7u8; 5000]);
        assert!(restored.join(format!("media/thumbs/{SHA}_320.jpg")).is_file());
        assert_eq!(check_library(&restored), Check { ok: true, schema: 9, error: None });
        std::fs::create_dir_all(&restored).unwrap();
        assert_eq!(restore_dir(tmp.path(), "2026-12-15").file_name().unwrap(), "library-restored-2026-12-15 (2)");
    }

    #[test]
    fn a_failed_backup_leaves_no_file_behind() {
        let tmp = tempfile::tempdir().unwrap();
        let (db, media) = library(&tmp.path().join("lib"));
        let dest = tmp.path().join("b.zip");
        let copy = tmp.path().join("b.zip.db.partial");
        copy_db(&db, &copy);
        let cancel = AtomicBool::new(true);
        assert_eq!(write_zip(&dest, &copy, "{}", &media, &files(), &cancel, &mut |_, _| {}), Err(CANCELLED.to_string()));
        assert!(!dest.exists() && !partial(&dest).exists() && !copy.exists());
    }

    #[test]
    fn counts_missing_pictures() {
        let tmp = tempfile::tempdir().unwrap();
        let (db, media) = library(&tmp.path().join("lib"));
        std::fs::remove_file(media.join(format!("ab/{SHA}.jpg"))).unwrap();
        let dest = tmp.path().join("b.zip");
        let copy = tmp.path().join("copy.db");
        copy_db(&db, &copy);
        assert_eq!(write_zip(&dest, &copy, r#"{"format":1}"#, &media, &files(), &AtomicBool::new(false), &mut |_, _| {}).unwrap(), 1);
        assert_eq!(extract_zip(&dest, &tmp.path().join("r"), &AtomicBool::new(false), &mut |_, _| {}).unwrap(), 1);
    }

    #[test]
    fn refuses_zips_that_are_not_backups() {
        let tmp = tempfile::tempdir().unwrap();
        let p = tmp.path().join("holiday.zip");
        let mut z = ZipWriter::new(File::create(&p).unwrap());
        z.start_file("photo.jpg", options(CompressionMethod::Stored)).unwrap();
        z.write_all(b"x").unwrap();
        z.finish().unwrap();
        assert_eq!(read_manifest(&p), Err(NOT_A_BACKUP.to_string()));
        std::fs::write(tmp.path().join("plain.zip"), b"not a zip").unwrap();
        assert_eq!(read_manifest(&tmp.path().join("plain.zip")), Err(NOT_A_BACKUP.to_string()));
        assert!(extract_zip(&p, &tmp.path().join("r"), &AtomicBool::new(false), &mut |_, _| {}).is_err());
    }

    #[test]
    fn large_files_use_zip64() {
        let o = options(CompressionMethod::Stored);
        assert_eq!(format!("{o:?}").contains("large_file: true"), true, "{o:?}");
    }

    #[test]
    fn copies_a_library_into_an_empty_folder_only() {
        let tmp = tempfile::tempdir().unwrap();
        let (db, media) = library(&tmp.path().join("lib"));
        let dest = tmp.path().join(r"OneDrive\Документы\Armory Codex");
        std::fs::create_dir_all(&dest).unwrap();
        let copy = dest.join("armory.db.partial");
        copy_db(&db, &copy);
        copy_library(&dest, &copy, &media, &files(), &AtomicBool::new(false), &mut |_, _| {}).unwrap();
        assert!(check_library(&dest).ok);
        assert!(dest.join(format!("media/ab/{SHA}.jpg")).is_file());
        assert_eq!(missing_pictures(&dest).unwrap(), 0);

        let full = tmp.path().join("full");
        std::fs::create_dir_all(&full).unwrap();
        std::fs::write(full.join("notes.txt"), b"mine").unwrap();
        let copy2 = full.join("armory.db.partial");
        copy_db(&db, &copy2);
        assert!(copy_library(&full, &copy2, &media, &files(), &AtomicBool::new(false), &mut |_, _| {}).is_err());
        assert!(!copy2.exists() && full.join("notes.txt").is_file());
    }

    #[test]
    fn a_cancelled_or_failed_move_removes_what_it_copied_but_keeps_the_folder() {
        let tmp = tempfile::tempdir().unwrap();
        let (db, media) = library(&tmp.path().join("lib"));
        let dest = tmp.path().join("USB stick");
        std::fs::create_dir_all(&dest).unwrap();
        let copy = dest.join("armory.db.partial");
        copy_db(&db, &copy);
        let cancel = AtomicBool::new(false);
        let err = copy_library(&dest, &copy, &media, &files(), &cancel, &mut |done, _| {
            if done == 1 {
                cancel.store(true, Ordering::Relaxed);
            }
        })
        .unwrap_err();
        assert_eq!(err, CANCELLED);
        assert!(dest.is_dir());
        assert_eq!(std::fs::read_dir(&dest).unwrap().count(), 0, "the folder is left empty");

        // A copy whose database doesn't check out is removed too.
        std::fs::write(&copy, vec![0u8; 4096]).unwrap();
        let err = copy_library(&dest, &copy, &media, &files(), &AtomicBool::new(false), &mut |_, _| {}).unwrap_err();
        assert!(err.contains("didn’t check out"), "{err}");
        assert_eq!(std::fs::read_dir(&dest).unwrap().count(), 0);
    }

    #[test]
    fn a_backup_whose_database_is_damaged_is_refused_after_unpacking() {
        let tmp = tempfile::tempdir().unwrap();
        let (_db, media) = library(&tmp.path().join("lib"));
        let zip = tmp.path().join("b.zip");
        let bad = tmp.path().join("bad.db");
        std::fs::write(&bad, vec![0u8; 4096]).unwrap();
        write_zip(&zip, &bad, r#"{"format":1,"schema":9}"#, &media, &files(), &AtomicBool::new(false), &mut |_, _| {}).unwrap();
        let out = tmp.path().join("library-restored-2026-12-15");
        let err = extract_zip(&zip, &out, &AtomicBool::new(false), &mut |_, _| {}).unwrap_err();
        assert!(err.contains("damaged"), "{err}");
    }

    #[test]
    fn page_supplied_names_are_checked() {
        assert!(valid_day("2026-12-15"));
        assert!(!valid_day("x/../../Somewhere"));
        assert!(!valid_day("2026-12-1"));
        let zip = Path::new(r"D:\Backups\Armory Codex backup 2026-12-15.zip");
        assert!(db_copy_of_backup(zip, Path::new(r"D:\Backups\Armory Codex backup 2026-12-15.zip.db.partial")));
        assert!(!db_copy_of_backup(zip, Path::new(r"C:\Users\Miche\thesis.docx")));
        let dir = Path::new(r"E:\Мои\Armory");
        assert!(db_copy_of_move(dir, Path::new(r"E:/Мои/Armory/armory.db.partial")));
        assert!(!db_copy_of_move(dir, Path::new(r"E:\Мои\thesis.docx")));
        let lib = Path::new(r"C:\lib");
        assert_eq!(db_copy_target(lib, Path::new(r"C:\lib\snapshots\armory-2026-12-15-daily.db")), DbCopy::Snapshot);
        assert_eq!(db_copy_target(lib, Path::new(r"D:\B\x.zip.db.partial")), DbCopy::Backup(PathBuf::from(r"D:\B\x.zip")));
        assert_eq!(db_copy_target(lib, Path::new(r"E:\Armory\armory.db.partial")), DbCopy::Move(PathBuf::from(r"E:\Armory")));
        assert_eq!(db_copy_target(lib, Path::new(r"C:\Windows\x.db")), DbCopy::Other);
        assert_eq!(db_copy_target(lib, Path::new(r"C:\lib\snapshots\..\..\x.db")), DbCopy::Other);
    }

    #[test]
    fn a_damaged_database_fails_the_check() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::write(tmp.path().join("armory.db"), vec![0u8; 4096]).unwrap();
        assert!(!check_library(tmp.path()).ok);
        assert!(!check_library(&tmp.path().join("none")).ok);
    }

    #[test]
    fn only_automatic_backups_and_leftovers_are_removable() {
        assert!(removable_backup_name("Armory Codex auto-backup 2026-12-15.zip"));
        assert!(removable_backup_name("Armory Codex auto-backup 2026-11-01.zip.partial"));
        assert!(removable_backup_name("Armory Codex backup 2026-12-15.zip.db.partial"));
        assert!(!removable_backup_name("Armory Codex auto-backup notes.txt"));
        assert!(!removable_backup_name("Armory Codex backup 2026-12-15.zip"));
        assert!(!removable_backup_name("holiday.zip"));
        assert!(!removable_backup_name(r"..\Armory Codex auto-backup 2026-12-15.zip"));
    }
}
