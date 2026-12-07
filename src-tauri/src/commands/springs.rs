use tauri::State;

use crate::db::AppState;
use crate::db::models::{AppDirsDto, MeasurementDto, PhotoDto, SpringDto, SpringFilter, SpringFullDto};
use crate::db::repo;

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
