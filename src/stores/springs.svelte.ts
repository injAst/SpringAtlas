import { convertFileSrc } from "@tauri-apps/api/core";
import {
  getAppDirs,
  getSpring,
  getSprings,
  type AppDirsDto,
  type SpringDto,
  type SpringFullDto,
} from "./api";
import { uiStore } from "./ui.svelte";

export type SanitaryTone = "good" | "warn" | "danger" | "neutral";
export type SortMode = "name" | "nearest" | "date" | "measurements";

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371.0088;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function getSanitaryTone(state: string): SanitaryTone {
  const s = state.trim().toLowerCase();
  if (!s) return "neutral";
  if (s.includes("хорош") || s.includes("отлич") || s.includes("норм")) return "good";
  if (s.includes("удовлетв") || s.includes("вниман") || s.includes("сомнит")) return "warn";
  if (s.includes("плох") || s.includes("угроз") || s.includes("загрязн") || s.includes("непригод"))
    return "danger";
  return "neutral";
}

const FAVORITES_STORAGE_KEY = "springatlas.favorites";

function loadSavedFavorites(): string[] {
  try {
    const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

class SpringsStore {
  springs = $state<SpringDto[]>([]);
  allDistricts = $state<string[]>([]);
  allCaptages = $state<string[]>([]);
  allSanitaryStates = $state<string[]>([]);

  query = $state("");
  district = $state("");
  captage = $state("");
  sanitaryState = $state("");
  onlyWithMeasurements = $state(false);
  onlyFavorites = $state(false);
  favoriteIds = $state<string[]>(typeof localStorage !== "undefined" ? loadSavedFavorites() : []);
  sortBy = $state<SortMode>("name");
  mapCenter = $state<{ lat: number; lon: number }>({ lat: 55.42, lon: 55.54 });

  loading = $state(false);
  loadError = $state<string | null>(null);

  selectedId = $state<string | null>(null);
  selectedFull = $state<SpringFullDto | null>(null);
  loadingDetails = $state(false);

  dirs = $state<AppDirsDto | null>(null);

  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  get hasActiveFilters(): boolean {
    return Boolean(
      this.query.trim() ||
        this.district ||
        this.captage ||
        this.sanitaryState ||
        this.onlyWithMeasurements ||
        this.onlyFavorites
    );
  }

  isFavorite(id: string): boolean {
    return this.favoriteIds.includes(id);
  }

  toggleFavorite(id: string): boolean {
    const exists = this.favoriteIds.includes(id);
    if (exists) {
      this.favoriteIds = this.favoriteIds.filter((x) => x !== id);
    } else {
      this.favoriteIds = [...this.favoriteIds, id];
    }
    try {
      localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(this.favoriteIds));
    } catch {
      // ignore storage errors
    }
    return !exists;
  }

  distanceKmTo(spring: SpringDto): number {
    return haversineKm(this.mapCenter.lat, this.mapCenter.lon, spring.lat, spring.lon);
  }

  get sortedSprings(): SpringDto[] {
    const arr = this.onlyFavorites
      ? this.springs.filter((s) => this.favoriteIds.includes(s.id))
      : [...this.springs];
    if (this.sortBy === "nearest") {
      arr.sort((a, b) => this.distanceKmTo(a) - this.distanceKmTo(b));
    } else if (this.sortBy === "date") {
      arr.sort((a, b) => (b.survey_date ?? "").localeCompare(a.survey_date ?? ""));
    } else if (this.sortBy === "measurements") {
      arr.sort(
        (a, b) =>
          b.measurements_count - a.measurements_count || a.name.localeCompare(b.name, "ru")
      );
    } else {
      arr.sort((a, b) => a.name.localeCompare(b.name, "ru"));
    }
    return arr;
  }

  async init() {
    try {
      this.dirs = await getAppDirs();
    } catch (err) {
      console.warn("get_app_dirs недоступен (возможно, открыто в браузере):", err);
    }
    await this.loadSprings();
  }

  async loadSprings() {
    this.loading = true;
    this.loadError = null;
    try {
      const list = await getSprings({
        query: this.query.trim() || undefined,
        district: this.district || undefined,
        captage: this.captage || undefined,
        sanitary_state: this.sanitaryState || undefined,
        has_measurements: this.onlyWithMeasurements ? true : undefined,
      });
      this.springs = list;

      if (!this.hasActiveFilters) {
        this.allDistricts = Array.from(
          new Set(list.map((s) => s.district.trim()).filter(Boolean))
        ).sort((a, b) => a.localeCompare(b, "ru"));
        this.allCaptages = Array.from(
          new Set(list.map((s) => s.captage.trim()).filter(Boolean))
        ).sort((a, b) => a.localeCompare(b, "ru"));
        this.allSanitaryStates = Array.from(
          new Set(list.map((s) => s.sanitary_state.trim()).filter(Boolean))
        ).sort((a, b) => a.localeCompare(b, "ru"));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.loadError = msg;
      uiStore.pushToast(`Не удалось загрузить родники: ${msg}`, "error");
    } finally {
      this.loading = false;
    }
  }

  setQueryDebounced(value: string) {
    this.query = value;
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      this.loadSprings();
    }, 150);
  }

  async applyFilters() {
    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
    await this.loadSprings();
  }

  async resetFilters() {
    this.query = "";
    this.district = "";
    this.captage = "";
    this.sanitaryState = "";
    this.onlyWithMeasurements = false;
    this.onlyFavorites = false;
    await this.applyFilters();
  }

  async selectSpring(id: string) {
    this.selectedId = id;
    this.loadingDetails = true;

    // На узких окнах (125-150% масштаб) сворачиваем левый список при открытии паспорта
    if (typeof window !== "undefined" && window.innerWidth <= 1180) {
      uiStore.closeSidebar();
    }

    try {
      this.selectedFull = await getSpring(id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      uiStore.pushToast(`Не удалось открыть паспорт: ${msg}`, "error");
      this.selectedFull = null;
    } finally {
      this.loadingDetails = false;
    }
  }

  clearSelection() {
    this.selectedId = null;
    this.selectedFull = null;
  }

  resolvePhotoUrl(fileName: string | null | undefined, useThumb = true): string | null {
    if (!fileName || !this.dirs) return null;
    const base = useThumb ? this.dirs.thumbs_dir : this.dirs.originals_dir;
    const sep = base.includes("\\") ? "\\" : "/";
    return convertFileSrc(`${base}${sep}${fileName}`);
  }
}

export const springsStore = new SpringsStore();
