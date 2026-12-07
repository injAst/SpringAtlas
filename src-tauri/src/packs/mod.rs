pub mod export;
pub mod import;

use serde::{Deserialize, Serialize};

pub const PACK_FORMAT_VERSION: i64 = 1;
pub const SCHEMA_VERSION: i64 = 1;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PackCounts {
    pub springs: usize,
    pub photos: usize,
    pub measurements: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PackManifest {
    pub format: i64,
    pub schema_version: i64,
    pub exported_at: String,
    pub author: String,
    pub mode: String, // "full" | "incremental"
    pub since: Option<String>,
    pub counts: PackCounts,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PackExportReport {
    pub path: String,
    pub manifest: PackManifest,
    pub bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PackPreviewDto {
    pub manifest: PackManifest,
    pub added: usize,
    pub updated: usize,
    pub deleted: usize,
    pub skipped: usize,
    pub sample_added: Vec<String>,
    pub sample_updated: Vec<String>,
    pub sample_deleted: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PackApplyReportDto {
    pub added: usize,
    pub updated: usize,
    pub deleted: usize,
    pub skipped: usize,
    pub media_copied: usize,
}
