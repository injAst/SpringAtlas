<script lang="ts">
  import { adminStore } from "../stores/admin.svelte";

  let password = $state("");
  let confirmPassword = $state("");
  let error = $state("");
  let busy = $state(false);

  $effect(() => {
    if (adminStore.loginModalOpen) {
      password = "";
      confirmPassword = "";
      error = "";
    }
  });

  async function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    error = "";

    if (password.trim().length < 4) {
      error = "Введите пароль длиной не менее 4 символов";
      return;
    }

    if (!adminStore.hasPassword && password !== confirmPassword) {
      error = "Пароли не совпадают";
      return;
    }

    busy = true;
    try {
      if (adminStore.hasPassword) {
        await adminStore.login(password);
      } else {
        await adminStore.setupPassword(password);
      }
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }
</script>

{#if adminStore.loginModalOpen}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="modal-backdrop"
    role="dialog"
    aria-modal="true"
    aria-label="Вход администратора"
    tabindex="-1"
    onclick={() => adminStore.closeLoginModal()}
  >
    <div class="modal-card" role="presentation" onclick={(e) => e.stopPropagation()}>
      <div class="modal-head">
        <h3>
          {adminStore.hasPassword ? "Вход администратора" : "Первичная настройка пароля"}
        </h3>
        <button
          type="button"
          class="close-btn"
          aria-label="Закрыть"
          onclick={() => adminStore.closeLoginModal()}
        >
          ×
        </button>
      </div>

      <p class="modal-sub">
        {#if adminStore.hasPassword}
          Введите пароль для редактирования каталога, загрузки фото, замеров и создания бэкапов.
        {:else}
          Пароль администратора ещё не задан. Придумайте пароль (он хранится локально в виде Argon2-хэша).
        {/if}
      </p>

      <form onsubmit={handleSubmit} class="modal-form">
        <label class="field">
          <span>Пароль</span>
          <input
            type="password"
            bind:value={password}
            placeholder="Минимум 4 символа"
            autocomplete={adminStore.hasPassword ? "current-password" : "new-password"}
            required
          />
        </label>

        {#if !adminStore.hasPassword}
          <label class="field">
            <span>Повторите пароль</span>
            <input
              type="password"
              bind:value={confirmPassword}
              placeholder="Повторите пароль"
              autocomplete="new-password"
              required
            />
          </label>
        {/if}

        {#if error}
          <p class="form-error">{error}</p>
        {/if}

        <div class="modal-actions">
          <button
            type="button"
            class="btn-secondary"
            onclick={() => adminStore.closeLoginModal()}
          >
            Отмена
          </button>
          <button type="submit" class="btn-primary" disabled={busy}>
            {busy ? "Проверка…" : adminStore.hasPassword ? "Войти" : "Установить и войти"}
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(15, 23, 42, 0.52);
    backdrop-filter: blur(4px);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 70;
    padding: 16px;
  }

  .modal-card {
    width: 100%;
    max-width: 400px;
    background: var(--surface-solid);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-lg);
    padding: 20px;
  }

  .modal-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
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
    line-height: 1;
    cursor: pointer;
    color: var(--text-muted);
  }

  .modal-sub {
    margin: 0 0 16px;
    font-size: 13px;
    line-height: 1.45;
    color: var(--text-muted);
  }

  .modal-form {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 5px;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .field input {
    padding: 9px 11px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    outline: none;
  }

  .field input:focus {
    border-color: var(--accent);
    box-shadow: 0 0 0 3px var(--accent-soft);
  }

  .form-error {
    margin: 0;
    font-size: 12.5px;
    color: var(--status-danger);
    font-weight: 600;
  }

  .modal-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 6px;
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

  .btn-primary:disabled {
    opacity: 0.65;
    cursor: wait;
  }
</style>
