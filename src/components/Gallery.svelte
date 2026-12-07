<script lang="ts">
  import { springsStore } from "../stores/springs.svelte";
  import { uiStore } from "../stores/ui.svelte";

  let currentPhoto = $derived(uiStore.lightboxPhotos[uiStore.lightboxIndex] ?? null);
  let photoUrl = $derived(
    currentPhoto ? springsStore.resolvePhotoUrl(currentPhoto.file_name, false) : null
  );
  let hasMultiple = $derived(uiStore.lightboxPhotos.length > 1);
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
      <button
        type="button"
        class="lb-close"
        aria-label="Закрыть (Esc)"
        onclick={() => uiStore.closeLightbox()}
      >
        ×
      </button>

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
    </div>
  </div>
{/if}

<style>
  .lightbox-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(8, 15, 24, 0.86);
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
    position: fixed;
    top: 18px;
    right: 22px;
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
</style>
