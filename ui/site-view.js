token => {
  const updateMessage = "molo-view-video-framing";
  const requestMessage = "molo-view-video-framing-request";
  const sheet = new CSSStyleSheet();
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  let framing;

  addEventListener("message", ({ source, data }) => {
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
          object-fit: ${stretch ? "fill" : "contain"} !important;
          object-position: center !important;
        }
      `);
    }
    framing = data.framing;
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
    if (!["f", "v", "h", "m"].includes(key)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    post(`{"token":"${token}","key":"${key}"}`);
  }, true);
}
