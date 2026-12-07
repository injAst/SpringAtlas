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

export function getSanitaryTone(state: string): SanitaryTone {
  const s = state.trim().toLowerCase();
  if (!s) return "neutral";
  if (s.includes("хорош") || s.includes("отлич") || s.includes("норм")) return "good";
  if (s.includes("удовлетв") || s.includes("вниман") || s.includes("сомнит")) return "warn";
  if (s.includes("плох") || s.includes("угроз") || s.includes("загрязн") || s.includes("непригод"))
    return "danger";
  return "neutral";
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

  loading = $state(false);
  loadError = $state<string | null>(null);

  selectedId = $state<string | null>(null);
  selectedFull = $state<SpringFullDto | null>(null);
  loadingDetails = $state(false);

  dirs = $state<AppDirsDto | null>(null);

  private initializedFacets = false;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  get hasActiveFilters(): boolean {
    return Boolean(
      this.query.trim() ||
        this.district ||
        this.captage ||
        this.sanitaryState ||
        this.onlyWithMeasurements
    );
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

      if (!this.initializedFacets && !this.hasActiveFilters) {
        this.initializedFacets = true;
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
