//! Minimal file operations the core's FileSystem port needs, plus the library folder.

use std::path::PathBuf;

pub fn list_dir(path: &str) -> Result<Vec<String>, String> {
    let p = PathBuf::from(path);
    if !p.exists() {
        return Ok(vec![]);
    }
    let mut names = Vec::new();
    for entry in std::fs::read_dir(p).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        if entry.file_type().map_err(|e| e.to_string())?.is_file() {
            names.push(entry.file_name().to_string_lossy().into_owned());
        }
    }
    names.sort();
    Ok(names)
}

pub fn remove_file(path: &str) -> Result<(), String> {
    std::fs::remove_file(path).map_err(|e| e.to_string())
}

pub fn mkdirp(path: &str) -> Result<(), String> {
    std::fs::create_dir_all(path).map_err(|e| e.to_string())
}

/// The library folder for this run (see `library::resolved`).
pub fn resolve_library_dir<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> Result<PathBuf, String> {
    Ok(crate::library::resolved(app)?.dir.clone())
}

#[tauri::command(async)]
pub fn library_dir(app: tauri::AppHandle) -> Result<String, String> {
    let dir = resolve_library_dir(&app)?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    // The page asks for the library once at start: clear what a crash mid-import left behind.
    let media = dir.join("media");
    std::thread::spawn(move || crate::media::cleanup_temp(&media, std::time::Duration::from_secs(3600)));
    Ok(dir.to_string_lossy().into_owned())
}

#[tauri::command(async)]
pub fn fs_list_dir(path: String) -> Result<Vec<String>, String> {
    list_dir(&path)
}

#[tauri::command(async)]
pub fn fs_remove(app: tauri::AppHandle, path: String) -> Result<(), String> {
    // Only files inside the library (old snapshots); never anything else on the PC.
    let p = PathBuf::from(&path);
    let inside = !p.components().any(|c| matches!(c, std::path::Component::ParentDir))
        && crate::library::is_within(&p, &resolve_library_dir(&app)?)
        && crate::library::norm(&p) != crate::library::norm(&resolve_library_dir(&app)?);
    if !inside {
        return Err("Not a file in the library".into());
    }
    remove_file(&path)
}

#[tauri::command(async)]
pub fn fs_mkdirp(path: String) -> Result<(), String> {
    mkdirp(&path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mkdirp_list_and_remove() {
        let dir = tempfile::tempdir().unwrap();
        let nested = dir.path().join("a").join("b");
        mkdirp(nested.to_str().unwrap()).unwrap();
        std::fs::write(nested.join("one.db"), b"x").unwrap();
        std::fs::write(nested.join("two.db"), b"y").unwrap();
        let mut names = list_dir(nested.to_str().unwrap()).unwrap();
        names.sort();
        assert_eq!(names, vec!["one.db", "two.db"]);
        remove_file(nested.join("one.db").to_str().unwrap()).unwrap();
        assert_eq!(list_dir(nested.to_str().unwrap()).unwrap(), vec!["two.db"]);
    }

    #[test]
    fn list_dir_of_missing_folder_is_empty() {
        let dir = tempfile::tempdir().unwrap();
        assert!(list_dir(dir.path().join("nope").to_str().unwrap()).unwrap().is_empty());
    }
}
