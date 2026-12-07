<script lang="ts">
  import { onMount } from "svelte";

  import Gallery from "../components/Gallery.svelte";
  import Sidebar from "../components/Sidebar.svelte";
  import SpringCard from "../components/SpringCard.svelte";
  import Toast from "../components/Toast.svelte";
  import SpringMap from "../map/SpringMap.svelte";
  import { BASEMAPS, type BasemapId } from "../map/styles";
  import type { SpringDto } from "../stores/api";
  import { springsStore } from "../stores/springs.svelte";
  import { uiStore } from "../stores/ui.svelte";
  import "../styles/app.css";

  const BASEMAP_STORAGE_KEY = "springatlas.map.basemap";

  let springMap: SpringMap;
  let activeBasemap: BasemapId = $state("osm");

  function switchBasemap(id: BasemapId) {
    activeBasemap = id;
    try {
      localStorage.setItem(BASEMAP_STORAGE_KEY, id);
    } catch {
      // ignore storage errors
    }
  }

  function handleSelectFromList(spring: SpringDto) {
    springsStore.selectSpring(spring.id);
    springMap?.flyToSpring(spring);
  }

  function handleSelectFromMap(spring: SpringDto) {
    springsStore.selectSpring(spring.id);
  }

  function handleFitAll() {
    if (springsStore.springs.length === 0) {
      uiStore.pushToast("Нет родников для отображения на карте", "info");
      return;
    }
    springMap?.fitAllSprings(springsStore.springs);
  }

  function handleKeydown(e: KeyboardEvent) {
    if (uiStore.lightboxOpen) {
      if (e.key === "Escape") {
        uiStore.closeLightbox();
      } else if (e.key === "ArrowRight") {
        uiStore.nextPhoto();
      } else if (e.key === "ArrowLeft") {
        uiStore.prevPhoto();
      }
      return;
    }

    if (e.key === "Escape" && springsStore.selectedId) {
      springsStore.clearSelection();
    }
  }

  onMount(() => {
    try {
      const savedBm = localStorage.getItem(BASEMAP_STORAGE_KEY) as BasemapId | null;
      if (savedBm && BASEMAPS.some((b) => b.id === savedBm)) {
        activeBasemap = savedBm;
      }
    } catch {
      // ignore
    }
    springsStore.init();
  });
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="app-shell">
  <SpringMap
    bind:this={springMap}
    springs={springsStore.springs}
    selectedId={springsStore.selectedId}
    basemap={activeBasemap}
    onSelectSpring={handleSelectFromMap}
  />

  <header class="topbar">
    <div class="topbar-left">
      <button
        type="button"
        class="icon-btn"
        class:active={uiStore.sidebarOpen}
        aria-label={uiStore.sidebarOpen ? "Скрыть список" : "Показать список"}
        title={uiStore.sidebarOpen ? "Скрыть список" : "Показать список"}
        onclick={() => uiStore.toggleSidebar()}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <line x1="3" y1="6" x2="21" y2="6" />
          <line x1="3" y1="12" x2="21" y2="12" />
          <line x1="3" y1="18" x2="21" y2="18" />
        </svg>
      </button>

      <div class="brand">
        <span class="brand-logo" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 2.5C12 2.5 5 10.2 5 14.8a7 7 0 0 0 14 0C19 10.2 12 2.5 12 2.5z" />
          </svg>
        </span>
        <strong>SpringAtlas</strong>
        {#if uiStore.adminMode}
          <span class="admin-badge">Режим редактирования</span>
        {/if}
      </div>

      <button
        type="button"
        class="fit-btn"
        title="Показать все отфильтрованные родники на карте"
        onclick={handleFitAll}
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <polyline points="15 3 21 3 21 9" />
          <polyline points="9 21 3 21 3 15" />
          <line x1="21" y1="3" x2="14" y2="10" />
          <line x1="3" y1="21" x2="10" y2="14" />
        </svg>
        <span>Показать все</span>
      </button>
    </div>

    <div class="topbar-right">
      <div class="basemap-switcher" role="group" aria-label="Слой карты">
        {#each BASEMAPS as bm (bm.id)}
          <button
            type="button"
            class:active={activeBasemap === bm.id}
            onclick={() => switchBasemap(bm.id)}
          >
            {bm.label}
          </button>
        {/each}
      </div>

      <button
        type="button"
        class="admin-btn"
        onclick={() =>
          uiStore.pushToast("Вход администратора будет подключён на Этапе 4", "info")}
      >
        Администратор
      </button>
    </div>
  </header>

  {#if uiStore.sidebarOpen}
    <Sidebar onSelectSpring={handleSelectFromList} />
  {/if}

  <SpringCard />
  <Gallery />
  <Toast />
</div>

<style>
  .app-shell {
    position: relative;
    width: 100vw;
    height: 100vh;
    overflow: hidden;
  }

  .topbar {
    position: absolute;
    top: 12px;
    left: 14px;
    right: 14px;
    height: var(--header-h);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 0 12px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-md);
    backdrop-filter: blur(12px);
    z-index: 25;
  }

  .topbar-left,
  .topbar-right {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .icon-btn {
    width: 36px;
    height: 36px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface-solid);
    color: var(--text-secondary);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
  }

  .icon-btn:hover,
  .icon-btn.active {
    background: var(--accent-soft);
    border-color: rgba(14, 116, 144, 0.35);
    color: var(--accent);
  }

  .brand {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    font-size: 15px;
  }

  .brand-logo {
    width: 28px;
    height: 28px;
    border-radius: 9px;
    background: linear-gradient(135deg, var(--accent), var(--accent-bright));
    color: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .admin-badge {
    font-size: 11.5px;
    font-weight: 700;
    padding: 3px 9px;
    border-radius: var(--radius-pill);
    background: var(--status-warn-bg);
    color: var(--status-warn);
  }

  .fit-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 11px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    color: var(--text-secondary);
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
  }

  .fit-btn:hover {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent);
  }

  .basemap-switcher {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 3px;
    border-radius: var(--radius-md);
    background: var(--surface-muted);
    border: 1px solid var(--border);
  }

  .basemap-switcher button {
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-size: 12.5px;
    font-weight: 600;
    padding: 5px 10px;
    border-radius: 9px;
    cursor: pointer;
    transition: background 0.14s ease, color 0.14s ease;
  }

  .basemap-switcher button:hover {
    color: var(--text);
  }

  .basemap-switcher button.active {
    background: var(--accent);
    color: #ffffff;
  }

  .admin-btn {
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    color: var(--text);
    font-size: 12.5px;
    font-weight: 600;
    padding: 7px 13px;
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition: background 0.14s ease, border-color 0.14s ease;
  }

  .admin-btn:hover {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent);
  }
</style>
