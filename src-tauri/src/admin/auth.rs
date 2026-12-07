use std::fs;
use std::path::Path;

use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::Argon2;
use chrono::Utc;
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::db::AppState;

const ADMIN_HASH_KEY: &str = "admin_password_hash";
const MAX_BACKUPS: usize = 10;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdminStatusDto {
    pub has_password: bool,
    pub authenticated: bool,
}

pub fn has_admin_password(conn: &Connection) -> Result<bool, String> {
    let val: Option<String> = conn
        .query_row(
            "SELECT value FROM settings WHERE key = ?1",
            [ADMIN_HASH_KEY],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("Ошибка чтения настроек: {e}"))?;
    Ok(val.map(|v| !v.is_empty()).unwrap_or(false))
}

pub fn set_admin_password(conn: &Connection, password: &str) -> Result<(), String> {
    if password.trim().len() < 4 {
        return Err("Пароль должен содержать минимум 4 символа".to_string());
    }

    let salt_bytes = Uuid::new_v4().into_bytes();
    let salt = SaltString::encode_b64(&salt_bytes)
        .map_err(|e| format!("Ошибка генерации соли: {e}"))?;
    let hash = Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map_err(|e| format!("Ошибка хэширования пароля: {e}"))?
        .to_string();

    conn.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES (?1, ?2)",
        params![ADMIN_HASH_KEY, hash],
    )
    .map_err(|e| format!("Ошибка сохранения пароля: {e}"))?;

    log_audit(conn, "set_password", "admin", "settings", "Установлен пароль администратора")?;
    Ok(())
}

pub fn verify_admin_password(conn: &Connection, password: &str) -> Result<bool, String> {
    let stored: Option<String> = conn
        .query_row(
            "SELECT value FROM settings WHERE key = ?1",
            [ADMIN_HASH_KEY],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("Ошибка чтения пароля: {e}"))?;

    let Some(hash_str) = stored else {
        return Err("Пароль администратора ещё не установлен".to_string());
    };

    let parsed = PasswordHash::new(&hash_str)
        .map_err(|e| format!("Повреждён хэш пароля в БД: {e}"))?;

    Ok(Argon2::default()
        .verify_password(password.as_bytes(), &parsed)
        .is_ok())
}

/// Серверный guard: вызывается первой строкой каждой мутирующей команды.
pub fn require_admin(state: &AppState) -> Result<(), String> {
    let authed = state
        .admin_authenticated
        .lock()
        .map_err(|e| format!("Ошибка проверки сессии: {e}"))?;
    if !*authed {
        return Err("Доступ запрещён: требуется вход администратора".to_string());
    }
    Ok(())
}

pub fn log_audit(
    conn: &Connection,
    action: &str,
    entity: &str,
    entity_id: &str,
    details: &str,
) -> Result<(), String> {
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO audit_log (at, action, entity, entity_id, details) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![now, action, entity, entity_id, details],
    )
    .map_err(|e| format!("Ошибка записи audit_log: {e}"))?;
    Ok(())
}

/// Создаёт резервную копию БД через `VACUUM INTO backups/atlas-<ts>.db` и хранит последние 10.
pub fn create_backup(conn: &Connection, app_data_dir: &Path) -> Result<String, String> {
    let backups_dir = app_data_dir.join("backups");
    fs::create_dir_all(&backups_dir)
        .map_err(|e| format!("Не удалось создать папку backups: {e}"))?;

    let ts = Utc::now().format("%Y%m%d-%H%M%S-%3f");
    let file_name = format!("atlas-{ts}.db");
    let target = backups_dir.join(&file_name);
    let escaped = target.to_string_lossy().replace('\'', "''");

    conn.execute(&format!("VACUUM INTO '{escaped}'"), [])
        .map_err(|e| format!("Ошибка создания бэкапа (VACUUM INTO): {e}"))?;

    prune_old_backups(&backups_dir)?;
    log_audit(conn, "backup", "database", &file_name, "Создана резервная копия БД")?;

    Ok(target.to_string_lossy().into_owned())
}

/// Автоматический бэкап перед первой мутацией в админ-сессии.
pub fn ensure_session_backup(state: &AppState, conn: &Connection) -> Result<(), String> {
    let mut done = state
        .session_backup_done
        .lock()
        .map_err(|e| format!("Ошибка блокировки состояния бэкапа: {e}"))?;
    if !*done {
        create_backup(conn, &state.app_data_dir)?;
        *done = true;
    }
    Ok(())
}

fn prune_old_backups(backups_dir: &Path) -> Result<(), String> {
    let mut files: Vec<_> = fs::read_dir(backups_dir)
        .map_err(|e| format!("Ошибка чтения backups: {e}"))?
        .filter_map(|entry| entry.ok())
        .map(|entry| entry.path())
        .filter(|path| {
            path.is_file()
                && path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .map(|n| n.starts_with("atlas-") && n.ends_with(".db"))
                    .unwrap_or(false)
        })
        .collect();

    files.sort();
    if files.len() > MAX_BACKUPS {
        let remove_count = files.len() - MAX_BACKUPS;
        for old in files.into_iter().take(remove_count) {
            let _ = fs::remove_file(old);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::init_app_state;
    use crate::photo::process_and_save_photo;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("spring_atlas_admin_{label}_{nanos}"))
    }

    #[test]
    fn argon2_auth_guard_and_backup_rotation() {
        let dir = temp_dir("auth_backup");
        let state = init_app_state(dir.clone(), None).expect("init");

        // Без входа guard должен блокировать
        assert!(require_admin(&state).is_err());

        {
            let conn = state.db.lock().unwrap();
            assert!(!has_admin_password(&conn).unwrap());
            set_admin_password(&conn, "secret123").unwrap();
            assert!(has_admin_password(&conn).unwrap());
            assert!(verify_admin_password(&conn, "secret123").unwrap());
            assert!(!verify_admin_password(&conn, "wrong").unwrap());

            // Создаём 12 бэкапов и проверяем, что осталось не больше 10
            for _ in 0..12 {
                std::thread::sleep(std::time::Duration::from_millis(5));
                let p = create_backup(&conn, &dir).unwrap();
                assert!(Path::new(&p).exists());
            }
        }

        let backup_count = fs::read_dir(dir.join("backups"))
            .unwrap()
            .filter_map(|e| e.ok())
            .count();
        assert_eq!(backup_count, MAX_BACKUPS);

        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn photo_pipeline_generates_lightweight_thumbs() {
        let dir = temp_dir("photo");
        let media_dir = dir.join("media");
        let test_img = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("data")
            .join("test")
            .join("test.jpg");

        let processed = process_and_save_photo(&test_img, &media_dir).expect("process photo");
        let thumb_256 = media_dir.join("thumbs").join(&processed.file_name);
        let thumb_512 = media_dir
            .join("thumbs")
            .join(format!("{}_512.jpg", processed.sha256));

        assert!(thumb_256.exists());
        assert!(thumb_512.exists());
        assert!(fs::metadata(&thumb_256).unwrap().len() < 100_000);
        assert!(fs::metadata(&thumb_512).unwrap().len() < 100_000);

        // Проверка файла с кириллицей, пробелами и символом № в пути
        let cyrillic_copy = dir.join("Родник тест №1 (Бирск).jpg");
        fs::copy(&test_img, &cyrillic_copy).unwrap();
        let processed_cyr = process_and_save_photo(&cyrillic_copy, &media_dir)
            .expect("process cyrillic photo");
        assert_eq!(processed_cyr.sha256, processed.sha256);

        let _ = fs::remove_dir_all(dir);
    }
}
