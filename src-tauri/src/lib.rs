mod backup;
mod db;
mod fs;
mod library;
mod media;
mod web;

use std::sync::Mutex;
use std::time::Duration;
use tauri::{Emitter, WindowEvent};

/// How long the page gets to save pending edits after the window is asked to close.
const CLOSE_GRACE: Duration = Duration::from_secs(3);

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .register_asynchronous_uri_scheme_protocol("media", media::serve)
        .manage(db::DbState(Mutex::new(None)))
        .manage(library::Grants::default())
        .manage(backup::Jobs::default())
        .manage(backup::Extracted::default())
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
            media::media_import_path,
            media::media_import_bytes,
            media::media_list,
            media::media_remove,
            media::fs_write_bytes,
            media::media_open,
            web::web_get,
            library::pick_save,
            library::pick_open,
            library::pick_folder,
            library::config_read,
            library::config_set_backup,
            library::config_set_backup_folder,
            library::config_set_backup_error,
            library::library_previous,
            library::library_delete_previous,
            library::library_info,
            library::library_switch,
            library::app_restart,
            backup::backup_write,
            backup::backup_inspect,
            backup::backup_extract,
            backup::library_copy,
            backup::restore_discard,
            backup::library_check,
            backup::folder_list,
            backup::folder_remove,
            backup::job_cancel,
            backup::show_in_folder,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Armory Codex");
}
