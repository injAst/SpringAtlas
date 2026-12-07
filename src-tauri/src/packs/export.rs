use std::collections::HashSet;
use std::fs::{self, File};
use std::io::Write;
use std::path::Path;

use chrono::Utc;
use rusqlite::{Connection, OptionalExtension, params};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

use crate::admin::auth::log_audit;
use crate::db::models::{SpringFilter, SpringFullDto};
use crate::db::repo;

use super::{PACK_FORMAT_VERSION, PackCounts, PackExportReport, PackManifest, SCHEMA_VERSION};

pub fn export_pack(
    conn: &Connection,
    media_dir: &Path,
    output_path: &Path,
    mode: &str,
    since: Option<String>,
    author: Option<String>,
) -> Result<PackExportReport, String> {
    let normalized_mode = if mode == "incremental" {
        "incremental"
    } else {
        "full"
    };

    let effective_since: Option<String> = if normalized_mode == "incremental" {
        match since.filter(|s| !s.trim().is_empty()) {
            Some(s) => Some(s),
            None => conn
                .query_row(
                    "SELECT value FROM settings WHERE key = 'last_export_at'",
                    [],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| format!("Ошибка чтения last_export_at: {e}"))?,
        }
    } else {
        None
    };

    let all_springs = repo::list_springs(
        conn,
        &SpringFilter {
            include_deleted: true,
            ..Default::default()
        },
    )
    .map_err(String::from)?;

    let mut full_items: Vec<SpringFullDto> = Vec::new();
    let mut total_photos = 0usize;
    let mut total_measurements = 0usize;
    let mut needed_files: HashSet<(String, String)> = HashSet::new();

    for sp in all_springs {
        if let Some(ref since_ts) = effective_since {
            if sp.updated_at.as_str() <= since_ts.as_str() {
                continue;
            }
        }
        let full = repo::get_spring(conn, &sp.id).map_err(String::from)?;
        total_photos += full.photos.len();
        total_measurements += full.measurements.len();
        for p in &full.photos {
            needed_files.insert((p.file_name.clone(), p.sha256.clone()));
        }
        full_items.push(full);
    }

    let exported_at = Utc::now().to_rfc3339();
    let manifest = PackManifest {
        format: PACK_FORMAT_VERSION,
        schema_version: SCHEMA_VERSION,
        exported_at: exported_at.clone(),
        author: author
            .filter(|a| !a.trim().is_empty())
            .unwrap_or_else(|| "admin@springatlas".to_string()),
        mode: normalized_mode.to_string(),
        since: effective_since,
        counts: PackCounts {
            springs: full_items.len(),
            photos: total_photos,
            measurements: total_measurements,
        },
    };

    if let Some(parent) = output_path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Не удалось создать папку для пакета: {e}"))?;
        }
    }

    let file = File::create(output_path)
        .map_err(|e| format!("Не удалось создать файл пакета {}: {e}", output_path.display()))?;
    let mut zip = ZipWriter::new(file);

    let json_opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    let media_opts = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);

    // manifest.json
    let manifest_json = serde_json::to_string_pretty(&manifest)
        .map_err(|e| format!("Ошибка сериализации manifest.json: {e}"))?;
    zip.start_file("manifest.json", json_opts)
        .map_err(|e| format!("Ошибка записи manifest.json в zip: {e}"))?;
    zip.write_all(manifest_json.as_bytes())
        .map_err(|e| format!("Ошибка записи данных manifest.json: {e}"))?;

    // springs.json
    let springs_json = serde_json::to_string_pretty(&full_items)
        .map_err(|e| format!("Ошибка сериализации springs.json: {e}"))?;
    zip.start_file("springs.json", json_opts)
        .map_err(|e| format!("Ошибка записи springs.json в zip: {e}"))?;
    zip.write_all(springs_json.as_bytes())
        .map_err(|e| format!("Ошибка записи данных springs.json: {e}"))?;

    // media/originals + media/thumbs (только нужные файлы)
    for (file_name, sha256) in &needed_files {
        let orig_path = media_dir.join("originals").join(file_name);
        if orig_path.exists() {
            let bytes = fs::read(&orig_path)
                .map_err(|e| format!("Ошибка чтения оригинала {file_name}: {e}"))?;
            zip.start_file(format!("media/originals/{file_name}"), media_opts)
                .map_err(|e| format!("Ошибка добавления {file_name} в zip: {e}"))?;
            zip.write_all(&bytes)
                .map_err(|e| format!("Ошибка записи {file_name} в zip: {e}"))?;
        }

        let thumb_256 = media_dir.join("thumbs").join(file_name);
        if thumb_256.exists() {
            let bytes = fs::read(&thumb_256)
                .map_err(|e| format!("Ошибка чтения превью {file_name}: {e}"))?;
            zip.start_file(format!("media/thumbs/{file_name}"), media_opts)
                .map_err(|e| format!("Ошибка добавления превью {file_name} в zip: {e}"))?;
            zip.write_all(&bytes)
                .map_err(|e| format!("Ошибка записи превью {file_name} в zip: {e}"))?;
        }

        let thumb_512_name = format!("{sha256}_512.jpg");
        let thumb_512 = media_dir.join("thumbs").join(&thumb_512_name);
        if thumb_512.exists() {
            let bytes = fs::read(&thumb_512)
                .map_err(|e| format!("Ошибка чтения превью {thumb_512_name}: {e}"))?;
            zip.start_file(format!("media/thumbs/{thumb_512_name}"), media_opts)
                .map_err(|e| format!("Ошибка добавления превью {thumb_512_name} в zip: {e}"))?;
            zip.write_all(&bytes)
                .map_err(|e| format!("Ошибка записи превью {thumb_512_name} в zip: {e}"))?;
        }
    }

    zip.finish()
        .map_err(|e| format!("Ошибка финализации zip-пакета: {e}"))?;

    let bytes = fs::metadata(output_path).map(|m| m.len()).unwrap_or(0);

    conn.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES ('last_export_at', ?1)",
        params![exported_at],
    )
    .map_err(|e| format!("Ошибка сохранения last_export_at: {e}"))?;

    log_audit(
        conn,
        "export",
        "pack",
        &output_path.to_string_lossy(),
        &format!("mode={}, springs={}", manifest.mode, manifest.counts.springs),
    )?;

    Ok(PackExportReport {
        path: output_path.to_string_lossy().into_owned(),
        manifest,
        bytes,
    })
}

pub fn export_catalog_csv(conn: &Connection, output_path: &Path) -> Result<usize, String> {
    let springs = repo::list_springs(conn, &SpringFilter::default()).map_err(String::from)?;

    let mut file = File::create(output_path)
        .map_err(|e| format!("Не удалось создать CSV {}: {e}", output_path.display()))?;
    // UTF-8 BOM, чтобы Excel на Windows сразу корректно открывал кириллицу
    file.write_all(&[0xEF, 0xBB, 0xBF])
        .map_err(|e| format!("Ошибка записи BOM: {e}"))?;

    let mut wtr = csv::Writer::from_writer(file);
    wtr.write_record([
        "id",
        "name",
        "alt_names",
        "lat",
        "lon",
        "district",
        "nearest_settlement",
        "spring_type",
        "captage",
        "sanitary_state",
        "usage",
        "seasonality",
        "threats",
        "source",
        "survey_date",
        "tags",
        "description",
        "measurements_count",
        "updated_at",
    ])
    .map_err(|e| format!("Ошибка записи заголовка CSV: {e}"))?;

    for s in &springs {
        wtr.write_record([
            s.id.as_str(),
            s.name.as_str(),
            s.alt_names.as_str(),
            &s.lat.to_string(),
            &s.lon.to_string(),
            s.district.as_str(),
            s.nearest_settlement.as_str(),
            s.spring_type.as_str(),
            s.captage.as_str(),
            s.sanitary_state.as_str(),
            s.usage.as_str(),
            s.seasonality.as_str(),
            s.threats.as_str(),
            s.source.as_str(),
            s.survey_date.as_deref().unwrap_or(""),
            s.tags.as_str(),
            s.description.as_str(),
            &s.measurements_count.to_string(),
            s.updated_at.as_str(),
        ])
        .map_err(|e| format!("Ошибка записи строки CSV: {e}"))?;
    }

    wtr.flush()
        .map_err(|e| format!("Ошибка сохранения CSV: {e}"))?;

    Ok(springs.len())
}
