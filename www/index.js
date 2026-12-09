const OUTPUT_ROOT = "/output_images";
const RESOLUTION_ORDER = ["fhd", "2k", "4k"];
const STORAGE_LANG_KEY = "gallery_lang";

const TRANSLATIONS = {
  en: {
    pageTitle: "Space Wallpaper Gallery",
    title: "Space Wallpaper Gallery",
    collectionLabel: "Collection",
    langButton: "RU",
    langButtonTitle: "Переключить на русский",
    loading: "Loading manifest...",
    stats: (count) => `${count} wallpapers in collection`,
    emptyCollection: "No images found in this collection.",
    manifestEmptyTitle: "Manifest is empty",
    manifestEmptyBody: "Run crop_wallpapers.py first to generate wallpapers and manifest.json.",
    manifestErrorTitle: "Failed to load manifest.json",
    manifestErrorBody:
      "Could not load <code>/output_images/manifest.json</code>.<br/>Start a local web server from your project root (e.g., <code>python -m http.server 8000</code>) and open <code>http://localhost:8000/www/</code>.",
    offsetLabel: (hexX, hexY, decX, decY) =>
      `Offset: ${hexX}_${hexY} (${decX.toLocaleString("en-US")}px, ${decY.toLocaleString("en-US")}px)`,
    downloadRes: (res) => `Download ${res.toUpperCase()}`,
    closeTitle: "Close (Esc)",
    prevTitle: "Previous (Left Arrow / PageUp / Wheel Up)",
    nextTitle: "Next (Right Arrow / PageDown / Wheel Down)",
    footerPrefix: "Image sources provided by",
  },
  ru: {
    pageTitle: "Галерея космических обоев",
    title: "Галерея космических обоев",
    collectionLabel: "Коллекция",
    langButton: "EN",
    langButtonTitle: "Switch to English",
    loading: "Загрузка списка...",
    stats: (count) => `${count} обоев в коллекции`,
    emptyCollection: "В этой коллекции пока нет изображений.",
    manifestEmptyTitle: "Список изображений пуст",
    manifestEmptyBody: "Сначала запустите crop_wallpapers.py для создания обоев и manifest.json.",
    manifestErrorTitle: "Ошибка загрузки manifest.json",
    manifestErrorBody:
      "Не удалось загрузить <code>/output_images/manifest.json</code>.<br/>Запустите локальный веб-сервер из корня проекта (например, <code>python -m http.server 8000</code>) и откройте <code>http://localhost:8000/www/</code>.",
    offsetLabel: (hexX, hexY, decX, decY) =>
      `Смещение: ${hexX}_${hexY} (${decX.toLocaleString("ru-RU")}px, ${decY.toLocaleString("ru-RU")}px)`,
    downloadRes: (res) => `Скачать ${res.toUpperCase()}`,
    closeTitle: "Закрыть (Esc)",
    prevTitle: "Назад (стрелка влево / PageUp / колесо вверх)",
    nextTitle: "Вперёд (стрелка вправо / PageDown / колесо вниз)",
    footerPrefix: "Источники изображений предоставлены",
  },
};

function detectInitialLang() {
  const saved = localStorage.getItem(STORAGE_LANG_KEY);
  if (saved && TRANSLATIONS[saved]) return saved;
  return navigator.language && navigator.language.toLowerCase().startsWith("ru") ? "ru" : "en";
}

const state = {
  lang: detectInitialLang(),
  manifest: {},
  collection: "",
  items: [],
  lightboxIndex: -1,
};

let lightboxRequestId = 0;
let warmUpToken = 0;
const preloadedImages = new Map();

const els = {
  stats: document.getElementById("stats"),
  collectionButtons: document.getElementById("collectionButtons"),
  langToggle: document.getElementById("langToggle"),
  galleryGrid: document.getElementById("galleryGrid"),
  lightbox: document.getElementById("lightbox"),
  lbImage: document.getElementById("lbImage"),
  lbTitle: document.getElementById("lbTitle"),
  lbCoords: document.getElementById("lbCoords"),
  lbDownloads: document.getElementById("lbDownloads"),
  closeBtn: document.getElementById("closeBtn"),
  prevBtn: document.getElementById("prevBtn"),
  nextBtn: document.getElementById("nextBtn"),
};

function t() {
  return TRANSLATIONS[state.lang] || TRANSLATIONS.en;
}

function formatCollectionName(slug) {
  return slug
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function applyStaticTranslations() {
  const strings = t();
  document.documentElement.lang = state.lang;
  document.title = strings.pageTitle;

  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.dataset.i18n;
    if (typeof strings[key] === "string") {
      el.textContent = strings[key];
    }
  });

  els.langToggle.textContent = strings.langButton;
  els.langToggle.title = strings.langButtonTitle;
  els.closeBtn.title = strings.closeTitle;
  els.prevBtn.title = strings.prevTitle;
  els.nextBtn.title = strings.nextTitle;
}

function parseCoordsFromFilename(filename) {
  const stem = filename.replace(/\.[^.]+$/, "");
  const parts = stem.split("_");
  const hexY = parts.pop() || "0";
  const hexX = parts.pop() || "0";
  return { hexX, hexY, coordsKey: `${hexX}_${hexY}` };
}

function buildItemsForCollection(collectionName) {
  const resMap = state.manifest[collectionName] || {};
  const grouped = new Map();

  for (const [res, files] of Object.entries(resMap)) {
    for (const file of files) {
      const { hexX, hexY, coordsKey } = parseCoordsFromFilename(file);
      if (!grouped.has(coordsKey)) {
        grouped.set(coordsKey, { coordsKey, hexX, hexY, filesByRes: {} });
      }
      grouped.get(coordsKey).filesByRes[res] = `${OUTPUT_ROOT}/${collectionName}/${res}/${file}`;
    }
  }

  return Array.from(grouped.values());
}

function getDownloadResolutions(collectionName) {
  const keys = Object.keys(state.manifest[collectionName] || {}).filter(
    (k) => k !== "preview" && k !== "view"
  );
  return keys.sort((a, b) => {
    const idxA = RESOLUTION_ORDER.indexOf(a);
    const idxB = RESOLUTION_ORDER.indexOf(b);
    return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
  });
}

function preloadUrl(url) {
  if (!url) return Promise.resolve(null);
  const existing = preloadedImages.get(url);
  if (existing && existing.complete && existing.naturalWidth > 0) {
    return Promise.resolve(existing);
  }
  return new Promise((resolve) => {
    const img = existing || new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    if (!existing) {
      preloadedImages.set(url, img);
      img.src = url;
    }
  });
}

function isUrlReady(url) {
  if (!url) return false;
  const img = preloadedImages.get(url);
  return Boolean(img && img.complete && img.naturalWidth > 0);
}

function renderControls() {
  const collections = Object.keys(state.manifest);
  els.collectionButtons.innerHTML = collections
    .map(
      (col) =>
        `<button type="button" class="col-btn ${col === state.collection ? "active" : ""}" data-col="${col}">${formatCollectionName(col)}</button>`
    )
    .join("");
}

function warmUpPreviews(items) {
  const token = ++warmUpToken;
  const urls = items.map((item) => item.filesByRes["preview"]).filter(Boolean);
  let cursor = 0;
  const concurrency = 4;

  function next() {
    if (token !== warmUpToken || cursor >= urls.length) return;
    if (state.lightboxIndex !== -1) {
      setTimeout(next, 250);
      return;
    }
    const url = urls[cursor++];
    preloadUrl(url).then(() => {
      setTimeout(next, 15);
    });
  }

  for (let i = 0; i < Math.min(concurrency, urls.length); i++) {
    next();
  }
}

function renderGallery() {
  const strings = t();
  state.items = buildItemsForCollection(state.collection);
  els.stats.textContent = strings.stats(state.items.length);

  if (state.items.length === 0) {
    els.galleryGrid.innerHTML = `<div class="empty-state">${strings.emptyCollection}</div>`;
    return;
  }

  const locale = state.lang === "ru" ? "ru-RU" : "en-US";
  const fragment = document.createDocumentFragment();
  const fallbackRes = getDownloadResolutions(state.collection)[0];

  state.items.forEach((item, index) => {
    const imgSrc =
      item.filesByRes["preview"] ||
      item.filesByRes["view"] ||
      item.filesByRes[fallbackRes];

    const decX = parseInt(item.hexX, 16);
    const decY = parseInt(item.hexY, 16);

    const card = document.createElement("article");
    card.className = "card";
    card.innerHTML = `
      <img class="card-thumb" src="${imgSrc}" alt="Crop ${item.coordsKey}" loading="lazy" />
      <div class="card-meta">
        <code>${item.hexX}_${item.hexY}</code>
        <span>x:${decX.toLocaleString(locale)}, y:${decY.toLocaleString(locale)}</span>
      </div>
    `;

    card.addEventListener("click", () => openLightbox(index));
    fragment.appendChild(card);
  });

  els.galleryGrid.innerHTML = "";
  els.galleryGrid.appendChild(fragment);
  warmUpPreviews(state.items);
}

function getViewUrl(item) {
  const downloadRes = getDownloadResolutions(state.collection);
  const fallbackRes = downloadRes[0];
  return item.filesByRes["view"] || item.filesByRes[fallbackRes] || item.filesByRes["preview"];
}

function preloadNeighbors(centerIndex) {
  if (state.items.length <= 1) return;
  const offsets = [1, -1, 2, -2, 3, -3, 4, -4];

  offsets.forEach((offset) => {
    const idx = (centerIndex + offset + state.items.length) % state.items.length;
    const neighbor = state.items[idx];
    if (!neighbor) return;
    if (neighbor.filesByRes["preview"]) {
      preloadUrl(neighbor.filesByRes["preview"]);
    }
  });

  offsets.forEach((offset) => {
    const idx = (centerIndex + offset + state.items.length) % state.items.length;
    const neighbor = state.items[idx];
    if (!neighbor) return;
    const viewUrl = getViewUrl(neighbor);
    if (viewUrl) {
      preloadUrl(viewUrl);
    }
  });
}

function openLightbox(index) {
  if (index < 0 || index >= state.items.length) return;
  state.lightboxIndex = index;

  const strings = t();
  const item = state.items[index];
  const downloadRes = getDownloadResolutions(state.collection).filter((r) => item.filesByRes[r]);

  const previewUrl = item.filesByRes["preview"];
  const targetUrl = getViewUrl(item);

  const decX = parseInt(item.hexX, 16);
  const decY = parseInt(item.hexY, 16);

  els.lbTitle.textContent = formatCollectionName(state.collection);
  els.lbCoords.textContent = strings.offsetLabel(item.hexX, item.hexY, decX, decY);
  els.lbDownloads.innerHTML = downloadRes
    .map(
      (res) =>
        `<a class="dl-link" href="${item.filesByRes[res]}" download>${strings.downloadRes(res)}</a>`
    )
    .join("");

  const requestId = ++lightboxRequestId;

  if (isUrlReady(targetUrl) || !previewUrl || previewUrl === targetUrl) {
    els.lbImage.src = targetUrl;
    preloadUrl(targetUrl);
  } else {
    els.lbImage.src = previewUrl;
    preloadUrl(targetUrl).then((loadedImg) => {
      if (requestId === lightboxRequestId && state.lightboxIndex === index && loadedImg) {
        els.lbImage.src = targetUrl;
      }
    });
  }

  els.lightbox.classList.remove("hidden");
  preloadNeighbors(index);
}

function closeLightbox() {
  lightboxRequestId++;
  els.lightbox.classList.add("hidden");
  els.lbImage.src = "";
  state.lightboxIndex = -1;
}

function stepLightbox(delta) {
  if (state.lightboxIndex === -1) return;
  const nextIndex = (state.lightboxIndex + delta + state.items.length) % state.items.length;
  openLightbox(nextIndex);
}

function switchLanguage() {
  state.lang = state.lang === "en" ? "ru" : "en";
  localStorage.setItem(STORAGE_LANG_KEY, state.lang);
  applyStaticTranslations();

  if (Object.keys(state.manifest).length > 0) {
    renderControls();
    renderGallery();
    if (state.lightboxIndex !== -1) {
      openLightbox(state.lightboxIndex);
    }
  }
}

async function init() {
  applyStaticTranslations();
  els.stats.textContent = t().loading;

  try {
    const response = await fetch(`${OUTPUT_ROOT}/manifest.json`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    state.manifest = await response.json();

    const collections = Object.keys(state.manifest);
    if (collections.length === 0) {
      els.stats.textContent = t().manifestEmptyTitle;
      els.galleryGrid.innerHTML = `<div class="empty-state">${t().manifestEmptyBody}</div>`;
      return;
    }

    state.collection = collections[0];
    renderControls();
    renderGallery();
  } catch (err) {
    els.stats.textContent = t().manifestErrorTitle;
    els.galleryGrid.innerHTML = `<div class="empty-state">${t().manifestErrorBody}</div>`;
  }
}

els.langToggle.addEventListener("click", switchLanguage);

els.collectionButtons.addEventListener("click", (e) => {
  const btn = e.target.closest(".col-btn");
  if (!btn || btn.dataset.col === state.collection) return;
  state.collection = btn.dataset.col;
  renderControls();
  renderGallery();
});

els.closeBtn.addEventListener("click", closeLightbox);
els.prevBtn.addEventListener("click", () => stepLightbox(-1));
els.nextBtn.addEventListener("click", () => stepLightbox(1));

els.lightbox.addEventListener("click", (e) => {
  if (e.target === els.lightbox) closeLightbox();
});

let lastWheelTime = 0;
els.lightbox.addEventListener(
  "wheel",
  (e) => {
    if (state.lightboxIndex === -1) return;
    e.preventDefault();
    const now = Date.now();
    if (now - lastWheelTime < 150) return;
    lastWheelTime = now;
    if (e.deltaY > 0) {
      stepLightbox(1);
    } else if (e.deltaY < 0) {
      stepLightbox(-1);
    }
  },
  { passive: false }
);

let touchStartX = 0;
let touchStartY = 0;

els.lightbox.addEventListener(
  "touchstart",
  (e) => {
    if (e.touches.length !== 1) return;
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
  },
  { passive: true }
);

els.lightbox.addEventListener("touchend", (e) => {
  if (state.lightboxIndex === -1 || e.changedTouches.length !== 1) return;
  const deltaX = e.changedTouches[0].clientX - touchStartX;
  const deltaY = e.changedTouches[0].clientY - touchStartY;

  if (Math.abs(deltaX) > 45 && Math.abs(deltaX) > Math.abs(deltaY)) {
    stepLightbox(deltaX < 0 ? 1 : -1);
  }
});

document.addEventListener("keydown", (e) => {
  if (state.lightboxIndex === -1) return;
  if (e.key === "Escape") closeLightbox();
  if (e.key === "ArrowLeft" || e.key === "PageUp") {
    e.preventDefault();
    stepLightbox(-1);
  }
  if (e.key === "ArrowRight" || e.key === "PageDown") {
    e.preventDefault();
    stepLightbox(1);
  }
});

init();
