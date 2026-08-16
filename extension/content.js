const state = {
  open: true,
  paused: false,
  timerId: 0,
  observer: null,
  seen: new Set(),
  revealQueue: [],
  revealTimerId: 0,
  revealing: false,
  resizeSaveTimerId: 0,
  panelWidth: 620,
  panelHeight: 840,
  count: 0,
  initialDomScanDone: false,
  initialOldScrapeDone: false,
  loading: false,
};

const ui = createUi();
document.documentElement.append(ui.panel, ui.toggle);
initialize();

async function initialize() {
  await loadSettings();
  start();
}

function start() {
  scanCurrentPage();
  pollScrapedHtml();
  observeCurrentDom();
  schedulePoll();
}

function createUi() {
  const toggle = document.createElement("button");
  toggle.className = "rtc-toggle";
  toggle.type = "button";
  toggle.textContent = "Thread Chat";

  const panel = document.createElement("section");
  panel.className = "rtc-panel rtc-open";
  panel.innerHTML = `
    <div class="rtc-resize-handle" title="Drag to resize" aria-hidden="true"></div>
    <header class="rtc-header">
      <div class="rtc-title">
        <strong>Thread Chat</strong>
        <span class="rtc-subtitle">Scraping this Reddit thread</span>
      </div>
      <button class="rtc-close" type="button">Hide</button>
    </header>
    <div class="rtc-controls">
      <span class="rtc-status">Starting</span>
      <select class="rtc-interval" aria-label="Refresh interval">
        <option value="5">5s</option>
        <option value="10" selected>10s</option>
        <option value="20">20s</option>
        <option value="30">30s</option>
      </select>
      <label class="rtc-delay-field">
        <span>Delay</span>
        <select class="rtc-delay" aria-label="Delay between new comments">
          <option value="0">0s</option>
          <option value="1000">1s</option>
          <option value="2000" selected>2s</option>
          <option value="3000">3s</option>
          <option value="5000">5s</option>
          <option value="8000">8s</option>
        </select>
      </label>
      <button class="rtc-pause" type="button">Pause</button>
    </div>
    <div class="rtc-list" aria-live="polite" aria-relevant="additions">
      <div class="rtc-empty">Comments will appear here after the first scrape.</div>
    </div>
  `;

  const close = panel.querySelector(".rtc-close");
  const pause = panel.querySelector(".rtc-pause");
  const interval = panel.querySelector(".rtc-interval");
  const delay = panel.querySelector(".rtc-delay");
  const resizeHandle = panel.querySelector(".rtc-resize-handle");

  toggle.addEventListener("click", () => {
    state.open = !state.open;
    panel.classList.toggle("rtc-open", state.open);
    toggle.textContent = state.open ? "Hide Chat" : "Thread Chat";
    saveSettings();
  });

  close.addEventListener("click", () => {
    state.open = false;
    panel.classList.remove("rtc-open");
    toggle.textContent = "Thread Chat";
    saveSettings();
  });

  pause.addEventListener("click", () => {
    state.paused = !state.paused;
    pause.textContent = state.paused ? "Resume" : "Pause";
    setStatus(state.paused ? "Paused" : "Refreshing");
    if (!state.paused) {
      drainRevealQueue();
      pollScrapedHtml();
    }
    saveSettings();
  });

  interval.addEventListener("change", () => {
    schedulePoll();
    saveSettings();
  });

  delay.addEventListener("change", () => {
    saveSettings();
  });

  setupPanelResize(resizeHandle);

  return {
    toggle,
    panel,
    list: panel.querySelector(".rtc-list"),
    empty: panel.querySelector(".rtc-empty"),
    status: panel.querySelector(".rtc-status"),
    subtitle: panel.querySelector(".rtc-subtitle"),
    pause,
    interval,
    delay,
  };
}

async function loadSettings() {
  const settings = await browser.storage.local.get({
    open: true,
    paused: false,
    interval: "10",
    revealDelay: "2000",
    panelWidth: 620,
    panelHeight: 840,
  });

  state.open = Boolean(settings.open);
  state.paused = Boolean(settings.paused);
  ui.interval.value = String(settings.interval);
  ui.delay.value = String(settings.revealDelay);
  applyPanelDimensions(settings.panelWidth, settings.panelHeight);
  ui.pause.textContent = state.paused ? "Resume" : "Pause";
  ui.panel.classList.toggle("rtc-open", state.open);
  ui.toggle.textContent = state.open ? "Hide Chat" : "Thread Chat";
  observePanelSize();
}

function saveSettings() {
  browser.storage.local.set({
    open: state.open,
    paused: state.paused,
    interval: ui.interval.value,
    revealDelay: ui.delay.value,
    panelWidth: state.panelWidth,
    panelHeight: state.panelHeight,
  });
}

function observeCurrentDom() {
  state.observer = new MutationObserver(() => {
    if (!state.paused) {
      scanCurrentPage();
    }
  });

  state.observer.observe(document.body, {
    childList: true,
    subtree: true,
  });
}

function schedulePoll() {
  if (state.timerId) {
    window.clearInterval(state.timerId);
  }

  state.timerId = window.setInterval(() => {
    if (!state.paused) {
      pollScrapedHtml();
    }
  }, Number(ui.interval.value) * 1000);
}

async function pollScrapedHtml() {
  if (state.loading || state.paused) {
    return;
  }

  state.loading = true;
  setStatus("Scraping old.reddit HTML");

  try {
    const response = await sendMessage({
      type: "fetch-thread-html",
      url: window.location.href,
    });

    if (!response?.ok) {
      throw new Error(response?.error || "Could not scrape Reddit HTML");
    }

    const doc = new DOMParser().parseFromString(response.html, "text/html");
    appendComments(scrapeOldReddit(doc), state.initialOldScrapeDone);
    state.initialOldScrapeDone = true;
    setWatchingStatus();
    ui.subtitle.textContent = `Last scrape ${formatClock(new Date())}`;
  } catch (error) {
    setStatus(error?.message || "Scrape failed");
  } finally {
    state.loading = false;
  }
}

function scanCurrentPage() {
  appendComments(scrapeModernReddit(document), state.initialDomScanDone);
  state.initialDomScanDone = true;
}

function scrapeOldReddit(root) {
  return [...root.querySelectorAll(".thing.comment")]
    .filter(isTopLevelOldComment)
    .map((element) => {
      const id = element.getAttribute("data-fullname") || element.id || "";
      const author = element.getAttribute("data-author") || text(element.querySelector("a.author")) || "unknown";
      const body = text(element.querySelector(".usertext-body .md, .usertext-body"));
      const timeElement = element.querySelector("time");
      const created = parseTime(timeElement?.getAttribute("datetime") || timeElement?.getAttribute("title"));
      const permalink = absoluteUrl(element.querySelector("a.bylink, a[data-event-action='permalink']")?.getAttribute("href"));
      const score = text(element.querySelector(".score.unvoted, .score.likes, .score.dislikes"));

      return normalizeComment({ id, author, body, created, permalink, score });
    })
    .filter(Boolean);
}

function scrapeModernReddit(root) {
  const selectors = [
    "shreddit-comment",
    "[data-testid='comment']",
    ".Comment",
    "[id^='t1_']",
  ];

  const elements = uniqueElements(selectors.flatMap((selector) => [...root.querySelectorAll(selector)]));
  return elements
    .filter(isTopLevelModernComment)
    .map((element) => {
      const id = findId(element);
      const author = findAuthor(element);
      const body = findBody(element);
      const timeElement = element.querySelector("time");
      const created = parseTime(timeElement?.getAttribute("datetime") || timeElement?.getAttribute("title"));
      const permalink = findPermalink(element, id);

      return normalizeComment({ id, author, body, created, permalink, score: "" });
    })
    .filter(Boolean);
}

function appendComments(comments, markNew) {
  const fresh = comments
    .filter((comment) => comment.id && !state.seen.has(comment.id))
    .sort((a, b) => a.created - b.created);

  for (const comment of fresh) {
    state.seen.add(comment.id);
  }

  if (!fresh.length) {
    return;
  }

  if (markNew) {
    enqueueComments(fresh);
  } else {
    for (const comment of fresh) {
      renderComment(comment, false);
    }
    setWatchingStatus();
  }
}

function enqueueComments(comments) {
  state.revealQueue.push(...comments);

  if (state.revealQueue.length >= 20) {
    flushRevealQueue();
    return;
  }

  setStatus(`Queued ${state.revealQueue.length} new comment${state.revealQueue.length === 1 ? "" : "s"}`);
  drainRevealQueue();
}

function drainRevealQueue() {
  if (state.revealing || state.paused || !state.revealQueue.length) {
    return;
  }

  state.revealing = true;
  const comment = state.revealQueue.shift();
  renderComment(comment, true);
  setWatchingStatus();

  if (!state.revealQueue.length) {
    state.revealing = false;
    return;
  }

  state.revealTimerId = window.setTimeout(() => {
    state.revealing = false;
    state.revealTimerId = 0;
    drainRevealQueue();
  }, Number(ui.delay.value));
}

function flushRevealQueue() {
  if (state.revealTimerId) {
    window.clearTimeout(state.revealTimerId);
    state.revealTimerId = 0;
  }

  state.revealing = false;

  const pending = state.revealQueue.splice(0);
  for (const comment of pending) {
    renderComment(comment, true);
  }

  setStatus(`Flushed ${pending.length} new comments`);
  setWatchingStatus();
}

function renderComment(comment, markNew) {
  const row = document.createElement("article");
  row.className = `rtc-message${markNew ? " rtc-new" : ""}`;

  const avatar = document.createElement("div");
  avatar.className = "rtc-avatar";
  avatar.textContent = initials(comment.author);
  avatar.style.background = colorFor(comment.author);

  const bubble = document.createElement("div");
  bubble.className = "rtc-bubble";

  const meta = document.createElement("div");
  meta.className = "rtc-meta";

  const author = document.createElement("span");
  author.className = "rtc-author";
  author.textContent = `u/${comment.author}`;

  const time = document.createElement("time");
  time.dateTime = new Date(comment.created).toISOString();
  time.textContent = relativeTime(comment.created);

  const body = document.createElement("div");
  body.className = "rtc-body";
  body.textContent = comment.body;

  meta.append(author, time);
  bubble.append(meta, body);

  if (comment.permalink) {
    const link = document.createElement("a");
    link.className = "rtc-link";
    link.href = comment.permalink;
    link.target = "_blank";
    link.rel = "noreferrer";
    link.textContent = "Open comment";
    bubble.append(link);
  }

  row.append(avatar, bubble);
  ui.list.append(row);
  state.count += 1;
  ui.empty.style.display = "none";
  ui.list.scrollTop = ui.list.scrollHeight;
}

function normalizeComment(comment) {
  const body = cleanBody(comment.body);
  const author = cleanAuthor(comment.author);

  if (!body || !author || body === "[deleted]" || body === "[removed]") {
    return null;
  }

  const id = comment.id || stableId(author, body, comment.created);

  return {
    id,
    author,
    body,
    created: comment.created || Date.now(),
    permalink: comment.permalink || "",
    score: comment.score || "",
  };
}

function findId(element) {
  const candidates = [
    element.getAttribute("thingid"),
    element.getAttribute("data-fullname"),
    element.getAttribute("data-thing-id"),
    element.getAttribute("id"),
  ].filter(Boolean);

  const nested = element.querySelector("[id^='t1_']");
  if (nested?.id) {
    candidates.push(nested.id);
  }

  return candidates.find((value) => /^t1_/i.test(value)) || candidates[0] || "";
}

function findAuthor(element) {
  const attr = element.getAttribute("author") || element.getAttribute("data-author");
  if (attr) {
    return attr;
  }

  const link = [...element.querySelectorAll("a[href*='/user/'], a[href*='/u/']")]
    .find((anchor) => !anchor.href.includes("/message/"));

  return text(link).replace(/^u\//i, "") || "unknown";
}

function findBody(element) {
  const bodySelectors = [
    "[slot='comment']",
    "[id*='comment-rtjson-content']",
    "[data-click-id='text']",
    ".usertext-body",
    ".md",
  ];

  for (const selector of bodySelectors) {
    const body = text(element.querySelector(selector));
    if (body) {
      return body;
    }
  }

  const clone = element.cloneNode(true);
  clone.querySelectorAll("button, nav, menu, time, a[href*='/user/'], a[href*='/u/'], .rtc-panel, .rtc-toggle")
    .forEach((node) => node.remove());
  return text(clone);
}

function findPermalink(element, id) {
  const attr = element.getAttribute("permalink");
  if (attr) {
    return absoluteUrl(attr);
  }

  const link = [...element.querySelectorAll("a[href*='/comments/']")]
    .find((anchor) => /\/comments\/.+\/.+\/.+/.test(anchor.pathname));

  if (link) {
    return absoluteUrl(link.getAttribute("href"));
  }

  return id && /^t1_/i.test(id)
    ? `${location.origin}${location.pathname}${location.search}#${id}`
    : "";
}

function uniqueElements(elements) {
  const roots = elements.map(getModernCommentRoot);
  return [...new Set(roots)].filter((element) => !element.closest(".rtc-panel"));
}

function getModernCommentRoot(element) {
  return element.closest("shreddit-comment")
    || element.closest("[data-testid='comment']")
    || element.closest(".Comment")
    || element;
}

function isTopLevelOldComment(element) {
  return !element.closest(".child");
}

function isTopLevelModernComment(element) {
  const depth = getCommentDepth(element);
  if (depth !== null) {
    return depth <= 0;
  }

  const ariaLevel = Number(element.getAttribute("aria-level"));
  if (Number.isFinite(ariaLevel)) {
    return ariaLevel <= 1;
  }

  const parentComment = element.parentElement?.closest("shreddit-comment, [data-testid='comment'], .Comment, [id^='t1_']");
  return !parentComment;
}

function getCommentDepth(element) {
  const attributeNames = ["depth", "data-depth", "comment-depth"];

  for (const name of attributeNames) {
    const value = Number(element.getAttribute(name));
    if (Number.isFinite(value)) {
      return value;
    }
  }

  const cssDepth = Number.parseInt(element.style.getPropertyValue("--depth"), 10);
  return Number.isFinite(cssDepth) ? cssDepth : null;
}

function text(node) {
  return node?.innerText?.trim() || node?.textContent?.trim() || "";
}

function cleanBody(value) {
  return String(value || "")
    .replace(/\bpermalink\b.*$/ims, "")
    .replace(/\bsource\b\s*embed\b.*$/ims, "")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
}

function cleanAuthor(value) {
  return String(value || "unknown")
    .replace(/^u\//i, "")
    .replace(/[^a-z0-9_-]/gi, "")
    .trim() || "unknown";
}

function parseTime(value) {
  const parsed = Date.parse(value || "");
  return Number.isFinite(parsed) ? parsed : Date.now();
}

function absoluteUrl(value) {
  if (!value) {
    return "";
  }

  try {
    return new URL(value, location.origin).toString();
  } catch {
    return "";
  }
}

function stableId(author, body, created) {
  return `scraped-${hash(`${author}|${body}|${created || ""}`)}`;
}

function hash(value) {
  let output = 0;
  for (let index = 0; index < value.length; index += 1) {
    output = (output << 5) - output + value.charCodeAt(index);
    output |= 0;
  }
  return Math.abs(output).toString(36);
}

function initials(author) {
  return cleanAuthor(author).slice(0, 2).toUpperCase() || "?";
}

function colorFor(author) {
  const hue = Number.parseInt(hash(author).slice(0, 4), 36) % 360;
  return `hsl(${hue} 48% 36%)`;
}

function relativeTime(timestamp) {
  const seconds = Math.round((timestamp - Date.now()) / 1000);
  const abs = Math.abs(seconds);
  const units = [
    ["year", 31536000],
    ["month", 2592000],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
    ["second", 1],
  ];

  for (const [unit, size] of units) {
    if (abs >= size || unit === "second") {
      return new Intl.RelativeTimeFormat(undefined, { numeric: "auto" })
        .format(Math.trunc(seconds / size), unit);
    }
  }

  return "now";
}

function formatClock(date) {
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}

function setStatus(message) {
  ui.status.textContent = message;
}

function setWatchingStatus() {
  const pending = state.revealQueue.length;
  ui.status.textContent = pending
    ? `Watching ${state.count} comments - ${pending} queued`
    : `Watching ${state.count} comments`;
}

function applyPanelDimensions(width, height) {
  const maxWidth = Math.max(320, window.innerWidth - 32);
  const maxHeight = Math.max(360, window.innerHeight - 96);
  const safeWidth = clamp(Number(width) || 620, 360, maxWidth);
  const safeHeight = clamp(Number(height) || 840, 420, maxHeight);

  state.panelWidth = Math.round(safeWidth);
  state.panelHeight = Math.round(safeHeight);
  ui.panel.style.width = `${safeWidth}px`;
  ui.panel.style.height = `${safeHeight}px`;
}

function observePanelSize() {
  const observer = new ResizeObserver(() => {
    const rect = ui.panel.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      state.panelWidth = Math.round(rect.width);
      state.panelHeight = Math.round(rect.height);
    }

    window.clearTimeout(state.resizeSaveTimerId);
    state.resizeSaveTimerId = window.setTimeout(saveSettings, 250);
  });
  observer.observe(ui.panel);
}

function setupPanelResize(handle) {
  handle.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);

    const startX = event.clientX;
    const startY = event.clientY;
    const startRect = ui.panel.getBoundingClientRect();

    function movePanel(pointerEvent) {
      const width = startRect.width + startX - pointerEvent.clientX;
      const height = startRect.height + startY - pointerEvent.clientY;
      applyPanelDimensions(width, height);
    }

    function stopResize() {
      handle.removeEventListener("pointermove", movePanel);
      handle.removeEventListener("pointerup", stopResize);
      handle.removeEventListener("pointercancel", stopResize);
      saveSettings();
    }

    handle.addEventListener("pointermove", movePanel);
    handle.addEventListener("pointerup", stopResize);
    handle.addEventListener("pointercancel", stopResize);
  });
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function sendMessage(message) {
  return browser.runtime.sendMessage(message);
}
