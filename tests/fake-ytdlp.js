// Stands in for yt-dlp in host tests; the host runs a .js stand-in on its own Deno. The URL's last path segment
// picks the behaviour.
const args = Deno.args;
const url = args[args.length - 1];
const mode = url.split('/').pop();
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

if (args.includes('-J')) {
  if (mode === 'fail') { err('ERROR: Connection refused'); Deno.exit(1); }
  if (mode === 'noisy') for (let i = 0; i < 3000; i++) err('WARNING: padding padding padding padding padding padding padding');
  const info = JSON.parse(Deno.readTextFileSync(new URL('./fixtures/aparat.json', import.meta.url)).replace(/^﻿/, ''));
  if (mode.startsWith('subs')) info.subtitles = { en: [{ ext: 'srt', name: 'English' }] };
  out(JSON.stringify(info));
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

const dest = `${dir}${sep}fake [x].mp4`;
out(`[download] Destination: ${dest}`);
if (mode === 'exists') { out(`[download] ${dest} has already been downloaded`); Deno.exit(0); }
if (mode === 'slow') {
  Deno.writeTextFileSync(`${dest}.part`, 'partial');
  Deno.writeTextFileSync(`${dir}${sep}keep [x].mp4`, 'finished');
  for (let i = 1; i <= 600; i++) { out(`svd|137|${i * 10}|100000|NA|1000|5`); await sleep(100); }
  Deno.exit(0);
}
if (mode === 'dlfail') { err('ERROR: [x] y: This video is DRM protected'); Deno.exit(1); }
for (let i = 1; i <= 4; i++) { out(`svd|137|${i * 25}|100|NA|1000|1`); await sleep(300); }
Deno.writeTextFileSync(dest, 'done');
out(`svdfile|${dest}`);
