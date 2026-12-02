mod db;
mod fs;

use std::sync::Mutex;
use std::time::Duration;
use tauri::{Emitter, WindowEvent};

/// How long the page gets to save pending edits after the window is asked to close.
const CLOSE_GRACE: Duration = Duration::from_secs(3);

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(db::DbState(Mutex::new(None)))
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                // Let the page flush unsaved edits; it destroys the window when done.
                // If it does not answer in time (e.g. it failed to load), close anyway.
                api.prevent_close();
                let _ = window.emit("close-requested", ());
                let w = window.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(CLOSE_GRACE);
                    let _ = w.destroy();
                });
            }
        })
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
