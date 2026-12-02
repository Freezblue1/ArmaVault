mod db;
mod fs;

use std::sync::Mutex;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(db::DbState(Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![
            db::db_open,
            db::db_query,
            db::db_execute,
            db::db_exec,
            db::db_backup,
            db::db_close,
            fs::library_dir,
            fs::fs_list_dir,
            fs::fs_remove,
            fs::fs_mkdirp,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Armory Codex");
}
