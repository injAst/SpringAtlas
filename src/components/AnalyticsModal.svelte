<script lang="ts">
  import { save } from "@tauri-apps/plugin-dialog";
  import { exportCsv, getAnalytics, type AnalyticsDto } from "../stores/api";
  import { springsStore } from "../stores/springs.svelte";
  import { uiStore } from "../stores/ui.svelte";

  interface Props {
    openModal: boolean;
    onClose: () => void;
  }

  let { openModal, onClose }: Props = $props();

  let data = $state<AnalyticsDto | null>(null);
  let loading = $state(false);

  async function load() {
    loading = true;
    try {
      data = await getAnalytics();
    } catch (err) {
      uiStore.pushToast(`Ошибка загрузки аналитики: ${err}`, "error");
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    if (openModal) {
      load();
    }
  });

  function maxCount(items: { count: number }[]): number {
    return Math.max(1, ...items.map((i) => i.count));
  }

  function applyFilterAndClose(kind: "district" | "sanitary" | "captage", label: string) {
    if (!label || label === "Не указано") return;
    springsStore.resetFilters();
    if (kind === "district") springsStore.district = label;
    if (kind === "sanitary") springsStore.sanitaryState = label;
    if (kind === "captage") springsStore.captage = label;
    springsStore.loadSprings();
    uiStore.sidebarOpen = true;
    onClose();
    uiStore.pushToast(`Применён фильтр: ${label}`, "info");
  }

  async function handleExportCsv() {
    const dateTag = new Date().toISOString().slice(0, 10);
    const outPath = await save({
      title: "Экспорт сводного каталога в CSV",
      defaultPath: `spring-atlas-report-${dateTag}.csv`,
      filters: [{ name: "CSV таблица", extensions: ["csv"] }],
    });
    if (!outPath) return;
    try {
      const n = await exportCsv(outPath);
      uiStore.pushToast(`Сводка экспортирована в CSV (${n} родников)`, "success");
    } catch (err) {
      uiStore.pushToast(`Ошибка экспорта: ${err}`, "error");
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
    aria-label="Сводная аналитика каталога родников"
    tabindex="-1"
    onclick={onClose}
  >
    <div class="modal-card" role="presentation" onclick={(e) => e.stopPropagation()}>
      <header class="modal-head">
        <h3>Сводная аналитика каталога</h3>
        <button type="button" class="close-btn" aria-label="Закрыть" onclick={onClose}>×</button>
      </header>

      <div class="modal-body">
        {#if loading || !data}
          <p class="muted">Подсчёт статистики…</p>
        {:else}
          <div class="kpi-grid">
            <div class="kpi-card">
              <span class="kpi-val">{data.total_springs}</span>
              <span class="kpi-lbl">Активных родников</span>
            </div>
            <div class="kpi-card">
              <span class="kpi-val">{data.total_measurements}</span>
              <span class="kpi-lbl">Гидрозамеров</span>
            </div>
            <div class="kpi-card">
              <span class="kpi-val">{data.total_photos}</span>
              <span class="kpi-lbl">Фотографий</span>
            </div>
            <div class="kpi-card" class:danger={data.pdk_violations > 0}>
              <span class="kpi-val">{data.pdk_violations}</span>
              <span class="kpi-lbl">Превышений ПДК</span>
            </div>
          </div>

          <div class="charts-grid">
            <section class="chart-box">
              <h4>По районам <span class="hint">клик для фильтра</span></h4>
              {#each data.by_district as row (row.label)}
                <button
                  type="button"
                  class="bar-row clickable"
                  disabled={row.label === "Не указано"}
                  onclick={() => applyFilterAndClose("district", row.label)}
                >
                  <div class="bar-meta">
                    <span>{row.label}</span>
                    <strong>{row.count}</strong>
                  </div>
                  <div class="bar-track">
                    <div
                      class="bar-fill"
                      style:width={`${(row.count / maxCount(data.by_district)) * 100}%`}
                    ></div>
                  </div>
                </button>
              {/each}
            </section>

            <section class="chart-box">
              <h4>Санитарное состояние <span class="hint">клик для фильтра</span></h4>
              {#each data.by_sanitary_state as row (row.label)}
                <button
                  type="button"
                  class="bar-row clickable"
                  disabled={row.label === "Не указано"}
                  onclick={() => applyFilterAndClose("sanitary", row.label)}
                >
                  <div class="bar-meta">
                    <span>{row.label}</span>
                    <strong>{row.count}</strong>
                  </div>
                  <div class="bar-track">
                    <div
                      class="bar-fill accent-2"
                      style:width={`${(row.count / maxCount(data.by_sanitary_state)) * 100}%`}
                    ></div>
                  </div>
                </button>
              {/each}
            </section>

            <section class="chart-box">
              <h4>Обустройство (каптаж) <span class="hint">клик для фильтра</span></h4>
              {#each data.by_captage as row (row.label)}
                <button
                  type="button"
                  class="bar-row clickable"
                  disabled={row.label === "Не указано"}
                  onclick={() => applyFilterAndClose("captage", row.label)}
                >
                  <div class="bar-meta">
                    <span>{row.label}</span>
                    <strong>{row.count}</strong>
                  </div>
                  <div class="bar-track">
                    <div
                      class="bar-fill"
                      style:width={`${(row.count / maxCount(data.by_captage)) * 100}%`}
                    ></div>
                  </div>
                </button>
              {/each}
            </section>

            <section class="chart-box">
              <h4>Сезонность</h4>
              {#each data.by_seasonality as row (row.label)}
                <div class="bar-row">
                  <div class="bar-meta">
                    <span>{row.label}</span>
                    <strong>{row.count}</strong>
                  </div>
                  <div class="bar-track">
                    <div
                      class="bar-fill accent-2"
                      style:width={`${(row.count / maxCount(data.by_seasonality)) * 100}%`}
                    ></div>
                  </div>
                </div>
              {/each}
            </section>
          </div>
        {/if}
      </div>

      <footer class="modal-foot">
        <button type="button" class="btn-secondary" onclick={handleExportCsv}>
          Экспорт отчёта в CSV
        </button>
        <button type="button" class="btn-primary" onclick={onClose}>Закрыть</button>
      </footer>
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
    z-index: 74;
    padding: 16px;
  }

  .modal-card {
    width: 100%;
    max-width: 720px;
    max-height: 88vh;
    background: var(--surface-solid);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-lg);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .modal-head {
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
    padding: 16px 18px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .muted {
    margin: 0;
    font-size: 13px;
    color: var(--text-muted);
  }

  .kpi-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 10px;
  }

  .kpi-card {
    padding: 12px;
    border-radius: var(--radius-md);
    background: var(--surface-muted);
    border: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    text-align: center;
  }

  .kpi-card.danger {
    background: var(--status-danger-bg);
    border-color: rgba(220, 38, 38, 0.3);
  }

  .kpi-card.danger .kpi-val {
    color: var(--status-danger);
  }

  .kpi-val {
    font-size: 22px;
    font-weight: 700;
    color: var(--accent);
    line-height: 1.1;
  }

  .kpi-lbl {
    font-size: 11.5px;
    color: var(--text-muted);
    font-weight: 600;
  }

  .charts-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }

  .chart-box {
    padding: 12px 14px;
    border-radius: var(--radius-md);
    background: var(--surface-muted);
    border: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .chart-box h4 {
    margin: 0 0 2px;
    font-size: 13px;
    font-weight: 700;
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
  }

  .chart-box .hint {
    font-size: 10.5px;
    font-weight: 500;
    color: var(--text-muted);
  }

  .bar-row {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .bar-row.clickable {
    width: 100%;
    border: none;
    background: transparent;
    padding: 4px 6px;
    margin: -4px -6px;
    border-radius: var(--radius-sm);
    cursor: pointer;
    text-align: left;
    transition: background 0.12s ease;
  }

  .bar-row.clickable:hover:not(:disabled) {
    background: var(--accent-soft);
  }

  .bar-row.clickable:disabled {
    cursor: default;
  }

  .bar-meta {
    display: flex;
    justify-content: space-between;
    font-size: 12px;
    color: var(--text-secondary);
  }

  .bar-track {
    height: 7px;
    border-radius: 999px;
    background: var(--border);
    overflow: hidden;
  }

  .bar-fill {
    height: 100%;
    border-radius: 999px;
    background: var(--accent);
  }

  .bar-fill.accent-2 {
    background: var(--accent-bright);
  }

  .modal-foot {
    padding: 12px 18px;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  .btn-primary,
  .btn-secondary {
    padding: 8px 14px;
    border-radius: var(--radius-sm);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }

  .btn-secondary {
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    color: var(--text);
  }

  .btn-primary {
    border: none;
    background: var(--accent);
    color: #ffffff;
  }
</style>
