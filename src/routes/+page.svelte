<script lang="ts">
  import { onMount } from "svelte";
  import { convertFileSrc, invoke } from "@tauri-apps/api/core";
  import * as maplibregl from "maplibre-gl";
  import "maplibre-gl/dist/maplibre-gl.css";
  import { BIRSK_CENTER, DEFAULT_ZOOM, toMapCoords } from "../map/coords";
  import { BASEMAPS, getBasemapStyle, type BasemapId } from "../map/styles";
  import "../styles/app.css";

  let mapContainer: HTMLDivElement;
  let mapInstance: maplibregl.Map | null = null;
  let activeBasemap: BasemapId = $state("osm");
  let status: "loading" | "ready" | "error" = $state("loading");
  let errorMessage = $state("");
  let selected = $state(false);
  let lastClickInfo = $state("");

  function switchBasemap(id: BasemapId) {
    if (activeBasemap === id || !mapInstance) return;
    activeBasemap = id;
    status = "loading";
    errorMessage = "";
    mapInstance.setStyle(getBasemapStyle(id));
  }

  onMount(() => {
    let marker: maplibregl.Marker | null = null;
    let markerInner: HTMLDivElement | null = null;

    async function init() {
      let testPhotoUrl = "";
      try {
        const photoPath = await invoke<string>("get_test_photo_path");
        testPhotoUrl = convertFileSrc(photoPath);
      } catch (err) {
        console.warn("Не удалось получить путь к test.jpg через Tauri:", err);
      }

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
          status = "ready";
          errorMessage = "";
        });

        map.on("idle", () => {
          if (status === "loading") {
            status = "ready";
            errorMessage = "";
          }
        });

        map.on("error", (e) => {
          console.error("[MapLibre error]", e?.error ?? e);
          if (status === "loading") {
            status = "error";
            errorMessage =
              "Не удалось загрузить тайлы карты. Проверьте подключение к интернету или переключите слой (OSM / Спутник).";
          }
        });

        // Круглый HTML-маркер с локальным фото
        const wrap = document.createElement("div");
        wrap.className = "spring-marker-wrap";
        wrap.title = "Тестовый родник (Бирск)";

        markerInner = document.createElement("div");
        markerInner.className = "spring-marker";
        if (testPhotoUrl) {
          markerInner.style.backgroundImage = `url("${testPhotoUrl}")`;
        }
        wrap.appendChild(markerInner);

        wrap.addEventListener("click", (ev) => {
          ev.stopPropagation();
          selected = !selected;
          markerInner?.classList.toggle("selected", selected);
          const payload = {
            name: "Тестовый родник (Бирск)",
            lat: BIRSK_CENTER.lat,
            lon: BIRSK_CENTER.lon,
            selected,
          };
          console.log("spring clicked", payload);
          lastClickInfo = `Клик по маркеру: ${payload.name} (${payload.lat}, ${payload.lon})`;
        });

        marker = new maplibregl.Marker({ element: wrap, anchor: "center" })
          .setLngLat(toMapCoords(BIRSK_CENTER))
          .addTo(map);

        mapInstance = map;
      } catch (err) {
        status = "error";
        errorMessage = err instanceof Error ? err.message : String(err);
        console.error("[Stage 0 Map Spike]", err);
      }
    }

    init();

    return () => {
      marker?.remove();
      mapInstance?.remove();
      mapInstance = null;
    };
  });
</script>

<main class="stage0-root">
  <div class="map-canvas" bind:this={mapContainer}></div>

  <header class="hud-bar">
    <div class="brand">
      <span class="brand-dot"></span>
      <strong>SpringAtlas</strong>
      <span class="tag">Этап 0 · MapLibre + OSM</span>
    </div>

    <div class="hud-right">
      {#if lastClickInfo}
        <div class="click-pill">{lastClickInfo}</div>
      {/if}

      <div class="basemap-switcher" role="group" aria-label="Слой карты">
        {#each BASEMAPS as bm}
          <button
            type="button"
            class:active={activeBasemap === bm.id}
            onclick={() => switchBasemap(bm.id)}
          >
            {bm.label}
          </button>
        {/each}
      </div>
    </div>
  </header>

  {#if status === "error"}
    <div class="overlay-card">
      <p class="overlay-title">Карта недоступна</p>
      <p class="overlay-sub">{errorMessage}</p>
    </div>
  {/if}
</main>

<style>
  .stage0-root {
    position: relative;
    width: 100vw;
    height: 100vh;
    overflow: hidden;
  }

  .map-canvas {
    width: 100%;
    height: 100%;
  }

  .hud-bar {
    position: absolute;
    top: 14px;
    left: 14px;
    right: 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    pointer-events: none;
    z-index: 10;
  }

  .hud-right {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .brand,
  .click-pill,
  .basemap-switcher {
    pointer-events: auto;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 8px 14px;
    border-radius: 12px;
    background: var(--surface);
    border: 1px solid var(--border);
    box-shadow: var(--shadow);
    backdrop-filter: blur(8px);
    font-size: 14px;
  }

  .brand-dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--accent-bright);
  }

  .tag {
    color: var(--text-muted);
    font-size: 12px;
    padding-left: 6px;
    border-left: 1px solid var(--border);
  }

  .click-pill {
    color: var(--accent);
    font-weight: 500;
  }

  .basemap-switcher {
    padding: 4px;
    gap: 4px;
  }

  .basemap-switcher button {
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-size: 13px;
    font-weight: 500;
    padding: 5px 10px;
    border-radius: 8px;
    cursor: pointer;
    transition: background 0.15s ease, color 0.15s ease;
  }

  .basemap-switcher button:hover {
    background: rgba(14, 116, 144, 0.08);
    color: var(--text);
  }

  .basemap-switcher button.active {
    background: var(--accent);
    color: #ffffff;
  }

  .overlay-card {
    position: absolute;
    bottom: 24px;
    left: 50%;
    transform: translateX(-50%);
    max-width: 460px;
    width: calc(100% - 32px);
    padding: 16px 20px;
    border-radius: 14px;
    background: var(--surface);
    border: 1px solid var(--border);
    box-shadow: var(--shadow);
    text-align: center;
    z-index: 20;
  }

  .overlay-title {
    margin: 0 0 6px;
    font-size: 15px;
    font-weight: 600;
  }

  .overlay-sub {
    margin: 0;
    font-size: 13px;
    line-height: 1.45;
    color: var(--text-muted);
  }
</style>
