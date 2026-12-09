use rusqlite::{Connection, OptionalExtension, Row, params_from_iter, types::Value};

use super::models::{DbError, MeasurementDto, PhotoDto, SpringDto, SpringFilter, SpringFullDto};

/// Преобразует пользовательский поисковый запрос в безопасный префиксный запрос FTS5.
/// Например: `?родник соколок` -> `"родник"* "соколок"*`
pub fn build_fts_query(raw: &str) -> Option<String> {
    let tokens: Vec<String> = raw
        .split(|c: char| !c.is_alphanumeric() && c != '-')
        .map(str::trim)
        .filter(|t| !t.is_empty() && t.chars().any(char::is_alphanumeric))
        .map(|t| format!("\"{}\"*", t.replace('"', "")))
        .collect();

    if tokens.is_empty() {
        None
    } else {
        Some(tokens.join(" "))
    }
}

fn map_spring_row(row: &Row<'_>) -> rusqlite::Result<SpringDto> {
    Ok(SpringDto {
        id: row.get(0)?,
        name: row.get(1)?,
        alt_names: row.get(2)?,
        lat: row.get(3)?,
        lon: row.get(4)?,
        district: row.get(5)?,
        nearest_settlement: row.get(6)?,
        spring_type: row.get(7)?,
        description: row.get(8)?,
        captage: row.get(9)?,
        sanitary_state: row.get(10)?,
        usage: row.get(11)?,
        seasonality: row.get(12)?,
        threats: row.get(13)?,
        source: row.get(14)?,
        survey_date: row.get(15)?,
        tags: row.get(16)?,
        cover_photo_id: row.get(17)?,
        cover_photo_file: row.get(18)?,
        measurements_count: row.get(19)?,
        created_at: row.get(20)?,
        updated_at: row.get(21)?,
        revision: row.get(22)?,
        deleted_at: row.get(23)?,
    })
}

const SPRING_SELECT: &str = r#"
SELECT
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
  s.cover_photo_id,
  COALESCE(
    cp.file_name,
    (SELECT p.file_name FROM photos p WHERE p.spring_id = s.id ORDER BY p.sort_order ASC, p.created_at ASC LIMIT 1)
  ) AS cover_photo_file,
  (SELECT COUNT(*) FROM measurements m WHERE m.spring_id = s.id) AS measurements_count,
  s.created_at,
  s.updated_at,
  s.revision,
  s.deleted_at
FROM springs s
LEFT JOIN photos cp ON cp.id = s.cover_photo_id
"#;

pub fn list_springs(conn: &Connection, filter: &SpringFilter) -> Result<Vec<SpringDto>, DbError> {
    let mut sql = String::from(SPRING_SELECT);
    let mut conditions: Vec<String> = Vec::new();
    let mut params: Vec<Value> = Vec::new();

    let fts_query = filter
        .query
        .as_deref()
        .and_then(build_fts_query);

    if let Some(q) = fts_query {
        let raw_clean = filter
            .query
            .as_deref()
            .unwrap_or("")
            .trim()
            .trim_start_matches(['?', '#', '*'])
            .trim();
        let lower = raw_clean.to_lowercase();
        let mut chars = lower.chars();
        let capitalized = match chars.next() {
            Some(first) => format!("{}{}", first.to_uppercase(), chars.as_str()),
            None => String::new(),
        };
        let pat_lower = format!("%{lower}%");
        let pat_cap = format!("%{capitalized}%");

        conditions.push(
            "(s.rowid IN (SELECT rowid FROM springs_fts WHERE springs_fts MATCH ?) \
             OR s.tags LIKE ? OR s.tags LIKE ? \
             OR s.nearest_settlement LIKE ? OR s.nearest_settlement LIKE ? \
             OR s.district LIKE ? OR s.district LIKE ?)"
                .to_string(),
        );
        params.push(Value::Text(q));
        params.push(Value::Text(pat_lower.clone()));
        params.push(Value::Text(pat_cap.clone()));
        params.push(Value::Text(pat_lower.clone()));
        params.push(Value::Text(pat_cap.clone()));
        params.push(Value::Text(pat_lower));
        params.push(Value::Text(pat_cap));
    }

    if !filter.include_deleted {
        conditions.push("s.deleted_at IS NULL".to_string());
    }

    if let Some(district) = filter.district.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
        conditions.push("s.district = ?".to_string());
        params.push(Value::Text(district.to_string()));
    }

    if let Some(captage) = filter.captage.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
        conditions.push("s.captage = ?".to_string());
        params.push(Value::Text(captage.to_string()));
    }

    if let Some(state) = filter
        .sanitary_state
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
    {
        conditions.push("s.sanitary_state = ?".to_string());
        params.push(Value::Text(state.to_string()));
    }

    if let Some(has_m) = filter.has_measurements {
        if has_m {
            conditions.push("EXISTS (SELECT 1 FROM measurements m WHERE m.spring_id = s.id)".to_string());
        } else {
            conditions.push("NOT EXISTS (SELECT 1 FROM measurements m WHERE m.spring_id = s.id)".to_string());
        }
    }

    if !conditions.is_empty() {
        sql.push_str(" WHERE ");
        sql.push_str(&conditions.join(" AND "));
    }

    sql.push_str(" ORDER BY s.name COLLATE NOCASE ASC");

    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params_from_iter(params), map_spring_row)?;
    let mut result = Vec::new();
    for row in rows {
        result.push(row?);
    }
    Ok(result)
}

pub fn get_spring(conn: &Connection, id: &str) -> Result<SpringFullDto, DbError> {
    let sql = format!("{SPRING_SELECT} WHERE s.id = ?");
    let spring = conn
        .query_row(&sql, [id], map_spring_row)
        .optional()?
        .ok_or_else(|| DbError::NotFound(id.to_string()))?;

    let photos = list_photos(conn, id)?;
    let measurements = list_measurements(conn, id)?;

    Ok(SpringFullDto {
        spring,
        photos,
        measurements,
    })
}

pub fn list_photos(conn: &Connection, spring_id: &str) -> Result<Vec<PhotoDto>, DbError> {
    let mut stmt = conn.prepare(
        r#"
        SELECT id, spring_id, file_name, width, height, caption, taken_at, sort_order, sha256, created_at
        FROM photos
        WHERE spring_id = ?
        ORDER BY sort_order ASC, created_at ASC
        "#,
    )?;

    let rows = stmt.query_map([spring_id], |row| {
        Ok(PhotoDto {
            id: row.get(0)?,
            spring_id: row.get(1)?,
            file_name: row.get(2)?,
            width: row.get(3)?,
            height: row.get(4)?,
            caption: row.get(5)?,
            taken_at: row.get(6)?,
            sort_order: row.get(7)?,
            sha256: row.get(8)?,
            created_at: row.get(9)?,
        })
    })?;

    let mut result = Vec::new();
    for row in rows {
        result.push(row?);
    }
    Ok(result)
}

pub fn list_measurements(conn: &Connection, spring_id: &str) -> Result<Vec<MeasurementDto>, DbError> {
    let mut stmt = conn.prepare(
        r#"
        SELECT id, spring_id, measured_at, parameter, value, unit, method, author, created_at
        FROM measurements
        WHERE spring_id = ?
        ORDER BY measured_at DESC, parameter ASC
        "#,
    )?;

    let rows = stmt.query_map([spring_id], |row| {
        Ok(MeasurementDto {
            id: row.get(0)?,
            spring_id: row.get(1)?,
            measured_at: row.get(2)?,
            parameter: row.get(3)?,
            value: row.get(4)?,
            unit: row.get(5)?,
            method: row.get(6)?,
            author: row.get(7)?,
            created_at: row.get(8)?,
        })
    })?;

    let mut result = Vec::new();
    for row in rows {
        result.push(row?);
    }
    Ok(result)
}
