<script lang="ts">
  import { springsStore } from "../stores/springs.svelte";
  import { uiStore } from "../stores/ui.svelte";

  let compareMode = $state(false);
  let leftIdx = $state(0);
  let rightIdx = $state(1);
  let splitPct = $state(50);

  let currentPhoto = $derived(uiStore.lightboxPhotos[uiStore.lightboxIndex] ?? null);
  let photoUrl = $derived(
    currentPhoto ? springsStore.resolvePhotoUrl(currentPhoto.file_name, false) : null
  );
  let hasMultiple = $derived(uiStore.lightboxPhotos.length > 1);

  let leftPhoto = $derived(uiStore.lightboxPhotos[leftIdx] ?? uiStore.lightboxPhotos[0] ?? null);
  let rightPhoto = $derived(
    uiStore.lightboxPhotos[rightIdx] ??
      uiStore.lightboxPhotos[Math.min(1, uiStore.lightboxPhotos.length - 1)] ??
      null
  );
  let leftUrl = $derived(
    leftPhoto ? springsStore.resolvePhotoUrl(leftPhoto.file_name, false) : null
  );
  let rightUrl = $derived(
    rightPhoto ? springsStore.resolvePhotoUrl(rightPhoto.file_name, false) : null
  );

  $effect(() => {
    if (uiStore.lightboxOpen) {
      compareMode = false;
      leftIdx = 0;
      rightIdx = Math.min(1, Math.max(0, uiStore.lightboxPhotos.length - 1));
      splitPct = 50;
    }
  });

  function photoLabel(idx: number): string {
    const p = uiStore.lightboxPhotos[idx];
    if (!p) return `Фото ${idx + 1}`;
    const parts = [p.taken_at?.slice(0, 10), p.caption].filter(Boolean);
    return parts.length > 0 ? `#${idx + 1} · ${parts.join(" — ")}` : `Фото #${idx + 1}`;
  }
</script>

{#if uiStore.lightboxOpen && currentPhoto}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="lightbox-backdrop"
    role="dialog"
    aria-modal="true"
    aria-label="Просмотр фотографии"
    tabindex="-1"
    onclick={() => uiStore.closeLightbox()}
  >
    <div class="lightbox-inner" role="presentation" onclick={(e) => e.stopPropagation()}>
      <div class="lb-topbar">
        {#if hasMultiple}
          <button
            type="button"
            class="lb-mode-btn"
            class:active={compareMode}
            onclick={() => (compareMode = !compareMode)}
          >
            {compareMode ? "Обычный просмотр" : "Сравнить (Было / Стало)"}
          </button>
        {/if}

        <button
          type="button"
          class="lb-close"
          aria-label="Закрыть (Esc)"
          onclick={() => uiStore.closeLightbox()}
        >
          ×
        </button>
      </div>

      {#if compareMode && hasMultiple && leftUrl && rightUrl}
        <div class="compare-wrap">
          <div class="compare-controls">
            <label>
              <span>Было:</span>
              <select bind:value={leftIdx}>
                {#each uiStore.lightboxPhotos as p, idx (p.id)}
                  <option value={idx}>{photoLabel(idx)}</option>
                {/each}
              </select>
            </label>
            <label>
              <span>Стало:</span>
              <select bind:value={rightIdx}>
                {#each uiStore.lightboxPhotos as p, idx (p.id)}
                  <option value={idx}>{photoLabel(idx)}</option>
                {/each}
              </select>
            </label>
          </div>

          <div class="compare-stage">
            <img src={rightUrl} alt="Стало" class="compare-img" />
            <div class="compare-before" style:clip-path={`inset(0 ${100 - splitPct}% 0 0)`}>
              <img src={leftUrl} alt="Было" class="compare-img" />
            </div>
            <div class="compare-divider" style:left={`${splitPct}%`}>
              <span class="compare-handle">⇄</span>
            </div>
            <span class="badge-side badge-left">Было {leftPhoto?.taken_at?.slice(0, 10) ?? ""}</span>
            <span class="badge-side badge-right">Стало {rightPhoto?.taken_at?.slice(0, 10) ?? ""}</span>
            <input
              type="range"
              min="0"
              max="100"
              bind:value={splitPct}
              class="compare-range"
              aria-label="Ползунок сравнения Было / Стало"
            />
          </div>
        </div>
      {:else}
        {#if hasMultiple}
          <button
            type="button"
            class="lb-nav lb-prev"
            aria-label="Предыдущее фото"
            onclick={() => uiStore.prevPhoto()}
          >
            ‹
          </button>
        {/if}

        <figure class="lb-figure">
          {#if photoUrl}
            <img src={photoUrl} alt={currentPhoto.caption || "Фото родника"} />
          {/if}
          <figcaption class="lb-caption">
            <span class="lb-counter">
              {uiStore.lightboxIndex + 1} / {uiStore.lightboxPhotos.length}
            </span>
            {#if currentPhoto.caption}
              <span>{currentPhoto.caption}</span>
            {/if}
            {#if currentPhoto.taken_at}
              <span class="lb-date">{currentPhoto.taken_at}</span>
            {/if}
          </figcaption>
        </figure>

        {#if hasMultiple}
          <button
            type="button"
            class="lb-nav lb-next"
            aria-label="Следующее фото"
            onclick={() => uiStore.nextPhoto()}
          >
            ›
          </button>
        {/if}
      {/if}
    </div>
  </div>
{/if}

<style>
  .lightbox-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(8, 15, 24, 0.88);
    backdrop-filter: blur(6px);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 80;
    padding: 24px;
  }

  .lightbox-inner {
    position: relative;
    max-width: 92vw;
    max-height: 90vh;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .lb-topbar {
    position: fixed;
    top: 18px;
    right: 22px;
    display: flex;
    align-items: center;
    gap: 10px;
    z-index: 85;
  }

  .lb-mode-btn {
    border: 1px solid rgba(255, 255, 255, 0.28);
    background: rgba(15, 23, 42, 0.75);
    color: #f8fafc;
    font-size: 12.5px;
    font-weight: 600;
    padding: 8px 14px;
    border-radius: var(--radius-pill);
    cursor: pointer;
  }

  .lb-mode-btn.active {
    background: var(--accent);
    border-color: var(--accent-bright);
  }

  .lb-figure {
    margin: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
  }

  .lb-figure img {
    max-width: 82vw;
    max-height: 76vh;
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-lg);
    object-fit: contain;
    background: #000;
  }

  .lb-caption {
    display: flex;
    align-items: center;
    gap: 12px;
    color: #e2e8f0;
    font-size: 13px;
    background: rgba(15, 23, 42, 0.72);
    padding: 6px 14px;
    border-radius: var(--radius-pill);
  }

  .lb-counter {
    font-weight: 600;
    color: var(--accent-bright);
  }

  .lb-date {
    color: #94a3b8;
  }

  .lb-close {
    width: 40px;
    height: 40px;
    border-radius: 50%;
    border: 1px solid rgba(255, 255, 255, 0.22);
    background: rgba(15, 23, 42, 0.65);
    color: #ffffff;
    font-size: 24px;
    line-height: 1;
    cursor: pointer;
  }

  .lb-nav {
    position: fixed;
    top: 50%;
    transform: translateY(-50%);
    width: 44px;
    height: 44px;
    border-radius: 50%;
    border: 1px solid rgba(255, 255, 255, 0.22);
    background: rgba(15, 23, 42, 0.65);
    color: #ffffff;
    font-size: 28px;
    line-height: 1;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .lb-prev {
    left: 20px;
  }

  .lb-next {
    right: 20px;
  }

  .compare-wrap {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
  }

  .compare-controls {
    display: flex;
    gap: 14px;
    flex-wrap: wrap;
    color: #e2e8f0;
    font-size: 12.5px;
  }

  .compare-controls label {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .compare-controls select {
    padding: 5px 9px;
    border-radius: 8px;
    border: 1px solid rgba(255, 255, 255, 0.25);
    background: rgba(15, 23, 42, 0.85);
    color: #f8fafc;
    font-size: 12.5px;
  }

  .compare-stage {
    position: relative;
    width: min(78vw, 900px);
    height: min(70vh, 580px);
    border-radius: var(--radius-md);
    overflow: hidden;
    background: #000;
    box-shadow: var(--shadow-lg);
    user-select: none;
  }

  .compare-img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    pointer-events: none;
  }

  .compare-before {
    position: absolute;
    inset: 0;
  }

  .compare-divider {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    background: #ffffff;
    box-shadow: 0 0 8px rgba(0, 0, 0, 0.7);
    pointer-events: none;
  }

  .compare-handle {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 34px;
    height: 34px;
    border-radius: 50%;
    background: var(--accent);
    border: 2px solid #ffffff;
    color: #ffffff;
    font-size: 14px;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.45);
  }

  .badge-side {
    position: absolute;
    bottom: 12px;
    padding: 4px 10px;
    border-radius: var(--radius-pill);
    background: rgba(15, 23, 42, 0.75);
    color: #ffffff;
    font-size: 12px;
    font-weight: 600;
    pointer-events: none;
  }

  .badge-left {
    left: 12px;
  }

  .badge-right {
    right: 12px;
  }

  .compare-range {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: ew-resize;
    margin: 0;
  }
</style>
