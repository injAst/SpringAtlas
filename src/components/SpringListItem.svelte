<script lang="ts">
  import type { SpringDto } from "../stores/api";
  import { getSanitaryTone, springsStore } from "../stores/springs.svelte";

  interface Props {
    spring: SpringDto;
    selected?: boolean;
    distanceKm?: number | null;
    onSelect: (spring: SpringDto) => void;
  }

  let { spring, selected = false, distanceKm = null, onSelect }: Props = $props();

  function formatDist(km: number): string {
    if (km < 1) return `${Math.round(km * 1000)} м`;
    return `${km.toFixed(1)} км`;
  }

  let itemEl: HTMLButtonElement | null = null;
  let imgBroken = $state(false);
  let thumbUrl = $derived(springsStore.resolvePhotoUrl(spring.cover_photo_file, true));
  let tone = $derived(getSanitaryTone(spring.sanitary_state));
  let isFav = $derived(springsStore.isFavorite(spring.id));

  $effect(() => {
    void thumbUrl;
    imgBroken = false;
  });

  $effect(() => {
    if (selected && itemEl) {
      itemEl.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  });
</script>

<button
  bind:this={itemEl}
  type="button"
  class="spring-item"
  class:selected
  onclick={() => onSelect(spring)}
>
  <div class="thumb tone-ring-{tone}" class:has-img={Boolean(thumbUrl) && !imgBroken}>
    {#if thumbUrl && !imgBroken}
      <img src={thumbUrl} alt={spring.name} loading="lazy" onerror={() => (imgBroken = true)} />
    {:else}
      <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 2.5C12 2.5 5 10.2 5 14.8a7 7 0 0 0 14 0C19 10.2 12 2.5 12 2.5z" />
      </svg>
    {/if}
  </div>

  <div class="info">
    <div class="title-row">
      <span class="name">
        {#if isFav}
          <svg class="fav-star" width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
          </svg>
        {/if}
        {spring.name}
      </span>
      {#if distanceKm !== null}
        <span class="dist-pill">{formatDist(distanceKm)}</span>
      {/if}
    </div>
    <div class="meta">
      <span>{spring.district || "Район не указан"}</span>
      {#if spring.nearest_settlement}
        <span class="dot">·</span>
        <span>{spring.nearest_settlement}</span>
      {/if}
    </div>
    <div class="badges">
      {#if spring.sanitary_state}
        <span class="badge tone-{tone}">{spring.sanitary_state}</span>
      {/if}
      {#if spring.captage}
        <span class="badge tone-neutral">{spring.captage}</span>
      {/if}
      {#if spring.measurements_count > 0}
        <span class="badge tone-accent">Замеров: {spring.measurements_count}</span>
      {/if}
    </div>
  </div>
</button>

<style>
  .spring-item {
    width: 100%;
    text-align: left;
    display: flex;
    align-items: flex-start;
    gap: 11px;
    padding: 10px 11px;
    border-radius: var(--radius-md);
    border: 1px solid transparent;
    background: transparent;
    cursor: pointer;
    transition: background 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease;
  }

  .spring-item:hover {
    background: var(--surface-hover);
  }

  .spring-item.selected {
    background: var(--accent-soft);
    border-color: rgba(14, 116, 144, 0.35);
    box-shadow: var(--shadow-sm);
  }

  .thumb {
    width: 44px;
    height: 44px;
    border-radius: 50%;
    flex-shrink: 0;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    background: linear-gradient(135deg, var(--accent), var(--accent-bright));
    color: #ffffff;
    border: 2px solid var(--surface-solid);
    box-shadow: 0 2px 6px rgba(15, 23, 42, 0.16);
  }

  .thumb.tone-ring-good:not(.has-img) {
    background: linear-gradient(135deg, #0d9488, #14b8a6);
  }

  .thumb.tone-ring-warn:not(.has-img) {
    background: linear-gradient(135deg, #d97706, #f59e0b);
  }

  .thumb.tone-ring-danger:not(.has-img) {
    background: linear-gradient(135deg, #dc2626, #ef4444);
  }

  .thumb.tone-ring-good.has-img {
    border-color: var(--status-good);
  }

  .thumb.tone-ring-warn.has-img {
    border-color: var(--status-warn);
  }

  .thumb.tone-ring-danger.has-img {
    border-color: var(--status-danger);
  }

  .thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .title-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }

  .name {
    font-weight: 600;
    font-size: 13.5px;
    color: var(--text);
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .fav-star {
    color: #f59e0b;
    flex-shrink: 0;
  }

  .dist-pill {
    font-size: 11px;
    font-weight: 700;
    font-family: var(--font-mono);
    color: var(--accent);
    flex-shrink: 0;
  }

  .meta {
    font-size: 12px;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .dot {
    margin: 0 3px;
  }

  .badges {
    display: flex;
    flex-wrap: nowrap;
    overflow: hidden;
    gap: 4px;
    margin-top: 3px;
  }

  .badge {
    font-size: 10.5px;
    font-weight: 600;
    padding: 2px 6px;
    border-radius: var(--radius-pill);
    line-height: 1.3;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .tone-good {
    background: var(--status-good-bg);
    color: var(--status-good);
  }

  .tone-warn {
    background: var(--status-warn-bg);
    color: var(--status-warn);
  }

  .tone-danger {
    background: var(--status-danger-bg);
    color: var(--status-danger);
  }

  .tone-neutral {
    background: var(--surface-muted);
    color: var(--text-secondary);
  }

  .tone-accent {
    background: var(--accent-soft);
    color: var(--accent);
  }
</style>
