<script lang="ts">
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { adminStore } from "../stores/admin.svelte";
  import type { AppStatsDto } from "../stores/api";
  import { uiStore } from "../stores/ui.svelte";
  import {
    checkGithubRelease,
    markUpdateChecked,
    type UpdateCheckResult,
  } from "../stores/updater";

  interface Props {
    stats: AppStatsDto | null;
  }

  let { stats }: Props = $props();

  let checking = $state(false);
  let updateResult = $state<UpdateCheckResult | null>(null);
  let updateError = $state("");
  let verTapCount = 0;
  let verTapTimer: ReturnType<typeof setTimeout> | null = null;

  function handleVersionTap() {
    if (adminStore.authenticated) return;
    verTapCount++;
    if (verTapTimer) clearTimeout(verTapTimer);
    verTapTimer = setTimeout(() => {
      verTapCount = 0;
    }, 2500);
    if (verTapCount >= 5) {
      verTapCount = 0;
      if (verTapTimer) clearTimeout(verTapTimer);
      uiStore.aboutOpen = false;
      adminStore.openLoginModal();
    }
  }

  async function handleCheckUpdates() {
    checking = true;
    updateError = "";
    try {
      const res = await checkGithubRelease(stats?.app_version ?? "1.0.1");
      updateResult = res;
      markUpdateChecked();
    } catch (err) {
      updateError = err instanceof Error ? err.message : String(err);
    } finally {
      checking = false;
    }
  }
</script>

{#if uiStore.aboutOpen}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="modal-backdrop"
    role="dialog"
    aria-modal="true"
    aria-label="О программе SpringAtlas"
    tabindex="-1"
    onclick={() => (uiStore.aboutOpen = false)}
  >
    <div class="modal-card" role="presentation" onclick={(e) => e.stopPropagation()}>
      <header class="modal-head">
        <div class="brand-row">
          <span class="brand-logo" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2.5C12 2.5 5 10.2 5 14.8a7 7 0 0 0 14 0C19 10.2 12 2.5 12 2.5z" />
            </svg>
          </span>
          <div>
            <h3>SpringAtlas</h3>
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <span class="ver" style="user-select: none;" onclick={handleVersionTap}>
              Версия {stats?.app_version ?? "1.0.0"} · Схема БД v{stats?.schema_version ?? 1}
            </span>
          </div>
        </div>
        <button type="button" class="close-btn" aria-label="Закрыть" onclick={() => (uiStore.aboutOpen = false)}>
          ×
        </button>
      </header>

      <div class="modal-body">
        <p>
          <strong>SpringAtlas</strong> — автономный (offline-first) desktop-каталог родников на интерактивной карте с локальной базой SQLite FTS5, гидрологическими замерами, фотогалереей и обменом пакетами данных <code>.sapx</code>.
        </p>

        <dl class="info-list">
          <div>
            <dt>Родников в базе</dt>
            <dd>{stats?.total_springs ?? "—"}</dd>
          </div>
          <div>
            <dt>Последний импорт пакета</dt>
            <dd>{stats?.last_import_at ? stats.last_import_at.slice(0, 16).replace("T", " ") : "не выполнялся"}</dd>
          </div>
          <div>
            <dt>Режим хранения</dt>
            <dd>{stats?.is_portable ? "Портативный (portable.flag)" : "Стандартный (AppData)"}</dd>
          </div>
          <div>
            <dt>Папка данных</dt>
            <dd class="mono-path">{stats?.app_data_dir ?? "—"}</dd>
          </div>
        </dl>

        <div class="update-box">
          <div class="update-row">
            <strong>Обновления программы</strong>
            <button
              type="button"
              class="btn-check"
              disabled={checking}
              onclick={handleCheckUpdates}
            >
              {checking ? "Проверка…" : "Проверить обновления"}
            </button>
          </div>

          {#if updateError}
            <p class="update-err">Не удалось проверить: {updateError}</p>
          {:else if updateResult}
            {#if updateResult.hasUpdate}
              <p class="update-new">
                Доступна новая версия <strong>v{updateResult.latestVersion}</strong>!
                <button
                  type="button"
                  class="link-btn"
                  onclick={() => openUrl(updateResult!.installerUrl ?? updateResult!.releaseUrl)}
                >
                  Скачать установщик
                </button>
                ·
                <button
                  type="button"
                  class="link-btn"
                  onclick={() => openUrl(updateResult!.releaseUrl)}
                >
                  Страница релиза
                </button>
              </p>
            {:else}
              <p class="update-ok">
                Установлена актуальная версия (v{updateResult.currentVersion}).
              </p>
            {/if}
          {/if}
        </div>

        <div class="credits">
          <strong>Источники и лицензии</strong>
          <ul>
            <li>Картографические данные: © OpenStreetMap contributors (ODbL), OpenTopoMap (CC-BY-SA), OpenFreeMap, Esri World Imagery.</li>
            <li>Движок карты: MapLibre GL JS (BSD-3-Clause). Оболочка: Tauri 2 + Rust + Svelte 5.</li>
            <li>Данные каталога и фотографии принадлежат авторам полевых обследований.</li>
          </ul>
        </div>
      </div>

      <footer class="modal-foot">
        <button type="button" class="btn-primary" onclick={() => (uiStore.aboutOpen = false)}>
          Закрыть
        </button>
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
    z-index: 75;
    padding: 16px;
  }

  .modal-card {
    width: 100%;
    max-width: 480px;
    background: var(--surface-solid);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-lg);
    overflow: hidden;
  }

  .modal-head {
    padding: 16px 18px;
    border-bottom: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .brand-row {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .brand-logo {
    width: 34px;
    height: 34px;
    border-radius: 10px;
    background: linear-gradient(135deg, var(--accent), var(--accent-bright));
    color: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .brand-row h3 {
    margin: 0;
    font-size: 16px;
  }

  .ver {
    font-size: 12px;
    color: var(--text-muted);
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
    display: flex;
    flex-direction: column;
    gap: 12px;
    font-size: 13px;
    color: var(--text-secondary);
  }

  .modal-body p {
    margin: 0;
    line-height: 1.5;
  }

  .info-list {
    margin: 0;
    padding: 10px 12px;
    border-radius: var(--radius-md);
    background: var(--surface-muted);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .info-list > div {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    font-size: 12.5px;
  }

  .info-list dt {
    color: var(--text-muted);
  }

  .info-list dd {
    margin: 0;
    font-weight: 600;
    color: var(--text);
    text-align: right;
  }

  .mono-path {
    font-family: var(--font-mono);
    font-size: 11px;
    word-break: break-all;
  }

  .credits {
    font-size: 12px;
    color: var(--text-muted);
  }

  .credits ul {
    margin: 6px 0 0;
    padding-left: 16px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .modal-foot {
    padding: 12px 18px;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: flex-end;
  }

  .btn-primary {
    border: none;
    background: var(--accent);
    color: #ffffff;
    font-size: 13px;
    font-weight: 600;
    padding: 8px 16px;
    border-radius: var(--radius-sm);
    cursor: pointer;
  }

  .update-box {
    padding: 10px 12px;
    border-radius: var(--radius-md);
    background: var(--surface-muted);
    border: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .update-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 12.5px;
  }

  .btn-check {
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    color: var(--text);
    font-size: 12px;
    font-weight: 600;
    padding: 5px 10px;
    border-radius: var(--radius-sm);
    cursor: pointer;
  }

  .btn-check:hover:not(:disabled) {
    border-color: var(--accent);
    color: var(--accent);
  }

  .update-ok {
    margin: 0;
    font-size: 12px;
    color: var(--status-good);
    font-weight: 600;
  }

  .update-new {
    margin: 0;
    font-size: 12px;
    color: var(--text);
  }

  .update-err {
    margin: 0;
    font-size: 12px;
    color: var(--status-danger);
  }

  .link-btn {
    border: none;
    background: transparent;
    color: var(--accent);
    font-size: 12px;
    font-weight: 600;
    padding: 0;
    cursor: pointer;
    text-decoration: underline;
  }
</style>
