// The on-video button. It lives in its own shadow root outside the player, because these sites rebuild
// their player DOM constantly and their CSS must not reach it.
(() => {
  const SVD = globalThis.SVD;
  if (window.__svdLoaded) return;
  window.__svdLoaded = true;
  const site = SVD.siteForHost(location.hostname);
  if (!site) return;
  // Left behind by the previous copy when the extension was reloaded.
  document.getElementById('svd-overlay')?.remove();

  const MIN_W = 200;
  const MIN_H = 120;
  const CSS = `
    :host{all:initial}
    .wrap{position:fixed;inset:0 auto auto 0;width:0;height:0;z-index:2147483647}
    .pill{position:fixed;display:inline-flex;align-items:stretch;background:#f4f7f6;color:#d9480f;border:1px solid #9fb2ad;border-radius:999px;box-shadow:0 2px 8px rgba(0,0,0,.35);font:700 14px/1.6 Vazirmatn,"Segoe UI",Tahoma,Arial,sans-serif;white-space:nowrap;overflow:hidden}
    .pill button{background:none;border:0;color:inherit;font:inherit;cursor:pointer}
    .go{display:inline-flex;align-items:center;gap:8px;padding:3px 12px}
    .go i{width:0;height:0;border-block:6px solid transparent;border-left:10px solid #2f9e44}
    .hide{padding:0 9px;color:#536661;border-inline-start:1px solid #cfd9d6;font-weight:400;font-size:15px}
    .pill button:hover{background:#e4ebe8}
    :focus-visible{outline:2px solid #0a7560;outline-offset:-2px}
    .panel{position:fixed;width:min(430px,calc(100vw - 20px));overflow:auto;border-radius:9px;box-shadow:0 12px 34px rgba(0,0,0,.45)}
    .panel .svd{padding:14px}
    [hidden]{display:none!important}
  ` + SVD.PANEL_CSS;

  // Read only when the button is first drawn. A page that refuses it leaves the system font.
  for (const [file, weight] of [['Regular', '400 500'], ['Bold', '600 700']]) {
    document.fonts.add(new FontFace('Vazirmatn', `url(${chrome.runtime.getURL(`ui/fonts/Vazirmatn-${file}.ttf`)})`, { weight }));
  }

  const host = document.createElement('div');
  host.id = 'svd-overlay';
  // Closed, so the page cannot click the panel or read the saved file's path. Test pages open it; `=== true`
  // because a page element named SVD can stand in for the object, but never as the value true.
  const shadow = host.attachShadow({ mode: SVD.openShadowForTests === true ? 'open' : 'closed' });
  const make = (tag, className, parent) => {
    const n = document.createElement(tag);
    if (className) n.className = className;
    parent.append(n);
    return n;
  };
  make('style', '', shadow).textContent = CSS;
  const wrap = make('div', 'wrap', shadow);
  const pill = make('div', 'pill', wrap);
  pill.hidden = true;
  const goBtn = make('button', 'go', pill);
  goBtn.type = 'button';
  make('i', '', goBtn).setAttribute('aria-hidden', 'true');
  const label = make('span', '', goBtn);
  const hideBtn = make('button', 'hide', pill);
  hideBtn.type = 'button';
  hideBtn.textContent = '×';
  const panelEl = make('div', 'panel', wrap);
  panelEl.hidden = true;

  let lang = 'en';
  let target = null;
  let targetUrl = null;
  let panel = null;
  let dismissedUrl = null;
  let collapsed = false; // the panel still runs, folded into the button
  let lastView = null;
  let doneTimer = null;

  function setLang(next) {
    lang = next;
    pill.dir = lang === 'fa' ? 'rtl' : 'ltr';
    label.textContent = SVD.t(lang, 'download');
    hideBtn.title = SVD.t(lang, 'dismiss');
    hideBtn.setAttribute('aria-label', SVD.t(lang, 'dismiss'));
    if (panel) panel.setLang(lang);
  }
  const readLang = (s) => SVD.resolveLang(s && s.lang, chrome.i18n.getUILanguage());
  chrome.storage.local.get('settings').then((r) => setLang(readLang(r.settings))).catch(() => setLang('en'));
  chrome.storage.onChanged.addListener((changes) => { if (changes.settings) setLang(readLang(changes.settings.newValue)); });

  function visibleArea(rect) {
    const w = Math.min(rect.right, innerWidth) - Math.max(rect.left, 0);
    const h = Math.min(rect.bottom, innerHeight) - Math.max(rect.top, 0);
    return w > 0 && h > 0 ? w * h : 0;
  }

  // shreddit-player keeps its video inside a closed shadow root, so the element itself is the anchor.
  function pickTarget() {
    let best = null;
    let bestArea = 0;
    for (const v of document.querySelectorAll(`video, shreddit-player, shreddit-player-2${site.anchor ? `, ${site.anchor}` : ''}`)) {
      if (v.tagName === 'VIDEO' && v.parentElement && v.parentElement.closest('shreddit-player, shreddit-player-2')) continue;
      const r = v.getBoundingClientRect();
      if (r.width < MIN_W || r.height < MIN_H) continue;
      const area = visibleArea(r);
      if (area > bestArea) { best = v; bestArea = area; }
    }
    // Stay on the current video unless another is clearly bigger, so the button does not flicker while scrolling.
    if (target && target.isConnected && best && best !== target && bestArea < 1.3 * visibleArea(target.getBoundingClientRect())) return target;
    return best;
  }

  // While a download runs, the button itself shows how far it got, so the panel can get out of the way.
  function showOnPill(s) {
    const busy = s && (s.view === 'running' || s.view === 'paused' || (s.view === 'done' && collapsed));
    if (!busy) { label.textContent = SVD.t(lang, 'download'); pill.style.backgroundImage = ''; return; }
    const pct = s.view === 'done' ? 100 : Math.max(0, Math.min(100, s.pct || 0));
    if (s.view === 'done') label.textContent = `${SVD.t(lang, 'saved')} ✓`;
    else if (s.view === 'paused') label.textContent = `${SVD.t(lang, 'paused')} · ${SVD.formatPct(pct, lang)}`;
    else if (s.item) label.textContent = `${SVD.t(lang, 'downloading')} ${SVD.digits(s.item, lang)} ${SVD.t(lang, 'of')} ${SVD.digits(s.count, lang)}`;
    else label.textContent = s.live ? SVD.t(lang, 'recording') : `${SVD.t(lang, 'downloading')} ${SVD.formatPct(pct, lang)}`;
    pill.style.backgroundImage = s.live ? '' : `linear-gradient(to ${lang === 'fa' ? 'left' : 'right'}, #c9ece2 ${pct}%, transparent ${pct}%)`;
  }

  function collapse() {
    collapsed = true;
    panelEl.hidden = true;
    goBtn.setAttribute('aria-expanded', 'false');
  }

  function expand() {
    collapsed = false;
    clearTimeout(doneTimer);
    panelEl.hidden = false;
    goBtn.setAttribute('aria-expanded', 'true');
    placeOverlay();
  }

  function onPanelState(s) {
    // Picking a quality folds the panel into the button; the download goes on.
    if (s.view === 'running' && (lastView === 'list' || lastView === 'playlist')) collapse();
    lastView = s.view;
    clearTimeout(doneTimer);
    // An error, a stopped playlist, or anything saved incompletely needs reading, so the panel opens for it.
    if (collapsed && (s.view === 'error' || (s.view === 'paused' && s.code) || (s.view === 'done' && s.subFailed))) expand();
    if (collapsed && s.view === 'cancelled') { closePanel(); return; }
    if (collapsed && s.view === 'done') doneTimer = setTimeout(() => { if (collapsed) closePanel(); }, 6000);
    showOnPill(s);
  }

  function closePanel() {
    if (panel) panel.destroy();
    panel = null;
    collapsed = false;
    lastView = null;
    clearTimeout(doneTimer);
    panelEl.hidden = true;
    goBtn.setAttribute('aria-expanded', 'false');
    showOnPill(null);
  }

  function openPanel() {
    if (!targetUrl) return;
    closePanel();
    panelEl.hidden = false;
    goBtn.setAttribute('aria-expanded', 'true');
    panel = SVD.createPanel(panelEl, { url: targetUrl, playlistUrl: SVD.playlistUrl(location.href), lang, onClose: closePanel, onMinimize: collapse, onState: onPanelState });
    placeOverlay();
  }

  let refreshTimer = null;
  function refresh() {
    // After an extension reload this copy is orphaned and must not fight the new one.
    if (!chrome.runtime?.id) { clearInterval(refreshTimer); host.remove(); return; }
    if (!host.isConnected) (document.fullscreenElement || document.documentElement).append(host);
    if (panel) return; // the open panel stays on the video it was opened for
    target = pickTarget();
    targetUrl = target ? site.findVideoUrl(target, location) : null;
    pill.hidden = !targetUrl || targetUrl === dismissedUrl;
    placeOverlay();
  }

  function placeOverlay() {
    if (!target || pill.hidden) return;
    // Sites swap the video element while loading; follow the new one, or stay put rather than jump to 0,0.
    if (!target.isConnected || !target.getBoundingClientRect().width) {
      const next = pickTarget();
      if (!next || !next.getBoundingClientRect().width) return;
      target = next;
    }
    const r = target.getBoundingClientRect();
    const pw = pill.offsetWidth;
    const ph = pill.offsetHeight;
    const x = Math.max(6, Math.min(r.right - pw - 10, innerWidth - pw - 6));
    const y = Math.max(6, Math.min(Math.max(r.top, 0) + 10, innerHeight - ph - 6));
    pill.style.left = `${x}px`;
    pill.style.top = `${y}px`;
    if (panel) {
      const w = panelEl.offsetWidth;
      const py = y + ph + 8;
      panelEl.style.left = `${Math.max(10, Math.min(x + pw - w, innerWidth - w - 10))}px`;
      panelEl.style.top = `${py}px`;
      panelEl.style.maxHeight = `${Math.max(160, innerHeight - py - 10)}px`;
    }
  }

  goBtn.addEventListener('click', () => {
    if (!panel) openPanel();
    else if (collapsed) expand();
    else if (panel.busy()) collapse();
    else closePanel();
  });
  // Away from the panel: a format list closes, a running download folds into the button.
  const dismiss = () => { if (panel && !collapsed) (panel.busy() ? collapse() : closePanel()); };
  hideBtn.addEventListener('click', () => { dismissedUrl = targetUrl; closePanel(); refresh(); });

  // Without this, a click on the button also pauses the player underneath in fullscreen.
  for (const type of ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'dblclick', 'keydown', 'keyup', 'keypress']) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }
  document.addEventListener('mousedown', (e) => { if (!e.composedPath().includes(host)) dismiss(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') dismiss(); }, true);

  // A video that is itself fullscreen hides everything else, so only a fullscreen container can show the button.
  document.addEventListener('fullscreenchange', () => {
    const fs = document.fullscreenElement;
    (fs && fs.tagName !== 'VIDEO' ? fs : document.documentElement).append(host);
    refresh();
  });

  document.documentElement.append(host);
  setLang(lang);
  refreshTimer = setInterval(refresh, 500);
  // For the popup's details line, so a missing button can be diagnosed from a screenshot.
  chrome.runtime.onMessage.addListener((msg, _sender, respond) => {
    if (msg && msg.svd !== 'status') return;
    const videos = [...document.querySelectorAll('video')];
    const r = target && target.getBoundingClientRect();
    respond({
      site: site.id,
      attached: host.isConnected,
      videos: videos.length,
      big: videos.filter((v) => { const b = v.getBoundingClientRect(); return b.width >= MIN_W && b.height >= MIN_H; }).length,
      target: r ? `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}` : null,
      url: targetUrl,
      pill: !pill.hidden,
      pillAt: pill.hidden ? null : pill.style.left + ' ' + pill.style.top,
      topLayer: !!document.querySelector('dialog:modal, :popover-open'),
      dismissed: dismissedUrl !== null,
    });
  });
  // Capture phase: many of these sites scroll an inner container, not the window.
  addEventListener('scroll', placeOverlay, { capture: true, passive: true });
  addEventListener('resize', placeOverlay, { passive: true });
  const follow = () => { placeOverlay(); requestAnimationFrame(follow); };
  requestAnimationFrame(follow);
  refresh();
})();
