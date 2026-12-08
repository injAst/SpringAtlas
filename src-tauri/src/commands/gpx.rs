use std::collections::HashSet;
use std::fs;
use std::path::Path;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::db::{AppState, clean_path, models::SpringFilter, repo};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrackWaypointDto {
    pub name: String,
    pub lat: f64,
    pub lon: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrackGeoDto {
    pub name: String,
    /// Точки трека в формате MapLibre / GeoJSON: [lon, lat]
    pub points: Vec<[f64; 2]>,
    pub distance_km: f64,
    pub waypoints: Vec<TrackWaypointDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OfflineMapDto {
    pub name: String,
    pub file_name: String,
    pub path: String,
    pub bytes: u64,
}

fn xml_escape(raw: &str) -> String {
    raw.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

/// Расстояние по формуле гаверсинусов (в километрах)
pub fn haversine_km(lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> f64 {
    const R: f64 = 6371.0088;
    let d_lat = (lat2 - lat1).to_radians();
    let d_lon = (lon2 - lon1).to_radians();
    let a = (d_lat / 2.0).sin().powi(2)
        + lat1.to_radians().cos() * lat2.to_radians().cos() * (d_lon / 2.0).sin().powi(2);
    let c = 2.0 * a.sqrt().atan2((1.0 - a).sqrt());
    R * c
}

fn extract_attr(tag: &str, attr_name: &str) -> Option<String> {
    let patterns = [format!("{attr_name}=\""), format!("{attr_name}='")];
    for pat in patterns {
        if let Some(start) = tag.find(&pat) {
            let quote = pat.chars().last().unwrap();
            let rest = &tag[start + pat.len()..];
            if let Some(end) = rest.find(quote) {
                return Some(rest[..end].to_string());
            }
        }
    }
    None
}

fn extract_tag_text(xml: &str, tag_name: &str) -> Option<String> {
    let open = format!("<{tag_name}");
    let close = format!("</{tag_name}>");
    let start = xml.find(&open)?;
    let after_open = &xml[start + open.len()..];
    let gt = after_open.find('>')?;
    let body = &after_open[gt + 1..];
    let end = body.find(&close)?;
    let text = body[..end]
        .trim()
        .trim_start_matches("<![CDATA[")
        .trim_end_matches("]]>")
        .trim()
        .to_string();
    if text.is_empty() { None } else { Some(text) }
}

pub fn parse_gpx_str(xml: &str, fallback_name: &str) -> TrackGeoDto {
    let name = extract_tag_text(xml, "name").unwrap_or_else(|| fallback_name.to_string());
    let mut points: Vec<[f64; 2]> = Vec::new();
    let mut waypoints: Vec<TrackWaypointDto> = Vec::new();

    // Парсим <trkpt ...> и <rtept ...>
    for tag_name in ["trkpt", "rtept"] {
        let needle = format!("<{tag_name}");
        let mut cursor = xml;
        while let Some(pos) = cursor.find(&needle) {
            let after = &cursor[pos..];
            let Some(gt) = after.find('>') else { break };
            let header = &after[..=gt];
            if let (Some(lat_s), Some(lon_s)) = (extract_attr(header, "lat"), extract_attr(header, "lon")) {
                if let (Ok(lat), Ok(lon)) = (lat_s.parse::<f64>(), lon_s.parse::<f64>()) {
                    if (-90.0..=90.0).contains(&lat) && (-180.0..=180.0).contains(&lon) {
                        points.push([lon, lat]);
                    }
                }
            }
            cursor = &after[gt + 1..];
        }
        if !points.is_empty() {
            break;
        }
    }

    // Парсим <wpt ...>...</wpt>
    let mut cursor = xml;
    while let Some(pos) = cursor.find("<wpt") {
        let after = &cursor[pos..];
        let Some(gt) = after.find('>') else { break };
        let header = &after[..=gt];
        let end_wpt = after.find("</wpt>").map(|e| e + 6).unwrap_or(gt + 1);
        let block = &after[..end_wpt];

        if let (Some(lat_s), Some(lon_s)) = (extract_attr(header, "lat"), extract_attr(header, "lon")) {
            if let (Ok(lat), Ok(lon)) = (lat_s.parse::<f64>(), lon_s.parse::<f64>()) {
                if (-90.0..=90.0).contains(&lat) && (-180.0..=180.0).contains(&lon) {
                    let wp_name = extract_tag_text(block, "name")
                        .unwrap_or_else(|| format!("Точка {}", waypoints.len() + 1));
                    waypoints.push(TrackWaypointDto { name: wp_name, lat, lon });
                }
            }
        }
        cursor = &after[end_wpt..];
    }

    let distance_km = compute_track_distance_km(&points);
    TrackGeoDto {
        name,
        points,
        distance_km,
        waypoints,
    }
}

pub fn parse_kml_str(xml: &str, fallback_name: &str) -> TrackGeoDto {
    let name = extract_tag_text(xml, "name").unwrap_or_else(|| fallback_name.to_string());
    let mut points: Vec<[f64; 2]> = Vec::new();
    let mut waypoints: Vec<TrackWaypointDto> = Vec::new();

    let mut cursor = xml;
    while let Some(start) = cursor.find("<coordinates>") {
        let after = &cursor[start + "<coordinates>".len()..];
        let Some(end) = after.find("</coordinates>") else { break };
        let coords_block = &after[..end];

        let mut parsed_block: Vec<[f64; 2]> = Vec::new();
        for token in coords_block.split_whitespace() {
            let parts: Vec<&str> = token.split(',').collect();
            if parts.len() >= 2 {
                if let (Ok(lon), Ok(lat)) = (parts[0].trim().parse::<f64>(), parts[1].trim().parse::<f64>()) {
                    if (-90.0..=90.0).contains(&lat) && (-180.0..=180.0).contains(&lon) {
                        parsed_block.push([lon, lat]);
                    }
                }
            }
        }

        if parsed_block.len() == 1 {
            let [lon, lat] = parsed_block[0];
            waypoints.push(TrackWaypointDto {
                name: format!("Точка {}", waypoints.len() + 1),
                lat,
                lon,
            });
        } else if parsed_block.len() > 1 {
            points.extend(parsed_block);
        }

        cursor = &after[end + "</coordinates>".len()..];
    }

    let distance_km = compute_track_distance_km(&points);
    TrackGeoDto {
        name,
        points,
        distance_km,
        waypoints,
    }
}

fn compute_track_distance_km(points: &[[f64; 2]]) -> f64 {
    let mut total = 0.0;
    for pair in points.windows(2) {
        let [lon1, lat1] = pair[0];
        let [lon2, lat2] = pair[1];
        total += haversine_km(lat1, lon1, lat2, lon2);
    }
    (total * 1000.0).round() / 1000.0
}

pub fn build_gpx_xml(springs: &[crate::db::models::SpringDto]) -> String {
    let now = Utc::now().to_rfc3339();
    let mut out = String::from(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
         <gpx version=\"1.1\" creator=\"SpringAtlas\" xmlns=\"http://www.topografix.com/GPX/1/1\">\n",
    );
    out.push_str(&format!(
        "  <metadata>\n    <name>SpringAtlas — Каталог родников</name>\n    <time>{now}</time>\n  </metadata>\n"
    ));

    for s in springs {
        let mut desc_parts = Vec::new();
        if !s.district.is_empty() {
            desc_parts.push(s.district.clone());
        }
        if !s.nearest_settlement.is_empty() {
            desc_parts.push(s.nearest_settlement.clone());
        }
        if !s.captage.is_empty() {
            desc_parts.push(format!("каптаж: {}", s.captage));
        }
        if !s.sanitary_state.is_empty() {
            desc_parts.push(format!("состояние: {}", s.sanitary_state));
        }
        if !s.description.is_empty() {
            desc_parts.push(s.description.clone());
        }
        let desc = desc_parts.join(" · ");

        out.push_str(&format!(
            "  <wpt lat=\"{:.6}\" lon=\"{:.6}\">\n    <name>{}</name>\n    <desc>{}</desc>\n    <sym>Water Source</sym>\n  </wpt>\n",
            s.lat,
            s.lon,
            xml_escape(&s.name),
            xml_escape(&desc)
        ));
    }

    out.push_str("</gpx>\n");
    out
}

#[tauri::command]
pub fn export_gpx(
    state: State<'_, AppState>,
    output_path: String,
    spring_ids: Option<Vec<String>>,
) -> Result<usize, String> {
    let conn = state
        .db
        .lock()
        .map_err(|e| format!("Ошибка доступа к БД: {e}"))?;
    let mut springs = repo::list_springs(&conn, &SpringFilter::default()).map_err(String::from)?;

    if let Some(ids) = spring_ids {
        if !ids.is_empty() {
            let allowed: HashSet<String> = ids.into_iter().collect();
            springs.retain(|s| allowed.contains(&s.id));
        }
    }

    let xml = build_gpx_xml(&springs);
    fs::write(&output_path, xml)
        .map_err(|e| format!("Не удалось записать GPX файл: {e}"))?;
    Ok(springs.len())
}

#[tauri::command]
pub fn parse_track_file(file_path: String) -> Result<TrackGeoDto, String> {
    let path = Path::new(&file_path);
    let content = fs::read_to_string(path)
        .map_err(|e| format!("Не удалось прочитать файл трека: {e}"))?;
    let fallback = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Трек")
        .to_string();

    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();

    let parsed = if ext == "kml" {
        parse_kml_str(&content, &fallback)
    } else {
        parse_gpx_str(&content, &fallback)
    };

    if parsed.points.is_empty() && parsed.waypoints.is_empty() {
        return Err("В файле не найдено ни одной точки маршрута (GPX/KML)".to_string());
    }

    Ok(parsed)
}

#[tauri::command]
pub fn list_offline_maps(state: State<'_, AppState>) -> Result<Vec<OfflineMapDto>, String> {
    let maps_dir = state.app_data_dir.join("maps");
    fs::create_dir_all(&maps_dir).map_err(|e| format!("Ошибка создания папки maps: {e}"))?;

    let mut result = Vec::new();
    for entry in fs::read_dir(&maps_dir).map_err(|e| format!("Ошибка чтения maps: {e}"))? {
        let entry = entry.map_err(|e| format!("Ошибка элемента maps: {e}"))?;
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let is_pmtiles = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("pmtiles"))
            .unwrap_or(false);
        if !is_pmtiles {
            continue;
        }
        let file_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or_default()
            .to_string();
        let name = path
            .file_stem()
            .and_then(|n| n.to_str())
            .unwrap_or(&file_name)
            .to_string();
        let bytes = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        result.push(OfflineMapDto {
            name,
            file_name,
            path: clean_path(&path),
            bytes,
        });
    }

    result.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(result)
}

#[tauri::command]
pub fn import_offline_map(
    state: State<'_, AppState>,
    file_path: String,
) -> Result<OfflineMapDto, String> {
    let src = Path::new(&file_path);
    if !src.exists() {
        return Err("Выбранный файл .pmtiles не найден".to_string());
    }
    let ext = src
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();
    if ext != "pmtiles" {
        return Err("Поддерживаются только файлы формата .pmtiles".to_string());
    }

    let maps_dir = state.app_data_dir.join("maps");
    fs::create_dir_all(&maps_dir).map_err(|e| format!("Ошибка создания папки maps: {e}"))?;

    let file_name = src
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or("Некорректное имя файла")?
        .to_string();
    let dst = maps_dir.join(&file_name);
    fs::copy(src, &dst).map_err(|e| format!("Ошибка копирования .pmtiles: {e}"))?;

    let name = dst
        .file_stem()
        .and_then(|n| n.to_str())
        .unwrap_or(&file_name)
        .to_string();
    let bytes = fs::metadata(&dst).map(|m| m.len()).unwrap_or(0);

    Ok(OfflineMapDto {
        name,
        file_name,
        path: clean_path(&dst),
        bytes,
    })
}

#[tauri::command]
pub fn remove_offline_map(state: State<'_, AppState>, file_name: String) -> Result<(), String> {
    if file_name.contains('/') || file_name.contains('\\') || file_name.contains("..") {
        return Err("Некорректное имя файла".to_string());
    }
    let target = state.app_data_dir.join("maps").join(&file_name);
    if target.exists() {
        fs::remove_file(&target).map_err(|e| format!("Ошибка удаления карты: {e}"))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{init_app_state, repo};
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("spring_atlas_gpx_{label}_{nanos}"))
    }

    #[test]
    fn gpx_export_and_gpx_kml_parsing() {
        let dir = temp_dir("gpx");
        let state = init_app_state(dir.clone(), None).expect("init");
        let conn = state.db.lock().unwrap();
        let springs = repo::list_springs(&conn, &SpringFilter::default()).unwrap();

        let xml = build_gpx_xml(&springs);
        assert!(xml.contains("<gpx version=\"1.1\""));
        assert!(xml.contains("Ключ Соколок"));
        assert_eq!(xml.matches("<wpt ").count(), 14);

        // Парсинг GPX трека
        let sample_gpx = r#"
          <gpx version="1.1">
            <trk><name>Тропа к Соколку</name><trkseg>
              <trkpt lat="55.4200" lon="55.5400"></trkpt>
              <trkpt lat="55.4324" lon="55.5231"></trkpt>
            </trkseg></trk>
          </gpx>
        "#;
        let gpx_track = parse_gpx_str(sample_gpx, "fallback");
        assert_eq!(gpx_track.name, "Тропа к Соколку");
        assert_eq!(gpx_track.points.len(), 2);
        assert!(gpx_track.distance_km > 1.5 && gpx_track.distance_km < 2.2);

        // Парсинг KML трека
        let sample_kml = r#"
          <kml><Document><name>Подъезд к роднику</name>
            <Placemark><LineString><coordinates>
              55.5400,55.4200,0 55.5500,55.4300,0
            </coordinates></LineString></Placemark>
          </Document></kml>
        "#;
        let kml_track = parse_kml_str(sample_kml, "fallback");
        assert_eq!(kml_track.name, "Подъезд к роднику");
        assert_eq!(kml_track.points.len(), 2);
        assert!(kml_track.distance_km > 1.0 && kml_track.distance_km < 1.6);

        drop(conn);
        let _ = fs::remove_dir_all(dir);
    }
}
