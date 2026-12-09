import { buildZipBlob, sha256Hex, uuidv4 } from "./zip.js";

const DB_NAME = "springatlas_field_v1";
const STORE_NAME = "springs";

const PARAM_NAMES = {
  temp_c: "Температура",
  ph: "pH",
  debit_lps: "Дебит",
  ec_us: "Электропров.",
  nitrate_mgl: "Нитраты",
  hardness: "Жёсткость",
};

let db = null;
let editingId = null;
let draftPhotos = []; // { id, file_name, sha256, width, height, originalBytes, thumb256Bytes, thumb512Bytes, previewUrl, taken_at }
let draftMeasurements = []; // { id, parameter, value, unit, measured_at }
let savedSprings = [];

const $ = (id) => document.getElementById(id);

function showToast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add("hidden"), 3000);
}

function updateNetStatus() {
  const el = $("netStatus");
  if (navigator.onLine) {
    el.textContent = "Онлайн";
    el.classList.remove("offline");
  } else {
    el.textContent = "Офлайн (в поле)";
    el.classList.add("offline");
  }
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const idb = req.result;
      if (!idb.objectStoreNames.contains(STORE_NAME)) {
        idb.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function loadAllSprings() {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function putSpring(record) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deleteSpringRecord(id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function clearAllRecords() {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function canvasToJpegBytes(canvas, quality = 0.84) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) return reject(new Error("Ошибка кодирования JPEG"));
        blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject);
      },
      "image/jpeg",
      quality
    );
  });
}

async function processCameraFile(file) {
  const bitmap = await createImageBitmap(file);
  const maxSide = 1600;
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));

  const origCanvas = document.createElement("canvas");
  origCanvas.width = w;
  origCanvas.height = h;
  origCanvas.getContext("2d").drawImage(bitmap, 0, 0, w, h);
  const originalBytes = await canvasToJpegBytes(origCanvas, 0.85);

  const makeSquareThumb = async (size) => {
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const minDim = Math.min(bitmap.width, bitmap.height);
    const sx = (bitmap.width - minDim) / 2;
    const sy = (bitmap.height - minDim) / 2;
    c.getContext("2d").drawImage(bitmap, sx, sy, minDim, minDim, 0, 0, size, size);
    return canvasToJpegBytes(c, 0.8);
  };

  const thumb256Bytes = await makeSquareThumb(256);
  const thumb512Bytes = await makeSquareThumb(512);
  bitmap.close();

  const sha256 = await sha256Hex(originalBytes);
  const previewUrl = URL.createObjectURL(new Blob([thumb256Bytes], { type: "image/jpeg" }));

  return {
    id: uuidv4(),
    file_name: `${sha256}.jpg`,
    sha256,
    width: w,
    height: h,
    caption: "",
    taken_at: new Date().toISOString().slice(0, 10),
    originalBytes,
    thumb256Bytes,
    thumb512Bytes,
    previewUrl,
  };
}

function renderDraftPhotos() {
  const grid = $("photoGrid");
  grid.innerHTML = "";
  for (const p of draftPhotos) {
    const tile = document.createElement("div");
    tile.className = "photo-tile";
    const img = document.createElement("img");
    img.src = p.previewUrl || URL.createObjectURL(new Blob([p.thumb256Bytes], { type: "image/jpeg" }));
    const del = document.createElement("button");
    del.type = "button";
    del.className = "photo-del";
    del.textContent = "×";
    del.onclick = () => {
      draftPhotos = draftPhotos.filter((x) => x.id !== p.id);
      renderDraftPhotos();
    };
    tile.append(img, del);
    grid.appendChild(tile);
  }
}

function renderDraftMeasurements() {
  const list = $("measList");
  list.innerHTML = "";
  for (const m of draftMeasurements) {
    const row = document.createElement("div");
    row.className = "meas-chip";
    row.innerHTML = `<span><strong>${PARAM_NAMES[m.parameter] || m.parameter}:</strong> ${m.value} ${m.unit}</span>`;
    const del = document.createElement("button");
    del.type = "button";
    del.className = "btn btn-sm btn-danger";
    del.textContent = "×";
    del.onclick = () => {
      draftMeasurements = draftMeasurements.filter((x) => x.id !== m.id);
      renderDraftMeasurements();
    };
    row.appendChild(del);
    list.appendChild(row);
  }
}

function resetForm() {
  editingId = null;
  $("springForm").reset();
  $("formTitle").textContent = "Новый родник";
  $("resetFormBtn").classList.add("hidden");
  $("gpsStatus").textContent = "Нажмите, чтобы зафиксировать GPS";
  draftPhotos = [];
  draftMeasurements = [];
  renderDraftPhotos();
  renderDraftMeasurements();
}

function renderSavedSprings() {
  const list = $("springList");
  $("savedCount").textContent = String(savedSprings.length);
  const expBtn = $("exportSapxBtn");
  expBtn.disabled = savedSprings.length === 0;
  expBtn.textContent = `Выгрузить .sapx для ПК (${savedSprings.length})`;
  $("clearAllBtn").classList.toggle("hidden", savedSprings.length === 0);

  if (savedSprings.length === 0) {
    list.innerHTML = `<span class="gps-status">Пока нет сохранённых точек. Добавьте родник выше — данные сохранятся на телефоне даже без сети.</span>`;
    return;
  }

  list.innerHTML = "";
  for (const sp of savedSprings) {
    const row = document.createElement("div");
    row.className = "spring-row";

    if (sp.photos.length > 0) {
      const img = document.createElement("img");
      img.className = "spring-thumb";
      img.src = URL.createObjectURL(new Blob([sp.photos[0].thumb256Bytes], { type: "image/jpeg" }));
      row.appendChild(img);
    } else {
      const ph = document.createElement("div");
      ph.className = "spring-thumb";
      ph.textContent = "💧";
      row.appendChild(ph);
    }

    const info = document.createElement("div");
    info.className = "spring-info";
    info.innerHTML = `<strong>${sp.name}</strong><span>${sp.lat.toFixed(5)}, ${sp.lon.toFixed(5)} · фото: ${sp.photos.length} · замеров: ${sp.measurements.length}</span>`;

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn btn-sm btn-danger";
    delBtn.textContent = "Удалить";
    delBtn.onclick = async () => {
      await deleteSpringRecord(sp.id);
      savedSprings = await loadAllSprings();
      renderSavedSprings();
      showToast("Точка удалена");
    };

    row.append(info, delBtn);
    list.appendChild(row);
  }
}

async function handleExportSapx() {
  if (savedSprings.length === 0) return;

  const exportedAt = new Date().toISOString();
  let totalPhotos = 0;
  let totalMeasurements = 0;
  const mediaEntries = [];
  const seenFiles = new Set();

  const fullRecords = savedSprings.map((sp) => {
    totalPhotos += sp.photos.length;
    totalMeasurements += sp.measurements.length;

    const photosDto = sp.photos.map((p, idx) => {
      if (!seenFiles.has(p.file_name)) {
        seenFiles.add(p.file_name);
        mediaEntries.push({ name: `media/originals/${p.file_name}`, data: p.originalBytes });
        mediaEntries.push({ name: `media/thumbs/${p.file_name}`, data: p.thumb256Bytes });
        mediaEntries.push({ name: `media/thumbs/${p.sha256}_512.jpg`, data: p.thumb512Bytes });
      }
      return {
        id: p.id,
        spring_id: sp.id,
        file_name: p.file_name,
        width: p.width,
        height: p.height,
        caption: p.caption || "",
        taken_at: p.taken_at || sp.survey_date,
        sort_order: idx,
        sha256: p.sha256,
        created_at: sp.created_at,
      };
    });

    const measDto = sp.measurements.map((m) => ({
      id: m.id,
      spring_id: sp.id,
      measured_at: m.measured_at,
      parameter: m.parameter,
      value: m.value,
      unit: m.unit,
      method: "полевой замер (PWA)",
      author: "mobile-field",
      created_at: sp.created_at,
    }));

    return {
      spring: {
        id: sp.id,
        name: sp.name,
        alt_names: "",
        lat: sp.lat,
        lon: sp.lon,
        district: sp.district,
        nearest_settlement: sp.nearest_settlement,
        spring_type: "",
        description: sp.description,
        captage: sp.captage,
        sanitary_state: sp.sanitary_state,
        usage: "питьевое",
        seasonality: "постоянный",
        threats: "",
        source: "Полевой сбор (SpringAtlas Mobile PWA)",
        survey_date: sp.survey_date,
        tags: sp.tags,
        cover_photo_id: photosDto[0]?.id ?? null,
        cover_photo_file: photosDto[0]?.file_name ?? null,
        measurements_count: measDto.length,
        created_at: sp.created_at,
        updated_at: sp.updated_at,
        revision: sp.revision,
        deleted_at: null,
      },
      photos: photosDto,
      measurements: measDto,
    };
  });

  const manifest = {
    format: 1,
    schema_version: 1,
    exported_at: exportedAt,
    author: "SpringAtlas Mobile PWA",
    mode: "incremental",
    since: null,
    counts: {
      springs: fullRecords.length,
      photos: totalPhotos,
      measurements: totalMeasurements,
    },
  };

  const zipBlob = buildZipBlob([
    { name: "manifest.json", data: JSON.stringify(manifest, null, 2) },
    { name: "springs.json", data: JSON.stringify(fullRecords, null, 2) },
    ...mediaEntries,
  ]);

  const dateTag = exportedAt.slice(0, 10);
  const fileName = `spring-atlas-field-${dateTag}.sapx`;
  const file = new File([zipBlob], fileName, { type: "application/zip" });

  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({
        title: "Пакет полевого сбора SpringAtlas",
        text: `Собрано родников: ${fullRecords.length}, фото: ${totalPhotos}`,
        files: [file],
      });
      showToast("Пакет .sapx отправлен");
      return;
    } catch {
      // Пользователь отменил share — fallback на скачивание
    }
  }

  const url = URL.createObjectURL(zipBlob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  showToast(`Сохранён ${fileName} — импортируйте его на ПК`);
}

async function init() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  updateNetStatus();
  window.addEventListener("online", updateNetStatus);
  window.addEventListener("offline", updateNetStatus);

  db = await openDb();
  savedSprings = await loadAllSprings();
  renderSavedSprings();

  $("gpsBtn").onclick = () => {
    if (!navigator.geolocation) {
      showToast("Геолокация не поддерживается браузером");
      return;
    }
    $("gpsStatus").textContent = "Поиск спутников GPS…";
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        $("fLat").value = pos.coords.latitude.toFixed(6);
        $("fLon").value = pos.coords.longitude.toFixed(6);
        $("gpsStatus").textContent = `GPS зафиксирован (±${Math.round(pos.coords.accuracy)} м)`;
        showToast("Координаты GPS получены");
      },
      (err) => {
        $("gpsStatus").textContent = `Ошибка GPS: ${err.message}`;
        showToast("Не удалось получить GPS");
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  };

  $("addPhotoBtn").onclick = () => $("photoInput").click();
  $("photoInput").onchange = async (e) => {
    const files = Array.from(e.target.files || []);
    for (const f of files) {
      try {
        const processed = await processCameraFile(f);
        draftPhotos.push(processed);
      } catch (err) {
        showToast(`Ошибка фото: ${err.message}`);
      }
    }
    e.target.value = "";
    renderDraftPhotos();
  };

  $("addMeasBtn").onclick = () => {
    const rawVal = $("mValue").value.replace(",", ".");
    const num = Number(rawVal);
    if (!rawVal || !Number.isFinite(num)) {
      showToast("Введите числовое значение замера");
      return;
    }
    const [parameter, unit] = $("mParam").value.split("|");
    draftMeasurements.push({
      id: uuidv4(),
      parameter,
      value: num,
      unit,
      measured_at: new Date().toISOString().slice(0, 10),
    });
    $("mValue").value = "";
    renderDraftMeasurements();
  };

  $("resetFormBtn").onclick = resetForm;

  $("springForm").onsubmit = async (e) => {
    e.preventDefault();
    const lat = Number($("fLat").value);
    const lon = Number($("fLon").value);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      showToast("Укажите корректные координаты");
      return;
    }
    const now = new Date().toISOString();
    const record = {
      id: editingId || uuidv4(),
      name: $("fName").value.trim(),
      lat,
      lon,
      district: $("fDistrict").value.trim(),
      nearest_settlement: $("fSettlement").value.trim(),
      sanitary_state: $("fSanitary").value,
      captage: $("fCaptage").value,
      description: $("fDescription").value.trim(),
      tags: $("fTags").value.trim(),
      survey_date: now.slice(0, 10),
      created_at: now,
      updated_at: now,
      revision: 1,
      photos: draftPhotos.map(({ previewUrl: _, ...rest }) => rest),
      measurements: [...draftMeasurements],
    };

    await putSpring(record);
    savedSprings = await loadAllSprings();
    renderSavedSprings();
    resetForm();
    showToast(`Родник «${record.name}» сохранён офлайн`);
  };

  $("clearAllBtn").onclick = async () => {
    if (!confirm("Удалить все собранные на телефоне точки?")) return;
    await clearAllRecords();
    savedSprings = [];
    renderSavedSprings();
    showToast("Список очищен");
  };

  $("exportSapxBtn").onclick = handleExportSapx;
}

init();
