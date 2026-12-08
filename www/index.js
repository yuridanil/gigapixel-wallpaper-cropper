const OUTPUT_ROOT = "../output_images";
const RESOLUTION_ORDER = ["fhd", "2k", "4k"];

const state = {
  manifest: {},
  collection: "",
  resolution: "fhd",
  items: [], // Array of { coordsKey, hexX, hexY, filesByRes }
  lightboxIndex: -1,
};

const els = {
  stats: document.getElementById("stats"),
  collectionSelect: document.getElementById("collectionSelect"),
  resolutionButtons: document.getElementById("resolutionButtons"),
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

function formatCollectionName(slug) {
  return slug
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function parseCoordsFromFilename(filename) {
  // Matches "<Name>_<res>_<hexX>_<hexY>.jpg"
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

function getAvailableResolutions(collectionName) {
  const keys = Object.keys(state.manifest[collectionName] || {}).filter(
    (k) => k !== "preview"
  );
  return keys.sort((a, b) => {
    const idxA = RESOLUTION_ORDER.indexOf(a);
    const idxB = RESOLUTION_ORDER.indexOf(b);
    return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
  });
}

function renderControls() {
  const collections = Object.keys(state.manifest);
  els.collectionSelect.innerHTML = collections
    .map(
      (col) =>
        `<option value="${col}" ${col === state.collection ? "selected" : ""}>${formatCollectionName(col)}</option>`
    )
    .join("");

  const availableRes = getAvailableResolutions(state.collection);
  if (!availableRes.includes(state.resolution)) {
    state.resolution = availableRes[0] || "fhd";
  }

  els.resolutionButtons.innerHTML = availableRes
    .map(
      (res) =>
        `<button class="res-btn ${res === state.resolution ? "active" : ""}" data-res="${res}">${res}</button>`
    )
    .join("");
}

function renderGallery() {
  state.items = buildItemsForCollection(state.collection);
  els.stats.textContent = `${state.items.length} wallpapers • ${state.resolution.toUpperCase()} preview`;

  if (state.items.length === 0) {
    els.galleryGrid.innerHTML = `<div class="empty-state">No images found in this collection.</div>`;
    return;
  }

  const fragment = document.createDocumentFragment();

  state.items.forEach((item, index) => {
    const fallbackRes = getAvailableResolutions(state.collection)[0];
    const imgSrc =
      item.filesByRes["preview"] ||
      item.filesByRes[state.resolution] ||
      item.filesByRes[fallbackRes];
    const decX = parseInt(item.hexX, 16);
    const decY = parseInt(item.hexY, 16);

    const card = document.createElement("article");
    card.className = "card";
    card.innerHTML = `
      <img class="card-thumb" src="${imgSrc}" alt="Crop ${item.coordsKey}" loading="lazy" />
      <div class="card-meta">
        <code>${item.hexX}_${item.hexY}</code>
        <span>x:${decX.toLocaleString()}, y:${decY.toLocaleString()}</span>
      </div>
    `;

    card.addEventListener("click", () => openLightbox(index));
    fragment.appendChild(card);
  });

  els.galleryGrid.innerHTML = "";
  els.galleryGrid.appendChild(fragment);
}

function openLightbox(index) {
  if (index < 0 || index >= state.items.length) return;
  state.lightboxIndex = index;

  const item = state.items[index];
  const availableRes = getAvailableResolutions(state.collection).filter((r) => item.filesByRes[r]);
  const previewRes = item.filesByRes[state.resolution] ? state.resolution : availableRes[availableRes.length - 1];

  const decX = parseInt(item.hexX, 16);
  const decY = parseInt(item.hexY, 16);

  els.lbImage.src = item.filesByRes[previewRes];
  els.lbTitle.textContent = `${formatCollectionName(state.collection)} (${previewRes.toUpperCase()})`;
  els.lbCoords.textContent = `Offset: ${item.hexX}_${item.hexY} (${decX.toLocaleString()}px, ${decY.toLocaleString()}px)`;

  els.lbDownloads.innerHTML = availableRes
    .map(
      (res) =>
        `<a class="dl-link" href="${item.filesByRes[res]}" download>Download ${res.toUpperCase()}</a>`
    )
    .join("");

  els.lightbox.classList.remove("hidden");
}

function closeLightbox() {
  els.lightbox.classList.add("hidden");
  els.lbImage.src = "";
  state.lightboxIndex = -1;
}

function stepLightbox(delta) {
  if (state.lightboxIndex === -1) return;
  const nextIndex = (state.lightboxIndex + delta + state.items.length) % state.items.length;
  openLightbox(nextIndex);
}

async function init() {
  try {
    const response = await fetch(`${OUTPUT_ROOT}/manifest.json`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    state.manifest = await response.json();

    const collections = Object.keys(state.manifest);
    if (collections.length === 0) {
      els.stats.textContent = "Manifest is empty";
      els.galleryGrid.innerHTML = `<div class="empty-state">Run crop_wallpapers.py first to generate wallpapers and manifest.json.</div>`;
      return;
    }

    state.collection = collections[0];
    renderControls();
    renderGallery();
  } catch (err) {
    els.stats.textContent = "Failed to load manifest.json";
    els.galleryGrid.innerHTML = `
      <div class="empty-state">
        Could not load <code>output_images/manifest.json</code>.<br/>
        Start a local web server from your project root (e.g., <code>python -m http.server 8000</code>) and open <code>http://localhost:8000/www/</code>.
      </div>
    `;
  }
}

els.collectionSelect.addEventListener("change", (e) => {
  state.collection = e.target.value;
  renderControls();
  renderGallery();
});

els.resolutionButtons.addEventListener("click", (e) => {
  const btn = e.target.closest(".res-btn");
  if (!btn) return;
  state.resolution = btn.dataset.res;
  renderControls();
  renderGallery();
});

els.closeBtn.addEventListener("click", closeLightbox);
els.prevBtn.addEventListener("click", () => stepLightbox(-1));
els.nextBtn.addEventListener("click", () => stepLightbox(1));

els.lightbox.addEventListener("click", (e) => {
  if (e.target === els.lightbox) closeLightbox();
});

document.addEventListener("keydown", (e) => {
  if (state.lightboxIndex === -1) return;
  if (e.key === "Escape") closeLightbox();
  if (e.key === "ArrowLeft") stepLightbox(-1);
  if (e.key === "ArrowRight") stepLightbox(1);
});

init();
