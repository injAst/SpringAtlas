/** Географическая точка в формате БД (широта, долгота) */
export interface GeoPoint {
  lat: number;
  lon: number;
}

/**
 * Координаты MapLibre GL JS / GeoJSON: строго [longitude, latitude] ([долгота, широта]).
 */
export type LngLat = [number, number];

/** Центр карты по умолчанию — Бирск, Республика Башкортостан */
export const BIRSK_CENTER: GeoPoint = { lat: 55.42, lon: 55.54 };
export const DEFAULT_ZOOM = 11;

/** Конвертация из формата БД { lat, lon } в формат MapLibre [lon, lat] */
export function toMapCoords(point: GeoPoint): LngLat {
  return [point.lon, point.lat];
}

/** Конвертация из формата MapLibre [lon, lat] в формат БД { lat, lon } */
export function fromMapCoords([lon, lat]: LngLat): GeoPoint {
  return { lat, lon };
}
