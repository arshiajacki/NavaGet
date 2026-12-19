// Writes extension/manifest.json with a stable "key" so the extension ID is the same on every machine.
// Run once; re-running keeps the existing key. Prints the ID, which setup puts in the host's allowed_origins.
import { createHash, generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = join(root, 'extension', 'manifest.json');
const sitePatterns = ['youtube.com', 'instagram.com', 'tiktok.com', 'facebook.com', 'fb.watch', 'x.com', 'twitter.com', 'reddit.com', 'twitch.tv', 'kick.com', 'vimeo.com', 'dailymotion.com', 'aparat.com',
  // Same list as SVD.PINTEREST_DOMAINS in extension/lib/sites.js.
  'pinterest.com', 'pinterest.de', 'pinterest.nl', 'pinterest.co.uk', 'pinterest.fr', 'pinterest.ca', 'pinterest.se', 'pinterest.ch',
  'pinterest.at', 'pinterest.dk', 'pinterest.es', 'pinterest.it', 'pinterest.pt', 'pinterest.ie', 'pinterest.com.au', 'pinterest.nz',
  'pinterest.jp', 'pinterest.co.kr', 'pinterest.com.mx', 'pinterest.ru']
  .map((d) => `*://*.${d}/*`);

let key;
if (existsSync(manifestPath)) key = JSON.parse(readFileSync(manifestPath, 'utf8')).key;
if (!key) {
  const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  key = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
}

const manifest = {
  manifest_version: 3,
  name: 'NavaGet',
  version: '1.5.2',
  description: 'دانلود ویدیو از سایت‌های معروف با انتخاب کیفیت و فرمت. Download videos with your choice of quality and format.',
  key,
  minimum_chrome_version: '120',
  icons: { 16: 'icons/icon16.png', 32: 'icons/icon32.png', 48: 'icons/icon48.png', 128: 'icons/icon128.png' },
  action: { default_popup: 'popup/popup.html', default_icon: { 16: 'icons/icon16.png', 32: 'icons/icon32.png' } },
  options_page: 'options/options.html',
  background: { service_worker: 'background.js' },
  permissions: ['nativeMessaging', 'cookies', 'proxy', 'storage', 'activeTab', 'notifications', 'scripting'],
  host_permissions: sitePatterns,
  optional_host_permissions: ['*://*/*'],
  content_scripts: [{
    matches: sitePatterns,
    js: ['lib/sites.js', 'lib/format.js', 'lib/i18n.js', 'ui/panel.js', 'content.js'],
    run_at: 'document_idle',
  }],
  web_accessible_resources: [{ resources: ['ui/fonts/*.ttf'], matches: sitePatterns }],
};
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

// Same code, different manifest: Firefox has no "key" and runs background scripts instead of a service worker.
const FIREFOX_ID = 'navaget@navaget.local';
const { key: _key, minimum_chrome_version: _min, options_page, background: _background, ...shared } = manifest;
const firefox = {
  ...shared,
  background: { scripts: ['lib/sites.js', 'lib/routing.js', 'lib/i18n.js', 'background.js'] },
  options_ui: { page: options_page, open_in_tab: true },
  browser_specific_settings: { gecko: { id: FIREFOX_ID, strict_min_version: '140.0', data_collection_permissions: { required: ['none'] } } },
};
mkdirSync(join(root, 'firefox'), { recursive: true });
writeFileSync(join(root, 'firefox', 'manifest.json'), `${JSON.stringify(firefox, null, 2)}\n`);
writeFileSync(join(root, 'setup', 'firefox-id.txt'), FIREFOX_ID);

const digest = createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex').slice(0, 32);
const id = [...digest].map((c) => String.fromCharCode('a'.charCodeAt(0) + parseInt(c, 16))).join('');
writeFileSync(join(root, 'setup', 'extension-id.txt'), id);
console.log(id);
