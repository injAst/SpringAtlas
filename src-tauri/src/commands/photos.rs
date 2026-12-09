use std::fs;
use std::path::Path;

use chrono::Utc;
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::admin::auth::{ensure_session_backup, log_audit, require_admin};
use crate::db::AppState;
use crate::db::models::PhotoDto;
use crate::photo::{GpsCoords, process_and_save_photo, read_exif_meta};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddedPhotoDto {
    pub photo: PhotoDto,
    pub gps: Option<GpsCoords>,
}

#[tauri::command]
pub fn extract_photo_gps(file_path: String) -> Result<Option<GpsCoords>, String> {
    let bytes = fs::read(&file_path)
        .map_err(|e| format!("Не удалось прочитать файл для EXIF: {e}"))?;
    Ok(read_exif_meta(&bytes).gps)
}

#[tauri::command]
pub fn add_photo(
    state: State<'_, AppState>,
    spring_id: String,
    file_path: String,
    caption: Option<String>,
) -> Result<AddedPhotoDto, String> {
    require_admin(&state)?;

    let processed = process_and_save_photo(Path::new(&file_path), &state.media_dir)?;

    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;
    ensure_session_backup(&state, &conn)?;

    // Проверка на дубликат того же фото у этого же родника
    let existing: Option<String> = conn
        .query_row(
            "SELECT id FROM photos WHERE spring_id = ?1 AND sha256 = ?2",
            params![spring_id, processed.sha256],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("Ошибка проверки дубликата фото: {e}"))?;
    if existing.is_some() {
        return Err("Это фото уже добавлено к данному роднику".to_string());
    }

    let next_order: i64 = conn
        .query_row(
            "SELECT COALESCE(MAX(sort_order) + 1, 0) FROM photos WHERE spring_id = ?1",
            [&spring_id],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let caption_clean = caption.unwrap_or_default().trim().to_string();

    conn.execute(
        r#"
        INSERT INTO photos (
          id, spring_id, file_name, width, height, caption, taken_at, sort_order, sha256, created_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
        "#,
        params![
            id,
            spring_id,
            processed.file_name,
            processed.width,
            processed.height,
            caption_clean,
            processed.taken_at,
            next_order,
            processed.sha256,
            now,
        ],
    )
    .map_err(|e| format!("Ошибка сохранения фото в БД: {e}"))?;

    // Если обложки ещё нет — делаем новое фото обложкой, и увеличиваем revision родника
    conn.execute(
        r#"
        UPDATE springs
        SET cover_photo_id = COALESCE(cover_photo_id, ?2),
            updated_at = ?3,
            revision = revision + 1
        WHERE id = ?1
        "#,
        params![spring_id, id, now],
    )
    .map_err(|e| format!("Ошибка обновления обложки родника: {e}"))?;

    log_audit(&conn, "add_photo", "photo", &id, &processed.file_name)?;

    Ok(AddedPhotoDto {
        photo: PhotoDto {
            id,
            spring_id,
            file_name: processed.file_name,
            width: Some(processed.width),
            height: Some(processed.height),
            caption: caption_clean,
            taken_at: processed.taken_at,
            sort_order: next_order,
            sha256: processed.sha256,
            created_at: now,
        },
        gps: processed.gps,
    })
}

#[tauri::command]
pub fn remove_photo(state: State<'_, AppState>, photo_id: String) -> Result<(), String> {
    require_admin(&state)?;

    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;
    ensure_session_backup(&state, &conn)?;

    let spring_id: String = conn
        .query_row("SELECT spring_id FROM photos WHERE id = ?1", [&photo_id], |r| r.get(0))
        .map_err(|_| format!("Фото '{photo_id}' не найдено"))?;

    let now = Utc::now().to_rfc3339();

    // Если удаляемое фото было обложкой — сбрасываем cover_photo_id на следующее доступное фото
    let next_cover: Option<String> = conn
        .query_row(
            "SELECT id FROM photos WHERE spring_id = ?1 AND id != ?2 ORDER BY sort_order ASC, created_at ASC LIMIT 1",
            params![spring_id, photo_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("Ошибка подбора новой обложки: {e}"))?;

    conn.execute(
        r#"
        UPDATE springs
        SET cover_photo_id = CASE WHEN cover_photo_id = ?2 THEN ?3 ELSE cover_photo_id END,
            updated_at = ?4,
            revision = revision + 1
        WHERE id = ?1
        "#,
        params![spring_id, photo_id, next_cover, now],
    )
    .map_err(|e| format!("Ошибка обновления обложки: {e}"))?;

    conn.execute("DELETE FROM photos WHERE id = ?1", [&photo_id])
        .map_err(|e| format!("Ошибка удаления фото: {e}"))?;

    log_audit(&conn, "remove_photo", "photo", &photo_id, &spring_id)?;
    Ok(())
}

#[tauri::command]
pub fn set_cover_photo(
    state: State<'_, AppState>,
    spring_id: String,
    photo_id: String,
) -> Result<(), String> {
    require_admin(&state)?;

    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;
    ensure_session_backup(&state, &conn)?;

    let now = Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE springs SET cover_photo_id = ?2, updated_at = ?3, revision = revision + 1 WHERE id = ?1",
        params![spring_id, photo_id, now],
    )
    .map_err(|e| format!("Ошибка смены обложки: {e}"))?;

    log_audit(&conn, "set_cover", "spring", &spring_id, &photo_id)?;
    Ok(())
}

#[tauri::command]
pub fn reorder_photos(
    state: State<'_, AppState>,
    spring_id: String,
    ordered_photo_ids: Vec<String>,
) -> Result<(), String> {
    require_admin(&state)?;

    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;
    ensure_session_backup(&state, &conn)?;

    for (idx, pid) in ordered_photo_ids.iter().enumerate() {
        conn.execute(
            "UPDATE photos SET sort_order = ?1 WHERE id = ?2 AND spring_id = ?3",
            params![idx as i64, pid, spring_id],
        )
        .map_err(|e| format!("Ошибка сортировки фото: {e}"))?;
    }

    let now = Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE springs SET updated_at = ?2, revision = revision + 1 WHERE id = ?1",
        params![spring_id, now],
    )
    .map_err(|e| format!("Ошибка обновления revision: {e}"))?;

    log_audit(&conn, "reorder_photos", "spring", &spring_id, "Обновлён порядок фото")?;
    Ok(())
}

#[tauri::command]
pub fn update_photo_meta(
    state: State<'_, AppState>,
    photo_id: String,
    caption: String,
    taken_at: Option<String>,
) -> Result<(), String> {
    require_admin(&state)?;

    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;
    ensure_session_backup(&state, &conn)?;

    let spring_id: String = conn
        .query_row("SELECT spring_id FROM photos WHERE id = ?1", [&photo_id], |r| r.get(0))
        .map_err(|_| format!("Фото '{photo_id}' не найдено"))?;

    let clean_caption = caption.trim().to_string();
    let clean_taken = taken_at
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    conn.execute(
        "UPDATE photos SET caption = ?2, taken_at = ?3 WHERE id = ?1",
        params![photo_id, clean_caption, clean_taken],
    )
    .map_err(|e| format!("Ошибка обновления метаданных фото: {e}"))?;

    let now = Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE springs SET updated_at = ?2, revision = revision + 1 WHERE id = ?1",
        params![spring_id, now],
    )
    .map_err(|e| format!("Ошибка обновления revision: {e}"))?;

    log_audit(&conn, "update_photo", "photo", &photo_id, &clean_caption)?;
    Ok(())
}
