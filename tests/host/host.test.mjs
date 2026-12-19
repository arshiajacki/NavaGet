// Drives the real host through its launcher over framed stdin/stdout, with fake-ytdlp.js in place of yt-dlp.
// Run with: node --test "tests/host/*.test.mjs"  (needs deno on PATH, or the package's bin/deno next to host/)
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMessages, encodeMessage } from '../../host/core.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const WIN = process.platform === 'win32';
const work = mkdtempSync(join(tmpdir(), 'svd-host-test-'));

function startHost(extra = {}) {
  const env = { ...process.env, SVD_YTDLP: join(root, 'tests', 'fake-ytdlp.js'), SVD_NOUPDATE: '1', SVD_GAP: '50', ...extra };
  const h = WIN
    ? spawn('cmd.exe', ['/d', '/s', '/c', `""${join(root, 'host', 'host.bat')}""`], { env, windowsVerbatimArguments: true })
    : spawn('sh', [join(root, 'host', 'host.sh')], { env });
  h.inbox = [];
  h.waiters = [];
  let buf = Buffer.alloc(0);
  h.stdout.on('data', (chunk) => {
    const { messages, rest } = decodeMessages(new Uint8Array(Buffer.concat([buf, chunk])));
    buf = Buffer.from(rest);
    for (const m of messages) { h.inbox.push(m); h.waiters.forEach((w) => w()); }
  });
  h.stderr.on('data', () => {});
  return h;
}
const sendMsg = (h, m) => h.stdin.write(encodeMessage(m));

// Collects messages for one id until one has a wanted type; returns all of them.
function readUntil(h, id, types, ms = 30000) {
  return new Promise((resolve, reject) => {
    const seen = [];
    const timer = setTimeout(() => { done(); reject(new Error(`no ${types} for ${id}; saw ${JSON.stringify(seen)}`)); }, ms);
    const check = () => {
      for (let i = 0; i < h.inbox.length; i++) {
        const m = h.inbox[i];
        if (m.id !== id) continue;
        h.inbox.splice(i--, 1);
        seen.push(m);
        if (types.includes(m.type)) { done(); resolve(seen); return; }
      }
    };
    function done() { clearTimeout(timer); h.waiters = h.waiters.filter((w) => w !== check); }
    h.waiters.push(check);
    check();
  });
}
const last = async (p) => (await p).at(-1);

function toolRunning() {
  if (WIN) {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', "@(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'fake-ytdlp\\.js' }).Count"]).toString().trim();
    return Number(out) > 0;
  }
  try { execFileSync('pgrep', ['-f', 'fake-ytdlp\\.js']); return true; } catch { return false; }
}
const recentCookieFiles = () => readdirSync(tmpdir()).filter((f) => /^svd-[0-9a-f]{32}\.txt$/.test(f) && Date.now() - statSync(join(tmpdir(), f)).mtimeMs < 120000);
const cookies = [{ domain: '.fake', path: '/', name: 'a', value: 'b' }];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('host over native messaging', { timeout: 300000 }, async (t) => {
  const h = startHost();
  t.after(() => { try { h.kill(); } catch { /* gone */ } rmSync(work, { recursive: true, force: true }); });

  await t.test('basics', async () => {
    sendMsg(h, { id: 'p', cmd: 'ping' });
    assert.equal((await last(readUntil(h, 'p', ['pong']))).type, 'pong');
    sendMsg(h, { id: 'u', cmd: 'formats', url: 'file:///c:/secret' });
    assert.equal((await last(readUntil(h, 'u', ['error']))).code, 'badurl');
    sendMsg(h, { id: 'bad', cmd: 'nonsense' });
    assert.equal((await last(readUntil(h, 'bad', ['error']))).code, 'badcmd');
    sendMsg(h, { id: 'f0', cmd: 'formats', url: 'https://fake/fail' });
    assert.equal((await last(readUntil(h, 'f0', ['error', 'formats']))).code, 'network');
    sendMsg(h, { id: 'n', cmd: 'formats', url: 'https://fake/noisy' });
    assert.equal((await last(readUntil(h, 'n', ['error', 'formats'], 60000))).type, 'formats', 'heavy stderr does not hang');
  });

  const url = 'https://fake/normal';
  let rowId;
  await t.test('formats and download', async () => {
    sendMsg(h, { id: 'f1', cmd: 'formats', url, proxy: '', cookies });
    const f = await last(readUntil(h, 'f1', ['error', 'formats']));
    assert.equal(f.type, 'formats');
    assert.ok(f.rows.length > 5);
    assert.equal(f.rows[0].args, undefined, 'args stay inside the host');
    assert.equal(recentCookieFiles().length, 0, 'no cookie file left');
    rowId = f.rows[0].id;
    sendMsg(h, { id: 'd0', cmd: 'download', url, rowId: '--exec=calc', outDir: work });
    assert.equal((await last(readUntil(h, 'd0', ['error', 'done']))).code, 'badrow');
    sendMsg(h, { id: 'd1', cmd: 'download', url, rowId, outDir: work });
    const seen = await readUntil(h, 'd1', ['error', 'done']);
    assert.ok(seen.some((m) => m.type === 'progress'), 'progress before done');
    assert.match(seen.at(-1).file || '', /fake \[x\]\.mp4$/);
  });

  await t.test('a page with several videos', async () => {
    const page = 'https://fake/page';
    sendMsg(h, { id: 'g1', cmd: 'formats', url: page });
    const f = await last(readUntil(h, 'g1', ['error', 'formats']));
    assert.equal(f.title, 'First (1/2)');
    sendMsg(h, { id: 'g2', cmd: 'download', url: page, rowId: f.rows[0].id, outDir: work });
    assert.equal((await last(readUntil(h, 'g2', ['error', 'done']))).type, 'done', 'downloads the listed video, not all of them');
  });

  await t.test('existing file, download error, cookie retry', async () => {
    const exists = 'https://fake/exists';
    sendMsg(h, { id: 'f2', cmd: 'formats', url: exists });
    await readUntil(h, 'f2', ['error', 'formats']);
    sendMsg(h, { id: 'd2', cmd: 'download', url: exists, rowId, outDir: work });
    const r = await last(readUntil(h, 'd2', ['error', 'done']));
    assert.ok(r.type === 'done' && /fake/.test(r.file));
    const dlfail = 'https://fake/dlfail';
    sendMsg(h, { id: 'f3', cmd: 'formats', url: dlfail });
    await readUntil(h, 'f3', ['error', 'formats']);
    sendMsg(h, { id: 'd3', cmd: 'download', url: dlfail, rowId, outDir: work });
    assert.equal((await last(readUntil(h, 'd3', ['error', 'done']))).code, 'drm');
    // Facebook's logged-in path can fail to parse while the public path works.
    const cf = 'https://fake/cookiefail';
    sendMsg(h, { id: 'cf1', cmd: 'formats', url: cf, cookies });
    const f = await last(readUntil(h, 'cf1', ['error', 'formats']));
    assert.equal(f.type, 'formats', 'retries without cookies');
    sendMsg(h, { id: 'cf2', cmd: 'download', url: cf, rowId: f.rows[0].id, outDir: work, cookies });
    assert.equal((await last(readUntil(h, 'cf2', ['error', 'done']))).type, 'done', 'download also skips cookies');
    sendMsg(h, { id: 'cf3', cmd: 'formats', url: 'https://fake/fail', cookies });
    assert.equal((await last(readUntil(h, 'cf3', ['error', 'formats']))).code, 'network', 'network error is not retried away');
  });

  const slow = 'https://fake/slow';
  await t.test('cancel, pause and resume', async () => {
    sendMsg(h, { id: 'f4', cmd: 'formats', url: slow });
    await readUntil(h, 'f4', ['error', 'formats']);
    sendMsg(h, { id: 'd4', cmd: 'download', url: slow, rowId, outDir: work });
    await readUntil(h, 'd4', ['progress']);
    sendMsg(h, { id: 'c', cmd: 'cancel', target: 'd4' });
    assert.equal((await last(readUntil(h, 'd4', ['error', 'cancelled', 'done']))).type, 'cancelled');
    assert.ok(!existsSync(join(work, 'fake [x].mp4.part')), 'cancel removes the part file');
    assert.ok(existsSync(join(work, 'fake [x].mp4')) && existsSync(join(work, 'keep [x].mp4')), 'cancel keeps finished files');
    await sleep(500);
    assert.ok(!toolRunning(), 'cancel kills the tool');

    sendMsg(h, { id: 'd5', cmd: 'download', url: slow, rowId, outDir: work });
    await readUntil(h, 'd5', ['progress']);
    sendMsg(h, { id: 'p', cmd: 'pause', target: 'd5' });
    assert.equal((await last(readUntil(h, 'd5', ['error', 'paused', 'done', 'cancelled']))).type, 'paused');
    assert.ok(existsSync(join(work, 'fake [x].mp4.part')), 'pause keeps the part file');
    await sleep(500);
    assert.ok(!toolRunning(), 'pause stops the tool');
    sendMsg(h, { id: 'r', cmd: 'resume', target: 'd5' });
    await readUntil(h, 'd5', ['progress']);
    const r = await last(readUntil(h, 'd5', ['progress', 'error']));
    assert.ok(r.type === 'progress' && r.bytes > 0, `resume runs again: ${JSON.stringify(r)}`);
    sendMsg(h, { id: 'p2', cmd: 'pause', target: 'd5' });
    await readUntil(h, 'd5', ['paused', 'error']);
    sendMsg(h, { id: 'c2', cmd: 'cancel', target: 'd5' });
    assert.equal((await last(readUntil(h, 'd5', ['error', 'cancelled']))).type, 'cancelled', 'cancel while paused');
    assert.ok(!existsSync(join(work, 'fake [x].mp4.part')), 'cancel while paused removes the part file');
    sendMsg(h, { id: 'r2', cmd: 'resume', target: 'nothing' });
    assert.equal((await last(readUntil(h, 'nothing', ['error', 'progress']))).code, 'badrow');
  });

  await t.test('subtitles', async () => {
    const subsUrl = 'https://fake/subs';
    sendMsg(h, { id: 'fs', cmd: 'formats', url: subsUrl });
    const fs = await last(readUntil(h, 'fs', ['error', 'formats']));
    assert.deepEqual(fs.subs.map((s) => `${s.id}=${s.lang}`), ['s0=en']);
    sendMsg(h, { id: 'ds1', cmd: 'download', url: subsUrl, subId: 's0', subsOnly: true, outDir: work });
    assert.match((await last(readUntil(h, 'ds1', ['error', 'done']))).file || '', /fake \[x\]\.en\.srt$/);
    sendMsg(h, { id: 'ds2', cmd: 'download', url: subsUrl, subId: 's9', subsOnly: true, outDir: work });
    assert.equal((await last(readUntil(h, 'ds2', ['error', 'done']))).code, 'badrow');
    const busy = 'https://fake/subsbusy';
    sendMsg(h, { id: 'fb', cmd: 'formats', url: busy });
    await readUntil(h, 'fb', ['error', 'formats']);
    sendMsg(h, { id: 'ds3', cmd: 'download', url: busy, subId: 's0', subsOnly: true, outDir: work });
    assert.equal((await last(readUntil(h, 'ds3', ['error', 'done']))).code, 'busy');
    const sf = 'https://fake/subsfail';
    sendMsg(h, { id: 'ff', cmd: 'formats', url: sf });
    const ff = await last(readUntil(h, 'ff', ['error', 'formats']));
    sendMsg(h, { id: 'ds4', cmd: 'download', url: sf, rowId: ff.rows[0].id, subId: 's0', outDir: work });
    const r = await last(readUntil(h, 'ds4', ['error', 'done']));
    assert.ok(r.type === 'done' && r.subFailed === true, `video survives a failed subtitle: ${JSON.stringify(r)}`);
  });

  await t.test('playlist: list, download in order, pause, resume, repeat', async () => {
    const pl = 'https://www.youtube.com/watch?v=goodvideo01&list=PLmixed';
    sendMsg(h, { id: 'pl1', cmd: 'playlist', url: pl, cookies });
    const list = await last(readUntil(h, 'pl1', ['playlist', 'error']));
    assert.deepEqual(list.entries.map((e) => e.n), [1, 3, 4, 6], 'private and live videos are left out');
    assert.equal(list.hidden, 2);
    assert.ok(list.entries[0].id === undefined && list.presets[0].args === undefined, 'ids and args stay inside the host');
    for (const bad of [{ picks: [1], presetId: '--exec=calc' }, { picks: [], presetId: 'v720' }, { picks: [2, 99], presetId: 'v720' }]) {
      sendMsg(h, { id: 'plb', cmd: 'playlistDownload', url: pl, outDir: work, ...bad });
      assert.equal((await last(readUntil(h, 'plb', ['done', 'error']))).code, 'badrow', JSON.stringify(bad));
    }
    const dir = join(work, 'List： ＂1⧸2＂ (720p)');
    const start = (id) => sendMsg(h, { id, cmd: 'playlistDownload', url: pl, picks: [1, 3, 4, 6], presetId: 'v720', outDir: work, cookies });
    start('pd');
    await readUntil(h, 'pd', ['progress']);
    const p = (await readUntil(h, 'pd', ['progress'])).at(-1);
    assert.deepEqual([p.item, p.count], [1, 4]);
    start('pd2');
    assert.equal((await last(readUntil(h, 'pd2', ['done', 'error']))).code, 'running', 'the same folder is not written twice at once');
    sendMsg(h, { id: 'x', cmd: 'pause', target: 'pd' });
    assert.equal((await last(readUntil(h, 'pd', ['paused', 'error', 'done']))).type, 'paused');
    assert.ok(existsSync(join(dir, '01 - T [slowvideo01].mp4.part')), 'pause keeps the part file');
    assert.equal(recentCookieFiles().length, 0, 'pause leaves no cookie file');
    sendMsg(h, { id: 'x', cmd: 'resume', target: 'pd' });
    const seen = await readUntil(h, 'pd', ['done', 'error', 'paused']);
    const done = seen.at(-1);
    assert.equal(done.type, 'done', JSON.stringify(done));
    assert.deepEqual([done.ok, done.count, done.file], [3, 4, dir]);
    assert.deepEqual(done.failed, [{ n: 4, title: 'Locked', code: 'drm' }], 'one bad video does not stop the rest');
    const second = seen.filter((m) => m.type === 'progress' && m.item === 2);
    assert.ok(second[0].pct === 0 && second.at(-1).pct > 50, `the second of four starts at 0 and passes 50 on its own: ${second.map((m) => m.pct)}`);
    assert.deepEqual(seen.filter((m) => m.type === 'progress').at(-1).failed, [3], 'says which place failed');
    assert.ok(seen.some((m) => m.type === 'auth'), 'asks the browser for fresh cookies');
    assert.deepEqual(readdirSync(dir).sort(), ['01 - T [slowvideo01].mp4', '03 - T [goodvideo01].mp4', '06 - T [goodvideo02].mp4']);
    start('pd3');
    const again = await readUntil(h, 'pd3', ['done', 'error']);
    assert.equal(again.at(-1).ok, 3);
    assert.ok(!again.some((m) => m.type === 'progress' && m.item !== 3), 'only the missing video is tried again');
  });

  await t.test('playlist: lost connection waits, cancel, empty and missing lists', async () => {
    const pl = 'https://www.youtube.com/playlist?list=PLbroken';
    sendMsg(h, { id: 'pb', cmd: 'playlist', url: pl });
    await readUntil(h, 'pb', ['playlist', 'error']);
    sendMsg(h, { id: 'pc', cmd: 'playlistDownload', url: pl, picks: [1, 2, 3, 4, 5], presetId: 'best', outDir: work });
    const first = await readUntil(h, 'pc', ['paused', 'done', 'error']);
    assert.deepEqual([first.at(-1).type, first.at(-1).code, first.at(-2).item], ['paused', 'network', 2], 'three failures in a row wait at the first of them');
    sendMsg(h, { id: 'x', cmd: 'resume', target: 'pc' });
    const end = await last(readUntil(h, 'pc', ['paused', 'done', 'error']));
    assert.deepEqual([end.type, end.ok, end.failed.map((f) => f.n)], ['done', 2, [2, 3, 4]], 'a second round of the same failures is passed over');

    const mixed = 'https://www.youtube.com/playlist?list=PLmixed';
    sendMsg(h, { id: 'pe', cmd: 'playlistDownload', url: mixed, picks: [1, 6], presetId: 'v480', outDir: work });
    await readUntil(h, 'pe', ['progress']);
    await readUntil(h, 'pe', ['progress']);
    sendMsg(h, { id: 'x', cmd: 'cancel', target: 'pe' });
    assert.equal((await last(readUntil(h, 'pe', ['cancelled', 'done', 'error']))).type, 'cancelled');
    assert.deepEqual(readdirSync(join(work, 'List： ＂1⧸2＂ (480p)')), [], 'cancel removes the part file');
    await sleep(300);
    assert.ok(!toolRunning(), 'cancel starts no next video');

    const proxied = 'https://www.youtube.com/playlist?list=PLproxy';
    const proxy = 'socks5h://127.0.0.1:9';
    sendMsg(h, { id: 'px', cmd: 'playlist', url: proxied, proxy });
    await readUntil(h, 'px', ['playlist', 'error']);
    sendMsg(h, { id: 'py', cmd: 'playlistDownload', url: proxied, picks: [1, 2], presetId: 'v360', outDir: work, proxy });
    await readUntil(h, 'py', ['progress']);
    sendMsg(h, { id: 'x', cmd: 'auth', target: 'py', cookies });
    const py = await last(readUntil(h, 'py', ['paused', 'done', 'error']));
    assert.deepEqual([py.type, py.ok], ['done', 2], `broken proxy settings midway do not send the rest without the proxy: ${JSON.stringify(py)}`);

    sendMsg(h, { id: 'e1', cmd: 'playlist', url: 'https://www.youtube.com/playlist?list=PLempty' });
    assert.equal((await last(readUntil(h, 'e1', ['playlist', 'error']))).code, 'emptylist');
    sendMsg(h, { id: 'e2', cmd: 'playlist', url: 'https://www.youtube.com/playlist?list=PLmissing' });
    assert.equal((await last(readUntil(h, 'e2', ['playlist', 'error']))).type, 'error');
    sendMsg(h, { id: 'e3', cmd: 'playlist', url: 'https://www.youtube.com/watch?v=x&list=RDmix' });
    assert.equal((await last(readUntil(h, 'e3', ['playlist', 'error']))).code, 'badurl');
  });

  await t.test('proxy and folder commands', async () => {
    sendMsg(h, { id: 'ports', cmd: 'findPorts' });
    assert.equal((await last(readUntil(h, 'ports', ['ports', 'error']))).type, 'ports');
    sendMsg(h, { id: 'tp', cmd: 'testProxy', proxy: 'socks5h://127.0.0.1:1' });
    const tp = await last(readUntil(h, 'tp', ['proxyResult', 'error']));
    assert.ok(tp.type === 'proxyResult' && !tp.ok && !tp.scheme);
    // Free proxies often answer the greeting and then open no site; that is not "connected".
    const fake = async (id, scheme, answer) => {
      const s = createServer((c) => { c.on('error', () => {}); c.on('data', (d) => c.write(answer(d))); });
      await new Promise((r) => s.listen(0, '127.0.0.1', r));
      sendMsg(h, { id, cmd: 'testProxy', proxy: `${scheme}://127.0.0.1:${s.address().port}` });
      const r = await last(readUntil(h, id, ['proxyResult', 'error']));
      s.close();
      return [r.ok, r.scheme];
    };
    const refuse = (d) => Buffer.from(d.length === 3 ? [5, 0] : [5, 1, 0, 1, 0, 0, 0, 0, 0, 0]);
    assert.deepEqual(await fake('tp2', 'socks5', refuse), [false, 'socks5']);
    assert.deepEqual(await fake('tp3', 'http', () => 'HTTP/1.1 407 Proxy Authentication Required\r\nContent-Length: 0\r\n\r\n'), [false, 'http']);
    sendMsg(h, { id: 'df', cmd: 'defaultFolder' });
    const df = await last(readUntil(h, 'df', ['folder', 'error']));
    assert.ok(df.type === 'folder' && isAbsolute(df.path), df.path);
  });

  await t.test('browser closing ends everything', async () => {
    sendMsg(h, { id: 'f6', cmd: 'formats', url: slow });
    await readUntil(h, 'f6', ['error', 'formats']);
    sendMsg(h, { id: 'd6', cmd: 'download', url: slow, rowId, outDir: work, cookies });
    await readUntil(h, 'd6', ['progress']);
    const exited = new Promise((r) => h.on('exit', () => r(true)));
    h.stdin.end();
    assert.ok(await Promise.race([exited, sleep(15000).then(() => false)]), 'host exits on eof');
    await sleep(500);
    assert.ok(!toolRunning(), 'eof kills the tool');
    assert.equal(recentCookieFiles().length, 0, 'eof removes cookies');
    assert.ok(existsSync(join(work, 'fake [x].mp4.part')), 'eof keeps the partial file for resume');
  });
});

test('a list that never comes ends with an error', { timeout: 60000 }, async (t) => {
  const h = startHost({ SVD_LIMIT: '2000' });
  t.after(() => { try { h.kill(); } catch { /* gone */ } });
  sendMsg(h, { id: 'h1', cmd: 'formats', url: 'https://fake/hang', cookies });
  const r = await last(readUntil(h, 'h1', ['formats', 'error'], 15000));
  assert.equal(r.code, 'network');
  assert.match(r.detail, /Retrying/, 'shows what yt-dlp was doing');
  assert.equal(recentCookieFiles().length, 0, 'no cookie file left');
  sendMsg(h, { id: 'h2', cmd: 'formats', url: 'https://fake/hangerr' });
  assert.equal((await last(readUntil(h, 'h2', ['formats', 'error'], 15000))).code, 'drm', 'an error yt-dlp gave wins');
  h.stdin.end();
});
