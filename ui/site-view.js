token => {
  const updateMessage = "molo-view-video-framing";
  const requestMessage = "molo-view-video-framing-request";
  const playbackMessage = "molo-view-site-playback";
  const pausedMedia = new Set();
  const sheet = new CSSStyleSheet();
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  let framing;
  const videos = new Set();
  const sizeObserver = new ResizeObserver(entries => entries.forEach(({ target }) => fitVideo(target)));
  const videoObserver = new MutationObserver(syncVideos);

  function fitVideo(video) {
    if (!framing || framing.stretch) return;
    const { top, right, bottom, left } = framing;
    const width = video.videoWidth * (100 - left - right);
    const height = video.videoHeight * (100 - top - bottom);
    if (!width || !height || !video.clientWidth || !video.clientHeight) return;
    const ratio = (width * video.clientHeight) / (height * video.clientWidth);
    video.style.setProperty("--molo-crop-scale", `${Math.min(1, ratio)} ${Math.min(1, 1 / ratio)}`);
  }

  function stopFitting(video) {
    sizeObserver.unobserve(video);
    video.removeEventListener("resize", fitOnResize);
    video.style.removeProperty("--molo-crop-scale");
    videos.delete(video);
  }

  function fitOnResize(event) {
    fitVideo(event.currentTarget);
  }

  function syncVideos() {
    for (const video of videos) {
      if (!video.isConnected) stopFitting(video);
    }
    for (const video of document.querySelectorAll("video")) {
      if (!videos.has(video)) {
        videos.add(video);
        sizeObserver.observe(video);
        video.addEventListener("resize", fitOnResize);
        fitVideo(video);
      }
    }
  }

  addEventListener("message", ({ source, data }) => {
    if (data?.type === playbackMessage && source === parent && typeof data.playing === "boolean") {
      if (data.playing) {
        for (const media of pausedMedia) {
          if (media.isConnected && media.paused && !media.ended) media.play().catch(() => {});
        }
        pausedMedia.clear();
      } else {
        for (const media of document.querySelectorAll("video, audio")) {
          if (!media.paused && !media.ended) {
            pausedMedia.add(media);
            media.pause();
          }
        }
      }
      for (let index = 0; index < frames.length; index++) frames[index].postMessage(data, "*");
      return;
    }
    if (data?.type === requestMessage) {
      for (let index = 0; index < frames.length; index++) {
        if (frames[index] === source && framing !== undefined) source.postMessage({ type: updateMessage, framing }, "*");
      }
      return;
    }
    if (data?.type !== updateMessage || source !== parent) return;
    if (data.framing === null) {
      sheet.replaceSync("");
    } else {
      if (!data.framing) return;
      const { top, right, bottom, left, stretch } = data.framing;
      const edges = [top, right, bottom, left];
      if (!edges.every(edge => Number.isInteger(edge) && edge >= 0 && edge <= 95)
          || top + bottom > 95 || left + right > 95 || typeof stretch !== "boolean") return;
      sheet.replaceSync(`
        video {
          object-view-box: inset(${top}% ${right}% ${bottom}% ${left}%) !important;
          object-fit: fill !important;
          object-position: center !important;
          ${stretch ? "" : "scale: var(--molo-crop-scale, 1) !important; transform-origin: center !important;"}
        }
      `);
    }
    framing = data.framing;
    if (framing && !framing.stretch) {
      videoObserver.observe(document, { childList: true, subtree: true });
      syncVideos();
      for (const video of videos) fitVideo(video);
    } else {
      videoObserver.disconnect();
      for (const video of videos) stopFitting(video);
    }
    for (let index = 0; index < frames.length; index++) {
      frames[index].postMessage({ type: updateMessage, framing }, "*");
    }
  });

  if (parent !== window) {
    parent.postMessage({ type: requestMessage }, "*");
    return;
  }

  // Capture WebView2's transport before site code runs in the shared page context.
  const bridge = window.chrome.webview;
  const post = bridge.postMessage.bind(bridge);
  addEventListener("keydown", event => {
    if (!event.isTrusted || event.repeat || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.composedPath().some(node => node instanceof HTMLElement &&
        (node.isContentEditable || node.matches("input, textarea, select, [role=textbox]")))) return;
    const key = event.key.toLowerCase();
    if (!["f", "v", "h", "m", " "].includes(key)) return;
    if (key === " " && event.composedPath().some(node => node instanceof Element && node.matches("button, [role=button]"))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    post(`{"token":"${token}","key":"${key}"}`);
  }, true);
}
