// Renders the README images into docs/images with headless Chrome: the real panel code on tools/showcase pages.
// Run from the chrome-extension folder:  node tools/make-screenshots.mjs
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { tmpdir } from 'node:os';

const root = join(import.meta.dirname, '..');
const out = join(root, 'docs', 'images');
const chrome = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
].find(existsSync);
if (!chrome) throw new Error('Google Chrome not found');

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.ttf': 'font/ttf' };
const server = createServer((req, res) => {
  const file = normalize(join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!file.startsWith(root) || !existsSync(file)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

// [file, page, width, height]
const shots = [
  ['panel-en.png', 'tools/showcase/showcase.html?lang=en&state=list', 1280, 720],
  ['panel-fa.png', 'tools/showcase/showcase.html?lang=fa&state=list', 1280, 720],
  ['progress-en.png', 'tools/showcase/showcase.html?lang=en&state=progress&frame=player', 760, 428],
  ['progress-fa.png', 'tools/showcase/showcase.html?lang=fa&state=progress&frame=player', 760, 428],
  ['banner.png', 'tools/showcase/banner.html', 1280, 640],
];
mkdirSync(out, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), 'navaget-shots-'));
try {
  for (const [file, page, w, h] of shots) {
    // Async on purpose: a blocking call would stop this process's own server from answering Chrome.
    await promisify(execFile)(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${profile}`,
      `--window-size=${w},${h}`, '--force-device-scale-factor=2', '--virtual-time-budget=5000', `--screenshot=${join(out, file)}`, `${base}/${page}`],
    { timeout: 60000 });
    console.log('wrote', file);
  }
} finally {
  server.close();
  rmSync(profile, { recursive: true, force: true });
}
