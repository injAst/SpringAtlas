<script lang="ts">
  import { adminStore } from "../stores/admin.svelte";
  import type { AppStatsDto } from "../stores/api";
  import { uiStore } from "../stores/ui.svelte";

  interface Props {
    stats: AppStatsDto | null;
    onOpenPacks: () => void;
  }

  let { stats, onOpenPacks }: Props = $props();

  function setupAdmin() {
    uiStore.dismissWelcome();
    adminStore.openLoginModal();
  }

  function openPackImport() {
    uiStore.dismissWelcome();
    onOpenPacks();
  }
</script>

{#if uiStore.welcomeOpen}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="modal-backdrop"
    role="dialog"
    aria-modal="true"
    aria-label="Добро пожаловать в SpringAtlas"
    tabindex="-1"
    onclick={() => uiStore.dismissWelcome()}
  >
    <div class="modal-card" role="presentation" onclick={(e) => e.stopPropagation()}>
      <div class="hero-top">
        <span class="hero-icon" aria-hidden="true">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 2.5C12 2.5 5 10.2 5 14.8a7 7 0 0 0 14 0C19 10.2 12 2.5 12 2.5z" />
          </svg>
        </span>
        <h2>Добро пожаловать в SpringAtlas</h2>
        <p>Интерактивный офлайн-каталог родников с картой, фотогалереей и историей замеров.</p>
      </div>

      <div class="modal-body">
        <div class="data-box">
          <span class="label">Папка локальной базы данных и медиафайлов</span>
          <code>{stats?.app_data_dir ?? "%APPDATA%\\ru.springatlas.app"}</code>
        </div>

        <div class="quick-actions">
          {#if !adminStore.hasPassword}
            <button type="button" class="action-card" onclick={setupAdmin}>
              <strong>Установить пароль администратора</strong>
              <span>Для добавления родников, загрузки фото и экспорта пакетов</span>
            </button>
          {/if}

          <button type="button" class="action-card" onclick={openPackImport}>
            <strong>Импортировать стартовый пакет (.sapx)</strong>
            <span>Загрузить актуальную базу родников и фото с флешки или диска</span>
          </button>
        </div>

        <button type="button" class="btn-primary" onclick={() => uiStore.dismissWelcome()}>
          Начать просмотр каталога ({stats?.total_springs ?? 14} родников)
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(15, 23, 42, 0.6);
    backdrop-filter: blur(5px);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 80;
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

  .hero-top {
    padding: 24px 22px 20px;
    background: linear-gradient(135deg, #0e7490, #14b8a6);
    color: #ffffff;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }

  .hero-icon {
    width: 48px;
    height: 48px;
    border-radius: 14px;
    background: rgba(255, 255, 255, 0.2);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .hero-top h2 {
    margin: 0;
    font-size: 19px;
  }

  .hero-top p {
    margin: 0;
    font-size: 13px;
    opacity: 0.92;
    max-width: 360px;
  }

  .modal-body {
    padding: 18px 20px 20px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .data-box {
    padding: 10px 12px;
    border-radius: var(--radius-md);
    background: var(--surface-muted);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .data-box .label {
    font-size: 11.5px;
    font-weight: 600;
    color: var(--text-muted);
  }

  .data-box code {
    font-family: var(--font-mono);
    font-size: 11.5px;
    color: var(--text);
    word-break: break-all;
  }

  .quick-actions {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .action-card {
    text-align: left;
    padding: 11px 13px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 2px;
    transition: border-color 0.14s ease, background 0.14s ease;
  }

  .action-card:hover {
    border-color: var(--accent);
    background: var(--accent-soft);
  }

  .action-card strong {
    font-size: 13px;
    color: var(--text);
  }

  .action-card span {
    font-size: 12px;
    color: var(--text-muted);
  }

  .btn-primary {
    margin-top: 4px;
    width: 100%;
    padding: 10px 14px;
    border-radius: var(--radius-sm);
    border: none;
    background: var(--accent);
    color: #ffffff;
    font-size: 13.5px;
    font-weight: 700;
    cursor: pointer;
  }

  .btn-primary:hover {
    background: var(--accent-hover);
  }
</style>
