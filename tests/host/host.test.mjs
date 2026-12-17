// Drives the real host through its launcher over framed stdin/stdout, with fake-ytdlp.js in place of yt-dlp.
// Run with: node --test "tests/host/*.test.mjs"  (needs deno on PATH, or the package's bin/deno next to host/)
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMessages, encodeMessage } from '../../host/core.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const WIN = process.platform === 'win32';
const work = mkdtempSync(join(tmpdir(), 'svd-host-test-'));

function startHost() {
  const env = { ...process.env, SVD_YTDLP: join(root, 'tests', 'fake-ytdlp.js'), SVD_NOUPDATE: '1' };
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

  await t.test('proxy and folder commands', async () => {
    sendMsg(h, { id: 'ports', cmd: 'findPorts' });
    assert.equal((await last(readUntil(h, 'ports', ['ports', 'error']))).type, 'ports');
    sendMsg(h, { id: 'tp', cmd: 'testProxy', proxy: 'socks5h://127.0.0.1:1' });
    const tp = await last(readUntil(h, 'tp', ['proxyResult', 'error']));
    assert.ok(tp.type === 'proxyResult' && !tp.ok);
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
