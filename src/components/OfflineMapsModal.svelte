<script lang="ts">
  import { convertFileSrc } from "@tauri-apps/api/core";
  import { open, save } from "@tauri-apps/plugin-dialog";
  import { clearTileCache, getTileCacheCount } from "../map/offline";
  import {
    exportGpx,
    importOfflineMap,
    listOfflineMaps,
    parseTrackFile,
    removeOfflineMap,
    type OfflineMapDto,
    type TrackGeoDto,
  } from "../stores/api";
  import { springsStore } from "../stores/springs.svelte";
  import { uiStore } from "../stores/ui.svelte";

  interface Props {
    openModal: boolean;
    activeOfflineFile: string | null;
    onClose: () => void;
    onActivateOfflineMap: (map: OfflineMapDto, assetUrl: string) => void;
    onLoadTrack: (track: TrackGeoDto) => void;
  }

  let { openModal, activeOfflineFile, onClose, onActivateOfflineMap, onLoadTrack }: Props =
    $props();

  let offlineMaps = $state<OfflineMapDto[]>([]);
  let cachedTiles = $state(0);
  let busy = $state(false);

  async function refresh() {
    try {
      offlineMaps = await listOfflineMaps();
    } catch {
      offlineMaps = [];
    }
    cachedTiles = await getTileCacheCount();
  }

  $effect(() => {
    if (openModal) {
      refresh();
    }
  });

  function formatSize(bytes: number): string {
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
  }

  async function handleImportPmtiles() {
    const picked = await open({
      multiple: false,
      title: "Выберите файл офлайн-карты (.pmtiles)",
      filters: [{ name: "PMTiles офлайн-карта", extensions: ["pmtiles"] }],
    });
    if (!picked || Array.isArray(picked)) return;

    busy = true;
    try {
      const added = await importOfflineMap(picked);
      await refresh();
      onActivateOfflineMap(added, convertFileSrc(added.path));
      uiStore.pushToast(`Офлайн-карта «${added.name}» подключена`, "success");
    } catch (err) {
      uiStore.pushToast(`Ошибка импорта .pmtiles: ${err}`, "error");
    } finally {
      busy = false;
    }
  }

  async function handleRemoveMap(fileName: string) {
    try {
      await removeOfflineMap(fileName);
      await refresh();
      uiStore.pushToast("Офлайн-карта удалена", "info");
    } catch (err) {
      uiStore.pushToast(`Ошибка удаления карты: ${err}`, "error");
    }
  }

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
              <h4>Офлайн-подложки (.pmtiles)</h4>
              <p class="sub">
                Положите файл региона <code>.pmtiles</code> (например, Башкортостан) — карта будет работать в лесу при 0 % связи.
              </p>
            </div>
            <button type="button" class="btn-primary" onclick={handleImportPmtiles} disabled={busy}>
              + Добавить .pmtiles
            </button>
          </div>

          {#if offlineMaps.length === 0}
            <p class="muted">Офлайн-файлы `.pmtiles` ещё не добавлены.</p>
          {:else}
            <div class="map-list">
              {#each offlineMaps as m (m.file_name)}
                <div class="map-row" class:active={activeOfflineFile === m.file_name}>
                  <div class="map-info">
                    <strong>{m.name}</strong>
                    <span>{m.file_name} · {formatSize(m.bytes)}</span>
                  </div>
                  <div class="map-actions">
                    <button
                      type="button"
                      class="btn-sm"
                      onclick={() => {
                        onActivateOfflineMap(m, convertFileSrc(m.path));
                        onClose();
                      }}
                    >
                      {activeOfflineFile === m.file_name ? "Активна ✓" : "Включить"}
                    </button>
                    <button
                      type="button"
                      class="btn-sm danger"
                      onclick={() => handleRemoveMap(m.file_name)}
                    >
                      Удалить
                    </button>
                  </div>
                </div>
              {/each}
            </div>
          {/if}
        </section>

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

  .muted {
    margin: 0;
    font-size: 12.5px;
    color: var(--text-muted);
  }

  .map-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .map-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    background: var(--surface-solid);
    border: 1px solid var(--border);
  }

  .map-row.active {
    border-color: var(--accent);
    background: var(--accent-soft);
  }

  .map-info {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .map-info strong {
    font-size: 13px;
  }

  .map-info span {
    font-size: 11.5px;
    color: var(--text-muted);
  }

  .map-actions,
  .btn-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .btn-primary,
  .btn-secondary,
  .btn-sm {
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

  .btn-sm {
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    color: var(--text);
    font-size: 11.5px;
    padding: 4px 9px;
  }

  .btn-sm.danger {
    color: var(--status-danger);
    border-color: rgba(220, 38, 38, 0.35);
  }
</style>
