<script lang="ts">
  import { uiStore } from "../stores/ui.svelte";
</script>

{#if uiStore.toasts.length > 0}
  <div class="toast-stack" role="status" aria-live="polite">
    {#each uiStore.toasts as toast (toast.id)}
      <div class="toast toast-{toast.type}">
        <span class="toast-dot"></span>
        <span class="toast-msg">{toast.message}</span>
        <button
          type="button"
          class="toast-close"
          aria-label="Закрыть уведомление"
          onclick={() => uiStore.dismissToast(toast.id)}
        >
          ×
        </button>
      </div>
    {/each}
  </div>
{/if}

<style>
  .toast-stack {
    position: fixed;
    bottom: 20px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    gap: 8px;
    z-index: 60;
    pointer-events: none;
    max-width: min(460px, calc(100vw - 32px));
  }

  .toast {
    pointer-events: auto;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 14px;
    border-radius: var(--radius-md);
    background: var(--surface-solid);
    border: 1px solid var(--border-strong);
    box-shadow: var(--shadow-lg);
    font-size: 13px;
    font-weight: 500;
    color: var(--text);
  }

  .toast-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
    background: var(--accent);
  }

  .toast-success .toast-dot {
    background: var(--status-good);
  }

  .toast-error .toast-dot {
    background: var(--status-danger);
  }

  .toast-msg {
    flex: 1;
  }

  .toast-close {
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-size: 17px;
    line-height: 1;
    cursor: pointer;
    padding: 0 2px;
  }
</style>
