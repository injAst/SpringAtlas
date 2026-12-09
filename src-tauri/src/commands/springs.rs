use rusqlite::OptionalExtension;
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::db::AppState;
use crate::db::models::{AppDirsDto, MeasurementDto, PhotoDto, SpringDto, SpringFilter, SpringFullDto};
use crate::db::repo;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppStatsDto {
    pub app_version: String,
    pub schema_version: i64,
    pub total_springs: i64,
    pub last_import_at: Option<String>,
    pub last_export_at: Option<String>,
    pub app_data_dir: String,
    pub is_portable: bool,
}

#[tauri::command]
pub fn get_springs(
    state: State<'_, AppState>,
    district: Option<String>,
    captage: Option<String>,
    sanitary_state: Option<String>,
    has_measurements: Option<bool>,
    query: Option<String>,
    include_deleted: Option<bool>,
) -> Result<Vec<SpringDto>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;

    let filter = SpringFilter {
        district,
        captage,
        sanitary_state,
        has_measurements,
        query,
        include_deleted: include_deleted.unwrap_or(false),
    };

    repo::list_springs(&conn, &filter).map_err(String::from)
}

#[tauri::command]
pub fn get_spring(state: State<'_, AppState>, id: String) -> Result<SpringFullDto, String> {
    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;

    repo::get_spring(&conn, &id).map_err(String::from)
}

#[tauri::command]
pub fn get_photos(state: State<'_, AppState>, spring_id: String) -> Result<Vec<PhotoDto>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;

    repo::list_photos(&conn, &spring_id).map_err(String::from)
}

#[tauri::command]
pub fn get_measurements(
    state: State<'_, AppState>,
    spring_id: String,
) -> Result<Vec<MeasurementDto>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;

    repo::list_measurements(&conn, &spring_id).map_err(String::from)
}

#[tauri::command]
pub fn get_app_dirs(state: State<'_, AppState>) -> Result<AppDirsDto, String> {
    Ok(state.dirs_dto())
}

#[tauri::command]
pub fn get_app_stats(state: State<'_, AppState>) -> Result<AppStatsDto, String> {
    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;

    let schema_version: i64 = conn
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .unwrap_or(1);

    let total_springs: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM springs WHERE deleted_at IS NULL",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let last_import_at: Option<String> = conn
        .query_row(
            "SELECT value FROM settings WHERE key = 'last_import_at'",
            [],
            |r| r.get(0),
        )
        .optional()
        .unwrap_or(None);

    let last_export_at: Option<String> = conn
        .query_row(
            "SELECT value FROM settings WHERE key = 'last_export_at'",
            [],
            |r| r.get(0),
        )
        .optional()
        .unwrap_or(None);

    Ok(AppStatsDto {
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        schema_version,
        total_springs,
        last_import_at,
        last_export_at,
        app_data_dir: crate::db::clean_path(&state.app_data_dir),
        is_portable: state.is_portable,
    })
}
