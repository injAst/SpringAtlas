<script lang="ts">
  import { onMount } from "svelte";
  import * as maplibregl from "maplibre-gl";
  import type { StyleSpecification } from "maplibre-gl";
  import "maplibre-gl/dist/maplibre-gl.css";

  import type { SpringDto, TrackGeoDto } from "../stores/api";
  import { adminStore } from "../stores/admin.svelte";
  import { getSanitaryTone, springsStore } from "../stores/springs.svelte";
  import { uiStore } from "../stores/ui.svelte";
  import { BIRSK_CENTER, DEFAULT_ZOOM, toMapCoords } from "./coords";
  import { registerMapProtocols } from "./offline";
  import { getBasemapStyle, type BasemapId } from "./styles";

  interface Props {
    springs: SpringDto[];
    selectedId: string | null;
    basemap: BasemapId;
    offlineStyle?: StyleSpecification | null;
    track?: TrackGeoDto | null;
    rulerActive?: boolean;
    onSelectSpring: (spring: SpringDto) => void;
    onCloseRuler?: () => void;
  }

  let {
    springs,
    selectedId,
    basemap,
    offlineStyle = null,
    track = null,
    rulerActive = false,
    onSelectSpring,
    onCloseRuler,
  }: Props = $props();

  const VIEW_STORAGE_KEY = "springatlas.map.view";
  const CLUSTER_RADIUS_PX = 56;
  const CLUSTER_MAX_ZOOM = 12.5;

  const DROPLET_SVG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.5C12 2.5 5 10.2 5 14.8a7 7 0 0 0 14 0C19 10.2 12 2.5 12 2.5z"/></svg>`;

  let mapContainer: HTMLDivElement;
  let mapInstance: maplibregl.Map | null = null;
  let currentBasemap: BasemapId | null = null;
  let mapStatus = $state<"loading" | "ready" | "offline">("loading");
  let isOnline = $state(typeof navigator !== "undefined" ? navigator.onLine : true);
  let tileErrorCount = 0;

  const activeMarkers: { id: string | null; marker: maplibregl.Marker; inner?: HTMLDivElement }[] = [];
  let draftMarker: maplibregl.Marker | null = null;

  // Линейка расстояний (координаты [lon, lat])
  let rulerPoints = $state<[number, number][]>([]);
  let legendOpen = $state(false);

  function haversineMeters([lon1, lat1]: [number, number], [lon2, lat2]: [number, number]): number {
    const R = 6371008.8;
    const toRad = (d: number) => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  let rulerTotalMeters = $derived.by(() => {
    let sum = 0;
    for (let i = 1; i < rulerPoints.length; i++) {
      sum += haversineMeters(rulerPoints[i - 1], rulerPoints[i]);
    }
    return sum;
  });

  function formatDistance(meters: number): string {
    if (meters < 1000) return `${Math.round(meters)} м`;
    return `${(meters / 1000).toFixed(2)} км`;
  }

  function resolveActiveStyle(bm: BasemapId): string | StyleSpecification {
    if (bm === "offline" && offlineStyle) return offlineStyle;
    return getBasemapStyle(bm);
  }

  function syncOverlayLayers() {
    if (!mapInstance || !mapInstance.isStyleLoaded()) return;

    // 1. Слой трека GPX / KML
    const trackFeatures: Array<{
      type: "Feature";
      geometry: { type: "LineString"; coordinates: [number, number][] };
      properties: Record<string, string>;
    }> =
      track && track.points.length >= 2
        ? [
            {
              type: "Feature",
              geometry: { type: "LineString", coordinates: track.points },
              properties: { name: track.name },
            },
          ]
        : [];

    const trackData = { type: "FeatureCollection" as const, features: trackFeatures };
    const existingTrack = mapInstance.getSource("gpx-track-src") as
      | maplibregl.GeoJSONSource
      | undefined;
    if (existingTrack) {
      existingTrack.setData(trackData);
    } else {
      mapInstance.addSource("gpx-track-src", { type: "geojson", data: trackData });
      mapInstance.addLayer({
        id: "gpx-track-line",
        type: "line",
        source: "gpx-track-src",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": "#0e7490",
          "line-width": 4,
          "line-dasharray": [2, 1.5],
        },
      });
    }

    // 2. Слой линейки расстояний
    const rulerLineFeatures =
      rulerPoints.length >= 2
        ? [
            {
              type: "Feature" as const,
              geometry: { type: "LineString" as const, coordinates: rulerPoints },
              properties: {},
            },
          ]
        : [];
    const rulerPointFeatures = rulerPoints.map((coord, idx) => ({
      type: "Feature" as const,
      geometry: { type: "Point" as const, coordinates: coord },
      properties: { idx },
    }));

    const rulerData = {
      type: "FeatureCollection" as const,
      features: [...rulerLineFeatures, ...rulerPointFeatures],
    };

    const existingRuler = mapInstance.getSource("ruler-src") as
      | maplibregl.GeoJSONSource
      | undefined;
    if (existingRuler) {
      existingRuler.setData(rulerData);
    } else {
      mapInstance.addSource("ruler-src", { type: "geojson", data: rulerData });
      mapInstance.addLayer({
        id: "ruler-line",
        type: "line",
        source: "ruler-src",
        filter: ["==", "$type", "LineString"],
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": "#f59e0b",
          "line-width": 3.5,
        },
      });
      mapInstance.addLayer({
        id: "ruler-pts",
        type: "circle",
        source: "ruler-src",
        filter: ["==", "$type", "Point"],
        paint: {
          "circle-radius": 5.5,
          "circle-color": "#f59e0b",
          "circle-stroke-width": 2.5,
          "circle-stroke-color": "#ffffff",
        },
      });
    }
  }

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

  function clearMarkers() {
    while (activeMarkers.length > 0) {
      activeMarkers.pop()?.marker.remove();
    }
  }

  interface ClusterBucket {
    items: SpringDto[];
    x: number;
    y: number;
    latSum: number;
    lonSum: number;
  }

  function createClusterElement(bucket: ClusterBucket): HTMLDivElement {
    const count = bucket.items.length;
    const sizeClass = count >= 50 ? "lg" : count >= 10 ? "md" : "sm";
    const wrap = document.createElement("div");
    wrap.className = `cluster-marker-wrap ${sizeClass}`;
    wrap.title = `Кластер: ${count} родников (нажмите, чтобы приблизить)`;

    const badge = document.createElement("div");
    badge.className = `cluster-marker ${sizeClass}`;
    badge.textContent = String(count);
    wrap.appendChild(badge);

    wrap.addEventListener("click", (ev) => {
      ev.stopPropagation();
      fitAllSprings(bucket.items, 14);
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

  function renderMarkers() {
    if (!mapInstance) return;
    clearMarkers();

    if (springs.length === 0) return;

    const zoom = mapInstance.getZoom();
    const shouldCluster = zoom <= CLUSTER_MAX_ZOOM;
    const canvas = mapInstance.getCanvas();
    const width = canvas.clientWidth || window.innerWidth;
    const height = canvas.clientHeight || window.innerHeight;
    const margin = 80;

    if (!shouldCluster) {
      for (const sp of springs) {
        const pt = mapInstance.project(toMapCoords({ lat: sp.lat, lon: sp.lon }));
        if (pt.x < -margin || pt.x > width + margin || pt.y < -margin || pt.y > height + margin) {
          continue;
        }
        const { wrap, inner } = createSpringElement(sp);
        const marker = new maplibregl.Marker({ element: wrap, anchor: "center" })
          .setLngLat(toMapCoords({ lat: sp.lat, lon: sp.lon }))
          .addTo(mapInstance);
        activeMarkers.push({ id: sp.id, marker, inner });
      }
      return;
    }

    // Быстрая кластеризация в экранных координатах (надёжно работает на любых слоях и офлайн)
    const buckets: ClusterBucket[] = [];
    const r2 = CLUSTER_RADIUS_PX * CLUSTER_RADIUS_PX;

    for (const sp of springs) {
      const pt = mapInstance.project(toMapCoords({ lat: sp.lat, lon: sp.lon }));
      if (pt.x < -margin || pt.x > width + margin || pt.y < -margin || pt.y > height + margin) {
        continue;
      }

      // Выбранный родник всегда показываем отдельно, не прячем в кластер
      if (sp.id === selectedId) {
        buckets.push({
          items: [sp],
          x: pt.x,
          y: pt.y,
          latSum: sp.lat,
          lonSum: sp.lon,
        });
        continue;
      }

      let matched: ClusterBucket | null = null;
      for (const b of buckets) {
        if (b.items.length === 1 && b.items[0].id === selectedId) continue;
        const dx = pt.x - b.x;
        const dy = pt.y - b.y;
        if (dx * dx + dy * dy <= r2) {
          matched = b;
          break;
        }
      }

      if (matched) {
        const n = matched.items.length;
        matched.x = (matched.x * n + pt.x) / (n + 1);
        matched.y = (matched.y * n + pt.y) / (n + 1);
        matched.latSum += sp.lat;
        matched.lonSum += sp.lon;
        matched.items.push(sp);
      } else {
        buckets.push({
          items: [sp],
          x: pt.x,
          y: pt.y,
          latSum: sp.lat,
          lonSum: sp.lon,
        });
      }
    }

    for (const bucket of buckets) {
      if (bucket.items.length === 1) {
        const sp = bucket.items[0];
        const { wrap, inner } = createSpringElement(sp);
        const marker = new maplibregl.Marker({ element: wrap, anchor: "center" })
          .setLngLat(toMapCoords({ lat: sp.lat, lon: sp.lon }))
          .addTo(mapInstance);
        activeMarkers.push({ id: sp.id, marker, inner });
      } else {
        const avgLat = bucket.latSum / bucket.items.length;
        const avgLon = bucket.lonSum / bucket.items.length;
        const el = createClusterElement(bucket);
        const marker = new maplibregl.Marker({ element: el, anchor: "center" })
          .setLngLat(toMapCoords({ lat: avgLat, lon: avgLon }))
          .addTo(mapInstance);
        activeMarkers.push({ id: null, marker });
      }
    }
  }

  export function flyToSpring(spring: SpringDto) {
    if (!mapInstance) return;
    mapInstance.flyTo({
      center: toMapCoords({ lat: spring.lat, lon: spring.lon }),
      zoom: Math.max(mapInstance.getZoom(), 13.5),
      duration: 600,
    });
  }

  export function fitAllSprings(list: SpringDto[] = springs, maxZoom = 13.5) {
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
      maxZoom,
      duration: 650,
    });
  }

  // Перерисовка маркеров при изменении списка родников или выбранного ID
  $effect(() => {
    void springs;
    void selectedId;
    if (mapInstance) {
      renderMarkers();
    }
  });

  // Реактивное переключение подложки карты
  $effect(() => {
    const nextBasemap = basemap;
    void offlineStyle;
    if (mapInstance && currentBasemap && (currentBasemap !== nextBasemap || nextBasemap === "offline")) {
      currentBasemap = nextBasemap;
      tileErrorCount = 0;
      mapStatus = nextBasemap === "offline" || isOnline ? "loading" : "offline";
      mapInstance.setStyle(resolveActiveStyle(nextBasemap));
    }
  });

  // Реактивное обновление трека GPX/KML и автозум на него
  $effect(() => {
    const currentTrack = track;
    if (mapInstance) {
      syncOverlayLayers();
      if (currentTrack && currentTrack.points.length >= 2) {
        const bounds = new maplibregl.LngLatBounds();
        for (const pt of currentTrack.points) bounds.extend(pt);
        mapInstance.fitBounds(bounds, {
          padding: { top: 96, bottom: 64, left: uiStore.sidebarOpen ? 380 : 60, right: 60 },
          maxZoom: 15,
          duration: 650,
        });
      }
    }
  });

  // Сброс и синхронизация линейки расстояний
  $effect(() => {
    void rulerPoints;
    if (!rulerActive && rulerPoints.length > 0) {
      rulerPoints = [];
    }
    if (mapInstance) {
      syncOverlayLayers();
    }
  });

  // Перетаскиваемый маркер при создании/редактировании родника
  $effect(() => {
    const coords = adminStore.draftCoords;
    const active = adminStore.formOpen && coords !== null;
    if (!mapInstance) return;

    if (!active) {
      if (draftMarker) {
        draftMarker.remove();
        draftMarker = null;
      }
      return;
    }

    if (!draftMarker) {
      draftMarker = new maplibregl.Marker({ color: "#f59e0b", draggable: true })
        .setLngLat(toMapCoords(coords!))
        .addTo(mapInstance);
      draftMarker.on("dragend", () => {
        if (!draftMarker) return;
        const pos = draftMarker.getLngLat();
        adminStore.updateDraftCoords(pos.lat, pos.lng);
      });
    } else {
      draftMarker.setLngLat(toMapCoords(coords!));
    }
  });

  // Курсор-прицел в режиме выбора точки на карте или линейки
  $effect(() => {
    if (!mapInstance) return;
    const canvas = mapInstance.getCanvas();
    canvas.style.cursor = adminStore.pickingLocation || rulerActive ? "crosshair" : "";
  });

  onMount(() => {
    registerMapProtocols();
    const saved = loadSavedView();
    currentBasemap = basemap;
    if (!isOnline && basemap !== "offline") {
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
        style: resolveActiveStyle(basemap),
        center: saved.center,
        zoom: saved.zoom,
        attributionControl: false,
      });

      map.addControl(new maplibregl.NavigationControl({ showCompass: true }), "bottom-right");
      map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-right");

      map.on("style.load", () => {
        syncOverlayLayers();
      });

      map.on("load", () => {
        if (isOnline || basemap === "offline") mapStatus = "ready";
        const c = map.getCenter();
        springsStore.mapCenter = { lat: c.lat, lon: c.lng };
        syncOverlayLayers();
        renderMarkers();
      });

      map.on("moveend", () => {
        saveView();
        const c = map.getCenter();
        springsStore.mapCenter = { lat: c.lat, lon: c.lng };
        renderMarkers();
      });

      map.on("zoomend", () => {
        renderMarkers();
      });

      map.on("idle", () => {
        if (isOnline && mapStatus === "loading") {
          mapStatus = "ready";
        }
      });

      map.on("click", (e) => {
        if (adminStore.pickingLocation) {
          adminStore.setPickedLocation(e.lngLat.lat, e.lngLat.lng);
        } else if (rulerActive) {
          rulerPoints = [...rulerPoints, [e.lngLat.lng, e.lngLat.lat]];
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
      renderMarkers();
    } catch (err) {
      console.error("[SpringMap init error]", err);
      mapStatus = "offline";
    }

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      clearMarkers();
      draftMarker?.remove();
      draftMarker = null;
      mapInstance?.remove();
      mapInstance = null;
    };
  });
</script>

<div class="map-wrapper">
  <div class="map-canvas" bind:this={mapContainer}></div>

  {#if rulerActive}
    <div class="ruler-pill" role="status">
      <span class="ruler-title">Линейка:</span>
      <strong>{formatDistance(rulerTotalMeters)}</strong>
      <span class="ruler-hint">({rulerPoints.length} т.)</span>
      <button
        type="button"
        disabled={rulerPoints.length === 0}
        onclick={() => (rulerPoints = rulerPoints.slice(0, -1))}
      >
        Назад
      </button>
      <button
        type="button"
        disabled={rulerPoints.length === 0}
        onclick={() => (rulerPoints = [])}
      >
        Сброс
      </button>
      <button type="button" class="done-btn" onclick={() => onCloseRuler?.()}>
        Готово
      </button>
    </div>
  {/if}

  {#if mapStatus === "loading"}
    <div class="map-loading-pill" role="status">Загрузка карты…</div>
  {/if}

  <div class="legend-box" class:open={legendOpen}>
    <button
      type="button"
      class="legend-toggle"
      onclick={() => (legendOpen = !legendOpen)}
      aria-expanded={legendOpen}
    >
      <span>Легенда</span>
      <span class="chev">{legendOpen ? "▾" : "▴"}</span>
    </button>
    {#if legendOpen}
      <ul class="legend-list">
        <li><span class="leg-dot good"></span> Хорошее состояние</li>
        <li><span class="leg-dot warn"></span> Удовлетв. / внимание</li>
        <li><span class="leg-dot danger"></span> Угроза / плохое</li>
        <li><span class="leg-dot cluster"></span> Кластер родников</li>
      </ul>
    {/if}
  </div>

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

  .ruler-pill {
    position: absolute;
    top: calc(var(--header-h) + 22px);
    left: 50%;
    transform: translateX(-50%);
    padding: 8px 14px;
    border-radius: var(--radius-pill);
    background: var(--surface-solid);
    border: 1px solid var(--border-strong);
    box-shadow: var(--shadow-lg);
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    z-index: 34;
  }

  .ruler-title {
    color: var(--text-muted);
    font-weight: 600;
  }

  .ruler-hint {
    font-size: 11.5px;
    color: var(--text-muted);
  }

  .ruler-pill button {
    border: 1px solid var(--border-strong);
    background: var(--surface-muted);
    color: var(--text);
    font-size: 11.5px;
    font-weight: 600;
    padding: 3px 9px;
    border-radius: var(--radius-pill);
    cursor: pointer;
  }

  .ruler-pill button:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .ruler-pill button.done-btn {
    background: var(--accent);
    border-color: var(--accent);
    color: #ffffff;
  }

  .legend-box {
    position: absolute;
    right: 54px;
    bottom: 12px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-sm);
    backdrop-filter: blur(10px);
    z-index: 14;
    overflow: hidden;
    font-size: 12px;
  }

  .legend-toggle {
    width: 100%;
    border: none;
    background: transparent;
    color: var(--text-secondary);
    font-weight: 600;
    font-size: 11.5px;
    padding: 5px 10px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    cursor: pointer;
  }

  .legend-list {
    list-style: none;
    margin: 0;
    padding: 4px 10px 8px;
    border-top: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 5px;
    color: var(--text-secondary);
    white-space: nowrap;
  }

  .legend-list li {
    display: flex;
    align-items: center;
    gap: 7px;
  }

  .leg-dot {
    width: 11px;
    height: 11px;
    border-radius: 50%;
    flex-shrink: 0;
    background: var(--accent);
    border: 2px solid #ffffff;
  }

  .leg-dot.good {
    box-shadow: 0 0 0 2px var(--status-good);
  }
  .leg-dot.warn {
    box-shadow: 0 0 0 2px var(--status-warn);
  }
  .leg-dot.danger {
    box-shadow: 0 0 0 2px var(--status-danger);
  }
  .leg-dot.cluster {
    background: linear-gradient(135deg, var(--accent), var(--accent-bright));
    box-shadow: 0 0 0 1px var(--accent);
  }
</style>
