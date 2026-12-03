const $ = (selector, root = document) => root.querySelector(selector);
const wall = $("#wall");
const splitter = $("#splitter");
const sourceDialog = $("#source-dialog");
const settingsDialog = $("#settings-dialog");
const layoutsDialog = $("#layouts-dialog");
const layoutName = $("#layout-name");
const saveLayoutButton = $("#save-layout");
const opacity = $("#opacity");
const urlInput = $("#source-url");
const filePicker = $("#file-picker");
const queueMode = $("#queue-mode");
const playAll = $("#play-all");
const compact = matchMedia("(max-width: 740px)");
const singleColumn = matchMedia("(max-width: 520px)");
const layout = await fetch("/layout").then(response => response.json());

const icons = {
  mark: '<rect x="2.5" y="2.5" width="19" height="19" rx="3"/><path d="M7 16V8l5 5 5-5v8"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  grid: '<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path d="M12 4v16M4 12h16"/>',
  layouts: '<rect x="7" y="7" width="13" height="13" rx="2"/><path d="M15 7V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h1"/>',
  focus: '<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path d="M14 4v16m0-8h6"/>',
  play: '<path d="m8 5 12 7-12 7z" fill="currentColor" stroke-linejoin="round"/>',
  pause: '<path d="M9 5v14m6-14v14" stroke-width="2.8"/>',
  seek: '<path d="M19 7a8 8 0 1 0 1 9M19 3v5h-5m-3 1 4 3-4 3z"/>',
  next: '<path d="m5 6 10 6-10 6zm14 0v12"/>',
  expand: '<path d="M13 4h7v7m0-7-6 6M11 20H4v-7m0 7 6-6"/>',
  resize: '<path d="M19 8 8 19m11-5-5 5M19 4v15H4"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v6m4-6v6"/>',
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
let mode;
let split;
let dim = Math.min(100, Math.max(20, Number(saved.dim) || 78));
let lead = null;
let audible = null;
let editing = null;
let nextSiteId = 0;
let sitePlacementFrame;
let weights = {};
let edgeImport;
let layoutsDB;
let savedLayouts = [];

function wallSnapshot(sourceForStorage) {
  return {
    mode, split, weights, lead: tiles.indexOf(lead),
    tiles: tiles.map(tile => ({
      source: tile.source ? sourceForStorage(tile.source) : null,
      queue: tile.queue.map(sourceForStorage).filter(Boolean),
    })),
  };
}

function save() {
  const state = { ...wallSnapshot(source => source.kind === "file" ? null : source), dim };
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
  setAudio(null);
  for (const tile of tiles.splice(0)) {
    detach(tile);
    observeScreens?.unobserve(tile.screen);
    tile.element.remove();
  }
  mode = state.mode === "grid" ? "grid" : "focus";
  split = Number(state.split) || 66;
  weights = { ...state.weights };
  const entries = Array.isArray(state.tiles) && state.tiles.length ? state.tiles : [...samples.map(source => ({ source })), {}];
  entries.slice(0, layout.maxTiles).forEach(({ source, queue }) => {
    addTile(source ? { ...source } : null, Array.isArray(queue) ? queue.map(item => ({ ...item })) : []);
  });
  lead = tiles[state.lead] || tiles[0];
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
    detail.textContent = `${preset.mode === "grid" ? "Grid" : "Focus"} · ${count} ${count === 1 ? "tile" : "tiles"} · ${preset.withSources ? "Sources included" : "Layout only"}`;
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

function transferSource(source) {
  return source && { kind: source.kind, title: source.title, url: source.url };
}

async function copyEdgeLayouts(token) {
  const main = $("main");
  const title = document.createElement("h1");
  const status = document.createElement("p");
  title.textContent = "Import layouts";
  status.textContent = "Reading the layouts saved in this Edge profile…";
  status.setAttribute("role", "status");
  main.replaceChildren(title, status);
  main.classList.add("transfer-page");
  $(".app-actions").hidden = true;
  try {
    const stored = await layoutStorage("readonly", store => store.getAll());
    const presets = stored.map(preset => ({
      ...preset,
      tiles: preset.tiles.map(tile => ({ source: transferSource(tile.source), queue: tile.queue.map(transferSource) })),
    }));
    const response = await fetch("/edge-layouts", {
      method: "POST",
      headers: { "content-type": "application/json", "x-molo-transfer": token },
      body: JSON.stringify(presets),
    });
    if (!response.ok) throw new Error();
    status.textContent = "You can close this Edge window and return to Molo View.";
  } catch {
    status.textContent = "The import could not finish. Return to Molo View and try again.";
  }
}

function stopEdgeImport(text) {
  clearInterval(edgeImport);
  edgeImport = null;
  $("#import-edge-layouts").disabled = false;
  layoutStatus(text);
}

$("#import-edge-layouts").hidden = !window.moloDesktop;
$("#import-edge-layouts").onclick = () => {
  const token = crypto.randomUUID();
  const deadline = Date.now() + 120000;
  $("#import-edge-layouts").disabled = true;
  layoutStatus("Opening Edge to read your saved layouts…");
  native({ type: "import_edge_layouts", token });
  let checking = false;
  edgeImport = setInterval(async () => {
    if (checking) return;
    checking = true;
    try {
      if (Date.now() > deadline) throw new Error();
      const response = await fetch("/edge-layouts", { headers: { "x-molo-transfer": token } });
      if (response.status === 204) return;
      if (!response.ok) throw new Error();
      const imported = await response.json();
      const existing = new Set((await layoutStorage("readonly", store => store.getAll())).map(layout => layout.key));
      const added = imported.filter(layout => !existing.has(layout.key));
      savedLayouts = await layoutStorage("readwrite", store => {
        added.forEach(layout => store.add(layout));
        return store.getAll();
      });
      renderLayouts();
      stopEdgeImport(added.length
        ? `Imported ${added.length} ${added.length === 1 ? "layout" : "layouts"}. Choose local files again if needed.`
        : "There are no new layouts in this Edge profile.");
    } catch {
      stopEdgeImport("The import could not finish. Try again from Layouts.");
    } finally {
      checking = false;
    }
  }, 700);
};
addEventListener("molo-import-error", () => stopEdgeImport("Microsoft Edge could not open on this computer."));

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
  if (window.moloDesktop) window.ipc.postMessage(JSON.stringify(command));
}

function positionSites() {
  const scale = window.devicePixelRatio;
  const size = document.documentElement;
  const placement = [];
  const physicalBounds = element => {
    const rect = element.getBoundingClientRect();
    const x = Math.round(Math.max(0, rect.left) * scale);
    const y = Math.round(Math.max(0, rect.top) * scale);
    const width = Math.round(Math.min(size.clientWidth, rect.right) * scale) - x;
    const height = Math.round(Math.min(size.clientHeight, rect.bottom) * scale) - y;
    return width > 0 && height > 0 ? { x, y, width, height } : null;
  };
  if (!document.hidden && !document.querySelector("dialog[open]")) {
    for (const tile of tiles) {
      if (!tile.siteId || tile.failed) continue;
      const bounds = physicalBounds(tile.screen);
      if (bounds) placement.push({ id: tile.siteId, bounds, hover: physicalBounds(tile.element) || bounds });
    }
  }
  native({ type: "position", tiles: placement, dim, local_audio: !!audible?.player });
}

function queueSitePlacement() {
  if (!window.moloDesktop || sitePlacementFrame) return;
  sitePlacementFrame = requestAnimationFrame(() => {
    sitePlacementFrame = null;
    positionSites();
  });
}

const observeScreens = window.moloDesktop ? new ResizeObserver(queueSitePlacement) : null;

function applyLayout() {
  if (!tiles.includes(lead)) lead = tiles[0];
  const focused = mode === "focus" && tiles.length > 1;
  const sideStrip = focused && !compact.matches;
  const stacked = focused && compact.matches;
  const columns = sideStrip ? 2 : stacked || singleColumn.matches ? 1 : layout.columns[tiles.length];
  const rows = sideStrip ? tiles.length - 1 : Math.ceil(tiles.length / columns);
  const rowKey = sideStrip ? "focusRows" : stacked ? "stackedRows" : singleColumn.matches ? "narrowRows" : "gridRows";
  wall.classList.toggle("is-focus", sideStrip);
  wall.style.setProperty("--wall-min", `${Math.max(440, rows * (sideStrip ? 172 : 215))}px`);
  applyTracks("--column-tracks", "gridColumns", columns);
  applyTracks("--row-tracks", rowKey, rows);
  const leadIndex = tiles.indexOf(lead);
  tiles.forEach((tile, index) => {
    const isLead = focused && tile === lead;
    const stripIndex = index > leadIndex ? index - 1 : index;
    const column = sideStrip ? Number(!isLead) : index % columns;
    const row = sideStrip ? isLead ? 0 : stripIndex : stacked ? isLead ? 0 : stripIndex + 1 : Math.floor(index / columns);
    tile.grid = { columns, rows, column, row, rowKey, sideStrip, spansRows: sideStrip && isLead };
    tile.element.classList.toggle("is-lead", isLead);
    tile.element.style.gridColumn = column + 1;
    tile.element.style.gridRow = tile.grid.spansRows ? "1 / -1" : row + 1;
    tile.resize.disabled = columns < 2 && rows < 2;
    tile.promote.setAttribute("aria-pressed", String(isLead));
    const name = isLead ? "Switch to grid" : "Make this the focus tile";
    tile.promote.setAttribute("aria-label", name);
    tile.promote.title = name;
    tile.element.setAttribute("aria-label", `Tile ${index + 1}`);
  });
  $("#focus-layout").setAttribute("aria-pressed", String(mode === "focus"));
  $("#grid-layout").setAttribute("aria-pressed", String(mode === "grid"));
  $("#add-tile").disabled = tiles.length >= layout.maxTiles;
  $("#tile-count").textContent = `${tiles.filter(tile => tile.source).length} sources · ${tiles.length} ${tiles.length === 1 ? "tile" : "tiles"}`;
  setSplit(split);
  updateGlobalPlayback();
}

function applyTracks(property, key, count) {
  const values = weights[key];
  const sizes = Array.isArray(values) && values.length === count && values.every(value => Number.isFinite(value) && value > 0)
    ? values : Array(count).fill(1);
  wall.style.setProperty(property, sizes.map(size => `minmax(0, ${size}fr)`).join(" "));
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
    ...tile.grid, split, width: wall.clientWidth,
    columnSizes: style.gridTemplateColumns.split(" ").map(Number.parseFloat),
    rowSizes: style.gridTemplateRows.split(" ").map(Number.parseFloat),
  };
}

function resizeTile(start, dx, dy) {
  if (dx !== null && start.columns > 1) {
    if (start.sideStrip) {
      setSplit(start.split + (100 * dx / start.width));
    } else {
      weights.gridColumns = resizeTracks(start.columnSizes, start.column, dx, 155);
      applyTracks("--column-tracks", "gridColumns", start.columns);
    }
  }
  if (dy !== null && start.rows > 1 && !start.spansRows) {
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

function setSplit(value) {
  split = Math.min(layout.maxSplit, Math.max(layout.minSplit, Math.round(value)));
  wall.style.setProperty("--split", `${split}%`);
  splitter.setAttribute("aria-valuenow", split);
  splitter.setAttribute("aria-valuetext", `Focus tile width ${split}%`);
  queueSitePlacement();
}

function syncAudio(tile) {
  const active = audible === tile && !!(tile.player || tile.siteId) && !tile.failed;
  tile.player?.mute(!active);
  tile.element.classList.toggle("is-audible", active);
  tile.element.classList.toggle("is-dim", !!audible && audible !== tile && !!tile.source);
  tile.indicator.hidden = !active;
}

function setAudio(tile) {
  const previous = audible;
  audible = !document.hidden && (tile?.player || tile?.siteId) && !tile.failed && !document.querySelector("dialog[open]") ? tile : null;
  if (previous) syncAudio(previous);
  tiles.forEach(other => { if (other !== previous) syncAudio(other); });
  $("#audio-label").textContent = audible ? `Audio · ${audible.title.textContent}` : "Hover a tile to hear it";
  queueSitePlacement();
}

function setDim(value) {
  dim = value;
  wall.style.setProperty("--inactive-opacity", dim / 100);
  opacity.value = dim;
  $("#opacity-value").value = `${dim}%`;
  $("#opacity-status").textContent = dim === 100 ? "Dimming off" : `Inactive opacity ${dim}%`;
  queueSitePlacement();
}

function updateGlobalPlayback() {
  playAll.disabled = !tiles.some(tile => tile.player && tile.player.ready !== false && !tile.failed);
  const playing = tiles.some(tile => tile.playing);
  playAll.textContent = playing ? "Pause all" : "Play all";
  icon(playAll, playing ? "pause" : "play");
}

function updateTile(tile) {
  tile.title.textContent = tile.source?.title || "Empty tile";
  tile.empty.hidden = !!tile.source;
  const kind = { demo: "Sample video", file: "Local file", direct: "Direct video", site: "Website · use its own controls" }[tile.source?.kind] || "No source";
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
  editing = tile;
  urlInput.value = "";
  filePicker.value = "";
  queueMode.checked = false;
  queueMode.disabled = !tile.source;
  $("#remove-tile").disabled = tiles.length <= 1;
  sourceDialog.showModal();
  setAudio(null);
}

function addTile(source = null, queue = []) {
  const element = $("#tile-template").content.firstElementChild.cloneNode(true);
  applyIcons(element);
  const tile = {
    element, source: null, queue, revision: 0, screen: $(".screen", element),
    title: $("h2", element), detail: $(".tile-info p", element),
    picture: $(".picture", element), empty: $(".empty", element),
    message: $(".tile-message", element), messageText: $(".tile-message [role=status]", element),
    permission: $(".tile-message button", element), indicator: $(".audio-indicator", element),
    play: $(".play", element), seek: $(".seek", element), next: $(".next", element),
    promote: $(".promote", element), resize: $(".resize", element),
  };
  $(".source", element).onclick = $(".empty-add", element).onclick = () => openSource(tile);
  tile.play.onclick = () => tile.playing ? tile.player?.pause() : tile.player?.play();
  tile.seek.onclick = () => tile.player?.seek();
  tile.next.onclick = () => nextVideo(tile);
  tile.promote.onclick = () => {
    mode = mode === "focus" && lead === tile ? "grid" : "focus";
    lead = tile;
    applyLayout();
    save();
  };
  element.addEventListener("pointerenter", event => {
    if (event.pointerType === "mouse") setAudio(tile);
  });
  element.addEventListener("pointerleave", () => {
    if (audible === tile) setAudio(null);
  });
  element.addEventListener("pointermove", event => {
    if (event.pointerType === "mouse" && audible !== tile && tile.player && !tile.failed) setAudio(tile);
  });
  tiles.push(tile);
  wall.append(element);
  observeScreens?.observe(tile.screen);
  connectResize(tile);
  updateTile(tile);
  if (source) loadSource(tile, source);
  return tile;
}

function detach(tile) {
  tile.revision++;
  if (tile.siteId) {
    native({ type: "close", id: tile.siteId });
    tile.siteId = null;
  }
  tile.player?.destroy();
  tile.player = null;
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
  video.muted = true;
  video.defaultMuted = true;
  video.preload = "auto";
  if (source.kind === "demo") video.dataset.demo = "";
  video.src = objectUrl || source.url;
  const play = () => video.play().catch(error => {
    if (error.name === "NotAllowedError" && video.isConnected) message(tile, "Press Play to start this video.");
  });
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
  video.addEventListener("error", () => {
    if (video.isConnected) fail(tile, "This video could not play. Try an MP4 or WebM file or another link.");
  });
  video.addEventListener("click", () => video.paused ? play() : video.pause());
  tile.picture.append(video);
  tile.player = {
    play, pause: () => video.pause(), mute: muted => { video.muted = muted; },
    seek: () => { if (Number.isFinite(video.duration)) video.currentTime = Math.min(video.currentTime + 10, video.duration); },
    destroy: () => {
      video.remove();
      video.pause();
      video.removeAttribute("src");
      video.load();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    },
  };
  syncAudio(tile);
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
      if (!window.moloDesktop) {
        fail(tile, "Open MoloView.exe to view websites inside tiles.");
        return;
      }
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

function chooseSources(sources) {
  if (!editing || !sources.length) return;
  const tile = editing;
  const append = queueMode.checked && tile.source;
  sourceDialog.close();
  if (append) {
    tile.queue.push(...sources);
    updateTile(tile);
  } else {
    tile.queue = sources.slice(1);
    loadSource(tile, sources[0], true);
  }
  save();
}

for (const [button, value] of [["#focus-layout", "focus"], ["#grid-layout", "grid"]]) {
  $(button).onclick = () => {
    mode = value;
    applyLayout();
    save();
  };
}
$("#add-tile").onclick = () => {
  if (tiles.length >= layout.maxTiles) return;
  const tile = addTile();
  applyLayout();
  save();
  openSource(tile);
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
  if (!edgeImport) layoutStatus("");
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
playAll.onclick = () => {
  const action = tiles.some(tile => tile.playing) ? "pause" : "play";
  tiles.forEach(tile => { if (!tile.failed) tile.player?.[action](); });
};
$("#remove-tile").onclick = () => {
  if (!editing || tiles.length <= 1) return;
  const tile = editing;
  sourceDialog.close();
  detach(tile);
  observeScreens?.unobserve(tile.screen);
  tiles.splice(tiles.indexOf(tile), 1);
  tile.element.remove();
  applyLayout();
  save();
  $("#add-tile").focus();
};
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
$("#browse").onclick = async () => {
  if (!window.showOpenFilePicker) {
    filePicker.click();
    return;
  }
  const tile = editing;
  try {
    const handles = await window.showOpenFilePicker({
      multiple: true,
      types: [{ description: "Video files", accept: { "video/*": [".mkv", ".mp4", ".webm", ".mov", ".m4v", ".ogv"] } }],
    });
    if (sourceDialog.open && editing === tile) {
      chooseSources(handles.map(handle => ({ kind: "file", title: handle.name, handle })));
    }
  } catch (error) {
    if (error.name !== "AbortError") filePicker.click();
  }
};
filePicker.onchange = () => chooseSources(Array.from(filePicker.files, file => ({ kind: "file", title: file.name, file })));
document.querySelectorAll(".close-dialog").forEach(button => {
  button.onclick = () => button.closest("dialog").close();
});
opacity.oninput = () => { setDim(Number(opacity.value)); save(); };
compact.addEventListener("change", applyLayout);
singleColumn.addEventListener("change", applyLayout);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) setAudio(null);
  positionSites();
});
if (window.moloDesktop) {
  addEventListener("scroll", queueSitePlacement);
  addEventListener("resize", queueSitePlacement);
  const dialogObserver = new MutationObserver(positionSites);
  document.querySelectorAll("dialog").forEach(dialog => dialogObserver.observe(dialog, { attributes: true, attributeFilter: ["open"] }));
  addEventListener("molo-site-hover", event => {
    const tile = tiles.find(item => item.siteId && item.siteId === event.detail);
    if (tile || audible?.siteId) setAudio(tile);
  });
  addEventListener("molo-site-error", event => {
    const tile = tiles.find(item => item.siteId === event.detail);
    if (tile) fail(tile, "This website could not open. Check the address or choose another source.");
  });
}
window.addEventListener("blur", () => {
  if (!audible?.siteId) setAudio(null);
});
document.documentElement.addEventListener("pointerleave", () => {
  if (!audible?.siteId) setAudio(null);
});
splitter.onpointerdown = event => {
  if (event.button !== 0 || splitter.hasPointerCapture(event.pointerId)) return;
  if (splitter.classList.contains("dragging")) return;
  splitter.setPointerCapture(event.pointerId);
  splitter.classList.add("dragging");
};
splitter.onpointermove = event => {
  if (!splitter.hasPointerCapture(event.pointerId)) return;
  const bounds = wall.getBoundingClientRect();
  setSplit((event.clientX - bounds.left) / bounds.width * 100);
};
splitter.onlostpointercapture = () => {
  splitter.classList.remove("dragging");
  save();
};
splitter.onkeydown = event => {
  const values = { ArrowLeft: split - 2, ArrowRight: split + 2, Home: layout.minSplit, End: layout.maxSplit };
  if (!(event.key in values)) return;
  event.preventDefault();
  setSplit(values[event.key]);
  save();
};

applyIcons(document);
setDim(dim);
splitter.setAttribute("aria-valuemin", layout.minSplit);
splitter.setAttribute("aria-valuemax", layout.maxSplit);
const transferToken = new URLSearchParams(location.hash.slice(1)).get("molo-layout-transfer");
if (!window.moloDesktop && transferToken) copyEdgeLayouts(transferToken);
else restoreWall(saved);
