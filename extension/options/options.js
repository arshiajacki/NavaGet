(async () => {
  const SVD = globalThis.SVD;
  const $ = (id) => document.getElementById(id);
  const stored = (await chrome.storage.local.get('settings')).settings || {};
  const s = { ...SVD.DEFAULT_SETTINGS, ...stored };
  let lang = SVD.resolveLang(s.lang, chrome.i18n.getUILanguage());
  const t = (k) => SVD.t(lang, k);

  let port = null;
  const pending = new Map();
  function call(msg) {
    if (!port) {
      port = chrome.runtime.connect({ name: 'svd' });
      port.onMessage.addListener((m) => { const cb = pending.get(m.id); if (cb) { pending.delete(m.id); cb(m); } });
      port.onDisconnect.addListener(() => {
        port = null;
        for (const [id, cb] of pending) { pending.delete(id); cb({ id, type: 'error', code: 'nohost' }); }
      });
    }
    const id = `o${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
    return new Promise((resolve) => { pending.set(id, resolve); port.postMessage({ ...msg, id }); });
  }

  let statusTimer = null;
  async function save() {
    await chrome.storage.local.set({ settings: s });
    $('status').textContent = t('savedSettings');
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => { $('status').textContent = ''; }, 1500);
  }

  function renderRules() {
    const box = $('rules');
    box.textContent = '';
    s.rules.forEach((rule, i) => {
      const row = document.createElement('div');
      row.className = 'rule';
      const code = document.createElement('code');
      code.textContent = rule.domain;
      const sel = document.createElement('select');
      sel.setAttribute('aria-label', rule.domain);
      for (const [v, k] of [['proxy', 'routeProxy'], ['direct', 'routeDirect']]) {
        const o = new Option(t(k), v);
        o.selected = rule.route === v;
        sel.add(o);
      }
      sel.onchange = () => { rule.route = sel.value; save(); };
      const del = document.createElement('button');
      del.type = 'button';
      del.textContent = t('remove');
      del.onclick = () => { s.rules.splice(i, 1); renderRules(); save(); };
      row.append(code, sel, del);
      box.append(row);
    });
  }

  function refresh() {
    document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-t]').forEach((n) => { n.textContent = t(n.dataset.t); });
    $('proxyNote').textContent = t(s.proxyOn ? 'proxyOnNote' : 'proxyOffNote');
    $('proxyBody').classList.toggle('dim', !s.proxyOn);
    $('manual').hidden = s.proxyMode !== 'manual';
    $('manual').style.display = s.proxyMode === 'manual' ? '' : 'none';
    $('autoNote').hidden = s.proxyMode !== 'auto';
    $('proxyPort').setAttribute('aria-invalid', String(!SVD.validatePort(s.proxyPort)));
    renderRules();
  }

  $('lang').value = s.lang;
  $('outDir').value = s.outDir;
  $('proxyOn').checked = s.proxyOn;
  document.querySelector(`input[name=proxyMode][value=${s.proxyMode}]`).checked = true;
  $('proxyScheme').value = s.proxyScheme;
  $('proxyHost').value = s.proxyHost;
  $('proxyPort').value = s.proxyPort;

  $('lang').onchange = (e) => { s.lang = e.target.value; lang = SVD.resolveLang(s.lang, chrome.i18n.getUILanguage()); refresh(); save(); };
  $('outDir').onchange = (e) => { s.outDir = e.target.value.trim(); save(); };
  $('pickFolder').onclick = async () => {
    const r = await call({ cmd: 'pickFolder' });
    if (r.type === 'folder' && r.path) { s.outDir = r.path; $('outDir').value = r.path; save(); }
    else if (r.type === 'error') { $('status').textContent = t(`err_${r.code}`); }
  };
  $('proxyOn').onchange = (e) => { s.proxyOn = e.target.checked; refresh(); save(); };
  document.querySelectorAll('input[name=proxyMode]').forEach((r) => { r.onchange = (e) => { s.proxyMode = e.target.value; refresh(); save(); }; });
  $('proxyScheme').onchange = (e) => { s.proxyScheme = e.target.value; save(); };
  $('proxyHost').onchange = (e) => { s.proxyHost = e.target.value.trim(); save(); };
  $('proxyPort').oninput = (e) => { s.proxyPort = e.target.value.trim(); $('result').textContent = ''; refresh(); if (SVD.validatePort(s.proxyPort)) save(); };

  function setResult(cls, text) { $('result').className = cls; $('result').textContent = text; }

  $('test').onclick = async () => {
    if (!SVD.validatePort(s.proxyPort) || !SVD.validateHost(s.proxyHost)) { setResult('bad', t('badPort')); return; }
    setResult('', '…');
    const r = await call({ cmd: 'testProxy', proxy: `${s.proxyScheme}://${s.proxyHost}:${s.proxyPort}` });
    if (r.type === 'error') setResult('bad', t(`err_${r.code}`));
    else if (r.ok) setResult('ok', t('testOk'));
    else setResult('bad', t(r.scheme ? 'testNoSite' : 'testFail'));
  };

  $('find').onclick = async () => {
    const box = $('found');
    box.hidden = false;
    box.textContent = t('finding');
    const r = await call({ cmd: 'findPorts' });
    box.textContent = '';
    if (r.type === 'error') { box.textContent = t(`err_${r.code}`); return; }
    const ports = r.ports || [];
    if (!ports.length) { box.textContent = t('foundNone'); return; }
    const lbl = document.createElement('span');
    lbl.textContent = t('foundPick');
    box.append(lbl);
    for (const p of ports) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'port';
      b.textContent = `${p.port} ${p.scheme.toUpperCase()}`;
      b.onclick = () => {
        s.proxyPort = String(p.port); s.proxyScheme = p.scheme;
        $('proxyPort').value = s.proxyPort; $('proxyScheme').value = s.proxyScheme;
        setResult('', ''); refresh(); save();
      };
      box.append(b);
    }
  };

  $('addRule').onsubmit = (e) => {
    e.preventDefault();
    const v = $('ruleInput').value.trim().toLowerCase();
    const ok = SVD.validateDomain(v);
    $('ruleErr').hidden = ok;
    if (!ok) return;
    if (!s.rules.some((r) => r.domain === v)) s.rules.push({ domain: v, route: v.endsWith('.ir') ? 'direct' : 'proxy' });
    $('ruleInput').value = '';
    renderRules();
    save();
  };

  refresh();
})();
