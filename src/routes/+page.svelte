<script lang="ts">
  import { openUrl } from "@tauri-apps/plugin-opener";
  import type { StyleSpecification } from "maplibre-gl";
  import { onMount } from "svelte";

  import AboutModal from "../components/AboutModal.svelte";
  import AdminForm from "../components/AdminForm.svelte";
  import AdminLoginModal from "../components/AdminLoginModal.svelte";
  import AdminToolsModal from "../components/AdminToolsModal.svelte";
  import AnalyticsModal from "../components/AnalyticsModal.svelte";
  import DataPacksModal from "../components/DataPacksModal.svelte";
  import Gallery from "../components/Gallery.svelte";
  import OfflineMapsModal from "../components/OfflineMapsModal.svelte";
  import Sidebar from "../components/Sidebar.svelte";
  import SpringCard from "../components/SpringCard.svelte";
  import Toast from "../components/Toast.svelte";
  import WelcomeModal from "../components/WelcomeModal.svelte";
  import { buildPmtilesStyle } from "../map/offline";
  import SpringMap from "../map/SpringMap.svelte";
  import { BASEMAPS, type BasemapId } from "../map/styles";
  import { adminStore } from "../stores/admin.svelte";
  import {
    getAppStats,
    type AppStatsDto,
    type OfflineMapDto,
    type SpringDto,
    type TrackGeoDto,
  } from "../stores/api";
  import { springsStore } from "../stores/springs.svelte";
  import { uiStore } from "../stores/ui.svelte";
  import {
    checkGithubRelease,
    markUpdateChecked,
    shouldAutoCheckUpdate,
    type UpdateCheckResult,
  } from "../stores/updater";
  import "../styles/app.css";

  const BASEMAP_STORAGE_KEY = "springatlas.map.basemap";

  let springMap: SpringMap;
  let activeBasemap: BasemapId = $state("osm");
  let packsModalOpen = $state(false);
  let packsAutoFetch = $state(false);
  let updateBanner = $state<UpdateCheckResult | null>(null);
  let bannerDismissed = $state(false);
  let offlineModalOpen = $state(false);
  let analyticsModalOpen = $state(false);
  let adminToolsModalOpen = $state(false);
  let menuOpen = $state(false);
  let menuWrapEl: HTMLDivElement | undefined = $state();
  let rulerActive = $state(false);
  let activeTrack = $state<TrackGeoDto | null>(null);
  let offlineStyle = $state<StyleSpecification | null>(null);
  let activeOfflineFile = $state<string | null>(null);
  let stats = $state<AppStatsDto | null>(null);
  let brandTapCount = 0;
  let brandTapTimer: ReturnType<typeof setTimeout> | null = null;

  function handleBrandTap() {
    if (adminStore.authenticated) return;
    brandTapCount++;
    if (brandTapTimer) clearTimeout(brandTapTimer);
    brandTapTimer = setTimeout(() => {
      brandTapCount = 0;
    }, 2500);
    if (brandTapCount >= 5) {
      brandTapCount = 0;
      if (brandTapTimer) clearTimeout(brandTapTimer);
      adminStore.openLoginModal();
    }
  }

  async function handleActivateOfflineMap(map: OfflineMapDto, assetUrl: string) {
    try {
      offlineStyle = await buildPmtilesStyle(assetUrl);
      activeOfflineFile = map.file_name;
      activeBasemap = "offline";
    } catch (err) {
      uiStore.pushToast(`Не удалось открыть PMTiles: ${err}`, "error");
    }
  }

  async function refreshStats() {
    try {
      stats = await getAppStats();
    } catch {
      // ignore outside Tauri
    }
  }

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
    if (springsStore.sortedSprings.length === 0) {
      uiStore.pushToast("Нет родников для отображения на карте", "info");
      return;
    }
    springMap?.fitAllSprings(springsStore.sortedSprings);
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

    if (e.key === "Escape") {
      if (menuOpen) {
        menuOpen = false;
      } else if (uiStore.welcomeOpen) {
        uiStore.dismissWelcome();
      } else if (uiStore.aboutOpen) {
        uiStore.aboutOpen = false;
      } else if (adminToolsModalOpen) {
        adminToolsModalOpen = false;
      } else if (analyticsModalOpen) {
        analyticsModalOpen = false;
      } else if (offlineModalOpen) {
        offlineModalOpen = false;
      } else if (packsModalOpen) {
        packsModalOpen = false;
      } else if (rulerActive) {
        rulerActive = false;
      } else if (adminStore.loginModalOpen) {
        adminStore.closeLoginModal();
      } else if (adminStore.pickingLocation || adminStore.formOpen) {
        adminStore.cancelCreation();
      } else if (springsStore.selectedId) {
        springsStore.clearSelection();
      }
    }
  }

  $effect(() => {
    void springsStore.springs;
    refreshStats();
  });

  onMount(() => {
    uiStore.initTheme();
    try {
      const savedBm = localStorage.getItem(BASEMAP_STORAGE_KEY) as BasemapId | null;
      if (savedBm && BASEMAPS.some((b) => b.id === savedBm)) {
        activeBasemap = savedBm;
      }
    } catch {
      // ignore
    }
    springsStore.init();
    adminStore.check();
    refreshStats().then(() => {
      if (stats && shouldAutoCheckUpdate()) {
        checkGithubRelease(stats.app_version)
          .then((res) => {
            markUpdateChecked();
            if (res.hasUpdate || res.hasNewSapx) {
              updateBanner = res;
            }
          })
          .catch(() => {
            // Тихо игнорируем при отсутствии сети
          });
      }
    });
  });
  function handleWindowClick(e: MouseEvent) {
    if (menuOpen && menuWrapEl && !menuWrapEl.contains(e.target as Node)) {
      menuOpen = false;
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} onclick={handleWindowClick} />

<div class="app-shell">
  <SpringMap
    bind:this={springMap}
    springs={springsStore.sortedSprings}
    selectedId={springsStore.selectedId}
    basemap={activeBasemap}
    {offlineStyle}
    track={activeTrack}
    {rulerActive}
    onSelectSpring={handleSelectFromMap}
    onCloseRuler={() => (rulerActive = false)}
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

      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="brand" onclick={handleBrandTap}>
        <span class="brand-logo" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 2.5C12 2.5 5 10.2 5 14.8a7 7 0 0 0 14 0C19 10.2 12 2.5 12 2.5z" />
          </svg>
        </span>
        <strong>SpringAtlas</strong>
        {#if uiStore.adminMode}
          <span class="admin-badge" title="Активен режим редактирования">Редактор</span>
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
        <span class="btn-label">Показать все</span>
      </button>

      <button
        type="button"
        class="fit-btn"
        class:active={rulerActive}
        title="Линейка расстояний на карте"
        onclick={() => (rulerActive = !rulerActive)}
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.4 2.4 0 0 1 0-3.4l2.6-2.6a2.4 2.4 0 0 1 3.4 0Z" />
          <path d="m14.5 12.5 2-2" />
          <path d="m11.5 9.5 2-2" />
          <path d="m8.5 6.5 2-2" />
        </svg>
        <span class="btn-label">Линейка</span>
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
        {#if offlineStyle}
          <button
            type="button"
            class:active={activeBasemap === "offline"}
            onclick={() => (activeBasemap = "offline")}
          >
            Офлайн
          </button>
        {/if}
      </div>

      <select
        class="basemap-select"
        aria-label="Слой карты"
        value={activeBasemap}
        onchange={(e) => {
          const val = (e.currentTarget as HTMLSelectElement).value as BasemapId;
          if (val === "offline") activeBasemap = "offline";
          else switchBasemap(val);
        }}
      >
        {#each BASEMAPS as bm (bm.id)}
          <option value={bm.id}>{bm.label}</option>
        {/each}
        {#if offlineStyle}
          <option value="offline">Офлайн</option>
        {/if}
      </select>

      <button
        type="button"
        class="icon-btn"
        aria-label={uiStore.theme === "dark" ? "Светлая тема" : "Тёмная тема"}
        title={uiStore.theme === "dark" ? "Переключить на светлую тему" : "Переключить на тёмную тему"}
        onclick={() => uiStore.toggleTheme()}
      >
        {#if uiStore.theme === "dark"}
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="5" />
            <line x1="12" y1="1" x2="12" y2="3" />
            <line x1="12" y1="21" x2="12" y2="23" />
            <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
            <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
            <line x1="1" y1="12" x2="3" y2="12" />
            <line x1="21" y1="12" x2="23" y2="12" />
          </svg>
        {:else}
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
          </svg>
        {/if}
      </button>

      {#if adminStore.authenticated}
        <button type="button" class="add-spring-btn" onclick={() => adminStore.startCreateFlow()}>
          + Родник
        </button>
      {/if}

      <div class="menu-wrap" bind:this={menuWrapEl}>
        <button
          type="button"
          class="admin-btn menu-trigger"
          class:active={menuOpen}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          title="Инструменты и настройки"
          onclick={() => (menuOpen = !menuOpen)}
        >
          <span>Меню</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>

        {#if menuOpen}
          <div class="tools-menu" role="menu">
            <div class="menu-section-label">Инструменты</div>
            <button
              type="button"
              role="menuitem"
              onclick={() => {
                menuOpen = false;
                analyticsModalOpen = true;
              }}
            >
              <span>Аналитика и контроль ПДК</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onclick={() => {
                menuOpen = false;
                offlineModalOpen = true;
              }}
            >
              <span>Кэш карты и навигация (GPX)</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onclick={() => {
                menuOpen = false;
                packsModalOpen = true;
              }}
            >
              <span>{adminStore.authenticated ? "Пакеты данных (.sapx / Excel)" : "Обновление каталога (.sapx)"}</span>
            </button>

            {#if adminStore.authenticated}
              <div class="menu-divider"></div>
              <div class="menu-section-label">Администрирование</div>
              <button
                type="button"
                role="menuitem"
                onclick={() => {
                  menuOpen = false;
                  adminToolsModalOpen = true;
                }}
              >
                <span>Управление БД, бэкапы и аудит</span>
              </button>
              <button
                type="button"
                role="menuitem"
                class="menu-danger"
                onclick={() => {
                  menuOpen = false;
                  adminStore.logout();
                }}
              >
                <span>Выйти из режима редактирования</span>
              </button>
            {/if}

            <div class="menu-divider"></div>
            <button
              type="button"
              role="menuitem"
              onclick={() => {
                menuOpen = false;
                uiStore.aboutOpen = true;
              }}
            >
              <span>О программе</span>
            </button>
          </div>
        {/if}
      </div>
    </div>
  </header>

  {#if adminStore.pickingLocation}
    <div class="pick-banner" role="status">
      <span>Кликните по карте, чтобы поставить маркер нового родника</span>
      <button type="button" onclick={() => adminStore.cancelCreation()}>Отмена</button>
    </div>
  {/if}

  {#if updateBanner && !bannerDismissed && !adminStore.pickingLocation && !rulerActive}
    <div class="update-banner" role="status">
      {#if updateBanner.hasUpdate}
        <span>Доступна новая версия <strong>v{updateBanner.latestVersion}</strong></span>
        <button
          type="button"
          class="ub-primary"
          onclick={() => openUrl(updateBanner!.installerUrl ?? updateBanner!.releaseUrl)}
        >
          Скачать
        </button>
      {/if}
      {#if updateBanner.hasNewSapx && updateBanner.sapxAsset}
        <span>Новый пакет каталога: <strong>{updateBanner.sapxAsset.name}</strong></span>
        <button
          type="button"
          class="ub-primary"
          onclick={() => {
            packsAutoFetch = true;
            packsModalOpen = true;
          }}
        >
          Обновить каталог
        </button>
      {/if}
      <button
        type="button"
        class="ub-close"
        aria-label="Скрыть уведомление"
        onclick={() => (bannerDismissed = true)}
      >
        ×
      </button>
    </div>
  {/if}

  {#if activeTrack && !rulerActive && !adminStore.pickingLocation}
    <div class="track-pill" role="status">
      <span>Трек: <strong>{activeTrack.name}</strong> ({activeTrack.distance_km.toFixed(2)} км)</span>
      <button type="button" onclick={() => (activeTrack = null)}>Убрать</button>
    </div>
  {/if}

  {#if uiStore.sidebarOpen}
    <Sidebar onSelectSpring={handleSelectFromList} />
  {/if}

  <SpringCard />
  <AdminForm />
  <AdminLoginModal />
  <DataPacksModal
    openModal={packsModalOpen}
    autoFetchRemote={packsAutoFetch}
    onClose={() => {
      packsModalOpen = false;
      packsAutoFetch = false;
      refreshStats();
    }}
    onRemotePackApplied={() => {
      if (updateBanner) {
        updateBanner = { ...updateBanner, hasNewSapx: false };
      }
    }}
  />
  <OfflineMapsModal
    openModal={offlineModalOpen}
    {activeOfflineFile}
    onClose={() => (offlineModalOpen = false)}
    onActivateOfflineMap={handleActivateOfflineMap}
    onLoadTrack={(t) => (activeTrack = t)}
  />
  <AnalyticsModal openModal={analyticsModalOpen} onClose={() => (analyticsModalOpen = false)} />
  <AdminToolsModal
    openModal={adminToolsModalOpen}
    onClose={() => {
      adminToolsModalOpen = false;
      refreshStats();
    }}
  />
  <AboutModal {stats} />
  <WelcomeModal {stats} onOpenPacks={() => (packsModalOpen = true)} />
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
    gap: 8px;
    min-width: 0;
  }

  .icon-btn {
    flex-shrink: 0;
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
    white-space: nowrap;
  }

  .fit-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    color: var(--text-secondary);
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
    flex-shrink: 0;
    transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
  }

  .fit-btn:hover,
  .fit-btn.active {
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
    white-space: nowrap;
    transition: background 0.14s ease, color 0.14s ease;
  }

  .basemap-select {
    display: none;
    height: 36px;
    padding: 0 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    color: var(--text);
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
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
    padding: 7px 12px;
    border-radius: var(--radius-sm);
    cursor: pointer;
    white-space: nowrap;
    flex-shrink: 0;
    transition: background 0.14s ease, border-color 0.14s ease;
  }

  .admin-btn:hover,
  .admin-btn.active {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent);
  }

  .add-spring-btn {
    border: 1px solid transparent;
    background: var(--accent);
    color: #ffffff;
    font-size: 12.5px;
    font-weight: 700;
    padding: 7px 12px;
    border-radius: var(--radius-sm);
    cursor: pointer;
    white-space: nowrap;
    flex-shrink: 0;
    transition: background 0.14s ease;
  }

  .add-spring-btn:hover {
    background: var(--accent-hover);
  }

  .menu-wrap {
    position: relative;
    flex-shrink: 0;
  }

  .menu-trigger {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .tools-menu {
    position: absolute;
    top: calc(100% + 8px);
    right: 0;
    min-width: 248px;
    padding: 6px;
    border-radius: var(--radius-md);
    background: var(--surface-solid);
    border: 1px solid var(--border-strong);
    box-shadow: var(--shadow-lg);
    display: flex;
    flex-direction: column;
    gap: 2px;
    z-index: 40;
  }

  .menu-section-label {
    font-size: 10.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
    padding: 6px 10px 3px;
  }

  .menu-divider {
    height: 1px;
    background: var(--border);
    margin: 4px 6px;
  }

  .tools-menu button {
    width: 100%;
    border: none;
    background: transparent;
    color: var(--text);
    font-size: 13px;
    font-weight: 500;
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    text-align: left;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: space-between;
    transition: background 0.12s ease, color 0.12s ease;
  }

  .tools-menu button:hover {
    background: var(--accent-soft);
    color: var(--accent);
  }

  .tools-menu button.menu-danger {
    color: var(--status-danger);
  }

  .tools-menu button.menu-danger:hover {
    background: var(--status-danger-bg);
    color: var(--status-danger);
  }

  @media (max-width: 1180px) {
    .fit-btn .btn-label {
      display: none;
    }

    .fit-btn {
      width: 36px;
      height: 36px;
      padding: 0;
      justify-content: center;
    }
  }

  @media (max-width: 980px) {
    .basemap-switcher {
      display: none;
    }

    .basemap-select {
      display: inline-block;
    }
  }

  @media (max-width: 740px) {
    .brand strong {
      display: none;
    }
  }

  .pick-banner {
    position: absolute;
    top: calc(var(--header-h) + 22px);
    left: 50%;
    transform: translateX(-50%);
    padding: 10px 16px;
    border-radius: var(--radius-pill);
    background: #0f172a;
    color: #ffffff;
    box-shadow: var(--shadow-lg);
    display: inline-flex;
    align-items: center;
    gap: 12px;
    font-size: 13px;
    font-weight: 600;
    z-index: 35;
  }

  .pick-banner button {
    border: 1px solid rgba(255, 255, 255, 0.3);
    background: transparent;
    color: #ffffff;
    font-size: 12px;
    font-weight: 600;
    padding: 3px 10px;
    border-radius: var(--radius-pill);
    cursor: pointer;
  }

  .track-pill {
    position: absolute;
    top: calc(var(--header-h) + 22px);
    left: 50%;
    transform: translateX(-50%);
    padding: 8px 14px;
    border-radius: var(--radius-pill);
    background: var(--surface-solid);
    border: 1px solid var(--accent);
    box-shadow: var(--shadow-md);
    display: inline-flex;
    align-items: center;
    gap: 10px;
    font-size: 12.5px;
    z-index: 33;
  }

  .track-pill button {
    border: 1px solid var(--border-strong);
    background: var(--surface-muted);
    color: var(--text);
    font-size: 11.5px;
    font-weight: 600;
    padding: 2px 9px;
    border-radius: var(--radius-pill);
    cursor: pointer;
  }

  .update-banner {
    position: absolute;
    top: calc(var(--header-h) + 20px);
    left: 50%;
    transform: translateX(-50%);
    padding: 7px 12px 7px 14px;
    border-radius: var(--radius-pill);
    background: var(--surface-solid);
    border: 1px solid var(--accent);
    box-shadow: var(--shadow-lg);
    display: inline-flex;
    align-items: center;
    gap: 10px;
    font-size: 12.5px;
    color: var(--text);
    z-index: 34;
    white-space: nowrap;
  }

  .ub-primary {
    border: none;
    background: var(--accent);
    color: #ffffff;
    font-size: 11.5px;
    font-weight: 700;
    padding: 4px 10px;
    border-radius: var(--radius-pill);
    cursor: pointer;
  }

  .ub-primary:hover {
    background: var(--accent-hover);
  }

  .ub-close {
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-size: 16px;
    line-height: 1;
    cursor: pointer;
    padding: 0 2px;
  }
</style>
