// Run with: node --test "tests/host/*.test.mjs"
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PLAYLIST_PRESETS, audioTracks, buildRows, cookieFileText, decodeMessages, encodeMessage, errorCode, fileFromLine, folderName, isPartFileOf,
  isSafeUrl, parseProgressLine, pickVideo, playlistId, playlistInfo, subtitleArgs, subtitleTracks,
} from '../../host/core.js';

const fixture = (name) => JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
const args = (r) => r.args.join(' ');
const exts = (rows) => [...new Set(rows.map((r) => r.ext))].join(',');

test('native messaging frames', () => {
  const msg = { title: 'سلام 🎬', n: 1 };
  const frame = encodeMessage(msg);
  const declared = new DataView(frame.buffer).getUint32(0, true);
  assert.equal(declared, frame.length - 4, 'length counts UTF-8 bytes');
  assert.ok(declared > JSON.stringify(msg).length, 'more bytes than characters');
  const two = new Uint8Array([...frame, ...encodeMessage({ n: 2 })]);
  const { messages, rest } = decodeMessages(two.subarray(0, two.length - 3));
  assert.deepEqual(messages, [msg]);
  assert.equal(rest.length, two.length - 3 - frame.length, 'a partial frame waits for the rest');
});

test('url safety', () => {
  assert.ok(isSafeUrl('https://www.aparat.com/v/x'));
  assert.ok(isSafeUrl('http://x.com/a'));
  for (const bad of ['file:///c:/x', '--exec=calc', 'javascript:alert(1)', null, undefined, 'x'.repeat(5000)]) assert.ok(!isSafeUrl(bad), String(bad).slice(0, 30));
});

test('rows: youtube has separate streams, three containers and audio', () => {
  const yt = buildRows(fixture('youtube'));
  assert.equal(new Set(yt.map((r) => r.id)).size, yt.length, 'ids unique');
  assert.ok(yt.some((r) => r.ext === 'MP4' && r.tag === 'h264' && /\+140\b/.test(args(r))));
  assert.ok(yt.some((r) => r.ext === 'WEBM' && r.tag === 'vp9' && /\+251\b/.test(args(r))));
  assert.ok(yt.some((r) => r.ext === 'MKV' && /--merge-output-format mkv/.test(args(r))));
  assert.equal(yt.filter((r) => r.kind === 'audio').map((r) => r.ext).join(','), 'MP3,M4A,OPUS');
  assert.ok(!yt.some((r) => /-drc/.test(args(r))), 'no DRC audio');
  assert.ok(yt.some((r) => r.ext === 'MP4' && r.sizeBytes > 0), 'sizes');
  assert.ok(!yt.some((r) => /\b9[123]\b/.test(args(r))), 'https preferred over m3u8');
  assert.equal(yt.find((r) => r.ext === 'MP4').quality, '240p', 'highest first');
  const names = yt.map((r) => `${r.fileLabel}.${r.ext}`);
  assert.equal(new Set(names).size, names.length, 'every row has its own file');
  assert.ok(!yt.some((r) => r.ext === 'MKV' && !/MKV/.test(r.fileLabel)), 'mkv never shares a stem with mp4');
  assert.equal(exts(yt), 'MP4,WEBM,MKV,MP3,M4A,OPUS');
});

test('rows: live, hls only, vertical, no height info, combined files', () => {
  const kick = buildRows(fixture('kick'));
  assert.ok(kick.every((r) => r.live && r.sizeBytes === null));
  assert.equal(exts(kick), 'MP4');
  assert.equal(kick.length, 5);
  assert.ok(buildRows(fixture('dailymotion')).some((r) => r.ext === 'MP4'), 'hls-only gives rows');
  const ig = buildRows(fixture('instagram'));
  assert.ok(ig.some((r) => r.quality === '720p'), 'vertical uses the short side');
  assert.ok(!ig.some((r) => /^\d$/.test(r.quality)));
  const fb = buildRows(fixture('facebook'));
  assert.equal(fb.filter((r) => r.ext === 'MP4').map((r) => r.quality).join(','), 'HD,SD');
  assert.equal(fb.find((r) => r.ext === 'MP4').tag, '', 'unknown codec claims nothing');
  const ap = buildRows(fixture('aparat'));
  const apMp4 = ap.filter((r) => r.ext === 'MP4');
  assert.equal(apMp4.length, 6);
  assert.ok(!apMp4.some((r) => /\+/.test(args(r))), 'no merge for combined mp4');
  assert.ok(ap.some((r) => r.ext === 'MKV' && /--remux-video mkv/.test(args(r))));
});

test('rows: a video is never lost for having little data or an old container', () => {
  const f = (format_id, ext, more = {}) => ({ format_id, ext, protocol: 'https', ...more });
  const names = (...formats) => buildRows({ formats, duration: 10 }).filter((r) => r.kind === 'video').map((r) => `${r.quality} ${r.ext}`).join(', ');
  assert.equal(names(f('0', 'gif', { height: 390, width: 916, acodec: 'none' }), f('twitter', 'mp4')), 'TWITTER MP4, TWITTER MKV', 'Imgur: the mp4, not the gif');
  assert.equal(names(f('0', 'flv', { height: 480 })), '480p MKV');
  assert.equal(names(f('0', 'ogv'), f('1', 'mp4')), 'Video 2 MP4, Video MKV, Video 2 MKV', 'a bare number is no name');
  assert.equal(names(f('mp4', 'mp4')), 'Video MP4, Video MKV');
  assert.equal(names(f('0', 'mp3')), '', 'sound is not a video');
  assert.match(args(buildRows({ formats: [f('0', 'flv')] })[0]), /-f 0 --remux-video mkv/);
});

test('a page with videos in it gives its first usable one', () => {
  const video = { id: 'a', formats: [{ format_id: '0', ext: 'mp4', protocol: 'https' }] };
  assert.deepEqual(pickVideo(video), { info: video, item: 0, count: 1 });
  const b = { ...video, id: 'b' };
  assert.deepEqual(pickVideo({ entries: [null, { id: 'x' }, video, b] }), { info: video, item: 3, count: 2 });
  assert.equal(pickVideo({ entries: [{ ...video, playlist_index: 7 }] }).item, 7);
  assert.equal(buildRows(pickVideo({ entries: [] }).info).length, 0);
});

test('rows: VP9 and AV1 inside mp4, TikTok H.265', () => {
  const vr = buildRows({ title: 'x', id: 'x', duration: 70, is_live: false, formats: [
    { format_id: 'a', ext: 'm4a', protocol: 'https', vcodec: 'none', acodec: 'mp4a.40.5', tbr: 63, abr: 63 },
    { format_id: '1', ext: 'mp4', protocol: 'https', vcodec: null, acodec: null },
    { format_id: 'v360', ext: 'mp4', protocol: 'https', vcodec: 'vp09.00.21.08', acodec: 'none', width: 360, height: 640, tbr: 107 },
    { format_id: 'v720', ext: 'mp4', protocol: 'https', vcodec: 'vp09.00.31.08', acodec: 'none', width: 720, height: 1280, tbr: 420 },
    { format_id: 'v1080', ext: 'mp4', protocol: 'https', vcodec: 'vp09.00.40.08', acodec: 'none', width: 1080, height: 1920, tbr: 610 },
  ] });
  const mp4 = vr.filter((r) => r.ext === 'MP4');
  assert.equal(mp4.map((r) => r.quality).join(','), '1080p,720p,360p');
  assert.equal(mp4[0].tag, 'vp9');
  assert.match(args(mp4[0]), /v1080\+a/);
  assert.equal(vr.filter((r) => r.ext === 'MKV').length, 3);
  assert.ok(Math.abs(mp4[0].sizeBytes - 673 * 1000 / 8 * 70) < 1, 'size estimated from bitrate');

  const ar = buildRows({ title: 'x', id: 'x', duration: 10, is_live: false, formats: [
    { format_id: 'a', ext: 'm4a', protocol: 'https', vcodec: 'none', acodec: 'mp4a', abr: 128 },
    { format_id: 'av', ext: 'mp4', protocol: 'https', vcodec: 'av01.0.12M.08', acodec: 'none', width: 3840, height: 2160 },
    { format_id: 'h', ext: 'mp4', protocol: 'https', vcodec: 'avc1.640028', acodec: 'none', width: 1920, height: 1080 },
    { format_id: 'hv', ext: 'mp4', protocol: 'https', vcodec: 'av01.0.08M.08', acodec: 'none', width: 1920, height: 1080 },
  ] });
  assert.equal(ar.find((r) => r.ext === 'MP4' && r.quality === '1080p').tag, 'h264', 'H.264 preferred when both exist');
  assert.equal(ar.find((r) => r.ext === 'MP4' && r.quality === '2160p').tag, 'av1', 'AV1-only quality still offered');

  const tr = buildRows({ title: 'x', id: 'x', duration: 10, is_live: false, formats: [
    { format_id: 'h540', ext: 'mp4', protocol: 'https', vcodec: 'h264', acodec: 'aac', width: 576, height: 1024, tbr: 273 },
    { format_id: 'b540', ext: 'mp4', protocol: 'https', vcodec: 'h265', acodec: 'aac', width: 576, height: 1024, tbr: 400 },
    { format_id: 'b720', ext: 'mp4', protocol: 'https', vcodec: 'h265', acodec: 'aac', width: 720, height: 1280, tbr: 322 },
  ] });
  assert.ok(!tr.some((r) => r.ext === 'WEBM'));
  assert.match(args(tr.find((r) => r.ext === 'MP4' && r.quality === '576p')), /h540/);
  assert.equal(tr.find((r) => r.ext === 'MP4' && r.quality === '720p').tag, 'h265');

  assert.equal(buildRows({ title: 'x', id: 'x', duration: 10, formats: [
    { format_id: 'sb0', ext: 'mhtml', protocol: 'mhtml', vcodec: 'none', acodec: 'none', width: 48, height: 27 },
    { format_id: 'd1', ext: 'mp4', protocol: 'https', vcodec: 'avc1', acodec: 'mp4a', width: 1280, height: 720, has_drm: true },
  ] }).length, 0, 'DRM and storyboards dropped');
});

const fa = { title: 'x', id: 'x', duration: 10, is_live: false, formats: [
  { format_id: 'en', ext: 'm4a', protocol: 'https', vcodec: 'none', acodec: 'mp4a', abr: 192, language: 'en' },
  { format_id: 'fa', ext: 'm4a', protocol: 'https', vcodec: 'none', acodec: 'mp4a', abr: 128, language: 'fa' },
  { format_id: 'v', ext: 'mp4', protocol: 'https', vcodec: 'avc1', acodec: 'none', width: 1280, height: 720 },
] };
const dub = { title: 'x', id: 'x', duration: 10, is_live: false, formats: [
  { format_id: '140-9', ext: 'm4a', protocol: 'https', vcodec: 'none', acodec: 'mp4a', abr: 129, language: 'es', language_preference: -1, format_note: 'Spanish, medium' },
  { format_id: '140-1', ext: 'm4a', protocol: 'https', vcodec: 'none', acodec: 'mp4a', abr: 128, language: 'en-US', language_preference: 10, format_note: 'English (US) original (default), medium' },
  { format_id: '140-2', ext: 'm4a', protocol: 'https', vcodec: 'none', acodec: 'mp4a', abr: 130, language: 'fa', language_preference: -1, format_note: 'Persian, medium' },
  { format_id: 'v', ext: 'mp4', protocol: 'https', vcodec: 'avc1', acodec: 'none', width: 1280, height: 720 },
] };

test('audio: Persian first, but YouTube\'s original track beats auto-dubs', () => {
  assert.match(args(buildRows(fa)[0]), /v\+fa/);
  const dr = buildRows(dub);
  assert.match(args(dr[0]), /v\+140-1 /, 'a Spanish dub was picked once');
  assert.equal(dr[0].fileLabel, '720p');
  const tracks = audioTracks(dub);
  assert.deepEqual(tracks.map((t) => `${t.id}=${t.lang}/${t.original}`), ['a0=en-US/true', 'a1=es/false', 'a2=fa/false']);
  const es = buildRows(dub, 'es');
  assert.match(args(es[0]), /v\+140-9 /);
  assert.equal(es[0].fileLabel, '720p es', 'chosen language goes in the file name');
  // The language comes from the site, and literal text in yt-dlp's -o template is not cleaned: no path parts.
  const evil = '../../x/y\\z:*';
  const bad = buildRows({ ...dub, formats: dub.formats.map((f) => (f.language === 'es' ? { ...f, language: evil } : f)) }, evil);
  assert.equal(bad[0].fileLabel, '720p xyz');
  assert.match(args(es.find((r) => r.kind === 'audio')), /-f 140-9 /);
  assert.deepEqual(es.map((r) => r.id + r.quality + r.ext), dr.map((r) => r.id + r.quality + r.ext), 'same row ids for every language');
  assert.equal(audioTracks(fa).length, 2);
  assert.equal(audioTracks({ ...dub, formats: [dub.formats[1], dub.formats[3]] }).length, 0, 'one language, no choice');
});

test('subtitles', () => {
  const st = subtitleTracks({ title: 'x', id: 'x', language: 'en', formats: [],
    subtitles: { de: [{ name: 'German' }], en: [{ name: 'English' }], fa: [{ name: 'Persian' }], live_chat: [{ name: '' }] },
    automatic_captions: { 'en-orig': [{ name: 'English (Original)' }], en: [{ name: '' }], fr: [{ name: '' }] } });
  assert.equal(st.map((t) => t.lang + (t.auto ? '*' : '')).join(','), 'fa,en,de,en-orig*');
  assert.equal(st[0].id, 's0');
  assert.equal(st[3].id, 's3');
  assert.equal(subtitleTracks({ title: 'x', language: 'es', formats: [], automatic_captions: { es: [{ name: 'Spanish' }], fr: [{}] } }).map((t) => t.lang).join(','), 'es');
  assert.equal(subtitleTracks({ title: 'x', formats: [] }).length, 0);
  assert.equal(subtitleArgs(st[3]).join(' '), '--write-auto-subs --sub-langs ^en-orig$ --sub-format srt/best --convert-subs srt');
  assert.equal(subtitleArgs(st[0])[0], '--write-subs');
  assert.equal(subtitleArgs({ lang: 'a.b(c)', auto: false })[2], '^a\\.b\\(c\\)$', 'regex characters escaped');
});

test('cookies file', () => {
  const lines = cookieFileText([
    { domain: '.instagram.com', path: '/', secure: true, httpOnly: true, expirationDate: 1893456000.5, name: 'sessionid', value: 'abc' },
    { domain: 'www.x.com', path: '/a', secure: false, httpOnly: false, session: true, name: 'k', value: 'v' },
    { domain: 'x', path: '/', name: 'bad', value: 'a\tb' },
  ]).split('\n');
  assert.equal(lines[0], '# Netscape HTTP Cookie File');
  assert.equal(lines[1], '#HttpOnly_.instagram.com\tTRUE\t/\tTRUE\t1893456000\tsessionid\tabc');
  assert.equal(lines[2], 'www.x.com\tFALSE\t/a\tFALSE\t0\tk\tv');
  assert.equal(lines.length, 4, 'a tab inside a value would break the file, so that cookie is dropped');
});

test('error classification', () => {
  const cases = {
    'ERROR: Unable to download webpage: Connection refused': 'network',
    'ERROR: [generic] Connection to 127.0.0.1 timed out': 'network',
    'ERROR: [SSL: CERTIFICATE_VERIFY_FAILED] certificate has expired': 'network',
    "ERROR: [youtube] x: Sign in to confirm you're not a bot": 'login',
    'ERROR: [Reddit] x: Account authentication is required': 'login',
    'ERROR: [instagram] x: login required': 'login',
    'ERROR: Unsupported URL: https://x.com': 'unsupported',
    'ERROR: [x] y: This video is DRM protected': 'drm',
    'ERROR: [x] The uploader has not made this video available in your country': 'geo',
    'ERROR: [TikTok] x: Your IP address is blocked from accessing this post': 'geo',
    'ERROR: [twitch:stream] x: The channel is not currently live': 'offline',
    "ERROR: Unable to download video subtitles for 'fa': HTTP Error 429: Too Many Requests": 'busy',
    'ERROR: something else': 'unknown',
  };
  for (const [text, code] of Object.entries(cases)) assert.equal(errorCode(text), code, text);
});

test('progress, file lines and leftovers', () => {
  assert.deepEqual(parseProgressLine('svd|137|1024|2048|NA|512.5|2'), { formatId: '137', downloaded: 1024, total: 2048, speed: 512.5, eta: 2 });
  const p = parseProgressLine('svd|137|1024|NA|4096|NA|NA');
  assert.ok(p.total === 4096 && p.speed === null && p.eta === null, 'estimate used, NA becomes null');
  assert.equal(parseProgressLine('[download] 10%'), null);
  assert.equal(fileFromLine('svdfile|C:\\a b\\سلام.mp4'), 'C:\\a b\\سلام.mp4');
  assert.equal(fileFromLine('[download] /home/a/b.mp4 has already been downloaded'), '/home/a/b.mp4');
  assert.equal(fileFromLine('[info] whatever'), null);
  const dest = '/d/Movie [id] 720p.f137.mp4';
  for (const n of ['Movie [id] 720p.f137.mp4.part', 'Movie [id] 720p.mp4.part', 'Movie [id] 720p.f251.webm', 'Movie [id] 720p.mp4.ytdl', 'Movie [id] 720p.mp4.part-Frag3']) assert.ok(isPartFileOf(n, dest), n);
  for (const n of ['Movie [id] 720p.mp4', 'Movie [id] 1080p.mp4.part', 'Other.part']) assert.ok(!isPartFileOf(n, dest), n);
  assert.ok(isPartFileOf('a.mp4.part', 'C:\\x\\a.mp4'), 'Windows paths too');
});

test('buildRows: an HLS audio track without a bitrate still gives merged rows a size (Pinterest)', () => {
  const rows = buildRows({ title: 'x', id: 'x', duration: 20, is_live: false, formats: [
    { format_id: 'audio1', ext: 'mp4', protocol: 'm3u8_native', vcodec: 'none' },
    { format_id: 'v540', ext: 'mp4', protocol: 'm3u8_native', vcodec: 'avc1.64081F', acodec: 'none', width: 540, height: 960, tbr: 400 },
  ] });
  const mp4 = rows.find((r) => r.ext === 'MP4');
  assert.match(args(mp4), /v540\+audio1/);
  assert.ok(Math.abs(mp4.sizeBytes - (400 + 128) * 1000 / 8 * 20) < 1, 'video bitrate plus an assumed 128k audio');
  assert.ok(rows.filter((r) => r.kind === 'audio').every((r) => r.sizeBytes === 128 * 1000 / 8 * 20), 'audio rows too');
});

test('buildRows: Pinterest V_720P is 720p, and the row with a known size wins', () => {
  // yt-dlp gives V_720P the original's 1080x1920, but the file is 720x1280 and has no size or codec.
  const rows = buildRows({ title: 'x', id: 'x', duration: 20, is_live: false, formats: [
    { format_id: 'V_HLSV4-audio1-1', ext: 'mp4', protocol: 'm3u8_native', vcodec: 'none' },
    { format_id: 'V_HLSV4-577', ext: 'mp4', protocol: 'm3u8_native', vcodec: 'avc1.64081F', acodec: 'none', width: 720, height: 1280, tbr: 577 },
    { format_id: 'V_720P', ext: 'mp4', protocol: 'https', width: 1080, height: 1920 },
  ] });
  const mp4 = rows.filter((r) => r.ext === 'MP4');
  assert.equal(mp4.map((r) => r.quality).join(','), '720p');
  assert.match(args(mp4[0]), /V_HLSV4-577\+V_HLSV4-audio1-1/);
  assert.ok(mp4[0].sizeBytes > 0);
});

test('playlist: which addresses have one', () => {
  assert.equal(playlistId('https://www.youtube.com/playlist?list=PLabc_-123'), 'PLabc_-123');
  assert.equal(playlistId('https://www.youtube.com/watch?v=x&list=PLabc&index=3'), 'PLabc');
  assert.equal(playlistId('https://youtu.be/x?list=PLabc'), 'PLabc');
  for (const bad of ['https://www.youtube.com/watch?v=x', 'https://www.youtube.com/watch?v=x&list=RDx123', 'https://evil.com/playlist?list=PLabc',
    'https://notyoutube.com/playlist?list=PLabc', 'https://www.youtube.com/playlist?list=--exec%20calc', 'nonsense', null]) assert.equal(playlistId(bad), '', String(bad));
});

test('playlist: videos that cannot be downloaded are left out, places are kept', () => {
  const r = playlistInfo({ title: 'L', playlist_count: 2500, entries: [
    { id: 'aaaaaaaaaaa', title: 'One', duration: 61 }, { id: 'bbbbbbbbbbb', title: '[Private video]' }, null, { id: '../../evil', title: 'x' },
    { id: 'ccccccccccc', title: 'Live', live_status: 'is_live' }, { id: 'ddddddddddd', title: 'ی'.repeat(500), duration: null }] });
  assert.deepEqual(r.entries.map((e) => e.n), [1, 6]);
  assert.equal(r.entries[1].title.length, 120);
  assert.deepEqual([r.hidden, r.total], [4, 2500]);
  const full = playlistInfo({ title: 'L', entries: Array.from({ length: 3000 }, () => ({ id: 'aaaaaaaaaaa', title: 'ی'.repeat(200), duration: 99999 })) });
  assert.equal(full.entries.length, 1000);
  assert.ok(encodeMessage(full).length < 1024 * 1024, 'a full list fits one message to Chrome');
});

test('playlist: folder name cannot leave the save folder or hold a variable', () => {
  assert.equal(folderName('Course: 1/2', '720p'), 'Course： 1⧸2 (720p)');
  for (const t of ['../../x', '..\\..\\x', '%TEMP%', '$HOME', 'a\nb', '', null, '...', 'CON']) {
    const f = folderName(t, 'MP3');
    assert.ok(!/[/\\:*?"<>|%$\x00-\x1f]/.test(f) && f.endsWith('(MP3)') && !/^\.+$/.test(f), f);
  }
  assert.ok([...folderName('🎬'.repeat(200), '720p')].length <= 67);
  assert.equal(new Set(PLAYLIST_PRESETS.map((p) => p.id)).size, PLAYLIST_PRESETS.length);
});
