<script lang="ts">
  import { onMount } from "svelte";
  import { convertFileSrc, invoke } from "@tauri-apps/api/core";
  import * as maplibregl from "maplibre-gl";
  import "maplibre-gl/dist/maplibre-gl.css";
  import { BIRSK_CENTER, DEFAULT_ZOOM, toMapCoords } from "../map/coords";
  import { BASEMAPS, getBasemapStyle, type BasemapId } from "../map/styles";
  import { getSpring, getSprings, type SpringDto } from "../stores/api";
  import "../styles/app.css";

  let mapContainer: HTMLDivElement;
  let mapInstance: maplibregl.Map | null = null;
  let activeBasemap: BasemapId = $state("osm");
  let status: "loading" | "ready" | "error" = $state("loading");
  let errorMessage = $state("");
  let springs: SpringDto[] = $state([]);
  let selectedId = $state<string | null>(null);
  let lastClickInfo = $state("");

  function switchBasemap(id: BasemapId) {
    if (activeBasemap === id || !mapInstance) return;
    activeBasemap = id;
    status = "loading";
    errorMessage = "";
    mapInstance.setStyle(getBasemapStyle(id));
  }

  onMount(() => {
    const markers: { id: string; marker: maplibregl.Marker; inner: HTMLDivElement }[] = [];

    async function init() {
      let fallbackPhotoUrl = "";
      try {
        const photoPath = await invoke<string>("get_test_photo_path");
        fallbackPhotoUrl = convertFileSrc(photoPath);
      } catch (err) {
        console.warn("Не удалось получить путь к test.jpg через Tauri:", err);
      }

      try {
        springs = await getSprings();
      } catch (err) {
        console.warn("Не удалось загрузить родники из SQLite (возможно, открыто вне Tauri):", err);
        springs = [];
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
              "Не удалось загрузить тайлы карты. Проверьте подключение к интернету или переключите слой.";
          }
        });

        const points: SpringDto[] =
          springs.length > 0
            ? springs
            : [
                {
                  id: "demo",
                  name: "Тестовый родник (Бирск)",
                  alt_names: "",
                  lat: BIRSK_CENTER.lat,
                  lon: BIRSK_CENTER.lon,
                  district: "Бирский район",
                  nearest_settlement: "г. Бирск",
                  spring_type: "",
                  description: "",
                  captage: "",
                  sanitary_state: "хорошее",
                  usage: "",
                  seasonality: "",
                  threats: "",
                  source: "",
                  survey_date: null,
                  tags: "",
                  cover_photo_id: null,
                  cover_photo_file: null,
                  measurements_count: 0,
                  created_at: "",
                  updated_at: "",
                  revision: 1,
                  deleted_at: null,
                },
              ];

        for (const sp of points) {
          const wrap = document.createElement("div");
          wrap.className = "spring-marker-wrap";
          wrap.title = `${sp.name} (${sp.district || "РБ"})`;

          const inner = document.createElement("div");
          inner.className = "spring-marker";
          if (fallbackPhotoUrl) {
            inner.style.backgroundImage = `url("${fallbackPhotoUrl}")`;
          }
          wrap.appendChild(inner);

          wrap.addEventListener("click", async (ev) => {
            ev.stopPropagation();
            selectedId = sp.id;
            for (const m of markers) {
              m.inner.classList.toggle("selected", m.id === selectedId);
            }
            try {
              const full = sp.id !== "demo" ? await getSpring(sp.id) : null;
              const mCount = full ? full.measurements.length : sp.measurements_count;
              lastClickInfo = `${sp.name} · ${sp.district} · замеров: ${mCount}`;
              console.log("spring clicked", full ?? sp);
            } catch {
              lastClickInfo = `${sp.name} (${sp.lat.toFixed(4)}, ${sp.lon.toFixed(4)})`;
            }
          });

          const marker = new maplibregl.Marker({ element: wrap, anchor: "center" })
            .setLngLat(toMapCoords({ lat: sp.lat, lon: sp.lon }))
            .addTo(map);

          markers.push({ id: sp.id, marker, inner });
        }

        mapInstance = map;
      } catch (err) {
        status = "error";
        errorMessage = err instanceof Error ? err.message : String(err);
        console.error("[Map Init]", err);
      }
    }

    init();

    return () => {
      for (const m of markers) m.marker.remove();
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
      <span class="tag">Этап 1 · БД SQLite ({springs.length} родников)</span>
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
