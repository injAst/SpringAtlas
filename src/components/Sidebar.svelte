<script lang="ts">
  import { adminStore } from "../stores/admin.svelte";
  import type { SpringDto } from "../stores/api";
  import { springsStore } from "../stores/springs.svelte";
  import { uiStore } from "../stores/ui.svelte";
  import EmptyState from "./EmptyState.svelte";
  import Skeleton from "./Skeleton.svelte";
  import SpringListItem from "./SpringListItem.svelte";

  interface Props {
    onSelectSpring: (spring: SpringDto) => void;
  }

  let { onSelectSpring }: Props = $props();
  let filtersExpanded = $state(false);

  function handleSearchInput(el: HTMLInputElement) {
    if (el.value.trim().toLowerCase() === "/admin") {
      el.value = "";
      el.blur();
      springsStore.setQueryDebounced("");
      if (adminStore.authenticated) {
        uiStore.pushToast("Вы уже в режиме редактирования", "info");
      } else {
        adminStore.openLoginModal();
      }
      return;
    }
    springsStore.setQueryDebounced(el.value);
  }
</script>

<aside class="sidebar" aria-label="Каталог и фильтры родников">
  <div class="sidebar-top">
    <div class="search-box">
      <svg class="search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <circle cx="11" cy="11" r="8" />
        <path d="m21 21-4.3-4.3" />
      </svg>
      <input
        type="search"
        placeholder="Поиск по названию, тегам, селу…"
        value={springsStore.query}
        oninput={(e) => handleSearchInput(e.currentTarget as HTMLInputElement)}
      />
      {#if springsStore.query}
        <button
          type="button"
          class="clear-btn"
          aria-label="Очистить поиск"
          onclick={() => springsStore.setQueryDebounced("")}
        >
          ×
        </button>
      {/if}
    </div>

    <div class="filter-bar">
      <button
        type="button"
        class="filter-toggle"
        class:active={filtersExpanded || springsStore.hasActiveFilters}
        onclick={() => (filtersExpanded = !filtersExpanded)}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
        </svg>
        <span>Фильтры</span>
      </button>

      <button
        type="button"
        class="fav-filter-btn"
        class:active={springsStore.onlyFavorites}
        title={springsStore.onlyFavorites ? "Показать все родники" : "Показать только избранные"}
        aria-label="Только избранные"
        onclick={() => (springsStore.onlyFavorites = !springsStore.onlyFavorites)}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill={springsStore.onlyFavorites ? "currentColor" : "none"}
          stroke="currentColor"
          stroke-width="2"
        >
          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
        </svg>
      </button>

      <select
        class="sort-select"
        aria-label="Сортировка списка"
        bind:value={springsStore.sortBy}
      >
        <option value="name">А–Я</option>
        <option value="nearest">Ближайшие</option>
        <option value="date">По дате</option>
        <option value="measurements">По замерам</option>
      </select>

      <span class="count-label">
        <strong>{springsStore.sortedSprings.length}</strong>
      </span>

      {#if springsStore.hasActiveFilters}
        <button type="button" class="reset-link" onclick={() => springsStore.resetFilters()}>
          Сбросить
        </button>
      {/if}
    </div>

    {#if filtersExpanded}
      <div class="filters-panel">
        <label class="field">
          <span>Район</span>
          <select
            bind:value={springsStore.district}
            onchange={() => springsStore.applyFilters()}
          >
            <option value="">Все районы</option>
            {#each springsStore.allDistricts as d (d)}
              <option value={d}>{d}</option>
            {/each}
          </select>
        </label>

        <div class="field-row">
          <label class="field">
            <span>Обустройство</span>
            <select
              bind:value={springsStore.captage}
              onchange={() => springsStore.applyFilters()}
            >
              <option value="">Любое</option>
              {#each springsStore.allCaptages as c (c)}
                <option value={c}>{c}</option>
              {/each}
            </select>
          </label>

          <label class="field">
            <span>Состояние</span>
            <select
              bind:value={springsStore.sanitaryState}
              onchange={() => springsStore.applyFilters()}
            >
              <option value="">Любое</option>
              {#each springsStore.allSanitaryStates as st (st)}
                <option value={st}>{st}</option>
              {/each}
            </select>
          </label>
        </div>

        <label class="checkbox-row">
          <input
            type="checkbox"
            bind:checked={springsStore.onlyWithMeasurements}
            onchange={() => springsStore.applyFilters()}
          />
          <span>Только с гидрологическими замерами</span>
        </label>
      </div>
    {/if}
  </div>

  <div class="sidebar-list">
    {#if springsStore.loading}
      <Skeleton rows={6} />
    {:else if springsStore.loadError}
      <EmptyState
        title="Ошибка загрузки данных"
        description={springsStore.loadError}
        actionLabel="Повторить"
        onAction={() => springsStore.loadSprings()}
      />
    {:else if springsStore.sortedSprings.length === 0}
      <EmptyState
        title={springsStore.onlyFavorites ? "В избранном пока пусто" : "Родники не найдены"}
        description={springsStore.onlyFavorites
          ? "Нажмите на звёздочку в паспорте родника, чтобы добавить его в избранное."
          : "Попробуйте изменить поисковый запрос или сбросить фильтры."}
        actionLabel={springsStore.hasActiveFilters ? "Сбросить фильтры" : ""}
        onAction={() => springsStore.resetFilters()}
      />
    {:else}
      {#each springsStore.sortedSprings as spring (spring.id)}
        <SpringListItem
          {spring}
          selected={springsStore.selectedId === spring.id}
          distanceKm={springsStore.sortBy === "nearest" ? springsStore.distanceKmTo(spring) : null}
          onSelect={onSelectSpring}
        />
      {/each}
    {/if}
  </div>
</aside>

<style>
  .sidebar {
    position: absolute;
    top: calc(var(--header-h) + 22px);
    left: 14px;
    bottom: 14px;
    width: var(--sidebar-w);
    max-width: calc(100vw - 28px);
    display: flex;
    flex-direction: column;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-md);
    backdrop-filter: blur(12px);
    z-index: 15;
    overflow: hidden;
  }

  .sidebar-top {
    padding: 12px 12px 10px;
    border-bottom: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .search-box {
    position: relative;
    display: flex;
    align-items: center;
  }

  .search-icon {
    position: absolute;
    left: 11px;
    color: var(--text-muted);
    pointer-events: none;
  }

  .search-box input {
    width: 100%;
    padding: 9px 30px 9px 34px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    font-size: 13.5px;
    outline: none;
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
  }

  .search-box input:focus {
    border-color: var(--accent);
    box-shadow: 0 0 0 3px var(--accent-soft);
  }

  .clear-btn {
    position: absolute;
    right: 8px;
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-size: 18px;
    line-height: 1;
    cursor: pointer;
    padding: 2px 5px;
  }

  .filter-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12.5px;
  }

  .filter-toggle {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    color: var(--text-secondary);
    font-weight: 600;
    cursor: pointer;
    transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
  }

  .filter-toggle.active {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent);
  }

  .fav-filter-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 29px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    color: var(--text-muted);
    cursor: pointer;
    flex-shrink: 0;
    transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
  }

  .fav-filter-btn:hover {
    color: #f59e0b;
    border-color: rgba(245, 158, 11, 0.5);
  }

  .fav-filter-btn.active {
    background: rgba(245, 158, 11, 0.14);
    border-color: rgba(245, 158, 11, 0.55);
    color: #f59e0b;
  }

  .count-label {
    color: var(--text-muted);
    margin-left: auto;
  }

  .sort-select {
    padding: 4px 7px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    color: var(--text-secondary);
    font-size: 12px;
    font-weight: 600;
    outline: none;
    cursor: pointer;
  }

  .reset-link {
    border: none;
    background: transparent;
    color: var(--accent);
    font-weight: 600;
    cursor: pointer;
    padding: 2px 4px;
  }

  .reset-link:hover {
    text-decoration: underline;
  }

  .filters-panel {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px;
    border-radius: var(--radius-md);
    background: var(--surface-muted);
  }

  .field-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--text-muted);
  }

  .field select {
    padding: 6px 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    color: var(--text);
    font-size: 12.5px;
    font-weight: 500;
    outline: none;
  }

  .checkbox-row {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12.5px;
    color: var(--text-secondary);
    cursor: pointer;
    user-select: none;
    margin-top: 2px;
  }

  .sidebar-list {
    flex: 1;
    overflow-y: auto;
    padding: 8px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
</style>
