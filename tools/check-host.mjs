// Talks to an installed helper the way a browser does, on any system, with the real yt-dlp and a real site.
// Runs on Node or on the package's own Deno:  deno run -A tools/check-host.mjs <path to host.sh or host.bat> <download folder>
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { decodeMessages, encodeMessage } from '../host/core.js';

const [launcher, outDir] = process.argv.slice(2);
if (!launcher || !outDir) { console.log('usage: check-host.mjs <host.sh|host.bat> <download folder>'); process.exit(2); }
const h = /\.bat$/i.test(launcher)
  ? spawn('cmd.exe', ['/d', '/s', '/c', `""${launcher}""`], { windowsVerbatimArguments: true, env: { ...process.env, SVD_NOUPDATE: '1' } })
  : spawn('sh', [launcher], { env: { ...process.env, SVD_NOUPDATE: '1' } });
h.stderr.on('data', (d) => process.stderr.write(d));
const inbox = [];
let wake = () => {};
let buf = new Uint8Array(0);
h.stdout.on('data', (chunk) => {
  const joined = new Uint8Array(buf.length + chunk.length);
  joined.set(buf);
  joined.set(chunk, buf.length);
  const { messages, rest } = decodeMessages(joined);
  buf = rest.slice();
  inbox.push(...messages);
  wake();
});
async function ask(msg, until, ms = 120000) {
  h.stdin.write(encodeMessage(msg));
  const end = Date.now() + ms;
  for (;;) {
    const i = inbox.findIndex((m) => m.id === msg.id && until.includes(m.type));
    if (i >= 0) return inbox.splice(i, 1)[0];
    if (Date.now() > end) return { type: 'timeout' };
    await new Promise((r) => { wake = r; setTimeout(r, 500); });
  }
}

const show = (label, v) => console.log(`${label.padEnd(22)} ${v}`);
let r = await ask({ id: 'p', cmd: 'ping' }, ['pong']);
show('ping', `version ${r.version}, os ${r.os}, yt-dlp found: ${r.ytdlp}`);
r = await ask({ id: 'd', cmd: 'defaultFolder' }, ['folder']);
show('default folder', r.path);
r = await ask({ id: 'fp', cmd: 'findPorts' }, ['ports']);
show('proxy ports', (r.ports || []).map((p) => `${p.port} ${p.scheme}`).join(', ') || 'none');
const url = 'https://www.aparat.com/v/psn5l31';
r = await ask({ id: 'f', cmd: 'formats', url, proxy: '' }, ['formats', 'error']);
show('aparat formats', r.type === 'formats' ? `${r.rows.length} rows: ${r.title}` : `${r.code} ${r.detail}`);
if (r.type === 'formats') {
  const row = r.rows.find((x) => x.quality === '144p' && x.ext === 'MP4') || r.rows.at(-1);
  const d = await ask({ id: 'dl', cmd: 'download', url, rowId: row.id, outDir, proxy: '' }, ['done', 'error'], 300000);
  show(`download ${row.quality} ${row.ext}`, d.type === 'done' ? d.file : `${d.code} ${d.detail}`);
  const mkv = r.rows.find((x) => x.quality === '144p' && x.ext === 'MKV');
  if (mkv) {
    const m = await ask({ id: 'mkv', cmd: 'download', url, rowId: mkv.id, outDir, proxy: '' }, ['done', 'error'], 300000);
    show('remux to MKV (ffmpeg)', m.type === 'done' ? m.file : `${m.code} ${m.detail}`);
  }
}
show('files', readdirSync(outDir).join(' | '));
h.stdin.end();
