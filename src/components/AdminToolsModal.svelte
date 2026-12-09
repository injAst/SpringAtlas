<script lang="ts">
  import { adminStore } from "../stores/admin.svelte";
  import {
    adminChangePassword,
    listAuditLog,
    listBackups,
    listDeletedSprings,
    restoreBackup,
    restoreSpring,
    type AuditLogDto,
    type BackupFileDto,
    type SpringDto,
  } from "../stores/api";
  import { springsStore } from "../stores/springs.svelte";
  import { uiStore } from "../stores/ui.svelte";

  interface Props {
    openModal: boolean;
    onClose: () => void;
  }

  let { openModal, onClose }: Props = $props();

  type TabId = "trash" | "backups" | "audit" | "password";
  let activeTab = $state<TabId>("trash");

  let deletedSprings = $state<SpringDto[]>([]);
  let backups = $state<BackupFileDto[]>([]);
  let auditRows = $state<AuditLogDto[]>([]);
  let busy = $state(false);
  let confirmRestoreBackup = $state<string | null>(null);

  // Смена пароля
  let currentPwd = $state("");
  let newPwd = $state("");
  let confirmPwd = $state("");
  let pwdError = $state("");

  async function refreshAll() {
    if (!adminStore.authenticated) return;
    try {
      const [del, bks, logs] = await Promise.all([
        listDeletedSprings(),
        listBackups(),
        listAuditLog(100),
      ]);
      deletedSprings = del;
      backups = bks;
      auditRows = logs;
    } catch (err) {
      uiStore.pushToast(`Ошибка загрузки данных управления: ${err}`, "error");
    }
  }

  $effect(() => {
    if (openModal && adminStore.authenticated) {
      confirmRestoreBackup = null;
      pwdError = "";
      refreshAll();
    }
  });

  function formatKb(bytes: number): string {
    return `${(bytes / 1024).toFixed(1)} КБ`;
  }

  async function handleRestoreSpring(sp: SpringDto) {
    busy = true;
    try {
      await restoreSpring(sp.id);
      await springsStore.loadSprings();
      await refreshAll();
      uiStore.pushToast(`Родник «${sp.name}» восстановлен из корзины`, "success");
    } catch (err) {
      uiStore.pushToast(`Ошибка восстановления: ${err}`, "error");
    } finally {
      busy = false;
    }
  }

  async function handleCreateBackup() {
    busy = true;
    try {
      await adminStore.triggerBackup();
      await refreshAll();
    } finally {
      busy = false;
    }
  }

  async function handleRestoreBackup(fileName: string) {
    busy = true;
    try {
      await restoreBackup(fileName);
      confirmRestoreBackup = null;
      springsStore.clearSelection();
      await springsStore.loadSprings();
      await refreshAll();
      uiStore.pushToast(`База восстановлена из ${fileName}`, "success");
    } catch (err) {
      uiStore.pushToast(`Ошибка восстановления бэкапа: ${err}`, "error");
    } finally {
      busy = false;
    }
  }

  async function handleChangePassword(e: SubmitEvent) {
    e.preventDefault();
    pwdError = "";
    if (newPwd.trim().length < 4) {
      pwdError = "Новый пароль должен содержать минимум 4 символа";
      return;
    }
    if (newPwd !== confirmPwd) {
      pwdError = "Новые пароли не совпадают";
      return;
    }
    busy = true;
    try {
      await adminChangePassword(currentPwd, newPwd);
      currentPwd = "";
      newPwd = "";
      confirmPwd = "";
      uiStore.pushToast("Пароль администратора успешно изменён", "success");
      await refreshAll();
    } catch (err) {
      pwdError = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }
</script>

{#if openModal && adminStore.authenticated}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="modal-backdrop"
    role="dialog"
    aria-modal="true"
    aria-label="Управление БД и аудит"
    tabindex="-1"
    onclick={onClose}
  >
    <div class="modal-card" role="presentation" onclick={(e) => e.stopPropagation()}>
      <header class="modal-head">
        <h3>Управление базой данных</h3>
        <button type="button" class="close-btn" aria-label="Закрыть" onclick={onClose}>×</button>
      </header>

      <div class="modal-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "trash"}
          class:active={activeTab === "trash"}
          onclick={() => (activeTab = "trash")}
        >
          Корзина ({deletedSprings.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "backups"}
          class:active={activeTab === "backups"}
          onclick={() => (activeTab = "backups")}
        >
          Бэкапы ({backups.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "audit"}
          class:active={activeTab === "audit"}
          onclick={() => (activeTab = "audit")}
        >
          Журнал аудита
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "password"}
          class:active={activeTab === "password"}
          onclick={() => (activeTab = "password")}
        >
          Смена пароля
        </button>
      </div>

      <div class="modal-body">
        {#if activeTab === "trash"}
          {#if deletedSprings.length === 0}
            <p class="muted">Корзина пуста — мягко удалённых родников нет.</p>
          {:else}
            <div class="list">
              {#each deletedSprings as sp (sp.id)}
                <div class="row-item">
                  <div class="row-info">
                    <strong>{sp.name}</strong>
                    <span>
                      {sp.district || "Район не указан"} · удалён {sp.deleted_at?.slice(0, 16).replace("T", " ")}
                    </span>
                  </div>
                  <button
                    type="button"
                    class="btn-sm"
                    disabled={busy}
                    onclick={() => handleRestoreSpring(sp)}
                  >
                    Восстановить
                  </button>
                </div>
              {/each}
            </div>
          {/if}
        {:else if activeTab === "backups"}
          <div class="top-action">
            <span class="muted">Хранятся последние 10 копий `VACUUM INTO`. Перед восстановлением создаётся страховочный бэкап.</span>
            <button type="button" class="btn-primary" disabled={busy} onclick={handleCreateBackup}>
              + Создать бэкап
            </button>
          </div>

          {#if backups.length === 0}
            <p class="muted">Резервные копии ещё не создавались.</p>
          {:else}
            <div class="list">
              {#each backups as b (b.file_name)}
                <div class="row-item">
                  <div class="row-info">
                    <strong class="mono">{b.file_name}</strong>
                    <span>{formatKb(b.bytes)} · {b.modified_at.slice(0, 19).replace("T", " ")} UTC</span>
                  </div>
                  {#if confirmRestoreBackup === b.file_name}
                    <div class="confirm-pair">
                      <button
                        type="button"
                        class="btn-sm danger-solid"
                        disabled={busy}
                        onclick={() => handleRestoreBackup(b.file_name)}
                      >
                        Да, откатить
                      </button>
                      <button
                        type="button"
                        class="btn-sm"
                        onclick={() => (confirmRestoreBackup = null)}
                      >
                        Отмена
                      </button>
                    </div>
                  {:else}
                    <button
                      type="button"
                      class="btn-sm"
                      disabled={busy}
                      onclick={() => (confirmRestoreBackup = b.file_name)}
                    >
                      Восстановить
                    </button>
                  {/if}
                </div>
              {/each}
            </div>
          {/if}
        {:else if activeTab === "audit"}
          {#if auditRows.length === 0}
            <p class="muted">Журнал операций пока пуст.</p>
          {:else}
            <div class="table-wrap">
              <table class="audit-table">
                <thead>
                  <tr>
                    <th>Время (UTC)</th>
                    <th>Действие</th>
                    <th>Объект</th>
                    <th>Детали</th>
                  </tr>
                </thead>
                <tbody>
                  {#each auditRows as log (log.id)}
                    <tr>
                      <td class="mono">{log.at.slice(0, 19).replace("T", " ")}</td>
                      <td><strong>{log.action}</strong></td>
                      <td>{log.entity}</td>
                      <td>{log.details}</td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
        {:else if activeTab === "password"}
          <form class="pwd-form" onsubmit={handleChangePassword}>
            <label class="field">
              <span>Текущий пароль</span>
              <input type="password" bind:value={currentPwd} required />
            </label>
            <label class="field">
              <span>Новый пароль (минимум 4 символа)</span>
              <input type="password" bind:value={newPwd} required />
            </label>
            <label class="field">
              <span>Повторите новый пароль</span>
              <input type="password" bind:value={confirmPwd} required />
            </label>
            {#if pwdError}
              <p class="err-msg">{pwdError}</p>
            {/if}
            <button type="submit" class="btn-primary" disabled={busy}>
              {busy ? "Сохранение…" : "Обновить пароль"}
            </button>
          </form>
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
    z-index: 74;
    padding: 16px;
  }

  .modal-card {
    width: 100%;
    max-width: 680px;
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

  .modal-tabs {
    flex-shrink: 0;
    display: flex;
    gap: 6px;
    padding: 0 18px;
    border-bottom: 1px solid var(--border);
    overflow-x: auto;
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
    white-space: nowrap;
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

  .muted {
    margin: 0;
    font-size: 12.5px;
    color: var(--text-muted);
  }

  .top-action {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .row-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 12px;
    border-radius: var(--radius-md);
    background: var(--surface-muted);
    border: 1px solid var(--border);
  }

  .row-info {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .row-info strong {
    font-size: 13px;
  }

  .row-info span {
    font-size: 11.5px;
    color: var(--text-muted);
  }

  .mono {
    font-family: var(--font-mono);
    font-size: 12px;
  }

  .confirm-pair {
    display: flex;
    gap: 6px;
  }

  .table-wrap {
    overflow: auto;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
  }

  .audit-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }

  .audit-table th,
  .audit-table td {
    padding: 7px 9px;
    border-bottom: 1px solid var(--border);
    text-align: left;
  }

  .audit-table th {
    position: sticky;
    top: 0;
    background: var(--surface-muted);
    color: var(--text-muted);
    font-weight: 700;
  }

  .audit-table td.mono {
    white-space: nowrap;
  }

  .pwd-form {
    max-width: 380px;
    display: flex;
    flex-direction: column;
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

  .field input {
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
  }

  .err-msg {
    margin: 0;
    font-size: 12.5px;
    color: var(--status-danger);
    font-weight: 600;
  }

  .btn-primary,
  .btn-sm {
    border-radius: var(--radius-sm);
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }

  .btn-primary {
    border: none;
    background: var(--accent);
    color: #ffffff;
    font-size: 12.5px;
    padding: 8px 14px;
  }

  .btn-sm {
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    color: var(--text);
    font-size: 12px;
    padding: 5px 10px;
  }

  .btn-sm.danger-solid {
    border-color: transparent;
    background: var(--status-danger);
    color: #ffffff;
  }
</style>
