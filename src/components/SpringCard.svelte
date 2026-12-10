<script lang="ts">
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { adminStore } from "../stores/admin.svelte";
  import { addMeasurement, deleteMeasurement, deleteSpring } from "../stores/api";
  import { checkPdk } from "../stores/pdk";
  import { exportDesktopSpringPosterPng } from "../stores/poster";
  import { getSanitaryTone, springsStore } from "../stores/springs.svelte";
  import { uiStore } from "../stores/ui.svelte";
  import MeasurementChart from "./MeasurementChart.svelte";
  import Skeleton from "./Skeleton.svelte";

  type TabId = "overview" | "measurements";
  let activeTab = $state<TabId>("overview");
  let confirmDelete = $state(false);
  let deleting = $state(false);
  let coverBroken = $state(false);

  // Поля формы добавления замера
  let showAddMeasurement = $state(false);
  let mDate = $state(new Date().toISOString().slice(0, 10));
  let mParam = $state("temp_c");
  let mValue = $state("");
  let mUnit = $state("°C");
  let mMethod = $state("полевой прибор");
  let mAuthor = $state("");
  let mSaving = $state(false);

  const PARAM_UNITS: Record<string, string> = {
    temp_c: "°C",
    ph: "pH",
    ec_us: "мкСм/см",
    debit_lps: "л/с",
    nitrate_mgl: "мг/л",
    hardness: "°Ж",
    tds_mgl: "мг/л",
  };

  function handleParamChange() {
    mUnit = PARAM_UNITS[mParam] ?? "";
  }

  async function handleAddMeasurement(e: SubmitEvent) {
    e.preventDefault();
    if (!spring) return;
    const num = Number(mValue.replace(",", "."));
    if (!Number.isFinite(num)) {
      uiStore.pushToast("Введите корректное числовое значение замера", "error");
      return;
    }
    mSaving = true;
    try {
      await addMeasurement(spring.id, {
        measured_at: mDate,
        parameter: mParam,
        value: num,
        unit: mUnit,
        method: mMethod,
        author: mAuthor,
      });
      mValue = "";
      showAddMeasurement = false;
      await springsStore.selectSpring(spring.id);
      await springsStore.loadSprings();
      uiStore.pushToast("Замер добавлен", "success");
    } catch (err) {
      uiStore.pushToast(`Ошибка добавления замера: ${err}`, "error");
    } finally {
      mSaving = false;
    }
  }

  async function handleDeleteMeasurement(id: string) {
    if (!spring) return;
    try {
      await deleteMeasurement(id);
      await springsStore.selectSpring(spring.id);
      await springsStore.loadSprings();
      uiStore.pushToast("Замер удалён", "info");
    } catch (err) {
      uiStore.pushToast(`Ошибка удаления замера: ${err}`, "error");
    }
  }

  async function handleDeleteSpring() {
    if (!spring) return;
    deleting = true;
    try {
      const deletedName = spring.name;
      await deleteSpring(spring.id);
      confirmDelete = false;
      springsStore.clearSelection();
      await springsStore.loadSprings();
      uiStore.pushToast(`Родник «${deletedName}» скрыт (мягкое удаление)`, "info");
    } catch (err) {
      uiStore.pushToast(`Ошибка удаления: ${err}`, "error");
    } finally {
      deleting = false;
    }
  }

  let full = $derived(springsStore.selectedFull);
  let spring = $derived(full?.spring ?? null);
  let photos = $derived(full?.photos ?? []);
  let measurements = $derived(full?.measurements ?? []);
  let tone = $derived(spring ? getSanitaryTone(spring.sanitary_state) : "neutral");

  let coverUrl = $derived(
    spring ? springsStore.resolvePhotoUrl(spring.cover_photo_file, true) : null
  );

  // Сброс флага битого фото при смене URL обложки
  $effect(() => {
    void coverUrl;
    coverBroken = false;
  });

  // Сброс вкладки при смене родника
  $effect(() => {
    if (springsStore.selectedId) {
      activeTab = "overview";
      confirmDelete = false;
      showAddMeasurement = false;
      coverBroken = false;
    }
  });

  const PARAM_LABELS: Record<string, string> = {
    temp_c: "Температура воды",
    ph: "Кислотность (pH)",
    ec_us: "Электропроводность",
    debit_lps: "Дебит",
    nitrate_mgl: "Нитраты",
    hardness: "Жёсткость",
    tds_mgl: "Минерализация (TDS)",
  };

  function formatParam(code: string): string {
    return PARAM_LABELS[code] ?? code;
  }

  async function copyCoords() {
    if (!spring) return;
    const text = `${spring.lat.toFixed(6)}, ${spring.lon.toFixed(6)}`;
    try {
      await navigator.clipboard.writeText(text);
      uiStore.pushToast(`Координаты скопированы: ${text}`, "success");
    } catch {
      uiStore.pushToast("Не удалось скопировать координаты в буфер", "error");
    }
  }

  async function shareSpring() {
    if (!spring) return;
    const mapLink = `https://yandex.ru/maps/?pt=${spring.lon.toFixed(6)},${spring.lat.toFixed(6)}&z=15&l=map`;
    const loc = [spring.district, spring.nearest_settlement].filter(Boolean).join(" · ");
    const lines = [
      `💧 ${spring.name}`,
      loc ? `📍 ${loc}` : "",
      spring.sanitary_state ? `Состояние: ${spring.sanitary_state}` : "",
      `Координаты: ${spring.lat.toFixed(6)}, ${spring.lon.toFixed(6)}`,
      `Карта: ${mapLink}`,
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      uiStore.pushToast("Карточка родника скопирована — можно отправить в мессенджер", "success");
    } catch {
      uiStore.pushToast("Не удалось скопировать текст в буфер", "error");
    }
  }

  function filterByTag(tag: string) {
    springsStore.resetFilters();
    springsStore.query = tag;
    springsStore.loadSprings();
    uiStore.sidebarOpen = true;
    uiStore.pushToast(`Поиск по тегу #${tag}`, "info");
  }

  async function exportPoster() {
    if (!spring) return;
    try {
      const origUrl = springsStore.resolvePhotoUrl(spring.cover_photo_file, false) || coverUrl;
      const fileName = await exportDesktopSpringPosterPng(spring, measurements, origUrl);
      uiStore.pushToast(`Постер сохранён: ${fileName}`, "success");
    } catch (err) {
      uiStore.pushToast(`Не удалось создать постер: ${err}`, "error");
    }
  }

  async function openInYandexNavigator() {
    if (!spring) return;
    const url = `https://yandex.ru/maps/?pt=${spring.lon.toFixed(6)},${spring.lat.toFixed(6)}&z=15&l=map`;
    try {
      await openUrl(url);
    } catch {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  }

  function parseTags(raw: string): string[] {
    return raw
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
  }
</script>

{#if springsStore.selectedId && !adminStore.formOpen}
  <section class="spring-card" aria-label="Паспорт родника">
    {#if springsStore.loadingDetails || !spring}
      <div class="card-loading">
        <div class="card-loading-header">
          <strong>Загрузка паспорта…</strong>
          <button
            type="button"
            class="icon-close"
            aria-label="Закрыть"
            onclick={() => springsStore.clearSelection()}
          >
            ×
          </button>
        </div>
        <Skeleton rows={4} />
      </div>
    {:else}
      <div class="hero">
        {#if coverUrl && !coverBroken}
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
          <img
            src={coverUrl}
            alt={spring.name}
            class="hero-img"
            onerror={() => (coverBroken = true)}
            onclick={() => uiStore.openLightbox(photos, 0)}
          />
        {:else}
          <div class="hero-placeholder">
            <svg width="42" height="42" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 2.5C12 2.5 5 10.2 5 14.8a7 7 0 0 0 14 0C19 10.2 12 2.5 12 2.5z" />
            </svg>
            <span>Фотографии пока не добавлены</span>
          </div>
        {/if}

        <button
          type="button"
          class="hero-fav"
          class:active={springsStore.isFavorite(spring.id)}
          aria-label={springsStore.isFavorite(spring.id) ? "Убрать из избранного" : "Добавить в избранное"}
          title={springsStore.isFavorite(spring.id) ? "Убрать из избранного" : "Добавить в избранное"}
          onclick={() => {
            if (!spring) return;
            const added = springsStore.toggleFavorite(spring.id);
            uiStore.pushToast(
              added ? "Добавлено в избранное" : "Убрано из избранного",
              added ? "success" : "info"
            );
          }}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill={springsStore.isFavorite(spring.id) ? "currentColor" : "none"}
            stroke="currentColor"
            stroke-width="2"
          >
            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
          </svg>
        </button>

        <button
          type="button"
          class="hero-close"
          aria-label="Закрыть паспорт (Esc)"
          onclick={() => springsStore.clearSelection()}
        >
          ×
        </button>

        {#if spring.sanitary_state}
          <span class="hero-status tone-{tone}">{spring.sanitary_state}</span>
        {/if}
      </div>

      <div class="card-head">
        <h2>{spring.name}</h2>
        {#if spring.alt_names}
          <p class="alt-names">{spring.alt_names}</p>
        {/if}
        <p class="location">
          {spring.district || "Район не указан"}
          {#if spring.nearest_settlement}
            · {spring.nearest_settlement}
          {/if}
        </p>
      </div>

      {#if photos.length > 1}
        <div class="gallery-strip">
          {#each photos as photo, idx (photo.id)}
            {@const pUrl = springsStore.resolvePhotoUrl(photo.file_name, true)}
            {#if pUrl}
              <button
                type="button"
                class="strip-thumb"
                title={photo.caption || `Фото ${idx + 1}`}
                onclick={() => uiStore.openLightbox(photos, idx)}
              >
                <img src={pUrl} alt={photo.caption || `Фото ${idx + 1}`} />
              </button>
            {/if}
          {/each}
          <button
            type="button"
            class="strip-compare-btn"
            title="Сравнить фотографии разных лет (Было / Стало)"
            onclick={() => uiStore.openLightbox(photos, 0)}
          >
            Было / Стало
          </button>
        </div>
      {/if}

      <div class="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "overview"}
          class:active={activeTab === "overview"}
          onclick={() => (activeTab = "overview")}
        >
          Паспорт
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "measurements"}
          class:active={activeTab === "measurements"}
          onclick={() => (activeTab = "measurements")}
        >
          Замеры ({measurements.length})
        </button>
      </div>

      <div class="card-body">
        {#if activeTab === "overview"}
          <p class="description">
            {spring.description || "Описание родника пока не заполнено."}
          </p>

          {#if spring.threats}
            <div class="alert-box">
              <strong>Угрозы и замечания:</strong>
              <span>{spring.threats}</span>
            </div>
          {/if}

          {#if parseTags(spring.tags).length > 0}
            <div class="tags-row">
              {#each parseTags(spring.tags) as tag (tag)}
                <button
                  type="button"
                  class="tag-chip"
                  title={`Показать все родники с тегом #${tag}`}
                  onclick={() => filterByTag(tag)}
                >
                  #{tag}
                </button>
              {/each}
            </div>
          {/if}

          <dl class="spec-grid">
            <div class="spec-row">
              <dt>Тип родника</dt>
              <dd>{spring.spring_type || "—"}</dd>
            </div>
            <div class="spec-row">
              <dt>Обустройство (каптаж)</dt>
              <dd>{spring.captage || "—"}</dd>
            </div>
            <div class="spec-row">
              <dt>Санитарное состояние</dt>
              <dd>{spring.sanitary_state || "—"}</dd>
            </div>
            <div class="spec-row">
              <dt>Использование</dt>
              <dd>{spring.usage || "—"}</dd>
            </div>
            <div class="spec-row">
              <dt>Сезонность</dt>
              <dd>{spring.seasonality || "—"}</dd>
            </div>
            <div class="spec-row">
              <dt>Ближайший н.п.</dt>
              <dd>{spring.nearest_settlement || "—"}</dd>
            </div>
          </dl>

          <div class="coords-card">
            <div class="coords-head">
              <span class="coords-label">Координаты WGS-84</span>
              <button type="button" class="coords-copy-btn" onclick={copyCoords}>
                Копировать
              </button>
            </div>
            <code class="coords-val">{spring.lat.toFixed(6)}, {spring.lon.toFixed(6)}</code>
          </div>

          <div class="meta-footer">
            {#if spring.survey_date}
              <span>Обследован: {spring.survey_date}</span>
            {/if}
            {#if spring.source}
              <span>Источник: {spring.source}</span>
            {/if}
          </div>
        {:else if activeTab === "measurements"}
          {#if adminStore.authenticated}
            <div class="m-admin-bar">
              <button
                type="button"
                class="m-add-btn"
                onclick={() => (showAddMeasurement = !showAddMeasurement)}
              >
                {showAddMeasurement ? "Скрыть форму" : "+ Добавить замер"}
              </button>
            </div>

            {#if showAddMeasurement}
              <form class="m-form" onsubmit={handleAddMeasurement}>
                <div class="m-form-grid">
                  <input type="date" bind:value={mDate} required />
                  <select bind:value={mParam} onchange={handleParamChange}>
                    {#each Object.entries(PARAM_LABELS) as [code, label] (code)}
                      <option value={code}>{label}</option>
                    {/each}
                  </select>
                </div>
                <div class="m-form-grid">
                  <input type="text" bind:value={mValue} placeholder="Значение (напр. 6.5)" required />
                  <input type="text" bind:value={mUnit} placeholder="Ед. изм." required />
                </div>
                <div class="m-form-grid">
                  <input type="text" bind:value={mMethod} placeholder="Метод" />
                  <input type="text" bind:value={mAuthor} placeholder="Автор" />
                </div>
                <button type="submit" class="btn-primary m-submit" disabled={mSaving}>
                  {mSaving ? "Сохранение…" : "Сохранить замер"}
                </button>
              </form>
            {/if}
          {/if}

          {#if measurements.length === 0}
            <p class="muted-note">Гидрологические замеры для этого родника пока не внесены.</p>
          {:else}
            <MeasurementChart {measurements} paramLabels={PARAM_LABELS} />
            <table class="m-table">
              <thead>
                <tr>
                  <th>Дата</th>
                  <th>Показатель</th>
                  <th>Значение</th>
                  {#if adminStore.authenticated}
                    <th></th>
                  {/if}
                </tr>
              </thead>
              <tbody>
                {#each measurements as m (m.id)}
                  {@const pdk = checkPdk(m.parameter, m.value)}
                  <tr class:pdk-row-alert={pdk?.violated}>
                    <td class="mono">{m.measured_at}</td>
                    <td>{formatParam(m.parameter)}</td>
                    <td class="val">
                      <strong>{m.value}</strong>
                      <span>{m.unit}</span>
                      {#if pdk?.violated}
                        <span class="pdk-badge" title={pdk.title}>{pdk.badge}</span>
                      {/if}
                    </td>
                    {#if adminStore.authenticated}
                      <td class="del-cell">
                        <button
                          type="button"
                          class="del-x"
                          title="Удалить замер"
                          onclick={() => handleDeleteMeasurement(m.id)}
                        >
                          ×
                        </button>
                      </td>
                    {/if}
                  </tr>
                {/each}
              </tbody>
            </table>
          {/if}
        {/if}
      </div>

      {#if adminStore.authenticated && full}
        <div class="admin-card-bar">
          {#if confirmDelete}
            <span class="confirm-text">Удалить родник?</span>
            <button type="button" class="btn-danger" disabled={deleting} onclick={handleDeleteSpring}>
              {deleting ? "…" : "Да, скрыть"}
            </button>
            <button type="button" class="btn-secondary-sm" onclick={() => (confirmDelete = false)}>
              Отмена
            </button>
          {:else}
            <button
              type="button"
              class="btn-secondary-sm"
              onclick={() => adminStore.openEditForm(full)}
            >
              Редактировать
            </button>
            <button type="button" class="btn-danger-outline" onclick={() => (confirmDelete = true)}>
              Удалить
            </button>
          {/if}
        </div>
      {/if}

      <footer class="card-actions">
        <button type="button" class="btn-secondary" onclick={shareSpring}>
          Поделиться
        </button>
        <button type="button" class="btn-secondary" title="Сохранить карточку-постер PNG" onclick={exportPoster}>
          Постер PNG
        </button>
        <button type="button" class="btn-secondary" onclick={() => window.print()}>
          PDF
        </button>
        <button type="button" class="btn-primary" onclick={openInYandexNavigator}>
          Навигатор
        </button>
      </footer>
    {/if}
  </section>

  <!-- Развёрнутый печатный шаблон А4 (виден только в @media print) -->
  {#if spring}
    <article class="print-passport" aria-hidden="true">
      <header class="pp-header">
        <div>
          <span class="pp-eyebrow">SpringAtlas · Паспорт родника</span>
          <h1>{spring.name}</h1>
          {#if spring.alt_names}
            <p class="pp-alt">{spring.alt_names}</p>
          {/if}
          <p class="pp-loc">
            {spring.district || "Район не указан"}{spring.nearest_settlement ? ` · ${spring.nearest_settlement}` : ""}
          </p>
        </div>
        <div class="pp-coords">
          <strong>Координаты WGS-84</strong>
          <code>{spring.lat.toFixed(6)}, {spring.lon.toFixed(6)}</code>
        </div>
      </header>

      {#if coverUrl && !coverBroken}
        <img src={coverUrl} alt={spring.name} class="pp-cover" />
      {/if}

      <section class="pp-section">
        <h2>Описание</h2>
        <p>{spring.description || "Описание не заполнено."}</p>
        {#if spring.threats}
          <p class="pp-threats"><strong>Угрозы и замечания:</strong> {spring.threats}</p>
        {/if}
      </section>

      <section class="pp-section">
        <h2>Характеристики</h2>
        <table class="pp-table">
          <tbody>
            <tr><th>Тип родника</th><td>{spring.spring_type || "—"}</td><th>Обустройство</th><td>{spring.captage || "—"}</td></tr>
            <tr><th>Санитарное состояние</th><td>{spring.sanitary_state || "—"}</td><th>Сезонность</th><td>{spring.seasonality || "—"}</td></tr>
            <tr><th>Использование</th><td>{spring.usage || "—"}</td><th>Дата обследования</th><td>{spring.survey_date || "—"}</td></tr>
            <tr><th>Источник данных</th><td colspan="3">{spring.source || "—"}</td></tr>
          </tbody>
        </table>
      </section>

      {#if measurements.length > 0}
        <section class="pp-section">
          <h2>История гидрологических замеров</h2>
          <table class="pp-table">
            <thead>
              <tr><th>Дата</th><th>Показатель</th><th>Значение</th><th>Метод / Автор</th></tr>
            </thead>
            <tbody>
              {#each measurements as m (m.id)}
                <tr>
                  <td>{m.measured_at}</td>
                  <td>{formatParam(m.parameter)}</td>
                  <td><strong>{m.value}</strong> {m.unit}</td>
                  <td>{[m.method, m.author].filter(Boolean).join(" · ") || "—"}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </section>
      {/if}
    </article>
  {/if}
{/if}

<style>
  .spring-card {
    position: absolute;
    top: calc(var(--header-h) + 22px);
    right: 14px;
    bottom: 14px;
    width: var(--card-w);
    max-width: calc(100vw - 28px);
    display: flex;
    flex-direction: column;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-lg);
    backdrop-filter: blur(12px);
    z-index: 20;
    overflow: hidden;
  }

  .card-loading {
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .card-loading-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .icon-close {
    border: none;
    background: transparent;
    font-size: 22px;
    cursor: pointer;
    color: var(--text-muted);
  }

  .hero {
    position: relative;
    height: 158px;
    flex-shrink: 0;
    background: linear-gradient(135deg, #0e7490, #14b8a6);
    overflow: hidden;
  }

  .hero-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    cursor: zoom-in;
    display: block;
  }

  .hero-placeholder {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    color: rgba(255, 255, 255, 0.92);
    font-size: 12.5px;
  }

  .hero-fav {
    position: absolute;
    top: 10px;
    right: 50px;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    border: none;
    background: rgba(15, 23, 42, 0.56);
    color: #ffffff;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: background 0.15s ease, color 0.15s ease, transform 0.12s ease;
  }

  .hero-fav:hover {
    background: rgba(15, 23, 42, 0.78);
  }

  .hero-fav:active {
    transform: scale(0.92);
  }

  .hero-fav.active {
    color: #f59e0b;
    background: rgba(15, 23, 42, 0.76);
  }

  .hero-close {
    position: absolute;
    top: 10px;
    right: 10px;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    border: none;
    background: rgba(15, 23, 42, 0.56);
    color: #ffffff;
    font-size: 20px;
    line-height: 1;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .hero-close:hover {
    background: rgba(15, 23, 42, 0.78);
  }

  .hero-status {
    position: absolute;
    left: 12px;
    bottom: 10px;
    font-size: 11.5px;
    font-weight: 700;
    padding: 4px 10px;
    border-radius: var(--radius-pill);
    background: var(--surface-solid);
    box-shadow: var(--shadow-sm);
  }

  .hero-status.tone-good {
    color: var(--status-good);
  }

  .hero-status.tone-warn {
    color: var(--status-warn);
  }

  .hero-status.tone-danger {
    color: var(--status-danger);
  }

  .card-head {
    padding: 14px 16px 10px;
  }

  .card-head h2 {
    margin: 0;
    font-size: 17px;
    font-weight: 700;
    line-height: 1.25;
  }

  .alt-names {
    margin: 3px 0 0;
    font-size: 12.5px;
    color: var(--text-muted);
  }

  .location {
    margin: 5px 0 0;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--accent);
  }

  .gallery-strip {
    display: flex;
    gap: 6px;
    padding: 0 16px 10px;
    overflow-x: auto;
  }

  .strip-thumb {
    width: 52px;
    height: 52px;
    border-radius: var(--radius-sm);
    overflow: hidden;
    border: 1px solid var(--border);
    padding: 0;
    cursor: pointer;
    flex-shrink: 0;
  }

  .strip-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .strip-compare-btn {
    padding: 0 10px;
    border-radius: var(--radius-sm);
    border: 1px dashed var(--accent);
    background: var(--accent-soft);
    color: var(--accent);
    font-size: 11px;
    font-weight: 700;
    cursor: pointer;
    flex-shrink: 0;
  }

  .tabs {
    display: flex;
    justify-content: flex-start;
    border-bottom: 1px solid var(--border);
    padding: 0 16px;
    gap: 18px;
    flex-shrink: 0;
  }

  .tabs button {
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-size: 12px;
    font-weight: 600;
    padding: 9px 5px;
    border-bottom: 2px solid transparent;
    cursor: pointer;
    white-space: nowrap;
    transition: color 0.14s ease, border-color 0.14s ease;
  }

  .tabs button:hover {
    color: var(--text);
  }

  .tabs button.active {
    color: var(--accent);
    border-bottom-color: var(--accent);
  }

  .card-body {
    flex: 1;
    overflow-y: auto;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .description {
    margin: 0;
    font-size: 13.5px;
    line-height: 1.55;
    color: var(--text-secondary);
    word-break: break-word;
  }

  .alert-box {
    padding: 10px 12px;
    border-radius: var(--radius-md);
    background: var(--status-danger-bg);
    border: 1px solid rgba(220, 38, 38, 0.22);
    color: var(--status-danger);
    font-size: 12.5px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .tags-row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .tag-chip {
    border: 1px solid transparent;
    font-size: 11.5px;
    font-weight: 600;
    padding: 3px 9px;
    border-radius: var(--radius-pill);
    background: var(--surface-muted);
    color: var(--text-secondary);
    cursor: pointer;
    transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
  }

  .tag-chip:hover {
    background: var(--accent-soft);
    border-color: rgba(14, 116, 144, 0.35);
    color: var(--accent);
  }

  .coords-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .coords-copy-btn {
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    color: var(--accent);
    font-size: 11px;
    font-weight: 600;
    padding: 2px 8px;
    border-radius: var(--radius-sm);
    cursor: pointer;
  }

  .coords-copy-btn:hover {
    background: var(--accent-soft);
  }

  .meta-footer {
    margin-top: auto;
    padding-top: 8px;
    border-top: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 11.5px;
    color: var(--text-muted);
  }

  .spec-grid {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .spec-row {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    padding-bottom: 7px;
    border-bottom: 1px solid var(--border);
    font-size: 13px;
  }

  .spec-row dt {
    color: var(--text-muted);
  }

  .spec-row dd {
    margin: 0;
    font-weight: 600;
    color: var(--text);
    text-align: right;
  }

  .m-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12.5px;
  }

  .m-table th,
  .m-table td {
    text-align: left;
    padding: 7px 6px;
    border-bottom: 1px solid var(--border);
  }

  .m-table th {
    color: var(--text-muted);
    font-weight: 600;
    font-size: 11.5px;
  }

  .m-table td.mono {
    font-family: var(--font-mono);
    font-size: 11.5px;
    color: var(--text-muted);
    white-space: nowrap;
  }

  .m-table td.val {
    white-space: nowrap;
    text-align: right;
  }

  .m-table td.val span {
    color: var(--text-muted);
    margin-left: 3px;
  }

  .pdk-row-alert {
    background: var(--status-danger-bg);
  }

  .pdk-badge {
    display: inline-block;
    margin-left: 5px;
    padding: 1px 5px;
    border-radius: 6px;
    background: var(--status-danger);
    color: #ffffff !important;
    font-size: 10px;
    font-weight: 700;
    vertical-align: middle;
  }

  .coords-card {
    padding: 12px 14px;
    border-radius: var(--radius-md);
    background: var(--surface-muted);
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .coords-label {
    font-size: 11.5px;
    color: var(--text-muted);
    font-weight: 600;
  }

  .coords-val {
    font-family: var(--font-mono);
    font-size: 14px;
    font-weight: 700;
    color: var(--accent);
  }

  .muted-note {
    margin: 0;
    font-size: 13px;
    color: var(--text-muted);
    line-height: 1.5;
  }

  .card-actions {
    padding: 12px 14px;
    border-top: 1px solid var(--border);
    display: grid;
    grid-template-columns: 1fr 1fr 1fr;
    gap: 7px;
    background: var(--surface-solid);
  }

  .btn-primary,
  .btn-secondary {
    padding: 9px 10px;
    border-radius: var(--radius-sm);
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.14s ease, border-color 0.14s ease;
  }

  .btn-secondary {
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    color: var(--text);
  }

  .btn-secondary:hover {
    background: var(--surface-muted);
  }

  .btn-primary {
    border: 1px solid transparent;
    background: var(--accent);
    color: #ffffff;
  }

  .btn-primary:hover {
    background: var(--accent-hover);
  }

  .m-admin-bar {
    display: flex;
    justify-content: flex-end;
  }

  .m-add-btn {
    border: 1px solid var(--accent);
    background: var(--accent-soft);
    color: var(--accent);
    font-size: 12px;
    font-weight: 600;
    padding: 5px 10px;
    border-radius: var(--radius-sm);
    cursor: pointer;
  }

  .m-form {
    padding: 10px;
    border-radius: var(--radius-md);
    background: var(--surface-muted);
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .m-form-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
  }

  .m-form input,
  .m-form select {
    padding: 6px 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    font-size: 12px;
  }

  .m-submit {
    padding: 7px 10px;
    font-size: 12px;
  }

  .del-cell {
    width: 24px;
    text-align: right;
  }

  .del-x {
    border: none;
    background: transparent;
    color: var(--status-danger);
    font-size: 16px;
    cursor: pointer;
    padding: 0 4px;
  }

  .admin-card-bar {
    padding: 9px 14px;
    border-top: 1px solid var(--border);
    background: var(--surface-muted);
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
  }

  .confirm-text {
    margin-right: auto;
    font-size: 12.5px;
    font-weight: 700;
    color: var(--status-danger);
  }

  .btn-secondary-sm,
  .btn-danger,
  .btn-danger-outline {
    padding: 6px 11px;
    border-radius: var(--radius-sm);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }

  .btn-secondary-sm {
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    color: var(--text);
  }

  .btn-danger-outline {
    border: 1px solid rgba(220, 38, 38, 0.35);
    background: var(--surface-solid);
    color: var(--status-danger);
  }

  .btn-danger {
    border: 1px solid transparent;
    background: var(--status-danger);
    color: #ffffff;
  }

  .print-passport {
    display: none;
  }
</style>
