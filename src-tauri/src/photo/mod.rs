use std::fs;
use std::io::Cursor;
use std::path::Path;

use exif::{In, Reader, Tag, Value};
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, GenericImageView};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GpsCoords {
    pub lat: f64,
    pub lon: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExifMeta {
    pub orientation: u32,
    pub taken_at: Option<String>,
    pub gps: Option<GpsCoords>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProcessedPhoto {
    pub file_name: String,
    pub sha256: String,
    pub width: i64,
    pub height: i64,
    pub taken_at: Option<String>,
    pub gps: Option<GpsCoords>,
}

fn dms_to_decimal(rationals: &[exif::Rational], ref_str: &str) -> Option<f64> {
    if rationals.len() < 3 {
        return None;
    }
    let deg = rationals[0].to_f64();
    let min = rationals[1].to_f64();
    let sec = rationals[2].to_f64();
    if !deg.is_finite() || !min.is_finite() || !sec.is_finite() {
        return None;
    }
    let mut val = deg + min / 60.0 + sec / 3600.0;
    let r = ref_str.trim().to_uppercase();
    if r == "S" || r == "W" {
        val = -val;
    }
    Some(val)
}

pub fn read_exif_meta(bytes: &[u8]) -> ExifMeta {
    let mut cursor = Cursor::new(bytes);
    let Ok(exif_data) = Reader::new().read_from_container(&mut cursor) else {
        return ExifMeta {
            orientation: 1,
            taken_at: None,
            gps: None,
        };
    };

    let orientation = exif_data
        .get_field(Tag::Orientation, In::PRIMARY)
        .and_then(|f| f.value.get_uint(0))
        .unwrap_or(1);

    let taken_at = exif_data
        .get_field(Tag::DateTimeOriginal, In::PRIMARY)
        .or_else(|| exif_data.get_field(Tag::DateTime, In::PRIMARY))
        .map(|f| f.display_value().to_string().trim_matches('"').to_string());

    let lat = exif_data
        .get_field(Tag::GPSLatitude, In::PRIMARY)
        .and_then(|f| match &f.value {
            Value::Rational(v) => Some(v.as_slice()),
            _ => None,
        });
    let lat_ref = exif_data
        .get_field(Tag::GPSLatitudeRef, In::PRIMARY)
        .map(|f| f.display_value().to_string())
        .unwrap_or_else(|| "N".to_string());

    let lon = exif_data
        .get_field(Tag::GPSLongitude, In::PRIMARY)
        .and_then(|f| match &f.value {
            Value::Rational(v) => Some(v.as_slice()),
            _ => None,
        });
    let lon_ref = exif_data
        .get_field(Tag::GPSLongitudeRef, In::PRIMARY)
        .map(|f| f.display_value().to_string())
        .unwrap_or_else(|| "E".to_string());

    let gps = match (lat, lon) {
        (Some(la), Some(lo)) => match (dms_to_decimal(la, &lat_ref), dms_to_decimal(lo, &lon_ref)) {
            (Some(lat_val), Some(lon_val))
                if (-90.0..=90.0).contains(&lat_val) && (-180.0..=180.0).contains(&lon_val) =>
            {
                Some(GpsCoords {
                    lat: lat_val,
                    lon: lon_val,
                })
            }
            _ => None,
        },
        _ => None,
    };

    ExifMeta {
        orientation,
        taken_at,
        gps,
    }
}

fn apply_orientation(img: DynamicImage, orientation: u32) -> DynamicImage {
    match orientation {
        2 => img.fliph(),
        3 => img.rotate180(),
        4 => img.flipv(),
        5 => img.rotate90().fliph(),
        6 => img.rotate90(),
        7 => img.rotate270().fliph(),
        8 => img.rotate270(),
        _ => img,
    }
}

fn square_center_crop(img: &DynamicImage, size: u32) -> DynamicImage {
    let (w, h) = img.dimensions();
    let side = w.min(h);
    let x = (w - side) / 2;
    let y = (h - side) / 2;
    let cropped = img.crop_imm(x, y, side, side);
    cropped.resize_exact(size, size, FilterType::Triangle)
}

fn save_jpeg(img: &DynamicImage, path: &Path, quality: u8) -> Result<(), String> {
    let rgb = img.to_rgb8();
    let mut out = Vec::new();
    let mut encoder = JpegEncoder::new_with_quality(&mut out, quality);
    encoder
        .encode_image(&rgb)
        .map_err(|e| format!("Ошибка кодирования JPEG: {e}"))?;
    fs::write(path, out).map_err(|e| format!("Ошибка записи файла {}: {e}", path.display()))?;
    Ok(())
}

/// Обрабатывает загруженное фото:
/// - EXIF автоповорот, дата, GPS
/// - SHA-256 дедупликация
/// - Оригинал -> `media/originals/<sha256>.jpg`
/// - Квадратные превью 256×256 и 512×512 -> `media/thumbs/`
pub fn process_and_save_photo(source_path: &Path, media_dir: &Path) -> Result<ProcessedPhoto, String> {
    let bytes = fs::read(source_path)
        .map_err(|e| format!("Не удалось прочитать файл {}: {e}", source_path.display()))?;

    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    let sha256 = format!("{:x}", hasher.finalize());
    let file_name = format!("{sha256}.jpg");

    let exif_meta = read_exif_meta(&bytes);
    let decoded = image::load_from_memory(&bytes)
        .map_err(|e| format!("Не удалось декодировать изображение: {e}"))?;
    let oriented = apply_orientation(decoded, exif_meta.orientation);
    let (width, height) = oriented.dimensions();

    let originals_dir = media_dir.join("originals");
    let thumbs_dir = media_dir.join("thumbs");
    fs::create_dir_all(&originals_dir)
        .map_err(|e| format!("Ошибка создания originals: {e}"))?;
    fs::create_dir_all(&thumbs_dir)
        .map_err(|e| format!("Ошибка создания thumbs: {e}"))?;

    let orig_path = originals_dir.join(&file_name);
    if !orig_path.exists() {
        save_jpeg(&oriented, &orig_path, 88)?;
    }

    let thumb_256_path = thumbs_dir.join(&file_name);
    if !thumb_256_path.exists() {
        let thumb_256 = square_center_crop(&oriented, 256);
        save_jpeg(&thumb_256, &thumb_256_path, 82)?;
    }

    let thumb_512_path = thumbs_dir.join(format!("{sha256}_512.jpg"));
    if !thumb_512_path.exists() {
        let thumb_512 = square_center_crop(&oriented, 512);
        save_jpeg(&thumb_512, &thumb_512_path, 84)?;
    }

    Ok(ProcessedPhoto {
        file_name,
        sha256,
        width: i64::from(width),
        height: i64::from(height),
        taken_at: exif_meta.taken_at,
        gps: exif_meta.gps,
    })
}
