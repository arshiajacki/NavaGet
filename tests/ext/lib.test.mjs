// Run with: node --test tests/ext
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../../extension/lib/sites.js';
import '../../extension/lib/routing.js';
import '../../extension/lib/format.js';
import '../../extension/lib/i18n.js';

const SVD = globalThis.SVD;
const settings = (over = {}) => ({ ...SVD.DEFAULT_SETTINGS, ...over });
const loc = (u) => new URL(u);

test('matchRule: suffix, *.ir, lookalikes, longest wins', () => {
  const rules = SVD.DEFAULT_SETTINGS.rules;
  assert.equal(SVD.matchRule('www.aparat.com', rules), 'direct');
  assert.equal(SVD.matchRule('aparat.com', rules), 'direct');
  assert.equal(SVD.matchRule('foo.ir', rules), 'direct');
  assert.equal(SVD.matchRule('notaparat.com', rules), 'proxy');
  assert.equal(SVD.matchRule('youtube.com', rules), 'proxy');
  assert.equal(SVD.matchRule('x.foo.ir', [{ domain: '*.ir', route: 'direct' }, { domain: 'foo.ir', route: 'proxy' }]), 'proxy');
});

test('resolveProxy: every mode', () => {
  const yt = 'https://www.youtube.com/watch?v=a';
  assert.equal(SVD.resolveProxy(yt, settings({ proxyOn: false }), null), '');
  assert.equal(SVD.resolveProxy('https://www.aparat.com/v/x', settings({ proxyMode: 'manual' }), null), '');
  assert.equal(SVD.resolveProxy(yt, settings({ proxyMode: 'manual' }), null), 'socks5h://127.0.0.1:10808');
  assert.equal(SVD.resolveProxy(yt, settings({ proxyMode: 'manual', proxyScheme: 'http', proxyPort: '10809' }), null), 'http://127.0.0.1:10809');
  assert.equal(SVD.resolveProxy(yt, settings({ proxyMode: 'manual', proxyPort: '99999' }), null).error, 'badProxy');
  const fixed = { mode: 'fixed_servers', rules: { singleProxy: { scheme: 'socks5', host: '127.0.0.1', port: 2080 } } };
  assert.equal(SVD.resolveProxy(yt, settings(), fixed), 'socks5h://127.0.0.1:2080');
  assert.equal(SVD.resolveProxy(yt, settings(), { mode: 'system' }), null);
  assert.equal(SVD.resolveProxy(yt, settings(), { mode: 'direct' }), null);
  assert.equal(SVD.resolveProxy(yt, settings(), { mode: 'pac_script' }).error, 'needsManual');
  // Firefox's shape.
  assert.equal(SVD.resolveProxy(yt, settings(), { proxyType: 'manual', socks: '127.0.0.1:2080', socksVersion: 5, http: '', ssl: '' }), 'socks5h://127.0.0.1:2080');
  assert.equal(SVD.resolveProxy(yt, settings(), { proxyType: 'manual', socks: '127.0.0.1:1080', socksVersion: 4 }), 'socks4://127.0.0.1:1080');
  assert.equal(SVD.resolveProxy(yt, settings(), { proxyType: 'manual', http: '127.0.0.1:8080', socks: '127.0.0.1:2080' }), 'http://127.0.0.1:8080');
  assert.equal(SVD.resolveProxy(yt, settings(), { proxyType: 'manual', ssl: 'http://127.0.0.1:8443' }), 'http://127.0.0.1:8443');
  assert.equal(SVD.resolveProxy(yt, settings(), { proxyType: 'manual' }), null);
  assert.equal(SVD.resolveProxy(yt, settings(), { proxyType: 'system' }), null);
  assert.equal(SVD.resolveProxy(yt, settings(), { proxyType: 'none' }), null);
  assert.equal(SVD.resolveProxy(yt, settings(), { proxyType: 'autoConfig' }).error, 'needsManual');
  assert.equal(SVD.resolveProxy('https://www.aparat.com/v/x', settings(), { proxyType: 'manual', socks: '127.0.0.1:2080' }), '');
});

test('validators', () => {
  for (const p of ['1', '10808', '65535']) assert.ok(SVD.validatePort(p), p);
  for (const p of ['0', '65536', 'abc', '', '10808;calc']) assert.ok(!SVD.validatePort(p), p);
  for (const d of ['example.com', '*.ir', 'a.b.co']) assert.ok(SVD.validateDomain(d), d);
  for (const d of ['nodot', 'a b.com', '', 'http://x.com']) assert.ok(!SVD.validateDomain(d), d);
  assert.ok(!SVD.validateHost('127.0.0.1 --exec calc'));
});

test('describeRoute', () => {
  assert.deepEqual(SVD.describeRoute(''), { kind: 'direct', address: '' });
  assert.deepEqual(SVD.describeRoute(null), { kind: 'system', address: '' });
  assert.deepEqual(SVD.describeRoute('socks5h://127.0.0.1:10808'), { kind: 'proxy', address: '127.0.0.1:10808' });
});

// Minimal stand-in for a <video> inside a post.
const videoIn = (selector, links, attrs = {}) => ({
  closest: (s) => (s.split(',').some((x) => x.trim() === selector) ? {
    querySelectorAll: () => links.map((h) => new URL(h)),
    getAttribute: (k) => attrs[k] ?? null,
  } : null),
});
const none = { closest: () => null };

test('sites: page urls', () => {
  const url = (id, u, v = none) => SVD.SITES.find((s) => s.id === id).findVideoUrl(v, loc(u));
  assert.equal(url('youtube', 'https://www.youtube.com/watch?v=abc&list=PL1&t=4'), 'https://www.youtube.com/watch?v=abc');
  assert.equal(url('youtube', 'https://www.youtube.com/shorts/xyz'), 'https://www.youtube.com/shorts/xyz');
  assert.equal(url('youtube', 'https://www.youtube.com/'), null);
  assert.equal(url('instagram', 'https://www.instagram.com/reel/AB_c-1/?igsh=1'), 'https://www.instagram.com/reel/AB_c-1/');
  assert.equal(url('instagram', 'https://www.instagram.com/someone/reel/AB/'), 'https://www.instagram.com/reel/AB/');
  assert.equal(url('instagram', 'https://www.instagram.com/p/AB/'), 'https://www.instagram.com/p/AB/');
  assert.equal(url('tiktok', 'https://www.tiktok.com/@a/video/123?lang=en'), 'https://www.tiktok.com/@a/video/123');
  assert.equal(url('twitter', 'https://x.com/a/status/99/photo/1'), 'https://x.com/a/status/99');
  assert.equal(url('twitch', 'https://www.twitch.tv/somechannel'), 'https://www.twitch.tv/somechannel');
  assert.equal(url('twitch', 'https://www.twitch.tv/directory/all'), null);
  assert.equal(url('aparat', 'https://www.aparat.com/v/psn5l31'), 'https://www.aparat.com/v/psn5l31');
  assert.equal(url('aparat', 'https://www.aparat.com/home'), null);
  assert.equal(url('reddit', 'https://www.reddit.com/r/a/comments/b/c/'), 'https://www.reddit.com/r/a/comments/b/c/');
});

test('sites: the playlist an address belongs to', () => {
  const list = 'https://www.youtube.com/playlist?list=PLab_-1';
  assert.equal(SVD.playlistUrl(list), list);
  assert.equal(SVD.playlistUrl('https://www.youtube.com/watch?v=x&list=PLab_-1&index=2'), list);
  assert.equal(SVD.playlistUrl('https://m.youtube.com/watch?v=x&list=PLab_-1'), list);
  for (const none of ['https://www.youtube.com/watch?v=x', 'https://www.youtube.com/watch?v=x&list=RDx', 'https://www.aparat.com/v/x?list=PLab', 'https://notyoutube.com/playlist?list=PLab',
    'https://www.youtube.com/playlist?list=a%20b']) assert.equal(SVD.playlistUrl(none), null, none);
});

test('sites: feeds use the link around the video', () => {
  const url = (id, u, v) => SVD.SITES.find((s) => s.id === id).findVideoUrl(v, loc(u));
  assert.equal(url('instagram', 'https://www.instagram.com/', videoIn('article', ['https://www.instagram.com/someone/', 'https://www.instagram.com/reel/XY/'])), 'https://www.instagram.com/reel/XY/');
  assert.equal(url('instagram', 'https://www.instagram.com/', none), null);
  assert.equal(url('twitter', 'https://x.com/home', videoIn('article', ['https://x.com/a/status/55'])), 'https://x.com/a/status/55');
  assert.equal(url('reddit', 'https://www.reddit.com/', videoIn('shreddit-post', [], { permalink: '/r/a/comments/b/' })), 'https://www.reddit.com/r/a/comments/b/');
  // A hover preview in the "more like this" grid of a pin page is its own pin, not the page's.
  assert.equal(url('pinterest', 'https://www.pinterest.com/pin/111/', videoIn('[data-grid-item]', ['https://www.pinterest.com/pin/222/'])), 'https://www.pinterest.com/pin/222/');
  assert.equal(url('pinterest', 'https://www.pinterest.com/pin/111/?mt=1', videoIn('[data-grid-item]', [])), 'https://www.pinterest.com/pin/111/');
  assert.equal(url('pinterest', 'https://www.pinterest.com/', none), null);
  // A country domain gives the same pin on pinterest.com, which yt-dlp surely knows.
  assert.equal(url('pinterest', 'https://www.pinterest.de/pin/333/', none), 'https://www.pinterest.com/pin/333/');
  assert.equal(SVD.siteForHost('www.pinterest.co.uk').id, 'pinterest');
  assert.ok(SVD.SITES.find((s) => s.id === 'pinterest').anchor, 'button stays after the video ends');
});

test('sites: every Pinterest domain gets the content script', () => {
  const manifest = JSON.parse(readFileSync(new URL('../../extension/manifest.json', import.meta.url), 'utf8'));
  const matches = manifest.content_scripts[0].matches;
  for (const d of SVD.PINTEREST_DOMAINS) assert.ok(matches.includes(`*://*.${d}/*`), d);
});

test('sites: tiktok feed uses the id in the player wrapper', () => {
  const tiktok = SVD.SITES.find((s) => s.id === 'tiktok');
  const inPlayer = { closest: (s) => (s === '[id^="xgwrapper-"]' ? { id: 'xgwrapper-0-7701697613590072597' } : null) };
  assert.equal(tiktok.findVideoUrl(inPlayer, loc('https://www.tiktok.com/foryou')), 'https://www.tiktok.com/@/video/7701697613590072597');
  assert.equal(tiktok.findVideoUrl(none, loc('https://www.tiktok.com/foryou')), null);
});

test('sites: dailymotion has a player anchor, because its video is not in the page', () => {
  assert.equal(SVD.SITES.find((s) => s.id === 'dailymotion').anchor, '#player-wrapper');
});

test('siteForHost', () => {
  assert.equal(SVD.siteForHost('m.youtube.com').id, 'youtube');
  assert.equal(SVD.siteForHost('www.aparat.com').id, 'aparat');
  assert.equal(SVD.siteForHost('notyoutube.com'), null);
});

test('format: sizes, percent, duration in both languages', () => {
  assert.equal(SVD.formatSize(327155712, 'en'), '312 MB');
  assert.equal(SVD.formatSize(327155712, 'fa'), '۳۱۲ مگابایت');
  assert.equal(SVD.formatSize(1610612736, 'en'), '1.5 GB');
  assert.equal(SVD.formatSize(1610612736, 'fa'), '۱٫۵ گیگابایت');
  assert.equal(SVD.formatSize(null, 'fa'), '؟');
  assert.equal(SVD.formatPct(14, 'fa'), '۱۴٪');
  assert.equal(SVD.formatPct(14, 'en'), '14%');
  assert.equal(SVD.formatDuration(768, 'en'), '12:48');
  assert.equal(SVD.formatDuration(3725, 'en'), '1:02:05');
  assert.equal(SVD.formatDuration(768, 'fa'), '۱۲:۴۸');
  assert.equal(SVD.formatDuration(undefined, 'en'), '');
});

test('filters', () => {
  const rows = [{ ext: 'MP4', kind: 'video' }, { ext: 'MKV', kind: 'video' }, { ext: 'MP3', kind: 'audio' }];
  assert.deepEqual(SVD.groupFilters(rows), ['all', 'MP4', 'MKV', 'audio']);
  assert.deepEqual(SVD.groupFilters(rows.slice(0, 1)), ['all', 'MP4']);
  assert.equal(SVD.filterRows(rows, 'audio').length, 1);
  assert.equal(SVD.filterRows(rows, 'MKV')[0].ext, 'MKV');
  assert.equal(SVD.filterRows(rows, 'all').length, 3);
});

test('i18n: both languages have the same keys', () => {
  assert.deepEqual(Object.keys(SVD.STRINGS.fa).sort(), Object.keys(SVD.STRINGS.en).sort());
  assert.equal(SVD.resolveLang('auto', 'fa-IR'), 'fa');
  assert.equal(SVD.resolveLang('auto', 'de'), 'en');
  assert.equal(SVD.resolveLang('en', 'fa'), 'en');
});
