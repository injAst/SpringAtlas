<script lang="ts">
  import { onMount } from "svelte";
  import * as maplibregl from "maplibre-gl";
  import "maplibre-gl/dist/maplibre-gl.css";

  import Gallery from "../components/Gallery.svelte";
  import Sidebar from "../components/Sidebar.svelte";
  import SpringCard from "../components/SpringCard.svelte";
  import Toast from "../components/Toast.svelte";
  import { BIRSK_CENTER, DEFAULT_ZOOM, toMapCoords } from "../map/coords";
  import { BASEMAPS, getBasemapStyle, type BasemapId } from "../map/styles";
  import type { SpringDto } from "../stores/api";
  import { getSanitaryTone, springsStore } from "../stores/springs.svelte";
  import { uiStore } from "../stores/ui.svelte";
  import "../styles/app.css";

  let mapContainer: HTMLDivElement;
  let mapInstance: maplibregl.Map | null = null;
  let activeBasemap: BasemapId = $state("osm");
  let mapStatus: "loading" | "ready" | "error" = $state("loading");
  let mapErrorMessage = $state("");

  const markerMap = new Map<string, { marker: maplibregl.Marker; inner: HTMLDivElement }>();

  const DROPLET_SVG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.5C12 2.5 5 10.2 5 14.8a7 7 0 0 0 14 0C19 10.2 12 2.5 12 2.5z"/></svg>`;

  function switchBasemap(id: BasemapId) {
    if (activeBasemap === id || !mapInstance) return;
    activeBasemap = id;
    mapStatus = "loading";
    mapErrorMessage = "";
    mapInstance.setStyle(getBasemapStyle(id));
  }

  function syncMarkers(list: SpringDto[]) {
    if (!mapInstance) return;

    for (const { marker } of markerMap.values()) {
      marker.remove();
    }
    markerMap.clear();

    for (const sp of list) {
      const wrap = document.createElement("div");
      wrap.className = "spring-marker-wrap";
      wrap.title = `${sp.name}${sp.district ? ` · ${sp.district}` : ""}`;

      const tone = getSanitaryTone(sp.sanitary_state);
      const inner = document.createElement("div");
      inner.className = `spring-marker status-${tone}`;
      if (springsStore.selectedId === sp.id) {
        inner.classList.add("selected");
      }

      const photoUrl = springsStore.resolvePhotoUrl(sp.cover_photo_file, true);
      if (photoUrl) {
        inner.style.backgroundImage = `url("${photoUrl}")`;
      } else {
        inner.innerHTML = DROPLET_SVG;
      }

      wrap.appendChild(inner);

      wrap.addEventListener("click", (ev) => {
        ev.stopPropagation();
        handleSelectSpring(sp);
      });

      const marker = new maplibregl.Marker({ element: wrap, anchor: "center" })
        .setLngLat(toMapCoords({ lat: sp.lat, lon: sp.lon }))
        .addTo(mapInstance);

      markerMap.set(sp.id, { marker, inner });
    }
  }

  function handleSelectSpring(spring: SpringDto) {
    springsStore.selectSpring(spring.id);
    if (mapInstance) {
      mapInstance.flyTo({
        center: toMapCoords({ lat: spring.lat, lon: spring.lon }),
        zoom: Math.max(mapInstance.getZoom(), 13),
        duration: 600,
      });
    }
  }

  function handleKeydown(e: KeyboardEvent) {
    if (uiStore.lightboxOpen) {
      if (e.key === "Escape") {
        uiStore.closeLightbox();
      } else if (e.key === "ArrowRight") {
        uiStore.nextPhoto();
      } else if (e.key === "ArrowLeft") {
        uiStore.prevPhoto();
      }
      return;
    }

    if (e.key === "Escape" && springsStore.selectedId) {
      springsStore.clearSelection();
    }
  }

  // Реактивная синхронизация маркеров при изменении отфильтрованного списка
  $effect(() => {
    const list = springsStore.springs;
    if (mapInstance) {
      syncMarkers(list);
    }
  });

  // Реактивная подсветка выбранного маркера
  $effect(() => {
    const selectedId = springsStore.selectedId;
    for (const [id, entry] of markerMap.entries()) {
      entry.inner.classList.toggle("selected", id === selectedId);
    }
  });

  onMount(() => {
    springsStore.init();

    try {
      const map = new maplibregl.Map({
        container: mapContainer,
        style: getBasemapStyle(activeBasemap),
        center: toMapCoords(BIRSK_CENTER),
        zoom: DEFAULT_ZOOM,
      });

      map.addControl(new maplibregl.NavigationControl({ showCompass: true }), "bottom-right");
      map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");

      map.on("load", () => {
        mapStatus = "ready";
        mapErrorMessage = "";
        syncMarkers(springsStore.springs);
      });

      map.on("idle", () => {
        if (mapStatus === "loading") {
          mapStatus = "ready";
          mapErrorMessage = "";
        }
      });

      map.on("error", (e) => {
        console.error("[MapLibre error]", e?.error ?? e);
        if (mapStatus === "loading") {
          mapStatus = "error";
          mapErrorMessage =
            "Карта недоступна без интернета. Список родников, поиск и паспорта продолжают работать.";
        }
      });

      mapInstance = map;
    } catch (err) {
      mapStatus = "error";
      mapErrorMessage = err instanceof Error ? err.message : String(err);
    }

    return () => {
      for (const { marker } of markerMap.values()) marker.remove();
      markerMap.clear();
      mapInstance?.remove();
      mapInstance = null;
    };
  });
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="app-shell">
  <div class="map-canvas" bind:this={mapContainer}></div>

  <header class="topbar">
    <div class="topbar-left">
      <button
        type="button"
        class="icon-btn"
        class:active={uiStore.sidebarOpen}
        aria-label={uiStore.sidebarOpen ? "Скрыть список" : "Показать список"}
        title={uiStore.sidebarOpen ? "Скрыть список" : "Показать список"}
        onclick={() => uiStore.toggleSidebar()}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <line x1="3" y1="6" x2="21" y2="6" />
          <line x1="3" y1="12" x2="21" y2="12" />
          <line x1="3" y1="18" x2="21" y2="18" />
        </svg>
      </button>

      <div class="brand">
        <span class="brand-logo" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 2.5C12 2.5 5 10.2 5 14.8a7 7 0 0 0 14 0C19 10.2 12 2.5 12 2.5z" />
          </svg>
        </span>
        <strong>SpringAtlas</strong>
        {#if uiStore.adminMode}
          <span class="admin-badge">Режим редактирования</span>
        {/if}
      </div>
    </div>

    <div class="topbar-right">
      <div class="basemap-switcher" role="group" aria-label="Слой карты">
        {#each BASEMAPS as bm (bm.id)}
          <button
            type="button"
            class:active={activeBasemap === bm.id}
            onclick={() => switchBasemap(bm.id)}
          >
            {bm.label}
          </button>
        {/each}
      </div>

      <button
        type="button"
        class="admin-btn"
        onclick={() =>
          uiStore.pushToast("Вход администратора будет подключён на Этапе 4", "info")}
      >
        Администратор
      </button>
    </div>
  </header>

  {#if uiStore.sidebarOpen}
    <Sidebar onSelectSpring={handleSelectSpring} />
  {/if}

  <SpringCard />

  {#if mapStatus === "error"}
    <div class="offline-banner">
      <strong>Офлайн-режим карты</strong>
      <span>{mapErrorMessage}</span>
    </div>
  {/if}

  <Gallery />
  <Toast />
</div>

<style>
  .app-shell {
    position: relative;
    width: 100vw;
    height: 100vh;
    overflow: hidden;
  }

  .map-canvas {
    width: 100%;
    height: 100%;
  }

  .topbar {
    position: absolute;
    top: 12px;
    left: 14px;
    right: 14px;
    height: var(--header-h);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 0 12px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-md);
    backdrop-filter: blur(12px);
    z-index: 25;
  }

  .topbar-left,
  .topbar-right {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .icon-btn {
    width: 36px;
    height: 36px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface-solid);
    color: var(--text-secondary);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
  }

  .icon-btn:hover,
  .icon-btn.active {
    background: var(--accent-soft);
    border-color: rgba(14, 116, 144, 0.35);
    color: var(--accent);
  }

  .brand {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    font-size: 15px;
  }

  .brand-logo {
    width: 28px;
    height: 28px;
    border-radius: 9px;
    background: linear-gradient(135deg, var(--accent), var(--accent-bright));
    color: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .admin-badge {
    font-size: 11.5px;
    font-weight: 700;
    padding: 3px 9px;
    border-radius: var(--radius-pill);
    background: var(--status-warn-bg);
    color: var(--status-warn);
  }

  .basemap-switcher {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 3px;
    border-radius: var(--radius-md);
    background: var(--surface-muted);
    border: 1px solid var(--border);
  }

  .basemap-switcher button {
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-size: 12.5px;
    font-weight: 600;
    padding: 5px 10px;
    border-radius: 9px;
    cursor: pointer;
    transition: background 0.14s ease, color 0.14s ease;
  }

  .basemap-switcher button:hover {
    color: var(--text);
  }

  .basemap-switcher button.active {
    background: var(--accent);
    color: #ffffff;
  }

  .admin-btn {
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    color: var(--text);
    font-size: 12.5px;
    font-weight: 600;
    padding: 7px 13px;
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition: background 0.14s ease, border-color 0.14s ease;
  }

  .admin-btn:hover {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent);
  }

  .offline-banner {
    position: absolute;
    bottom: 18px;
    left: 50%;
    transform: translateX(-50%);
    padding: 10px 16px;
    border-radius: var(--radius-md);
    background: var(--surface-solid);
    border: 1px solid var(--border-strong);
    box-shadow: var(--shadow-md);
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 12.5px;
    text-align: center;
    z-index: 18;
    max-width: min(460px, calc(100vw - 32px));
  }

  .offline-banner span {
    color: var(--text-muted);
  }
</style>
