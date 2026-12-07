<script lang="ts">
  interface Props {
    title: string;
    description?: string;
    actionLabel?: string;
    onAction?: () => void;
  }
  let { title, description = "", actionLabel = "", onAction }: Props = $props();
</script>

<div class="empty-state">
  <div class="empty-icon" aria-hidden="true">
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
      <path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z" />
    </svg>
  </div>
  <p class="empty-title">{title}</p>
  {#if description}
    <p class="empty-desc">{description}</p>
  {/if}
  {#if actionLabel && onAction}
    <button type="button" class="empty-btn" onclick={onAction}>
      {actionLabel}
    </button>
  {/if}
</div>

<style>
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    padding: 32px 18px;
    gap: 8px;
    color: var(--text-muted);
  }

  .empty-icon {
    width: 52px;
    height: 52px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--accent-soft);
    color: var(--accent);
    margin-bottom: 4px;
  }

  .empty-title {
    margin: 0;
    font-weight: 600;
    color: var(--text);
    font-size: 14px;
  }

  .empty-desc {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.45;
    max-width: 240px;
  }

  .empty-btn {
    margin-top: 8px;
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    color: var(--accent);
    font-weight: 600;
    font-size: 12.5px;
    padding: 6px 14px;
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition: background 0.15s ease, border-color 0.15s ease;
  }

  .empty-btn:hover {
    background: var(--accent-soft);
    border-color: var(--accent);
  }
</style>
