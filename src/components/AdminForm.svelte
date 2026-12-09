<script lang="ts">
  import { open } from "@tauri-apps/plugin-dialog";
  import { adminStore } from "../stores/admin.svelte";
  import {
    addPhoto,
    createSpring,
    extractPhotoGps,
    removePhoto,
    reorderPhotos,
    setCoverPhoto,
    updatePhotoMeta,
    updateSpring,
    type PhotoDto,
    type SpringInput,
  } from "../stores/api";
  import { springsStore } from "../stores/springs.svelte";
  import { uiStore } from "../stores/ui.svelte";

  const DRAFT_KEY = "springatlas.admin.draft";

  let name = $state("");
  let alt_names = $state("");
  let lat = $state(55.42);
  let lon = $state(55.54);
  let district = $state("Бирский район");
  let nearest_settlement = $state("");
  let spring_type = $state("");
  let captage = $state("");
  let sanitary_state = $state("хорошее");
  let usage = $state("питьевое");
  let seasonality = $state("постоянный");
  let threats = $state("");
  let source = $state("");
  let survey_date = $state("");
  let tags = $state("");
  let description = $state("");

  let photos = $state<PhotoDto[]>([]);
  let coverPhotoId = $state<string | null>(null);
  let pendingPhotoPaths = $state<string[]>([]);

  let saving = $state(false);
  let uploading = $state(false);
  let formError = $state("");

  let isEdit = $derived(Boolean(adminStore.editingSpring));

  // Инициализация полей при открытии формы
  $effect(() => {
    if (!adminStore.formOpen) return;
    formError = "";
    pendingPhotoPaths = [];

    if (adminStore.editingSpring) {
      const s = adminStore.editingSpring.spring;
      name = s.name;
      alt_names = s.alt_names;
      lat = s.lat;
      lon = s.lon;
      district = s.district;
      nearest_settlement = s.nearest_settlement;
      spring_type = s.spring_type;
      captage = s.captage;
      sanitary_state = s.sanitary_state;
      usage = s.usage;
      seasonality = s.seasonality;
      threats = s.threats;
      source = s.source;
      survey_date = s.survey_date ?? "";
      tags = s.tags;
      description = s.description;
      photos = [...adminStore.editingSpring.photos];
      coverPhotoId = s.cover_photo_id;
    } else {
      // Сбрасываем поля перед загрузкой черновика, чтобы не оставались данные от предыдущего редактирования
      name = "";
      alt_names = "";
      district = "Бирский район";
      nearest_settlement = "";
      spring_type = "";
      captage = "";
      sanitary_state = "хорошее";
      usage = "питьевое";
      seasonality = "постоянный";
      threats = "";
      source = "";
      survey_date = "";
      tags = "";
      description = "";

      // Восстанавливаем черновик из localStorage при создании нового родника
      try {
        const raw = localStorage.getItem(DRAFT_KEY);
        if (raw) {
          const d = JSON.parse(raw);
          name = d.name ?? "";
          alt_names = d.alt_names ?? "";
          district = d.district ?? "Бирский район";
          nearest_settlement = d.nearest_settlement ?? "";
          spring_type = d.spring_type ?? "";
          captage = d.captage ?? "";
          sanitary_state = d.sanitary_state ?? "хорошее";
          usage = d.usage ?? "питьевое";
          seasonality = d.seasonality ?? "постоянный";
          threats = d.threats ?? "";
          source = d.source ?? "";
          survey_date = d.survey_date ?? "";
          tags = d.tags ?? "";
          description = d.description ?? "";
        }
      } catch {
        // ignore invalid draft
      }
      photos = [];
      coverPhotoId = null;
    }
  });

  // Синхронизация координат при перетаскивании маркера на карте
  $effect(() => {
    if (adminStore.formOpen && adminStore.draftCoords) {
      lat = adminStore.draftCoords.lat;
      lon = adminStore.draftCoords.lon;
    }
  });

  // Автосохранение черновика нового родника в localStorage
  $effect(() => {
    if (adminStore.formOpen && !isEdit) {
      try {
        localStorage.setItem(
          DRAFT_KEY,
          JSON.stringify({
            name,
            alt_names,
            district,
            nearest_settlement,
            spring_type,
            captage,
            sanitary_state,
            usage,
            seasonality,
            threats,
            source,
            survey_date,
            tags,
            description,
          })
        );
      } catch {
        // ignore
      }
    }
  });

  function handleCoordInput() {
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      adminStore.updateDraftCoords(lat, lon);
    }
  }

  async function pickPhotos() {
    const selected = await open({
      multiple: true,
      title: "Выберите фотографии родника",
      filters: [{ name: "Изображения", extensions: ["jpg", "jpeg", "png", "webp"] }],
    });
    if (!selected) return;
    const paths = Array.isArray(selected) ? selected : [selected];
    if (paths.length === 0) return;

    if (isEdit && adminStore.editingSpring) {
      uploading = true;
      try {
        for (const p of paths) {
          const added = await addPhoto(adminStore.editingSpring.spring.id, p, "");
          photos = [...photos, added.photo];
          if (!coverPhotoId) coverPhotoId = added.photo.id;
        }
        await springsStore.loadSprings();
        await springsStore.selectSpring(adminStore.editingSpring.spring.id);
        uiStore.pushToast(`Загружено фото: ${paths.length}`, "success");
      } catch (err) {
        uiStore.pushToast(`Ошибка загрузки фото: ${err}`, "error");
      } finally {
        uploading = false;
      }
    } else {
      // Для нового родника запоминаем пути и пробуем извлечь EXIF GPS из первого фото
      pendingPhotoPaths = [...pendingPhotoPaths, ...paths];
      try {
        const gps = await extractPhotoGps(paths[0]);
        if (gps) {
          lat = Number(gps.lat.toFixed(6));
          lon = Number(gps.lon.toFixed(6));
          adminStore.updateDraftCoords(lat, lon);
          uiStore.pushToast("Координаты заполнены из EXIF GPS фотографии", "success");
        }
      } catch {
        // ignore EXIF read errors
      }
    }
  }

  async function handleSetCover(photoId: string) {
    if (!adminStore.editingSpring) return;
    try {
      await setCoverPhoto(adminStore.editingSpring.spring.id, photoId);
      coverPhotoId = photoId;
      await springsStore.loadSprings();
      await springsStore.selectSpring(adminStore.editingSpring.spring.id);
      uiStore.pushToast("Обложка родника обновлена", "success");
    } catch (err) {
      uiStore.pushToast(`Ошибка смены обложки: ${err}`, "error");
    }
  }

  async function handleRemovePhoto(photoId: string) {
    if (!adminStore.editingSpring) return;
    try {
      await removePhoto(photoId);
      photos = photos.filter((p) => p.id !== photoId);
      if (coverPhotoId === photoId) {
        coverPhotoId = photos[0]?.id ?? null;
      }
      await springsStore.loadSprings();
      await springsStore.selectSpring(adminStore.editingSpring.spring.id);
      uiStore.pushToast("Фотография удалена", "info");
    } catch (err) {
      uiStore.pushToast(`Ошибка удаления фото: ${err}`, "error");
    }
  }

  async function movePhoto(index: number, delta: -1 | 1) {
    if (!adminStore.editingSpring) return;
    const target = index + delta;
    if (target < 0 || target >= photos.length) return;
    const copy = [...photos];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    photos = copy;
    try {
      await reorderPhotos(
        adminStore.editingSpring.spring.id,
        copy.map((p) => p.id)
      );
      await springsStore.selectSpring(adminStore.editingSpring.spring.id);
    } catch (err) {
      uiStore.pushToast(`Ошибка сортировки: ${err}`, "error");
    }
  }

  async function handleSavePhotoMeta(photo: PhotoDto) {
    if (!adminStore.editingSpring) return;
    try {
      await updatePhotoMeta(photo.id, photo.caption, photo.taken_at);
      await springsStore.selectSpring(adminStore.editingSpring.spring.id);
      uiStore.pushToast("Подпись и дата фото сохранены", "success");
    } catch (err) {
      uiStore.pushToast(`Ошибка сохранения метаданных: ${err}`, "error");
    }
  }

  async function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    formError = "";

    if (!name.trim()) {
      formError = "Укажите название родника";
      return;
    }
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      formError = "Широта (lat) должна быть от -90 до 90";
      return;
    }
    if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
      formError = "Долгота (lon) должна быть от -180 до 180";
      return;
    }

    const input: SpringInput = {
      name: name.trim(),
      alt_names: alt_names.trim(),
      lat: Number(lat),
      lon: Number(lon),
      district: district.trim(),
      nearest_settlement: nearest_settlement.trim(),
      spring_type: spring_type.trim(),
      description: description.trim(),
      captage: captage.trim(),
      sanitary_state: sanitary_state.trim(),
      usage: usage.trim(),
      seasonality: seasonality.trim(),
      threats: threats.trim(),
      source: source.trim(),
      survey_date: survey_date.trim() || null,
      tags: tags.trim(),
    };

    saving = true;
    try {
      let savedId: string;
      if (isEdit && adminStore.editingSpring) {
        const updated = await updateSpring(adminStore.editingSpring.spring.id, input);
        savedId = updated.spring.id;
        uiStore.pushToast(`Родник «${updated.spring.name}» обновлён`, "success");
      } else {
        const created = await createSpring(input);
        savedId = created.spring.id;

        // Загружаем прикреплённые фото
        for (const p of pendingPhotoPaths) {
          try {
            await addPhoto(savedId, p, "");
          } catch (err) {
            uiStore.pushToast(`Фото пропущено: ${err}`, "error");
          }
        }
        try {
          localStorage.removeItem(DRAFT_KEY);
        } catch {
          // ignore
        }
        uiStore.pushToast(`Родник «${created.spring.name}» добавлен`, "success");
      }

      adminStore.cancelCreation();
      await springsStore.loadSprings();
      await springsStore.selectSpring(savedId);
    } catch (err) {
      formError = err instanceof Error ? err.message : String(err);
    } finally {
      saving = false;
    }
  }
</script>

{#if adminStore.formOpen}
  <section class="admin-drawer" aria-label={isEdit ? "Редактирование родника" : "Новый родник"}>
    <header class="drawer-head">
      <div>
        <h3>{isEdit ? "Редактировать родник" : "Новый родник"}</h3>
        <span class="drawer-hint">Маркер на карте можно перетаскивать мышкой</span>
      </div>
      <button
        type="button"
        class="close-btn"
        aria-label="Закрыть форму"
        onclick={() => adminStore.cancelCreation()}
      >
        ×
      </button>
    </header>

    <form class="drawer-body" onsubmit={handleSubmit}>
      <label class="field">
        <span>Название *</span>
        <input type="text" bind:value={name} placeholder="Например, Ключ Соколок" required />
      </label>

      <label class="field">
        <span>Альтернативные названия</span>
        <input type="text" bind:value={alt_names} placeholder="Местное или народное название" />
      </label>

      <div class="grid-2">
        <label class="field">
          <span>Широта (lat) *</span>
          <input
            type="number"
            step="0.000001"
            min="-90"
            max="90"
            bind:value={lat}
            oninput={handleCoordInput}
            required
          />
        </label>
        <label class="field">
          <span>Долгота (lon) *</span>
          <input
            type="number"
            step="0.000001"
            min="-180"
            max="180"
            bind:value={lon}
            oninput={handleCoordInput}
            required
          />
        </label>
      </div>

      <div class="grid-2">
        <label class="field">
          <span>Район</span>
          <input type="text" bind:value={district} placeholder="Бирский район" />
        </label>
        <label class="field">
          <span>Ближайший н.п.</span>
          <input type="text" bind:value={nearest_settlement} placeholder="г. Бирск" />
        </label>
      </div>

      <div class="grid-2">
        <label class="field">
          <span>Обустройство (каптаж)</span>
          <select bind:value={captage}>
            <option value="">Не указано</option>
            <option value="каптаж">каптаж</option>
            <option value="колодец">колодец</option>
            <option value="труба">труба</option>
            <option value="нет">нет</option>
          </select>
        </label>

        <label class="field">
          <span>Санитарное состояние</span>
          <select bind:value={sanitary_state}>
            <option value="хорошее">хорошее</option>
            <option value="удовлетворительное">удовлетворительное</option>
            <option value="требует внимания">требует внимания</option>
            <option value="плохое">плохое</option>
          </select>
        </label>
      </div>

      <div class="grid-2">
        <label class="field">
          <span>Тип родника</span>
          <input type="text" bind:value={spring_type} placeholder="нисходящий, реокрен" />
        </label>
        <label class="field">
          <span>Сезонность</span>
          <select bind:value={seasonality}>
            <option value="постоянный">постоянный</option>
            <option value="пересыхает">пересыхает</option>
          </select>
        </label>
      </div>

      <div class="grid-2">
        <label class="field">
          <span>Использование</span>
          <input type="text" bind:value={usage} placeholder="питьевое, купание, полив" />
        </label>
        <label class="field">
          <span>Дата обследования</span>
          <input type="date" bind:value={survey_date} />
        </label>
      </div>

      <label class="field">
        <span>Описание</span>
        <textarea rows="3" bind:value={description} placeholder="Подробное описание источника, подхода, воды…"></textarea>
      </label>

      <label class="field">
        <span>Угрозы и замечания</span>
        <input type="text" bind:value={threats} placeholder="Мусор, эрозия, выпас скота…" />
      </label>

      <div class="grid-2">
        <label class="field">
          <span>Источник данных</span>
          <input type="text" bind:value={source} placeholder="Полевое обследование" />
        </label>
        <label class="field">
          <span>Теги (через запятую)</span>
          <input type="text" bind:value={tags} placeholder="питьевой, лес, каптаж" />
        </label>
      </div>

      <div class="photos-section">
        <div class="photos-head">
          <span>Фотографии</span>
          <button type="button" class="btn-small" onclick={pickPhotos} disabled={uploading}>
            {uploading ? "Обработка…" : "+ Выбрать фото"}
          </button>
        </div>

        {#if !isEdit && pendingPhotoPaths.length > 0}
          <p class="photo-note">
            Выбрано файлов для загрузки после сохранения: <strong>{pendingPhotoPaths.length}</strong>
          </p>
        {/if}

        {#if isEdit && photos.length > 0}
          <div class="photo-list">
            {#each photos as photo, idx (photo.id)}
              {@const url = springsStore.resolvePhotoUrl(photo.file_name, true)}
              <div class="photo-row">
                <div class="photo-circle">
                  {#if url}
                    <img src={url} alt={photo.caption || "Фото"} />
                  {/if}
                </div>
                <div class="photo-meta">
                  <div class="photo-meta-inputs">
                    <input
                      type="text"
                      placeholder="Подпись к фото…"
                      bind:value={photo.caption}
                    />
                    <input
                      type="text"
                      class="photo-date-input"
                      placeholder="Дата (ГГГГ-ММ-ДД)"
                      bind:value={photo.taken_at}
                    />
                    <button
                      type="button"
                      class="mini-btn active"
                      title="Сохранить подпись и дату"
                      onclick={() => handleSavePhotoMeta(photo)}
                    >
                      ✓
                    </button>
                  </div>
                  <div class="photo-controls">
                    <button
                      type="button"
                      class="mini-btn"
                      class:active={coverPhotoId === photo.id}
                      onclick={() => handleSetCover(photo.id)}
                    >
                      {coverPhotoId === photo.id ? "★ Обложка" : "☆ Сделать обложкой"}
                    </button>
                    <button type="button" class="mini-btn" disabled={idx === 0} onclick={() => movePhoto(idx, -1)}>
                      ↑
                    </button>
                    <button
                      type="button"
                      class="mini-btn"
                      disabled={idx === photos.length - 1}
                      onclick={() => movePhoto(idx, 1)}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      class="mini-btn danger"
                      onclick={() => handleRemovePhoto(photo.id)}
                    >
                      Удалить
                    </button>
                  </div>
                </div>
              </div>
            {/each}
          </div>
        {/if}
      </div>

      {#if formError}
        <p class="form-error">{formError}</p>
      {/if}

      <footer class="drawer-actions">
        <button type="button" class="btn-secondary" onclick={() => adminStore.cancelCreation()}>
          Отмена
        </button>
        <button type="submit" class="btn-primary" disabled={saving}>
          {saving ? "Сохранение…" : isEdit ? "Сохранить изменения" : "Создать родник"}
        </button>
      </footer>
    </form>
  </section>
{/if}

<style>
  .admin-drawer {
    position: absolute;
    top: calc(var(--header-h) + 22px);
    right: 14px;
    bottom: 14px;
    width: 430px;
    max-width: calc(100vw - 28px);
    display: flex;
    flex-direction: column;
    background: var(--surface-solid);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-lg);
    z-index: 30;
    overflow: hidden;
  }

  .drawer-head {
    padding: 14px 16px;
    border-bottom: 1px solid var(--border);
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
  }

  .drawer-head h3 {
    margin: 0;
    font-size: 16px;
    font-weight: 700;
  }

  .drawer-hint {
    font-size: 12px;
    color: var(--accent);
    font-weight: 500;
  }

  .close-btn {
    border: none;
    background: transparent;
    font-size: 22px;
    line-height: 1;
    cursor: pointer;
    color: var(--text-muted);
  }

  .drawer-body {
    flex: 1;
    overflow-y: auto;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .grid-2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .field input,
  .field select,
  .field textarea {
    padding: 7px 9px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    font-size: 13px;
    font-weight: 500;
    outline: none;
  }

  .field input:focus,
  .field select:focus,
  .field textarea:focus {
    border-color: var(--accent);
    box-shadow: 0 0 0 3px var(--accent-soft);
  }

  .photos-section {
    padding: 10px;
    border-radius: var(--radius-md);
    background: var(--surface-muted);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .photos-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12.5px;
    font-weight: 700;
  }

  .btn-small {
    border: 1px solid var(--accent);
    background: var(--surface-solid);
    color: var(--accent);
    font-size: 12px;
    font-weight: 600;
    padding: 4px 10px;
    border-radius: var(--radius-sm);
    cursor: pointer;
  }

  .photo-note {
    margin: 0;
    font-size: 12px;
    color: var(--text-muted);
  }

  .photo-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .photo-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px;
    border-radius: var(--radius-sm);
    background: var(--surface-solid);
    border: 1px solid var(--border);
  }

  .photo-circle {
    width: 42px;
    height: 42px;
    border-radius: 50%;
    overflow: hidden;
    flex-shrink: 0;
    background: var(--surface-muted);
  }

  .photo-circle img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .photo-meta {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .photo-meta-inputs {
    display: flex;
    gap: 4px;
    align-items: center;
  }

  .photo-meta-inputs input {
    flex: 1;
    min-width: 0;
    padding: 3px 6px;
    border-radius: 6px;
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    font-size: 11.5px;
  }

  .photo-meta-inputs .photo-date-input {
    max-width: 110px;
    font-family: var(--font-mono);
  }

  .photo-controls {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  .mini-btn {
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    color: var(--text-secondary);
    font-size: 11px;
    font-weight: 600;
    padding: 2px 6px;
    border-radius: 6px;
    cursor: pointer;
  }

  .mini-btn.active {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent);
  }

  .mini-btn.danger {
    color: var(--status-danger);
    border-color: rgba(220, 38, 38, 0.3);
  }

  .form-error {
    margin: 0;
    font-size: 12.5px;
    color: var(--status-danger);
    font-weight: 600;
  }

  .drawer-actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    padding-top: 8px;
    border-top: 1px solid var(--border);
    margin-top: 4px;
  }

  .btn-primary,
  .btn-secondary {
    padding: 9px 12px;
    border-radius: var(--radius-sm);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }

  .btn-secondary {
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    color: var(--text);
  }

  .btn-primary {
    border: 1px solid transparent;
    background: var(--accent);
    color: #ffffff;
  }

  .btn-primary:hover {
    background: var(--accent-hover);
  }
</style>
