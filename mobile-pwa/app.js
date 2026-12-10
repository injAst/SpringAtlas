import * as maplibregl from "./vendor/maplibre-gl.mjs";
import { SEED_SPRINGS } from "./seed.js";
import { buildZipBlob, readZipBlob, sha256Hex, uuidv4 } from "./zip.js";

if (typeof maplibregl.setWorkerUrl === "function") {
  maplibregl.setWorkerUrl("./vendor/maplibre-gl-worker.mjs");
}

const DB_NAME = "springatlas_mobile_v2";
const STORE_SPRINGS = "springs";
const STORE_MEDIA = "media";
const APP_VERSION = "2.1.0";
const GITHUB_RELEASES_API = "https://api.github.com/repos/injAst/SpringAtlas/releases/latest";
const LAST_SAPX_SIG_KEY = "sa.mobile.lastSapxSig";
const FAVORITES_KEY = "sa.mobile.favorites";
const RECENT_SEARCHES_KEY = "sa.mobile.recentSearches";
const ONBOARDING_DONE_KEY = "sa.mobile.onboardingDone";

const STAR_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;
const STAR_FILLED_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;

// Солёные SHA-256 хэши двух встроенных аккаунтов администратора (открытые пароли не хранятся)
const ADMIN_SALT = "sa_mob_salt_2026:";
const ADMIN_HASHES = [
  "e8527fe5a75d8a0b3a094efafb48b3e531098291344b38b15ac63ad199161715",
  "0927889cb78c3a5cf1e44db2d400d3b4fb6dd7dccebf8c17effb1b00c391bdf3",
];
const ADMIN_SESSION_KEY = "sa.mobile.admin";

const DROPLET_SVG = `<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.5C12 2.5 5 10.2 5 14.8a7 7 0 0 0 14 0C19 10.2 12 2.5 12 2.5z"/></svg>`;
const SUN_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/></svg>`;
const MOON_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;

const PARAM_LABELS = {
  temp_c: "Температура",
  ph: "Кислотность (pH)",
  debit_lps: "Дебит",
  ec_us: "Электропров.",
  nitrate_mgl: "Нитраты",
  hardness: "Жёсткость",
  tds_mgl: "Минерализация",
};

const PDK_LIMITS = {
  nitrate_mgl: { max: 45 },
  ph: { min: 6.0, max: 9.0 },
  hardness: { max: 7.0 },
  tds_mgl: { max: 1000 },
};

const BASEMAP_STYLES = {
  osm: {
    version: 8,
    sources: {
      osm: {
        type: "raster",
        tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
        tileSize: 256,
      },
    },
    layers: [{ id: "osm", type: "raster", source: "osm" }],
  },
  topo: {
    version: 8,
    sources: {
      topo: {
        type: "raster",
        tiles: [
          "https://a.tile.opentopomap.org/{z}/{x}/{y}.png",
          "https://b.tile.opentopomap.org/{z}/{x}/{y}.png",
        ],
        tileSize: 256,
      },
    },
    layers: [{ id: "topo", type: "raster", source: "topo" }],
  },
  satellite: {
    version: 8,
    sources: {
      sat: {
        type: "raster",
        tiles: [
          "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        ],
        tileSize: 256,
      },
    },
    layers: [{ id: "sat", type: "raster", source: "sat" }],
  },
};

const $ = (id) => document.getElementById(id);
const isWideScreen = () => window.innerWidth >= 768;

let db = null;
let map = null;
let activeBasemap = localStorage.getItem("sa.mobile.basemap") || "osm";
let activeTab = "map";
let desktopSidebarOpen = true;
let isAdmin = sessionStorage.getItem(ADMIN_SESSION_KEY) === "1";

let allSprings = [];
let selectedId = null;
let sheetState = "half"; // "mini" | "half" | "expanded"
let passportTab = "overview";
let markers = [];
let userMarker = null;
let userCoords = null;
let pickingOnMap = false;
let rulerActive = false;
let rulerPoints = [];
let draftPhotos = [];
let draftMeasurements = [];
let editingSpringId = null;
const mediaUrlCache = new Map();

// Состояние фотогалереи (лайтбокса)
let lbSpringName = "";
let lbPhotos = []; // [{ url, caption, taken_at }]
let lbIndex = 0;
let lbCompareMode = false;
let lbScale = 1;
let lbTx = 0;
let lbTy = 0;

let filterQuery = "";
let filterDistrict = "";
let filterSanitary = "";
let filterCaptage = "";
let onlyFavorites = false;
let onlyPdkViolations = false;
let sortBy = "name";
let recentSearches = (() => {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_SEARCHES_KEY) || "[]");
    return Array.isArray(raw) ? raw.filter((x) => typeof x === "string").slice(0, 5) : [];
  } catch {
    return [];
  }
})();
let favoriteIds = new Set(
  (() => {
    try {
      const raw = JSON.parse(localStorage.getItem(FAVORITES_KEY) || "[]");
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  })()
);

function toggleFavorite(id) {
  if (favoriteIds.has(id)) {
    favoriteIds.delete(id);
    showToast("Убрано из избранного");
  } else {
    favoriteIds.add(id);
    showToast("Добавлено в избранное");
  }
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify([...favoriteIds]));
  } catch {
    // ignore
  }
  refreshAllViews();
  if (selectedId === id) {
    const sp = allSprings.find((x) => x.id === id);
    if (sp) renderPassportContent(sp);
  }
}

function showToast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add("hidden"), 2800);
}

function getTone(state) {
  const s = (state || "").toLowerCase();
  if (s.includes("требует") || s.includes("плох") || s.includes("угроз")) return "danger";
  if (s.includes("удовл")) return "warn";
  return "good";
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDist(km) {
  return km < 1 ? `${Math.round(km * 1000)} м` : `${km.toFixed(1)} км`;
}

function isPdkViolation(m) {
  const lim = PDK_LIMITS[m.parameter];
  if (!lim) return false;
  if (lim.max !== undefined && m.value > lim.max) return true;
  if (lim.min !== undefined && m.value < lim.min) return true;
  return false;
}

// --- Авторизация администратора ---
async function verifyAdminPassword(password) {
  const bytes = new TextEncoder().encode(ADMIN_SALT + password);
  const hash = await sha256Hex(bytes);
  return ADMIN_HASHES.includes(hash);
}

function applyAdminUi() {
  document.querySelectorAll(".admin-only").forEach((el) => {
    el.classList.toggle("hidden", !isAdmin);
  });
  document.querySelectorAll(".reader-only").forEach((el) => {
    el.classList.toggle("hidden", isAdmin);
  });
  const nav = $("bottomNav");
  nav.classList.toggle("cols-4", isAdmin);
  nav.classList.toggle("cols-3", !isAdmin);

  if (!isAdmin && activeTab === "add") {
    switchTab("map");
  }
  if (selectedId) {
    const sp = allSprings.find((x) => x.id === selectedId);
    if (sp) renderPassportContent(sp);
  }
}

// --- IndexedDB ---
function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const idb = req.result;
      if (!idb.objectStoreNames.contains(STORE_SPRINGS)) {
        idb.createObjectStore(STORE_SPRINGS, { keyPath: "id" });
      }
      if (!idb.objectStoreNames.contains(STORE_MEDIA)) {
        idb.createObjectStore(STORE_MEDIA, { keyPath: "key" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbGetAll(store) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readonly");
    const req = tx.objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

function idbPut(store, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function idbGet(store, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readonly");
    const req = tx.objectStore(store).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

function idbClear(store) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function getMediaUrl(key) {
  if (!key) return null;
  if (mediaUrlCache.has(key)) return mediaUrlCache.get(key);
  const rec = await idbGet(STORE_MEDIA, key);
  if (!rec || !rec.bytes) return null;
  const url = URL.createObjectURL(new Blob([rec.bytes], { type: "image/jpeg" }));
  mediaUrlCache.set(key, url);
  return url;
}

async function ensureSeedCatalog() {
  const existing = await idbGetAll(STORE_SPRINGS);
  if (existing.length === 0) {
    for (const sp of SEED_SPRINGS) {
      await idbPut(STORE_SPRINGS, sp);
    }
    return [...SEED_SPRINGS];
  }
  return existing;
}

// --- Фильтрация и сортировка ---
function getFilteredSprings() {
  const tokens = filterQuery
    .trim()
    .toLowerCase()
    .split(/[\s,]+/)
    .map((t) => t.replace(/^[#?*]+/, ""))
    .filter(Boolean);
  const list = allSprings.filter((s) => {
    if (s.deleted_at) return false;
    if (onlyFavorites && !favoriteIds.has(s.id)) return false;
    if (onlyPdkViolations && !(s.measurements || []).some((m) => isPdkViolation(m))) return false;
    if (filterDistrict && s.district !== filterDistrict) return false;
    if (filterSanitary && s.sanitary_state !== filterSanitary) return false;
    if (filterCaptage && s.captage !== filterCaptage) return false;
    if (tokens.length > 0) {
      const hay = `${s.name} ${s.alt_names || ""} ${s.description || ""} ${s.tags || ""} ${s.district || ""} ${s.nearest_settlement || ""} ${s.captage || ""} ${s.usage || ""} ${s.sanitary_state || ""} ${s.spring_type || ""}`.toLowerCase();
      if (!tokens.every((t) => hay.includes(t))) return false;
    }
    return true;
  });

  const refPoint =
    userCoords ||
    (map ? { lat: map.getCenter().lat, lon: map.getCenter().lng } : { lat: 55.42, lon: 55.54 });

  if (sortBy === "nearest") {
    list.sort(
      (a, b) =>
        haversineKm(refPoint.lat, refPoint.lon, a.lat, a.lon) -
        haversineKm(refPoint.lat, refPoint.lon, b.lat, b.lon)
    );
  } else if (sortBy === "measurements") {
    list.sort((a, b) => (b.measurements?.length || 0) - (a.measurements?.length || 0));
  } else {
    list.sort((a, b) => a.name.localeCompare(b.name, "ru"));
  }
  return list;
}

function updateFilterChip() {
  const parts = [];
  if (onlyFavorites) parts.push("Избранные");
  if (onlyPdkViolations) parts.push("> ПДК");
  if (filterDistrict) parts.push(filterDistrict);
  if (filterSanitary) parts.push(filterSanitary);
  if (filterCaptage) parts.push(filterCaptage);
  if (filterQuery) parts.push(`«${filterQuery}»`);
  const badge = $("filterBadge");
  if (parts.length > 0) {
    $("filterBadgeText").textContent = parts.join(" · ");
    badge.classList.remove("hidden");
  } else {
    badge.classList.add("hidden");
  }
}

function refreshDistrictOptions() {
  const sel = $("fFilterDistrict");
  const districts = [...new Set(allSprings.filter((s) => !s.deleted_at && s.district).map((s) => s.district))].sort();
  sel.innerHTML = `<option value="">Все районы</option>` + districts.map((d) => `<option value="${d}">${d}</option>`).join("");
  sel.value = filterDistrict;
}

// --- Карта MapLibre GL (без сползания маркеров!) ---
function initMap() {
  map = new maplibregl.Map({
    container: "map",
    style: BASEMAP_STYLES[activeBasemap] || BASEMAP_STYLES.osm,
    center: [55.54, 55.42],
    zoom: 10.5,
    attributionControl: false,
  });

  map.on("load", () => {
    syncRulerLayer();
    renderMarkers();
    updateCompassUi();
  });
  map.on("style.load", () => syncRulerLayer());
  // Пересчитываем кластеры ТОЛЬКО при изменении зума (а не при каждом сдвиге карты!)
  map.on("zoomend", () => renderMarkers());
  map.on("rotate", updateCompassUi);
  map.on("pitch", updateCompassUi);

  map.on("click", (e) => {
    if (pickingOnMap) {
      $("aLat").value = e.lngLat.lat.toFixed(6);
      $("aLon").value = e.lngLat.lng.toFixed(6);
      $("aGpsStatus").textContent = "Точка выбрана на карте";
      pickingOnMap = false;
      $("pickBanner").classList.add("hidden");
      openAddView();
      showToast("Координаты перенесены в форму");
      return;
    }
    if (rulerActive) {
      rulerPoints.push([e.lngLat.lng, e.lngLat.lat]);
      updateRulerUi();
      syncRulerLayer();
      return;
    }
    if (selectedId && !isWideScreen()) {
      closePassport();
    }
  });
}

function updateCompassUi() {
  if (!map) return;
  const btn = $("compassBtn");
  if (!btn) return;
  const bearing = map.getBearing();
  const pitch = map.getPitch();
  const rotated = Math.abs(bearing) > 1 || pitch > 1;
  btn.classList.toggle("compass-hidden", !rotated);
  const needle = btn.querySelector(".compass-needle");
  if (needle) {
    needle.style.transform = `rotate(${-bearing}deg)`;
  }
}

function clearMarkers() {
  for (const m of markers) m.remove();
  markers = [];
}

function updateSelectedMarkerClass() {
  for (const m of markers) {
    const el = m.getElement();
    if (el.dataset.springId) {
      el.classList.toggle("selected", el.dataset.springId === selectedId);
    }
  }
}

function renderMarkers() {
  if (!map) return;
  clearMarkers();

  const items = getFilteredSprings();
  const zoom = map.getZoom();
  const clusterRadius = zoom >= 12.8 ? 0 : 46;
  const clusters = [];

  for (const sp of items) {
    const pt = map.project([sp.lon, sp.lat]);
    let placed = false;
    if (clusterRadius > 0) {
      for (const c of clusters) {
        const dx = c.px - pt.x;
        const dy = c.py - pt.y;
        if (dx * dx + dy * dy <= clusterRadius * clusterRadius) {
          c.items.push(sp);
          placed = true;
          break;
        }
      }
    }
    if (!placed) {
      clusters.push({ px: pt.x, py: pt.y, items: [sp] });
    }
  }

  for (const cl of clusters) {
    if (cl.items.length > 1) {
      const avgLat = cl.items.reduce((s, x) => s + x.lat, 0) / cl.items.length;
      const avgLon = cl.items.reduce((s, x) => s + x.lon, 0) / cl.items.length;
      const el = document.createElement("div");
      el.className = "cluster-marker";
      el.textContent = String(cl.items.length);
      el.onclick = (e) => {
        e.stopPropagation();
        map.easeTo({ center: [avgLon, avgLat], zoom: Math.min(14.5, map.getZoom() + 2) });
      };
      markers.push(new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat([avgLon, avgLat]).addTo(map));
    } else {
      const sp = cl.items[0];
      const outer = document.createElement("div");
      outer.className = `spring-marker tone-${getTone(sp.sanitary_state)}`;
      outer.dataset.springId = sp.id;
      if (sp.id === selectedId) outer.classList.add("selected");
      outer.title = sp.name;

      const inner = document.createElement("div");
      inner.className = "spring-marker-inner";
      inner.innerHTML = DROPLET_SVG;
      outer.appendChild(inner);

      const coverKey = sp.photos?.[0] ? `thumbs/${sp.photos[0].file_name}` : null;
      if (coverKey) {
        getMediaUrl(coverKey).then((url) => {
          if (url) {
            inner.style.backgroundImage = `url("${url}")`;
            inner.innerHTML = "";
          }
        });
      }

      outer.onclick = (e) => {
        e.stopPropagation();
        openPassport(sp.id);
      };
      markers.push(new maplibregl.Marker({ element: outer, anchor: "center" }).setLngLat([sp.lon, sp.lat]).addTo(map));
    }
  }
}

function fitAllSprings() {
  const items = getFilteredSprings();
  if (!map || items.length === 0) return;
  if (items.length === 1) {
    map.flyTo({ center: [items[0].lon, items[0].lat], zoom: 13.5 });
    return;
  }
  const bounds = new maplibregl.LngLatBounds();
  for (const s of items) bounds.extend([s.lon, s.lat]);
  const padLeft = isWideScreen() && desktopSidebarOpen ? 370 : 40;
  map.fitBounds(bounds, { padding: { top: 110, bottom: 80, left: padLeft, right: 60 }, maxZoom: 14 });
}

// --- Линейка ---
function syncRulerLayer() {
  if (!map || !map.isStyleLoaded()) return;
  const lineData = {
    type: "FeatureCollection",
    features:
      rulerPoints.length >= 2
        ? [{ type: "Feature", geometry: { type: "LineString", coordinates: rulerPoints } }]
        : [],
  };
  const src = map.getSource("ruler-src");
  if (src) {
    src.setData(lineData);
  } else {
    map.addSource("ruler-src", { type: "geojson", data: lineData });
    map.addLayer({
      id: "ruler-line",
      type: "line",
      source: "ruler-src",
      paint: { "line-color": "#ea580c", "line-width": 3, "line-dasharray": [2, 2] },
    });
  }
}

function updateRulerUi() {
  let km = 0;
  for (let i = 1; i < rulerPoints.length; i++) {
    km += haversineKm(rulerPoints[i - 1][1], rulerPoints[i - 1][0], rulerPoints[i][1], rulerPoints[i][0]);
  }
  $("rulerDist").textContent = formatDist(km);
}

function setSheetState(nextState) {
  sheetState = nextState;
  const sheet = $("passportSheet");
  sheet.classList.remove("mini", "expanded", "dragging");
  sheet.style.transform = "";
  sheet.style.maxHeight = "";
  if (nextState === "mini") sheet.classList.add("mini");
  if (nextState === "expanded") sheet.classList.add("expanded");

  if (!isWideScreen() && selectedId && map) {
    const sp = allSprings.find((x) => x.id === selectedId);
    if (sp) {
      const bottomPad =
        nextState === "mini"
          ? 170
          : nextState === "expanded"
            ? Math.round(window.innerHeight * 0.72)
            : Math.round(window.innerHeight * 0.58);
      map.easeTo({
        center: [sp.lon, sp.lat],
        padding: { top: 108, bottom: bottomPad, left: 20, right: 20 },
        duration: 260,
      });
    }
  }
}

// --- Паспорт родника ---
async function openPassport(id) {
  selectedId = id;
  passportTab = "overview";
  const sp = allSprings.find((x) => x.id === id);
  if (!sp) return;

  if (!isWideScreen() && activeTab !== "map") {
    switchTab("map");
  }
  const sheet = $("passportSheet");
  sheetState = "half";
  sheet.classList.remove("mini", "expanded", "dragging");
  sheet.style.transform = "";
  sheet.style.maxHeight = "";

  updateSelectedMarkerClass();
  await renderPassportContent(sp);
  sheet.classList.remove("hidden");

  // Центрируем карту так, чтобы маркер родника оказался строго ВЫШЕ открытой шторки
  const pad = isWideScreen()
    ? { top: 80, bottom: 40, left: desktopSidebarOpen ? 370 : 40, right: 390 }
    : { top: 108, bottom: Math.round(window.innerHeight * 0.58), left: 20, right: 20 };

  map?.flyTo({
    center: [sp.lon, sp.lat],
    zoom: Math.max(map.getZoom(), 13),
    padding: pad,
    duration: 450,
  });

  if (isWideScreen()) renderSpringList();
}

function closePassport() {
  selectedId = null;
  sheetState = "half";
  const sheet = $("passportSheet");
  sheet.classList.add("hidden");
  sheet.classList.remove("mini", "expanded", "dragging");
  sheet.style.transform = "";
  sheet.style.maxHeight = "";
  updateSelectedMarkerClass();
  map?.easeTo({ padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 240 });
  if (isWideScreen()) renderSpringList();
}

async function renderPassportContent(sp) {
  const tone = getTone(sp.sanitary_state);
  const photos = sp.photos || [];
  const measurements = sp.measurements || [];
  const coverUrl = photos[0] ? await getMediaUrl(`thumbs/${photos[0].file_name}`) : null;
  const fullCoverUrl = photos[0] ? await getMediaUrl(`originals/${photos[0].file_name}`) : null;
  const tags = (sp.tags || "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  const isFav = favoriteIds.has(sp.id);
  const liveDist = userCoords
    ? ` · ${formatDist(haversineKm(userCoords.lat, userCoords.lon, sp.lat, sp.lon))} от вас`
    : "";

  const root = $("passportContent");
  root.innerHTML = `
    <div class="hero">
      ${
        coverUrl
          ? `<img id="heroImg" src="${coverUrl}" alt="${sp.name}" />`
          : `<div style="display:flex;flex-direction:column;align-items:center;gap:6px;opacity:.85">
               <svg width="34" height="34" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5C12 2.5 5 10.2 5 14.8a7 7 0 0 0 14 0C19 10.2 12 2.5 12 2.5z"/></svg>
               <span style="font-size:12px">Фотографии не добавлены</span>
             </div>`
      }
      <button type="button" id="favSheetBtn" class="hero-fav ${isFav ? "active" : ""}" aria-label="${isFav ? "Убрать из избранного" : "В избранное"}" title="${isFav ? "Убрать из избранного" : "В избранное"}">${isFav ? STAR_FILLED_SVG : STAR_SVG}</button>
      <button type="button" id="closeSheetBtn" class="hero-close" aria-label="Закрыть">×</button>
      ${sp.sanitary_state ? `<span class="hero-status tone-${tone}">${sp.sanitary_state}</span>` : ""}
      ${photos.length > 1 ? `<span class="hero-photo-count">1 / ${photos.length}</span>` : ""}
    </div>

    <div class="sheet-body">
      <div class="sheet-title">
        <h2>${sp.name}</h2>
        <p>${sp.district || "Район не указан"}${sp.nearest_settlement ? ` · ${sp.nearest_settlement}` : ""}${liveDist}</p>
      </div>

      <div class="tabs">
        <button type="button" id="tabOverview" class="${passportTab === "overview" ? "active" : ""}">Паспорт</button>
        <button type="button" id="tabMeas" class="${passportTab === "measurements" ? "active" : ""}">Замеры (${measurements.length})</button>
      </div>

      <div class="sheet-extra" style="display:flex;flex-direction:column;gap:12px">
      ${
        passportTab === "overview"
          ? `
        ${
          isAdmin
            ? `<div class="passport-admin-bar">
                <button type="button" id="editSpringBtn" class="btn-outline btn-sm">Редактировать</button>
                <button type="button" id="quickAddPhotoBtn" class="btn-outline btn-sm">+ Фото</button>
              </div>`
            : ""
        }
        ${photos.length > 1 ? `<div id="passportThumbs" class="passport-thumbs"></div>` : ""}
        <p class="helper-text" style="color:var(--text-secondary);font-size:13.5px">${sp.description || "Описание родника пока не заполнено."}</p>
        ${sp.threats ? `<div style="padding:9px 11px;border-radius:9px;background:var(--danger-bg);color:var(--danger);font-size:12.5px"><strong>Угрозы:</strong> ${sp.threats}</div>` : ""}
        ${
          tags.length
            ? `<div class="tags-row">${tags.map((t) => `<button type="button" class="tag-btn" data-tag="${t}">#${t}</button>`).join("")}</div>`
            : ""
        }
        <dl class="spec-grid">
          <div class="spec-row"><dt>Тип родника</dt><dd>${sp.spring_type || "—"}</dd></div>
          <div class="spec-row"><dt>Обустройство</dt><dd>${sp.captage || "—"}</dd></div>
          <div class="spec-row"><dt>Использование</dt><dd>${sp.usage || "—"}</dd></div>
          <div class="spec-row"><dt>Сезонность</dt><dd>${sp.seasonality || "—"}</dd></div>
          <div class="spec-row"><dt>Обследован</dt><dd>${sp.survey_date || "—"}</dd></div>
        </dl>
        <div class="coords-box">
          <code>${sp.lat.toFixed(6)}, ${sp.lon.toFixed(6)}</code>
          <button type="button" id="copyCoordsBtn" class="btn-outline btn-sm">Копировать</button>
        </div>
      `
          : `
        ${
          isAdmin
            ? `<div class="inline-meas-form">
                <div class="inline-meas-row">
                  <select id="qMeasParam">
                    <option value="temp_c|°C">Температура (°C)</option>
                    <option value="ph|pH">Кислотность (pH)</option>
                    <option value="debit_lps|л/с">Дебит (л/с)</option>
                    <option value="ec_us|мкСм/см">Электропров. (мкСм/см)</option>
                    <option value="nitrate_mgl|мг/л">Нитраты (мг/л)</option>
                    <option value="hardness|°Ж">Жёсткость (°Ж)</option>
                  </select>
                  <input id="qMeasVal" type="number" step="any" placeholder="Значение" />
                </div>
                <button type="button" id="qAddMeasBtn" class="btn-solid btn-sm">+ Добавить замер</button>
              </div>`
            : ""
        }
        ${
          measurements.length === 0
            ? `<p class="helper-text">Гидрологические замеры пока не добавлены.</p>`
            : `
          <table class="meas-table">
            <thead><tr><th>Дата</th><th>Показатель</th><th>Значение</th>${isAdmin ? "<th></th>" : ""}</tr></thead>
            <tbody>
              ${measurements
                .map((m) => {
                  const bad = isPdkViolation(m);
                  return `<tr>
                    <td>${m.measured_at}</td>
                    <td>${PARAM_LABELS[m.parameter] || m.parameter}</td>
                    <td class="${bad ? "pdk-warn" : ""}">${m.value} ${m.unit}${bad ? " (> ПДК)" : ""}</td>
                    ${isAdmin ? `<td><button type="button" class="meas-del-btn" data-del-meas="${m.id}" aria-label="Удалить замер">×</button></td>` : ""}
                  </tr>`;
                })
                .join("")}
            </tbody>
          </table>
        `
        }
      `
      }
      </div>
    </div>

    <div class="sheet-actions">
      <button type="button" id="shareSpringBtn" class="btn-outline">Поделиться</button>
      <button type="button" id="posterSpringBtn" class="btn-outline">Постер</button>
      <button type="button" id="navSpringBtn" class="btn-solid">Навигатор</button>
      ${isAdmin ? `<button type="button" id="delSpringBtn" class="btn-outline" style="color:var(--danger);border-color:rgba(185,28,28,.35);flex:0 0 auto">Удалить</button>` : ""}
    </div>
  `;

  $("closeSheetBtn").onclick = closePassport;
  $("favSheetBtn").onclick = () => toggleFavorite(sp.id);
  $("tabOverview").onclick = () => {
    passportTab = "overview";
    renderPassportContent(sp);
  };
  $("tabMeas").onclick = () => {
    passportTab = "measurements";
    renderPassportContent(sp);
  };

  if ($("heroImg") && (fullCoverUrl || coverUrl)) {
    $("heroImg").onclick = () => openLightbox(sp, 0);
  }

  if ($("passportThumbs") && photos.length > 1) {
    const strip = $("passportThumbs");
    photos.forEach((p, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "passport-thumb";
      btn.setAttribute("aria-label", `Фото ${idx + 1}`);
      const img = document.createElement("img");
      getMediaUrl(`thumbs/${p.file_name}`).then((u) => {
        if (u) img.src = u;
      });
      btn.appendChild(img);
      btn.onclick = () => openLightbox(sp, idx);
      strip.appendChild(btn);
    });
  }

  if ($("editSpringBtn")) {
    $("editSpringBtn").onclick = () => openEditView(sp);
  }
  if ($("quickAddPhotoBtn")) {
    $("quickAddPhotoBtn").onclick = () => $("quickPhotoInput").click();
  }

  if ($("qAddMeasBtn")) {
    $("qAddMeasBtn").onclick = async () => {
      const raw = $("qMeasVal").value.trim().replace(",", ".");
      const num = Number(raw);
      if (!raw || !Number.isFinite(num)) return showToast("Введите числовое значение");
      const [parameter, unit] = $("qMeasParam").value.split("|");
      const now = new Date().toISOString();
      const newMeas = {
        id: uuidv4(),
        spring_id: sp.id,
        measured_at: now.slice(0, 10),
        parameter,
        value: num,
        unit,
        method: "полевой замер (Mobile)",
        author: "mobile",
        created_at: now,
      };
      const updatedSp = {
        ...sp,
        measurements: [newMeas, ...(sp.measurements || [])],
        updated_at: now,
        revision: (sp.revision || 1) + 1,
      };
      await idbPut(STORE_SPRINGS, updatedSp);
      allSprings = await idbGetAll(STORE_SPRINGS);
      refreshAllViews();
      await renderPassportContent(updatedSp);
      showToast(`Замер добавлен (rev. ${updatedSp.revision})`);
    };
  }

  root.querySelectorAll("[data-del-meas]").forEach((btn) => {
    btn.onclick = async () => {
      const mid = btn.dataset.delMeas;
      const now = new Date().toISOString();
      const updatedSp = {
        ...sp,
        measurements: (sp.measurements || []).filter((m) => m.id !== mid),
        updated_at: now,
        revision: (sp.revision || 1) + 1,
      };
      await idbPut(STORE_SPRINGS, updatedSp);
      allSprings = await idbGetAll(STORE_SPRINGS);
      refreshAllViews();
      await renderPassportContent(updatedSp);
      showToast("Замер удалён");
    };
  });

  root.querySelectorAll(".tag-btn").forEach((btn) => {
    btn.onclick = () => {
      filterQuery = btn.dataset.tag;
      $("searchInput").value = filterQuery;
      closePassport();
      refreshAllViews();
      showToast(`Фильтр по тегу #${filterQuery}`);
    };
  });

  if ($("copyCoordsBtn")) {
    $("copyCoordsBtn").onclick = async () => {
      await navigator.clipboard?.writeText(`${sp.lat.toFixed(6)}, ${sp.lon.toFixed(6)}`);
      showToast("Координаты скопированы");
    };
  }

  $("shareSpringBtn").onclick = async () => {
    const url = `https://yandex.ru/maps/?pt=${sp.lon.toFixed(6)},${sp.lat.toFixed(6)}&z=15&l=map`;
    const text = `${sp.name}\n${[sp.district, sp.nearest_settlement].filter(Boolean).join(" · ")}\nКоординаты: ${sp.lat.toFixed(6)}, ${sp.lon.toFixed(6)}\nКарта: ${url}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: sp.name, text });
        return;
      } catch {
        // fallback clipboard
      }
    }
    await navigator.clipboard?.writeText(text);
    showToast("Карточка скопирована в буфер");
  };

  $("posterSpringBtn").onclick = () => exportSpringPosterPng(sp);

  $("navSpringBtn").onclick = () => {
    if (window.AndroidBridge && typeof window.AndroidBridge.openNavigator === "function") {
      window.AndroidBridge.openNavigator(sp.lat, sp.lon, sp.name);
      return;
    }
    const url = `https://yandex.ru/maps/?pt=${sp.lon.toFixed(6)},${sp.lat.toFixed(6)}&z=15&l=map`;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  if ($("delSpringBtn")) {
    $("delSpringBtn").onclick = async () => {
      if (!confirm(`Скрыть родник «${sp.name}» (мягкое удаление)?`)) return;
      const now = new Date().toISOString();
      await idbPut(STORE_SPRINGS, {
        ...sp,
        deleted_at: now,
        updated_at: now,
        revision: (sp.revision || 1) + 1,
      });
      allSprings = await idbGetAll(STORE_SPRINGS);
      closePassport();
      refreshAllViews();
      showToast(`Родник «${sp.name}» скрыт`);
    };
  }
}

// --- Список родников ---
async function renderSpringList() {
  const items = getFilteredSprings();
  $("listCount").textContent = String(items.length);
  const wrap = $("springList");
  if (items.length === 0) {
    wrap.innerHTML = `<p class="helper-text" style="padding:16px">Ничего не найдено по текущим фильтрам.</p>`;
    return;
  }

  const refPt =
    userCoords ||
    (map ? { lat: map.getCenter().lat, lon: map.getCenter().lng } : { lat: 55.42, lon: 55.54 });

  wrap.innerHTML = "";
  for (const sp of items) {
    const tone = getTone(sp.sanitary_state);
    const showDist = Boolean(userCoords) || sortBy === "nearest";
    const dist = showDist ? formatDist(haversineKm(refPt.lat, refPt.lon, sp.lat, sp.lon)) : "";
    const isFav = favoriteIds.has(sp.id);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `spring-item${sp.id === selectedId ? " active" : ""}`;
    btn.innerHTML = `
      <div class="item-thumb tone-${tone}">${DROPLET_SVG}</div>
      <div class="item-info">
        <div class="item-top">
          <span class="item-name">${isFav ? `<span class="fav-star-inline">★</span>` : ""}${sp.name}</span>
          ${dist ? `<span class="item-dist">${dist}</span>` : ""}
        </div>
        <div class="item-sub">${sp.district || "Район не указан"}${sp.nearest_settlement ? ` · ${sp.nearest_settlement}` : ""}</div>
        <div class="item-badges">
          ${sp.sanitary_state ? `<span class="badge tone-${tone}">${sp.sanitary_state}</span>` : ""}
          ${sp.captage ? `<span class="badge">${sp.captage}</span>` : ""}
          ${sp.measurements?.length ? `<span class="badge tone-accent">Замеров: ${sp.measurements.length}</span>` : ""}
        </div>
      </div>
    `;
    if (sp.photos?.[0]) {
      getMediaUrl(`thumbs/${sp.photos[0].file_name}`).then((url) => {
        if (url) {
          const t = btn.querySelector(".item-thumb");
          t.style.backgroundImage = `url("${url}")`;
          t.innerHTML = "";
        }
      });
    }
    btn.onclick = () => openPassport(sp.id);
    wrap.appendChild(btn);
  }
}

// --- Аналитика ---
function renderAnalytics() {
  const active = allSprings.filter((s) => !s.deleted_at);
  let totalMeas = 0;
  let totalPhotos = 0;
  let pdkViolations = 0;
  const byDistrict = new Map();
  const bySanitary = new Map();

  for (const s of active) {
    totalPhotos += s.photos?.length || 0;
    for (const m of s.measurements || []) {
      totalMeas++;
      if (isPdkViolation(m)) pdkViolations++;
    }
    const d = s.district || "Не указано";
    byDistrict.set(d, (byDistrict.get(d) || 0) + 1);
    const st = s.sanitary_state || "Не указано";
    bySanitary.set(st, (bySanitary.get(st) || 0) + 1);
  }

  const maxD = Math.max(1, ...byDistrict.values());
  const maxS = Math.max(1, ...bySanitary.values());

  const wrap = $("analyticsContainer");
  wrap.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi"><strong>${active.length}</strong><span>Родников</span></div>
      <div class="kpi"><strong>${totalMeas}</strong><span>Замеров</span></div>
      <div class="kpi"><strong>${totalPhotos}</strong><span>Фото</span></div>
      <div class="kpi ${pdkViolations > 0 ? "danger" : ""}"><strong>${pdkViolations}</strong><span>> ПДК</span></div>
    </div>
    <div style="display:flex;flex-direction:column;gap:4px">
      <span class="helper-text" style="font-weight:600">По районам (нажмите для фильтра)</span>
      ${[...byDistrict.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(
          ([lbl, cnt]) => `
        <button type="button" class="bar-btn" data-kind="district" data-val="${lbl}">
          <div class="bar-meta"><span>${lbl}</span><strong>${cnt}</strong></div>
          <div class="bar-track"><div class="bar-fill" style="width:${(cnt / maxD) * 100}%"></div></div>
        </button>`
        )
        .join("")}
    </div>
    <div style="display:flex;flex-direction:column;gap:4px">
      <span class="helper-text" style="font-weight:600">Санитарное состояние</span>
      ${[...bySanitary.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(
          ([lbl, cnt]) => `
        <button type="button" class="bar-btn" data-kind="sanitary" data-val="${lbl}">
          <div class="bar-meta"><span>${lbl}</span><strong>${cnt}</strong></div>
          <div class="bar-track"><div class="bar-fill" style="width:${(cnt / maxS) * 100}%"></div></div>
        </button>`
        )
        .join("")}
    </div>
  `;

  wrap.querySelectorAll(".bar-btn").forEach((btn) => {
    btn.onclick = () => {
      const val = btn.dataset.val;
      if (val === "Не указано") return;
      filterDistrict = btn.dataset.kind === "district" ? val : "";
      filterSanitary = btn.dataset.kind === "sanitary" ? val : "";
      filterCaptage = "";
      $("fFilterDistrict").value = filterDistrict;
      $("fFilterSanitary").value = filterSanitary;
      $("fFilterCaptage").value = "";
      refreshAllViews();
      closeDrawers();
      fitAllSprings();
      showToast(`Фильтр: ${val}`);
    };
  });
}

// --- Фото-пайплайн ---
function canvasToJpegBytes(canvas, q = 0.84) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? b.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject) : reject(new Error("JPEG error"))),
      "image/jpeg",
      q
    );
  });
}

async function processPhotoFile(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));

  const cOrig = document.createElement("canvas");
  cOrig.width = w;
  cOrig.height = h;
  cOrig.getContext("2d").drawImage(bmp, 0, 0, w, h);
  const origBytes = await canvasToJpegBytes(cOrig, 0.85);

  const makeThumb = async (sz) => {
    const c = document.createElement("canvas");
    c.width = sz;
    c.height = sz;
    const m = Math.min(bmp.width, bmp.height);
    c.getContext("2d").drawImage(bmp, (bmp.width - m) / 2, (bmp.height - m) / 2, m, m, 0, 0, sz, sz);
    return canvasToJpegBytes(c, 0.8);
  };
  const thumb256 = await makeThumb(256);
  const thumb512 = await makeThumb(512);
  bmp.close();

  const sha256 = await sha256Hex(origBytes);
  return {
    id: uuidv4(),
    file_name: `${sha256}.jpg`,
    sha256,
    width: w,
    height: h,
    caption: "",
    taken_at: new Date().toISOString().slice(0, 10),
    origBytes,
    thumb256,
    thumb512,
  };
}

function renderDraftPhotos() {
  const g = $("aPhotoGrid");
  g.innerHTML = "";
  for (const p of draftPhotos) {
    const tile = document.createElement("div");
    tile.className = "photo-tile";
    const img = document.createElement("img");
    if (p.thumb256) {
      img.src = URL.createObjectURL(new Blob([p.thumb256], { type: "image/jpeg" }));
    } else if (p.file_name) {
      getMediaUrl(`thumbs/${p.file_name}`).then((u) => {
        if (u) img.src = u;
      });
    }
    const del = document.createElement("button");
    del.type = "button";
    del.className = "photo-del";
    del.textContent = "×";
    del.onclick = () => {
      draftPhotos = draftPhotos.filter((x) => x.id !== p.id);
      renderDraftPhotos();
    };
    tile.append(img, del);
    g.appendChild(tile);
  }
}

function renderDraftMeasurements() {
  const list = $("aMeasList");
  list.innerHTML = "";
  for (const m of draftMeasurements) {
    const row = document.createElement("div");
    row.className = "meas-chip";
    row.innerHTML = `<span><strong>${PARAM_LABELS[m.parameter] || m.parameter}:</strong> ${m.value} ${m.unit}</span>`;
    const del = document.createElement("button");
    del.type = "button";
    del.className = "btn-ghost";
    del.style.color = "var(--danger)";
    del.textContent = "×";
    del.onclick = () => {
      draftMeasurements = draftMeasurements.filter((x) => x.id !== m.id);
      renderDraftMeasurements();
    };
    row.appendChild(del);
    list.appendChild(row);
  }
}

// --- Импорт и экспорт .sapx + GPX ---
async function handleImportSapx(file) {
  try {
    const entries = await readZipBlob(await file.arrayBuffer());
    const springsRaw = entries.get("springs.json");
    if (!springsRaw) throw new Error("В пакете отсутствует springs.json");

    const records = JSON.parse(new TextDecoder("utf-8").decode(springsRaw));
    let added = 0;
    let updated = 0;

    for (const [name, bytes] of entries.entries()) {
      if (name.startsWith("media/originals/")) {
        await idbPut(STORE_MEDIA, { key: `originals/${name.slice("media/originals/".length)}`, bytes });
      } else if (name.startsWith("media/thumbs/")) {
        await idbPut(STORE_MEDIA, { key: `thumbs/${name.slice("media/thumbs/".length)}`, bytes });
      }
    }

    const byId = new Map(allSprings.map((s) => [s.id, s]));
    for (const rec of records) {
      const sp = rec.spring;
      const existing = byId.get(sp.id);
      if (!existing || (sp.revision || 1) > (existing.revision || 0)) {
        const merged = {
          ...sp,
          photos: rec.photos || [],
          measurements: rec.measurements || [],
        };
        await idbPut(STORE_SPRINGS, merged);
        if (existing) updated++;
        else added++;
      }
    }

    allSprings = await idbGetAll(STORE_SPRINGS);
    refreshDistrictOptions();
    refreshAllViews();
    showToast(`Каталог обновлён: +${added} новых, ~${updated} измен.`);
  } catch (err) {
    showToast(`Ошибка импорта .sapx: ${err.message}`);
  }
}

async function handleExportSapx() {
  if (!isAdmin) return showToast("Требуется вход администратора");
  const exportedAt = new Date().toISOString();
  let totalPhotos = 0;
  let totalMeas = 0;
  const mediaEntries = [];
  const seen = new Set();

  const fullRecords = [];
  for (const sp of allSprings) {
    const photos = sp.photos || [];
    const meas = sp.measurements || [];
    totalPhotos += photos.length;
    totalMeas += meas.length;

    for (const p of photos) {
      if (!seen.has(p.file_name)) {
        seen.add(p.file_name);
        const orig = await idbGet(STORE_MEDIA, `originals/${p.file_name}`);
        const t256 = await idbGet(STORE_MEDIA, `thumbs/${p.file_name}`);
        const t512 = await idbGet(STORE_MEDIA, `thumbs/${p.sha256}_512.jpg`);
        if (orig?.bytes) mediaEntries.push({ name: `media/originals/${p.file_name}`, data: orig.bytes });
        if (t256?.bytes) mediaEntries.push({ name: `media/thumbs/${p.file_name}`, data: t256.bytes });
        if (t512?.bytes) mediaEntries.push({ name: `media/thumbs/${p.sha256}_512.jpg`, data: t512.bytes });
      }
    }

    const { photos: _p, measurements: _m, ...springDto } = sp;
    fullRecords.push({
      spring: {
        ...springDto,
        cover_photo_id: photos[0]?.id ?? null,
        cover_photo_file: photos[0]?.file_name ?? null,
        measurements_count: meas.length,
      },
      photos,
      measurements: meas,
    });
  }

  const manifest = {
    format: 1,
    schema_version: 1,
    exported_at: exportedAt,
    author: "SpringAtlas Mobile",
    mode: "full",
    since: null,
    counts: { springs: fullRecords.length, photos: totalPhotos, measurements: totalMeas },
  };

  const blob = buildZipBlob([
    { name: "manifest.json", data: JSON.stringify(manifest, null, 2) },
    { name: "springs.json", data: JSON.stringify(fullRecords, null, 2) },
    ...mediaEntries,
  ]);
  const fileName = `spring-atlas-mobile-${exportedAt.slice(0, 10)}.sapx`;
  if (window.AndroidBridge && typeof window.AndroidBridge.shareFile === "function") {
    const arr = new Uint8Array(await blob.arrayBuffer());
    let bin = "";
    for (let i = 0; i < arr.length; i += 8192) {
      bin += String.fromCharCode(...arr.subarray(i, i + 8192));
    }
    window.AndroidBridge.shareFile(fileName, btoa(bin), "application/zip");
    return;
  }
  const file = new File([blob], fileName, { type: "application/zip" });

  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ title: "Пакет SpringAtlas", files: [file] });
      return;
    } catch {
      // fallback
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  showToast(`Выгружен ${fileName}`);
}

function handleExportGpx() {
  const items = getFilteredSprings();
  const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const wpts = items
    .map(
      (s) =>
        `  <wpt lat="${s.lat.toFixed(6)}" lon="${s.lon.toFixed(6)}"><name>${esc(s.name)}</name><desc>${esc(s.description)}</desc></wpt>`
    )
    .join("\n");
  const gpx = `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="SpringAtlas Mobile">\n${wpts}\n</gpx>`;
  const gpxName = `spring-atlas-${new Date().toISOString().slice(0, 10)}.gpx`;
  if (window.AndroidBridge && typeof window.AndroidBridge.shareFile === "function") {
    const arr = new TextEncoder().encode(gpx);
    let bin = "";
    for (let i = 0; i < arr.length; i += 8192) {
      bin += String.fromCharCode(...arr.subarray(i, i + 8192));
    }
    window.AndroidBridge.shareFile(gpxName, btoa(bin), "application/gpx+xml");
    return;
  }
  const url = URL.createObjectURL(new Blob([gpx], { type: "application/gpx+xml" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = gpxName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  showToast(`GPX сохранён (${items.length} родников)`);
}

// --- Адаптивная навигация (телефон / планшет / складной / десктоп) ---
function syncResponsiveLayout() {
  if (isWideScreen()) {
    $("listView").classList.toggle("hidden", !desktopSidebarOpen);
    if (desktopSidebarOpen) renderSpringList();
  } else {
    $("listView").classList.toggle("hidden", activeTab !== "list");
    $("addView").classList.toggle("hidden", activeTab !== "add");
    $("menuView").classList.toggle("hidden", activeTab !== "menu");
  }
  map?.resize();
}

function closeDrawers() {
  $("addView").classList.add("hidden");
  $("menuView").classList.add("hidden");
  if (!isWideScreen()) {
    switchTab("map");
  }
}

function openAddView(resetIfNew = false) {
  if (!isAdmin) return showToast("Требуется вход администратора");
  if (resetIfNew) {
    editingSpringId = null;
    $("addViewTitle").textContent = "Новый родник";
    $("addSubmitBtn").textContent = "Сохранить родник";
  }
  if (isWideScreen()) {
    $("menuView").classList.add("hidden");
    $("addView").classList.remove("hidden");
  } else {
    switchTab("add");
  }
}

function openEditView(sp) {
  if (!isAdmin) return showToast("Требуется вход администратора");
  editingSpringId = sp.id;
  $("addViewTitle").textContent = "Редактировать родник";
  $("addSubmitBtn").textContent = "Сохранить изменения";
  $("aName").value = sp.name || "";
  $("aLat").value = Number(sp.lat).toFixed(6);
  $("aLon").value = Number(sp.lon).toFixed(6);
  $("aGpsStatus").textContent = `Редактирование (rev. ${sp.revision || 1})`;
  $("aDistrict").value = sp.district || "";
  $("aSettlement").value = sp.nearest_settlement || "";
  $("aSanitary").value = sp.sanitary_state || "хорошее";
  $("aCaptage").value = sp.captage || "каптаж";
  $("aDescription").value = sp.description || "";
  $("aTags").value = sp.tags || "";
  draftPhotos = (sp.photos || []).map((p) => ({ ...p, isExisting: true }));
  draftMeasurements = (sp.measurements || []).map((m) => ({ ...m }));
  renderDraftPhotos();
  renderDraftMeasurements();
  closePassport();
  openAddView(false);
}

function switchTab(tab) {
  if (tab === "add" && !isAdmin) return;
  if (!isWideScreen() && tab !== "map" && selectedId) {
    closePassport();
  }
  activeTab = tab;
  document.querySelectorAll(".bottom-nav button").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tab);
  });
  $("listView").classList.toggle("hidden", tab !== "list");
  $("addView").classList.toggle("hidden", tab !== "add");
  $("menuView").classList.toggle("hidden", tab !== "menu");
  if (tab === "list") renderSpringList();
  if (tab === "menu") renderAnalytics();
  if (tab === "map") setTimeout(() => map?.resize(), 50);
}

function refreshAllViews() {
  updateFilterChip();
  renderMarkers();
  if (activeTab === "list" || (isWideScreen() && desktopSidebarOpen)) renderSpringList();
  if (!$("menuView").classList.contains("hidden")) renderAnalytics();
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("sa.mobile.theme", theme);
  $("themeBtn").innerHTML = theme === "dark" ? SUN_SVG : MOON_SVG;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute("content", theme === "dark" ? "#161d27" : "#ffffff");
  }
  if (window.AndroidBridge && typeof window.AndroidBridge.setSystemBarTheme === "function") {
    window.AndroidBridge.setSystemBarTheme(theme === "dark");
  }
}

function updateNetBadge() {
  const b = $("netBadge");
  if (navigator.onLine) {
    b.textContent = "Онлайн";
    b.classList.remove("offline");
  } else {
    b.textContent = "Офлайн";
    b.classList.add("offline");
  }
}

// --- Нативная фотогалерея (свайп, pinch-to-zoom, Было/Стало) ---
function applyLightboxTransform(instant = false) {
  const img = $("lbImg");
  if (!img) return;
  img.classList.toggle("zooming", instant);
  img.style.transform = `translate3d(${lbTx}px, ${lbTy}px, 0) scale(${lbScale})`;
}

function resetLightboxZoom() {
  lbScale = 1;
  lbTx = 0;
  lbTy = 0;
  applyLightboxTransform(false);
}

function closeLightbox() {
  $("lightbox").classList.add("hidden");
  lbCompareMode = false;
  resetLightboxZoom();
}

function renderLightboxSlide() {
  if (!lbPhotos.length) return;
  lbIndex = ((lbIndex % lbPhotos.length) + lbPhotos.length) % lbPhotos.length;
  const item = lbPhotos[lbIndex];
  resetLightboxZoom();
  $("lbCounter").textContent = `${lbIndex + 1} / ${lbPhotos.length}`;
  $("lbImg").src = item.url;
  const capParts = [item.caption || lbSpringName, item.taken_at].filter(Boolean);
  $("lbCaption").textContent = capParts.join(" · ");
  const multi = lbPhotos.length > 1;
  $("lbPrev").classList.toggle("hidden", !multi || lbCompareMode);
  $("lbNext").classList.toggle("hidden", !multi || lbCompareMode);
  $("lbCompareBtn").classList.toggle("hidden", !multi);
  $("lbCompareBtn").classList.toggle("active", lbCompareMode);
  $("lbStage").classList.toggle("hidden", lbCompareMode);
  $("lbCompareWrap").classList.toggle("hidden", !lbCompareMode);
}

function syncComparePhotos() {
  if (lbPhotos.length < 2) return;
  const bIdx = Math.max(0, Math.min(lbPhotos.length - 1, Number($("lbCmpBeforeSel").value) || 0));
  const aIdx = Math.max(0, Math.min(lbPhotos.length - 1, Number($("lbCmpAfterSel").value) || lbPhotos.length - 1));
  $("lbCmpBefore").src = lbPhotos[bIdx].url;
  $("lbCmpAfter").src = lbPhotos[aIdx].url;
  const bLabel = lbPhotos[bIdx].taken_at || `Фото ${bIdx + 1}`;
  const aLabel = lbPhotos[aIdx].taken_at || `Фото ${aIdx + 1}`;
  $("lbCaption").textContent = `Сравнение: ${bLabel} → ${aLabel}`;
}

async function openLightbox(sp, startIdx = 0) {
  const raw = sp.photos || [];
  if (!raw.length) return;
  const resolved = [];
  for (const p of raw) {
    const url = (await getMediaUrl(`originals/${p.file_name}`)) || (await getMediaUrl(`thumbs/${p.file_name}`));
    if (url) {
      resolved.push({ url, caption: p.caption || "", taken_at: p.taken_at || "" });
    }
  }
  if (!resolved.length) return;

  lbSpringName = sp.name || "";
  lbPhotos = resolved;
  lbIndex = Math.max(0, Math.min(resolved.length - 1, startIdx));
  lbCompareMode = false;

  const bSel = $("lbCmpBeforeSel");
  const aSel = $("lbCmpAfterSel");
  const opts = resolved
    .map((p, i) => `<option value="${i}">Фото ${i + 1}${p.taken_at ? ` (${p.taken_at})` : ""}</option>`)
    .join("");
  bSel.innerHTML = opts;
  aSel.innerHTML = opts;
  bSel.value = "0";
  aSel.value = String(resolved.length - 1);
  $("lbCmpPickers").classList.toggle("hidden", resolved.length <= 2);
  $("lbCompareBox").style.setProperty("--cmp", "50%");

  renderLightboxSlide();
  $("lightbox").classList.remove("hidden");
}

function setupLightboxGestures() {
  const stage = $("lbStage");
  const cmpBox = $("lbCompareBox");

  let mode = null; // "swipe" | "pan" | "pinch"
  let startX = 0;
  let startY = 0;
  let startTx = 0;
  let startTy = 0;
  let startDist = 0;
  let startScale = 1;
  let lastTapMs = 0;

  const touchDist = (t1, t2) => Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

  stage.addEventListener(
    "touchstart",
    (e) => {
      if (lbCompareMode) return;
      if (e.touches.length === 2) {
        mode = "pinch";
        startDist = touchDist(e.touches[0], e.touches[1]);
        startScale = lbScale;
      } else if (e.touches.length === 1) {
        const now = performance.now();
        if (now - lastTapMs < 280) {
          lastTapMs = 0;
          if (lbScale > 1.1) {
            resetLightboxZoom();
          } else {
            lbScale = 2.2;
            lbTx = 0;
            lbTy = 0;
            applyLightboxTransform(false);
          }
          mode = null;
          return;
        }
        lastTapMs = now;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        startTx = lbTx;
        startTy = lbTy;
        mode = lbScale > 1.05 ? "pan" : "swipe";
      }
    },
    { passive: true }
  );

  stage.addEventListener(
    "touchmove",
    (e) => {
      if (lbCompareMode) return;
      if (mode === "pinch" && e.touches.length === 2) {
        e.preventDefault();
        const dist = touchDist(e.touches[0], e.touches[1]);
        lbScale = Math.max(1, Math.min(4, startScale * (dist / Math.max(1, startDist))));
        if (lbScale <= 1.02) {
          lbTx = 0;
          lbTy = 0;
        }
        applyLightboxTransform(true);
      } else if (mode === "pan" && e.touches.length === 1) {
        e.preventDefault();
        lbTx = startTx + (e.touches[0].clientX - startX);
        lbTy = startTy + (e.touches[0].clientY - startY);
        applyLightboxTransform(true);
      }
    },
    { passive: false }
  );

  stage.addEventListener("touchend", (e) => {
    if (mode === "swipe" && e.changedTouches.length === 1) {
      const dx = e.changedTouches[0].clientX - startX;
      const dy = e.changedTouches[0].clientY - startY;
      if (dy > 80 && Math.abs(dx) < 60) {
        closeLightbox();
      } else if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) && lbPhotos.length > 1) {
        lbIndex += dx < 0 ? 1 : -1;
        renderLightboxSlide();
      }
    }
    if (e.touches.length === 0) {
      if (lbScale <= 1.04) resetLightboxZoom();
      mode = null;
    }
  });

  // Слайдер «Было / Стало» (touch + mouse)
  let draggingCmp = false;
  const setCmpPos = (clientX) => {
    const rect = cmpBox.getBoundingClientRect();
    const pct = Math.max(2, Math.min(98, ((clientX - rect.left) / Math.max(1, rect.width)) * 100));
    cmpBox.style.setProperty("--cmp", `${pct.toFixed(1)}%`);
  };
  cmpBox.addEventListener("pointerdown", (e) => {
    draggingCmp = true;
    cmpBox.setPointerCapture?.(e.pointerId);
    setCmpPos(e.clientX);
  });
  cmpBox.addEventListener("pointermove", (e) => {
    if (draggingCmp) setCmpPos(e.clientX);
  });
  cmpBox.addEventListener("pointerup", () => {
    draggingCmp = false;
  });

  $("lbPrev").onclick = (e) => {
    e.stopPropagation();
    lbIndex--;
    renderLightboxSlide();
  };
  $("lbNext").onclick = (e) => {
    e.stopPropagation();
    lbIndex++;
    renderLightboxSlide();
  };
  $("lbCompareBtn").onclick = () => {
    lbCompareMode = !lbCompareMode;
    renderLightboxSlide();
    if (lbCompareMode) syncComparePhotos();
  };
  $("lbCmpBeforeSel").onchange = syncComparePhotos;
  $("lbCmpAfterSel").onchange = syncComparePhotos;
}

// --- Быстрые подсказки поиска и недавние запросы ---
function saveRecentSearch(q) {
  const val = String(q || "").trim();
  if (!val || val.length < 2 || val.toLowerCase() === "/admin") return;
  recentSearches = [val, ...recentSearches.filter((x) => x.toLowerCase() !== val.toLowerCase())].slice(0, 5);
  try {
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(recentSearches));
  } catch {
    // ignore
  }
}

function renderSearchHints() {
  const box = $("searchHints");
  if (!box) return;
  const quickTags = ["питьевой", "каптаж", "купель"];
  const curQ = filterQuery.trim().replace(/^[#?*]+/, "").toLowerCase();

  const tagChips = quickTags
    .map(
      (t) =>
        `<button type="button" class="hint-chip${curQ === t ? " active" : ""}" data-hint-q="${t}">#${t}</button>`
    )
    .join("");
  const pdkChip = `<button type="button" class="hint-chip pdk${onlyPdkViolations ? " active" : ""}" data-hint-pdk="1">&gt; ПДК</button>`;

  const recentHtml = recentSearches.length
    ? `<div class="hints-group">
        <div class="hints-label">
          <span>Недавние</span>
          <button type="button" class="hints-clear" id="clearRecentBtn">Очистить</button>
        </div>
        <div class="hints-chips">
          ${recentSearches.map((r) => `<button type="button" class="hint-chip" data-hint-q="${r.replace(/"/g, "&quot;")}">${r}</button>`).join("")}
        </div>
      </div>`
    : "";

  box.innerHTML = `
    <div class="hints-group">
      <div class="hints-label"><span>Быстрые фильтры</span></div>
      <div class="hints-chips">${tagChips}${pdkChip}</div>
    </div>
    ${recentHtml}
  `;

  box.querySelectorAll("[data-hint-q]").forEach((btn) => {
    btn.onmousedown = (e) => e.preventDefault();
    btn.onclick = () => {
      const q = btn.dataset.hintQ;
      filterQuery = filterQuery.trim().toLowerCase() === q.toLowerCase() ? "" : q;
      $("searchInput").value = filterQuery;
      if (filterQuery) saveRecentSearch(filterQuery);
      box.classList.add("hidden");
      $("searchInput").blur();
      refreshAllViews();
    };
  });

  const pdkBtn = box.querySelector("[data-hint-pdk]");
  if (pdkBtn) {
    pdkBtn.onmousedown = (e) => e.preventDefault();
    pdkBtn.onclick = () => {
      onlyPdkViolations = !onlyPdkViolations;
      box.classList.add("hidden");
      $("searchInput").blur();
      refreshAllViews();
      showToast(onlyPdkViolations ? "Показаны родники с превышением ПДК" : "Фильтр > ПДК снят");
    };
  }

  const clearBtn = $("clearRecentBtn");
  if (clearBtn) {
    clearBtn.onmousedown = (e) => e.preventDefault();
    clearBtn.onclick = () => {
      recentSearches = [];
      localStorage.removeItem(RECENT_SEARCHES_KEY);
      renderSearchHints();
    };
  }
}

// --- Экспорт карточки-постера (PNG 1080×1350) ---
function drawRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapCanvasText(ctx, text, maxWidth, maxLines) {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
      if (lines.length === maxLines) {
        lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, -1)}…`;
        return lines;
      }
    } else {
      line = test;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}

async function exportSpringPosterPng(sp) {
  try {
    showToast("Генерация постера PNG…");
    const W = 1080;
    const H = 1350;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    // Фон
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, 0, W, H);

    // Верхняя область фото / градиента
    const heroH = 520;
    const grad = ctx.createLinearGradient(0, 0, W, heroH);
    grad.addColorStop(0, "#0e7490");
    grad.addColorStop(1, "#0f766e");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, heroH);

    const photo = sp.photos?.[0];
    const photoUrl = photo
      ? (await getMediaUrl(`originals/${photo.file_name}`)) || (await getMediaUrl(`thumbs/${photo.file_name}`))
      : null;

    if (photoUrl) {
      const img = new Image();
      img.crossOrigin = "anonymous";
      await new Promise((res, rej) => {
        img.onload = res;
        img.onerror = rej;
        img.src = photoUrl;
      });
      const ratio = Math.max(W / img.width, heroH / img.height);
      const dw = img.width * ratio;
      const dh = img.height * ratio;
      ctx.drawImage(img, (W - dw) / 2, (heroH - dh) / 2, dw, dh);
      const overlay = ctx.createLinearGradient(0, heroH - 180, 0, heroH);
      overlay.addColorStop(0, "rgba(15,23,42,0)");
      overlay.addColorStop(1, "rgba(15,23,42,0.68)");
      ctx.fillStyle = overlay;
      ctx.fillRect(0, heroH - 180, W, 180);
    } else {
      // Капля по центру
      ctx.save();
      ctx.translate(W / 2 - 48, heroH / 2 - 58);
      ctx.scale(4.2, 4.2);
      ctx.fillStyle = "rgba(255,255,255,0.22)";
      ctx.beginPath();
      ctx.moveTo(12, 2.5);
      ctx.bezierCurveTo(12, 2.5, 5, 10.2, 5, 14.8);
      ctx.arc(12, 14.8, 7, Math.PI, 0, true);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Бейдж бренда справа сверху
    ctx.fillStyle = "rgba(15, 23, 42, 0.56)";
    drawRoundRect(ctx, W - 246, 36, 206, 48, 24);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 22px system-ui, -apple-system, sans-serif";
    ctx.fillText("SpringAtlas", W - 208, 68);

    // Статус слева снизу hero
    if (sp.sanitary_state) {
      const tone = getTone(sp.sanitary_state);
      const pillBg = tone === "danger" ? "#dc2626" : tone === "warn" ? "#d97706" : "#059669";
      ctx.font = "700 22px system-ui, -apple-system, sans-serif";
      const tw = ctx.measureText(sp.sanitary_state).width;
      ctx.fillStyle = pillBg;
      drawRoundRect(ctx, 48, heroH - 76, tw + 44, 46, 23);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.fillText(sp.sanitary_state, 70, heroH - 46);
    }

    // Карточка содержимого
    let y = heroH + 62;
    ctx.fillStyle = "#0f172a";
    ctx.font = "800 48px system-ui, -apple-system, sans-serif";
    const titleLines = wrapCanvasText(ctx, sp.name, W - 96, 2);
    for (const line of titleLines) {
      ctx.fillText(line, 48, y);
      y += 58;
    }

    const loc = [sp.district, sp.nearest_settlement].filter(Boolean).join(" · ") || "Координаты родника";
    ctx.fillStyle = "#0e7490";
    ctx.font = "600 26px system-ui, -apple-system, sans-serif";
    ctx.fillText(loc, 48, y + 4);
    y += 46;

    // Координаты и обустройство
    ctx.fillStyle = "#e2e8f0";
    drawRoundRect(ctx, 48, y, W - 96, 72, 16);
    ctx.fill();
    ctx.fillStyle = "#334155";
    ctx.font = "700 24px ui-monospace, Consolas, monospace";
    ctx.fillText(`WGS-84: ${sp.lat.toFixed(6)}, ${sp.lon.toFixed(6)}`, 74, y + 45);
    if (sp.captage) {
      ctx.font = "600 22px system-ui, -apple-system, sans-serif";
      ctx.fillStyle = "#0f766e";
      const capTxt = `Обустройство: ${sp.captage}`;
      const cw = ctx.measureText(capTxt).width;
      ctx.fillText(capTxt, W - 74 - cw, y + 44);
    }
    y += 106;

    // Описание
    if (sp.description) {
      ctx.fillStyle = "#334155";
      ctx.font = "400 25px system-ui, -apple-system, sans-serif";
      const descLines = wrapCanvasText(ctx, sp.description, W - 96, 3);
      for (const line of descLines) {
        ctx.fillText(line, 48, y);
        y += 36;
      }
      y += 22;
    }

    // Ключевые замеры (до 4 карточек в 2 колонки)
    const meas = (sp.measurements || []).slice(0, 4);
    if (meas.length > 0) {
      ctx.fillStyle = "#64748b";
      ctx.font = "700 20px system-ui, -apple-system, sans-serif";
      ctx.fillText("ГИДРОЛОГИЧЕСКИЕ ЗАМЕРЫ", 48, y);
      y += 22;
      const cardW = (W - 96 - 20) / 2;
      const cardH = 104;
      meas.forEach((m, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const cx = 48 + col * (cardW + 20);
        const cy = y + row * (cardH + 16);
        const bad = isPdkViolation(m);
        ctx.fillStyle = bad ? "#fef2f2" : "#ffffff";
        drawRoundRect(ctx, cx, cy, cardW, cardH, 16);
        ctx.fill();
        ctx.strokeStyle = bad ? "#fca5a5" : "#cbd5e1";
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = "#64748b";
        ctx.font = "600 20px system-ui, -apple-system, sans-serif";
        ctx.fillText(PARAM_LABELS[m.parameter] || m.parameter, cx + 22, cy + 36);

        ctx.fillStyle = bad ? "#dc2626" : "#0f172a";
        ctx.font = "800 32px system-ui, -apple-system, sans-serif";
        ctx.fillText(`${m.value} ${m.unit}${bad ? " (> ПДК)" : ""}`, cx + 22, cy + 78);
      });
    }

    // Подвал
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(48, H - 84);
    ctx.lineTo(W - 48, H - 84);
    ctx.stroke();

    ctx.fillStyle = "#64748b";
    ctx.font = "500 21px system-ui, -apple-system, sans-serif";
    ctx.fillText(`SpringAtlas · Каталог родников`, 48, H - 40);
    const dateStr = new Date().toISOString().slice(0, 10);
    const dw = ctx.measureText(dateStr).width;
    ctx.fillText(dateStr, W - 48 - dw, H - 40);

    const blob = await new Promise((res, rej) =>
      canvas.toBlob((b) => (b ? res(b) : rej(new Error("PNG error"))), "image/png")
    );
    const safeName = (sp.name || "spring").replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 40);
    const fileName = `SpringAtlas-${safeName}.png`;

    if (window.AndroidBridge && typeof window.AndroidBridge.shareFile === "function") {
      const arr = new Uint8Array(await blob.arrayBuffer());
      let bin = "";
      for (let i = 0; i < arr.length; i += 8192) {
        bin += String.fromCharCode(...arr.subarray(i, i + 8192));
      }
      window.AndroidBridge.shareFile(fileName, btoa(bin), "image/png");
      return;
    }

    const file = new File([blob], fileName, { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ title: sp.name, files: [file] });
        return;
      } catch {
        // fallback download
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast(`Постер сохранён: ${fileName}`);
  } catch (err) {
    showToast(`Ошибка создания постера: ${err.message}`);
  }
}

// --- Онбординг при первом запуске (3 свайп-карточки) ---
let onbIndex = 0;
function setOnboardingSlide(idx) {
  onbIndex = Math.max(0, Math.min(2, idx));
  $("onbTrack").style.transform = `translateX(-${onbIndex * 100}%)`;
  document.querySelectorAll(".onb-dot").forEach((d, i) => d.classList.toggle("active", i === onbIndex));
  $("onbNextBtn").textContent = onbIndex === 2 ? "Начать работу" : "Далее";
}

function openOnboarding() {
  setOnboardingSlide(0);
  $("onboardingModal").classList.remove("hidden");
}

function closeOnboarding() {
  $("onboardingModal").classList.add("hidden");
  try {
    localStorage.setItem(ONBOARDING_DONE_KEY, "1");
  } catch {
    // ignore
  }
}

function setupOnboarding() {
  $("onbSkipBtn").onclick = closeOnboarding;
  $("onbNextBtn").onclick = () => {
    if (onbIndex < 2) setOnboardingSlide(onbIndex + 1);
    else closeOnboarding();
  };
  document.querySelectorAll(".onb-dot").forEach((dot) => {
    dot.onclick = () => setOnboardingSlide(Number(dot.dataset.slide) || 0);
  });

  const vp = $("onbViewport");
  let sx = 0;
  vp.addEventListener(
    "touchstart",
    (e) => {
      if (e.touches.length === 1) sx = e.touches[0].clientX;
    },
    { passive: true }
  );
  vp.addEventListener("touchend", (e) => {
    const dx = (e.changedTouches[0]?.clientX ?? sx) - sx;
    if (Math.abs(dx) > 40) {
      setOnboardingSlide(onbIndex + (dx < 0 ? 1 : -1));
    }
  });

  if (!localStorage.getItem(ONBOARDING_DONE_KEY)) {
    openOnboarding();
  }
}

// --- Умная системная кнопка «Назад» (Android + Esc) ---
function handleAndroidBack() {
  if (!$("onboardingModal").classList.contains("hidden")) {
    closeOnboarding();
    return "handled";
  }
  if (!$("lightbox").classList.contains("hidden")) {
    closeLightbox();
    return "handled";
  }
  if (!$("adminModal").classList.contains("hidden")) {
    $("adminModal").classList.add("hidden");
    return "handled";
  }
  if (pickingOnMap) {
    pickingOnMap = false;
    $("pickBanner").classList.add("hidden");
    openAddView();
    return "handled";
  }
  if (rulerActive) {
    $("rulerBtn").click();
    return "handled";
  }
  if (selectedId) {
    if (!isWideScreen() && sheetState === "expanded") {
      setSheetState("half");
    } else {
      closePassport();
    }
    return "handled";
  }
  if (!$("addView").classList.contains("hidden") || !$("menuView").classList.contains("hidden")) {
    closeDrawers();
    return "handled";
  }
  if (!isWideScreen() && activeTab !== "map") {
    switchTab("map");
    return "handled";
  }
  return "exit";
}
window.handleAndroidBack = handleAndroidBack;

// --- Жесты (3 состояния шторки с инерцией + свайпы) ---
function setupGestures() {
  const sheet = $("passportSheet");
  const scroll = $("passportContent");
  const handle = sheet.querySelector(".sheet-handle");

  handle?.addEventListener("click", () => {
    if (isWideScreen()) return;
    if (sheetState === "mini") setSheetState("half");
    else if (sheetState === "half") setSheetState("expanded");
    else setSheetState("mini");
  });

  let startY = 0;
  let startTime = 0;
  let startHeight = 0;
  let deltaY = 0;
  let dragging = false;

  // Плавный «параллакс»-подъём: при прокрутке контента шторки вниз она сама раскрывается вверх
  scroll.addEventListener(
    "scroll",
    () => {
      if (!isWideScreen() && scroll.scrollTop > 12 && sheetState !== "expanded") {
        setSheetState("expanded");
      }
    },
    { passive: true }
  );

  sheet.addEventListener(
    "touchstart",
    (e) => {
      if (isWideScreen() || e.touches.length !== 1) return;
      const inHandleOrHero = Boolean(e.target.closest(".sheet-handle, .hero, .sheet-title"));
      if (sheetState !== "mini" && !inHandleOrHero && scroll.scrollTop > 2) return;
      startY = e.touches[0].clientY;
      startTime = performance.now();
      startHeight = sheet.getBoundingClientRect().height;
      deltaY = 0;
      dragging = true;
      sheet.classList.add("dragging");
    },
    { passive: true }
  );

  sheet.addEventListener(
    "touchmove",
    (e) => {
      if (!dragging) return;
      deltaY = e.touches[0].clientY - startY;
      if (deltaY > 0 && sheetState === "mini") {
        // Из mini тянем вниз — опускаем шторку к закрытию
        sheet.style.maxHeight = "";
        sheet.style.transform = `translateY(${deltaY}px)`;
      } else {
        // Плавно меняем высоту — нижний край всегда приклеен к навигации (без разрыва!)
        sheet.style.transform = "";
        const maxPx = Math.round(window.innerHeight * 0.86);
        const minPx = 110;
        const nextH = Math.max(minPx, Math.min(maxPx, Math.round(startHeight - deltaY)));
        sheet.style.maxHeight = `${nextH}px`;
      }
    },
    { passive: true }
  );

  sheet.addEventListener("touchend", () => {
    if (!dragging) return;
    dragging = false;
    sheet.classList.remove("dragging");
    sheet.style.transform = "";
    sheet.style.maxHeight = "";

    const elapsed = Math.max(1, performance.now() - startTime);
    const velocity = deltaY / elapsed; // px/ms (> 0 вниз, < 0 вверх)

    // Свайп вверх (или быстрый рывок вверх)
    if (deltaY < -40 || velocity < -0.35) {
      if (sheetState === "mini") setSheetState("half");
      else setSheetState("expanded");
      return;
    }

    // Очень длинный/резкий свайп вниз из half сразу закрывает
    if (sheetState === "half" && (deltaY > 180 || velocity > 0.95)) {
      closePassport();
      return;
    }

    // Обычный свайп вниз (или быстрый рывок вниз) — на ступень ниже
    if (deltaY > 55 || velocity > 0.35) {
      if (sheetState === "expanded") setSheetState("half");
      else if (sheetState === "half") setSheetState("mini");
      else closePassport();
    }
  });

  // Свайп вниз за шапку экранов (Список / Добавить / Меню) возвращает на карту
  document.querySelectorAll(".drawer-view .view-head").forEach((head) => {
    let hStartY = 0;
    head.addEventListener(
      "touchstart",
      (e) => {
        if (!isWideScreen() && e.touches.length === 1) hStartY = e.touches[0].clientY;
      },
      { passive: true }
    );
    head.addEventListener("touchend", (e) => {
      if (isWideScreen()) return;
      const dy = (e.changedTouches[0]?.clientY ?? hStartY) - hStartY;
      if (dy > 65) switchTab("map");
    });
  });
}

// --- Автопроверка обновлений при входе (версия приложения + свежий .sapx) ---
function parseSemver(v) {
  const m = String(v || "").match(/(\d+)\.(\d+)\.(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
}

function isNewerSemver(latest, current) {
  const a = parseSemver(latest);
  const b = parseSemver(current);
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return false;
}

// Коллбэки нативного Android-загрузчика .sapx (без CORS)
window.onAndroidSapxDownloaded = async (fileName, base64, sig) => {
  try {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    await handleImportSapx(new File([bytes], fileName, { type: "application/zip" }));
    if (sig) localStorage.setItem(LAST_SAPX_SIG_KEY, sig);
  } catch (err) {
    showToast(`Ошибка обработки .sapx: ${err.message}`);
  }
};
window.onAndroidSapxError = (msg) => {
  showToast(`Ошибка загрузки .sapx: ${msg}`);
};

async function checkUpdatesOnStartup(manual = false) {
  if (!navigator.onLine) {
    if (manual) showToast("Нет подключения к интернету");
    return;
  }
  try {
    const resp = await fetch(GITHUB_RELEASES_API, {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    const latestVer = String(data.tag_name || APP_VERSION).replace(/^(release\/|v)/i, "");
    const hasAppUpdate = isNewerSemver(latestVer, APP_VERSION);
    const assets = Array.isArray(data.assets) ? data.assets : [];
    const sapx = assets.find((a) => String(a.name || "").toLowerCase().endsWith(".sapx")) || null;
    const sapxSig = sapx ? `${sapx.id || ""}:${sapx.name}:${sapx.updated_at || sapx.size}` : "";
    const hasNewSapx = Boolean(sapx) && localStorage.getItem(LAST_SAPX_SIG_KEY) !== sapxSig;

    const sub = $("updateMenuSub");
    if (hasAppUpdate) {
      sub.textContent = `Доступна версия v${latestVer}`;
    } else if (hasNewSapx) {
      sub.textContent = `Доступен пакет ${sapx.name}`;
    } else {
      sub.textContent = `Актуальная версия v${APP_VERSION}`;
    }

    if (hasAppUpdate || hasNewSapx) {
      const banner = $("updateBanner");
      const textEl = $("updateBannerText");
      const actionBtn = $("updateBannerAction");

      if (hasNewSapx) {
        textEl.textContent = `Новый каталог: ${sapx.name}`;
        actionBtn.textContent = "Обновить";
        actionBtn.onclick = async () => {
          banner.classList.add("hidden");
          if (window.AndroidBridge && typeof window.AndroidBridge.downloadSapx === "function") {
            showToast(`Скачивание ${sapx.name}…`);
            window.AndroidBridge.downloadSapx(sapx.browser_download_url, sapx.name, sapxSig);
            return;
          }
          try {
            showToast(`Загрузка ${sapx.name}…`);
            const r = await fetch(sapx.browser_download_url);
            if (!r.ok) throw new Error("CORS");
            const blob = await r.blob();
            await handleImportSapx(new File([blob], sapx.name));
            localStorage.setItem(LAST_SAPX_SIG_KEY, sapxSig);
          } catch {
            // Если браузер заблокировал прямой CORS-редирект GitHub, скачиваем файл стандартно
            window.open(sapx.browser_download_url, "_blank", "noopener,noreferrer");
            localStorage.setItem(LAST_SAPX_SIG_KEY, sapxSig);
            showToast("Файл скачивается — откройте его через Меню → Обновить каталог");
          }
        };
      } else {
        textEl.textContent = `Доступна версия v${latestVer}`;
        actionBtn.textContent = "Обновить";
        actionBtn.onclick = () => {
          banner.classList.add("hidden");
          window.open(data.html_url || "https://github.com/injAst/SpringAtlas/releases", "_blank", "noopener,noreferrer");
        };
      }
      banner.classList.remove("hidden");
    } else if (manual) {
      showToast(`Установлена актуальная версия v${APP_VERSION}`);
    }
  } catch (err) {
    if (manual) showToast(`Не удалось проверить обновления: ${err.message}`);
  }
}

async function init() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  const savedTheme =
    localStorage.getItem("sa.mobile.theme") ||
    (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  applyTheme(savedTheme);

  updateNetBadge();
  window.addEventListener("online", updateNetBadge);
  window.addEventListener("offline", updateNetBadge);
  window.addEventListener("resize", syncResponsiveLayout);
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      handleAndroidBack();
    } else if (!$("lightbox").classList.contains("hidden") && !lbCompareMode && lbPhotos.length > 1) {
      if (e.key === "ArrowLeft") {
        lbIndex--;
        renderLightboxSlide();
      } else if (e.key === "ArrowRight") {
        lbIndex++;
        renderLightboxSlide();
      }
    }
  });

  db = await openDb();
  allSprings = await ensureSeedCatalog();
  refreshDistrictOptions();
  applyAdminUi();
  initMap();
  setupGestures();
  setupLightboxGestures();
  setupOnboarding();
  syncResponsiveLayout();
  checkUpdatesOnStartup(false);

  $("showOnboardingBtn").onclick = () => {
    closeDrawers();
    openOnboarding();
  };

  $("updateBannerClose").onclick = () => $("updateBanner").classList.add("hidden");
  $("checkUpdatesBtn").onclick = () => checkUpdatesOnStartup(true);

  // Слои карты
  document.querySelectorAll(".layer-pills button").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.basemap === activeBasemap);
    btn.onclick = () => {
      activeBasemap = btn.dataset.basemap;
      localStorage.setItem("sa.mobile.basemap", activeBasemap);
      document.querySelectorAll(".layer-pills button").forEach((b) => b.classList.toggle("active", b === btn));
      map?.setStyle(BASEMAP_STYLES[activeBasemap]);
    };
  });

  $("themeBtn").onclick = () => {
    const cur = document.documentElement.getAttribute("data-theme");
    applyTheme(cur === "dark" ? "light" : "dark");
  };

  $("sidebarToggleBtn").onclick = () => {
    desktopSidebarOpen = !desktopSidebarOpen;
    syncResponsiveLayout();
  };

  $("desktopMenuBtn").onclick = () => {
    const hidden = $("menuView").classList.contains("hidden");
    $("addView").classList.add("hidden");
    $("menuView").classList.toggle("hidden", !hidden);
    if (hidden) renderAnalytics();
  };

  $("desktopAddBtn").onclick = () => openAddView(true);

  document.querySelectorAll("[data-close-drawer]").forEach((btn) => {
    btn.onclick = closeDrawers;
  });

  const openAdminLoginModal = () => {
    if (isAdmin) {
      showToast("Вы уже в режиме администратора");
      return;
    }
    $("adminPwdInput").value = "";
    $("adminLoginErr").classList.add("hidden");
    $("adminModal").classList.remove("hidden");
    setTimeout(() => $("adminPwdInput").focus(), 50);
  };

  // Скрытый вход #1: ввод /admin в строке поиска
  const checkSecretSearch = (rawVal) => {
    if (String(rawVal || "").trim().toLowerCase() === "/admin") {
      filterQuery = "";
      $("searchInput").value = "";
      $("searchHints").classList.add("hidden");
      $("searchInput").blur();
      refreshAllViews();
      openAdminLoginModal();
      return true;
    }
    return false;
  };

  $("searchInput").onfocus = () => {
    renderSearchHints();
    $("searchHints").classList.remove("hidden");
  };
  $("searchInput").onblur = () => {
    setTimeout(() => $("searchHints").classList.add("hidden"), 160);
  };
  $("searchInput").onkeydown = (e) => {
    if (e.key === "Enter") {
      if (checkSecretSearch($("searchInput").value)) return;
      saveRecentSearch($("searchInput").value);
      $("searchHints").classList.add("hidden");
      $("searchInput").blur();
    }
  };
  $("searchInput").oninput = (e) => {
    if (checkSecretSearch(e.target.value)) return;
    filterQuery = e.target.value;
    refreshAllViews();
  };

  // Скрытый вход #2: 5 быстрых нажатий по строке версии в «Меню»
  let verTapCount = 0;
  let verTapTimer = null;
  $("aboutVersionFoot").onclick = () => {
    verTapCount++;
    clearTimeout(verTapTimer);
    verTapTimer = setTimeout(() => {
      verTapCount = 0;
    }, 2500);
    if (verTapCount >= 5) {
      verTapCount = 0;
      clearTimeout(verTapTimer);
      openAdminLoginModal();
    }
  };

  $("clearFiltersBtn").onclick = () => {
    filterQuery = "";
    filterDistrict = "";
    filterSanitary = "";
    filterCaptage = "";
    onlyFavorites = false;
    onlyPdkViolations = false;
    $("favFilterBtn").classList.remove("active");
    $("favFilterBtn").setAttribute("aria-pressed", "false");
    $("searchInput").value = "";
    $("fFilterDistrict").value = "";
    $("fFilterSanitary").value = "";
    $("fFilterCaptage").value = "";
    refreshAllViews();
  };

  $("favFilterBtn").onclick = () => {
    onlyFavorites = !onlyFavorites;
    $("favFilterBtn").classList.toggle("active", onlyFavorites);
    $("favFilterBtn").setAttribute("aria-pressed", String(onlyFavorites));
    refreshAllViews();
  };

  $("sortSelect").onchange = (e) => {
    sortBy = e.target.value;
    renderSpringList();
  };
  $("fFilterDistrict").onchange = (e) => {
    filterDistrict = e.target.value;
    refreshAllViews();
  };
  $("fFilterSanitary").onchange = (e) => {
    filterSanitary = e.target.value;
    refreshAllViews();
  };
  $("fFilterCaptage").onchange = (e) => {
    filterCaptage = e.target.value;
    refreshAllViews();
  };

  document.querySelectorAll(".bottom-nav button").forEach((btn) => {
    btn.onclick = () => {
      if (btn.dataset.tab === "add" && editingSpringId) {
        editingSpringId = null;
        $("addForm").reset();
        draftPhotos = [];
        draftMeasurements = [];
        renderDraftPhotos();
        renderDraftMeasurements();
        $("addViewTitle").textContent = "Новый родник";
        $("addSubmitBtn").textContent = "Сохранить родник";
      }
      switchTab(btn.dataset.tab);
    };
  });

  $("compassBtn").onclick = () => {
    map?.easeTo({ bearing: 0, pitch: 0, duration: 350 });
  };

  $("fitAllBtn").onclick = fitAllSprings;
  $("gpsLocateBtn").onclick = () => {
    if (!navigator.geolocation) return showToast("GPS недоступен");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        userCoords = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        if (!userMarker) {
          const dot = document.createElement("div");
          dot.className = "gps-user-dot";
          userMarker = new maplibregl.Marker({ element: dot, anchor: "center" }).setLngLat([userCoords.lon, userCoords.lat]).addTo(map);
        } else {
          userMarker.setLngLat([userCoords.lon, userCoords.lat]);
        }
        map.flyTo({ center: [userCoords.lon, userCoords.lat], zoom: 13.5 });
        refreshAllViews();
        if (selectedId) {
          const cur = allSprings.find((x) => x.id === selectedId);
          if (cur) renderPassportContent(cur);
        }
        showToast(`Вы здесь (±${Math.round(pos.coords.accuracy)} м)`);
      },
      (err) => showToast(`Ошибка GPS: ${err.message}`),
      { enableHighAccuracy: true, timeout: 12000 }
    );
  };

  $("rulerBtn").onclick = () => {
    rulerActive = !rulerActive;
    $("rulerBtn").classList.toggle("active", rulerActive);
    $("rulerPill").classList.toggle("hidden", !rulerActive);
    if (!rulerActive) {
      rulerPoints = [];
      syncRulerLayer();
    }
    updateRulerUi();
  };
  $("rulerUndoBtn").onclick = () => {
    rulerPoints.pop();
    updateRulerUi();
    syncRulerLayer();
  };
  $("rulerClearBtn").onclick = () => {
    rulerPoints = [];
    updateRulerUi();
    syncRulerLayer();
  };
  $("rulerDoneBtn").onclick = () => $("rulerBtn").click();

  $("legendToggle").onclick = () => {
    const open = $("legendList").classList.toggle("hidden");
    $("legendToggle").textContent = open ? "Легенда ▴" : "Легенда ▾";
  };

  // Админ-вход и выход
  const closeAdminModal = () => $("adminModal").classList.add("hidden");
  $("closeAdminModalBtn").onclick = closeAdminModal;
  $("cancelAdminBtn").onclick = closeAdminModal;
  $("adminModal").onclick = (e) => {
    if (e.target === $("adminModal")) closeAdminModal();
  };

  $("adminLoginForm").onsubmit = async (e) => {
    e.preventDefault();
    const ok = await verifyAdminPassword($("adminPwdInput").value);
    if (!ok) {
      $("adminLoginErr").textContent = "Неверный пароль администратора";
      $("adminLoginErr").classList.remove("hidden");
      return;
    }
    isAdmin = true;
    sessionStorage.setItem(ADMIN_SESSION_KEY, "1");
    applyAdminUi();
    closeAdminModal();
    showToast("Вход администратора выполнен");
  };

  $("adminLogoutBtn").onclick = () => {
    isAdmin = false;
    sessionStorage.removeItem(ADMIN_SESSION_KEY);
    applyAdminUi();
    showToast("Выход из режима администратора");
  };

  // Добавление родника
  $("aGpsBtn").onclick = () => {
    if (!navigator.geolocation) return showToast("GPS недоступен");
    $("aGpsStatus").textContent = "Определение координат…";
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        $("aLat").value = pos.coords.latitude.toFixed(6);
        $("aLon").value = pos.coords.longitude.toFixed(6);
        $("aGpsStatus").textContent = `GPS зафиксирован (±${Math.round(pos.coords.accuracy)} м)`;
      },
      (err) => ($("aGpsStatus").textContent = `Ошибка GPS: ${err.message}`),
      { enableHighAccuracy: true, timeout: 15000 }
    );
  };

  $("aPickMapBtn").onclick = () => {
    pickingOnMap = true;
    closePassport();
    closeDrawers();
    $("pickBanner").classList.remove("hidden");
  };
  $("cancelPickBtn").onclick = () => {
    pickingOnMap = false;
    $("pickBanner").classList.add("hidden");
    openAddView();
  };

  $("aAddPhotoBtn").onclick = () => $("aPhotoInput").click();
  $("aPhotoInput").onchange = async (e) => {
    for (const f of Array.from(e.target.files || [])) {
      try {
        draftPhotos.push(await processPhotoFile(f));
      } catch (err) {
        showToast(`Ошибка фото: ${err.message}`);
      }
    }
    e.target.value = "";
    renderDraftPhotos();
  };

  $("aAddMeasBtn").onclick = () => {
    const num = Number($("aMeasVal").value.replace(",", "."));
    if (!$("aMeasVal").value || !Number.isFinite(num)) return showToast("Введите число");
    const [parameter, unit] = $("aMeasParam").value.split("|");
    draftMeasurements.push({
      id: uuidv4(),
      parameter,
      value: num,
      unit,
      measured_at: new Date().toISOString().slice(0, 10),
    });
    $("aMeasVal").value = "";
    renderDraftMeasurements();
  };

  $("quickPhotoInput").onchange = async (e) => {
    if (!isAdmin || !selectedId) return;
    const sp = allSprings.find((x) => x.id === selectedId);
    if (!sp) return;
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    const now = new Date().toISOString();
    const addedMeta = [];
    for (const f of files) {
      try {
        const p = await processPhotoFile(f);
        await idbPut(STORE_MEDIA, { key: `originals/${p.file_name}`, bytes: p.origBytes });
        await idbPut(STORE_MEDIA, { key: `thumbs/${p.file_name}`, bytes: p.thumb256 });
        await idbPut(STORE_MEDIA, { key: `thumbs/${p.sha256}_512.jpg`, bytes: p.thumb512 });
        addedMeta.push({
          id: p.id,
          spring_id: sp.id,
          file_name: p.file_name,
          width: p.width,
          height: p.height,
          caption: p.caption,
          taken_at: p.taken_at,
          sort_order: (sp.photos?.length || 0) + addedMeta.length,
          sha256: p.sha256,
          created_at: now,
        });
      } catch (err) {
        showToast(`Ошибка фото: ${err.message}`);
      }
    }
    if (!addedMeta.length) return;
    const updatedSp = {
      ...sp,
      photos: [...(sp.photos || []), ...addedMeta],
      updated_at: now,
      revision: (sp.revision || 1) + 1,
    };
    await idbPut(STORE_SPRINGS, updatedSp);
    allSprings = await idbGetAll(STORE_SPRINGS);
    refreshAllViews();
    await renderPassportContent(updatedSp);
    showToast(`Добавлено фото: ${addedMeta.length} (rev. ${updatedSp.revision})`);
  };

  $("resetAddBtn").onclick = () => {
    editingSpringId = null;
    $("addViewTitle").textContent = "Новый родник";
    $("addSubmitBtn").textContent = "Сохранить родник";
    $("aGpsStatus").textContent = "Координаты WGS-84";
    $("addForm").reset();
    draftPhotos = [];
    draftMeasurements = [];
    renderDraftPhotos();
    renderDraftMeasurements();
  };

  $("addForm").onsubmit = async (e) => {
    e.preventDefault();
    if (!isAdmin) return showToast("Требуется вход администратора");
    const lat = Number($("aLat").value);
    const lon = Number($("aLon").value);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return showToast("Укажите координаты");

    const isEdit = Boolean(editingSpringId);
    const orig = isEdit ? allSprings.find((x) => x.id === editingSpringId) : null;
    const id = orig ? orig.id : uuidv4();
    const now = new Date().toISOString();
    const photosMeta = [];
    for (let i = 0; i < draftPhotos.length; i++) {
      const p = draftPhotos[i];
      if (!p.isExisting) {
        await idbPut(STORE_MEDIA, { key: `originals/${p.file_name}`, bytes: p.origBytes });
        await idbPut(STORE_MEDIA, { key: `thumbs/${p.file_name}`, bytes: p.thumb256 });
        await idbPut(STORE_MEDIA, { key: `thumbs/${p.sha256}_512.jpg`, bytes: p.thumb512 });
      }
      photosMeta.push({
        id: p.id,
        spring_id: id,
        file_name: p.file_name,
        width: p.width,
        height: p.height,
        caption: p.caption || "",
        taken_at: p.taken_at || now.slice(0, 10),
        sort_order: i,
        sha256: p.sha256,
        created_at: p.created_at || now,
      });
    }

    const measMeta = draftMeasurements.map((m) => ({
      ...m,
      spring_id: id,
      method: m.method || "полевой замер (Mobile)",
      author: m.author || "mobile",
      created_at: m.created_at || now,
    }));

    const sp = orig
      ? {
          ...orig,
          name: $("aName").value.trim(),
          lat,
          lon,
          district: $("aDistrict").value.trim(),
          nearest_settlement: $("aSettlement").value.trim(),
          description: $("aDescription").value.trim(),
          captage: $("aCaptage").value,
          sanitary_state: $("aSanitary").value,
          tags: $("aTags").value.trim(),
          updated_at: now,
          revision: (orig.revision || 1) + 1,
          photos: photosMeta,
          measurements: measMeta,
        }
      : {
          id,
          name: $("aName").value.trim(),
          alt_names: "",
          lat,
          lon,
          district: $("aDistrict").value.trim(),
          nearest_settlement: $("aSettlement").value.trim(),
          spring_type: "",
          description: $("aDescription").value.trim(),
          captage: $("aCaptage").value,
          sanitary_state: $("aSanitary").value,
          usage: "питьевое",
          seasonality: "постоянный",
          threats: "",
          source: "Полевой сбор (SpringAtlas Mobile)",
          survey_date: now.slice(0, 10),
          tags: $("aTags").value.trim(),
          created_at: now,
          updated_at: now,
          revision: 1,
          deleted_at: null,
          photos: photosMeta,
          measurements: measMeta,
        };

    await idbPut(STORE_SPRINGS, sp);
    allSprings = await idbGetAll(STORE_SPRINGS);
    refreshDistrictOptions();
    refreshAllViews();
    $("resetAddBtn").click();
    closeDrawers();
    openPassport(id);
    showToast(isEdit ? `Изменения сохранены (rev. ${sp.revision})` : `Родник «${sp.name}» добавлен`);
  };

  // Меню: импорт/экспорт
  $("importSapxBtn").onclick = () => $("sapxFileInput").click();
  $("sapxFileInput").onchange = (e) => {
    const f = e.target.files?.[0];
    if (f) handleImportSapx(f);
    e.target.value = "";
  };
  $("exportSapxBtn").onclick = handleExportSapx;
  $("exportGpxBtn").onclick = handleExportGpx;

  $("resetSeedBtn").onclick = async () => {
    if (!isAdmin) return;
    if (!confirm("Сбросить локальную базу к стартовым 14 родникам?")) return;
    await idbClear(STORE_SPRINGS);
    await idbClear(STORE_MEDIA);
    mediaUrlCache.clear();
    allSprings = await ensureSeedCatalog();
    refreshDistrictOptions();
    closePassport();
    refreshAllViews();
    showToast("База сброшена к стартовой");
  };

  $("lbClose").onclick = closeLightbox;
  $("lightbox").onclick = (e) => {
    if (e.target === $("lightbox") || e.target === $("lbStage")) closeLightbox();
  };
}

init();
