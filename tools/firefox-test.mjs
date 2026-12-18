// Runs the built Firefox extension in real Firefox with the installed helper, on a throwaway profile, so the
// user's own profile and logins are never touched. Run tools\build.ps1 and setup first, then: node tools/firefox-test.mjs
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const extensionDir = join(root, 'dist', 'firefox-extension');
const firefoxExe = process.env.FIREFOX || 'C:\\Program Files\\Mozilla Firefox\\firefox.exe';
const PORT = 9333;
const UUID = 'b7a3f1de-53c1-4a7e-9f65-0c2d7e8a1b42';
const ORIGIN = `moz-extension://${UUID}`;
const APARAT = 'https://www.aparat.com/v/psn5l31';
const YOUTUBE = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
const DUBBED = 'https://www.youtube.com/watch?v=0e3GPea1Tyg';
const SUBTITLED = 'https://www.youtube.com/watch?v=arj7oStGLkU';

const work = mkdtempSync(join(tmpdir(), 'svd-firefox-'));
const profile = join(work, 'profile');
const saveDir = join(work, 'saved');
mkdirSync(profile);
mkdirSync(saveDir);
writeFileSync(join(profile, 'user.js'), [
  // A fixed internal address, so the test can open the extension's own pages.
  `user_pref("extensions.webextensions.uuids", ${JSON.stringify(JSON.stringify({ 'navaget@navaget.local': UUID }))});`,
  'user_pref("browser.shell.checkDefaultBrowser", false);',
  'user_pref("datareporting.policy.dataSubmissionEnabled", false);',
  'user_pref("app.update.enabled", false);',
  // A long download must survive Firefox putting idle background pages to sleep; default is 30s, so test it sooner.
  'user_pref("extensions.background.idle.timeout", 2000);',
].join('\n'));

const firefox = spawn(firefoxExe, ['--headless', '--no-remote', '--profile', profile, '--remote-debugging-port', String(PORT)], { stdio: 'ignore', env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' } });

let results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` -- ${detail}` : ''}`); };

let socket;
let nextId = 1;
const pending = new Map();
function send(method, params = {}) {
  const id = nextId++;
  socket.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject, method }));
}
async function connect() {
  for (let i = 0; i < 60; i++) {
    try {
      socket = await new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${PORT}/session`);
        ws.onopen = () => resolve(ws);
        ws.onerror = () => reject(new Error('not ready'));
      });
      socket.onmessage = (e) => {
        const m = JSON.parse(e.data);
        const p = pending.get(m.id);
        if (!p) return;
        pending.delete(m.id);
        if (m.type === 'error') p.reject(new Error(`${p.method}: ${m.error} ${m.message}`)); else p.resolve(m.result);
      };
      return;
    } catch { await sleep(500); }
  }
  throw new Error('Firefox did not open its debugging port');
}

let context;
const go = (url) => send('browsingContext.navigate', { context, url, wait: 'complete' });
// WebDriver may not navigate to extension pages, so the settings page is opened from the browser's own window.
async function openExtensionPage(path) {
  const { contexts } = await send('browsingContext.getTree', { 'moz:scope': 'chrome' });
  await send('script.evaluate', {
    expression: `gBrowser.selectedBrowser.fixupAndLoadURIString(${JSON.stringify(ORIGIN + path)}, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })`,
    target: { context: contexts[0].context }, awaitPromise: false, resultOwnership: 'none',
  });
  await sleep(2000);
}
async function run(expression) {
  const r = await send('script.evaluate', { expression: `(async () => JSON.stringify(await (async () => { ${expression} })()))()`, target: { context }, awaitPromise: true, resultOwnership: 'none' });
  if (r.type === 'exception') throw new Error(r.exceptionDetails.text);
  return r.result.value === undefined ? undefined : JSON.parse(r.result.value);
}
async function waitFor(expression, seconds) {
  for (let i = 0; i < seconds; i++) {
    const v = await run(expression).catch(() => null);
    if (v) return v;
    await sleep(1000);
  }
  return null;
}
const SHADOW = "const r = document.getElementById('svd-overlay')?.shadowRoot;";

// The button's shadow root is closed for pages; this copy opens it so the checks below can read the panel.
// shortcut: SVD_XPI runs the signed file unchanged, so its panel checks fail; open the root there by hand if needed.
function testCopy() {
  const dir = join(work, 'extension');
  cpSync(extensionDir, dir, { recursive: true });
  const file = join(dir, 'content.js');
  const src = readFileSync(file, 'utf8');
  if (!src.includes('SVD.openShadowForTests === true')) throw new Error('content.js no longer has the test switch');
  writeFileSync(file, src.replace('SVD.openShadowForTests === true', 'true'));
  return dir;
}

try {
  if (!existsSync(join(extensionDir, 'manifest.json'))) throw new Error('Run tools\\build.ps1 first');
  await connect();
  await send('session.new', { capabilities: {} });
  // SVD_XPI tests the signed file as a normal permanent install, which Firefox refuses if the signature is bad.
  const installed = await send('webExtension.install', process.env.SVD_XPI
    ? { extensionData: { type: 'archivePath', path: process.env.SVD_XPI }, 'moz:permanent': true }
    : { extensionData: { type: 'path', path: testCopy() } });
  check('extension installs', installed.extension === 'navaget@navaget.local', installed.extension);
  context = (await send('browsingContext.getTree', {})).contexts[0].context;

  // Settings page: also the first real trip through native messaging, needing no network.
  await openExtensionPage('/options/options.html');
  const title = await waitFor("const t = document.querySelector('h1')?.textContent; return t || null;", 10);
  check('settings page renders', /NavaGet/.test(title || ''), title);
  await run("document.getElementById('find').click(); return true;");
  const ports = await waitFor("const t = document.getElementById('found').textContent; return t && !t.includes('\u2026') ? t : null;", 20);
  check('find ports reaches the helper', !!ports, ports);
  await run(`const o = document.getElementById('outDir'); o.value = ${JSON.stringify(saveDir)}; o.dispatchEvent(new Event('change')); await new Promise((f) => setTimeout(f, 300)); return true;`);

  // Loaded by the page itself, so a site's font rules could refuse it.
  const FONT = `const f = [...document.fonts].filter((x) => /Vazirmatn/.test(x.family)); if (f.length !== 2) return f.length + ' faces'; return (await Promise.all(f.map((x) => x.load().then(() => x.status, String)))).join(' ');`;
  // Aparat goes direct, so this needs neither a proxy nor a login.
  await go(APARAT);
  const pill = await waitFor(`${SHADOW} const p = r?.querySelector('.pill'); return p && !p.hidden ? getComputedStyle(p).position : null;`, 30);
  check('button appears on aparat', !!pill);
  check('button styles survive the site CSP', pill === 'fixed', pill);
  const font = await run(FONT);
  check('our font loads on aparat', font === 'loaded loaded', font);
  await run(`${SHADOW} r.querySelector('button.go').click(); return true;`);
  const rows = await waitFor(`${SHADOW} const e = r.querySelector('.svd-err'); if (e) return { err: e.textContent, detail: r.querySelector('.svd-detail')?.textContent }; const n = r.querySelectorAll('.svd-row'); return n.length ? { count: n.length } : null;`, 60);
  check('format list loads', rows && rows.count > 0, JSON.stringify(rows));
  if (rows && rows.count) {
    // A bigger file, so there is time to click away, pause and resume before it ends.
    await run(`${SHADOW} const list = [...r.querySelectorAll('.svd-row')]; (list.find((x) => /^\\s*720p\\s*MP4/.test(x.textContent)) || list[0]).click(); return true;`);
    const started = await waitFor(`${SHADOW} const e = r.querySelector('.svd-err'); if (e) return { err: e.textContent }; const s = r.querySelector('.svd-bar span'); return s && parseFloat(s.style.width) > 0 ? s.style.width : null;`, 60);
    check('download makes progress', started && !started.err, JSON.stringify(started));
    // Picking a quality folds the panel into the button, which then shows the progress; a click on it opens the panel again.
    const folded = await run(`${SHADOW} return { hidden: r.querySelector('.panel').hidden, pill: r.querySelector('.go span').textContent };`);
    check('panel folds into the button with progress', folded.hidden && /[%٪]/.test(folded.pill), JSON.stringify(folded));
    await run(`${SHADOW} r.querySelector('button.go').click(); return true;`);
    check('a click on the button opens it again', await run(`${SHADOW} return !r.querySelector('.panel').hidden;`));
    await run(`${SHADOW} [...r.querySelectorAll('button')].find((b) => /Pause|\\u062a\\u0648\\u0642\\u0641 \\u0645\\u0648\\u0642\\u062a/.test(b.textContent)).click(); return true;`);
    const paused = await waitFor(`${SHADOW} return [...r.querySelectorAll('button')].some((b) => /Resume|\\u0627\\u062f\\u0627\\u0645\\u0647/.test(b.textContent)) || null;`, 20);
    await sleep(800);
    const parts = readdirSync(saveDir).filter((f) => f.endsWith('.part'));
    check('pause stops and keeps the partial file', paused && parts.length > 0, `${parts.length} part file(s)`);
    await run(`${SHADOW} [...r.querySelectorAll('button')].find((b) => /Resume|\\u0627\\u062f\\u0627\\u0645\\u0647/.test(b.textContent)).click(); return true;`);
    const done = await waitFor(`${SHADOW} const e = r.querySelector('.svd-err'); if (e) return { err: e.textContent, detail: r.querySelector('.svd-detail')?.textContent }; return r.querySelector('.svd-ok') ? { file: r.querySelector('.svd-file')?.textContent } : null;`, 300);
    const saved = readdirSync(saveDir).filter((f) => statSync(join(saveDir, f)).size > 0);
    check('resumed download finishes', done && done.file, JSON.stringify(done));
    check('one finished file and no leftovers', saved.length === 1, saved.join(' | '));

    // The toolbar popup lists it, also with the page gone.
    await openExtensionPage('/popup/popup.html');
    const listed = await waitFor("const t = document.getElementById('downloads')?.innerText; return t && t.trim() ? t.replace(/\\s+/g, ' ').slice(0, 160) : null;", 10);
    check('popup lists the download', listed && /720p/.test(listed), listed);
  }

  // A YouTube video with auto-dubbed tracks: the original must be the default, and the others choosable.
  await go(DUBBED);
  await waitFor(`${SHADOW} const p = r?.querySelector('.pill'); return p && !p.hidden || null;`, 30);
  await run(`${SHADOW} r.querySelector('button.go').click(); return true;`);
  const audio = await waitFor(`${SHADOW} const e = r.querySelector('.svd-err'); if (e) return { err: e.textContent }; const s = r.querySelector('select.svd-select'); return s ? { count: s.options.length, first: s.options[0].textContent } : null;`, 90);
  check('dubbed video offers its audio tracks, original first', audio && audio.count > 1 && /original|اصلی/.test(audio.first), JSON.stringify(audio));

  // An English talk with uploaded subtitles: the list shows them, and one can be saved on its own as .srt.
  await go(SUBTITLED);
  await waitFor(`${SHADOW} const p = r?.querySelector('.pill'); return p && !p.hidden || null;`, 30);
  await run(`${SHADOW} r.querySelector('button.go').click(); return true;`);
  const subs = await waitFor(`${SHADOW} const e = r.querySelector('.svd-err'); if (e) return { err: e.textContent }; const s = [...r.querySelectorAll('select.svd-select')].find((x) => [...x.options].some((o) => o.value === '')); return s ? { count: s.options.length - 1, english: [...s.options].find((o) => /^English$|^\\u0627\\u0646\\u06af\\u0644\\u06cc\\u0633\\u06cc$/.test(o.textContent))?.value } : null;`, 90);
  check('subtitles are listed', subs && subs.count > 10 && subs.english, JSON.stringify(subs));
  if (subs && subs.english) {
    await run(`${SHADOW} const s = [...r.querySelectorAll('select.svd-select')].find((x) => [...x.options].some((o) => o.value === '')); s.value = ${JSON.stringify(subs.english)}; s.dispatchEvent(new Event('change')); await new Promise((f) => setTimeout(f, 100)); [...r.querySelectorAll('button')].find((b) => /Subtitles only|\\u0641\\u0642\\u0637 \\u0632\\u06cc\\u0631\\u0646\\u0648\\u06cc\\u0633/.test(b.textContent)).click(); return true;`);
    await waitFor(`${SHADOW} return r.querySelector('.svd-ok') || r.querySelector('.svd-err') ? true : null;`, 90);
    const srt = readdirSync(saveDir).filter((f) => f.endsWith('.en.srt'));
    check('subtitle saved as srt', srt.length === 1, srt.join(' | '));
  }

  // YouTube has one of the strictest CSPs among the supported sites.
  await go(YOUTUBE);
  const ytPill = await waitFor(`${SHADOW} const p = r?.querySelector('.pill'); return p && !p.hidden ? getComputedStyle(p).position : null;`, 30);
  check('button appears on youtube with styles', ytPill === 'fixed', ytPill);
  const ytFont = await run(FONT);
  check('our font loads on youtube', ytFont === 'loaded loaded', ytFont);
  await run(`${SHADOW} r.querySelector('button.go').click(); return true;`);
  const yt = await waitFor(`${SHADOW} const e = r.querySelector('.svd-err'); if (e) return { err: e.textContent, detail: r.querySelector('.svd-detail')?.textContent }; const n = r.querySelectorAll('.svd-row'); return n.length ? { count: n.length, route: r.querySelector('.svd-route')?.textContent } : null;`, 90);
  check('youtube format list loads through the proxy route', yt && yt.count > 0, JSON.stringify(yt));
} catch (e) {
  check('test ran to the end', false, e.message);
} finally {
  await send('browser.close').catch(() => {});
  await sleep(1500);
  firefox.kill();
  await sleep(1500);
  try { rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch { console.log(`left behind: ${work}`); }
}
const failed = results.filter((r) => !r.ok).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
