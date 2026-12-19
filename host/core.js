// Pure helpers for the native host: no Deno or Node APIs, so node --test runs them on any system.

const enc = new TextEncoder();
const dec = new TextDecoder();

// Native messaging frame: 4-byte little-endian length, then UTF-8 JSON.
export function encodeMessage(obj) {
  const body = enc.encode(JSON.stringify(obj));
  const frame = new Uint8Array(body.length + 4);
  new DataView(frame.buffer).setUint32(0, body.length, true);
  frame.set(body, 4);
  return frame;
}

// Pulls whole messages out of a growing buffer. Returns { messages, rest }.
export function decodeMessages(buf) {
  const messages = [];
  let off = 0;
  while (buf.length - off >= 4) {
    const len = new DataView(buf.buffer, buf.byteOffset + off, 4).getUint32(0, true);
    if (buf.length - off - 4 < len) break;
    messages.push(JSON.parse(dec.decode(buf.subarray(off + 4, off + 4 + len))));
    off += 4 + len;
  }
  return { messages, rest: buf.subarray(off) };
}

export function isSafeUrl(url) {
  if (typeof url !== 'string' || url.length > 4096) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

const num = (v) => Number(v) || 0;
const str = (v) => (v === null || v === undefined ? '' : String(v));

function formatSize(f, duration) {
  if (num(f.filesize) > 0) return num(f.filesize);
  if (num(f.filesize_approx) > 0) return num(f.filesize_approx);
  // DASH sites give only a bitrate, which is still a good estimate for choosing a quality.
  if (num(f.tbr) > 0 && num(duration) > 0) return num(f.tbr) * 1000 / 8 * num(duration);
  return null;
}

export function codecTag(f) {
  const c = str(f.vcodec);
  if (/^av01/i.test(c)) return 'av1';
  if (/^vp/i.test(c)) return 'vp9';
  if (/^(h265|hev|hvc|bytevc)/i.test(c)) return 'h265';
  if (/^(avc|h264)/i.test(c)) return 'h264';
  return '';
}

const notH264Family = (f) => /^(av01|vp|h265|hev|hvc|bytevc)/i.test(str(f.vcodec));
const isAudioOnly = (f) => str(f.vcodec) === 'none' && str(f.acodec) !== 'none';
const hasAudio = (f) => str(f.acodec) !== 'none';
const AUDIO_EXT = /^(mp3|m4a|aac|ogg|oga|opus|wav|flac|wma|mka)$/;
const isDirect = (f) => str(f.protocol).startsWith('http');

// Short side, so a 720x1280 reel reads as 720p like every other site labels it.
function qualityNumber(f) {
  // Pinterest's V_720P is a 720x1280 file, but yt-dlp gives it the original's size; its id names the real one.
  const pin = str(f.format_id).match(/^V_(\d+)P$/);
  if (pin) return Number(pin[1]);
  const w = Math.round(num(f.width));
  const h = Math.round(num(f.height));
  return w > 0 && h > 0 ? Math.min(w, h) : h;
}

function usableFormats(info) {
  return (info.formats || []).filter((f) => !f.has_drm
    && !/^(mhtml|gif)$/.test(str(f.ext)) && str(f.protocol) !== 'mhtml'
    && !(str(f.vcodec) === 'none' && str(f.acodec) === 'none')
    && !/drc/i.test(str(f.format_id)) && !/DRC/i.test(str(f.format_note)));
}

// Sorts by a list of keys, each a function giving a number; higher first.
function sortDesc(items, ...keys) {
  return [...items].sort((a, b) => {
    for (const k of keys) {
      const d = k(b) - k(a);
      if (d) return d;
    }
    return 0;
  });
}

// The original track first: YouTube also offers auto-dubbed tracks with the same bitrate, and yt-dlp ranks them
// below the original through language_preference. Then Persian (rule from the bat file), a direct file, bitrate.
function bestAudio(formats, ext, lang = '') {
  const audio = formats.filter((f) => isAudioOnly(f) && (!ext || str(f.ext) === ext) && (!lang || str(f.language) === lang));
  if (!audio.length) return null;
  return sortDesc(audio,
    (f) => num(f.language_preference),
    (f) => (str(f.language).toLowerCase().startsWith('fa') ? 1 : 0),
    (f) => (isDirect(f) ? 1 : 0),
    (f) => num(f.abr),
    (f) => num(f.tbr))[0];
}

// A format with a known size first, so a row does not show "?" when the same quality has one with a size.
function bestVideo(candidates, duration) {
  return sortDesc(candidates,
    (f) => (formatSize(f, duration) !== null ? 1 : 0),
    (f) => (isDirect(f) ? 1 : 0),
    (f) => (hasAudio(f) ? 0 : 1),
    (f) => num(f.fps),
    (f) => num(f.tbr))[0];
}

function newRow(quality, ext, tag, kind, live, size, args) {
  // Part of the file name, so each row gets its own file. Without it a second quality counts as "already
  // downloaded", and MKV or audio rows convert and then delete a same-named MP4 the user already has.
  let label = quality;
  if (tag === 'av1') label += ' AV1';
  if (ext === 'MKV') label += ' MKV';
  if (kind === 'audio') label = `audio ${ext}`;
  return { quality, ext, tag, kind, live, sizeBytes: size, args, fileLabel: label };
}

// Pinterest's HLS audio has no bitrate; assume a typical 128k so the row still shows a size.
const audioSize = (audio, duration) => formatSize(audio, duration) ?? formatSize({ tbr: 128 }, duration);

// The selector and summed size for one video format, plus an audio track when it has none of its own.
function selection(video, audio, duration) {
  if (hasAudio(video) || !audio) return { selector: str(video.format_id), size: formatSize(video, duration), merged: false };
  const v = formatSize(video, duration);
  const a = audioSize(audio, duration);
  return { selector: `${video.format_id}+${audio.format_id}`, size: v !== null && a !== null ? v + a : null, merged: true };
}

function outputArgs(sel, container, native) {
  const a = ['-f', sel.selector];
  if (sel.merged) a.push('--merge-output-format', container);
  else if (!native) a.push('--remux-video', container);
  return a;
}

const byText = (a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' });

// Audio languages to choose between, the one buildRows picks by default first. Empty when there is no choice.
export function audioTracks(info) {
  const formats = usableFormats(info);
  const audio = formats.filter((f) => isAudioOnly(f) && str(f.language));
  const langs = [...new Set(audio.map((f) => str(f.language)))];
  if (langs.length < 2) return [];
  const def = str(bestAudio(formats, '', '')?.language);
  const ordered = [...langs.filter((l) => l === def), ...langs.filter((l) => l !== def).sort(byText)];
  return ordered.map((lang, i) => ({
    id: `a${i}`,
    lang,
    original: audio.some((f) => str(f.language) === lang && /\boriginal\b/i.test(str(f.format_note))),
  }));
}

// Subtitle tracks to offer: every uploaded one, plus speech recognition in the spoken language. Auto-translated
// captions are left out: YouTube answered them with HTTP 429 in testing. Persian first, then the video's language.
export function subtitleTracks(info) {
  const name = (list) => str(Array.isArray(list) && list[0] ? list[0].name : '');
  const tracks = [];
  for (const [lang, list] of Object.entries(info.subtitles || {})) {
    if (lang !== 'live_chat') tracks.push({ lang, name: name(list), auto: false });
  }
  const auto = Object.entries(info.automatic_captions || {});
  let orig = auto.filter(([lang]) => lang.toLowerCase().endsWith('-orig'));
  if (!orig.length && info.language) orig = auto.filter(([lang]) => lang === str(info.language));
  for (const [lang, list] of orig) tracks.push({ lang, name: name(list), auto: true });
  const spoken = str(info.language).split('-')[0].toLowerCase();
  const rank = (t) => {
    const l = t.lang.toLowerCase();
    if (l.startsWith('fa')) return 0;
    return spoken && l.startsWith(spoken) ? 1 : 2;
  };
  tracks.sort((a, b) => (a.auto - b.auto) || (rank(a) - rank(b)) || byText(a.lang, b.lang));
  return tracks.map((t, i) => ({ ...t, id: `s${i}` }));
}

// yt-dlp reads --sub-langs as a regex, so the code is escaped and anchored.
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// srt next to the video, with the video's own name, so players pick it up by themselves.
export function subtitleArgs(track) {
  return [track.auto ? '--write-auto-subs' : '--write-subs', '--sub-langs', `^${escapeRegex(str(track.lang))}$`, '--sub-format', 'srt/best', '--convert-subs', 'srt'];
}

export function buildRows(info, lang = '') {
  const live = !!info.is_live;
  const duration = info.duration;
  const formats = usableFormats(info);
  const videos = formats.filter((f) => str(f.vcodec) !== 'none');
  const rows = [];

  let labelled;
  const withQuality = videos.filter((f) => qualityNumber(f) > 0);
  if (withQuality.length) {
    const groups = new Map();
    for (const f of withQuality) {
      const q = qualityNumber(f);
      if (!groups.has(q)) groups.set(q, []);
      groups.get(q).push(f);
    }
    labelled = [...groups.keys()].sort((a, b) => b - a).map((q) => ({ label: `${q}p`, items: groups.get(q) }));
  } else {
    // Sites with no resolution data (Facebook gives only hd and sd): hd first, then whatever id they use.
    // An id that says nothing, such as "0" or "mp4", becomes "Video", numbered so each row keeps its own file name.
    const name = (f, i) => (/^\d*$/.test(str(f.format_id)) || str(f.format_id) === str(f.ext) ? `Video${i ? ` ${i + 1}` : ''}` : str(f.format_id).toUpperCase());
    labelled = sortDesc(videos, (f) => (str(f.format_id).toLowerCase() === 'hd' ? 1 : 0), (f) => num(f.tbr))
      .map((f, i) => ({ label: name(f, i), items: [f] }));
  }

  let m4a = bestAudio(formats, 'm4a', lang);
  const anyAudio = bestAudio(formats, '', lang);
  if (!m4a) m4a = anyAudio;
  const opus = bestAudio(formats, 'webm', lang);

  for (const q of labelled) {
    const mp4 = q.items.filter((f) => str(f.ext) === 'mp4');
    if (!mp4.length) continue;
    // H.264 plays everywhere, so it wins; but Instagram's top qualities and YouTube's 4K are only VP9 or AV1 in MP4.
    const h264 = mp4.filter((f) => !notH264Family(f));
    const best = bestVideo(h264.length ? h264 : mp4, duration);
    const sel = selection(best, m4a, duration);
    rows.push(newRow(q.label, 'MP4', codecTag(best), 'video', live, live ? null : sel.size, outputArgs(sel, 'mp4', true)));
  }

  if (!live) {
    for (const q of labelled) {
      const webm = q.items.filter((f) => str(f.ext) === 'webm' && /^vp/i.test(str(f.vcodec)));
      if (!webm.length) continue;
      const best = bestVideo(webm, duration);
      if (!hasAudio(best) && !opus) continue;
      const sel = selection(best, opus, duration);
      rows.push(newRow(q.label, 'WEBM', 'vp9', 'video', false, sel.size, outputArgs(sel, 'webm', true)));
    }
    // MKV holds any codec without re-encoding, so it also carries the compact AV1 track when one exists.
    for (const q of labelled) {
      let main = q.items.filter((f) => str(f.ext) === 'mp4' && !notH264Family(f));
      if (!main.length) main = q.items.filter((f) => /^vp/i.test(str(f.vcodec)));
      if (main.length) {
        const best = bestVideo(main, duration);
        const sel = selection(best, m4a, duration);
        rows.push(newRow(q.label, 'MKV', codecTag(best), 'video', false, sel.size, outputArgs(sel, 'mkv', false)));
      }
      const av1 = q.items.filter((f) => /^av01/i.test(str(f.vcodec)));
      if (av1.length) {
        const sel = selection(bestVideo(av1, duration), m4a, duration);
        rows.push(newRow(q.label, 'MKV', 'av1', 'video', false, sel.size, outputArgs(sel, 'mkv', false)));
      }
      // FLV, OGV or a codec the site does not name: still a video, so it must not vanish from the list.
      const rest = q.items.filter((f) => !AUDIO_EXT.test(str(f.ext)));
      if (!main.length && !av1.length && rest.length) {
        const best = bestVideo(rest, duration);
        const sel = selection(best, m4a, duration);
        rows.push(newRow(q.label, 'MKV', codecTag(best), 'video', false, sel.size, outputArgs(sel, 'mkv', false)));
      }
    }
  }

  // Audio rows need something with sound; a silent reel gets none.
  if (!live && (anyAudio || videos.some(hasAudio))) {
    const source = anyAudio ? str(anyAudio.format_id) : 'best';
    const size = anyAudio ? audioSize(anyAudio, duration) : null;
    for (const codec of ['mp3', 'm4a', 'opus']) {
      rows.push(newRow('', codec.toUpperCase(), 'audio', 'audio', false, size, ['-f', source, '-x', '--audio-format', codec, '--audio-quality', '0']));
    }
  }

  // Another language is another file, or it would count as "already downloaded".
  // The site sets the language, and yt-dlp keeps literal -o text as is, so only letters, digits and '-' go in.
  const tag = lang.replace(/[^\w-]/g, '');
  if (tag) for (const r of rows) r.fileLabel += ` ${tag}`;
  return rows.map((r, i) => ({ ...r, id: `r${i}` }));
}

// A page can hold several videos, or one inside an article; yt-dlp then answers with a list. The first one that
// can be downloaded is offered: item is its place for --playlist-items (0 for a plain video), count how many there are.
export function pickVideo(info) {
  const found = (info.entries || []).map((e, i) => ({ info: e, item: num(e?.playlist_index) || i + 1 })).filter((v) => v.info && buildRows(v.info).length);
  return found.length ? { ...found[0], count: found.length } : { info, item: 0, count: 1 };
}

export function cookieFileText(cookies) {
  const lines = ['# Netscape HTTP Cookie File'];
  for (const c of cookies || []) {
    const name = str(c.name);
    const value = str(c.value);
    if (/[\t\r\n]/.test(name) || /[\t\r\n]/.test(value)) continue;
    const domain = str(c.domain);
    const expiry = !c.session && c.expirationDate ? Math.floor(Number(c.expirationDate)) : 0;
    lines.push(`${c.httpOnly ? '#HttpOnly_' : ''}${domain}\t${domain.startsWith('.') ? 'TRUE' : 'FALSE'}\t${str(c.path)}\t${c.secure ? 'TRUE' : 'FALSE'}\t${expiry}\t${name}\t${value}`);
  }
  return `${lines.join('\n')}\n`;
}

export function errorCode(text) {
  const t = str(text);
  if (/DRM/i.test(t)) return 'drm';
  if (/HTTP Error 429|Too Many Requests/i.test(t)) return 'busy';
  if (/Unsupported URL/i.test(t)) return 'unsupported';
  if (/not currently live|is offline/i.test(t)) return 'offline';
  if (/Sign in|log ?in|authentication|cookies/i.test(t)) return 'login';
  if (/in your country|geo.?restrict|IP address is blocked/i.test(t)) return 'geo';
  if (/timed out|refused|Unable to connect|Connection|getaddrinfo|Network|proxy|SSL|CERTIFICATE|Temporary failure|WinError 10|Errno/i.test(t)) return 'network';
  return 'unknown';
}

const numberOrNull = (s) => {
  const n = Number(s);
  return s === '' || s === undefined || Number.isNaN(n) ? null : n;
};

export function parseProgressLine(line) {
  if (!line.startsWith('svd|')) return null;
  const p = line.split('|');
  if (p.length < 7) return null;
  let total = numberOrNull(p[3]);
  if (total === null) total = numberOrNull(p[4]);
  return { formatId: p[1], downloaded: numberOrNull(p[2]), total, speed: numberOrNull(p[5]), eta: numberOrNull(p[6]) };
}

export function fileFromLine(line) {
  if (line.startsWith('svdfile|')) return line.slice(8);
  const m = line.match(/^\[download\] (.+) has already been downloaded/);
  return m ? m[1] : null;
}

export function lastError(text) {
  const lines = str(text).split('\n').filter((l) => /^ERROR/.test(l));
  return lines.length ? lines[lines.length - 1] : str(text);
}

// yt-dlp's own leftovers for one download, by name; a finished file with the same title is not one of them.
export function isPartFileOf(name, dest) {
  const base = dest.replace(/^.*[\\/]/, '');
  const stem = `${base.replace(/\.[^.]*$/, '').replace(/\.f[\w-]+$/i, '')}.`;
  return name.startsWith(stem) && /(\.part|\.ytdl|-Frag\d+(\.part)?|\.part-Frag\d+(\.part)?|\.f[\w-]+\.\w+)$/i.test(name);
}

// The list id in a YouTube address, or ''. "RD..." lists are endless mixes YouTube makes up for each visitor.
export function playlistId(url) {
  if (!isSafeUrl(url)) return '';
  const u = new URL(url);
  if (!/(^|\.)youtube\.com$|^youtu\.be$/.test(u.hostname)) return '';
  const id = u.searchParams.get('list') || '';
  return /^[\w-]{2,64}$/.test(id) && !id.startsWith('RD') ? id : '';
}

// One quality for a whole playlist. yt-dlp takes the asked quality, or the next one below it; lang keeps the
// original track ahead of auto-dubs.
const playlistVideo = (res) => ['-f', 'bv+ba/b', '-S', `${res},vcodec:h264,acodec:aac,lang`, '--merge-output-format', 'mp4', '--remux-video', 'mp4'];
const playlistAudio = (sort, codec) => ['-f', 'ba/b', '-S', sort, '-x', '--audio-format', codec, '--audio-quality', '0'];
export const PLAYLIST_PRESETS = [
  { id: 'best', label: '', ext: 'mp4', args: playlistVideo('res') },
  ...[1080, 720, 480, 360].map((q) => ({ id: `v${q}`, label: `${q}p`, ext: 'mp4', args: playlistVideo(`res:${q}`) })),
  { id: 'mp3', label: 'MP3', ext: 'mp3', args: playlistAudio('lang', 'mp3') },
  { id: 'm4a', label: 'M4A', ext: 'm4a', args: playlistAudio('lang,acodec:aac', 'm4a') },
];

// shortcut: only the first 1000 videos, so the list fits Chrome's 1 MB message; send it in pages if someone needs more.
export const PLAYLIST_MAX = 1000;

// From yt-dlp's flat playlist: the videos that can be downloaded, each with its place in the playlist.
export function playlistInfo(info) {
  const all = (info.entries || []).slice(0, PLAYLIST_MAX);
  const entries = [];
  all.forEach((e, i) => {
    if (!e || !/^[\w-]{11}$/.test(str(e.id)) || /^\[(Private|Deleted) video\]$/.test(str(e.title))) return;
    if (/^is_(live|upcoming)$/.test(str(e.live_status))) return; // a live stream would never end
    entries.push({ n: i + 1, id: e.id, title: (str(e.title) || e.id).slice(0, 120), duration: num(e.duration) || null });
  });
  return { title: str(info.title).slice(0, 200), entries, hidden: all.length - entries.length, total: Math.max(num(info.playlist_count), all.length) };
}

// A playlist title as one folder name. Look-alikes replace what Windows forbids, and "%" and "$", which yt-dlp
// would expand as variables.
const LOOKALIKE = { '/': '⧸', '\\': '⧹', ':': '：', '*': '＊', '?': '？', '"': '＂', '<': '＜', '>': '＞', '|': '｜', '%': '％', $: '＄' };
export function folderName(title, label) {
  const clean = str(title).replace(/[/\\:*?"<>|%$]/g, (c) => LOOKALIKE[c]).replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ');
  return `${[...clean].slice(0, 60).join('').trim() || 'playlist'} (${label})`;
}
