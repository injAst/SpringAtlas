use chrono::Utc;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::admin::auth::{
    AdminStatusDto, create_backup, ensure_session_backup, has_admin_password, log_audit,
    require_admin, set_admin_password, verify_admin_password,
};
use crate::db::AppState;
use crate::db::models::{MeasurementDto, SpringFullDto};
use crate::db::repo;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpringInput {
    pub name: String,
    #[serde(default)]
    pub alt_names: String,
    pub lat: f64,
    pub lon: f64,
    #[serde(default)]
    pub district: String,
    #[serde(default)]
    pub nearest_settlement: String,
    #[serde(default)]
    pub spring_type: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub captage: String,
    #[serde(default)]
    pub sanitary_state: String,
    #[serde(default)]
    pub usage: String,
    #[serde(default)]
    pub seasonality: String,
    #[serde(default)]
    pub threats: String,
    #[serde(default)]
    pub source: String,
    pub survey_date: Option<String>,
    #[serde(default)]
    pub tags: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MeasurementInput {
    pub measured_at: String,
    pub parameter: String,
    pub value: f64,
    pub unit: String,
    #[serde(default)]
    pub method: String,
    #[serde(default)]
    pub author: String,
}

fn validate_spring_input(input: &SpringInput) -> Result<(), String> {
    if input.name.trim().is_empty() {
        return Err("Название родника обязательно".to_string());
    }
    if !input.lat.is_finite() || !(-90.0..=90.0).contains(&input.lat) {
        return Err("Широта (lat) должна быть в диапазоне от -90 до 90".to_string());
    }
    if !input.lon.is_finite() || !(-180.0..=180.0).contains(&input.lon) {
        return Err("Долгота (lon) должна быть в диапазоне от -180 до 180".to_string());
    }
    Ok(())
}

#[tauri::command]
pub fn admin_check(state: State<'_, AppState>) -> Result<AdminStatusDto, String> {
    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;
    let has_password = has_admin_password(&conn)?;
    let authenticated = *state
        .admin_authenticated
        .lock()
        .map_err(|e| format!("Ошибка проверки сессии: {e}"))?;
    Ok(AdminStatusDto {
        has_password,
        authenticated,
    })
}

#[tauri::command]
pub fn admin_set_password(state: State<'_, AppState>, password: String) -> Result<AdminStatusDto, String> {
    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;

    if has_admin_password(&conn)? {
        require_admin(&state)?;
    }

    set_admin_password(&conn, &password)?;

    let mut authed = state
        .admin_authenticated
        .lock()
        .map_err(|e| format!("Ошибка обновления сессии: {e}"))?;
    *authed = true;

    let mut backup_done = state
        .session_backup_done
        .lock()
        .map_err(|e| format!("Ошибка состояния бэкапа: {e}"))?;
    *backup_done = false;

    Ok(AdminStatusDto {
        has_password: true,
        authenticated: true,
    })
}

#[tauri::command]
pub fn admin_login(state: State<'_, AppState>, password: String) -> Result<AdminStatusDto, String> {
    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;

    if !verify_admin_password(&conn, &password)? {
        return Err("Неверный пароль администратора".to_string());
    }

    let mut authed = state
        .admin_authenticated
        .lock()
        .map_err(|e| format!("Ошибка обновления сессии: {e}"))?;
    *authed = true;

    let mut backup_done = state
        .session_backup_done
        .lock()
        .map_err(|e| format!("Ошибка состояния бэкапа: {e}"))?;
    *backup_done = false;

    Ok(AdminStatusDto {
        has_password: true,
        authenticated: true,
    })
}

#[tauri::command]
pub fn admin_logout(state: State<'_, AppState>) -> Result<AdminStatusDto, String> {
    let mut authed = state
        .admin_authenticated
        .lock()
        .map_err(|e| format!("Ошибка обновления сессии: {e}"))?;
    *authed = false;

    let mut backup_done = state
        .session_backup_done
        .lock()
        .map_err(|e| format!("Ошибка состояния бэкапа: {e}"))?;
    *backup_done = false;

    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;
    let has_password = has_admin_password(&conn)?;

    Ok(AdminStatusDto {
        has_password,
        authenticated: false,
    })
}

#[tauri::command]
pub fn backup_now(state: State<'_, AppState>) -> Result<String, String> {
    require_admin(&state)?;
    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;
    create_backup(&conn, &state.app_data_dir)
}

#[tauri::command]
pub fn create_spring(state: State<'_, AppState>, input: SpringInput) -> Result<SpringFullDto, String> {
    require_admin(&state)?;
    validate_spring_input(&input)?;

    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;
    ensure_session_backup(&state, &conn)?;

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let survey_date = input
        .survey_date
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    conn.execute(
        r#"
        INSERT INTO springs (
          id, name, alt_names, lat, lon, district, nearest_settlement,
          spring_type, description, captage, sanitary_state, usage,
          seasonality, threats, source, survey_date, tags,
          cover_photo_id, created_at, updated_at, revision, deleted_at
        ) VALUES (
          ?1, ?2, ?3, ?4, ?5, ?6, ?7,
          ?8, ?9, ?10, ?11, ?12,
          ?13, ?14, ?15, ?16, ?17,
          NULL, ?18, ?18, 1, NULL
        )
        "#,
        params![
            id,
            input.name.trim(),
            input.alt_names.trim(),
            input.lat,
            input.lon,
            input.district.trim(),
            input.nearest_settlement.trim(),
            input.spring_type.trim(),
            input.description.trim(),
            input.captage.trim(),
            input.sanitary_state.trim(),
            input.usage.trim(),
            input.seasonality.trim(),
            input.threats.trim(),
            input.source.trim(),
            survey_date,
            input.tags.trim(),
            now,
        ],
    )
    .map_err(|e| format!("Ошибка создания родника: {e}"))?;

    log_audit(&conn, "create", "spring", &id, input.name.trim())?;
    repo::get_spring(&conn, &id).map_err(String::from)
}

#[tauri::command]
pub fn update_spring(
    state: State<'_, AppState>,
    id: String,
    input: SpringInput,
) -> Result<SpringFullDto, String> {
    require_admin(&state)?;
    validate_spring_input(&input)?;

    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;
    ensure_session_backup(&state, &conn)?;

    let now = Utc::now().to_rfc3339();
    let survey_date = input
        .survey_date
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let updated = conn
        .execute(
            r#"
            UPDATE springs SET
              name = ?2,
              alt_names = ?3,
              lat = ?4,
              lon = ?5,
              district = ?6,
              nearest_settlement = ?7,
              spring_type = ?8,
              description = ?9,
              captage = ?10,
              sanitary_state = ?11,
              usage = ?12,
              seasonality = ?13,
              threats = ?14,
              source = ?15,
              survey_date = ?16,
              tags = ?17,
              updated_at = ?18,
              revision = revision + 1
            WHERE id = ?1 AND deleted_at IS NULL
            "#,
            params![
                id,
                input.name.trim(),
                input.alt_names.trim(),
                input.lat,
                input.lon,
                input.district.trim(),
                input.nearest_settlement.trim(),
                input.spring_type.trim(),
                input.description.trim(),
                input.captage.trim(),
                input.sanitary_state.trim(),
                input.usage.trim(),
                input.seasonality.trim(),
                input.threats.trim(),
                input.source.trim(),
                survey_date,
                input.tags.trim(),
                now,
            ],
        )
        .map_err(|e| format!("Ошибка обновления родника: {e}"))?;

    if updated == 0 {
        return Err(format!("Родник с ID '{id}' не найден или уже удалён"));
    }

    log_audit(&conn, "update", "spring", &id, input.name.trim())?;
    repo::get_spring(&conn, &id).map_err(String::from)
}

#[tauri::command]
pub fn delete_spring(state: State<'_, AppState>, id: String) -> Result<(), String> {
    require_admin(&state)?;

    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;
    ensure_session_backup(&state, &conn)?;

    let now = Utc::now().to_rfc3339();
    let updated = conn
        .execute(
            "UPDATE springs SET deleted_at = ?2, updated_at = ?2, revision = revision + 1 WHERE id = ?1 AND deleted_at IS NULL",
            params![id, now],
        )
        .map_err(|e| format!("Ошибка мягкого удаления родника: {e}"))?;

    if updated == 0 {
        return Err(format!("Родник с ID '{id}' не найден или уже удалён"));
    }

    log_audit(&conn, "delete", "spring", &id, "Мягкое удаление (deleted_at)")?;
    Ok(())
}

#[tauri::command]
pub fn add_measurement(
    state: State<'_, AppState>,
    spring_id: String,
    input: MeasurementInput,
) -> Result<MeasurementDto, String> {
    require_admin(&state)?;

    if input.measured_at.trim().is_empty() {
        return Err("Дата замера обязательна".to_string());
    }
    if input.parameter.trim().is_empty() {
        return Err("Параметр замера обязателен".to_string());
    }
    if !input.value.is_finite() {
        return Err("Значение замера должно быть числом".to_string());
    }

    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;
    ensure_session_backup(&state, &conn)?;

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();

    conn.execute(
        r#"
        INSERT INTO measurements (
          id, spring_id, measured_at, parameter, value, unit, method, author, created_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
        "#,
        params![
            id,
            spring_id,
            input.measured_at.trim(),
            input.parameter.trim(),
            input.value,
            input.unit.trim(),
            input.method.trim(),
            input.author.trim(),
            now,
        ],
    )
    .map_err(|e| format!("Ошибка добавления замера: {e}"))?;

    // Третий закон: правка замеров увеличивает revision родительского родника
    conn.execute(
        "UPDATE springs SET updated_at = ?2, revision = revision + 1 WHERE id = ?1",
        params![spring_id, now],
    )
    .map_err(|e| format!("Ошибка обновления revision родника: {e}"))?;

    log_audit(
        &conn,
        "add_measurement",
        "measurement",
        &id,
        &format!("{}: {} {}", input.parameter.trim(), input.value, input.unit.trim()),
    )?;

    Ok(MeasurementDto {
        id,
        spring_id,
        measured_at: input.measured_at.trim().to_string(),
        parameter: input.parameter.trim().to_string(),
        value: input.value,
        unit: input.unit.trim().to_string(),
        method: input.method.trim().to_string(),
        author: input.author.trim().to_string(),
        created_at: now,
    })
}

#[tauri::command]
pub fn delete_measurement(state: State<'_, AppState>, id: String) -> Result<(), String> {
    require_admin(&state)?;

    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;
    ensure_session_backup(&state, &conn)?;

    let spring_id: String = conn
        .query_row("SELECT spring_id FROM measurements WHERE id = ?1", [&id], |r| r.get(0))
        .map_err(|_| format!("Замер '{id}' не найден"))?;

    conn.execute("DELETE FROM measurements WHERE id = ?1", [&id])
        .map_err(|e| format!("Ошибка удаления замера: {e}"))?;

    let now = Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE springs SET updated_at = ?2, revision = revision + 1 WHERE id = ?1",
        params![spring_id, now],
    )
    .map_err(|e| format!("Ошибка обновления revision родника: {e}"))?;

    log_audit(&conn, "delete_measurement", "measurement", &id, &spring_id)?;
    Ok(())
}
