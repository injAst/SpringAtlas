<script lang="ts">
  import { open, save } from "@tauri-apps/plugin-dialog";
  import { clearTileCache, getTileCacheCount } from "../map/offline";
  import {
    exportGpx,
    parseTrackFile,
    type OfflineMapDto,
    type TrackGeoDto,
  } from "../stores/api";
  import { springsStore } from "../stores/springs.svelte";
  import { uiStore } from "../stores/ui.svelte";

  interface Props {
    openModal: boolean;
    activeOfflineFile?: string | null;
    onClose: () => void;
    onActivateOfflineMap?: (map: OfflineMapDto, assetUrl: string) => void;
    onLoadTrack: (track: TrackGeoDto) => void;
  }

  let { openModal, onClose, onLoadTrack }: Props = $props();

  let cachedTiles = $state(0);
  let busy = $state(false);

  async function refresh() {
    cachedTiles = await getTileCacheCount();
  }

  $effect(() => {
    if (openModal) {
      refresh();
    }
  });

  async function handleClearCache() {
    await clearTileCache();
    cachedTiles = 0;
    uiStore.pushToast("Локальный кэш тайлов очищен", "info");
  }

  async function handleExportGpx() {
    const dateTag = new Date().toISOString().slice(0, 10);
    const outPath = await save({
      title: "Экспорт родников в GPX (для OsmAnd / Garmin)",
      defaultPath: `spring-atlas-${dateTag}.gpx`,
      filters: [{ name: "GPX маршрут / точки", extensions: ["gpx"] }],
    });
    if (!outPath) return;

    busy = true;
    try {
      const ids = springsStore.hasActiveFilters
        ? springsStore.springs.map((s) => s.id)
        : undefined;
      const count = await exportGpx(outPath, ids);
      uiStore.pushToast(`Экспортировано в GPX: ${count} родников`, "success");
    } catch (err) {
      uiStore.pushToast(`Ошибка экспорта GPX: ${err}`, "error");
    } finally {
      busy = false;
    }
  }

  async function handleOpenTrack() {
    const picked = await open({
      multiple: false,
      title: "Выберите трек подхода / подъезда (GPX или KML)",
      filters: [{ name: "Треки GPX / KML", extensions: ["gpx", "kml"] }],
    });
    if (!picked || Array.isArray(picked)) return;

    busy = true;
    try {
      const track = await parseTrackFile(picked);
      onLoadTrack(track);
      uiStore.pushToast(
        `Трек «${track.name}» загружен (${track.distance_km.toFixed(2)} км)`,
        "success"
      );
      onClose();
    } catch (err) {
      uiStore.pushToast(`Ошибка чтения трека: ${err}`, "error");
    } finally {
      busy = false;
    }
  }
</script>

{#if openModal}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="modal-backdrop"
    role="dialog"
    aria-modal="true"
    aria-label="Офлайн-карты и полевая навигация GPX/KML"
    tabindex="-1"
    onclick={onClose}
  >
    <div class="modal-card" role="presentation" onclick={(e) => e.stopPropagation()}>
      <header class="modal-head">
        <h3>Офлайн-карты и навигация (GPX / KML)</h3>
        <button type="button" class="close-btn" aria-label="Закрыть" onclick={onClose}>×</button>
      </header>

      <div class="modal-body">
        <section class="section">
          <div class="section-head">
            <div>
              <h4>Автоматический кэш тайлов</h4>
              <p class="sub">
                Все просмотренные участки карт <strong>Схема OSM</strong>, <strong>Топо</strong> и <strong>Спутник</strong> кэшируются локально и открываются без интернета.
              </p>
            </div>
            <button
              type="button"
              class="btn-secondary"
              disabled={cachedTiles === 0}
              onclick={handleClearCache}
            >
              Очистить ({cachedTiles})
            </button>
          </div>
        </section>

        <section class="section">
          <h4>Полевая навигация GPX / KML</h4>
          <p class="sub">
            Выгрузите родники в <code>.gpx</code> для смартфона (OsmAnd, Organic Maps, Garmin) или откройте записанный трек подъезда поверх карты.
          </p>
          <div class="btn-row">
            <button type="button" class="btn-primary" onclick={handleExportGpx} disabled={busy}>
              Экспорт в GPX ({springsStore.springs.length})
            </button>
            <button type="button" class="btn-secondary" onclick={handleOpenTrack} disabled={busy}>
              Открыть трек GPX / KML…
            </button>
          </div>
        </section>
      </div>
    </div>
  </div>
{/if}

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(15, 23, 42, 0.56);
    backdrop-filter: blur(4px);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 72;
    padding: 16px;
  }

  .modal-card {
    width: 100%;
    max-width: 580px;
    max-height: 86vh;
    background: var(--surface-solid);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-lg);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .modal-head {
    flex-shrink: 0;
    padding: 14px 18px;
    border-bottom: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .modal-head h3 {
    margin: 0;
    font-size: 16px;
    font-weight: 700;
  }

  .close-btn {
    border: none;
    background: transparent;
    font-size: 22px;
    cursor: pointer;
    color: var(--text-muted);
  }

  .modal-body {
    flex: 1 1 auto;
    min-height: 0;
    padding: 16px 18px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .section {
    padding: 13px 14px;
    border-radius: var(--radius-md);
    background: var(--surface-muted);
    border: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .section-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .section h4 {
    margin: 0 0 3px;
    font-size: 14px;
    font-weight: 700;
  }

  .sub {
    margin: 0;
    font-size: 12.5px;
    color: var(--text-muted);
    line-height: 1.45;
  }

  .btn-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .btn-primary,
  .btn-secondary {
    border-radius: var(--radius-sm);
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }

  .btn-primary {
    border: 1px solid transparent;
    background: var(--accent);
    color: #ffffff;
    font-size: 12.5px;
    padding: 7px 13px;
  }

  .btn-primary:hover {
    background: var(--accent-hover);
  }

  .btn-secondary {
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    color: var(--text);
    font-size: 12.5px;
    padding: 7px 13px;
  }
</style>
