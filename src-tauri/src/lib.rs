use tauri::Manager;

#[tauri::command]
fn get_test_photo_path(app: tauri::AppHandle) -> Result<String, String> {
    if let Ok(res_dir) = app.path().resource_dir() {
        let candidate = res_dir.join("data").join("test").join("test.jpg");
        if candidate.exists() {
            return Ok(candidate.to_string_lossy().into_owned());
        }
    }

    let dev_candidate = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("data")
        .join("test")
        .join("test.jpg");
    if dev_candidate.exists() {
        let canonical = dev_candidate.canonicalize().unwrap_or(dev_candidate);
        let path_str = canonical.to_string_lossy();
        let cleaned = path_str.strip_prefix(r"\\?\").unwrap_or(&path_str);
        return Ok(cleaned.to_string());
    }

    Err("Тестовое фото data/test/test.jpg не найдено".to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![get_test_photo_path])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
