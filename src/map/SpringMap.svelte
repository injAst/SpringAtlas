<script lang="ts">
  import { onMount } from "svelte";
  import * as maplibregl from "maplibre-gl";
  import "maplibre-gl/dist/maplibre-gl.css";

  import type { SpringDto } from "../stores/api";
  import { getSanitaryTone, springsStore } from "../stores/springs.svelte";
  import { uiStore } from "../stores/ui.svelte";
  import { BIRSK_CENTER, DEFAULT_ZOOM, toMapCoords } from "./coords";
  import { getBasemapStyle, type BasemapId } from "./styles";

  interface Props {
    springs: SpringDto[];
    selectedId: string | null;
    basemap: BasemapId;
    onSelectSpring: (spring: SpringDto) => void;
  }

  let { springs, selectedId, basemap, onSelectSpring }: Props = $props();

  const VIEW_STORAGE_KEY = "springatlas.map.view";
  const SOURCE_ID = "springs-source";
  const DUMMY_LAYER_ID = "springs-cluster-driver";

  const DROPLET_SVG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.5C12 2.5 5 10.2 5 14.8a7 7 0 0 0 14 0C19 10.2 12 2.5 12 2.5z"/></svg>`;

  let mapContainer: HTMLDivElement;
  let mapInstance: maplibregl.Map | null = null;
  let currentBasemap: BasemapId | null = null;
  let mapStatus = $state<"loading" | "ready" | "offline">("loading");
  let isOnline = $state(typeof navigator !== "undefined" ? navigator.onLine : true);
  let tileErrorCount = 0;

  // Кэш видимых HTML-маркеров (кластеры + одиночные родники)
  const markersOnScreen = new Map<
    string,
    { marker: maplibregl.Marker; inner?: HTMLDivElement; isCluster: boolean }
  >();
  let springById = new Map<string, SpringDto>();

  function loadSavedView(): { center: [number, number]; zoom: number } {
    try {
      const raw = localStorage.getItem(VIEW_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (
          typeof parsed?.lon === "number" &&
          typeof parsed?.lat === "number" &&
          typeof parsed?.zoom === "number" &&
          Number.isFinite(parsed.lon) &&
          Number.isFinite(parsed.lat) &&
          Number.isFinite(parsed.zoom)
        ) {
          return { center: [parsed.lon, parsed.lat], zoom: parsed.zoom };
        }
      }
    } catch {
      // ignore invalid storage
    }
    return { center: toMapCoords(BIRSK_CENTER), zoom: DEFAULT_ZOOM };
  }

  function saveView() {
    if (!mapInstance) return;
    try {
      const c = mapInstance.getCenter();
      const zoom = mapInstance.getZoom();
      localStorage.setItem(
        VIEW_STORAGE_KEY,
        JSON.stringify({
          lon: Number(c.lng.toFixed(5)),
          lat: Number(c.lat.toFixed(5)),
          zoom: Number(zoom.toFixed(2)),
        })
      );
    } catch {
      // ignore storage quota
    }
  }

  function buildGeoJson(list: SpringDto[]) {
    return {
      type: "FeatureCollection" as const,
      features: list.map((sp) => ({
        type: "Feature" as const,
        id: sp.id,
        geometry: {
          type: "Point" as const,
          coordinates: toMapCoords({ lat: sp.lat, lon: sp.lon }),
        },
        properties: {
          id: sp.id,
          name: sp.name,
        },
      })),
    };
  }

  function clearHtmlMarkers() {
    for (const entry of markersOnScreen.values()) {
      entry.marker.remove();
    }
    markersOnScreen.clear();
  }

  function ensureClusterSource() {
    if (!mapInstance || !mapInstance.isStyleLoaded()) return;

    const existing = mapInstance.getSource(SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    const data = buildGeoJson(springs);

    if (existing) {
      existing.setData(data);
    } else {
      mapInstance.addSource(SOURCE_ID, {
        type: "geojson",
        data,
        cluster: true,
        clusterMaxZoom: 13,
        clusterRadius: 52,
      });
    }

    if (!mapInstance.getLayer(DUMMY_LAYER_ID)) {
      mapInstance.addLayer({
        id: DUMMY_LAYER_ID,
        type: "circle",
        source: SOURCE_ID,
        paint: {
          "circle-radius": 1,
          "circle-opacity": 0,
        },
      });
    }

    updateVisibleMarkers();
  }

  function createClusterElement(count: number, clusterId: number, coords: [number, number]): HTMLDivElement {
    const wrap = document.createElement("div");
    const sizeClass = count >= 50 ? "lg" : count >= 10 ? "md" : "sm";
    wrap.className = `cluster-marker-wrap ${sizeClass}`;
    wrap.title = `Кластер: ${count} родников (нажмите, чтобы приблизить)`;

    const badge = document.createElement("div");
    badge.className = `cluster-marker ${sizeClass}`;
    badge.textContent = String(count);
    wrap.appendChild(badge);

    wrap.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      if (!mapInstance) return;
      const src = mapInstance.getSource(SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      if (!src) return;
      try {
        const targetZoom = await src.getClusterExpansionZoom(clusterId);
        mapInstance.easeTo({
          center: coords,
          zoom: Math.min(targetZoom + 0.5, 16),
          duration: 450,
        });
      } catch {
        mapInstance.easeTo({
          center: coords,
          zoom: Math.min(mapInstance.getZoom() + 2, 15),
          duration: 450,
        });
      }
    });

    return wrap;
  }

  function createSpringElement(sp: SpringDto): { wrap: HTMLDivElement; inner: HTMLDivElement } {
    const wrap = document.createElement("div");
    wrap.className = "spring-marker-wrap";

    const tone = getSanitaryTone(sp.sanitary_state);
    const inner = document.createElement("div");
    inner.className = `spring-marker status-${tone}`;
    if (selectedId === sp.id) {
      inner.classList.add("selected");
    }

    const photoUrl = springsStore.resolvePhotoUrl(sp.cover_photo_file, true);
    if (photoUrl) {
      inner.style.backgroundImage = `url("${photoUrl}")`;
    } else {
      inner.innerHTML = DROPLET_SVG;
    }

    const tooltip = document.createElement("span");
    tooltip.className = "marker-tooltip";
    tooltip.textContent = sp.name;

    wrap.appendChild(inner);
    wrap.appendChild(tooltip);

    wrap.addEventListener("click", (ev) => {
      ev.stopPropagation();
      onSelectSpring(sp);
    });

    return { wrap, inner };
  }

  function updateVisibleMarkers() {
    if (!mapInstance || !mapInstance.getSource(SOURCE_ID) || !mapInstance.isSourceLoaded(SOURCE_ID)) {
      return;
    }

    const features = mapInstance.querySourceFeatures(SOURCE_ID);
    const seenKeys = new Set<string>();

    for (const f of features) {
      if (f.geometry.type !== "Point") continue;
      const coords = f.geometry.coordinates as [number, number];
      const props = f.properties ?? {};

      if (props.cluster) {
        const clusterId = Number(props.cluster_id);
        const count = Number(props.point_count);
        const key = `cluster:${clusterId}:${count}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);

        if (!markersOnScreen.has(key)) {
          const el = createClusterElement(count, clusterId, coords);
          const marker = new maplibregl.Marker({ element: el, anchor: "center" })
            .setLngLat(coords)
            .addTo(mapInstance);
          markersOnScreen.set(key, { marker, isCluster: true });
        }
      } else {
        const id = String(props.id ?? "");
        const sp = springById.get(id);
        if (!sp) continue;
        const key = `spring:${id}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);

        const existing = markersOnScreen.get(key);
        if (!existing) {
          const { wrap, inner } = createSpringElement(sp);
          const marker = new maplibregl.Marker({ element: wrap, anchor: "center" })
            .setLngLat(coords)
            .addTo(mapInstance);
          markersOnScreen.set(key, { marker, inner, isCluster: false });
        } else if (existing.inner) {
          existing.inner.classList.toggle("selected", id === selectedId);
        }
      }
    }

    for (const [key, entry] of markersOnScreen.entries()) {
      if (!seenKeys.has(key)) {
        entry.marker.remove();
        markersOnScreen.delete(key);
      }
    }
  }

  export function flyToSpring(spring: SpringDto) {
    if (!mapInstance) return;
    mapInstance.flyTo({
      center: toMapCoords({ lat: spring.lat, lon: spring.lon }),
      zoom: Math.max(mapInstance.getZoom(), 14),
      duration: 600,
    });
  }

  export function fitAllSprings(list: SpringDto[] = springs) {
    if (!mapInstance || list.length === 0) return;

    if (list.length === 1) {
      flyToSpring(list[0]);
      return;
    }

    const bounds = new maplibregl.LngLatBounds();
    for (const sp of list) {
      bounds.extend(toMapCoords({ lat: sp.lat, lon: sp.lon }));
    }

    const leftPad = uiStore.sidebarOpen ? 380 : 48;
    const rightPad = selectedId ? 430 : 48;

    mapInstance.fitBounds(bounds, {
      padding: { top: 96, bottom: 56, left: leftPad, right: rightPad },
      maxZoom: 14,
      duration: 650,
    });
  }

  // Реактивное обновление GeoJSON при изменении списка родников
  $effect(() => {
    const list = springs;
    springById = new Map(list.map((s) => [s.id, s]));
    if (mapInstance && mapInstance.isStyleLoaded()) {
      clearHtmlMarkers();
      ensureClusterSource();
    }
  });

  // Реактивная подсветка выбранного маркера
  $effect(() => {
    const sel = selectedId;
    for (const [key, entry] of markersOnScreen.entries()) {
      if (!entry.isCluster && entry.inner) {
        entry.inner.classList.toggle("selected", key === `spring:${sel}`);
      }
    }
  });

  // Реактивное переключение подложки карты
  $effect(() => {
    const nextBasemap = basemap;
    if (mapInstance && currentBasemap && currentBasemap !== nextBasemap) {
      currentBasemap = nextBasemap;
      tileErrorCount = 0;
      mapStatus = isOnline ? "loading" : "offline";
      clearHtmlMarkers();
      mapInstance.setStyle(getBasemapStyle(nextBasemap));
    }
  });

  onMount(() => {
    const saved = loadSavedView();
    currentBasemap = basemap;
    if (!isOnline) {
      mapStatus = "offline";
    }

    const handleOnline = () => {
      isOnline = true;
      tileErrorCount = 0;
      if (mapInstance) {
        mapStatus = "loading";
        mapInstance.setStyle(getBasemapStyle(basemap));
      }
    };

    const handleOffline = () => {
      isOnline = false;
      mapStatus = "offline";
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    try {
      const map = new maplibregl.Map({
        container: mapContainer,
        style: getBasemapStyle(basemap),
        center: saved.center,
        zoom: saved.zoom,
      });

      map.addControl(new maplibregl.NavigationControl({ showCompass: true }), "bottom-right");
      map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");

      map.on("style.load", () => {
        ensureClusterSource();
      });

      map.on("load", () => {
        if (isOnline) mapStatus = "ready";
        ensureClusterSource();
      });

      map.on("render", () => {
        updateVisibleMarkers();
      });

      map.on("sourcedata", (e) => {
        if (e.sourceId === SOURCE_ID && e.isSourceLoaded) {
          updateVisibleMarkers();
        }
      });

      map.on("moveend", () => {
        saveView();
        updateVisibleMarkers();
      });

      map.on("idle", () => {
        if (isOnline && mapStatus === "loading") {
          mapStatus = "ready";
        }
      });

      map.on("error", (e) => {
        console.warn("[MapLibre tile/style error]", e?.error ?? e);
        tileErrorCount += 1;
        if (!navigator.onLine || (mapStatus === "loading" && tileErrorCount >= 2)) {
          mapStatus = "offline";
        }
      });

      mapInstance = map;
    } catch (err) {
      console.error("[SpringMap init error]", err);
      mapStatus = "offline";
    }

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      clearHtmlMarkers();
      mapInstance?.remove();
      mapInstance = null;
    };
  });
</script>

<div class="map-wrapper">
  <div class="map-canvas" bind:this={mapContainer}></div>

  {#if mapStatus === "loading"}
    <div class="map-loading-pill" role="status">Загрузка карты…</div>
  {/if}

  {#if mapStatus === "offline"}
    <div class="offline-overlay" role="status">
      <div class="offline-card">
        <div class="offline-icon" aria-hidden="true">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
            <line x1="1" y1="1" x2="23" y2="23" />
            <path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55" />
            <path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39" />
            <path d="M10.71 5.05A16 16 0 0 1 22.58 9" />
            <path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88" />
            <path d="M8.53 16.11a6 6 0 0 1 6.95 0" />
            <line x1="12" y1="20" x2="12.01" y2="20" />
          </svg>
        </div>
        <strong>Карта недоступна без интернета</strong>
        <p>Список родников, поиск FTS5, фильтры, фото и паспорта продолжают работать офлайн.</p>
      </div>
    </div>
  {/if}
</div>

<style>
  .map-wrapper {
    position: relative;
    width: 100%;
    height: 100%;
  }

  .map-canvas {
    width: 100%;
    height: 100%;
  }

  .map-loading-pill {
    position: absolute;
    bottom: 18px;
    left: 50%;
    transform: translateX(-50%);
    padding: 7px 14px;
    border-radius: var(--radius-pill);
    background: var(--surface);
    border: 1px solid var(--border);
    box-shadow: var(--shadow-sm);
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text-secondary);
    z-index: 12;
    pointer-events: none;
  }

  .offline-overlay {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
    z-index: 12;
    padding: 24px;
  }

  .offline-card {
    pointer-events: auto;
    max-width: 360px;
    padding: 20px 22px;
    border-radius: var(--radius-lg);
    background: var(--surface);
    border: 1px solid var(--border-strong);
    box-shadow: var(--shadow-lg);
    backdrop-filter: blur(10px);
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }

  .offline-icon {
    width: 48px;
    height: 48px;
    border-radius: 50%;
    background: var(--status-warn-bg);
    color: var(--status-warn);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .offline-card strong {
    font-size: 15px;
    color: var(--text);
  }

  .offline-card p {
    margin: 0;
    font-size: 13px;
    line-height: 1.45;
    color: var(--text-muted);
  }
</style>
