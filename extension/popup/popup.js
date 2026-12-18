// Toolbar icon: the same panel for the current tab, for any site yt-dlp knows.
(async () => {
  const SVD = globalThis.SVD;
  const { settings } = await chrome.storage.local.get('settings');
  const lang = SVD.resolveLang(settings && settings.lang, chrome.i18n.getUILanguage());
  document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr';
  const style = document.createElement('style');
  style.textContent = SVD.PANEL_CSS;
  document.head.append(style);

  const settingsBtn = document.getElementById('settings');
  settingsBtn.textContent = SVD.t(lang, 'settings');
  settingsBtn.onclick = () => chrome.runtime.openOptionsPage();

  // Every download, also those started on tabs that are closed now.
  const dl = chrome.runtime.connect({ name: 'svd' });
  let seq = 0;
  const sendDl = (m) => dl.postMessage({ id: `popup${seq++}`, ...m });
  dl.onMessage.addListener((m) => { if (m.type === 'downloads') SVD.renderDownloads(document.getElementById('downloads'), m.list || [], lang, sendDl); });
  sendDl({ cmd: 'watch' });

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab && tab.url;
  if (!url || !/^https?:/.test(url)) {
    const msg = document.getElementById('msg');
    msg.hidden = false;
    msg.textContent = SVD.t(lang, 'popupNoPage');
    return;
  }
  chrome.tabs.sendMessage(tab.id, { svd: 'status' }).then(
    (s) => showDetails(JSON.stringify(s)),
    () => showDetails('no button script in this tab'),
  );
  function showDetails(text) {
    const d = document.getElementById('details');
    d.hidden = false;
    d.querySelector('summary').textContent = SVD.t(lang, 'details');
    d.querySelector('code').textContent = text;
  }
  const origin = `${new URL(url).origin}/*`;
  const playlistUrl = SVD.playlistUrl(url);
  SVD.createPanel(document.getElementById('root'), {
    // A playlist page has no video of its own, so the panel opens on the playlist itself.
    url: playlistUrl && new URL(url).pathname === '/playlist' ? playlistUrl : url,
    playlistUrl,
    lang,
    join: false,
    // Sites outside the button list are only reachable for cookies after this one-time prompt.
    requestAccess: () => chrome.permissions.request({ origins: [origin] }),
  });
})();
