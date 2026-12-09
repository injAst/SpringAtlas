use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Read;
use std::path::Path;

use chrono::Utc;
use rusqlite::{Connection, params};
use zip::ZipArchive;

use crate::admin::auth::{create_backup, log_audit};
use crate::db::models::SpringFullDto;

use super::{
    PACK_FORMAT_VERSION, PackApplyReportDto, PackManifest, PackPreviewDto, SCHEMA_VERSION,
};

struct LoadedPack {
    manifest: PackManifest,
    springs: Vec<SpringFullDto>,
}

fn read_pack_json(pack_path: &Path) -> Result<LoadedPack, String> {
    let file = File::open(pack_path)
        .map_err(|e| format!("Не удалось открыть пакет {}: {e}", pack_path.display()))?;
    let mut archive =
        ZipArchive::new(file).map_err(|e| format!("Повреждён zip-архив пакета: {e}"))?;

    let manifest: PackManifest = {
        let mut mf = archive
            .by_name("manifest.json")
            .map_err(|_| "В пакете отсутствует manifest.json".to_string())?;
        let mut s = String::new();
        mf.read_to_string(&mut s)
            .map_err(|e| format!("Ошибка чтения manifest.json: {e}"))?;
        serde_json::from_str(&s).map_err(|e| format!("Некорректный JSON в manifest.json: {e}"))?
    };

    if manifest.format != PACK_FORMAT_VERSION {
        return Err(format!(
            "Неподдерживаемый формат пакета: {} (ожидается {})",
            manifest.format, PACK_FORMAT_VERSION
        ));
    }
    if manifest.schema_version > SCHEMA_VERSION {
        return Err(format!(
            "Версия схемы пакета ({}) новее версии приложения ({}). Обновите SpringAtlas.",
            manifest.schema_version, SCHEMA_VERSION
        ));
    }

    let springs: Vec<SpringFullDto> = {
        let mut sf = archive
            .by_name("springs.json")
            .map_err(|_| "В пакете отсутствует springs.json".to_string())?;
        let mut s = String::new();
        sf.read_to_string(&mut s)
            .map_err(|e| format!("Ошибка чтения springs.json: {e}"))?;
        serde_json::from_str(&s).map_err(|e| format!("Некорректный JSON в springs.json: {e}"))?
    };

    Ok(LoadedPack { manifest, springs })
}

fn load_local_revisions(conn: &Connection) -> Result<HashMap<String, (i64, Option<String>)>, String> {
    let mut stmt = conn
        .prepare("SELECT id, revision, deleted_at FROM springs")
        .map_err(|e| format!("Ошибка чтения локальных revision: {e}"))?;
    let rows = stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, Option<String>>(2)?)))
        .map_err(|e| format!("Ошибка запроса revision: {e}"))?;

    let mut map = HashMap::new();
    for row in rows {
        let (id, rev, del) = row.map_err(|e| format!("Ошибка строки revision: {e}"))?;
        map.insert(id, (rev, del));
    }
    Ok(map)
}

pub fn preview_pack(conn: &Connection, pack_path: &Path) -> Result<PackPreviewDto, String> {
    let loaded = read_pack_json(pack_path)?;
    let local = load_local_revisions(conn)?;

    let mut added = 0usize;
    let mut updated = 0usize;
    let mut deleted = 0usize;
    let mut skipped = 0usize;
    let mut sample_added = Vec::new();
    let mut sample_updated = Vec::new();
    let mut sample_deleted = Vec::new();

    for item in &loaded.springs {
        let s = &item.spring;
        match local.get(&s.id) {
            None => {
                if s.deleted_at.is_some() {
                    skipped += 1;
                } else {
                    added += 1;
                    if sample_added.len() < 5 {
                        sample_added.push(s.name.clone());
                    }
                }
            }
            Some((local_rev, local_del)) => {
                if s.revision > *local_rev {
                    if s.deleted_at.is_some() && local_del.is_none() {
                        deleted += 1;
                        if sample_deleted.len() < 5 {
                            sample_deleted.push(s.name.clone());
                        }
                    } else if s.deleted_at.is_some() {
                        skipped += 1;
                    } else {
                        updated += 1;
                        if sample_updated.len() < 5 {
                            sample_updated.push(s.name.clone());
                        }
                    }
                } else {
                    skipped += 1;
                }
            }
        }
    }

    Ok(PackPreviewDto {
        manifest: loaded.manifest,
        added,
        updated,
        deleted,
        skipped,
        sample_added,
        sample_updated,
        sample_deleted,
    })
}

fn extract_pack_media(pack_path: &Path, media_dir: &Path) -> Result<usize, String> {
    let originals_dir = media_dir.join("originals");
    let thumbs_dir = media_dir.join("thumbs");
    fs::create_dir_all(&originals_dir).map_err(|e| format!("Ошибка создания originals: {e}"))?;
    fs::create_dir_all(&thumbs_dir).map_err(|e| format!("Ошибка создания thumbs: {e}"))?;

    let file = File::open(pack_path)
        .map_err(|e| format!("Не удалось открыть архив для медиа: {e}"))?;
    let mut archive =
        ZipArchive::new(file).map_err(|e| format!("Ошибка чтения zip для медиа: {e}"))?;

    let mut copied = 0usize;
    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("Ошибка чтения элемента архива: {e}"))?;
        if entry.is_dir() {
            continue;
        }
        let name = entry.name().to_string();
        let target = if let Some(rel) = name.strip_prefix("media/originals/") {
            if rel.contains('/') || rel.contains('\\') || rel.contains("..") {
                continue;
            }
            Some(originals_dir.join(rel))
        } else if let Some(rel) = name.strip_prefix("media/thumbs/") {
            if rel.contains('/') || rel.contains('\\') || rel.contains("..") {
                continue;
            }
            Some(thumbs_dir.join(rel))
        } else {
            None
        };

        if let Some(dst) = target {
            if !dst.exists() {
                let mut bytes = Vec::new();
                entry
                    .read_to_end(&mut bytes)
                    .map_err(|e| format!("Ошибка распаковки {name}: {e}"))?;
                fs::write(&dst, &bytes)
                    .map_err(|e| format!("Ошибка записи медиа {}: {e}", dst.display()))?;
                copied += 1;
            }
        }
    }
    Ok(copied)
}

pub fn apply_pack(
    conn: &mut Connection,
    app_data_dir: &Path,
    media_dir: &Path,
    pack_path: &Path,
    force: bool,
) -> Result<PackApplyReportDto, String> {
    let loaded = read_pack_json(pack_path)?;

    // Обязательный бэкап перед импортом пакета
    create_backup(conn, app_data_dir)?;

    let media_copied = extract_pack_media(pack_path, media_dir)?;
    let local = load_local_revisions(conn)?;

    let mut added = 0usize;
    let mut updated = 0usize;
    let mut deleted = 0usize;
    let mut skipped = 0usize;

    let tx = conn
        .transaction()
        .map_err(|e| format!("Не удалось начать транзакцию импорта: {e}"))?;

    for item in &loaded.springs {
        let s = &item.spring;
        let should_apply = match local.get(&s.id) {
            None => {
                if s.deleted_at.is_some() {
                    false
                } else {
                    added += 1;
                    true
                }
            }
            Some((local_rev, local_del)) => {
                if force || s.revision > *local_rev {
                    if s.deleted_at.is_some() && local_del.is_none() {
                        deleted += 1;
                    } else if s.deleted_at.is_none() {
                        updated += 1;
                    } else {
                        skipped += 1;
                    }
                    true
                } else {
                    false
                }
            }
        };

        if !should_apply {
            skipped += 1;
            continue;
        }

        // 1. Upsert родника (cover_photo_id пока NULL, чтобы не нарушать FK до вставки фото)
        tx.execute(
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
              NULL, ?18, ?19, ?20, ?21
            )
            ON CONFLICT(id) DO UPDATE SET
              name = excluded.name,
              alt_names = excluded.alt_names,
              lat = excluded.lat,
              lon = excluded.lon,
              district = excluded.district,
              nearest_settlement = excluded.nearest_settlement,
              spring_type = excluded.spring_type,
              description = excluded.description,
              captage = excluded.captage,
              sanitary_state = excluded.sanitary_state,
              usage = excluded.usage,
              seasonality = excluded.seasonality,
              threats = excluded.threats,
              source = excluded.source,
              survey_date = excluded.survey_date,
              tags = excluded.tags,
              cover_photo_id = NULL,
              updated_at = excluded.updated_at,
              revision = excluded.revision,
              deleted_at = excluded.deleted_at
            "#,
            params![
                s.id,
                s.name,
                s.alt_names,
                s.lat,
                s.lon,
                s.district,
                s.nearest_settlement,
                s.spring_type,
                s.description,
                s.captage,
                s.sanitary_state,
                s.usage,
                s.seasonality,
                s.threats,
                s.source,
                s.survey_date,
                s.tags,
                s.created_at,
                s.updated_at,
                s.revision,
                s.deleted_at,
            ],
        )
        .map_err(|e| format!("Ошибка импорта родника '{}': {e}", s.name))?;

        // 2. Полная синхронизация фото и замеров выигравшего родника (Третий закон)
        tx.execute("DELETE FROM photos WHERE spring_id = ?1", [&s.id])
            .map_err(|e| format!("Ошибка очистки фото при слиянии: {e}"))?;
        for p in &item.photos {
            tx.execute(
                r#"
                INSERT INTO photos (
                  id, spring_id, file_name, width, height, caption, taken_at, sort_order, sha256, created_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
                "#,
                params![
                    p.id,
                    s.id,
                    p.file_name,
                    p.width,
                    p.height,
                    p.caption,
                    p.taken_at,
                    p.sort_order,
                    p.sha256,
                    p.created_at,
                ],
            )
            .map_err(|e| format!("Ошибка вставки фото при импорте: {e}"))?;
        }

        if let Some(ref cover_id) = s.cover_photo_id {
            if item.photos.iter().any(|p| &p.id == cover_id) {
                tx.execute(
                    "UPDATE springs SET cover_photo_id = ?2 WHERE id = ?1",
                    params![s.id, cover_id],
                )
                .map_err(|e| format!("Ошибка установки обложки при импорте: {e}"))?;
            }
        }

        tx.execute("DELETE FROM measurements WHERE spring_id = ?1", [&s.id])
            .map_err(|e| format!("Ошибка очистки замеров при слиянии: {e}"))?;
        for m in &item.measurements {
            tx.execute(
                r#"
                INSERT INTO measurements (
                  id, spring_id, measured_at, parameter, value, unit, method, author, created_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
                "#,
                params![
                    m.id,
                    s.id,
                    m.measured_at,
                    m.parameter,
                    m.value,
                    m.unit,
                    m.method,
                    m.author,
                    m.created_at,
                ],
            )
            .map_err(|e| format!("Ошибка вставки замера при импорте: {e}"))?;
        }
    }

    let now = Utc::now().to_rfc3339();
    tx.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES ('last_import_at', ?1)",
        params![now],
    )
    .map_err(|e| format!("Ошибка сохранения last_import_at: {e}"))?;

    tx.commit()
        .map_err(|e| format!("Ошибка фиксации транзакции импорта: {e}"))?;

    log_audit(
        conn,
        "import",
        "pack",
        &pack_path.to_string_lossy(),
        &format!("+{added} ~{updated} -{deleted} ={skipped}"),
    )?;

    Ok(PackApplyReportDto {
        added,
        updated,
        deleted,
        skipped,
        media_copied,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{init_app_state, models::SpringFilter, repo};
    use crate::packs::export::export_pack;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("spring_atlas_pack_{label}_{nanos}"))
    }

    #[test]
    fn full_incremental_and_soft_delete_sync() {
        let admin_dir = temp_dir("admin");
        let user_dir = temp_dir("user");
        let full_pack = admin_dir.join("full.sapx");
        let inc_pack = admin_dir.join("inc.sapx");

        let admin_state = init_app_state(admin_dir.clone(), None).expect("admin init");
        let user_state = init_app_state(user_dir.clone(), None).expect("user init");

        // Очистим user БД, чтобы имитировать пустую машину
        {
            let uconn = user_state.db.lock().unwrap();
            uconn.execute("DELETE FROM measurements", []).unwrap();
            uconn.execute("DELETE FROM photos", []).unwrap();
            uconn.execute("DELETE FROM springs", []).unwrap();
        }

        // 1. Полный экспорт у админа -> импорт у пользователя
        let full_report = {
            let aconn = admin_state.db.lock().unwrap();
            export_pack(&aconn, &admin_state.media_dir, &full_pack, "full", None, None).unwrap()
        };
        assert_eq!(full_report.manifest.counts.springs, 14);

        {
            let mut uconn = user_state.db.lock().unwrap();
            let prev = preview_pack(&uconn, &full_pack).unwrap();
            assert_eq!(prev.added, 14);
            let applied = apply_pack(&mut uconn, &user_dir, &user_state.media_dir, &full_pack, false).unwrap();
            assert_eq!(applied.added, 14);
            assert_eq!(
                repo::list_springs(&uconn, &SpringFilter::default()).unwrap().len(),
                14
            );

            // Повторный импорт того же пакета не создаёт дублей
            let applied_again = apply_pack(&mut uconn, &user_dir, &user_state.media_dir, &full_pack, false).unwrap();
            assert_eq!(applied_again.added, 0);
            assert_eq!(applied_again.updated, 0);
        }

        // 2. Админ мягко удаляет 1 родник -> инкрементальный экспорт -> импорт у пользователя
        {
            let aconn = admin_state.db.lock().unwrap();
            let future_ts = "2099-01-01T00:00:00Z";
            aconn
                .execute(
                    "UPDATE springs SET deleted_at = ?1, updated_at = ?1, revision = revision + 1 WHERE id = '10000000-0000-4000-8000-000000000001'",
                    [future_ts],
                )
                .unwrap();

            let inc_report = export_pack(
                &aconn,
                &admin_state.media_dir,
                &inc_pack,
                "incremental",
                Some("2027-01-01T00:00:00Z".to_string()),
                None,
            )
            .unwrap();
            assert_eq!(inc_report.manifest.counts.springs, 1);
            assert!(inc_report.bytes < full_report.bytes);
        }

        {
            let mut uconn = user_state.db.lock().unwrap();
            let prev = preview_pack(&uconn, &inc_pack).unwrap();
            assert_eq!(prev.deleted, 1);

            let applied = apply_pack(&mut uconn, &user_dir, &user_state.media_dir, &inc_pack, false).unwrap();
            assert_eq!(applied.deleted, 1);

            // У пользователя осталось 13 активных родников
            let active = repo::list_springs(&uconn, &SpringFilter::default()).unwrap();
            assert_eq!(active.len(), 13);

            // Принудительный откат (force = true) из полного пакета восстанавливает все 14 родников
            let rolled_back = apply_pack(&mut uconn, &user_dir, &user_state.media_dir, &full_pack, true).unwrap();
            assert_eq!(rolled_back.updated, 14);
            assert_eq!(
                repo::list_springs(&uconn, &SpringFilter::default()).unwrap().len(),
                14
            );
        }

        let _ = fs::remove_dir_all(admin_dir);
        let _ = fs::remove_dir_all(user_dir);
    }
}
