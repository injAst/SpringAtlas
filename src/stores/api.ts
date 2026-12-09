import { invoke } from "@tauri-apps/api/core";

export interface SpringDto {
  id: string;
  name: string;
  alt_names: string;
  lat: number;
  lon: number;
  district: string;
  nearest_settlement: string;
  spring_type: string;
  description: string;
  captage: string;
  sanitary_state: string;
  usage: string;
  seasonality: string;
  threats: string;
  source: string;
  survey_date: string | null;
  tags: string;
  cover_photo_id: string | null;
  cover_photo_file: string | null;
  measurements_count: number;
  created_at: string;
  updated_at: string;
  revision: number;
  deleted_at: string | null;
}

export interface PhotoDto {
  id: string;
  spring_id: string;
  file_name: string;
  width: number | null;
  height: number | null;
  caption: string;
  taken_at: string | null;
  sort_order: number;
  sha256: string;
  created_at: string;
}

export interface MeasurementDto {
  id: string;
  spring_id: string;
  measured_at: string;
  parameter: string;
  value: number;
  unit: string;
  method: string;
  author: string;
  created_at: string;
}

export interface SpringFullDto {
  spring: SpringDto;
  photos: PhotoDto[];
  measurements: MeasurementDto[];
}

export interface AppDirsDto {
  app_data_dir: string;
  media_dir: string;
  originals_dir: string;
  thumbs_dir: string;
  db_path: string;
}

export interface SpringFilter {
  district?: string;
  captage?: string;
  sanitary_state?: string;
  has_measurements?: boolean;
  query?: string;
  include_deleted?: boolean;
}

export async function getSprings(filter: SpringFilter = {}): Promise<SpringDto[]> {
  return invoke<SpringDto[]>("get_springs", {
    district: filter.district ?? null,
    captage: filter.captage ?? null,
    sanitaryState: filter.sanitary_state ?? null,
    hasMeasurements: filter.has_measurements ?? null,
    query: filter.query ?? null,
    includeDeleted: filter.include_deleted ?? false,
  });
}

export async function getSpring(id: string): Promise<SpringFullDto> {
  return invoke<SpringFullDto>("get_spring", { id });
}

export async function getPhotos(springId: string): Promise<PhotoDto[]> {
  return invoke<PhotoDto[]>("get_photos", { springId });
}

export async function getMeasurements(springId: string): Promise<MeasurementDto[]> {
  return invoke<MeasurementDto[]>("get_measurements", { springId });
}

export async function getAppDirs(): Promise<AppDirsDto> {
  return invoke<AppDirsDto>("get_app_dirs");
}

export interface AppStatsDto {
  app_version: string;
  schema_version: number;
  total_springs: number;
  last_import_at: string | null;
  last_export_at: string | null;
  app_data_dir: string;
  is_portable: boolean;
}

export async function getAppStats(): Promise<AppStatsDto> {
  return invoke<AppStatsDto>("get_app_stats");
}

// --- Stage 4: Admin & Mutations ---

export interface AdminStatusDto {
  has_password: boolean;
  authenticated: boolean;
}

export interface SpringInput {
  name: string;
  alt_names: string;
  lat: number;
  lon: number;
  district: string;
  nearest_settlement: string;
  spring_type: string;
  description: string;
  captage: string;
  sanitary_state: string;
  usage: string;
  seasonality: string;
  threats: string;
  source: string;
  survey_date: string | null;
  tags: string;
}

export interface MeasurementInput {
  measured_at: string;
  parameter: string;
  value: number;
  unit: string;
  method: string;
  author: string;
}

export interface GpsCoords {
  lat: number;
  lon: number;
}

export interface AddedPhotoDto {
  photo: PhotoDto;
  gps: GpsCoords | null;
}

export async function adminCheck(): Promise<AdminStatusDto> {
  return invoke<AdminStatusDto>("admin_check");
}

export async function adminSetPassword(password: string): Promise<AdminStatusDto> {
  return invoke<AdminStatusDto>("admin_set_password", { password });
}

export async function adminLogin(password: string): Promise<AdminStatusDto> {
  return invoke<AdminStatusDto>("admin_login", { password });
}

export async function adminLogout(): Promise<AdminStatusDto> {
  return invoke<AdminStatusDto>("admin_logout");
}

export async function backupNow(): Promise<string> {
  return invoke<string>("backup_now");
}

export async function createSpring(input: SpringInput): Promise<SpringFullDto> {
  return invoke<SpringFullDto>("create_spring", { input });
}

export async function updateSpring(id: string, input: SpringInput): Promise<SpringFullDto> {
  return invoke<SpringFullDto>("update_spring", { id, input });
}

export async function deleteSpring(id: string): Promise<void> {
  return invoke<void>("delete_spring", { id });
}

export async function addMeasurement(
  springId: string,
  input: MeasurementInput
): Promise<MeasurementDto> {
  return invoke<MeasurementDto>("add_measurement", { springId, input });
}

export async function deleteMeasurement(id: string): Promise<void> {
  return invoke<void>("delete_measurement", { id });
}

export async function extractPhotoGps(filePath: string): Promise<GpsCoords | null> {
  return invoke<GpsCoords | null>("extract_photo_gps", { filePath });
}

export async function addPhoto(
  springId: string,
  filePath: string,
  caption = ""
): Promise<AddedPhotoDto> {
  return invoke<AddedPhotoDto>("add_photo", { springId, filePath, caption });
}

export async function removePhoto(photoId: string): Promise<void> {
  return invoke<void>("remove_photo", { photoId });
}

export async function setCoverPhoto(springId: string, photoId: string): Promise<void> {
  return invoke<void>("set_cover_photo", { springId, photoId });
}

export async function reorderPhotos(springId: string, orderedPhotoIds: string[]): Promise<void> {
  return invoke<void>("reorder_photos", { springId, orderedPhotoIds });
}

export async function updatePhotoMeta(
  photoId: string,
  caption: string,
  takenAt?: string | null
): Promise<void> {
  return invoke<void>("update_photo_meta", {
    photoId,
    caption,
    takenAt: takenAt ?? null,
  });
}

// --- Stage 5: Data Packs (.sapx) & Excel/CSV ---

export interface PackCounts {
  springs: number;
  photos: number;
  measurements: number;
}

export interface PackManifest {
  format: number;
  schema_version: number;
  exported_at: string;
  author: string;
  mode: string;
  since: string | null;
  counts: PackCounts;
}

export interface PackExportReport {
  path: string;
  manifest: PackManifest;
  bytes: number;
}

export interface PackPreviewDto {
  manifest: PackManifest;
  added: number;
  updated: number;
  deleted: number;
  skipped: number;
  sample_added: string[];
  sample_updated: string[];
  sample_deleted: string[];
}

export interface PackApplyReportDto {
  added: number;
  updated: number;
  deleted: number;
  skipped: number;
  media_copied: number;
}

export interface TablePreviewDto {
  headers: string[];
  preview_rows: string[][];
  total_rows: number;
}

export interface TableImportReportDto {
  imported: number;
  skipped: number;
  photos_attached: number;
  errors: string[];
}

export async function exportPack(
  outputPath: string,
  mode: "full" | "incremental",
  since?: string,
  author?: string
): Promise<PackExportReport> {
  return invoke<PackExportReport>("export_pack", {
    outputPath,
    mode,
    since: since ?? null,
    author: author ?? null,
  });
}

export async function previewPack(packPath: string): Promise<PackPreviewDto> {
  return invoke<PackPreviewDto>("preview_pack", { packPath });
}

export async function applyPack(
  packPath: string,
  force = false
): Promise<PackApplyReportDto> {
  return invoke<PackApplyReportDto>("apply_pack", { packPath, force });
}

export async function downloadRemotePack(url: string, fileName: string): Promise<string> {
  return invoke<string>("download_remote_pack", { url, fileName });
}

export async function saveTempPackBytes(fileName: string, bytes: number[]): Promise<string> {
  return invoke<string>("save_temp_pack_bytes", { fileName, bytes });
}

export async function exportCsv(outputPath: string): Promise<number> {
  return invoke<number>("export_csv", { outputPath });
}

export async function previewTable(filePath: string): Promise<TablePreviewDto> {
  return invoke<TablePreviewDto>("preview_table", { filePath });
}

export async function importTable(
  filePath: string,
  mapping: Record<string, string>,
  photosDir?: string
): Promise<TableImportReportDto> {
  return invoke<TableImportReportDto>("import_table", {
    filePath,
    mapping,
    photosDir: photosDir ?? null,
  });
}

// --- Stage 8: GPX/KML & Offline PMTiles ---

export interface TrackWaypointDto {
  name: string;
  lat: number;
  lon: number;
}

export interface TrackGeoDto {
  name: string;
  points: [number, number][];
  distance_km: number;
  waypoints: TrackWaypointDto[];
}

export interface OfflineMapDto {
  name: string;
  file_name: string;
  path: string;
  bytes: number;
}

export async function exportGpx(outputPath: string, springIds?: string[]): Promise<number> {
  return invoke<number>("export_gpx", {
    outputPath,
    springIds: springIds ?? null,
  });
}

export async function parseTrackFile(filePath: string): Promise<TrackGeoDto> {
  return invoke<TrackGeoDto>("parse_track_file", { filePath });
}

export async function listOfflineMaps(): Promise<OfflineMapDto[]> {
  return invoke<OfflineMapDto[]>("list_offline_maps");
}

export async function importOfflineMap(filePath: string): Promise<OfflineMapDto> {
  return invoke<OfflineMapDto>("import_offline_map", { filePath });
}

export async function removeOfflineMap(fileName: string): Promise<void> {
  return invoke<void>("remove_offline_map", { fileName });
}

// --- Stage 9: Trash, Backups, Audit, Password & Analytics ---

export interface AuditLogDto {
  id: number;
  at: string;
  action: string;
  entity: string;
  entity_id: string;
  details: string;
}

export interface BackupFileDto {
  file_name: string;
  bytes: number;
  modified_at: string;
}

export interface CountBucketDto {
  label: string;
  count: number;
}

export interface AnalyticsDto {
  total_springs: number;
  deleted_springs: number;
  total_photos: number;
  total_measurements: number;
  pdk_violations: number;
  by_district: CountBucketDto[];
  by_sanitary_state: CountBucketDto[];
  by_captage: CountBucketDto[];
  by_seasonality: CountBucketDto[];
}

export async function listDeletedSprings(): Promise<SpringDto[]> {
  return invoke<SpringDto[]>("list_deleted_springs");
}

export async function restoreSpring(id: string): Promise<SpringFullDto> {
  return invoke<SpringFullDto>("restore_spring", { id });
}

export async function listAuditLog(limit = 100): Promise<AuditLogDto[]> {
  return invoke<AuditLogDto[]>("list_audit_log", { limit });
}

export async function listBackups(): Promise<BackupFileDto[]> {
  return invoke<BackupFileDto[]>("list_backups");
}

export async function restoreBackup(fileName: string): Promise<void> {
  return invoke<void>("restore_backup", { fileName });
}

export async function adminChangePassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  return invoke<void>("admin_change_password", { currentPassword, newPassword });
}

export async function getAnalytics(): Promise<AnalyticsDto> {
  return invoke<AnalyticsDto>("get_analytics");
}
