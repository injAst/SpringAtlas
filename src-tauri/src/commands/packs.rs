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
pub fn export_csv(state: State<'_, AppState>, output_path: String) -> Result<usize, String> {
    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;
    export_catalog_csv(&conn, Path::new(&output_path))
}
