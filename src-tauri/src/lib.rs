pub mod admin;
pub mod commands;
pub mod db;
pub mod packs;
pub mod photo;

use std::path::PathBuf;
use tauri::Manager;

#[tauri::command]
fn get_test_photo_path(app: tauri::AppHandle) -> Result<String, String> {
    if let Ok(res_dir) = app.path().resource_dir() {
        let candidate = res_dir.join("data").join("test").join("test.jpg");
        if candidate.exists() {
            return Ok(db::clean_path(&candidate));
        }
    }

    let dev_candidate = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("data")
        .join("test")
        .join("test.jpg");
    if dev_candidate.exists() {
        let canonical = dev_candidate.canonicalize().unwrap_or(dev_candidate);
        return Ok(db::clean_path(&canonical));
    }

    Err("Тестовое фото data/test/test.jpg не найдено".to_string())
}

fn resolve_seed_dir(app: &tauri::App) -> Option<PathBuf> {
    if let Ok(res_dir) = app.path().resource_dir() {
        let candidate = res_dir.join("data").join("seed");
        if candidate.exists() {
            return Some(candidate);
        }
    }

    let dev_candidate = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("data")
        .join("seed");
    if dev_candidate.exists() {
        return Some(dev_candidate);
    }

    None
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let default_app_data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("Не удалось определить папку данных приложения: {e}"))?;
            let exe_dir = std::env::current_exe()
                .ok()
                .and_then(|p| p.parent().map(|d| d.to_path_buf()));
            let (app_data_dir, is_portable) =
                db::resolve_data_dir(exe_dir.as_deref(), default_app_data_dir);
            let seed_dir = resolve_seed_dir(app);
            let state = db::init_app_state_with_mode(
                app_data_dir,
                seed_dir.as_deref(),
                is_portable,
            )
            .map_err(|e| format!("Ошибка инициализации БД: {e}"))?;
            if is_portable {
                let _ = app
                    .asset_protocol_scope()
                    .allow_directory(&state.app_data_dir, true);
            }
            if let Some(win) = app.get_webview_window("main") {
                if let Ok(img) = image::load_from_memory(include_bytes!("../icons/128x128.png")) {
                    let rgba = img.to_rgba8();
                    let (w, h) = rgba.dimensions();
                    let _ = win.set_icon(tauri::image::Image::new_owned(rgba.into_raw(), w, h));
                }
            }
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_test_photo_path,
            commands::springs::get_springs,
            commands::springs::get_spring,
            commands::springs::get_photos,
            commands::springs::get_measurements,
            commands::springs::get_app_dirs,
            commands::springs::get_app_stats,
            commands::admin::admin_check,
            commands::admin::admin_set_password,
            commands::admin::admin_login,
            commands::admin::admin_logout,
            commands::admin::backup_now,
            commands::admin::create_spring,
            commands::admin::update_spring,
            commands::admin::delete_spring,
            commands::admin::add_measurement,
            commands::admin::delete_measurement,
            commands::admin::list_deleted_springs,
            commands::admin::restore_spring,
            commands::admin::list_audit_log,
            commands::admin::list_backups,
            commands::admin::restore_backup,
            commands::admin::admin_change_password,
            commands::admin::get_analytics,
            commands::photos::extract_photo_gps,
            commands::photos::add_photo,
            commands::photos::remove_photo,
            commands::photos::set_cover_photo,
            commands::photos::reorder_photos,
            commands::photos::update_photo_meta,
            commands::packs::export_pack,
            commands::packs::preview_pack,
            commands::packs::apply_pack,
            commands::packs::download_remote_pack,
            commands::packs::save_temp_pack_bytes,
            commands::packs::export_csv,
            commands::import_excel::preview_table,
            commands::import_excel::import_table,
            commands::gpx::export_gpx,
            commands::gpx::parse_track_file,
            commands::gpx::list_offline_maps,
            commands::gpx::import_offline_map,
            commands::gpx::remove_offline_map,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
