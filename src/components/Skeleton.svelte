<script lang="ts">
  interface Props {
    rows?: number;
  }
  let { rows = 5 }: Props = $props();
</script>

<div class="skeleton-list" aria-busy="true" aria-label="Загрузка списка">
  {#each Array(rows) as _, idx (idx)}
    <div class="skeleton-row">
      <div class="sk-avatar shimmer"></div>
      <div class="sk-lines">
        <div class="sk-line sk-title shimmer"></div>
        <div class="sk-line sk-sub shimmer"></div>
      </div>
    </div>
  {/each}
</div>

<style>
  .skeleton-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 4px 0;
  }

  .skeleton-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 12px;
    border-radius: var(--radius-md);
    background: var(--surface-muted);
  }

  .sk-avatar {
    width: 44px;
    height: 44px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .sk-lines {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .sk-line {
    height: 11px;
    border-radius: 6px;
  }

  .sk-title {
    width: 72%;
  }

  .sk-sub {
    width: 48%;
  }

  .shimmer {
    background: linear-gradient(
      90deg,
      rgba(148, 163, 184, 0.16) 25%,
      rgba(148, 163, 184, 0.32) 50%,
      rgba(148, 163, 184, 0.16) 75%
    );
    background-size: 200% 100%;
    animation: sk-shimmer 1.3s ease-in-out infinite;
  }

  @keyframes sk-shimmer {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }
</style>
