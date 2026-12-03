const $ = (selector, root = document) => root.querySelector(selector);
const wall = $("#wall");
const splitter = $("#splitter");
const sourceDialog = $("#source-dialog");
const settingsDialog = $("#settings-dialog");
const opacity = $("#opacity");
const urlInput = $("#source-url");
const filePicker = $("#file-picker");
const queueMode = $("#queue-mode");
const playAll = $("#play-all");
const compact = matchMedia("(max-width: 740px)");
const layout = await fetch("/layout").then(response => response.json());

const icons = {
  mark: '<rect x="2.5" y="2.5" width="19" height="19" rx="3"/><path d="M7 16V8l5 5 5-5v8"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  grid: '<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path d="M12 4v16M4 12h16"/>',
  focus: '<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path d="M14 4v16m0-8h6"/>',
  play: '<path d="m8 5 12 7-12 7z" fill="currentColor" stroke-linejoin="round"/>',
  pause: '<path d="M9 5v14m6-14v14" stroke-width="2.8"/>',
  seek: '<path d="M19 7a8 8 0 1 0 1 9M19 3v5h-5m-3 1 4 3-4 3z"/>',
  next: '<path d="m5 6 10 6-10 6zm14 0v12"/>',
  expand: '<path d="M13 4h7v7m0-7-6 6M11 20H4v-7m0 7 6-6"/>',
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
let mode = saved.mode === "grid" ? "grid" : "focus";
let split = Math.min(layout.maxSplit, Math.max(layout.minSplit, Number(saved.split) || 66));
let dim = Math.min(100, Math.max(20, Number(saved.dim) || 78));
let lead = null;
let audible = null;
let editing = null;
let youtubeAPI;

function save() {
  const persistent = item => item && item.kind !== "file";
  const state = {
    mode, split, dim, lead: tiles.indexOf(lead),
    tiles: tiles.map(tile => ({
      source: persistent(tile.source) ? tile.source : null,
      queue: tile.queue.filter(persistent),
    })),
  };
  try { localStorage.setItem(storageKey, JSON.stringify(state)); } catch {}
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
  if (["youtu.be", "youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com"].includes(host)) {
    const [, section, identifier] = url.pathname.split("/");
    const id = host === "youtu.be" ? section : (["embed", "shorts", "live", "v"].includes(section) ? identifier : url.searchParams.get("v"));
    if (!/^[\w-]{11}$/.test(id ?? "")) throw new Error("Use a link to an individual YouTube video.");
    return { kind: "youtube", title: "YouTube video", id, url: url.href };
  }
  const filename = url.pathname.split("/").pop();
  const direct = /\.(mp4|webm|ogv|ogg|mov|m4v|mkv|m3u8)$/i.test(filename);
  return { kind: direct ? "direct" : "web", url: url.href, title: direct ? decodeURI(filename) : host };
}

function applyLayout() {
  if (!tiles.includes(lead)) lead = tiles[0];
  const focused = mode === "focus" && tiles.length > 1;
  const columns = layout.columns[tiles.length];
  const rows = focused ? tiles.length - 1 : Math.ceil(tiles.length / columns);
  wall.classList.toggle("is-focus", focused);
  wall.style.setProperty("--columns", columns);
  wall.style.setProperty("--rows", rows);
  wall.style.setProperty("--wall-min", `${Math.max(440, rows * (focused ? 172 : 215))}px`);
  tiles.forEach((tile, index) => {
    tile.element.classList.toggle("is-lead", focused && tile === lead);
    tile.element.style.order = focused && compact.matches && tile === lead ? "-1" : "";
    tile.promote.setAttribute("aria-pressed", String(focused && tile === lead));
    const name = focused && tile === lead ? "Switch to equal grid" : "Make this the focus tile";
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

function setSplit(value) {
  split = Math.min(layout.maxSplit, Math.max(layout.minSplit, Math.round(value)));
  wall.style.setProperty("--split", `${split}%`);
  splitter.setAttribute("aria-valuenow", split);
  splitter.setAttribute("aria-valuetext", `Focus tile width ${split}%`);
}

function syncAudio(tile) {
  const active = audible === tile && !!tile.player && !tile.failed;
  tile.player?.mute(!active);
  tile.element.classList.toggle("is-audible", active);
  tile.element.classList.toggle("is-dim", !!audible && audible !== tile && !!tile.source);
  tile.indicator.hidden = !active;
}

function setAudio(tile) {
  const previous = audible;
  audible = !document.hidden && tile?.player && !tile.failed && !document.querySelector("dialog[open]") ? tile : null;
  if (previous) syncAudio(previous);
  tiles.forEach(other => { if (other !== previous) syncAudio(other); });
  $("#audio-label").textContent = audible ? `Audio · ${audible.title.textContent}` : "Hover a tile to hear it";
}

function setDim(value) {
  dim = value;
  wall.style.setProperty("--inactive-opacity", dim / 100);
  opacity.value = dim;
  $("#opacity-value").value = `${dim}%`;
  $("#opacity-status").textContent = dim === 100 ? "Dimming off" : `Inactive opacity ${dim}%`;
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
  const kind = { demo: "Sample video", file: "Local file", direct: "Direct video", web: "Website video", youtube: "YouTube" }[tile.source?.kind] || "No source";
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
  tile.message.textContent = value;
  tile.message.hidden = !value;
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
    element, source: null, queue, revision: 0,
    title: $("h2", element), detail: $(".tile-info p", element),
    picture: $(".picture", element), empty: $(".empty", element),
    message: $(".tile-message", element), indicator: $(".audio-indicator", element),
    play: $(".play", element), seek: $(".seek", element), next: $(".next", element),
    promote: $(".promote", element),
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
  updateTile(tile);
  if (source) loadSource(tile, source);
  return tile;
}

function detach(tile) {
  tile.revision++;
  tile.controller?.abort();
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
  video.src = objectUrl || source.stream || source.url;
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

function getYouTubeAPI() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  youtubeAPI ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    const failed = () => {
      clearTimeout(timer);
      script.remove();
      if (!window.YT?.Player && window.YT) window.YT.loading = 0;
      youtubeAPI = null;
      reject(new Error("YouTube could not load. Check your connection and try again."));
    };
    const timer = setTimeout(failed, 20000);
    const ready = () => {
      if (!window.YT?.Player) return;
      clearTimeout(timer);
      resolve(window.YT);
    };
    window.onYouTubeIframeAPIReady = ready;
    script.onload = () => {
      ready();
      window.YT?.ready?.(ready);
    };
    script.onerror = failed;
    script.src = "https://www.youtube.com/iframe_api";
    document.head.append(script);
  });
  return youtubeAPI;
}

async function youtubePlayer(tile, source, revision, autoPlay) {
  const YT = await getYouTubeAPI();
  if (tile.revision !== revision) return;
  const frame = document.createElement("iframe");
  frame.title = "YouTube player";
  frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
  frame.referrerPolicy = "strict-origin-when-cross-origin";
  const params = new URLSearchParams({ enablejsapi: "1", origin: location.origin, playsinline: "1", controls: "0", mute: "1" });
  frame.src = `https://www.youtube.com/embed/${source.id}?${params}`;
  tile.picture.append(frame);
  let ready = false;
  const timer = setTimeout(() => {
    if (tile.revision === revision && !ready && !tile.failed) fail(tile, "YouTube did not respond. Try again or choose another source.");
  }, 15000);
  const player = new YT.Player(frame, {
    events: {
      onReady: () => {
        clearTimeout(timer);
        if (tile.revision !== revision || tile.failed) return;
        ready = true;
        message(tile);
        syncAudio(tile);
        updateTile(tile);
        if (autoPlay) player.playVideo();
      },
      onStateChange: ({ data }) => {
        if (tile.revision !== revision || tile.failed) return;
        if (data === YT.PlayerState.ENDED && tile.queue.length) {
          nextVideo(tile);
          return;
        }
        tile.playing = data === YT.PlayerState.PLAYING;
        if (tile.playing) message(tile);
        updateTile(tile);
      },
      onAutoplayBlocked: () => {
        if (tile.revision === revision) message(tile, "Press Play to start this YouTube video.");
      },
      onError: () => {
        clearTimeout(timer);
        if (tile.revision === revision) fail(tile, "YouTube could not play this embed. Try another YouTube video.");
      },
    },
  });
  tile.player = {
    get ready() { return ready; },
    play: () => { if (ready) player.playVideo(); },
    pause: () => { if (ready) player.pauseVideo(); },
    mute: muted => { if (ready) muted ? player.mute() : player.unMute(); },
    seek: () => { if (ready) player.seekTo(Math.min(player.getCurrentTime() + 10, player.getDuration()), true); },
    destroy: () => { clearTimeout(timer); player.destroy(); },
  };
}

async function loadSource(tile, source, autoPlay = false) {
  detach(tile);
  const revision = tile.revision;
  tile.source = source;
  message(tile, source.kind === "web" || source.kind === "youtube" ? "Loading video…" : "");
  updateTile(tile);
  applyLayout();
  try {
    if (source.kind === "youtube") {
      await youtubePlayer(tile, source, revision, autoPlay);
    } else {
      if (source.kind === "web") {
        tile.controller = new AbortController();
        const response = await fetch("/resolve", {
          method: "POST",
          headers: { "content-type": "application/json", "x-molo-request": "resolve" },
          body: JSON.stringify({ url: source.url }),
          signal: tile.controller.signal,
        });
        if (!response.ok) throw new Error(await response.text());
        const stream = await response.json();
        if (tile.revision !== revision) return;
        source.title = stream.title;
        source = { ...source, stream: webURL(stream.url).href };
        message(tile);
      }
      nativePlayer(tile, source, autoPlay);
    }
    if (tile.revision === revision) updateTile(tile);
  } catch (error) {
    if (tile.revision === revision) fail(tile, error.message || "The video could not load.");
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
playAll.onclick = () => {
  const action = tiles.some(tile => tile.playing) ? "pause" : "play";
  tiles.forEach(tile => { if (!tile.failed) tile.player?.[action](); });
};
$("#remove-tile").onclick = () => {
  if (!editing || tiles.length <= 1) return;
  const tile = editing;
  sourceDialog.close();
  detach(tile);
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
$("#browse").onclick = () => filePicker.click();
filePicker.onchange = () => chooseSources(Array.from(filePicker.files, file => ({ kind: "file", title: file.name, file })));
document.querySelectorAll(".close-dialog").forEach(button => {
  button.onclick = () => button.closest("dialog").close();
});
opacity.oninput = () => { setDim(Number(opacity.value)); save(); };
compact.addEventListener("change", applyLayout);
document.addEventListener("visibilitychange", () => { if (document.hidden) setAudio(null); });
window.addEventListener("blur", () => {
  if (document.activeElement?.tagName !== "IFRAME" || !document.hasFocus()) setAudio(null);
});
document.documentElement.addEventListener("pointerleave", () => setAudio(null));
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
const startingTiles = Array.isArray(saved.tiles) && saved.tiles.length ? saved.tiles : [...samples.map(source => ({ source })), {}];
startingTiles.slice(0, layout.maxTiles).forEach(({ source, queue }) => addTile(source, Array.isArray(queue) ? queue : []));
lead = tiles[saved.lead] || tiles[0];
applyLayout();
