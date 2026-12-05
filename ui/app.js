const $ = (selector, root = document) => root.querySelector(selector);
const wall = $("#wall");
const wallArea = $("#wall-area");
const wallScroll = $("#wall-scroll");
const cropPanel = $("#crop-panel");
const cropInputs = [...cropPanel.querySelectorAll("[data-edge]")];
const cropStretch = $("#crop-stretch");
const sourceDialog = $("#source-dialog");
const settingsDialog = $("#settings-dialog");
const layoutsDialog = $("#layouts-dialog");
const layoutName = $("#layout-name");
const saveLayoutButton = $("#save-layout");
const opacity = $("#opacity");
const audioSetting = $("#audio-mode");
const hoverAudioSetting = $("#hover-audio-only");
const dragPreview = $("#drag-preview");
const dragTitle = $("#drag-title");
const dragDestination = $("#drag-destination");
const gridDialog = $("#grid-dialog");
const gridRows = $("#grid-rows");
const gridColumns = $("#grid-columns");
const gridEmpty = $("#grid-empty");
const addTileOptions = $("#add-tile-options");
const addTilesBelow = $("#add-tiles-below");
const addTilesRight = $("#add-tiles-right");
const centerHoverButton = $("#center-hover");
const urlInput = $("#source-url");
const filePicker = $("#file-picker");
const importPicker = $("#import-files");
const importStatus = $("#import-status");
const shuffleVideosButton = $("#shuffle-videos");
const queueMode = $("#queue-mode");
const playAll = $("#play-all");
const singleColumn = matchMedia("(max-width: 520px)");
const layout = await fetch("layout").then(response => response.json());

const icons = {
  mark: '<rect x="2.5" y="2.5" width="19" height="19" rx="3"/><path d="M7 16V8l5 5 5-5v8"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  layouts: '<rect x="7" y="7" width="13" height="13" rx="2"/><path d="M15 7V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h1"/>',
  grid: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 12h16M12 4v16"/>',
  row: '<rect x="4" y="4" width="16" height="7" rx="1.5"/><path d="M12 14v6m-3-3h6"/>',
  column: '<rect x="4" y="4" width="7" height="16" rx="1.5"/><path d="M17 9v6m-3-3h6"/>',
  center: '<rect x="7" y="7" width="10" height="10" rx="1.5"/><path d="M9 3h6m-6 18h6M3 9v6m18-6v6"/>',
  fullscreen: '<path d="M9 4H4v5m11-5h5v5m0 6v5h-5m-6 0H4v-5"/>',
  videos: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/>',
  play: '<path d="m8 5 12 7-12 7z" fill="currentColor" stroke-linejoin="round"/>',
  pause: '<path d="M9 5v14m6-14v14" stroke-width="2.8"/>',
  seek: '<path d="M19 7a8 8 0 1 0 1 9M19 3v5h-5m-3 1 4 3-4 3z"/>',
  next: '<path d="m5 6 10 6-10 6zm14 0v12"/>',
  resize: '<path d="M19 8 8 19m11-5-5 5M19 4v15H4"/>',
  crop: '<path d="M6 3v13a2 2 0 0 0 2 2h13M3 6h13a2 2 0 0 1 2 2v13"/>',
  drag: '<path d="M8 5h.01M16 5h.01M8 12h.01M16 12h.01M8 19h.01M16 19h.01" stroke-width="3"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  shuffle: '<path d="M3 5h2c5 0 9 14 14 14h2m-4-4 4 4-4 4M3 19h2c1.7 0 3.3-1.6 4.8-3.8m4.4-6.4C15.7 6.6 17.3 5 19 5h2m-4-4 4 4-4 4"/>',
  volume: '<path d="M3 9v6h4l5 4V5L7 9zm13 0a4 4 0 0 1 0 6m2-9a8 8 0 0 1 0 12"/>',
  settings: '<path d="M4 6h4m5 0h7M4 12h9m5 0h2M4 18h2m5 0h9"/><circle cx="10.5" cy="6" r="2"/><circle cx="15.5" cy="12" r="2"/><circle cx="8.5" cy="18" r="2"/>',
};

function icon(element, name) {
  element.querySelector("svg")?.remove();
  element.insertAdjacentHTML("afterbegin", `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`);
}

function applyIcons(root) {
  root.querySelectorAll("[data-icon]").forEach(element => icon(element, element.dataset.icon));
}

const samples = [
  { kind: "demo", title: "Breaking surf", url: "/demo/surf.mp4" },
  { kind: "demo", title: "Night crossing", url: "/demo/second.mp4" },
  { kind: "demo", title: "Alpine night", url: "/demo/third.mp4" },
];
const storageKey = "molo-view-wall-v1";
let saved = {};
try { saved = JSON.parse(localStorage.getItem(storageKey)) || {}; } catch {}
const tiles = [];
let pausedPlayers = null;
let dim = Math.min(100, Math.max(20, Number(saved.dim) || 78));
let audioMode = ["hover", "dim", "all"].includes(saved.audioMode) ? saved.audioMode : "hover";
let hoverAudioOnly = saved.hoverAudioOnly ?? (audioMode !== "dim");
let customColumns = null;
let centerHover = saved.centerHover === true;
let centerSlots = [];
let centerCandidate = null;
let centerLock = null;
let centerTimer;
let pointerOnWall = false;
let audible = null;
let hoveredWebsite = null;
let editing = null;
let cropTile = null;
let nextSiteId = 0;
let sitePlacementFrame;
let weights = {};
let moving = false;
let appHidden = false;
let cancelMove;
let layoutsDB;
let savedLayouts = [];

function wallSnapshot(sourceForStorage) {
  return {
    weights, columns: customColumns,
    tiles: tiles.map(tile => ({
      source: tile.source ? sourceForStorage(tile.source) : null,
      queue: tile.queue.map(sourceForStorage).filter(Boolean),
      framing: tile.framing,
    })),
  };
}

function save() {
  const state = { ...wallSnapshot(source => source.kind === "file" ? null : source), dim, audioMode, hoverAudioOnly, centerHover };
  try { localStorage.setItem(storageKey, JSON.stringify(state)); } catch {}
}

async function layoutStorage(mode, operation) {
  layoutsDB ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("molo-view-layouts", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("layouts", { keyPath: "key" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => {
    layoutsDB = null;
    throw error;
  });
  const db = await layoutsDB;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("layouts", mode);
    const request = operation(transaction.objectStore("layouts"));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error || request.error);
  });
}

function restoreWall(state) {
  importStatus.textContent = "";
  pausedPlayers = null;
  setCropTile(null);
  setAudio(null);
  for (const tile of tiles.splice(0)) removeTile(tile);
  const { gridColumns, gridRows, narrowRows } = state.weights ?? {};
  weights = { gridColumns, gridRows, narrowRows };
  customColumns = Number.isSafeInteger(state.columns) && state.columns > 0
    ? state.columns : null;
  const entries = Array.isArray(state.tiles) ? state.tiles : [...samples.map(source => ({ source })), {}];
  entries.forEach(({ source, queue, framing }) => {
    addTile(source ? { ...source } : null, Array.isArray(queue) ? queue.map(item => ({ ...item })) : [], framing);
  });
  applyLayout();
}

function layoutStatus(text) {
  const status = $("#layout-status");
  status.textContent = text;
  status.hidden = !text;
}

function updateSaveLabel() {
  const key = layoutName.value.trim().toLowerCase();
  saveLayoutButton.textContent = savedLayouts.some(layout => layout.key === key) ? "Update layout" : "Save layout";
}

function renderLayouts() {
  const list = $("#layout-list");
  list.replaceChildren();
  const empty = $("#layout-empty");
  empty.hidden = savedLayouts.length > 0;
  empty.textContent = "No saved layouts yet.";
  for (const preset of savedLayouts) {
    const row = document.createElement("li");
    const info = document.createElement("div");
    const name = document.createElement("strong");
    const detail = document.createElement("p");
    const open = document.createElement("button");
    const count = preset.tiles.length;
    name.textContent = preset.name;
    detail.className = "hint";
    detail.textContent = `${count} ${count === 1 ? "tile" : "tiles"} · ${preset.withSources ? "Sources included" : "Layout only"}`;
    open.className = "button outlined";
    open.textContent = "Open";
    open.setAttribute("aria-label", `Open ${preset.name}`);
    open.onclick = () => {
      layoutsDialog.close();
      restoreWall(preset);
      save();
    };
    info.append(name, detail);
    row.append(info, open);
    list.append(row);
  }
  updateSaveLabel();
}

function webURL(value) {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("Enter an HTTP or HTTPS video link.");
  }
  return url;
}

function sourceFromURL(value) {
  const url = webURL(value);
  const host = url.hostname.replace(/^www\./, "");
  const embed = url.pathname.match(/^\/embed\/([\w-]{11})\/?$/);
  if (embed && ["youtube.com", "m.youtube.com", "youtube-nocookie.com"].includes(host)) {
    return { kind: "site", title: "youtube.com", url: `https://www.youtube.com/watch?v=${embed[1]}` };
  }
  const filename = url.pathname.split("/").pop();
  const direct = /\.(mp4|webm|ogv|ogg|mov|m4v|mkv|m3u8)$/i.test(filename);
  return { kind: direct ? "direct" : "site", url: url.href, title: direct ? decodeURI(filename) : host };
}

function native(command) {
  window.ipc.postMessage(JSON.stringify(command));
}

const oppositeEdge = { top: "bottom", bottom: "top", left: "right", right: "left" };

function readFraming(value) {
  const edge = name => Math.min(95, Math.max(0, Math.round(Number(value?.[name]) || 0)));
  const top = edge("top");
  const left = edge("left");
  return { top, left, bottom: Math.min(edge("bottom"), 95 - top), right: Math.min(edge("right"), 95 - left),
    stretch: value?.stretch === true };
}

function applyFraming(tile) {
  const video = tile.video;
  if (video) {
    const { top, right, bottom, left, stretch } = tile.framing ?? readFraming(null);
    video.style.setProperty("object-view-box", tile.framing ? `inset(${top}% ${right}% ${bottom}% ${left}%)` : "");
    video.classList.toggle("is-framed", !!tile.framing);
    video.toggleAttribute("data-stretch", stretch);
    sizeFramedVideo(video, tile.framing);
  }
  queueSitePlacement();
}

function sizeFramedVideo(video, framing) {
  if (!framing || !video.videoWidth || !video.videoHeight) {
    video.style.removeProperty("--crop-aspect");
    return;
  }
  const { top, right, bottom, left } = framing;
  const aspect = video.videoWidth * (100 - left - right) / (video.videoHeight * (100 - top - bottom));
  video.style.setProperty("--crop-aspect", aspect);
}

function showCropValues() {
  if (!cropTile) return;
  $("#crop-tile-name").textContent = cropTile.title.textContent;
  const framing = cropTile.framing ?? readFraming(null);
  for (const input of cropInputs) {
    input.max = 95 - framing[oppositeEdge[input.dataset.edge]];
    input.value = framing[input.dataset.edge];
    input.labels[0].querySelector("output").value = `${input.value}%`;
  }
  cropStretch.checked = framing.stretch;
}

function setCropTile(tile) {
  if (cropTile === tile) return;
  cropTile?.crop.setAttribute("aria-pressed", "false");
  cropTile = tile;
  cropPanel.hidden = !tile;
  if (tile) {
    tile.crop.setAttribute("aria-pressed", "true");
    showCropValues();
    requestAnimationFrame(() => {
      if (cropTile === tile) tile.screen.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
  }
  queueSitePlacement();
}

function changeFraming(value) {
  if (!cropTile) return;
  cropTile.framing = value ? readFraming(value) : null;
  showCropValues();
  applyFraming(cropTile);
  save();
}

$("#crop-done").onclick = () => {
  const button = cropTile?.crop;
  setCropTile(null);
  button?.focus();
};
$("#crop-reset").onclick = () => changeFraming(null);
$("#crop-edges").oninput = event => changeFraming({ ...cropTile.framing, [event.target.dataset.edge]: event.target.valueAsNumber });
cropStretch.onchange = () => changeFraming({ ...cropTile.framing, stretch: cropStretch.checked });

function positionSites() {
  const scale = window.devicePixelRatio;
  const size = document.documentElement;
  const clip = wallScroll.getBoundingClientRect();
  const placement = [];
  const options = addTileOptions.matches(":popover-open") ? addTileOptions.getBoundingClientRect() : null;
  const physicalBounds = element => {
    const rect = element.getBoundingClientRect();
    if (options && rect.left < options.right && rect.right > options.left &&
        rect.top < options.bottom && rect.bottom > options.top) return null;
    const x = Math.round(Math.max(0, clip.left, rect.left) * scale);
    const y = Math.round(Math.max(0, rect.top) * scale);
    const width = Math.round(Math.min(size.clientWidth, clip.left + wallScroll.clientWidth, rect.right) * scale) - x;
    const height = Math.round(Math.min(size.clientHeight, rect.bottom) * scale) - y;
    return width > 0 && height > 0 ? { x, y, width, height } : null;
  };
  if (!appHidden && !moving && !document.hidden && !document.querySelector("dialog[open]")) {
    for (const tile of tiles) {
      if (!tile.siteId || tile.failed) continue;
      const bounds = physicalBounds(tile.screen);
      if (bounds) placement.push({ id: tile.siteId, bounds, hover: physicalBounds(tile.element) || bounds, framing: tile.framing });
    }
  }
  native({ type: "position", tiles: placement, dim, local_audio: !!audible?.player,
    audio_mode: audioMode, audio_only: hoverAudioOnly, center_hover: centerHover, center_audio: audible?.siteId });
}

function queueSitePlacement() {
  if (sitePlacementFrame) return;
  sitePlacementFrame = requestAnimationFrame(() => {
    sitePlacementFrame = null;
    positionSites();
  });
}

const observeScreens = new ResizeObserver(queueSitePlacement);

function automaticColumns() {
  return layout.columns[Math.min(tiles.length, layout.columns.length - 1)];
}

function currentColumns() {
  return customColumns ?? (singleColumn.matches ? 1 : automaticColumns());
}

function currentRows(columns = currentColumns()) {
  return Math.ceil(tiles.length / columns);
}

function layoutCenterView() {
  const live = new Set(tiles);
  centerSlots = centerSlots.filter(tile => live.delete(tile));
  centerSlots.push(...live);
  if (!centerSlots.length) {
    wall.style.removeProperty("--center-min-width");
    return;
  }
  if (!centerSlots[0].source) {
    const firstVideo = centerSlots.findIndex(tile => tile.source);
    if (firstVideo > 0) [centerSlots[0], centerSlots[firstVideo]] = [centerSlots[firstVideo], centerSlots[0]];
  }

  const sides = [[], [], [], []];
  centerSlots.slice(1).forEach((tile, index) => sides[index % sides.length].push(tile));
  const [top, left, right, bottom] = sides;
  const x = [left.length ? 21 : 0, right.length ? 21 : 0];
  const y = [top.length ? 22 : 0, bottom.length ? 22 : 0];
  const centerHeight = 100 - y[0] - y[1];
  const place = (tile, x, y, width, height) => {
    tile.element.style.setProperty("--center-slot", `${y}% ${100 - x - width}% ${100 - y - height}% ${x}%`);
    tile.element.classList.toggle("is-centered", tile === centerSlots[0]);
  };
  place(centerSlots[0], x[0], y[0], 100 - x[0] - x[1], centerHeight);
  for (const edge of [top, bottom]) {
    const width = 100 / edge.length;
    const isTop = edge === top;
    edge.forEach((tile, index) => place(tile, width * index, isTop ? 0 : 100 - y[1], width, y[isTop ? 0 : 1]));
  }
  for (const edge of [left, right]) {
    const height = centerHeight / edge.length;
    const isLeft = edge === left;
    edge.forEach((tile, index) => place(tile, isLeft ? 0 : 100 - x[1], y[0] + height * index, x[isLeft ? 0 : 1], height));
  }
  wall.style.setProperty("--center-min-width", `${Math.max(top.length, bottom.length) * 128}px`);
  wallArea.style.setProperty("--wall-min", `${Math.max(440, Math.max(left.length, right.length) * 160)}px`);
}

function promoteCenterTile(tile) {
  const index = centerSlots.indexOf(tile);
  if (!centerHover || index < 1 || !tile.source || !tiles.includes(tile)) return;
  centerLock = centerSlots[0];
  [centerSlots[0], centerSlots[index]] = [tile, centerSlots[0]];
  layoutCenterView();
  if (pointerOnWall) setAudio(tile);
  queueSitePlacement();
}

function updateCenterPointer(x, y) {
  if (!centerHover) return;
  const element = x === undefined ? null : document.elementFromPoint(x, y);
  const hoveredTile = element?.closest(".tile");
  const tile = hoveredTile ? tiles.find(item => item.element === hoveredTile) : null;
  const overWall = !!tile && !appHidden;
  if (pointerOnWall !== overWall) {
    pointerOnWall = overWall;
    setAudio(overWall ? centerSlots[0] : null);
  }
  if (centerLock && tile === centerLock) return;
  centerLock = null;
  const candidate = overWall && tile.source ? tile : null;
  if (candidate === centerCandidate) return;
  centerCandidate = candidate;
  clearTimeout(centerTimer);
  if (candidate && candidate !== centerSlots[0]) {
    centerTimer = setTimeout(() => {
      if (!appHidden && !document.querySelector("dialog[open]")) promoteCenterTile(candidate);
    }, 140);
  }
}

function applyLayout() {
  const narrow = !customColumns && singleColumn.matches;
  const columns = currentColumns();
  const rows = currentRows(columns);
  const rowKey = narrow ? "narrowRows" : "gridRows";
  wallArea.style.setProperty("--wall-min", `${Math.max(440, rows * 215)}px`);
  wall.style.setProperty("--wall-columns", columns);
  applyTracks("--column-tracks", "gridColumns", columns);
  applyTracks("--row-tracks", rowKey, rows);
  tiles.forEach((tile, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    tile.grid = { columns, rows, column, row, rowKey };
    tile.element.style.gridColumn = centerHover ? "" : column + 1;
    tile.element.style.gridRow = centerHover ? "" : row + 1;
    tile.resize.disabled = columns < 2 && rows < 2;
    tile.move.disabled = tiles.length < 2;
    if (centerHover && tile.source) tile.element.tabIndex = 0;
    else tile.element.removeAttribute("tabindex");
    tile.element.setAttribute("aria-label", `Tile ${index + 1}`);
  });
  if (centerHover) layoutCenterView();
  const sources = tiles.filter(tile => tile.source);
  $("#tile-count").textContent = `${sources.length} sources · ${tiles.length} ${tiles.length === 1 ? "tile" : "tiles"}`;
  shuffleVideosButton.disabled = sources.filter(tile => tile.source.kind === "file").length < 2;
  queueSitePlacement();
  updateGlobalPlayback();
}

function removeTile(tile) {
  if (cropTile === tile) setCropTile(null);
  detach(tile);
  observeScreens.unobserve(tile.screen);
  tile.element.remove();
}

function closeTile(tile) {
  const index = tiles.indexOf(tile);
  if (index < 0) return;
  importStatus.textContent = "";
  tiles.splice(index, 1);
  removeTile(tile);
  if (customColumns > tiles.length) customColumns = tiles.length || null;
  applyLayout();
  save();
  (tiles[Math.min(index, tiles.length - 1)]?.close ?? $("#add-tile")).focus();
}

function gridRequest() {
  const rows = gridRows.valueAsNumber;
  const columns = gridColumns.valueAsNumber;
  const count = rows * columns;
  const valid = gridRows.validity.valid && gridColumns.validity.valid && Number.isSafeInteger(count);
  const occupied = valid && tiles.slice(count).some(tile => tile.source || tile.queue.length);
  return { rows, columns, count, valid, occupied };
}

function updateGridSetup() {
  const { rows, columns, count, valid, occupied } = gridRequest();
  const preview = $("#grid-preview");
  preview.classList.toggle("is-invalid", !valid);
  if (valid) {
    preview.style.setProperty("--preview-columns", `${100 / columns}%`);
    preview.style.setProperty("--preview-rows", `${100 / rows}%`);
  }
  $("#grid-status").textContent = !valid ? "Enter valid row and column counts."
    : gridEmpty.checked && tiles.some(tile => tile.source || tile.queue.length) ? "This replaces the current panes and their sources."
    : occupied ? "Move occupied tiles into the first slots before shrinking, or start with empty tiles."
    : `${count} ${count === 1 ? "tile" : "tiles"}`;
  $("#apply-grid").textContent = gridEmpty.checked ? "Create empty grid" : "Apply grid";
  $("#apply-grid").disabled = !valid || (occupied && !gridEmpty.checked);
}

$("#grid-setup").onclick = () => {
  gridColumns.value = currentColumns();
  gridRows.value = Math.max(1, currentRows());
  gridEmpty.checked = false;
  updateGridSetup();
  gridDialog.showModal();
  setAudio(null);
};
for (const [button, field] of [["#add-row", gridRows], ["#add-column", gridColumns]]) {
  $(button).onclick = () => {
    field.value = field.validity.valid ? field.valueAsNumber + 1 : 1;
    updateGridSetup();
  };
}
$("#grid-form").oninput = updateGridSetup;
$("#grid-form").onsubmit = event => {
  event.preventDefault();
  const { rows, columns, count, valid, occupied } = gridRequest();
  if (!valid || (occupied && !gridEmpty.checked)) return;
  gridDialog.close();
  applyGrid(rows, columns, gridEmpty.checked);
};

function applyGrid(rows, columns, empty = false, keepSizes = false) {
  importStatus.textContent = "";
  const count = rows * columns;
  const oldColumns = currentColumns();
  const oldRows = currentRows(oldColumns);
  const oldRowKey = tiles[0]?.grid.rowKey;
  const expands = !empty && columns > oldColumns && rows >= oldRows;
  if (empty) {
    for (const tile of tiles.splice(0)) removeTile(tile);
  } else {
    for (const tile of tiles.splice(count)) removeTile(tile);
  }
  const oldCount = tiles.length;
  while (tiles.length < count) addTile();
  if (expands) {
    const oldTiles = tiles.slice(0, oldCount);
    const newTiles = tiles.slice(oldCount);
    let nextBlank = 0;
    for (let index = 0; index < count; index++) {
      const column = index % columns;
      const oldIndex = Math.floor(index / columns) * oldColumns + column;
      tiles[index] = (column < oldColumns && oldTiles[oldIndex]) || newTiles[nextBlank++];
    }
    syncTileOrder();
  }
  customColumns = columns;
  weights = keepSizes ? {
    gridColumns: growTracks(weights.gridColumns, oldColumns, columns),
    gridRows: growTracks(weights[oldRowKey], oldRows, rows),
  } : {};
  applyLayout();
  save();
}

function growTracks(values, previousCount, count) {
  if (values?.length !== previousCount || !previousCount || !values.every(value => Number.isFinite(value) && value > 0)) return;
  const average = values.reduce((sum, value) => sum + value, 0) / previousCount;
  return [...values, ...Array(count - previousCount).fill(average)];
}

function applyTracks(property, key, count) {
  const values = weights[key];
  const sized = Array.isArray(values) && values.length === count && values.every(value => Number.isFinite(value) && value > 0);
  const tracks = sized ? values.map(size => `minmax(0, ${size}fr)`).join(" ") : `repeat(${count}, minmax(0, 1fr))`;
  wall.style.setProperty(property, count ? tracks : "none");
}

function resizeTracks(sizes, index, delta, minimum) {
  const edge = Math.min(index, sizes.length - 2);
  const total = sizes[edge] + sizes[edge + 1];
  const min = Math.min(minimum, total / 2);
  const first = Math.max(min, Math.min(total - min, sizes[edge] + delta));
  return sizes.map((size, item) => item === edge ? first : item === edge + 1 ? total - first : size);
}

function resizeStart(tile) {
  const style = getComputedStyle(wall);
  return {
    ...tile.grid,
    columnSizes: style.gridTemplateColumns.split(" ").map(Number.parseFloat),
    rowSizes: style.gridTemplateRows.split(" ").map(Number.parseFloat),
  };
}

function resizeTile(start, dx, dy) {
  if (dx !== null && start.columns > 1) {
    weights.gridColumns = resizeTracks(start.columnSizes, start.column, dx, 155);
    applyTracks("--column-tracks", "gridColumns", start.columns);
  }
  if (dy !== null && start.rows > 1) {
    weights[start.rowKey] = resizeTracks(start.rowSizes, start.row, dy, 112);
    applyTracks("--row-tracks", start.rowKey, start.rows);
  }
  queueSitePlacement();
}

function connectResize(tile) {
  const button = tile.resize;
  let drag;
  button.onpointerdown = event => {
    if (event.button !== 0 || drag) return;
    drag = { ...resizeStart(tile), x: event.clientX, y: event.clientY };
    button.setPointerCapture(event.pointerId);
  };
  button.onpointermove = event => {
    if (drag && button.hasPointerCapture(event.pointerId)) {
      resizeTile(drag, event.clientX - drag.x, event.clientY - drag.y);
    }
  };
  button.onlostpointercapture = () => {
    drag = null;
    save();
  };
  button.onkeydown = event => {
    const movements = { ArrowLeft: [-20, null], ArrowRight: [20, null], ArrowUp: [null, -20], ArrowDown: [null, 20] };
    if (!(event.key in movements)) return;
    event.preventDefault();
    resizeTile(resizeStart(tile), ...movements[event.key]);
    save();
  };
}

function syncTileOrder() {
  tiles.forEach((item, index) => {
    const next = wall.children[index];
    if (item.element === next) return;
    if (wall.moveBefore) wall.moveBefore(item.element, next ?? null);
    else wall.insertBefore(item.element, next ?? null);
  });
}

function moveTile(tile, target) {
  const from = tiles.indexOf(tile);
  const to = tiles.indexOf(target);
  if (from < 0 || to < 0 || from === to) return;
  [tiles[from], tiles[to]] = [tiles[to], tiles[from]];
  applyLayout();
  save();
  $("#drag-announcement").textContent = `${tile.title.textContent} moved to tile ${to + 1}.`;
}

function connectMove(tile) {
  let start;
  let target;
  let cursor;
  let scrollFrame;
  const handle = tile.move;
  const tileAtPointer = ({ x, y }) => {
    const element = document.elementFromPoint(x, y)?.closest(".tile");
    return tiles.find(item => item.element === element);
  };
  const previewTarget = () => {
    const next = tileAtPointer(cursor);
    const slot = next && next !== tile ? next : null;
    if (slot === target) return;
    target?.element.classList.remove("is-drop-target");
    target = slot;
    target?.element.classList.add("is-drop-target");
    dragDestination.textContent = target
      ? target.source ? `Swap with ${target.title.textContent}` : `Drop into tile ${tiles.indexOf(target) + 1}`
      : "Drag to another tile";
  };
  const scrollDuringDrag = () => {
    scrollFrame = null;
    if (!moving || !cursor) return;
    const edgeSpeed = (value, size) => value < 44 ? -14 : value > size - 44 ? 14 : 0;
    const bounds = wallScroll.getBoundingClientRect();
    const left = wallScroll.scrollLeft;
    const top = scrollY;
    wallScroll.scrollLeft += edgeSpeed(cursor.x - bounds.left, wallScroll.clientWidth);
    scrollBy(0, edgeSpeed(cursor.y, innerHeight));
    if (left !== wallScroll.scrollLeft || top !== scrollY) {
      previewTarget();
      scrollFrame = requestAnimationFrame(scrollDuringDrag);
    }
  };
  const finish = destination => {
    if (!start) return;
    const { id } = start;
    start = null;
    cancelMove = null;
    if (scrollFrame) cancelAnimationFrame(scrollFrame);
    scrollFrame = null;
    cursor = null;
    if (moving) {
      moving = false;
      target?.element.classList.remove("is-drop-target");
      target = null;
      dragPreview.hidden = true;
      wall.classList.remove("is-reordering");
      tile.element.classList.remove("is-moving");
      if (destination) moveTile(tile, destination);
      queueSitePlacement();
    }
    if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id);
  };
  handle.onpointerdown = event => {
    if (event.button !== 0 || cancelMove) return;
    handle.setPointerCapture(event.pointerId);
    start = { id: event.pointerId, x: event.clientX, y: event.clientY };
    cancelMove = () => finish(null);
  };
  handle.onpointermove = event => {
    if (start?.id !== event.pointerId) return;
    if (!moving && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 4) return;
    if (!moving) {
      moving = true;
      dragTitle.textContent = tile.title.textContent;
      dragDestination.textContent = "Drag to another tile";
      dragPreview.hidden = false;
      wall.classList.add("is-reordering");
      tile.element.classList.add("is-moving");
      setAudio(null);
      positionSites();
    }
    cursor = { x: event.clientX, y: event.clientY };
    const width = Math.min(242, innerWidth - 16);
    const x = Math.max(8, cursor.x + 14 + width <= innerWidth ? cursor.x + 14 : cursor.x - width - 14);
    const y = Math.max(8, cursor.y + 70 <= innerHeight ? cursor.y + 14 : cursor.y - 70);
    dragPreview.style.transform = `translate(${x}px, ${y}px)`;
    previewTarget();
    if (!scrollFrame) scrollFrame = requestAnimationFrame(scrollDuringDrag);
  };
  handle.onpointerup = event => {
    if (start?.id === event.pointerId) {
      finish(moving ? tileAtPointer({ x: event.clientX, y: event.clientY }) : null);
    }
  };
  handle.onlostpointercapture = event => { if (start?.id === event.pointerId) finish(null); };
  handle.onkeydown = event => {
    if (cancelMove) return;
    const index = tiles.indexOf(tile);
    const { column, columns } = tile.grid;
    const positions = { ArrowLeft: column > 0 ? index - 1 : -1, ArrowRight: column < columns - 1 ? index + 1 : -1,
      ArrowUp: index - columns, ArrowDown: index + columns };
    if (!(event.key in positions)) return;
    event.preventDefault();
    moveTile(tile, tiles[positions[event.key]]);
  };
}

function syncAudio(tile) {
  const active = !appHidden && (audioMode === "all" || audible === tile) && !!(tile.player || tile.siteId) && !tile.failed;
  const dimOthers = audioMode === "dim" && dim < 100;
  tile.player?.mute(!active);
  tile.element.classList.toggle("is-dim", dimOthers && !!audible && audible !== tile && !!tile.source);
  tile.indicator.hidden = audioMode !== "dim" || !active;
}

function setAudio(tile) {
  const previous = audible;
  audible = !appHidden && audioMode !== "all" && !moving && !document.hidden && (tile?.player || tile?.siteId) && !tile.failed && !document.querySelector("dialog[open]") ? tile : null;
  if (previous) syncAudio(previous);
  tiles.forEach(other => { if (other !== previous) syncAudio(other); });
  $("#audio-label").textContent = audioMode === "all" ? "Audio on all panes"
    : audible ? `Audio · ${audible.title.textContent}` : "Hover a tile to hear it";
  queueSitePlacement();
}

function setDim(value) {
  dim = value;
  wall.style.setProperty("--inactive-opacity", dim / 100);
  opacity.value = dim;
  $("#opacity-value").value = `${dim}%`;
  $("#opacity-status").textContent = dim === 100 ? "Dimming off" : `Inactive opacity ${dim}%`;
  tiles.forEach(syncAudio);
  queueSitePlacement();
}

function updateGlobalPlayback() {
  playAll.disabled = !tiles.some(tile => tile.player && tile.player.ready !== false && !tile.failed);
  const playing = tiles.some(tile => tile.playing);
  playAll.textContent = playing ? "Pause all" : pausedPlayers ? "Resume all" : "Play all";
  icon(playAll, playing ? "pause" : "play");
}

function updateTile(tile) {
  tile.title.textContent = tile.source?.title || "Empty tile";
  if (cropTile === tile) showCropValues();
  tile.element.classList.toggle("is-website", tile.source?.kind === "site");
  tile.websiteSlot.textContent = tile.source?.kind === "site" ? tile.title.textContent : "";
  tile.empty.hidden = !!tile.source;
  const kind = { demo: "Sample video", file: "Local file", direct: "Direct video", site: "Website · drop sources here" }[tile.source?.kind] || "No source";
  tile.play.hidden = tile.seek.hidden = tile.source?.kind === "site";
  tile.detail.textContent = tile.queue.length ? `${kind} · ${tile.queue.length} queued` : kind;
  icon(tile.play, tile.playing ? "pause" : "play");
  tile.play.title = tile.playing ? "Pause" : "Play";
  tile.play.setAttribute("aria-label", tile.play.title);
  tile.play.disabled = !tile.player || tile.player.ready === false || tile.failed;
  tile.seek.disabled = tile.play.disabled;
  tile.next.hidden = !tile.queue.length;
  updateGlobalPlayback();
}

function message(tile, value = "") {
  tile.messageText.textContent = value;
  tile.message.hidden = !value;
  tile.permission.hidden = true;
  tile.permission.onclick = null;
}

function fail(tile, reason) {
  tile.failed = true;
  tile.playing = false;
  tile.player?.mute(true);
  if (audible === tile) setAudio(null);
  message(tile, reason);
  updateTile(tile);
}

function openSource(tile) {
  importStatus.textContent = "";
  editing = tile;
  urlInput.value = "";
  filePicker.value = "";
  queueMode.checked = false;
  queueMode.disabled = !tile.source;
  sourceDialog.showModal();
  setAudio(null);
}

function addTile(source = null, queue = [], framing) {
  const element = $("#tile-template").content.firstElementChild.cloneNode(true);
  applyIcons(element);
  const tile = {
    element, source: null, queue, framing: framing ? readFraming(framing) : null, revision: 0, screen: $(".screen", element),
    websiteSlot: $(".website-slot", element),
    title: $("h2", element), detail: $(".tile-info p", element),
    picture: $(".picture", element), empty: $(".empty", element),
    message: $(".tile-message", element), messageText: $(".tile-message [role=status]", element),
    permission: $(".tile-message button", element), indicator: $(".audio-indicator", element),
    play: $(".play", element), seek: $(".seek", element), next: $(".next", element),
    resize: $(".resize", element), move: $(".move", element), close: $(".close-tile", element), crop: $(".crop", element),
  };
  $(".source", element).onclick = $(".empty-add", element).onclick = () => openSource(tile);
  tile.play.onclick = () => tile.playing ? tile.player?.pause() : tile.player?.play();
  tile.seek.onclick = () => tile.player?.seek();
  tile.next.onclick = () => nextVideo(tile);
  tile.close.onclick = () => closeTile(tile);
  tile.crop.onclick = () => setCropTile(cropTile === tile ? null : tile);
  element.addEventListener("focus", () => {
    if (centerHover && tile.source) promoteCenterTile(tile);
  });
  element.addEventListener("pointerenter", event => {
    if (!centerHover && event.pointerType === "mouse") setAudio(tile);
  });
  element.addEventListener("pointerleave", () => {
    if (!centerHover && audible === tile) setAudio(null);
  });
  element.addEventListener("pointermove", event => {
    if (!centerHover && event.pointerType === "mouse" && audible !== tile && tile.player && !tile.failed) setAudio(tile);
  });
  tiles.push(tile);
  wall.append(element);
  observeScreens.observe(tile.screen);
  connectResize(tile);
  connectMove(tile);
  connectSourceDrop(tile);
  updateTile(tile);
  if (source) loadSource(tile, source);
  return tile;
}

function detach(tile) {
  tile.revision++;
  pausedPlayers?.delete(tile.player);
  if (tile.siteId) {
    native({ type: "close", id: tile.siteId });
    tile.siteId = null;
  }
  tile.player?.destroy();
  tile.player = null;
  tile.video = null;
  tile.playing = false;
  tile.failed = false;
  tile.picture.replaceChildren();
  if (audible === tile) setAudio(null);
}

function nextVideo(tile) {
  if (!tile.queue.length) return;
  loadSource(tile, tile.queue.shift(), true);
  save();
}

function nativePlayer(tile, source, autoPlay) {
  const video = document.createElement("video");
  const objectUrl = source.kind === "file" ? URL.createObjectURL(source.file) : null;
  video.playsInline = true;
  video.muted = audioMode !== "all";
  video.preload = "auto";
  if (source.kind === "demo") video.dataset.demo = "";
  video.src = objectUrl || (source.kind === "demo" ? source.url.replace(/^\//, "") : source.url);
  const play = () => video.play().catch(error => {
    if (error.name === "NotAllowedError" && video.isConnected) message(tile, "Press Play to start this video.");
  });
  const seek = seconds => {
    if (video.readyState >= HTMLMediaElement.HAVE_METADATA) {
      video.currentTime = Math.min(video.duration, Math.max(0, video.currentTime + seconds));
    }
  };
  video.addEventListener("play", () => {
    if (!video.isConnected) return;
    tile.playing = true;
    message(tile);
    updateTile(tile);
  });
  video.addEventListener("pause", () => {
    if (!video.isConnected) return;
    tile.playing = false;
    updateTile(tile);
  });
  video.addEventListener("ended", () => {
    if (video.isConnected) nextVideo(tile);
  });
  video.addEventListener("resize", () => sizeFramedVideo(video, tile.framing));
  video.addEventListener("error", () => {
    if (video.isConnected) fail(tile, "This video could not play. Try an MP4 or WebM file or another link.");
  });
  video.addEventListener("click", () => {
    if (source.kind === "file") seek(5);
    else if (!hoverAudioOnly) video.paused ? play() : video.pause();
  });
  if (source.kind === "file") {
    video.addEventListener("contextmenu", event => {
      if (event.button !== 2) return;
      event.preventDefault();
      seek(-5);
    });
  }
  tile.picture.append(video);
  tile.video = video;
  tile.player = {
    play, pause: () => video.pause(), mute: muted => { video.muted = muted; },
    seek: () => { if (Number.isFinite(video.duration)) seek(10); },
    destroy: () => {
      video.remove();
      video.pause();
      video.removeAttribute("src");
      video.load();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    },
  };
  syncAudio(tile);
  applyFraming(tile);
  if (autoPlay) play();
}

async function loadSource(tile, source, autoPlay = false) {
  detach(tile);
  const revision = tile.revision;
  if (["web", "youtube"].includes(source.kind)) source = sourceFromURL(source.url);
  tile.source = source;
  message(tile);
  updateTile(tile);
  applyLayout();
  try {
    if (source.kind === "site") {
      tile.siteId = ++nextSiteId;
      native({ type: "open", id: tile.siteId, url: source.url });
      queueSitePlacement();
    } else {
      if (source.kind === "file" && source.handle) {
        const permission = await source.handle.queryPermission({ mode: "read" });
        if (tile.revision !== revision) return;
        if (permission !== "granted") {
          fail(tile, "Allow access to reopen this local video.");
          tile.permission.hidden = false;
          tile.permission.onclick = async () => {
            tile.permission.disabled = true;
            try {
              if (await source.handle.requestPermission({ mode: "read" }) === "granted" && tile.revision === revision) {
                loadSource(tile, source, true);
              }
            } catch {
              if (tile.revision === revision) fail(tile, "Choose the local file again to restore access.");
            } finally {
              tile.permission.disabled = false;
            }
          };
          return;
        }
        const file = await source.handle.getFile();
        if (tile.revision !== revision) return;
        source = { ...source, file };
      }
      nativePlayer(tile, source, autoPlay);
    }
    if (tile.revision === revision) updateTile(tile);
  } catch (error) {
    if (tile.revision === revision) fail(tile, source.kind === "file"
      ? "The local file is unavailable. Choose it again to restore playback."
      : error.message || "The video could not load.");
  }
}

function assignSources(tile, sources, append) {
  if (append) {
    tile.queue.push(...sources);
    updateTile(tile);
  } else {
    tile.queue = sources.slice(1);
    loadSource(tile, sources[0], true);
  }
  save();
}

function chooseSources(sources) {
  if (!editing || !sources.length) return;
  sourceDialog.close();
  assignSources(editing, sources, queueMode.checked && editing.source);
}

function emptyTiles() {
  return tiles.filter(tile => !tile.source && !tile.queue.length);
}

function importVideos(sources) {
  if (!sources.length) return;
  const available = emptyTiles();
  if (sources.length > available.length) {
    const selected = sources.length === 1 ? "1 video selected" : `${sources.length} videos selected`;
    const spaces = available.length === 1 ? "1 empty tile" : `${available.length} empty tiles`;
    importStatus.textContent = `${selected}, ${spaces}. Add tiles or choose fewer videos.`;
    return;
  }
  sources.forEach((source, index) => loadSource(available[index], source, true));
  save();
  importStatus.textContent = sources.length === 1 ? "1 video imported." : `${sources.length} videos imported.`;
}

function shuffleVideos() {
  const positions = [];
  tiles.forEach((tile, index) => {
    if (tile.source?.kind === "file") positions.push(index);
  });
  if (positions.length < 2) return;

  const original = positions.map(index => tiles[index]);
  const shuffled = original.slice();
  do {
    for (let index = shuffled.length - 1; index > 0; index--) {
      const other = Math.floor(Math.random() * (index + 1));
      [shuffled[index], shuffled[other]] = [shuffled[other], shuffled[index]];
    }
  } while (shuffled.every((tile, index) => tile === original[index]));

  const replacements = new Map(original.map((tile, index) => [tile, shuffled[index]]));
  centerSlots = centerSlots.map(tile => replacements.get(tile) ?? tile);
  positions.forEach((position, index) => { tiles[position] = shuffled[index]; });
  syncTileOrder();
  applyLayout();
  if (centerHover && pointerOnWall) setAudio(centerSlots[0]);
  save();
  importStatus.textContent = `Shuffled ${shuffled.length} videos.`;
}

function connectSourceDrop(tile) {
  const acceptsDrop = event => event.dataTransfer?.types.some(type =>
    ["Files", "text/uri-list", "text/plain"].includes(type));
  tile.element.ondragover = event => {
    if (!acceptsDrop(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    tile.element.classList.add("is-source-drop");
  };
  tile.element.ondragleave = event => {
    if (!tile.element.contains(event.relatedTarget)) tile.element.classList.remove("is-source-drop");
  };
  tile.element.ondrop = event => {
    tile.element.classList.remove("is-source-drop");
    if (!acceptsDrop(event)) return;
    event.preventDefault();
    const { files } = event.dataTransfer;
    const sources = [...files].filter(file => file.type.startsWith("video/") ||
      /\.(mp4|webm|ogv|ogg|mov|m4v|mkv|avi|wmv|mpeg|mpg|ts|m2ts|flv|3gp)$/i.test(file.name))
      .map(file => ({ kind: "file", title: file.name, file }));
    if (!files.length) {
      const links = event.dataTransfer.getData("text/uri-list") || event.dataTransfer.getData("text/plain");
      for (const link of links.split(/\r?\n/)) {
        const value = link.trim();
        if (!/^https?:\/\//i.test(value)) continue;
        try { sources.push(sourceFromURL(value)); } catch {}
      }
    }
    if (sources.length) assignSources(tile, sources, false);
  };
}

// Keep Windows from navigating away if a file or link misses a pane.
document.addEventListener("dragover", event => event.preventDefault());
document.addEventListener("drop", event => event.preventDefault());

addTileOptions.onbeforetoggle = event => {
  if (event.newState !== "open") return;
  const columns = currentColumns();
  const rows = currentRows(columns);
  const unfilled = rows * columns - tiles.length;
  for (const [button, count] of [[addTilesBelow, columns + unfilled], [addTilesRight, Math.max(1, rows) + unfilled]]) {
    $(".axis-count", button).textContent = `+${count} ${count === 1 ? "tile" : "tiles"}`;
  }
};
addTileOptions.ontoggle = queueSitePlacement;
addTilesBelow.onclick = () => {
  addTileOptions.hidePopover();
  applyGrid(currentRows() + 1, currentColumns(), false, true);
};
addTilesRight.onclick = () => {
  addTileOptions.hidePopover();
  applyGrid(Math.max(1, currentRows()), tiles.length ? currentColumns() + 1 : 1, false, true);
};
$("#settings").onclick = () => {
  settingsDialog.showModal();
  setAudio(null);
};
$("#layouts").onclick = async () => {
  layoutsDialog.showModal();
  setAudio(null);
  $("#layout-list").replaceChildren();
  $("#layout-empty").hidden = false;
  $("#layout-empty").textContent = "Loading layouts…";
  saveLayoutButton.disabled = true;
  layoutStatus("");
  try {
    savedLayouts = await layoutStorage("readonly", store => store.getAll());
    renderLayouts();
    saveLayoutButton.disabled = false;
  } catch {
    $("#layout-empty").textContent = "Saved layouts are unavailable in this browser profile.";
  }
};
layoutName.oninput = () => {
  layoutName.setCustomValidity("");
  updateSaveLabel();
};
$("#layout-form").onsubmit = async event => {
  event.preventDefault();
  if (saveLayoutButton.disabled) return;
  const name = layoutName.value.trim();
  if (!name) {
    layoutName.setCustomValidity("Enter a name for this layout.");
    layoutName.reportValidity();
    return;
  }
  const key = name.toLowerCase();
  const withSources = $("#layout-sources").checked;
  const preset = { name, key, withSources, ...wallSnapshot(source => withSources ? source : null) };
  const index = savedLayouts.findIndex(item => item.key === key);
  saveLayoutButton.disabled = true;
  try {
    await layoutStorage("readwrite", store => index === -1 ? store.add(preset) : store.put(preset));
    if (index === -1) savedLayouts.push(preset);
    else savedLayouts[index] = preset;
    savedLayouts.sort((a, b) => a.name.localeCompare(b.name));
    layoutName.value = "";
    renderLayouts();
    layoutStatus(`Saved “${name}”.`);
  } catch (error) {
    layoutStatus(error?.name === "QuotaExceededError"
      ? "There is insufficient storage for these files. Try saving the grid alone."
      : "Could not save this layout. Try opening Layouts again.");
  } finally {
    saveLayoutButton.disabled = false;
  }
};
function togglePlayback(includeSites) {
  const playing = tiles.filter(tile => tile.video && !tile.video.paused && !tile.video.ended);
  if (playing.length || (includeSites && !pausedPlayers && tiles.some(tile => tile.siteId))) {
    pausedPlayers ??= new Set();
    for (const tile of playing) {
      pausedPlayers.add(tile.player);
      tile.player.pause();
    }
    native({ type: "site_playback", playing: false });
  } else {
    const toResume = pausedPlayers;
    pausedPlayers = null;
    for (const tile of tiles) {
      if (!tile.failed && (!toResume || toResume.has(tile.player))) tile.player?.play();
    }
    if (toResume) native({ type: "site_playback", playing: true });
  }
  updateGlobalPlayback();
}
playAll.onclick = () => togglePlayback(false);
addEventListener("molo-toggle-playback", () => togglePlayback(true));
$("#source-form").onsubmit = event => {
  event.preventDefault();
  try {
    chooseSources([sourceFromURL(urlInput.value.trim())]);
  } catch (error) {
    urlInput.setCustomValidity(error.message);
    urlInput.reportValidity();
  }
};
urlInput.oninput = () => urlInput.setCustomValidity("");
sourceDialog.addEventListener("close", () => urlInput.setCustomValidity(""));
async function browseVideoSources(fallback, onChoose) {
  fallback.value = "";
  if (!window.showOpenFilePicker) {
    fallback.click();
    return;
  }
  let handles;
  try {
    handles = await window.showOpenFilePicker({
      multiple: true,
      types: [{ description: "Video files", accept: { "video/*": [".mkv", ".mp4", ".webm", ".mov", ".m4v", ".ogv"] } }],
    });
  } catch (error) {
    if (error.name !== "AbortError") fallback.click();
    return;
  }
  onChoose(handles.map(handle => ({ kind: "file", title: handle.name, handle })));
}

$("#browse").onclick = () => {
  const tile = editing;
  browseVideoSources(filePicker, sources => {
    if (sourceDialog.open && editing === tile) chooseSources(sources);
  });
};
$("#import-videos").onclick = () => {
  if (!emptyTiles().length) {
    importStatus.textContent = "Add empty tiles in Grid setup before importing.";
    return;
  }
  importStatus.textContent = "";
  browseVideoSources(importPicker, importVideos);
};
shuffleVideosButton.onclick = shuffleVideos;
for (const [picker, onChoose] of [[filePicker, chooseSources], [importPicker, importVideos]]) {
  picker.onchange = () => onChoose(Array.from(picker.files, file => ({ kind: "file", title: file.name, file })));
}
document.querySelectorAll(".close-dialog").forEach(button => {
  button.onclick = () => button.closest("dialog").close();
});
opacity.oninput = () => { setDim(Number(opacity.value)); save(); };
const hoveredAudioMode = () => hoverAudioOnly ? "hover" : "dim";
function updateAudioSetting() {
  audioSetting.value = audioMode === "all" ? "all" : "hover";
  hoverAudioSetting.checked = hoverAudioOnly;
  $("#opacity-setting").hidden = $("#opacity-status").hidden = audioMode !== "dim";
  const hovered = centerHover ? (pointerOnWall ? centerSlots[0] : null) : hoveredWebsite?.siteId && tiles.includes(hoveredWebsite)
    ? hoveredWebsite : tiles.find(tile => tile.element.matches(":hover"));
  setAudio(hovered);
}
audioSetting.onchange = () => {
  audioMode = audioSetting.value === "all" ? "all" : hoveredAudioMode();
  updateAudioSetting();
  save();
};
function toggleHoverAudio() {
  hoverAudioOnly = !hoverAudioOnly;
  if (audioMode !== "all") audioMode = hoveredAudioMode();
  updateAudioSetting();
  save();
}
function toggleAudioMode() {
  audioMode = audioMode === "all" ? hoveredAudioMode() : "all";
  updateAudioSetting();
  save();
}
hoverAudioSetting.onchange = toggleHoverAudio;
addEventListener("molo-toggle-hover-audio", toggleHoverAudio);
addEventListener("molo-toggle-audio-mode", toggleAudioMode);
const presentation = action => native({ type: "presentation", action });
function showCenterView() {
  wall.classList.toggle("is-center-hover", centerHover);
  centerHoverButton.setAttribute("aria-pressed", centerHover);
  clearTimeout(centerTimer);
  centerCandidate = centerLock = null;
  pointerOnWall = false;
  centerSlots = [];
  setAudio(null);
  applyLayout();
}
centerHoverButton.onclick = () => {
  centerHover = !centerHover;
  showCenterView();
  save();
};
addEventListener("pointermove", event => {
  if (event.pointerType === "mouse") updateCenterPointer(event.clientX, event.clientY);
});
addEventListener("molo-center-pointer", ({ detail }) => {
  if (detail) updateCenterPointer(detail[0] / devicePixelRatio, detail[1] / devicePixelRatio);
  else updateCenterPointer();
});
$("#fullscreen").onclick = () => presentation("fullscreen");
$("#videos-only").onclick = () => presentation("videos_only");
addEventListener("molo-presentation", ({ detail }) => {
  if (detail.videosOnly || detail.hidden) {
    cancelMove?.();
    if (addTileOptions.matches(":popover-open")) addTileOptions.hidePopover();
  }
  const changedVisibility = appHidden !== detail.hidden;
  appHidden = detail.hidden;
  if (appHidden) updateCenterPointer();
  document.body.classList.toggle("videos-only", detail.videosOnly);
  $("#fullscreen").setAttribute("aria-pressed", detail.fullscreen);
  $("#videos-only").setAttribute("aria-pressed", detail.videosOnly);
  if (changedVisibility) {
    setAudio(null);
    positionSites();
  } else {
    queueSitePlacement();
  }
});
addEventListener("keydown", event => {
  if (event.repeat || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
  if (event.key === "Escape") {
    event.preventDefault();
    presentation("hide");
    return;
  }
  if (event.composedPath().some(node => node instanceof HTMLElement &&
      (node.isContentEditable || node.matches("input, textarea, select, [role=textbox]")))) return;
  if (event.key === " ") {
    if (event.target !== playAll && event.target instanceof Element && event.target.closest("button, [role=button]")) return;
    event.preventDefault();
    togglePlayback(true);
    return;
  }
  const key = event.key.toLowerCase();
  if (!["f", "v", "h", "m"].includes(key)) return;
  event.preventDefault();
  if (key === "f") presentation("fullscreen");
  else if (key === "v") presentation("videos_only");
  else if (key === "h") toggleHoverAudio();
  else toggleAudioMode();
});
singleColumn.addEventListener("change", applyLayout);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) setAudio(null);
  positionSites();
});
addEventListener("scroll", queueSitePlacement);
wallScroll.addEventListener("scroll", queueSitePlacement);
addEventListener("resize", queueSitePlacement);
const dialogObserver = new MutationObserver(positionSites);
document.querySelectorAll("dialog").forEach(dialog => dialogObserver.observe(dialog, { attributes: true, attributeFilter: ["open"] }));
addEventListener("molo-site-hover", event => {
  const tile = tiles.find(item => item.siteId && item.siteId === event.detail);
  hoveredWebsite = tile ?? null;
  if (!centerHover && audioMode !== "all" && (tile || audible?.siteId)) setAudio(tile);
});
addEventListener("molo-site-error", event => {
  const tile = tiles.find(item => item.siteId === event.detail);
  if (tile) fail(tile, "This website could not open. Check the address or choose another source.");
});
window.addEventListener("blur", () => {
  if (!centerHover && !audible?.siteId) setAudio(null);
});
document.documentElement.addEventListener("pointerleave", () => {
  if (!centerHover && !audible?.siteId) setAudio(null);
});
applyIcons(document);
setDim(dim);
updateAudioSetting();
restoreWall(saved);
showCenterView();
presentation("sync");
