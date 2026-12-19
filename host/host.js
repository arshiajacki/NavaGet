// Native messaging host for Windows, macOS and Linux, run by the Deno that also serves yt-dlp's JS challenges.
// stdout carries nothing but framed messages to the browser; anything else goes to stderr.
import {
  PLAYLIST_MAX, PLAYLIST_PRESETS, audioTracks, buildRows, cookieFileText, decodeMessages, encodeMessage, errorCode,
  fileFromLine, folderName, isPartFileOf, isSafeUrl, lastError, parseProgressLine, pickVideo, playlistId, playlistInfo,
  subtitleArgs, subtitleTracks,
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
const playlists = new Map(); // list id -> what playlistInfo found
const batches = new Map(); // id -> a playlist being downloaded, one video job after another
// yt-dlp retries a proxy that goes silent for minutes; reading a list ends here instead. Downloads have no limit.
const LIMIT = { formats: 60000, playlist: 120000 };
const enc = new TextEncoder();
const dec = new TextDecoder();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function send(obj) {
  const frame = encodeMessage(obj);
  let off = 0;
  while (off < frame.length) off += Deno.stdout.writeSync(frame.subarray(off));
}
const sendError = (id, code, detail = '') => send({ id, type: 'error', code, detail: String(detail).slice(0, 300) });
// What a download has to say goes to the browser, or to the playlist it is part of.
const report = (job, m) => (job.batch ? batchEvent(job.batch, m) : send({ id: job.id, ...m }));
const reportError = (job, code, detail = '') => report(job, { type: 'error', code, detail: String(detail).slice(0, 300) });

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

// A greeting proves only that some proxy listens; free ones often open no site. So one small page is fetched through it.
async function opensYouTube(url) {
  let client;
  try {
    client = Deno.createHttpClient({ proxy: { url } });
    const r = await fetch('https://www.youtube.com/generate_204', { client, redirect: 'manual', signal: AbortSignal.timeout(10000) });
    await r.body?.cancel();
    return r.ok;
  } catch { return false; } finally { client?.close(); }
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
  stages: 1, stage: -1, lastFormat: null, pct: 0, lastSent: 0, state: 'running', row: null, outDir: null, name: null, batch: null, subFailed: false, exit: 0 });

// Runs one tool for a job to its end; never throws, so a crash reaches the browser as an error.
async function run(job, cmd, args) {
  let timer;
  try {
    const p = startTool(cmd, args);
    job.proc = p;
    if (LIMIT[job.kind]) timer = setTimeout(() => { job.timedOut = true; stopTree(p); }, Number(env('SVD_LIMIT')) || LIMIT[job.kind]);
    const out = eachLine(p.stdout, (l) => (job.kind === 'download' ? downloadLine(job, l) : job.lines.push(l)));
    const err = eachLine(p.stderr, (l) => {
      job.errors.push(l);
      if (job.errors.length > 40) job.errors.shift();
      if (/Unable to download video subtitles/.test(l)) job.subFailed = true;
    });
    const [, , status] = await Promise.all([out, err, p.status]);
    clearTimeout(timer);
    job.exit = status.code;
    if (job.state === 'stopping') {
      if (await liveFinalize(job)) return;
      job.state = 'running';
    }
    await finish(job);
  } catch (e) {
    clearTimeout(timer);
    jobs.delete(job.id);
    await clearTemp(job);
    reportError(job, 'internal', e && e.message ? e.message : e);
  }
}

function downloadLine(job, line) {
  const f = fileFromLine(line);
  if (f) { job.file = f; return; }
  // The subtitle comes first; its name stands in only until the video's own destination shows up.
  const d = line.match(/^\[download\] Destination: (.+)$/);
  if (d) { if (!job.dest || !/\.(srt|vtt|ttml|srv\d|json3)$/i.test(d[1])) job.dest = d[1]; return; }
  if (/^\[(Merger|VideoRemuxer|ExtractAudio|Metadata)\]/.test(line)) {
    if (job.state === 'running') report(job, { type: 'progress', pct: 100, stage: 'finishing' });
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
    report(job, { type: 'progress', pct: job.pct, speed: p.speed, eta: p.eta, bytes: p.downloaded });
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

  // An error yt-dlp did print says more than our limit does.
  if (job.timedOut && job.exit !== 0 && !/^ERROR/m.test(err)) { sendError(job.id, 'network', job.errors.at(-1)); return; }

  if (job.kind === 'playlist') {
    if (job.exit !== 0) { sendError(job.id, errorCode(err), lastError(err)); return; }
    const list = playlistInfo(JSON.parse(job.lines.join('')));
    if (!list.entries.length) { sendError(job.id, 'emptylist'); return; }
    if (playlists.size > 10) playlists.clear();
    playlists.set(playlistId(job.msg.url), list);
    send({ id: job.id, type: 'playlist', title: list.title, hidden: list.hidden, total: list.total, max: PLAYLIST_MAX,
      entries: list.entries.map(({ n, title, duration }) => ({ n, title, duration })), presets: PLAYLIST_PRESETS.map(({ id, label }) => ({ id, label })) });
    updateIfDue(job.msg);
    return;
  }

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
    const { info, item, count } = pickVideo(JSON.parse(job.lines.join('')));
    const rows = buildRows(info);
    if (!rows.length) { sendError(job.id, 'noformats'); return; }
    // The info is kept for building another language's rows; it is large, so only a few pages' worth.
    if (rowsByUrl.size > 10) rowsByUrl.clear();
    const tracks = audioTracks(info);
    const subs = info.is_live ? [] : subtitleTracks(info);
    rowsByUrl.set(String(job.msg.url), { rows, info, tracks, subs, item });
    const pub = rows.map(({ id, quality, ext, tag, kind, live, sizeBytes }) => ({ id, quality, ext, tag, kind, live, sizeBytes }));
    send({ id: job.id, type: 'formats', title: count > 1 ? `${info.title} (1/${count})` : info.title, duration: info.duration, live: !!info.is_live, rows: pub, audios: tracks, subs });
    updateIfDue(job.msg);
    return;
  }

  // download
  if (job.state === 'cancelling') { await removePartFiles(job); report(job, { type: 'cancelled' }); return; }
  // Killed on purpose: its .part files stay, and resume starts yt-dlp again, which carries on from them.
  if (job.state === 'pausing' && job.exit !== 0) { if (!job.batch) paused.set(job.id, job); report(job, { type: 'paused' }); return; }
  if (job.state === 'finalizing') {
    if (job.exit === 0 && (await exists(job.dest))) { await removePartFiles(job); send({ id: job.id, type: 'done', file: job.dest }); }
    else sendError(job.id, 'unknown', lastError(err));
    return;
  }
  if (job.exit !== 0) { reportError(job, errorCode(err), lastError(err)); return; }
  if (!job.file) job.file = job.dest;
  // yt-dlp ends well without a file when --match-filters turned the video down: it went live after the list was read.
  if (job.batch && !job.file) { reportError(job, 'noformats'); return; }
  if (job.file && /\.vtt$/i.test(job.file)) {
    const srt = job.file.replace(/\.vtt$/i, '.srt');
    if (await exists(srt)) job.file = srt;
  }
  report(job, { type: 'done', file: job.file, subFailed: job.subFailed });
}

async function startDownload(job) {
  const row = job.row;
  if (row.args.join(' ').includes('+')) job.stages = 2;
  const tpl = 'download:svd|%(info.format_id)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s';
  const name = job.name || `%(title)s [%(id)s]${row.fileLabel ? ` ${row.fileLabel.replaceAll('%', '%%')}` : ''}.%(ext)s`;
  const args = [...await baseArgs(job.msg, job), ...row.args, '--windows-filenames', '--trim-filenames', '180', '--embed-metadata',
    '--newline', '--progress', '--no-quiet', '--progress-template', tpl, '--print', 'after_move:svdfile|%(filepath)s',
    '-P', job.outDir, '-o', name, '--', String(job.msg.url)];
  jobs.set(job.id, job);
  run(job, YTDLP, args);
}

// pct is the running video's own; item is its place among the chosen ones, and failed the places that did not work.
const progressOf = (b) => ({ id: b.id, type: 'progress', pct: b.pct, item: b.pos + 1, count: b.items.length, itemTitle: b.items[b.pos].title,
  failed: b.failed.map((f) => f.pos + 1) });

// Downloads the video at b.pos. One at a time with a gap, as yt-dlp advises: YouTube limits accounts that hurry.
async function batchNext(b, gap) {
  b.job = null;
  b.pct = 0;
  // Already there from an earlier run, so a repeated playlist only fetches what is missing.
  while (b.pos < b.items.length && b.have.some((f) => f.endsWith(`[${b.items[b.pos].id}].${b.preset.ext}`))) b.pos++;
  if (b.pos >= b.items.length) {
    batches.delete(b.id);
    const ok = b.items.length - b.failed.length;
    if (!ok) sendError(b.id, b.failed.at(-1).code, b.failed.at(-1).detail);
    else send({ id: b.id, type: 'done', file: b.dir, ok, count: b.items.length, failed: b.failed.slice(0, 50).map(({ n, title, code }) => ({ n, title, code })) });
    return;
  }
  send(progressOf(b));
  if (gap && b.state === 'running') {
    // Cookies change during a long playlist, so the browser is asked for today's; 'auth' answers into b.msg.
    send({ id: b.id, type: 'auth' });
    await new Promise((r) => { b.wake = r; setTimeout(r, env('SVD_GAP') ? Number(env('SVD_GAP')) : 5000 + Math.random() * 5000); });
    b.wake = null;
  }
  if (b.state === 'cancelling') { batches.delete(b.id); send({ id: b.id, type: 'cancelled' }); return; }
  if (b.state === 'pausing') { b.state = 'paused'; send({ id: b.id, type: 'paused' }); return; }
  const it = b.items[b.pos];
  const job = newJob(`${b.id}-${it.n}`, 'download', { ...b.msg, url: `https://www.youtube.com/watch?v=${it.id}` });
  // Short enough for Windows' 260-character paths inside the folder, and for Linux' 255-byte names.
  job.name = `${String(it.n).padStart(b.pad, '0')} - %(title)${WIN ? '.80s' : '.150B'} [%(id)s].%(ext)s`;
  job.row = { args: [...b.preset.args, '--match-filters', '!is_live & live_status!=is_upcoming'], live: false };
  job.outDir = b.dir;
  job.batch = b;
  b.job = job;
  try { await startDownload(job); } catch (e) { batches.delete(b.id); sendError(b.id, 'internal', e.message); return; }
  // A stop that came while the job was being set up found nothing to kill.
  if (b.state !== 'running' && job.state === 'running') { job.state = b.state; await stopTree(job.proc); }
}

// The running video, or the wait before it, notices b.state and ends the batch that way.
async function stopBatch(b, state) {
  b.state = state;
  if (b.wake) { b.wake(); return; }
  if (b.job && jobs.has(b.job.id)) { b.job.state = state; await stopTree(b.job.proc); }
}

async function batchEvent(b, m) {
  if (m.type === 'progress') {
    b.pct = m.pct;
    send({ ...progressOf(b), speed: m.speed, bytes: m.bytes, stage: m.stage });
    return;
  }
  if (m.type === 'cancelled') { batches.delete(b.id); send({ id: b.id, type: 'cancelled' }); return; }
  if (m.type === 'paused') { b.state = 'paused'; send({ id: b.id, type: 'paused' }); return; }
  if (m.type === 'done') b.streak = 0;
  else {
    b.failed.push({ ...b.items[b.pos], pos: b.pos, code: m.code, detail: m.detail });
    // The connection or the login is gone, not the video: wait for the user, then try these again.
    b.streak = ['network', 'login', 'busy'].includes(m.code) ? b.streak + 1 : 0;
    // Once per place: if the same three fail again after that, they really cannot be had, and the rest goes on.
    const from = b.streak >= 3 ? b.failed.at(-3).pos : -1;
    if (b.streak >= 3) b.streak = 0;
    if (from >= 0 && from !== b.stoppedAt && b.state === 'running') {
      b.stoppedAt = from;
      b.failed.splice(-3);
      b.pos = from;
      b.pct = 0;
      b.job = null;
      b.state = 'paused';
      send(progressOf(b));
      send({ id: b.id, type: 'paused', code: m.code });
      return;
    }
  }
  b.pos++;
  await batchNext(b, true);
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
      run(job, YTDLP, [...await baseArgs(msg, job), '--playlist-end', '10', '-J', '--', String(msg.url)]);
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
      // Without this, a page with several videos would download all of them.
      if (entry.item) row = { ...row, args: [...row.args, '--playlist-items', String(entry.item)] };
      const job = newJob(id, 'download', msg);
      job.row = row;
      job.outDir = out;
      await startDownload(job);
      return;
    }
    case 'playlist': {
      const list = playlistId(msg.url);
      if (!list) { sendError(id, 'badurl'); return; }
      const job = newJob(id, 'playlist', msg);
      jobs.set(id, job);
      run(job, YTDLP, [...await baseArgs(msg, job), '--flat-playlist', '--playlist-end', String(PLAYLIST_MAX), '-J', '--', `https://www.youtube.com/playlist?list=${list}`]);
      return;
    }
    case 'playlistDownload': {
      const list = playlists.get(playlistId(msg.url));
      const preset = PLAYLIST_PRESETS.find((p) => p.id === String(msg.presetId));
      const picks = new Set(Array.isArray(msg.picks) ? msg.picks : []);
      const items = list ? list.entries.filter((e) => picks.has(e.n)) : [];
      if (!preset || !items.length) { sendError(id, 'badrow'); return; }
      const out = String(msg.outDir || '') || await defaultFolder();
      if (!isAbsolute(out)) { sendError(id, 'badfolder'); return; }
      const dir = join(out.replace(/(.)[\\/]$/, '$1'), folderName(list.title, preset.label || 'best'));
      if ([...batches.values()].some((b) => b.dir === dir)) { sendError(id, 'running'); return; }
      const b = { id, msg, preset, items, dir, pad: Math.max(2, String(list.entries.at(-1).n).length), have: [], pos: 0, pct: 0, failed: [], streak: 0, stoppedAt: -1, state: 'running', job: null, wake: null };
      batches.set(id, b);
      try {
        await Deno.mkdir(dir, { recursive: true });
        for await (const e of Deno.readDir(dir)) if (e.isFile) b.have.push(e.name);
      } catch (e) { batches.delete(id); sendError(id, 'badfolder', e.message); return; }
      await batchNext(b, false);
      return;
    }
    case 'auth': {
      const b = batches.get(String(msg.target));
      // No proxy here can also mean the settings broke midway, so a playlist that began behind one never goes on without it.
      if (b) b.msg = { ...b.msg, cookies: msg.cookies, proxy: msg.proxy ?? b.msg.proxy };
      return;
    }
    case 'cancel': {
      const t = String(msg.target);
      const b = batches.get(t);
      if (b) {
        if (b.state === 'paused') {
          batches.delete(t);
          if (b.job) await removePartFiles(b.job);
          send({ id: t, type: 'cancelled' });
        } else await stopBatch(b, 'cancelling');
        return;
      }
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
      const b = batches.get(String(msg.target));
      if (b) { if (b.state === 'running') await stopBatch(b, 'pausing'); return; }
      const job = jobs.get(String(msg.target));
      if (job && job.kind === 'download' && job.state === 'running' && !job.row.live) { job.state = 'pausing'; await stopTree(job.proc); }
      return;
    }
    case 'resume': {
      const t = String(msg.target);
      const b = batches.get(t);
      if (b) {
        if (b.state !== 'paused') return;
        b.state = 'running';
        send({ id: b.id, type: 'auth' });
        await sleep(300); // long enough for the browser's answer; without one the old cookies still do
        await batchNext(b, false);
        return;
      }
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
      send({ id, type: 'proxyResult', ok: scheme !== null && await opensYouTube(u.href), scheme });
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
