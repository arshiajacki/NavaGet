// Bridges panels to the native host, adding the cookies, proxy and save folder they must not choose themselves.
// Firefox has no service worker here: its manifest lists these files as background scripts instead.
if (typeof importScripts === 'function') importScripts('lib/sites.js', 'lib/routing.js', 'lib/i18n.js');
const SVD = globalThis.SVD;
const HOST_NAME = 'com.smart.video_downloader';
const ALLOWED = new Set(['formats', 'download', 'cancel', 'stopLive', 'pause', 'resume', 'testProxy', 'findPorts', 'openFolder', 'pickFolder', 'defaultFolder', 'ping', 'watch', 'attach', 'clear']);
const TERMINAL = new Set(['formats', 'done', 'error', 'cancelled', 'proxyResult', 'ports', 'folder', 'ok', 'pong']);
const TO_JOB = new Set(['cancel', 'stopLive', 'pause', 'resume']); // answered on the target job's id

let native = null;
const jobs = new Map(); // host id -> { ports, route, isDownload }; a paused download stays, so the host keeps it
const ports = new Set();
let idleTimer = null;

// What the downloads list shows. It outlives the panel that started each download.
// shortcut: kept in memory, so it empties when the browser restarts or stops an idle worker; move to storage.session if that matters.
const downloads = new Map();
const watchers = new Set();
const isActive = (d) => d.state === 'running' || d.state === 'paused';
let broadcastTimer = null;

// One download shows its percent on the toolbar icon, several show how many; a click on the icon lists them.
function setBadge() {
  const running = [...downloads.values()].filter((d) => d.state === 'running');
  let text = running.length > 1 ? String(running.length) : '';
  if (running.length === 1) text = running[0].live ? 'REC' : `${Math.floor(running[0].pct || 0)}%`;
  chrome.action.setBadgeBackgroundColor({ color: '#0a7560' });
  chrome.action.setBadgeText({ text });
}

function broadcast() {
  setBadge();
  if (broadcastTimer) return;
  broadcastTimer = setTimeout(() => {
    broadcastTimer = null;
    const list = [...downloads.values()];
    for (const p of watchers) reply(p, { type: 'downloads', list });
  }, 200);
}

function track(msg) {
  const d = downloads.get(msg.id);
  if (!d) return;
  if (msg.type === 'progress') Object.assign(d, { state: 'running', pct: msg.pct ?? d.pct, speed: msg.speed ?? null, bytes: msg.bytes || d.bytes });
  else if (msg.type === 'paused') d.state = 'paused';
  else if (msg.type === 'done') Object.assign(d, { state: 'done', file: msg.file, pct: 100 });
  else if (msg.type === 'cancelled') d.state = 'cancelled';
  else if (msg.type === 'error') Object.assign(d, { state: 'error', code: msg.code });
  else return;
  broadcast();
}

function closeIfIdle() {
  clearTimeout(idleTimer);
  if (jobs.size || ports.size) return;
  idleTimer = setTimeout(() => { if (native && !jobs.size && !ports.size) { native.disconnect(); native = null; } }, 20000);
}

function reply(port, msg) {
  if (!port) return;
  try { port.postMessage(msg); } catch { /* panel closed; the job keeps running */ }
}

function notifyDone(msg) {
  chrome.storage.local.get('settings').then((r) => {
    const lang = SVD.resolveLang(r.settings && r.settings.lang, chrome.i18n.getUILanguage());
    const text = msg.type === 'done' ? `${SVD.t(lang, 'saved')}: ${msg.file || ''}` : SVD.t(lang, `err_${msg.code}`);
    chrome.notifications.create({ type: 'basic', iconUrl: 'icons/icon128.png', title: 'NavaGet', message: text });
  });
}

function onNative(msg) {
  const job = jobs.get(msg.id);
  if (!job) return;
  if (msg.type === 'formats') msg.route = job.route;
  if (job.isDownload) track(msg);
  for (const p of job.ports) reply(p, msg);
  if (TERMINAL.has(msg.type)) {
    jobs.delete(msg.id);
    // The panel is gone if the user navigated away, so this is how they learn the result.
    if (job.isDownload && !job.ports.size && msg.type !== 'cancelled') notifyDone(msg);
    setBadge();
    closeIfIdle();
  }
}

function ensureNative() {
  if (native) return native;
  native = chrome.runtime.connectNative(HOST_NAME);
  native.onMessage.addListener(onNative);
  native.onDisconnect.addListener((p) => {
    // Firefox reports through the port, Chrome through lastError.
    const why = p.error?.message || chrome.runtime.lastError?.message || '';
    const code = /not found|forbidden|no such native/i.test(why) ? 'nohost' : 'internal';
    native = null;
    for (const [id, job] of jobs) {
      const msg = { id, type: 'error', code, detail: '' };
      if (job.isDownload) track(msg);
      for (const p of job.ports) reply(p, msg);
    }
    jobs.clear();
    setBadge();
  });
  return native;
}

async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return { ...SVD.DEFAULT_SETTINGS, ...(settings || {}) };
}

async function cookiesFor(url) {
  const hostName = new URL(url).hostname;
  const site = SVD.siteForHost(hostName);
  const domains = site ? site.domains : [hostName.replace(/^www\./, '')];
  const out = [];
  for (const domain of domains) {
    try {
      for (const c of await chrome.cookies.getAll({ domain })) {
        out.push({ domain: c.domain, path: c.path, secure: c.secure, httpOnly: c.httpOnly, session: c.session, expirationDate: c.expirationDate, name: c.name, value: c.value });
      }
    } catch { /* no permission for this site yet: go on without login */ }
  }
  return out;
}

async function handle(port, msg) {
  if (!msg || typeof msg.id !== 'string' || !ALLOWED.has(msg.cmd)) return;
  // These three never reach the host.
  if (msg.cmd === 'watch') {
    if (!msg.once) watchers.add(port);
    reply(port, { id: msg.id, type: 'downloads', list: [...downloads.values()] });
    return;
  }
  if (msg.cmd === 'attach') {
    const target = jobs.get(msg.target);
    // Several panels may show one download, such as the page's and a reopened one; each gets its updates.
    if (target) target.ports.add(port);
    return;
  }
  if (msg.cmd === 'clear') {
    for (const [id, d] of downloads) if (!isActive(d)) downloads.delete(id);
    broadcast();
    return;
  }
  const out = { id: msg.id, cmd: msg.cmd };
  const job = { ports: new Set([port]), route: null, isDownload: msg.cmd === 'download' };

  if (msg.cmd === 'formats' || msg.cmd === 'download') {
    const settings = await getSettings();
    const chromeProxy = await chrome.proxy.settings.get({});
    const proxy = SVD.resolveProxy(msg.url, settings, chromeProxy && chromeProxy.value);
    if (proxy && proxy.error) { reply(port, { id: msg.id, type: 'error', code: proxy.error, detail: '' }); return; }
    if (proxy !== null) out.proxy = proxy;
    job.route = SVD.describeRoute(proxy);
    out.url = msg.url;
    out.cookies = await cookiesFor(msg.url);
    if (msg.cmd === 'download') {
      out.rowId = msg.rowId;
      out.outDir = settings.outDir;
      if (typeof msg.audioId === 'string') out.audioId = msg.audioId;
      if (typeof msg.subId === 'string') out.subId = msg.subId;
      if (msg.subsOnly === true) out.subsOnly = true;
      // Display only: none of this reaches yt-dlp.
      downloads.set(msg.id, { id: msg.id, url: msg.url, title: String(msg.title || '').slice(0, 300), label: String(msg.label || '').slice(0, 80),
        size: Number(msg.size) || null, live: !!msg.live, started: Date.now(), state: 'running', pct: 0, speed: null, bytes: 0, file: null, code: null });
      const finished = [...downloads.values()].filter((d) => !isActive(d));
      for (const d of finished.slice(0, Math.max(0, downloads.size - 30))) downloads.delete(d.id);
      broadcast();
    }
  } else {
    for (const k of ['target', 'proxy', 'path']) if (msg[k] !== undefined) out[k] = msg[k];
  }

  if (TO_JOB.has(msg.cmd)) {
    if (typeof msg.target !== 'string') return;
    // After the helper restarted the job is gone here too; the helper then answers resume with an error for the list.
    if (msg.cmd === 'resume' && !jobs.has(msg.target) && downloads.has(msg.target)) jobs.set(msg.target, { ports: new Set(), route: null, isDownload: true });
    // The result arrives on the target job's id; nothing answers this message itself.
    try { ensureNative().postMessage(out); } catch { /* the panel shows the helper error on its own port */ }
    return;
  }
  jobs.set(msg.id, job);
  setBadge();
  try { ensureNative().postMessage(out); } catch { jobs.delete(msg.id); reply(port, { id: msg.id, type: 'error', code: 'nohost', detail: '' }); setBadge(); }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'svd') return;
  ports.add(port);
  clearTimeout(idleTimer);
  port.onMessage.addListener((msg) => handle(port, msg));
  port.onDisconnect.addListener(() => {
    ports.delete(port);
    watchers.delete(port);
    for (const job of jobs.values()) job.ports.delete(port);
    closeIfIdle();
  });
});

chrome.runtime.onInstalled.addListener(async () => {
  const { settings } = await chrome.storage.local.get('settings');
  if (!settings) await chrome.storage.local.set({ settings: SVD.DEFAULT_SETTINGS });
  // Chrome only injects content scripts on page load, so tabs already open at install would show no button.
  const { matches, js } = chrome.runtime.getManifest().content_scripts[0];
  for (const tab of await chrome.tabs.query({ url: matches })) {
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: js }).catch(() => { /* tab is discarded or restricted */ });
  }
});
