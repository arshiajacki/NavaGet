// Native messaging host for Windows, macOS and Linux, run by the Deno that also serves yt-dlp's JS challenges.
// stdout carries nothing but framed messages to the browser; anything else goes to stderr.
import {
  audioTracks, buildRows, cookieFileText, decodeMessages, encodeMessage, errorCode, fileFromLine, isPartFileOf,
  isSafeUrl, lastError, parseProgressLine, subtitleArgs, subtitleTracks,
} from './core.js';

const VERSION = '2.0.0';
const OS = Deno.build.os; // 'windows' | 'darwin' | 'linux'
const WIN = OS === 'windows';
const SEP = WIN ? '\\' : '/';
const join = (...parts) => parts.join(SEP);
const dirname = (p) => p.replace(/[\\/][^\\/]*$/, '');
const exe = (name) => (WIN ? `${name}.exe` : name);
const env = (k) => Deno.env.get(k) || '';

const HERE = dirname(decodeURIComponent(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1')).replaceAll('/', SEP);
const ROOT = dirname(HERE);
const BIN = env('SVD_BIN') || join(ROOT, 'bin');
const YTDLP = env('SVD_YTDLP') || join(BIN, exe('yt-dlp'));
const PLUGINS = join(ROOT, 'plugins');
const TEMP = env('TMPDIR') || env('TEMP') || env('TMP') || '/tmp';
const COMMON_PORTS = [10808, 10809, 2080, 2081, 7890, 7891, 7897, 12334, 1080, 8080, 8118, 8889, 9050, 9150, 20170, 20171, 3128];

const jobs = new Map();
const paused = new Map();
const rowsByUrl = new Map();
const publicOnly = new Set();
const enc = new TextEncoder();
const dec = new TextDecoder();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function send(obj) {
  const frame = encodeMessage(obj);
  let off = 0;
  while (off < frame.length) off += Deno.stdout.writeSync(frame.subarray(off));
}
const sendError = (id, code, detail = '') => send({ id, type: 'error', code, detail: String(detail).slice(0, 300) });

const exists = async (p) => { try { await Deno.stat(p); return true; } catch { return false; } };

// The resolved value, or null when the time runs out first.
function withTimeout(promise, ms, onLate) {
  let timer;
  let late = false;
  return Promise.race([
    promise.then((v) => { if (late && onLate) onLate(v); return v; }),
    new Promise((r) => { timer = setTimeout(() => { late = true; r(null); }, ms); }),
  ]).finally(() => clearTimeout(timer));
}

// A test hook: a .js stand-in for yt-dlp runs on this same Deno.
function startTool(cmd, args) {
  const js = cmd.endsWith('.js');
  return new Deno.Command(js ? Deno.execPath() : cmd, {
    args: js ? ['run', '-A', '--quiet', '--no-config', cmd, ...args] : args,
    // Never our stdin: a pending read on it froze Python at startup, and it carries the browser's messages.
    stdin: 'null', stdout: 'piped', stderr: 'piped',
    env: { PYTHONUTF8: '1' },
  }).spawn();
}

async function eachLine(stream, fn) {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
  let rest = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    rest += value;
    let i;
    while ((i = rest.indexOf('\n')) >= 0) {
      fn(rest.slice(0, i).replace(/\r$/, ''));
      rest = rest.slice(i + 1);
    }
  }
  if (rest) fn(rest.replace(/\r$/, ''));
}

async function descendants(pid) {
  const all = [];
  const queue = [pid];
  while (queue.length) {
    const r = await new Deno.Command('pgrep', { args: ['-P', String(queue.shift())], stdin: 'null', stdout: 'piped', stderr: 'null' }).output().catch(() => null);
    if (!r) continue;
    for (const line of dec.decode(r.stdout).split('\n')) {
      const child = Number(line.trim());
      if (child) { all.push(child); queue.push(child); }
    }
  }
  return all;
}

// yt-dlp starts ffmpeg; killing only yt-dlp would leave ffmpeg writing.
async function stopTree(proc) {
  if (!proc) return;
  try {
    if (WIN) {
      await new Deno.Command('taskkill', { args: ['/T', '/F', '/PID', String(proc.pid)], stdin: 'null', stdout: 'null', stderr: 'null' }).output();
    } else {
      for (const pid of await descendants(proc.pid)) { try { Deno.kill(pid, 'SIGKILL'); } catch { /* already gone */ } }
      try { proc.kill('SIGKILL'); } catch { /* already gone */ }
    }
  } catch { /* nothing left to stop */ }
  await withTimeout(proc.status, 5000);
}

async function defaultFolder() {
  if (WIN) {
    const ps = '[Console]::OutputEncoding=[Text.Encoding]::UTF8;(New-Object -ComObject Shell.Application).NameSpace(\'shell:Downloads\').Self.Path';
    const r = await new Deno.Command('powershell.exe', { args: ['-NoProfile', '-Command', ps], stdin: 'null', stdout: 'piped', stderr: 'null' }).output().catch(() => null);
    const p = r ? dec.decode(r.stdout).trim() : '';
    return p || join(env('USERPROFILE'), 'Downloads');
  }
  if (OS === 'linux') {
    const r = await new Deno.Command('xdg-user-dir', { args: ['DOWNLOAD'], stdin: 'null', stdout: 'piped', stderr: 'null' }).output().catch(() => null);
    const p = r ? dec.decode(r.stdout).trim() : '';
    if (p && p !== env('HOME')) return p;
  }
  return join(env('HOME'), 'Downloads');
}

function openFolder(path, isFile) {
  let cmd;
  let args;
  if (WIN) { cmd = 'explorer.exe'; args = [isFile ? `/select,"${path}"` : `"${path}"`]; }
  // Always reveal: `open` on a folder named *.app would launch it.
  else if (OS === 'darwin') { cmd = 'open'; args = ['-R', path]; }
  else { cmd = 'xdg-open'; args = [isFile ? dirname(path) : path]; }
  try {
    // explorer reads its own command line, so the quotes above go to it untouched.
    new Deno.Command(cmd, { args, windowsRawArguments: WIN, stdin: 'null', stdout: 'null', stderr: 'null' }).spawn().status.catch(() => {});
  } catch { /* no file manager to show it */ }
}

async function pickFolder() {
  const tries = [];
  if (WIN) {
    const code = "Add-Type -AssemblyName System.Windows.Forms;$o=New-Object System.Windows.Forms.Form;$o.TopMost=$true;$d=New-Object System.Windows.Forms.FolderBrowserDialog;if($d.ShowDialog($o) -eq 'OK'){[Console]::OutputEncoding=[Text.Encoding]::UTF8;[Console]::Out.WriteLine($d.SelectedPath)}";
    tries.push(['powershell.exe', ['-NoProfile', '-STA', '-Command', code]]);
  } else if (OS === 'darwin') {
    tries.push(['osascript', ['-e', 'POSIX path of (choose folder with prompt "NavaGet")']]);
  } else {
    tries.push(['zenity', ['--file-selection', '--directory']], ['kdialog', ['--getexistingdirectory']]);
  }
  for (const [cmd, args] of tries) {
    let r;
    try { r = await new Deno.Command(cmd, { args, stdin: 'null', stdout: 'piped', stderr: 'null' }).output(); } catch { continue; } // not installed
    const p = dec.decode(r.stdout).trim().replace(/(.)\/$/, '$1');
    return p || null;
  }
  return null;
}

async function probePort(hostname, port, ms) {
  for (const kind of ['socks5', 'http']) {
    let conn = null;
    try {
      conn = await withTimeout(Deno.connect({ hostname, port }), ms, (late) => late && late.close());
      if (!conn) return null;
      await conn.write(kind === 'socks5' ? new Uint8Array([5, 1, 0]) : enc.encode('CONNECT www.youtube.com:443 HTTP/1.1\r\nHost: www.youtube.com:443\r\n\r\n'));
      const buf = new Uint8Array(16);
      const n = await withTimeout(conn.read(buf), ms);
      if (kind === 'socks5' && n >= 2 && buf[0] === 5 && buf[1] === 0) return 'socks5';
      if (kind === 'http' && n >= 5 && dec.decode(buf.subarray(0, 5)) === 'HTTP/') return 'http';
    } catch { /* refused or reset: try the other kind */ } finally {
      try { conn?.close(); } catch { /* closed */ }
    }
  }
  return null;
}

async function baseArgs(msg, job) {
  const a = ['--ignore-config', '--no-playlist', '--encoding', 'utf-8', '--socket-timeout', '20',
    '--plugin-dirs', PLUGINS, '--ffmpeg-location', BIN, '--js-runtimes', `deno:${Deno.execPath()}`];
  // A missing proxy means "inherit the system's"; an empty string means "force direct".
  if (msg.proxy !== undefined && msg.proxy !== null) a.push('--proxy', String(msg.proxy));
  if (Array.isArray(msg.cookies) && msg.cookies.length && !publicOnly.has(String(msg.url))) {
    const file = join(TEMP, `svd-${crypto.randomUUID().replaceAll('-', '')}.txt`);
    await Deno.writeTextFile(file, cookieFileText(msg.cookies), { mode: 0o600 });
    job.cookieFile = file;
    a.push('--cookies', file);
  }
  return a;
}

async function clearTemp(job) {
  if (job.cookieFile) { try { await Deno.remove(job.cookieFile); } catch { /* gone */ } }
  job.cookieFile = null;
}

async function removePartFiles(job) {
  if (!job.dest) return;
  const dir = dirname(job.dest);
  try {
    for await (const e of Deno.readDir(dir)) {
      if (e.isFile && isPartFileOf(e.name, job.dest)) { try { await Deno.remove(join(dir, e.name)); } catch { /* in use or gone */ } }
    }
  } catch { /* folder gone */ }
}

const newJob = (id, kind, msg) => ({ id, kind, msg, proc: null, lines: [], errors: [], cookieFile: null, file: null, dest: null,
  stages: 1, stage: -1, lastFormat: null, pct: 0, lastSent: 0, state: 'running', row: null, outDir: null, subFailed: false, exit: 0 });

// Runs one tool for a job to its end; never throws, so a crash reaches the browser as an error.
async function run(job, cmd, args) {
  try {
    const p = startTool(cmd, args);
    job.proc = p;
    const out = eachLine(p.stdout, (l) => (job.kind === 'download' ? downloadLine(job, l) : job.lines.push(l)));
    const err = eachLine(p.stderr, (l) => {
      job.errors.push(l);
      if (job.errors.length > 40) job.errors.shift();
      if (/Unable to download video subtitles/.test(l)) job.subFailed = true;
    });
    const [, , status] = await Promise.all([out, err, p.status]);
    job.exit = status.code;
    if (job.state === 'stopping') {
      if (await liveFinalize(job)) return;
      job.state = 'running';
    }
    await finish(job);
  } catch (e) {
    jobs.delete(job.id);
    await clearTemp(job);
    sendError(job.id, 'internal', e && e.message ? e.message : e);
  }
}

function downloadLine(job, line) {
  const f = fileFromLine(line);
  if (f) { job.file = f; return; }
  // The subtitle comes first; its name stands in only until the video's own destination shows up.
  const d = line.match(/^\[download\] Destination: (.+)$/);
  if (d) { if (!job.dest || !/\.(srt|vtt|ttml|srv\d|json3)$/i.test(d[1])) job.dest = d[1]; return; }
  if (/^\[(Merger|VideoRemuxer|ExtractAudio|Metadata)\]/.test(line)) {
    if (job.state === 'running') send({ id: job.id, type: 'progress', pct: 100, stage: 'finishing' });
    return;
  }
  const p = parseProgressLine(line);
  // Subtitle downloads report no format id; counting them would throw off the video's progress.
  if (!p || p.formatId === 'NA') return;
  if (p.formatId !== job.lastFormat) { job.lastFormat = p.formatId; job.stage++; }
  if (p.total > 0) {
    // A merged download fetches video then audio; 90/10 keeps the bar moving forward without knowing both sizes.
    const frac = Math.min(1, p.downloaded / p.total);
    const overall = job.stages === 2 ? (job.stage <= 0 ? frac * 90 : 90 + frac * 10) : frac * 100;
    job.pct = Math.max(job.pct, Math.floor(overall));
  }
  const now = Date.now();
  if (now - job.lastSent >= 250) {
    job.lastSent = now;
    send({ id: job.id, type: 'progress', pct: job.pct, speed: p.speed, eta: p.eta, bytes: p.downloaded });
  }
}

// The recording yt-dlp left behind is a raw fragment stream; copying it gives a normal playable file.
async function liveFinalize(job) {
  if (!job.dest) return false;
  let part = `${job.dest}.part`;
  if (!(await exists(part))) part = job.dest;
  if (!(await exists(part))) return false;
  job.state = 'finalizing';
  send({ id: job.id, type: 'progress', pct: 100, stage: 'finishing' });
  run(job, join(BIN, exe('ffmpeg')), ['-y', '-v', 'error', '-i', part, '-c', 'copy', '-movflags', '+faststart', job.dest]);
  return true;
}

async function finish(job) {
  const err = job.errors.join('\n');
  await clearTemp(job);
  jobs.delete(job.id);

  if (job.kind === 'formats') {
    if (job.exit !== 0) {
      const code = errorCode(err);
      // Logged-in pages can differ enough to break yt-dlp's parser (Facebook does) while the public page works.
      if (code === 'unknown' && Array.isArray(job.msg.cookies) && job.msg.cookies.length && !publicOnly.has(String(job.msg.url))) {
        publicOnly.add(String(job.msg.url));
        await handle(job.msg);
        return;
      }
      sendError(job.id, code, lastError(err));
      return;
    }
    const info = JSON.parse(job.lines.join(''));
    const rows = buildRows(info);
    if (!rows.length) { sendError(job.id, 'noformats'); return; }
    // The info is kept for building another language's rows; it is large, so only a few pages' worth.
    if (rowsByUrl.size > 10) rowsByUrl.clear();
    const tracks = audioTracks(info);
    const subs = info.is_live ? [] : subtitleTracks(info);
    rowsByUrl.set(String(job.msg.url), { rows, info, tracks, subs });
    const pub = rows.map(({ id, quality, ext, tag, kind, live, sizeBytes }) => ({ id, quality, ext, tag, kind, live, sizeBytes }));
    send({ id: job.id, type: 'formats', title: info.title, duration: info.duration, live: !!info.is_live, rows: pub, audios: tracks, subs });
    updateIfDue(job.msg);
    return;
  }

  // download
  if (job.state === 'cancelling') { await removePartFiles(job); send({ id: job.id, type: 'cancelled' }); return; }
  // Killed on purpose: its .part files stay, and resume starts yt-dlp again, which carries on from them.
  if (job.state === 'pausing' && job.exit !== 0) { paused.set(job.id, job); send({ id: job.id, type: 'paused' }); return; }
  if (job.state === 'finalizing') {
    if (job.exit === 0 && (await exists(job.dest))) { await removePartFiles(job); send({ id: job.id, type: 'done', file: job.dest }); }
    else sendError(job.id, 'unknown', lastError(err));
    return;
  }
  if (job.exit !== 0) { sendError(job.id, errorCode(err), lastError(err)); return; }
  if (!job.file) job.file = job.dest;
  if (job.file && /\.vtt$/i.test(job.file)) {
    const srt = job.file.replace(/\.vtt$/i, '.srt');
    if (await exists(srt)) job.file = srt;
  }
  send({ id: job.id, type: 'done', file: job.file, subFailed: job.subFailed });
}

async function startDownload(job) {
  const row = job.row;
  if (row.args.join(' ').includes('+')) job.stages = 2;
  const tpl = 'download:svd|%(info.format_id)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s';
  const name = `%(title)s [%(id)s]${row.fileLabel ? ` ${row.fileLabel.replaceAll('%', '%%')}` : ''}.%(ext)s`;
  const args = [...await baseArgs(job.msg, job), ...row.args, '--windows-filenames', '--trim-filenames', '180', '--embed-metadata',
    '--newline', '--progress', '--no-quiet', '--progress-template', tpl, '--print', 'after_move:svdfile|%(filepath)s',
    '-P', job.outDir, '-o', name, '--', String(job.msg.url)];
  jobs.set(job.id, job);
  run(job, YTDLP, args);
}

async function updateIfDue(msg) {
  if (env('SVD_NOUPDATE')) return;
  const stamp = join(ROOT, 'last-update.txt');
  try {
    const s = await Deno.stat(stamp);
    if (Date.now() - s.mtime.getTime() < 24 * 3600 * 1000) return;
  } catch { /* first run */ }
  try {
    await Deno.writeTextFile(stamp, new Date().toISOString());
    const a = ['-U', '--ignore-config'];
    if (msg.proxy !== undefined && msg.proxy !== null) a.push('--proxy', String(msg.proxy));
    // Fire and forget: yt-dlp swaps its own file, and a running download keeps the old one open safely.
    startTool(YTDLP, a).status.catch(() => {});
  } catch { /* read-only install: no self-update */ }
}

const isAbsolute = (p) => (WIN ? /^[A-Za-z]:[\\/]|^\\\\/.test(p) : p.startsWith('/'));

async function handle(msg) {
  const id = String(msg.id ?? '');
  switch (String(msg.cmd)) {
    case 'ping':
      send({ id, type: 'pong', version: VERSION, os: OS, ytdlp: await exists(YTDLP) });
      return;
    case 'formats': {
      if (!isSafeUrl(msg.url)) { sendError(id, 'badurl'); return; }
      const job = newJob(id, 'formats', msg);
      jobs.set(id, job);
      run(job, YTDLP, [...await baseArgs(msg, job), '-J', '--', String(msg.url)]);
      return;
    }
    case 'download': {
      if (!isSafeUrl(msg.url)) { sendError(id, 'badurl'); return; }
      const entry = rowsByUrl.get(String(msg.url));
      // Like audio, a subtitle is chosen only by an id from the list this host sent.
      let sub = null;
      if (msg.subId) {
        sub = entry ? entry.subs.find((s) => s.id === String(msg.subId)) : null;
        if (!sub) { sendError(id, 'badrow'); return; }
      }
      let row = null;
      if (msg.subsOnly === true && sub) row = { args: ['--skip-download'], fileLabel: '', live: false };
      else if (entry) row = entry.rows.find((r) => r.id === String(msg.rowId)) || null;
      if (!row) { sendError(id, 'badrow'); return; }
      // Only an id from the list this host sent; the language itself never comes from the browser.
      const audioId = String(msg.audioId || '');
      if (audioId && entry.tracks.length && audioId !== entry.tracks[0].id) {
        const track = entry.tracks.find((t) => t.id === audioId);
        if (!track) { sendError(id, 'badrow'); return; }
        const other = buildRows(entry.info, track.lang).find((r) => r.id === row.id);
        if (!other || other.quality !== row.quality || other.ext !== row.ext) { sendError(id, 'badrow'); return; }
        row = other;
      }
      const out = String(msg.outDir || '') || await defaultFolder();
      if (!isAbsolute(out)) { sendError(id, 'badfolder'); return; }
      await Deno.mkdir(out, { recursive: true });
      if (sub) {
        // A video with subtitles: a failed subtitle must not cost the video, so its error becomes a warning.
        const extra = subtitleArgs(sub);
        if (msg.subsOnly !== true) extra.push('--ignore-errors');
        row = { args: [...row.args, ...extra], fileLabel: row.fileLabel, live: row.live };
      }
      const job = newJob(id, 'download', msg);
      job.row = row;
      job.outDir = out;
      await startDownload(job);
      return;
    }
    case 'cancel': {
      const t = String(msg.target);
      const job = jobs.get(t);
      if (job) { job.state = 'cancelling'; await stopTree(job.proc); }
      else if (paused.has(t)) {
        await removePartFiles(paused.get(t));
        paused.delete(t);
        send({ id: t, type: 'cancelled' });
      }
      return;
    }
    case 'pause': {
      const job = jobs.get(String(msg.target));
      if (job && job.kind === 'download' && job.state === 'running' && !job.row.live) { job.state = 'pausing'; await stopTree(job.proc); }
      return;
    }
    case 'resume': {
      const t = String(msg.target);
      const job = paused.get(t);
      // A host that restarted has forgotten the job; the panel then offers the list again, and the same row resumes the .part.
      if (!job) { sendError(t, 'badrow'); return; }
      paused.delete(t);
      Object.assign(job, { state: 'running', stage: -1, lastFormat: null, file: null, errors: [], lines: [] });
      await startDownload(job);
      send({ id: t, type: 'progress', pct: job.pct });
      return;
    }
    case 'stopLive': {
      const job = jobs.get(String(msg.target));
      if (job) { job.state = 'stopping'; await stopTree(job.proc); }
      return;
    }
    case 'testProxy': {
      let u = null;
      try { u = new URL(String(msg.proxy)); } catch { /* not a URL */ }
      if (!u || !u.port) { send({ id, type: 'proxyResult', ok: false }); return; }
      const scheme = await probePort(u.hostname.replace(/^\[|\]$/g, ''), Number(u.port), 3000);
      send({ id, type: 'proxyResult', ok: scheme !== null, scheme });
      return;
    }
    case 'findPorts': {
      const found = await Promise.all(COMMON_PORTS.map(async (port) => ({ port, scheme: await probePort('127.0.0.1', port, 300) })));
      send({ id, type: 'ports', ports: found.filter((p) => p.scheme) });
      return;
    }
    case 'openFolder': {
      const p = String(msg.path || '');
      try { const s = await Deno.stat(p); openFolder(p, s.isFile); } catch { /* nothing there */ }
      send({ id, type: 'ok' });
      return;
    }
    case 'defaultFolder':
      send({ id, type: 'folder', path: await defaultFolder() });
      return;
    case 'pickFolder':
      send({ id, type: 'folder', path: await pickFolder() });
      return;
    default:
      sendError(id, 'badcmd', String(msg.cmd));
  }
}

async function shutdown() {
  await Promise.all([...jobs.values()].map(async (job) => { await stopTree(job.proc); await clearTemp(job); }));
  Deno.exit(0);
}

// Cookie files from a host that was killed outright (power loss); nothing else writes this name.
try {
  for await (const e of Deno.readDir(TEMP)) {
    if (!e.isFile || !/^svd-[0-9a-f]{32}\.txt$/.test(e.name)) continue;
    const p = join(TEMP, e.name);
    const s = await Deno.stat(p).catch(() => null);
    if (s && Date.now() - s.mtime.getTime() > 24 * 3600 * 1000) await Deno.remove(p).catch(() => {});
  }
} catch { /* no temp folder listing */ }

let buf = new Uint8Array(0);
for await (const chunk of Deno.stdin.readable) {
  const joined = new Uint8Array(buf.length + chunk.length);
  joined.set(buf);
  joined.set(chunk, buf.length);
  const { messages, rest } = decodeMessages(joined);
  buf = rest.slice();
  for (const msg of messages) handle(msg).catch((e) => sendError(String(msg?.id ?? ''), 'internal', e && e.message ? e.message : e));
}
await shutdown();
