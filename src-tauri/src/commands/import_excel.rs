use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use calamine::{Data, Reader, open_workbook_auto};
use chrono::Utc;
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::admin::auth::{create_backup, log_audit, require_admin};
use crate::db::AppState;
use crate::photo::process_and_save_photo;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TablePreviewDto {
    pub headers: Vec<String>,
    pub preview_rows: Vec<Vec<String>>,
    pub total_rows: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TableImportReportDto {
    pub imported: usize,
    pub skipped: usize,
    pub photos_attached: usize,
    pub errors: Vec<String>,
}

fn cell_to_string(cell: &Data) -> String {
    match cell {
        Data::Empty => String::new(),
        Data::String(s) => s.trim().to_string(),
        Data::Float(f) => f.to_string(),
        Data::Int(i) => i.to_string(),
        Data::Bool(b) => b.to_string(),
        Data::DateTime(dt) => dt.to_string(),
        Data::DateTimeIso(s) => s.trim().to_string(),
        Data::DurationIso(s) => s.trim().to_string(),
        Data::Error(e) => format!("{e:?}"),
    }
}

pub fn read_table_rows(path: &Path) -> Result<(Vec<String>, Vec<Vec<String>>), String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();

    if ext == "csv" {
        let bytes = fs::read(path)
            .map_err(|e| format!("Не удалось прочитать CSV {}: {e}", path.display()))?;
        let text = String::from_utf8_lossy(&bytes);
        let cleaned = text.strip_prefix('\u{feff}').unwrap_or(&text);

        // Автоопределение разделителя (`,` или `;`)
        let first_line = cleaned.lines().next().unwrap_or("");
        let delimiter = if first_line.matches(';').count() > first_line.matches(',').count() {
            b';'
        } else {
            b','
        };

        let mut rdr = csv::ReaderBuilder::new()
            .delimiter(delimiter)
            .flexible(true)
            .from_reader(cleaned.as_bytes());

        let headers: Vec<String> = rdr
            .headers()
            .map_err(|e| format!("Ошибка чтения заголовков CSV: {e}"))?
            .iter()
            .map(|h| h.trim().to_string())
            .collect();

        let mut rows = Vec::new();
        for rec in rdr.records() {
            let rec = rec.map_err(|e| format!("Ошибка чтения строки CSV: {e}"))?;
            rows.push(rec.iter().map(|c| c.trim().to_string()).collect());
        }
        return Ok((headers, rows));
    }

    let mut workbook = open_workbook_auto(path)
        .map_err(|e| format!("Не удалось открыть Excel/ODS файл {}: {e}", path.display()))?;
    let sheet_name = workbook
        .sheet_names()
        .first()
        .cloned()
        .ok_or_else(|| "В книге нет ни одного листа".to_string())?;
    let range = workbook
        .worksheet_range(&sheet_name)
        .map_err(|e| format!("Ошибка чтения листа '{sheet_name}': {e}"))?;

    let mut iter = range.rows();
    let Some(first_row) = iter.next() else {
        return Err("Таблица пуста".to_string());
    };

    let headers: Vec<String> = first_row.iter().map(cell_to_string).collect();
    let mut rows = Vec::new();
    for row in iter {
        let vals: Vec<String> = row.iter().map(cell_to_string).collect();
        if vals.iter().all(|v| v.is_empty()) {
            continue;
        }
        rows.push(vals);
    }

    Ok((headers, rows))
}

fn index_photos_dir(dir: &Path) -> HashMap<String, PathBuf> {
    let mut map = HashMap::new();
    let Ok(entries) = fs::read_dir(dir) else {
        return map;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_file() {
            continue;
        }
        let ext = p
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();
        if matches!(ext.as_str(), "jpg" | "jpeg" | "png" | "webp") {
            if let Some(stem) = p.file_stem().and_then(|s| s.to_str()) {
                map.insert(stem.trim().to_lowercase(), p);
            }
        }
    }
    map
}

fn parse_coord(raw: &str) -> Option<f64> {
    raw.trim().replace(',', ".").parse::<f64>().ok().filter(|v| v.is_finite())
}

pub fn import_table_into_db(
    conn: &mut Connection,
    app_data_dir: &Path,
    media_dir: &Path,
    file_path: &Path,
    mapping: &HashMap<String, String>,
    photos_dir: Option<&Path>,
) -> Result<TableImportReportDto, String> {
    let (headers, rows) = read_table_rows(file_path)?;

    let header_idx: HashMap<String, usize> = headers
        .iter()
        .enumerate()
        .map(|(i, h)| (h.clone(), i))
        .collect();

    let field_col = |field: &str| -> Option<usize> {
        mapping
            .get(field)
            .and_then(|col_name| header_idx.get(col_name))
            .copied()
    };

    let name_col = field_col("name").ok_or("Не сопоставлена обязательная колонка «Название» (name)")?;
    let lat_col = field_col("lat").ok_or("Не сопоставлена обязательная колонка «Широта» (lat)")?;
    let lon_col = field_col("lon").ok_or("Не сопоставлена обязательная колонка «Долгота» (lon)")?;

    // Автобэкап перед массовым импортом
    create_backup(conn, app_data_dir)?;

    let photo_lookup = photos_dir.map(index_photos_dir).unwrap_or_default();

    let get_cell = |row: &[String], col: Option<usize>| -> String {
        col.and_then(|i| row.get(i))
            .map(|s| s.trim().to_string())
            .unwrap_or_default()
    };

    let now = Utc::now().to_rfc3339();
    let mut imported = 0usize;
    let mut skipped = 0usize;
    let mut photos_attached = 0usize;
    let mut errors = Vec::new();

    for (idx, row) in rows.iter().enumerate() {
        let row_num = idx + 2; // +1 за заголовок, +1 за 1-индексацию
        let name = get_cell(row, Some(name_col));
        if name.is_empty() {
            skipped += 1;
            errors.push(format!("Строка {row_num}: пустое название родника"));
            continue;
        }

        let lat_raw = get_cell(row, Some(lat_col));
        let lon_raw = get_cell(row, Some(lon_col));
        let Some(lat) = parse_coord(&lat_raw) else {
            skipped += 1;
            errors.push(format!("Строка {row_num} ({name}): некорректная широта '{lat_raw}'"));
            continue;
        };
        let Some(lon) = parse_coord(&lon_raw) else {
            skipped += 1;
            errors.push(format!("Строка {row_num} ({name}): некорректная долгота '{lon_raw}'"));
            continue;
        };

        if !(-90.0..=90.0).contains(&lat) || !(-180.0..=180.0).contains(&lon) {
            skipped += 1;
            errors.push(format!(
                "Строка {row_num} ({name}): координаты вне диапазона ({lat}, {lon})"
            ));
            continue;
        }

        let id = Uuid::new_v4().to_string();
        let survey_date_str = get_cell(row, field_col("survey_date"));
        let survey_date = if survey_date_str.is_empty() {
            None
        } else {
            Some(survey_date_str)
        };

        let insert_res = conn.execute(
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
                name,
                get_cell(row, field_col("alt_names")),
                lat,
                lon,
                get_cell(row, field_col("district")),
                get_cell(row, field_col("nearest_settlement")),
                get_cell(row, field_col("spring_type")),
                get_cell(row, field_col("description")),
                get_cell(row, field_col("captage")),
                get_cell(row, field_col("sanitary_state")),
                get_cell(row, field_col("usage")),
                get_cell(row, field_col("seasonality")),
                get_cell(row, field_col("threats")),
                get_cell(row, field_col("source")),
                survey_date,
                get_cell(row, field_col("tags")),
                now,
            ],
        );

        if let Err(e) = insert_res {
            skipped += 1;
            errors.push(format!("Строка {row_num} ({name}): ошибка БД: {e}"));
            continue;
        }

        imported += 1;

        // Автоподключение фото по совпадению имени файла с названием родника
        if let Some(photo_path) = photo_lookup.get(&name.to_lowercase()) {
            if let Ok(processed) = process_and_save_photo(photo_path, media_dir) {
                let photo_id = Uuid::new_v4().to_string();
                let ok_photo = conn.execute(
                    r#"
                    INSERT INTO photos (
                      id, spring_id, file_name, width, height, caption, taken_at, sort_order, sha256, created_at
                    ) VALUES (?1, ?2, ?3, ?4, ?5, '', ?6, 0, ?7, ?8)
                    "#,
                    params![
                        photo_id,
                        id,
                        processed.file_name,
                        processed.width,
                        processed.height,
                        processed.taken_at,
                        processed.sha256,
                        now,
                    ],
                );
                if ok_photo.is_ok() {
                    let _ = conn.execute(
                        "UPDATE springs SET cover_photo_id = ?2 WHERE id = ?1",
                        params![id, photo_id],
                    );
                    photos_attached += 1;
                }
            }
        }
    }

    log_audit(
        conn,
        "import_table",
        "spring",
        &file_path.to_string_lossy(),
        &format!("imported={imported}, skipped={skipped}, photos={photos_attached}"),
    )?;

    Ok(TableImportReportDto {
        imported,
        skipped,
        photos_attached,
        errors,
    })
}

#[tauri::command]
pub fn preview_table(file_path: String) -> Result<TablePreviewDto, String> {
    let (headers, rows) = read_table_rows(Path::new(&file_path))?;
    let total_rows = rows.len();
    let preview_rows = rows.into_iter().take(6).collect();
    Ok(TablePreviewDto {
        headers,
        preview_rows,
        total_rows,
    })
}

#[tauri::command]
pub fn import_table(
    state: State<'_, AppState>,
    file_path: String,
    mapping: HashMap<String, String>,
    photos_dir: Option<String>,
) -> Result<TableImportReportDto, String> {
    require_admin(&state)?;
    let mut conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;
    let photos_path = photos_dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(Path::new);

    import_table_into_db(
        &mut conn,
        &state.app_data_dir,
        &state.media_dir,
        Path::new(&file_path),
        &mapping,
        photos_path,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::init_app_state;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("spring_atlas_csv_{label}_{nanos}"))
    }

    #[test]
    fn import_100_rows_csv_with_error_report() {
        let dir = temp_dir("100rows");
        let state = init_app_state(dir.clone(), None).expect("init");
        let csv_path = dir.join("springs_100.csv");

        let mut content = String::from("Название;Широта;Долгота;Район\n");
        for i in 1..=98 {
            content.push_str(&format!(
                "Тест-родник {i};55,{:04};55,{:04};Бирский район\n",
                4000 + i,
                5000 + i
            ));
        }
        // 2 намеренно битые строки
        content.push_str(";55.41;55.51;Бирский район\n");
        content.push_str("Битый родник;не_число;55.51;Бирский район\n");
        fs::write(&csv_path, content).unwrap();

        let mut mapping = HashMap::new();
        mapping.insert("name".to_string(), "Название".to_string());
        mapping.insert("lat".to_string(), "Широта".to_string());
        mapping.insert("lon".to_string(), "Долгота".to_string());
        mapping.insert("district".to_string(), "Район".to_string());

        let report = {
            let mut conn = state.db.lock().unwrap();
            import_table_into_db(&mut conn, &dir, &state.media_dir, &csv_path, &mapping, None)
                .unwrap()
        };

        assert_eq!(report.imported, 98);
        assert_eq!(report.skipped, 2);
        assert_eq!(report.errors.len(), 2);

        let _ = fs::remove_dir_all(dir);
    }
}
