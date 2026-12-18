// macOS/Linux check of what differs from Windows: killing yt-dlp and its children on cancel, pause and browser close.
// node --test cannot run under Deno's Node layer here, so this runs alone, from chrome-extension/:
//   deno run -A --no-config tests/host/posix-check.mjs   (deno from vendor/<os>/<arch>/ if none is installed)
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { decodeMessages, encodeMessage } from '../../host/core.js';
const work = mkdtempSync('/tmp/svdp-');
const h = spawn('sh', ['host/host.sh'], { env: { ...process.env, SVD_YTDLP: `${process.cwd()}/tests/fake-ytdlp.js`, SVD_NOUPDATE: '1', SVD_GAP: '50' } });
const inbox = [];
let buf = new Uint8Array(0);
h.stdout.on('data', (c) => { const j = new Uint8Array(buf.length + c.length); j.set(buf); j.set(c, buf.length); const r = decodeMessages(j); buf = r.rest.slice(); inbox.push(...r.messages); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(id, types, ms = 30000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
    const i = inbox.findIndex((m) => m.id === id && types.includes(m.type));
    if (i >= 0) return inbox.splice(i, 1)[0];
  }
  return { type: 'timeout' };
}
const send = (m) => h.stdin.write(encodeMessage(m));
const running = () => { try { execFileSync('pgrep', ['-f', 'fake-ytdlp']); return true; } catch { return false; } };
const part = `${work}/fake [x].mp4.part`;
let fails = 0;
const check = (name, ok) => { if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); };

send({ id: 'f', cmd: 'formats', url: 'https://fake/slow' });
const f = await until('f', ['formats', 'error']);
const rowId = f.rows[0].id;
send({ id: 'd1', cmd: 'download', url: 'https://fake/slow', rowId, outDir: work });
await until('d1', ['progress']);
send({ id: 'c', cmd: 'cancel', target: 'd1' });
check('cancel answered', (await until('d1', ['cancelled', 'error'])).type === 'cancelled');
await sleep(500);
check('cancel kills the tool', !running());
check('cancel removes the part file', !existsSync(part));
const pl = 'https://www.youtube.com/playlist?list=PLmixed';
send({ id: 'l', cmd: 'playlist', url: pl });
check('playlist is listed', (await until('l', ['playlist', 'error'])).entries?.length === 4);
send({ id: 'pd', cmd: 'playlistDownload', url: pl, picks: [1, 3], presetId: 'v720', outDir: work });
for (let pct = 0; !pct;) { const m = await until('pd', ['progress', 'error']); if (m.type !== 'progress') break; pct = m.bytes; }
send({ id: 'pp', cmd: 'pause', target: 'pd' });
check('playlist pauses', (await until('pd', ['paused', 'error'])).type === 'paused');
await sleep(500);
check('playlist pause stops the tool', !running());
send({ id: 'pr', cmd: 'resume', target: 'pd' });
const pd = await until('pd', ['done', 'error']);
check('playlist finishes after resume', pd.type === 'done' && pd.ok === 2 && existsSync(`${pd.file}/03 - T [goodvideo01].mp4`));
send({ id: 'd2', cmd: 'download', url: 'https://fake/slow', rowId, outDir: work });
await until('d2', ['progress']);
send({ id: 'p', cmd: 'pause', target: 'd2' });
check('pause answered', (await until('d2', ['paused', 'error'])).type === 'paused');
await sleep(500);
check('pause stops the tool', !running());
check('pause keeps the part file', existsSync(part));
send({ id: 'r', cmd: 'resume', target: 'd2' });
await until('d2', ['progress']);
const r = await until('d2', ['progress']);
check('resume runs again', r.type === 'progress' && r.bytes > 0);
send({ id: 'cookie', cmd: 'formats', url: 'https://fake/normal', cookies: [{ domain: '.fake', path: '/', name: 'a', value: 'b' }] });
check('formats with cookies', (await until('cookie', ['formats', 'error'])).type === 'formats');
const exited = new Promise((res) => h.on('exit', () => res(true)));
h.stdin.end();
check('host exits when the browser closes', await Promise.race([exited, sleep(15000).then(() => false)]));
await sleep(500);
check('browser close kills the tool', !running());
console.log(fails ? `${fails} failed` : 'all passed');
