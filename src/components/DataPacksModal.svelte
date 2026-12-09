<script lang="ts">
  import { open, save } from "@tauri-apps/plugin-dialog";
  import { adminStore } from "../stores/admin.svelte";
  import {
    applyPack,
    downloadRemotePack,
    exportCsv,
    exportPack,
    importTable,
    previewPack,
    previewTable,
    type PackApplyReportDto,
    type PackPreviewDto,
    type TableImportReportDto,
    type TablePreviewDto,
  } from "../stores/api";
  import { springsStore } from "../stores/springs.svelte";
  import { uiStore } from "../stores/ui.svelte";
  import {
    GITHUB_RELEASES_API,
    markSapxApplied,
    type ReleaseAssetInfo,
  } from "../stores/updater";

  interface Props {
    openModal: boolean;
    autoFetchRemote?: boolean;
    onClose: () => void;
    onRemotePackApplied?: () => void;
  }

  let {
    openModal,
    autoFetchRemote = false,
    onClose,
    onRemotePackApplied,
  }: Props = $props();

  type ModeTab = "import_pack" | "export_pack" | "table_import";
  let activeTab = $state<ModeTab>("import_pack");

  // --- Import .sapx ---
  const REMOTE_PACK_URL_KEY = "springatlas.remotePackUrl";
  let selectedPackPath = $state("");
  let packPreview = $state<PackPreviewDto | null>(null);
  let packApplyReport = $state<PackApplyReportDto | null>(null);
  let packBusy = $state(false);
  let forceApply = $state(false);
  let remoteUrl = $state(GITHUB_RELEASES_API);
  let remoteBusy = $state(false);
  let remoteStatus = $state("");
  let fetchedRemoteAsset = $state<ReleaseAssetInfo | null>(null);

  // --- Export .sapx ---
  let exportMode = $state<"full" | "incremental">("full");
  let exportAuthor = $state("admin@birsk");
  let exportBusy = $state(false);

  // --- Excel / CSV Import ---
  const DB_FIELDS: { key: string; label: string; required?: boolean; aliases: string[] }[] = [
    { key: "name", label: "Название *", required: true, aliases: ["название", "имя", "name", "родник"] },
    { key: "lat", label: "Широта (lat) *", required: true, aliases: ["широта", "lat", "latitude"] },
    { key: "lon", label: "Долгота (lon) *", required: true, aliases: ["долгота", "lon", "lng", "longitude"] },
    { key: "district", label: "Район", aliases: ["район", "district"] },
    { key: "nearest_settlement", label: "Ближайший н.п.", aliases: ["н.п.", "населенный", "населённый", "село", "деревня", "settlement"] },
    { key: "captage", label: "Обустройство (каптаж)", aliases: ["каптаж", "обустройство", "captage"] },
    { key: "sanitary_state", label: "Санитарное состояние", aliases: ["состояние", "статус", "sanitary"] },
    { key: "usage", label: "Использование", aliases: ["использование", "usage"] },
    { key: "seasonality", label: "Сезонность", aliases: ["сезонность", "seasonality"] },
    { key: "spring_type", label: "Тип родника", aliases: ["тип", "type"] },
    { key: "description", label: "Описание", aliases: ["описание", "description", "комментарий"] },
    { key: "threats", label: "Угрозы", aliases: ["угрозы", "threats"] },
    { key: "source", label: "Источник данных", aliases: ["источник", "source"] },
    { key: "survey_date", label: "Дата обследования", aliases: ["дата", "survey_date"] },
    { key: "tags", label: "Теги", aliases: ["теги", "tags"] },
  ];

  let tablePath = $state("");
  let tablePreview = $state<TablePreviewDto | null>(null);
  let mapping = $state<Record<string, string>>({});
  let photosDir = $state("");
  let tableReport = $state<TableImportReportDto | null>(null);
  let tableBusy = $state(false);

  $effect(() => {
    if (openModal) {
      packApplyReport = null;
      tableReport = null;
      remoteStatus = "";
      try {
        const saved = localStorage.getItem(REMOTE_PACK_URL_KEY);
        if (saved) remoteUrl = saved;
      } catch {
        // ignore
      }
      if (autoFetchRemote && !remoteBusy) {
        activeTab = "import_pack";
        handleFetchRemotePack();
      }
    }
  });

  function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} Б`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
  }

  async function pickPackFile() {
    const picked = await open({
      multiple: false,
      title: "Выберите пакет данных SpringAtlas (.sapx)",
      filters: [{ name: "Пакет SpringAtlas", extensions: ["sapx", "zip"] }],
    });
    if (!picked || Array.isArray(picked)) return;
    selectedPackPath = picked;
    packApplyReport = null;
    forceApply = false;
    packBusy = true;
    try {
      packPreview = await previewPack(picked);
    } catch (err) {
      packPreview = null;
      uiStore.pushToast(`Ошибка чтения пакета: ${err}`, "error");
    } finally {
      packBusy = false;
    }
  }

  async function handleFetchRemotePack() {
    const url = remoteUrl.trim();
    if (!url) {
      uiStore.pushToast("Укажите ссылку на .sapx или GitHub Releases API", "error");
      return;
    }
    try {
      localStorage.setItem(REMOTE_PACK_URL_KEY, url);
    } catch {
      // ignore
    }

    remoteBusy = true;
    remoteStatus = "Проверка источника…";
    packApplyReport = null;
    forceApply = false;

    try {
      let downloadUrl = url;
      let fileName = "remote-update.sapx";

      if (url.includes("api.github.com/") && url.includes("/releases")) {
        const metaResp = await fetch(url, {
          headers: { Accept: "application/vnd.github+json" },
        });
        if (!metaResp.ok) {
          throw new Error(`GitHub ответил кодом ${metaResp.status}`);
        }
        const rel = (await metaResp.json()) as {
          tag_name?: string;
          assets?: ReleaseAssetInfo[];
        };
        const asset = (rel.assets ?? []).find((a) =>
          a.name.toLowerCase().endsWith(".sapx")
        );
        if (!asset) {
          remoteStatus = `В последнем релизе (${rel.tag_name ?? "latest"}) нет прикреплённого файла .sapx.`;
          return;
        }
        fetchedRemoteAsset = asset;
        downloadUrl = asset.browser_download_url;
        fileName = asset.name;
      } else {
        const clean = url.split("?")[0];
        const tail = clean.split("/").pop();
        if (tail && tail.toLowerCase().endsWith(".sapx")) {
          fileName = tail;
        }
      }

      remoteStatus = `Загрузка ${fileName}…`;
      const savedPath = await downloadRemotePack(downloadUrl, fileName);
      selectedPackPath = savedPath;
      packPreview = await previewPack(savedPath);
      remoteStatus = `Загружен ${fileName}. Проверьте изменения ниже и нажмите «Применить».`;
    } catch (err) {
      remoteStatus = "";
      uiStore.pushToast(`Не удалось загрузить .sapx: ${err}`, "error");
    } finally {
      remoteBusy = false;
    }
  }

  async function handleApplyPack() {
    if (!selectedPackPath) return;
    packBusy = true;
    try {
      const report = await applyPack(selectedPackPath, adminStore.authenticated && forceApply);
      packApplyReport = report;
      if (fetchedRemoteAsset) {
        markSapxApplied(fetchedRemoteAsset);
        onRemotePackApplied?.();
      }
      await springsStore.loadSprings();
      uiStore.pushToast(
        `Пакет применён: +${report.added} ~${report.updated} −${report.deleted}`,
        "success"
      );
    } catch (err) {
      uiStore.pushToast(`Ошибка применения пакета: ${err}`, "error");
    } finally {
      packBusy = false;
    }
  }

  async function handleExportPack() {
    const dateTag = new Date().toISOString().slice(0, 10);
    const outPath = await save({
      title: "Сохранить пакет данных (.sapx)",
      defaultPath: `spring-atlas-${exportMode}-${dateTag}.sapx`,
      filters: [{ name: "Пакет SpringAtlas", extensions: ["sapx"] }],
    });
    if (!outPath) return;

    exportBusy = true;
    try {
      const rep = await exportPack(outPath, exportMode, undefined, exportAuthor);
      uiStore.pushToast(
        `Пакет сохранён (${rep.manifest.counts.springs} родников, ${formatBytes(rep.bytes)})`,
        "success"
      );
    } catch (err) {
      uiStore.pushToast(`Ошибка экспорта пакета: ${err}`, "error");
    } finally {
      exportBusy = false;
    }
  }

  async function handleExportCsv() {
    const dateTag = new Date().toISOString().slice(0, 10);
    const outPath = await save({
      title: "Экспорт каталога в CSV",
      defaultPath: `spring-atlas-${dateTag}.csv`,
      filters: [{ name: "CSV таблица", extensions: ["csv"] }],
    });
    if (!outPath) return;

    exportBusy = true;
    try {
      const count = await exportCsv(outPath);
      uiStore.pushToast(`Экспортировано в CSV: ${count} родников`, "success");
    } catch (err) {
      uiStore.pushToast(`Ошибка экспорта CSV: ${err}`, "error");
    } finally {
      exportBusy = false;
    }
  }

  function autoGuessMapping(headers: string[]): Record<string, string> {
    const result: Record<string, string> = {};
    for (const field of DB_FIELDS) {
      const found = headers.find((h) => {
        const lower = h.trim().toLowerCase();
        return field.aliases.some((a) => lower === a || lower.includes(a));
      });
      if (found) result[field.key] = found;
    }
    return result;
  }

  async function pickTableFile() {
    const picked = await open({
      multiple: false,
      title: "Выберите файл Excel или CSV",
      filters: [{ name: "Таблицы Excel / CSV", extensions: ["xlsx", "xls", "ods", "csv"] }],
    });
    if (!picked || Array.isArray(picked)) return;
    tablePath = picked;
    tableReport = null;
    tableBusy = true;
    try {
      tablePreview = await previewTable(picked);
      mapping = autoGuessMapping(tablePreview.headers);
    } catch (err) {
      tablePreview = null;
      uiStore.pushToast(`Ошибка чтения таблицы: ${err}`, "error");
    } finally {
      tableBusy = false;
    }
  }

  async function pickPhotosFolder() {
    const picked = await open({
      directory: true,
      multiple: false,
      title: "Папка с фото (имя файла = название родника)",
    });
    if (picked && !Array.isArray(picked)) {
      photosDir = picked;
    }
  }

  async function handleImportTable() {
    if (!tablePath) return;
    if (!mapping.name || !mapping.lat || !mapping.lon) {
      uiStore.pushToast("Сопоставьте обязательные колонки: Название, Широта и Долгота", "error");
      return;
    }
    tableBusy = true;
    try {
      const rep = await importTable(tablePath, mapping, photosDir || undefined);
      tableReport = rep;
      await springsStore.loadSprings();
      uiStore.pushToast(
        `Импортировано: ${rep.imported}, пропущено: ${rep.skipped}`,
        rep.errors.length > 0 ? "info" : "success"
      );
    } catch (err) {
      uiStore.pushToast(`Ошибка импорта таблицы: ${err}`, "error");
    } finally {
      tableBusy = false;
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
    aria-label="Пакеты данных и импорт таблиц"
    tabindex="-1"
    onclick={onClose}
  >
    <div class="modal-card" role="presentation" onclick={(e) => e.stopPropagation()}>
      <header class="modal-head">
        <h3>{adminStore.authenticated ? "Пакеты данных (.sapx) и таблицы" : "Обновление каталога"}</h3>
        <button type="button" class="close-btn" aria-label="Закрыть" onclick={onClose}>×</button>
      </header>

      {#if adminStore.authenticated}
        <div class="modal-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "import_pack"}
            class:active={activeTab === "import_pack"}
            onclick={() => (activeTab = "import_pack")}
          >
            Импорт пакета (.sapx)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "export_pack"}
            class:active={activeTab === "export_pack"}
            onclick={() => (activeTab = "export_pack")}
          >
            Экспорт пакета / CSV
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "table_import"}
            class:active={activeTab === "table_import"}
            onclick={() => (activeTab = "table_import")}
          >
            Импорт Excel / CSV
          </button>
        </div>
      {/if}

      <div class="modal-body">
        {#if activeTab === "import_pack"}
          <p class="desc">
            Обновляйте локальный каталог родников из интернета или из файла <code>.sapx</code>. Перед применением автоматически создаётся резервная копия БД.
          </p>

          {#if adminStore.authenticated}
            <div class="row-actions">
              <button type="button" class="btn-secondary" onclick={pickPackFile} disabled={packBusy || remoteBusy}>
                Выбрать файл .sapx…
              </button>
              {#if selectedPackPath}
                <span class="file-label">{selectedPackPath.split(/[\\/]/).pop()}</span>
              {/if}
            </div>

            <div class="remote-box">
              <div class="remote-title">Обновление каталога из интернета</div>
              <div class="remote-row">
                <input
                  type="url"
                  bind:value={remoteUrl}
                  placeholder="Ссылка на .sapx или GitHub Releases API"
                  disabled={remoteBusy}
                />
                <button
                  type="button"
                  class="btn-secondary"
                  onclick={handleFetchRemotePack}
                  disabled={remoteBusy || packBusy}
                >
                  {remoteBusy ? "Загрузка…" : "Обновить из интернета"}
                </button>
              </div>
              {#if remoteStatus}
                <p class="sample-line">{remoteStatus}</p>
              {/if}
            </div>
          {:else}
            <div class="row-actions">
              <button
                type="button"
                class="btn-primary"
                onclick={handleFetchRemotePack}
                disabled={remoteBusy || packBusy}
              >
                {remoteBusy ? "Проверка и загрузка…" : "Обновить из интернета"}
              </button>
              <button
                type="button"
                class="btn-secondary"
                onclick={pickPackFile}
                disabled={packBusy || remoteBusy}
              >
                Загрузить файл .sapx с диска…
              </button>
            </div>
            {#if remoteStatus}
              <p class="sample-line">{remoteStatus}</p>
            {:else if selectedPackPath}
              <p class="sample-line">Выбран файл: <strong class="file-label">{selectedPackPath.split(/[\\/]/).pop()}</strong></p>
            {/if}
          {/if}

          {#if packPreview}
            <div class="preview-box">
              <div class="preview-meta">
                <span>Всего в пакете: <strong>{packPreview.manifest.counts.springs}</strong> родн. · фото: <strong>{packPreview.manifest.counts.photos}</strong> · замеров: <strong>{packPreview.manifest.counts.measurements}</strong></span>
                <span>Режим: <strong>{packPreview.manifest.mode}</strong></span>
                <span>Автор: <strong>{packPreview.manifest.author}</strong></span>
                <span>Дата: <strong>{packPreview.manifest.exported_at.slice(0, 10)}</strong></span>
              </div>

              <div class="diff-grid">
                <div class="diff-pill added">+ Новых: <strong>{packPreview.added}</strong></div>
                <div class="diff-pill updated">~ Изменённых: <strong>{packPreview.updated}</strong></div>
                <div class="diff-pill deleted">− Удалённых: <strong>{packPreview.deleted}</strong></div>
                <div class="diff-pill skipped">= Без изменений: <strong>{packPreview.skipped}</strong></div>
              </div>

              {#if packPreview.added + packPreview.updated + packPreview.deleted === 0}
                <p class="sample-line">
                  В локальной БД уже установлены эти же или более новые версии записей (по правилу <code>revision</code>).
                </p>
              {/if}

              {#if adminStore.authenticated}
                <label class="force-check">
                  <input type="checkbox" bind:checked={forceApply} />
                  <span>Принудительно применить пакет (игнорировать revision / откат)</span>
                </label>
              {/if}

              {#if packPreview.sample_added.length > 0}
                <p class="sample-line">Новые: {packPreview.sample_added.join(", ")}</p>
              {/if}
              {#if packPreview.sample_updated.length > 0}
                <p class="sample-line">Обновятся: {packPreview.sample_updated.join(", ")}</p>
              {/if}
              {#if packPreview.sample_deleted.length > 0}
                <p class="sample-line danger">Будут скрыты: {packPreview.sample_deleted.join(", ")}</p>
              {/if}

              <button
                type="button"
                class="btn-primary full-w"
                onclick={handleApplyPack}
                disabled={packBusy}
              >
                {packBusy ? "Применение пакета…" : "Применить пакет обновления"}
              </button>
            </div>
          {/if}

          {#if packApplyReport}
            <div class="report-box">
              <strong>Импорт завершён:</strong>
              добавлено {packApplyReport.added}, обновлено {packApplyReport.updated}, скрыто {packApplyReport.deleted}, скопировано медиафайлов: {packApplyReport.media_copied}.
            </div>
          {/if}
        {:else if activeTab === "export_pack"}
          <p class="desc">
            Сформируйте пакет данных <code>.sapx</code> для передачи пользователям (включает <code>manifest.json</code>, <code>springs.json</code> и нужные медиафайлы).
          </p>

          <div class="form-grid">
            <label class="field">
              <span>Режим экспорта</span>
              <select bind:value={exportMode}>
                <option value="full">Полный пакет (все родники + медиа)</option>
                <option value="incremental">Инкрементальный (только изменения с прошлого экспорта)</option>
              </select>
            </label>

            <label class="field">
              <span>Автор пакета</span>
              <input type="text" bind:value={exportAuthor} placeholder="admin@birsk" />
            </label>
          </div>

          <div class="row-actions">
            <button type="button" class="btn-primary" onclick={handleExportPack} disabled={exportBusy}>
              {exportBusy ? "Упаковка…" : "Экспортировать .sapx"}
            </button>
            <button type="button" class="btn-secondary" onclick={handleExportCsv} disabled={exportBusy}>
              Экспортировать в CSV
            </button>
          </div>
        {:else if activeTab === "table_import"}
          <p class="desc">
            Массовый импорт родников из Excel (<code>.xlsx</code>, <code>.xls</code>, <code>.ods</code>) или <code>.csv</code> с сопоставлением колонок и автоподключением фото по названию родника.
          </p>

          <div class="row-actions">
            <button type="button" class="btn-secondary" onclick={pickTableFile} disabled={tableBusy}>
              Выбрать Excel / CSV…
            </button>
            <button type="button" class="btn-secondary" onclick={pickPhotosFolder} disabled={tableBusy}>
              {photosDir ? "Папка фото выбрана ✓" : "Папка с фото (опционально)"}
            </button>
          </div>

          {#if tablePreview}
            <p class="sample-line">
              Найдено строк: <strong>{tablePreview.total_rows}</strong> · Колонок: <strong>{tablePreview.headers.length}</strong>
            </p>

            <div class="mapping-grid">
              {#each DB_FIELDS as f (f.key)}
                <label class="map-row">
                  <span class:req={f.required}>{f.label}</span>
                  <select bind:value={mapping[f.key]}>
                    <option value="">— не импортировать —</option>
                    {#each tablePreview.headers as h (h)}
                      <option value={h}>{h}</option>
                    {/each}
                  </select>
                </label>
              {/each}
            </div>

            {#if tablePreview.preview_rows.length > 0}
              <div class="table-scroll">
                <table class="mini-table">
                  <thead>
                    <tr>
                      {#each tablePreview.headers as h (h)}
                        <th>{h}</th>
                      {/each}
                    </tr>
                  </thead>
                  <tbody>
                    {#each tablePreview.preview_rows as row, rIdx (rIdx)}
                      <tr>
                        {#each tablePreview.headers as _, cIdx (cIdx)}
                          <td>{row[cIdx] ?? ""}</td>
                        {/each}
                      </tr>
                    {/each}
                  </tbody>
                </table>
              </div>
            {/if}

            <button
              type="button"
              class="btn-primary full-w"
              onclick={handleImportTable}
              disabled={tableBusy}
            >
              {tableBusy ? "Импорт строк…" : `Импортировать (${tablePreview.total_rows} строк)`}
            </button>
          {/if}

          {#if tableReport}
            <div class="report-box">
              <strong>Отчёт импорта:</strong>
              добавлено {tableReport.imported}, пропущено {tableReport.skipped}, подключено фото: {tableReport.photos_attached}.
              {#if tableReport.errors.length > 0}
                <ul class="err-list">
                  {#each tableReport.errors.slice(0, 12) as err, idx (idx)}
                    <li>{err}</li>
                  {/each}
                </ul>
              {/if}
            </div>
          {/if}
        {/if}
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
    z-index: 70;
    padding: 18px;
  }

  .modal-card {
    width: 100%;
    max-width: 680px;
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

  .modal-tabs {
    flex-shrink: 0;
    display: flex;
    gap: 6px;
    padding: 0 18px;
    border-bottom: 1px solid var(--border);
  }

  .modal-tabs button {
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-size: 13px;
    font-weight: 600;
    padding: 10px 8px;
    border-bottom: 2px solid transparent;
    cursor: pointer;
  }

  .modal-tabs button.active {
    color: var(--accent);
    border-bottom-color: var(--accent);
  }

  .modal-body {
    flex: 1 1 auto;
    min-height: 0;
    padding: 16px 18px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .desc {
    margin: 0;
    font-size: 13px;
    color: var(--text-muted);
    line-height: 1.45;
  }

  .row-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
  }

  .file-label {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--accent);
  }

  .preview-box,
  .report-box {
    padding: 14px;
    border-radius: var(--radius-md);
    background: var(--surface-muted);
    border: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 10px;
    font-size: 13px;
  }

  .preview-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 14px;
    font-size: 12.5px;
    color: var(--text-secondary);
  }

  .diff-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 8px;
  }

  .diff-pill {
    padding: 8px;
    border-radius: var(--radius-sm);
    background: var(--surface-solid);
    border: 1px solid var(--border);
    text-align: center;
    font-size: 12px;
  }

  .diff-pill.added {
    color: var(--status-good);
  }
  .diff-pill.updated {
    color: var(--accent);
  }
  .diff-pill.deleted {
    color: var(--status-danger);
  }
  .diff-pill.skipped {
    color: var(--text-muted);
  }

  .sample-line {
    margin: 0;
    font-size: 12.5px;
    color: var(--text-secondary);
  }

  .remote-box {
    padding: 10px 12px;
    border-radius: var(--radius-md);
    background: var(--surface-muted);
    border: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .remote-title {
    font-size: 12px;
    font-weight: 700;
    color: var(--text-secondary);
  }

  .remote-row {
    display: flex;
    gap: 8px;
    align-items: center;
  }

  .remote-row input {
    flex: 1;
    min-width: 0;
    padding: 7px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    font-size: 12px;
    color: var(--text);
  }

  .sample-line.danger {
    color: var(--status-danger);
  }

  .form-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .field select,
  .field input,
  .map-row select {
    padding: 7px 9px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    font-size: 12.5px;
  }

  .mapping-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    max-height: 220px;
    overflow-y: auto;
    padding: 8px;
    border-radius: var(--radius-md);
    background: var(--surface-muted);
  }

  .map-row {
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .map-row span.req {
    color: var(--accent);
  }

  .table-scroll {
    max-height: 150px;
    overflow: auto;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
  }

  .mini-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 11.5px;
  }

  .mini-table th,
  .mini-table td {
    padding: 5px 8px;
    border-bottom: 1px solid var(--border);
    text-align: left;
    white-space: nowrap;
  }

  .mini-table th {
    background: var(--surface-muted);
    font-weight: 700;
  }

  .err-list {
    margin: 4px 0 0;
    padding-left: 18px;
    font-size: 12px;
    color: var(--status-danger);
    max-height: 120px;
    overflow-y: auto;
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
    border: 1px solid transparent;
    background: var(--accent);
    color: #ffffff;
  }

  .btn-primary:hover {
    background: var(--accent-hover);
  }

  .full-w {
    width: 100%;
  }

  .force-check {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12.5px;
    color: var(--status-warn);
    font-weight: 600;
    cursor: pointer;
    user-select: none;
  }
</style>
