// Stands in for yt-dlp in host tests; the host runs a .js stand-in on its own Deno. The URL's last path segment
// picks the behaviour.
const args = Deno.args;
const url = args[args.length - 1];
const watch = url.match(/^https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})$/); // a playlist's video; its id says how it goes
const mode = watch ? '' : url.split('/').pop();
const out = (s) => console.log(s);
const err = (s) => console.error(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sep = Deno.build.os === 'windows' ? '\\' : '/';

// The real yt-dlp freezes on an inherited stdin; a child must see it closed.
const read = Deno.stdin.read(new Uint8Array(1)).catch(() => null);
if (await Promise.race([read, sleep(300).then(() => 'open')]) === 'open') { err('ERROR: stdin was not closed'); Deno.exit(9); }

const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const dir = opt('-P') || '.';
if (args.includes('--cookies')) {
  const c = opt('--cookies');
  let ok = false;
  try { ok = Deno.statSync(c).isFile; } catch { /* missing */ }
  err(`cookiefile=${c} exists=${ok}`);
}
if (mode === 'cookiefail' && args.includes('--cookies')) { err('ERROR: [facebook] 1: Cannot parse data'); Deno.exit(1); }

// A proxy that shakes hands and then says nothing: yt-dlp keeps trying for minutes.
if (mode === 'hang' && args.includes('-J')) { err('WARNING: [x] timed out. Retrying (1/3)...'); await sleep(60000); }
if (mode === 'hangerr' && args.includes('-J')) { err('ERROR: [x] y: This video is DRM protected'); await sleep(60000); }

if (args.includes('--flat-playlist')) {
  const e = (id, title, more = {}) => ({ id, title, duration: 60, live_status: null, ...more });
  const lists = {
    PLmixed: [e('slowvideo01', 'Slow'), e('privatevid1', '[Private video]', { duration: null }), e('goodvideo01', 'A/B: 100%'), e('drmvideo001', 'Locked'), e('livevideo01', 'Now', { live_status: 'is_live' }), e('goodvideo02', 'Last')],
    PLbroken: [e('goodvideo01', 'one'), e('netvideo001', 'two'), e('netvideo002', 'three'), e('netvideo003', 'four'), e('goodvideo02', 'five')],
    PLproxy: [e('goodvideo01', 'one'), e('proxyvideo1', 'two')],
    PLempty: [e('deletedvid1', '[Deleted video]')],
  };
  const list = lists[new URL(url).searchParams.get('list')];
  if (!list) { err('ERROR: [youtube:tab] The playlist does not exist.'); Deno.exit(1); }
  out(JSON.stringify({ _type: 'playlist', title: 'List: "1/2"', playlist_count: list.length, entries: list }));
  Deno.exit(0);
}

if (args.includes('-J')) {
  if (mode === 'fail') { err('ERROR: Connection refused'); Deno.exit(1); }
  if (mode === 'noisy') for (let i = 0; i < 3000; i++) err('WARNING: padding padding padding padding padding padding padding');
  const info = JSON.parse(Deno.readTextFileSync(new URL('./fixtures/aparat.json', import.meta.url)).replace(/^﻿/, ''));
  if (mode.startsWith('subs')) info.subtitles = { en: [{ ext: 'srt', name: 'English' }] };
  // An article with an advert that has no formats, then two videos.
  out(JSON.stringify(mode === 'page' ? { _type: 'playlist', title: 'Article', entries: [{ id: 'ad' }, { ...info, title: 'First' }, info] } : info));
  Deno.exit(0);
}

if (args.includes('--skip-download')) {
  const sub = `${dir}${sep}fake [x].en.srt`;
  out(`[download] Destination: ${sub}`);
  if (mode === 'subsbusy') { err("ERROR: Unable to download video subtitles for 'en': HTTP Error 429: Too Many Requests"); Deno.exit(1); }
  Deno.writeTextFileSync(sub, '1');
  Deno.exit(0);
}
if (mode === 'subsfail') err("WARNING: Unable to download video subtitles for 'en': HTTP Error 429: Too Many Requests");

if (watch) {
  const id = watch[1];
  const file = `${dir}${sep}${opt('-o').replace(/%\(title\)\.\w+/, 'T').replace('%(id)s', id).replace('%(ext)s', 'mp4')}`;
  out(`[download] Destination: ${file}`);
  if (id.startsWith('drm')) { err('ERROR: [youtube] x: This video is DRM protected'); Deno.exit(1); }
  if (id.startsWith('proxy') && opt('--proxy') !== 'socks5h://127.0.0.1:9') { err(`ERROR: [youtube] x: This video is DRM protected; proxy ${opt('--proxy')}`); Deno.exit(1); }
  if (id.startsWith('net')) { err('ERROR: [youtube] x: Connection refused'); Deno.exit(1); }
  const resumed = (() => { try { return Deno.statSync(`${file}.part`).isFile; } catch { return false; } })();
  Deno.writeTextFileSync(`${file}.part`, 'partial');
  // Slow the first time, so a test can pause it; the .part file it left makes the second run quick.
  const steps = id.startsWith('slow') && !resumed ? 300 : 2;
  for (let i = 1; i <= steps; i++) { out(`svd|137|${i}|${steps}|NA|1000|5`); await sleep(600 / Math.min(steps, 6)); }
  Deno.renameSync(`${file}.part`, file);
  out(`svdfile|${file}`);
  Deno.exit(0);
}
const dest = `${dir}${sep}fake [x].mp4`;
out(`[download] Destination: ${dest}`);
if (mode === 'exists') { out(`[download] ${dest} has already been downloaded`); Deno.exit(0); }
if (mode === 'slow') {
  Deno.writeTextFileSync(`${dest}.part`, 'partial');
  Deno.writeTextFileSync(`${dir}${sep}keep [x].mp4`, 'finished');
  for (let i = 1; i <= 600; i++) { out(`svd|137|${i * 10}|100000|NA|1000|5`); await sleep(100); }
  Deno.exit(0);
}
if (mode === 'page' && opt('--playlist-items') !== '2') { err(`ERROR: [x] y: This video is DRM protected; item ${opt('--playlist-items')}`); Deno.exit(1); }
if (mode === 'dlfail') { err('ERROR: [x] y: This video is DRM protected'); Deno.exit(1); }
for (let i = 1; i <= 4; i++) { out(`svd|137|${i * 25}|100|NA|1000|1`); await sleep(300); }
Deno.writeTextFileSync(dest, 'done');
out(`svdfile|${dest}`);
