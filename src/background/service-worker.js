const isServiceWorker = typeof importScripts === "function";
if (isServiceWorker) importScripts("install-type.js", "dev-reload.js", "../shared/kinogo.js");

const api = globalThis.browser ?? globalThis.chrome;
const { buildRequestUrl, MAX_RESPONSE_LENGTH, REQUEST_TIMEOUT_MS } = globalThis.CinemaKinogo;
const { isDevelopmentInstall } = globalThis.CinemaInstallType;

const ALLOWED_SENDER_HOSTS = ["kinopoisk.ru", "myshows.me"];
const DEBUG_SNAPSHOT_KEYS = {
  "fetch-kinogo-search": "kinogoDebug:search",
  "fetch-kinogo-film": "kinogoDebug:film",
};

async function removeDebugSnapshotsFromUserInstall() {
  if (await isDevelopmentInstall()) return;
  await api.storage.local.remove(Object.values(DEBUG_SNAPSHOT_KEYS));
}

api.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === "install") {
    console.log("Cinema Helper installed");
  }
  if (reason === "update") {
    removeDebugSnapshotsFromUserInstall().catch((error) =>
      console.warn("[cinema-helper] Не удалось удалить диагностику Kinogo", error),
    );
  }
});

function isAllowedSender(sender) {
  try {
    const senderHost = new URL(sender.url ?? sender.tab?.url).hostname;
    return ALLOWED_SENDER_HOSTS.some(
      (host) => senderHost === host || senderHost.endsWith(`.${host}`),
    );
  } catch {
    return false;
  }
}

async function saveDebugSnapshotInDevelopment(url, response, html, messageType) {
  try {
    if (!(await isDevelopmentInstall())) return;
    await api.storage.local.set({
      [DEBUG_SNAPSHOT_KEYS[messageType]]: {
        requestedUrl: url.href,
        finalUrl: response.url,
        status: response.status,
        capturedAt: Date.now(),
        html,
      },
    });
  } catch (error) {
    console.warn("[cinema-helper] Не удалось сохранить диагностику Kinogo", error);
  }
}

async function fetchKinogoHtml(url, messageType) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, { credentials: "omit", signal: controller.signal });
    if (new URL(response.url).origin !== url.origin) throw new Error("Неожиданный адрес ответа Kinogo");
    const html = await response.text();
    if (DEBUG_SNAPSHOT_KEYS[messageType] && html.length <= MAX_RESPONSE_LENGTH) {
      await saveDebugSnapshotInDevelopment(url, response, html, messageType);
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    if (html.length > MAX_RESPONSE_LENGTH) throw new Error("Слишком большой ответ от Kinogo");
    return html;
  } finally {
    clearTimeout(timeout);
  }
}

api.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message) return false;
  if (message.type === "fetch-myshows-search" || message.type === "fetch-myshows-detail") {
    let url;
    try { url = new URL(sender.url); } catch { return false; }
    const kinopoiskSearch = message.type === "fetch-myshows-search" && /(^|\.)kinopoisk\.ru$/.test(url.hostname);
    if (url.protocol !== "https:" || !(kinopoiskSearch || globalThis.CinemaKinogo.isMirrorHost(url.hostname))) return false;
  } else if (!isAllowedSender(sender)) return false;
  const url = buildRequestUrl(message);
  if (!url) return false;

  fetchKinogoHtml(url, message.type)
    .then((html) => sendResponse({ html }))
    .catch((error) => sendResponse({ error: error.message }));
  return true;
});
