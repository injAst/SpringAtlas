use std::fs;
use std::path::Path;

use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::Argon2;
use chrono::Utc;
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::db::AppState;

const ADMIN_HASHES_KEY: &str = "admin_password_hashes";
const MAX_BACKUPS: usize = 10;

/// Два встроенных аккаунта администратора (Argon2id-хэши, открытые пароли не хранятся).
const DEFAULT_ADMIN_HASHES: [&str; 2] = [
    "$argon2id$v=19$m=19456,t=2,p=1$4T4qjCTwQOWvJ4BFwOZhsw$iz/1iIuqA82l8w/3+aLskDzn/F9QxRtTs6MlT/MPWC4",
    "$argon2id$v=19$m=19456,t=2,p=1$PkJd02gdSkWtyHbLCdxlKg$wGxd8wMLARsRb1TdrXZix16hke784FHJW9oIZG8PXWI",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdminStatusDto {
    pub has_password: bool,
    pub authenticated: bool,
}

fn load_admin_hashes(conn: &Connection) -> Result<Vec<String>, String> {
    let val: Option<String> = conn
        .query_row(
            "SELECT value FROM settings WHERE key = ?1",
            [ADMIN_HASHES_KEY],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("Ошибка чтения настроек: {e}"))?;

    if let Some(raw) = val {
        if let Ok(parsed) = serde_json::from_str::<Vec<String>>(&raw) {
            if !parsed.is_empty() {
                return Ok(parsed);
            }
        }
    }

    Ok(DEFAULT_ADMIN_HASHES.iter().map(|s| (*s).to_string()).collect())
}

fn hash_password(password: &str) -> Result<String, String> {
    if password.trim().len() < 4 {
        return Err("Пароль должен содержать минимум 4 символа".to_string());
    }
    let salt_bytes = Uuid::new_v4().into_bytes();
    let salt = SaltString::encode_b64(&salt_bytes)
        .map_err(|e| format!("Ошибка генерации соли: {e}"))?;
    Ok(Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map_err(|e| format!("Ошибка хэширования пароля: {e}"))?
        .to_string())
}

fn matches_hash(password: &str, hash_str: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(hash_str) else {
        return false;
    };
    Argon2::default()
        .verify_password(password.as_bytes(), &parsed)
        .is_ok()
}

pub fn has_admin_password(_conn: &Connection) -> Result<bool, String> {
    // Встроенные аккаунты администратора всегда активны — пользователь не может задать свой пароль.
    Ok(true)
}

pub fn set_admin_password(conn: &Connection, password: &str) -> Result<(), String> {
    let new_hash = hash_password(password)?;
    let mut hashes = load_admin_hashes(conn)?;
    if hashes.is_empty() {
        hashes.push(new_hash);
    } else {
        hashes[0] = new_hash;
    }
    let serialized = serde_json::to_string(&hashes)
        .map_err(|e| format!("Ошибка сериализации паролей: {e}"))?;

    conn.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES (?1, ?2)",
        params![ADMIN_HASHES_KEY, serialized],
    )
    .map_err(|e| format!("Ошибка сохранения пароля: {e}"))?;

    log_audit(conn, "set_password", "admin", "settings", "Обновлён пароль администратора")?;
    Ok(())
}

pub fn change_admin_password(
    conn: &Connection,
    current_password: &str,
    new_password: &str,
) -> Result<(), String> {
    let mut hashes = load_admin_hashes(conn)?;
    let Some(idx) = hashes.iter().position(|h| matches_hash(current_password, h)) else {
        return Err("Текущий пароль указан неверно".to_string());
    };
    hashes[idx] = hash_password(new_password)?;
    let serialized = serde_json::to_string(&hashes)
        .map_err(|e| format!("Ошибка сериализации паролей: {e}"))?;

    conn.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES (?1, ?2)",
        params![ADMIN_HASHES_KEY, serialized],
    )
    .map_err(|e| format!("Ошибка сохранения пароля: {e}"))?;

    log_audit(
        conn,
        "change_password",
        "admin",
        &format!("account_{}", idx + 1),
        "Изменён пароль администратора",
    )?;
    Ok(())
}

pub fn verify_admin_password(conn: &Connection, password: &str) -> Result<bool, String> {
    let hashes = load_admin_hashes(conn)?;
    Ok(hashes.iter().any(|h| matches_hash(password, h)))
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
            // Встроенные аккаунты активны сразу с первого запуска (без открытых паролей в тестах)
            assert!(has_admin_password(&conn).unwrap());
            assert_eq!(load_admin_hashes(&conn).unwrap().len(), 2);
            assert!(!verify_admin_password(&conn, "wrong_password_123").unwrap());

            // Смена пароля через set_admin_password и change_admin_password
            set_admin_password(&conn, "test_admin_pwd").unwrap();
            assert!(verify_admin_password(&conn, "test_admin_pwd").unwrap());
            change_admin_password(&conn, "test_admin_pwd", "test_admin_pwd_2").unwrap();
            assert!(verify_admin_password(&conn, "test_admin_pwd_2").unwrap());
            assert!(!verify_admin_password(&conn, "test_admin_pwd").unwrap());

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
