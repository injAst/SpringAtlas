<script lang="ts">
  import type { SpringDto } from "../stores/api";
  import { springsStore } from "../stores/springs.svelte";
  import EmptyState from "./EmptyState.svelte";
  import Skeleton from "./Skeleton.svelte";
  import SpringListItem from "./SpringListItem.svelte";

  interface Props {
    onSelectSpring: (spring: SpringDto) => void;
  }

  let { onSelectSpring }: Props = $props();
  let filtersExpanded = $state(false);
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
        oninput={(e) => springsStore.setQueryDebounced((e.currentTarget as HTMLInputElement).value)}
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
        <strong>{springsStore.springs.length}</strong>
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
    {:else if springsStore.springs.length === 0}
      <EmptyState
        title="Родники не найдены"
        description="Попробуйте изменить поисковый запрос или сбросить фильтры."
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
