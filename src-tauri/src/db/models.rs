use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum DbError {
    #[error("Ошибка SQLite: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("Ошибка файловой системы: {0}")]
    Io(#[from] std::io::Error),
    #[error("Родник с ID '{0}' не найден")]
    NotFound(String),
    #[error("Внутренняя ошибка блокировки БД: {0}")]
    Lock(String),
}

impl From<DbError> for String {
    fn from(err: DbError) -> Self {
        err.to_string()
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SpringFilter {
    pub district: Option<String>,
    pub captage: Option<String>,
    pub sanitary_state: Option<String>,
    pub has_measurements: Option<bool>,
    pub query: Option<String>,
    #[serde(default)]
    pub include_deleted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpringDto {
    pub id: String,
    pub name: String,
    pub alt_names: String,
    pub lat: f64,
    pub lon: f64,
    pub district: String,
    pub nearest_settlement: String,
    pub spring_type: String,
    pub description: String,
    pub captage: String,
    pub sanitary_state: String,
    pub usage: String,
    pub seasonality: String,
    pub threats: String,
    pub source: String,
    pub survey_date: Option<String>,
    pub tags: String,
    pub cover_photo_id: Option<String>,
    pub cover_photo_file: Option<String>,
    pub measurements_count: i64,
    pub created_at: String,
    pub updated_at: String,
    pub revision: i64,
    pub deleted_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PhotoDto {
    pub id: String,
    pub spring_id: String,
    pub file_name: String,
    pub width: Option<i64>,
    pub height: Option<i64>,
    pub caption: String,
    pub taken_at: Option<String>,
    pub sort_order: i64,
    pub sha256: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MeasurementDto {
    pub id: String,
    pub spring_id: String,
    pub measured_at: String,
    pub parameter: String,
    pub value: f64,
    pub unit: String,
    pub method: String,
    pub author: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpringFullDto {
    pub spring: SpringDto,
    pub photos: Vec<PhotoDto>,
    pub measurements: Vec<MeasurementDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppDirsDto {
    pub app_data_dir: String,
    pub media_dir: String,
    pub originals_dir: String,
    pub thumbs_dir: String,
    pub db_path: String,
}
