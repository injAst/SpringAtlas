pub mod models;
pub mod repo;
pub mod seed;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use rusqlite::Connection;

use models::{AppDirsDto, DbError};

const SCHEMA_V1: &str = include_str!("schema_v1.sql");

pub struct AppState {
    pub db: Mutex<Connection>,
    pub app_data_dir: PathBuf,
    pub media_dir: PathBuf,
    pub db_path: PathBuf,
    pub is_portable: bool,
    pub admin_authenticated: Mutex<bool>,
    pub session_backup_done: Mutex<bool>,
}

impl AppState {
    pub fn dirs_dto(&self) -> AppDirsDto {
        AppDirsDto {
            app_data_dir: clean_path(&self.app_data_dir),
            media_dir: clean_path(&self.media_dir),
            originals_dir: clean_path(&self.media_dir.join("originals")),
            thumbs_dir: clean_path(&self.media_dir.join("thumbs")),
            db_path: clean_path(&self.db_path),
        }
    }
}

pub fn clean_path(path: &Path) -> String {
    let s = path.to_string_lossy();
    s.strip_prefix(r"\\?\").unwrap_or(&s).to_string()
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), DbError> {
    if !src.exists() {
        return Ok(());
    }
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let file_type = entry.file_type()?;
        let target = dst.join(entry.file_name());
        if file_type.is_dir() {
            copy_dir_recursive(&entry.path(), &target)?;
        } else if !target.exists() {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

pub fn run_migrations(conn: &Connection) -> Result<(), DbError> {
    conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;")?;
    let version: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    if version < 1 {
        conn.execute_batch(SCHEMA_V1)?;
    }
    Ok(())
}

pub fn resolve_data_dir(
    exe_dir: Option<&Path>,
    default_app_data_dir: PathBuf,
) -> (PathBuf, bool) {
    if let Some(dir) = exe_dir {
        if dir.join("portable.flag").exists() {
            return (dir.join("SpringAtlasData"), true);
        }
    }
    (default_app_data_dir, false)
}

pub fn init_app_state(
    app_data_dir: PathBuf,
    seed_source_dir: Option<&Path>,
) -> Result<AppState, DbError> {
    init_app_state_with_mode(app_data_dir, seed_source_dir, false)
}

pub fn init_app_state_with_mode(
    app_data_dir: PathBuf,
    seed_source_dir: Option<&Path>,
    is_portable: bool,
) -> Result<AppState, DbError> {
    fs::create_dir_all(&app_data_dir)?;
    let media_dir = app_data_dir.join("media");
    fs::create_dir_all(media_dir.join("originals"))?;
    fs::create_dir_all(media_dir.join("thumbs"))?;
    fs::create_dir_all(app_data_dir.join("backups"))?;

    let db_path = app_data_dir.join("atlas.db");

    // Первый запуск: если БД ещё нет, копируем ресурсы из data/seed/* (если они есть)
    if !db_path.exists() {
        if let Some(seed_dir) = seed_source_dir {
            copy_dir_recursive(seed_dir, &app_data_dir)?;
        }
    }

    let mut conn = Connection::open(&db_path)?;
    run_migrations(&conn)?;
    seed::ensure_seed_data(&mut conn)?;

    Ok(AppState {
        db: Mutex::new(conn),
        app_data_dir,
        media_dir,
        db_path,
        is_portable,
        admin_authenticated: Mutex::new(false),
        session_backup_done: Mutex::new(false),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use models::SpringFilter;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("spring_atlas_test_{label}_{nanos}"))
    }

    #[test]
    fn first_run_and_idempotent_restart() {
        let dir = temp_dir("idempotent");
        {
            let state = init_app_state(dir.clone(), None).expect("init 1");
            let conn = state.db.lock().unwrap();
            let list = repo::list_springs(&conn, &SpringFilter::default()).unwrap();
            assert_eq!(list.len(), 14);
        }
        // Повторный запуск не должен дублировать данные
        {
            let state = init_app_state(dir.clone(), None).expect("init 2");
            let conn = state.db.lock().unwrap();
            let list = repo::list_springs(&conn, &SpringFilter::default()).unwrap();
            assert_eq!(list.len(), 14);
        }
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn fts_search_and_soft_delete() {
        let dir = temp_dir("fts");
        let state = init_app_state(dir.clone(), None).expect("init");
        let conn = state.db.lock().unwrap();

        // FTS-запрос `?родник` из критериев готовности Этапа 1
        let filter = SpringFilter {
            query: Some("?родник".to_string()),
            ..Default::default()
        };
        let found = repo::list_springs(&conn, &filter).unwrap();
        assert!(!found.is_empty(), "FTS ?родник должен находить записи");

        // Поиск по тегу и населённому пункту (Этап 10)
        let by_tag = repo::list_springs(
            &conn,
            &SpringFilter {
                query: Some("купель".to_string()),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(!by_tag.is_empty(), "Поиск по тегу 'купель' должен находить родник");

        let by_settlement = repo::list_springs(
            &conn,
            &SpringFilter {
                query: Some("пономарёвка".to_string()),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(!by_settlement.is_empty(), "Поиск по н.п. 'пономарёвка' должен находить Никольский родник");

        // Поиск конкретного родника
        let sokolok = repo::list_springs(
            &conn,
            &SpringFilter {
                query: Some("Соколок".to_string()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(sokolok.len(), 1);
        let id = sokolok[0].id.clone();

        // Проверка get_spring + замеры
        let full = repo::get_spring(&conn, &id).unwrap();
        assert_eq!(full.spring.name, "Ключ Соколок");
        assert_eq!(full.measurements.len(), 3);

        // Мягкое удаление скрывает запись из FTS-выборки
        conn.execute(
            "UPDATE springs SET deleted_at = '2026-12-08T02:00:00Z', revision = revision + 1 WHERE id = ?1",
            [&id],
        )
        .unwrap();

        let after_delete = repo::list_springs(
            &conn,
            &SpringFilter {
                query: Some("Соколок".to_string()),
                include_deleted: false,
                ..Default::default()
            },
        )
        .unwrap();
        assert!(after_delete.is_empty(), "Мягко удалённый родник не должен попадать в поиск");

        let with_deleted = repo::list_springs(
            &conn,
            &SpringFilter {
                query: Some("Соколок".to_string()),
                include_deleted: true,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(with_deleted.len(), 1);

        drop(conn);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn fts_1000_springs_under_200ms_and_punctuation_edge_cases() {
        let dir = temp_dir("perf1000");
        let state = init_app_state(dir.clone(), None).expect("init");
        {
            let mut conn = state.db.lock().unwrap();
            let tx = conn.transaction().unwrap();
            for i in 0..1000 {
                tx.execute(
                    r#"
                    INSERT INTO springs (
                      id, name, alt_names, lat, lon, district, nearest_settlement,
                      spring_type, description, captage, sanitary_state, usage,
                      seasonality, threats, source, survey_date, tags,
                      cover_photo_id, created_at, updated_at, revision, deleted_at
                    ) VALUES (
                      ?1, ?2, '', 55.42, 55.54, 'Бирский район', 'г. Бирск',
                      '', ?3, 'каптаж', 'хорошее', 'питьевое',
                      'постоянный', '', 'Тест', '2026-08-01', '',
                      NULL, '2026-12-08T00:00:00Z', '2026-12-08T00:00:00Z', 1, NULL
                    )
                    "#,
                    rusqlite::params![
                        format!("99000000-0000-4000-8000-{i:012}"),
                        format!("Испытательный родник №{i}"),
                        if i == 777 { "Уникальный карстовый ключ" } else { "Обычное описание родника" },
                    ],
                )
                .unwrap();
            }
            tx.commit().unwrap();
        }

        let conn = state.db.lock().unwrap();

        // Поиск по 1000+ записей должен выполняться быстрее 200 мс
        let t0 = std::time::Instant::now();
        let hit = repo::list_springs(
            &conn,
            &SpringFilter {
                query: Some("Уникальный карстовый".to_string()),
                ..Default::default()
            },
        )
        .unwrap();
        let elapsed_ms = t0.elapsed().as_millis();
        assert_eq!(hit.len(), 1);
        assert!(elapsed_ms < 200, "FTS5 поиск занял {elapsed_ms} мс (> 200 мс)");

        // Краевые случаи со спецсимволами не должны падать
        let punct = repo::list_springs(
            &conn,
            &SpringFilter {
                query: Some("--- ??? \"\"\" ***".to_string()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(punct.len(), 1014);

        drop(conn);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn portable_flag_switches_data_dir() {
        let dir = temp_dir("portable_flag");
        let default_dir = dir.join("default_appdata");
        let exe_dir = dir.join("usb_stick");
        fs::create_dir_all(&exe_dir).unwrap();

        // Без portable.flag используется стандартная папка
        let (resolved, is_portable) = resolve_data_dir(Some(&exe_dir), default_dir.clone());
        assert!(!is_portable);
        assert_eq!(resolved, default_dir);

        // С portable.flag данные хранятся рядом с .exe в SpringAtlasData
        fs::write(exe_dir.join("portable.flag"), b"portable").unwrap();
        let (resolved_p, is_portable_p) = resolve_data_dir(Some(&exe_dir), default_dir.clone());
        assert!(is_portable_p);
        assert_eq!(resolved_p, exe_dir.join("SpringAtlasData"));

        let state = init_app_state_with_mode(resolved_p.clone(), None, true).unwrap();
        assert!(state.is_portable);
        assert!(resolved_p.join("atlas.db").exists());

        drop(state);
        let _ = fs::remove_dir_all(dir);
    }
}
