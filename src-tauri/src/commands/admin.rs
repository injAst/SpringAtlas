use std::fs;
use std::time::Duration;

use chrono::{DateTime, Utc};
use rusqlite::{Connection, backup::Backup, params};
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::admin::auth::{
    AdminStatusDto, create_backup, ensure_session_backup, has_admin_password, log_audit,
    require_admin, set_admin_password, verify_admin_password,
};
use crate::db::AppState;
use crate::db::models::{MeasurementDto, SpringDto, SpringFilter, SpringFullDto};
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

// --- Stage 9: Trash, Backups, Audit Log, Change Password & Analytics ---

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuditLogDto {
    pub id: i64,
    pub at: String,
    pub action: String,
    pub entity: String,
    pub entity_id: String,
    pub details: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupFileDto {
    pub file_name: String,
    pub bytes: u64,
    pub modified_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CountBucketDto {
    pub label: String,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AnalyticsDto {
    pub total_springs: i64,
    pub deleted_springs: i64,
    pub total_photos: i64,
    pub total_measurements: i64,
    pub pdk_violations: i64,
    pub by_district: Vec<CountBucketDto>,
    pub by_sanitary_state: Vec<CountBucketDto>,
    pub by_captage: Vec<CountBucketDto>,
    pub by_seasonality: Vec<CountBucketDto>,
}

#[tauri::command]
pub fn list_deleted_springs(state: State<'_, AppState>) -> Result<Vec<SpringDto>, String> {
    require_admin(&state)?;
    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;
    let all = repo::list_springs(
        &conn,
        &SpringFilter {
            include_deleted: true,
            ..Default::default()
        },
    )
    .map_err(String::from)?;
    Ok(all.into_iter().filter(|s| s.deleted_at.is_some()).collect())
}

#[tauri::command]
pub fn restore_spring(state: State<'_, AppState>, id: String) -> Result<SpringFullDto, String> {
    require_admin(&state)?;
    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;
    ensure_session_backup(&state, &conn)?;

    let now = Utc::now().to_rfc3339();
    let updated = conn
        .execute(
            "UPDATE springs SET deleted_at = NULL, updated_at = ?2, revision = revision + 1 WHERE id = ?1 AND deleted_at IS NOT NULL",
            params![id, now],
        )
        .map_err(|e| format!("Ошибка восстановления родника: {e}"))?;

    if updated == 0 {
        return Err(format!("Удалённый родник '{id}' не найден"));
    }

    log_audit(&conn, "restore", "spring", &id, "Восстановлен из корзины")?;
    repo::get_spring(&conn, &id).map_err(String::from)
}

#[tauri::command]
pub fn list_audit_log(
    state: State<'_, AppState>,
    limit: Option<i64>,
) -> Result<Vec<AuditLogDto>, String> {
    require_admin(&state)?;
    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;
    let lim = limit.unwrap_or(100).clamp(1, 500);
    let mut stmt = conn
        .prepare(
            "SELECT id, at, action, entity, entity_id, details FROM audit_log ORDER BY id DESC LIMIT ?1",
        )
        .map_err(|e| format!("Ошибка чтения audit_log: {e}"))?;
    let rows = stmt
        .query_map([lim], |r| {
            Ok(AuditLogDto {
                id: r.get(0)?,
                at: r.get(1)?,
                action: r.get(2)?,
                entity: r.get(3)?,
                entity_id: r.get(4)?,
                details: r.get(5)?,
            })
        })
        .map_err(|e| format!("Ошибка выборки audit_log: {e}"))?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| format!("Ошибка строки audit_log: {e}"))?);
    }
    Ok(out)
}

#[tauri::command]
pub fn list_backups(state: State<'_, AppState>) -> Result<Vec<BackupFileDto>, String> {
    require_admin(&state)?;
    let dir = state.app_data_dir.join("backups");
    fs::create_dir_all(&dir).map_err(|e| format!("Ошибка папки backups: {e}"))?;

    let mut items = Vec::new();
    for entry in fs::read_dir(&dir).map_err(|e| format!("Ошибка чтения backups: {e}"))? {
        let entry = entry.map_err(|e| format!("Ошибка элемента backups: {e}"))?;
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(file_name) = path.file_name().and_then(|n| n.to_str()).map(str::to_string) else {
            continue;
        };
        if !file_name.starts_with("atlas-") || !file_name.ends_with(".db") {
            continue;
        }
        let meta = fs::metadata(&path).map_err(|e| format!("Ошибка метаданных: {e}"))?;
        let modified_at = meta
            .modified()
            .ok()
            .map(|t| DateTime::<Utc>::from(t).to_rfc3339())
            .unwrap_or_default();
        items.push(BackupFileDto {
            file_name,
            bytes: meta.len(),
            modified_at,
        });
    }
    items.sort_by(|a, b| b.file_name.cmp(&a.file_name));
    Ok(items)
}

pub fn restore_backup_into_conn(
    conn: &mut Connection,
    app_data_dir: &std::path::Path,
    file_name: &str,
) -> Result<(), String> {
    if file_name.contains('/') || file_name.contains('\\') || file_name.contains("..") {
        return Err("Некорректное имя файла бэкапа".to_string());
    }
    let backup_path = app_data_dir.join("backups").join(file_name);
    if !backup_path.exists() {
        return Err(format!("Файл бэкапа '{file_name}' не найден"));
    }

    // Страховочный бэкап текущего состояния перед откатом
    create_backup(conn, app_data_dir)?;

    let src = Connection::open(&backup_path)
        .map_err(|e| format!("Не удалось открыть бэкап '{file_name}': {e}"))?;
    {
        let backup = Backup::new(&src, conn)
            .map_err(|e| format!("Ошибка инициализации восстановления SQLite: {e}"))?;
        backup
            .run_to_completion(100, Duration::from_millis(5), None)
            .map_err(|e| format!("Ошибка восстановления БД из бэкапа: {e}"))?;
    }

    crate::db::run_migrations(conn).map_err(String::from)?;
    log_audit(conn, "restore_backup", "database", file_name, "БД восстановлена из бэкапа")?;
    Ok(())
}

#[tauri::command]
pub fn restore_backup(state: State<'_, AppState>, file_name: String) -> Result<(), String> {
    require_admin(&state)?;
    let mut conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;
    restore_backup_into_conn(&mut conn, &state.app_data_dir, &file_name)
}

#[tauri::command]
pub fn admin_change_password(
    state: State<'_, AppState>,
    current_password: String,
    new_password: String,
) -> Result<(), String> {
    require_admin(&state)?;
    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;

    if !verify_admin_password(&conn, &current_password)? {
        return Err("Текущий пароль указан неверно".to_string());
    }
    set_admin_password(&conn, &new_password)?;
    Ok(())
}

fn query_buckets(conn: &Connection, column: &str) -> Result<Vec<CountBucketDto>, String> {
    let sql = format!(
        "SELECT COALESCE(NULLIF(TRIM({column}), ''), 'Не указано') AS lbl, COUNT(*) AS cnt \
         FROM springs WHERE deleted_at IS NULL GROUP BY lbl ORDER BY cnt DESC, lbl ASC"
    );
    let mut stmt = conn
        .prepare(&sql)
        .map_err(|e| format!("Ошибка статистики ({column}): {e}"))?;
    let rows = stmt
        .query_map([], |r| {
            Ok(CountBucketDto {
                label: r.get(0)?,
                count: r.get(1)?,
            })
        })
        .map_err(|e| format!("Ошибка выборки статистики: {e}"))?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| format!("Ошибка строки статистики: {e}"))?);
    }
    Ok(out)
}

pub fn compute_analytics(conn: &Connection) -> Result<AnalyticsDto, String> {
    let total_springs: i64 = conn
        .query_row("SELECT COUNT(*) FROM springs WHERE deleted_at IS NULL", [], |r| r.get(0))
        .unwrap_or(0);
    let deleted_springs: i64 = conn
        .query_row("SELECT COUNT(*) FROM springs WHERE deleted_at IS NOT NULL", [], |r| r.get(0))
        .unwrap_or(0);
    let total_photos: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM photos p JOIN springs s ON s.id = p.spring_id WHERE s.deleted_at IS NULL",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let total_measurements: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM measurements m JOIN springs s ON s.id = m.spring_id WHERE s.deleted_at IS NULL",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);

    // Подсчёт превышений норм ПДК (СанПиН 1.2.3685-21) среди активных родников
    let pdk_violations: i64 = conn
        .query_row(
            r#"
            SELECT COUNT(*) FROM measurements m
            JOIN springs s ON s.id = m.spring_id
            WHERE s.deleted_at IS NULL AND (
              (m.parameter = 'nitrate_mgl' AND m.value > 45.0) OR
              (m.parameter = 'ph' AND (m.value < 6.0 OR m.value > 9.0)) OR
              (m.parameter = 'hardness' AND m.value > 7.0) OR
              (m.parameter = 'tds_mgl' AND m.value > 1000.0) OR
              (m.parameter = 'ec_us' AND m.value > 1500.0)
            )
            "#,
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);

    Ok(AnalyticsDto {
        total_springs,
        deleted_springs,
        total_photos,
        total_measurements,
        pdk_violations,
        by_district: query_buckets(conn, "district")?,
        by_sanitary_state: query_buckets(conn, "sanitary_state")?,
        by_captage: query_buckets(conn, "captage")?,
        by_seasonality: query_buckets(conn, "seasonality")?,
    })
}

#[tauri::command]
pub fn get_analytics(state: State<'_, AppState>) -> Result<AnalyticsDto, String> {
    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;
    compute_analytics(&conn)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::init_app_state;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("spring_atlas_s9_{label}_{nanos}"))
    }

    #[test]
    fn analytics_and_hot_backup_restore() {
        let dir = temp_dir("s9");
        let state = init_app_state(dir.clone(), None).expect("init");
        let mut conn = state.db.lock().unwrap();

        // 1. В seed есть Родник в Осиновке с нитратами 48 мг/л (> 45 ПДК)
        let analytics = compute_analytics(&conn).unwrap();
        assert_eq!(analytics.total_springs, 14);
        assert_eq!(analytics.pdk_violations, 1);

        // 2. Создаём бэкап, затем мягко удаляем родник, затем откатываемся из бэкапа
        let b_path = create_backup(&conn, &dir).unwrap();
        let b_name = PathBuf::from(&b_path)
            .file_name()
            .unwrap()
            .to_string_lossy()
            .into_owned();

        conn.execute(
            "UPDATE springs SET deleted_at = '2026-12-10T00:00:00Z' WHERE id = '10000000-0000-4000-8000-000000000001'",
            [],
        )
        .unwrap();
        assert_eq!(compute_analytics(&conn).unwrap().total_springs, 13);

        restore_backup_into_conn(&mut conn, &dir, &b_name).unwrap();
        assert_eq!(compute_analytics(&conn).unwrap().total_springs, 14);

        drop(conn);
        let _ = fs::remove_dir_all(dir);
    }
}
