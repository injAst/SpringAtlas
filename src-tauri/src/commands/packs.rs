use std::path::Path;

use tauri::State;

use crate::admin::auth::require_admin;
use crate::db::AppState;
use crate::packs::export::{export_catalog_csv, export_pack as do_export_pack};
use crate::packs::import::{apply_pack as do_apply_pack, preview_pack as do_preview_pack};
use crate::packs::{PackApplyReportDto, PackExportReport, PackPreviewDto};

#[tauri::command]
pub fn export_pack(
    state: State<'_, AppState>,
    output_path: String,
    mode: String,
    since: Option<String>,
    author: Option<String>,
) -> Result<PackExportReport, String> {
    require_admin(&state)?;
    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;
    do_export_pack(
        &conn,
        &state.media_dir,
        Path::new(&output_path),
        &mode,
        since,
        author,
    )
}

#[tauri::command]
pub fn preview_pack(
    state: State<'_, AppState>,
    pack_path: String,
) -> Result<PackPreviewDto, String> {
    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;
    do_preview_pack(&conn, Path::new(&pack_path))
}

#[tauri::command]
pub fn apply_pack(
    state: State<'_, AppState>,
    pack_path: String,
    force: Option<bool>,
) -> Result<PackApplyReportDto, String> {
    let is_force = force.unwrap_or(false);
    if is_force {
        require_admin(&state)?;
    }
    let mut conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;
    do_apply_pack(
        &mut conn,
        &state.app_data_dir,
        &state.media_dir,
        Path::new(&pack_path),
        is_force,
    )
}

#[tauri::command]
pub fn download_remote_pack(url: String, file_name: String) -> Result<String, String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("https://") && !trimmed.starts_with("http://") {
        return Err("Поддерживаются только ссылки http:// и https://".to_string());
    }

    let safe_base = Path::new(&file_name)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("remote-update.sapx")
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect::<String>();
    let final_name = if safe_base.ends_with(".sapx") {
        safe_base
    } else {
        format!("{safe_base}.sapx")
    };

    let tmp_dir = std::env::temp_dir().join("spring-atlas-remote");
    std::fs::create_dir_all(&tmp_dir)
        .map_err(|e| format!("Не удалось создать временную папку: {e}"))?;
    let target = tmp_dir.join(final_name);

    let mut cmd = std::process::Command::new("curl");
    cmd.args([
        "-fSL",
        "--max-time",
        "60",
        "--max-filesize",
        "262144000",
        "-A",
        "SpringAtlas/1.4",
        "-o",
    ])
    .arg(&target)
    .arg(trimmed);

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let output = cmd
        .output()
        .map_err(|e| format!("Не удалось запустить загрузчик curl: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let _ = std::fs::remove_file(&target);
        return Err(if stderr.is_empty() {
            format!("Ошибка загрузки файла (код {})", output.status)
        } else {
            format!("Ошибка загрузки файла: {stderr}")
        });
    }

    let meta = std::fs::metadata(&target)
        .map_err(|e| format!("Не удалось проверить скачанный файл: {e}"))?;
    if meta.len() == 0 {
        let _ = std::fs::remove_file(&target);
        return Err("Получен пустой файл пакета".to_string());
    }

    Ok(crate::db::clean_path(&target))
}

#[tauri::command]
pub fn save_temp_pack_bytes(file_name: String, bytes: Vec<u8>) -> Result<String, String> {
    const MAX_PACK_BYTES: usize = 250 * 1024 * 1024;
    if bytes.is_empty() {
        return Err("Получен пустой файл пакета".to_string());
    }
    if bytes.len() > MAX_PACK_BYTES {
        return Err("Размер пакета превышает допустимый лимит 250 МБ".to_string());
    }

    let safe_base = Path::new(&file_name)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("remote-update.sapx")
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect::<String>();
    let final_name = if safe_base.ends_with(".sapx") {
        safe_base
    } else {
        format!("{safe_base}.sapx")
    };

    let tmp_dir = std::env::temp_dir().join("spring-atlas-remote");
    std::fs::create_dir_all(&tmp_dir)
        .map_err(|e| format!("Не удалось создать временную папку: {e}"))?;
    let target = tmp_dir.join(final_name);
    std::fs::write(&target, &bytes)
        .map_err(|e| format!("Не удалось сохранить скачанный пакет: {e}"))?;
    Ok(crate::db::clean_path(&target))
}

#[tauri::command]
pub fn export_csv(state: State<'_, AppState>, output_path: String) -> Result<usize, String> {
    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;
    export_catalog_csv(&conn, Path::new(&output_path))
}
