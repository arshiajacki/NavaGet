// The format list and download progress, used by both the on-video button and the toolbar popup.
(() => {
  const SVD = (globalThis.SVD = globalThis.SVD || {});

  SVD.PANEL_CSS = `
  .svd{--bg:#fff;--fg:#12211e;--muted:#536661;--line:#ccd8d4;--sunk:#e4ebe8;--accent:#0a7560;--accent-fg:#fff;--soft:#d9efe9;--bad:#ad2f25;--warn:#8f5400;
    color-scheme:light dark;background:var(--bg);color:var(--fg);font:14.5px/1.6 Vazirmatn,"Segoe UI",Tahoma,Arial,sans-serif;display:grid;gap:10px;box-sizing:border-box;min-width:0}
  @media (prefers-color-scheme:dark){.svd{--bg:#16211f;--fg:#e7f0ee;--muted:#9fb2ad;--line:#2d3d39;--sunk:#1e2b28;--accent:#42cfae;--accent-fg:#06211b;--soft:#163a32;--bad:#ff8a7e;--warn:#f0ad45}}
  .svd *{box-sizing:border-box}
  .svd button{font:inherit;color:inherit;cursor:pointer}
  .svd :focus-visible{outline:2px solid var(--accent);outline-offset:1px}
  .svd-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
  .svd-head .svd-line{flex:none;flex-wrap:nowrap}
  .svd-title{min-width:0;font-weight:700;font-size:14.5px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow-wrap:anywhere}
  .svd-muted{color:var(--muted);font-size:13px}
  .svd-x{background:none;border:0;font-size:18px;line-height:1;padding:0 2px;color:var(--muted)}
  .svd-filters{display:flex;flex-wrap:wrap;gap:4px}
  .svd-filters button{background:var(--sunk);border:1px solid var(--line);border-radius:999px;padding:0 12px;font-size:13px;line-height:1.8}
  .svd-filters button[aria-pressed="true"]{background:var(--accent);border-color:var(--accent);color:var(--accent-fg)}
  .svd-list{display:grid;gap:2px;max-height:280px;overflow-y:auto}
  .svd-row{display:grid;grid-template-columns:52px 50px minmax(0,1fr) auto;gap:8px;align-items:baseline;width:100%;text-align:start;background:none;border:0;border-radius:6px;padding:5px 8px}
  .svd-row:hover{background:var(--soft)}
  .svd-q{font-weight:700;unicode-bidi:isolate}
  .svd-ext{font-size:11.5px;font-weight:700;background:var(--sunk);border-radius:4px;padding:0 6px;justify-self:start}
  .svd-size{white-space:nowrap}
  .svd-route{display:flex;flex-wrap:wrap;gap:2px 8px;border-top:1px solid var(--line);padding-top:7px;font-size:12.5px;color:var(--muted)}
  .svd-mono{font-family:Consolas,monospace;direction:ltr;unicode-bidi:isolate}
  .svd-bar{height:8px;background:var(--sunk);border-radius:4px;overflow:hidden}
  .svd-bar span{display:block;height:100%;background:var(--accent);transition:width .25s linear}
  .svd-line{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}
  .svd-actions{display:flex;flex-wrap:wrap;gap:6px}
  .svd-btn{background:var(--bg);border:1px solid var(--line);border-radius:7px;padding:3px 12px}
  .svd-btn:hover{border-color:var(--accent)}
  .svd-ok{color:var(--accent);font-weight:600}.svd-err{color:var(--bad)}.svd-warn{color:var(--warn)}
  .svd-file{font-size:12.5px;color:var(--muted);overflow-wrap:anywhere}
  .svd-detail{font:12px/1.5 Consolas,monospace;color:var(--muted);direction:ltr;text-align:left;overflow-wrap:anywhere;margin:0}
  .svd-audio{display:flex;align-items:center;gap:8px}
  .svd-btn:disabled{opacity:.5;cursor:default}
  .svd-select{font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:7px;padding:2px 6px;max-width:100%}
  .svd .svd-go{background:var(--accent);border-color:var(--accent);color:var(--accent-fg);font-weight:700;padding:6px 14px}
  .svd-tabs{display:grid;grid-template-columns:1fr 1fr;gap:3px;background:var(--sunk);border-radius:8px;padding:3px}
  .svd .svd-tabs button{background:none;border:0;border-radius:6px;padding:1px 8px;font-size:13.5px;color:var(--muted)}
  .svd .svd-tabs button:hover{color:var(--fg)}
  .svd .svd-tabs button[aria-pressed="true"]{background:var(--bg);color:var(--fg);font-weight:700;box-shadow:0 1px 2px rgba(0,0,0,.18)}
  /* The switch takes its height from the list, so the panel stays as tall as without it. */
  .svd-tabs~.svd-list{max-height:238px}
  .svd-picks{padding-inline:8px}
  .svd-note{font-size:12.5px;line-height:1.5}
  .svd-pick{display:grid;grid-template-columns:auto auto minmax(0,1fr) auto;gap:8px;align-items:center;border-radius:6px;padding:4px 8px;cursor:pointer}
  .svd-pick:hover{background:var(--soft)}
  .svd-audio input,.svd-pick input{margin:0;accent-color:var(--accent)}
  .svd-pick .svd-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .svd-track{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:3px 8px;align-items:baseline;padding:5px 8px}
  .svd-track .svd-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .svd-track .svd-size{font-size:13px;color:var(--muted)}
  .svd-track .svd-bar{grid-column:1/-1;height:5px}
  .svd-now .svd-name{font-weight:700}
  .svd-now .svd-size,.svd-done .svd-size{color:var(--accent)}
  .svd-failed .svd-size{color:var(--bad)}
  .svd-queued{opacity:.75}
  .svd-item{display:grid;gap:4px;border-top:1px solid var(--line);padding-top:8px}
  @media (prefers-reduced-motion:reduce){.svd-bar span{transition:none}}
  `;

  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') node.className = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    for (const c of children) if (c !== null && c !== undefined) node.append(c);
    return node;
  }

  const newId = () => `p${Date.now().toString(36)}${Math.floor(Math.random() * 1e9).toString(36)}`;

  // options: { url, playlistUrl?, lang, onClose?, onMinimize?, onState?({ view, pct, live }), join?, requestAccess?() -> Promise<boolean>, connect?() -> port }
  SVD.createPanel = (root, options) => {
    const { url, playlistUrl, onClose, onMinimize, onState, requestAccess } = options;
    let lang = options.lang;
    const t = (k) => SVD.t(lang, k);
    const box = el('div', { class: 'svd' });
    root.append(box);
    const port = (options.connect || (() => chrome.runtime.connect({ name: 'svd' })))();
    const state = { view: 'loading', title: '', duration: null, live: false, rows: [], filter: 'all', route: null, pct: 0, speed: null, eta: null, bytes: 0, label: '', size: null, started: 0, file: null, code: null, detail: '', stage: null, elapsed: 0, jobId: null, requestId: null, audios: [], audioId: null, subs: [], subId: '', subFailed: false,
      inPlaylist: false, videoTitle: '', list: null, picked: new Set(), presetId: 'v720', item: 0, count: 0, items: [], failedAt: [], ok: 0, failed: [] };
    let ticker = null;
    let alive = true;

    function stopTicker() { if (ticker) { clearInterval(ticker); ticker = null; } }
    function startTicker() {
      stopTicker();
      const tick = () => { state.elapsed = Math.max(0, Math.round((Date.now() - state.started) / 1000)); render(); };
      ticker = setInterval(tick, 1000);
    }

    // A download started earlier for this page is still running in the background; show it instead of a fresh list.
    function checkRunning() {
      state.view = 'loading';
      render();
      state.requestId = newId();
      send({ id: state.requestId, cmd: 'watch', once: true });
    }

    function audioName(a) {
      let name = a.lang;
      try { name = new Intl.DisplayNames([lang], { type: 'language' }).of(a.lang) || a.lang; } catch { /* unknown code: show it as is */ }
      return a.original ? `${name} (${t('original')})` : name;
    }

    function subName(s) {
      let name = s.name || s.lang;
      try { name = new Intl.DisplayNames([lang], { type: 'language' }).of(s.lang.replace(/-orig$/, '')) || name; } catch { /* unknown code: keep the site's name */ }
      return s.auto ? `${name} (${t('autoSub')})` : name;
    }

    function send(msg) { try { port.postMessage(msg); } catch { showError('nohost', ''); } }

    function loadFormats() {
      state.requestId = newId();
      state.view = 'loading';
      render();
      send({ id: state.requestId, cmd: 'formats', url });
    }

    // What was already read stays, so going back and forth is instant.
    function switchTo(inPlaylist) {
      if (state.inPlaylist === inPlaylist) return;
      state.inPlaylist = inPlaylist;
      state.title = (inPlaylist ? state.list?.title : state.videoTitle) || '';
      if (inPlaylist ? !state.list : !state.rows.length) { checkRunning(); return; }
      state.requestId = null;
      state.view = inPlaylist ? 'playlist' : 'list';
      render();
    }

    function loadPlaylist() {
      state.requestId = newId();
      state.view = 'loading';
      render();
      send({ id: state.requestId, cmd: 'playlist', url: playlistUrl });
    }

    const presetName = (p) => p.label || t('plBest');

    function startPlaylist() {
      const preset = state.list.presets.find((p) => p.id === state.presetId);
      const items = state.list.entries.filter((e) => state.picked.has(e.n)).map(({ n, title }) => ({ n, title }));
      Object.assign(state, { label: presetName(preset), size: null, jobId: newId(), pct: 0, speed: null, eta: null, bytes: 0, stage: null, code: null,
        started: Date.now(), subFailed: false, item: 1, count: items.length, items, failedAt: [], failed: [], view: 'running' });
      render();
      // items is only for a panel opened later; the host gets nothing but the numbers.
      send({ id: state.jobId, cmd: 'playlistDownload', url: playlistUrl, presetId: preset.id, picks: items.map((e) => e.n), items, title: state.list.title, label: state.label });
    }

    function startDownload(row) {
      const audio = state.audios.find((a) => a.id === state.audioId);
      state.label = fmtName(row) + (audio && audio !== state.audios[0] ? ` · ${audioName(audio)}` : '') + (state.subId ? ' + SRT' : '');
      state.size = row.sizeBytes;
      state.live = !!row.live;
      state.jobId = newId();
      state.pct = 0; state.speed = null; state.eta = null; state.bytes = 0; state.stage = null; state.elapsed = 0;
      state.started = Date.now();
      state.subFailed = false;
      state.view = 'running';
      if (row.live) startTicker();
      render();
      // title, label and size are only for the downloads list; the host gets nothing but ids.
      send({ id: state.jobId, cmd: 'download', url, rowId: row.id, audioId: state.audioId || undefined, subId: state.subId || undefined, title: state.title, label: state.label, size: row.sizeBytes, live: state.live });
    }

    function startSubsOnly() {
      const sub = state.subs.find((s) => s.id === state.subId);
      if (!sub) return;
      state.label = `${t('subtitles')} ${subName(sub)}`;
      Object.assign(state, { size: null, live: false, jobId: newId(), pct: 0, speed: null, eta: null, bytes: 0, stage: null, started: Date.now(), subFailed: false, view: 'running' });
      render();
      send({ id: state.jobId, cmd: 'download', url, subId: sub.id, subsOnly: true, title: state.title, label: state.label });
    }

    function showError(code, detail) {
      stopTicker();
      state.view = 'error';
      state.code = SVD.STRINGS.en[`err_${code}`] ? code : 'unknown';
      state.detail = detail || '';
      render();
    }

    port.onMessage.addListener((m) => {
      if (m.id !== state.requestId && m.id !== state.jobId) return;
      if (m.type === 'downloads') {
        if (state.view !== 'loading') return;
        const wanted = state.inPlaylist ? playlistUrl : url;
        const job = (m.list || []).find((d) => d.url === wanted && (d.state === 'running' || d.state === 'paused'));
        if (!job) { if (state.inPlaylist) loadPlaylist(); else loadFormats(); return; }
        Object.assign(state, { jobId: job.id, title: job.title, label: job.label, size: job.size, live: job.live, started: job.started,
          pct: job.pct || 0, bytes: job.bytes || 0, speed: null, eta: null, stage: null, code: job.code || null,
          item: job.item || 1, count: job.count || 0, items: job.items || [], failedAt: job.failed || [], view: job.state === 'paused' ? 'paused' : 'running' });
        send({ id: newId(), cmd: 'attach', target: job.id });
        if (job.live) startTicker();
        render();
      } else if (m.type === 'formats') {
        const audios = m.audios || [];
        Object.assign(state, { title: m.title, videoTitle: m.title, duration: m.duration, live: m.live, rows: m.rows || [], route: m.route || null, filter: 'all', view: 'list', audios, audioId: audios.length ? audios[0].id : null, subs: m.subs || [], subId: '' });
        render();
      } else if (m.type === 'playlist') {
        Object.assign(state, { list: m, title: m.title, route: m.route || null, picked: new Set(m.entries.map((e) => e.n)), view: 'playlist' });
        render();
      } else if (m.type === 'paused') {
        state.view = 'paused'; state.code = m.code || null; render();
      } else if (m.type === 'progress') {
        if (state.view === 'paused') state.view = 'running';
        if (m.pct !== undefined && m.pct !== null) state.pct = m.pct;
        state.speed = m.speed ?? null; state.eta = m.eta ?? null; state.stage = m.stage || null;
        if (m.bytes) state.bytes = m.bytes;
        if (m.count) { state.item = m.item; state.count = m.count; state.failedAt = m.failed || []; }
        render();
      } else if (m.type === 'done') {
        stopTicker(); state.file = m.file; state.subFailed = !!m.subFailed; state.ok = m.ok || 0; state.failed = m.failed || []; state.view = 'done'; render();
      } else if (m.type === 'cancelled') {
        stopTicker(); state.view = 'cancelled'; render();
      } else if (m.type === 'error') {
        showError(m.code, m.detail);
      }
    });
    port.onDisconnect.addListener(() => {
      void chrome.runtime?.lastError;
      if (alive && (state.view === 'loading' || state.view === 'running' || state.view === 'paused')) showError('nohost', '');
    });

    const tagText = (row) => ({ h264: `${t('compatible')} · H.264`, av1: `${t('compact')} · AV1`, vp9: 'VP9', h265: 'H.265', audio: t('audioOnly') }[row.tag] || '');
    const fmtName = (row) => (row.kind === 'audio' ? row.ext : `${row.quality} ${row.ext}`);

    function headNode() {
      return el('div', { class: 'svd-head' },
        el('div', { class: 'svd-title' }, state.view === 'loading' && state.inPlaylist ? t('plReading') : state.title || t('reading')),
        el('div', { class: 'svd-line' },
          state.inPlaylist ? null : state.live ? el('span', { class: 'svd-warn svd-muted' }, t('live')) : (state.duration ? el('span', { class: 'svd-muted' }, SVD.formatDuration(state.duration, lang)) : null),
          onMinimize && (state.view === 'running' || state.view === 'paused') ? el('button', { class: 'svd-x', type: 'button', 'aria-label': t('minimize'), title: t('minimize'), onclick: onMinimize }, '–') : null,
          onClose ? el('button', { class: 'svd-x', type: 'button', 'aria-label': t('close'), title: t('close'), onclick: onClose }, '×') : null));
    }

    function routeNode() {
      if (!state.route) return null;
      const label = { direct: t('routeDirect'), proxy: t('routeProxy'), system: t('routeSystem') }[state.route.kind];
      return el('div', { class: 'svd-route' }, el('span', {}, `${t('route')}: ${label}`), state.route.address ? el('span', { class: 'svd-mono' }, state.route.address) : null);
    }

    function listNode() {
      const groups = SVD.groupFilters(state.rows);
      const filters = el('div', { class: 'svd-filters', role: 'group' }, ...groups.map((g) => el('button', {
        type: 'button', 'aria-pressed': String(state.filter === g), onclick: () => { state.filter = g; render(); },
      }, g === 'all' ? t('all') : g === 'audio' ? t('audio') : g)));
      const rows = SVD.filterRows(state.rows, state.filter).map((row) => el('button', { class: 'svd-row', type: 'button', onclick: () => startDownload(row) },
        el('span', { class: 'svd-q' }, row.kind === 'audio' ? t('audio') : row.quality),
        el('span', { class: 'svd-ext' }, row.ext),
        el('span', { class: 'svd-muted' }, tagText(row)),
        el('span', { class: 'svd-muted svd-size' }, row.live ? t('live') : SVD.formatSize(row.sizeBytes, lang))));
      return [filters, el('div', { class: 'svd-list' }, ...rows)];
    }

    function audioNode() {
      if (state.audios.length < 2) return null;
      const select = el('select', { class: 'svd-select', 'aria-label': t('audioTrack'), onchange: (e) => { state.audioId = e.target.value; } },
        ...state.audios.map((a) => { const o = el('option', { value: a.id }, audioName(a)); o.selected = a.id === state.audioId; return o; }));
      return el('label', { class: 'svd-audio' }, el('span', { class: 'svd-muted' }, t('audioTrack')), select);
    }

    // A panel that joined a running download has no list yet.
    const backToList = () => {
      if (state.inPlaylist) { if (state.list) { state.view = 'playlist'; render(); } else loadPlaylist(); } else if (state.rows.length) { state.view = 'list'; render(); } else loadFormats();
    };
    // Only where the page has both: a video opened inside a playlist.
    const hasTabs = !!playlistUrl && playlistUrl !== url;
    function tabsNode() {
      if (!hasTabs || state.view === 'running' || state.view === 'paused') return null;
      const tab = (on, label) => el('button', { type: 'button', 'aria-pressed': String(state.inPlaylist === on), onclick: () => switchTo(on) }, label);
      return el('div', { class: 'svd-tabs', role: 'group' }, tab(false, t('plVideo')), tab(true, t('plWhole')));
    }

    function playlistNode() {
      const { entries, presets, hidden, total, max } = state.list;
      const length = el('span', { class: 'svd-muted' });
      const go = el('button', { class: 'svd-btn svd-go', type: 'button', onclick: startPlaylist });
      const many = el('div', { class: 'svd-warn svd-note' }, t('plMany'));
      const all = el('input', { type: 'checkbox', onchange: () => {
        state.picked = new Set(all.checked ? entries.map((e) => e.n) : []);
        boxes.forEach((c) => { c.checked = all.checked; });
        update();
      } });
      // Changed in place: redrawing up to 1000 rows would drop the keyboard focus from the checkbox.
      const update = () => {
        const chosen = entries.filter((e) => state.picked.has(e.n));
        const seconds = chosen.reduce((s, e) => s + (e.duration || 0), 0);
        length.textContent = seconds ? SVD.formatDuration(seconds, lang) : '';
        go.textContent = `${t('plStart')} ${SVD.digits(chosen.length, lang)} ${t(chosen.length === 1 ? 'plVideo1' : 'plVideos')}`;
        go.disabled = !chosen.length;
        all.checked = chosen.length === entries.length;
        all.indeterminate = chosen.length > 0 && !all.checked;
        many.style.display = chosen.length > 50 ? '' : 'none';
      };
      const boxes = entries.map((e) => {
        const c = el('input', { type: 'checkbox', onchange: () => { if (c.checked) state.picked.add(e.n); else state.picked.delete(e.n); update(); } });
        c.checked = state.picked.has(e.n);
        return c;
      });
      const rows = entries.map((e, i) => el('label', { class: 'svd-pick' }, boxes[i],
        el('span', { class: 'svd-muted' }, SVD.digits(e.n, lang)),
        el('span', { class: 'svd-name', dir: 'auto', title: e.title }, e.title),
        el('span', { class: 'svd-muted svd-size' }, e.duration ? SVD.formatDuration(e.duration, lang) : '')));
      const select = el('select', { class: 'svd-select', 'aria-label': t('plQuality'), onchange: (e) => { state.presetId = e.target.value; } },
        ...presets.map((p) => { const o = el('option', { value: p.id }, presetName(p)); o.selected = p.id === state.presetId; return o; }));
      update();
      const notes = [hidden ? `${SVD.digits(hidden, lang)} ${t('plHidden')}` : '', total > max ? `${t('plCut')} ${SVD.digits(max, lang)} ${t('of')} ${SVD.digits(total, lang)}.` : '', t('plGap')];
      return [el('div', { class: 'svd-line svd-picks' }, el('label', { class: 'svd-audio' }, all, t('plAll')),
        el('label', { class: 'svd-audio' }, el('span', { class: 'svd-muted' }, t('plQuality')), select)),
        el('div', { class: 'svd-list' }, ...rows),
        many,
        el('div', { class: 'svd-line' }, go, length),
        el('div', { class: 'svd-muted svd-note' }, notes.filter(Boolean).join(' '))];
    }

    const batchLine = () => `${SVD.digits(state.item, lang)} ${t('of')} ${SVD.digits(state.count, lang)}`;
    // One line and bar per video. The lines are kept and only changed where needed: there can be 1000 of them.
    let batch = null;
    function batchNode() {
      if (!batch || batch.items !== state.items) {
        const rows = state.items.map((e) => {
          const status = el('span', { class: 'svd-size' });
          const fill = el('span');
          const node = el('div', { class: 'svd-track' }, el('span', { class: 'svd-muted' }, SVD.digits(e.n, lang)),
            el('span', { class: 'svd-name', dir: 'auto', title: e.title }, e.title), status, el('div', { class: 'svd-bar' }, fill));
          return { node, status, fill, key: '' };
        });
        batch = { items: state.items, rows, list: el('div', { class: 'svd-list' }, ...rows.map((r) => r.node)), at: 0 };
      }
      batch.rows.forEach((r, i) => {
        const place = i + 1;
        let kind = 'queued';
        let pct = 0;
        let text = t('plQueued');
        if (state.failedAt.includes(place)) { kind = 'failed'; text = t('plFailed'); }
        else if (place < state.item) { kind = 'done'; pct = 100; text = `${t('plDone')} ✓`; }
        else if (place === state.item) {
          kind = 'now';
          pct = state.pct;
          text = state.stage === 'finishing' ? t('plPreparing') : pct ? SVD.formatPct(pct, lang) : t('plStarting');
        }
        const key = `${kind} ${text}`;
        if (r.key === key) return;
        r.key = key;
        r.node.className = `svd-track svd-${kind}`;
        r.status.textContent = text;
        r.fill.style.width = `${pct}%`;
      });
      return batch.list;
    }

    function subNode() {
      if (!state.subs.length) return null;
      const select = el('select', { class: 'svd-select', 'aria-label': t('subtitles'), onchange: (e) => { state.subId = e.target.value; render(); } },
        el('option', { value: '' }, t('noSubs')),
        ...state.subs.map((s) => { const o = el('option', { value: s.id }, subName(s)); o.selected = s.id === state.subId; return o; }));
      const only = el('button', { class: 'svd-btn', type: 'button', onclick: startSubsOnly }, t('subsOnly'));
      if (!state.subId) only.disabled = true;
      return el('label', { class: 'svd-audio' }, el('span', { class: 'svd-muted' }, t('subtitles')), select, only);
    }

    const button = (label, onclick) => el('button', { class: 'svd-btn', type: 'button', onclick }, label);
    const cancelBtn = () => button(t('cancel'), () => send({ id: `${state.jobId}-c`, cmd: 'cancel', target: state.jobId }));
    const hint = () => el('div', { class: 'svd-muted' }, t('bgHint'));

    function runningNode() {
      if (state.live && !state.inPlaylist) {
        return [el('div', {}, `${t('recording')} ${state.label}`),
          el('div', { class: 'svd-line' }, el('span', { class: 'svd-muted' }, `${SVD.digits(state.elapsed, lang)} ${t('seconds')}${state.bytes ? ` · ${SVD.formatSize(state.bytes, lang)}` : ''}`),
            button(t('stopSave'), () => send({ id: `${state.jobId}-s`, cmd: 'stopLive', target: state.jobId }))), hint()];
      }
      if (state.stage === 'finishing' && !state.inPlaylist) {
        return [el('div', {}, t('finishing')), el('div', { class: 'svd-bar' }, el('span', { style: 'width:100%' }))];
      }
      const bits = [SVD.formatPct(state.pct, lang)];
      if (state.inPlaylist) {
        return [el('div', {}, `${t('plRunning')} ${batchLine()} (${state.label})`), batchNode(),
          el('div', { class: 'svd-line' }, el('span', { class: 'svd-muted' }, state.speed > 0 ? `${SVD.formatSize(state.speed, lang)} ${t('speedUnit')}` : ''),
            el('div', { class: 'svd-actions' }, button(t('pause'), () => send({ id: `${state.jobId}-p`, cmd: 'pause', target: state.jobId })), cancelBtn())),
          hint()];
      }
      if (state.speed > 0) bits.push(`${SVD.formatSize(state.speed, lang)} ${t('speedUnit')}`);
      if (state.eta > 0) bits.push(`${SVD.formatDuration(state.eta, lang)} ${t('remaining')}`);
      return [el('div', {}, `${t('downloading')} ${state.label} (${SVD.formatSize(state.size, lang)})`),
        el('div', { class: 'svd-bar' }, el('span', { style: `width:${state.pct}%` })),
        el('div', { class: 'svd-line' }, el('span', { class: 'svd-muted' }, bits.join(' · ')),
          el('div', { class: 'svd-actions' }, button(t('pause'), () => send({ id: `${state.jobId}-p`, cmd: 'pause', target: state.jobId })), cancelBtn())),
        hint()];
    }

    function pausedNode() {
      return [el('div', {}, `${t('paused')}: ${state.inPlaylist ? `${batchLine()} (${state.label})` : state.label}`),
        state.code ? el('div', { class: 'svd-err', role: 'alert' }, t(`err_${state.code}`)) : null,
        state.inPlaylist ? batchNode() : el('div', { class: 'svd-bar' }, el('span', { style: `width:${state.pct}%` })),
        el('div', { class: 'svd-line' }, el('span', { class: 'svd-muted' }, state.inPlaylist ? '' : SVD.formatPct(state.pct, lang)),
          el('div', { class: 'svd-actions' }, button(t('resume'), () => send({ id: `${state.jobId}-r`, cmd: 'resume', target: state.jobId })), cancelBtn()))];
    }

    function playlistDoneNode() {
      const missed = state.failed.map((f) => el('div', { class: 'svd-file' }, `${SVD.digits(f.n, lang)}. ${f.title}: ${t(SVD.STRINGS.en[`err_${f.code}`] ? `err_${f.code}` : 'err_unknown')}`));
      return [el('div', { class: 'svd-ok' }, `${t('saved')}: ${SVD.digits(state.ok, lang)} ${t('of')} ${SVD.digits(state.count, lang)} ${t('plVideos')} (${state.label})`),
        el('div', { class: 'svd-file' }, state.file),
        missed.length ? el('div', { class: 'svd-warn' }, `${t('plMissed')}:`) : null,
        missed.length ? el('div', { class: 'svd-list' }, ...missed) : null,
        el('div', { class: 'svd-actions' }, button(t('plAgain'), backToList), button(t('openFolder'), () => send({ id: newId(), cmd: 'openFolder', path: state.file })))];
    }

    function doneNode() {
      return [el('div', { class: 'svd-ok' }, `${t('saved')}: ${state.label}`),
        state.subFailed ? el('div', { class: 'svd-warn' }, t('subFailed')) : null,
        state.file ? el('div', { class: 'svd-file' }, state.file) : null,
        el('div', { class: 'svd-actions' },
          el('button', { class: 'svd-btn', type: 'button', onclick: backToList }, t('another')),
          el('button', { class: 'svd-btn', type: 'button', onclick: () => send({ id: newId(), cmd: 'openFolder', path: state.file }) }, t('openFolder')))];
    }

    function errorNode() {
      const load = state.inPlaylist ? loadPlaylist : loadFormats;
      const canGoBack = (state.inPlaylist ? state.list : state.rows.length) && state.code !== 'badrow';
      const actions = [button(canGoBack ? t(state.inPlaylist ? 'plAgain' : 'back') : t('retry'), canGoBack ? backToList : load)];
      if (state.code === 'login' && requestAccess) {
        actions.push(el('button', { class: 'svd-btn', type: 'button', onclick: async () => { if (await requestAccess()) load(); } }, t('allowAccess')));
      }
      const detail = state.detail ? el('details', {}, el('summary', { class: 'svd-muted' }, t('details')), el('pre', { class: 'svd-detail' }, state.detail)) : null;
      return [el('div', { class: 'svd-err', role: 'alert' }, t(`err_${state.code}`)), detail, el('div', { class: 'svd-actions' }, ...actions)];
    }

    function render() {
      if (!alive) return;
      const keepScroll = box.querySelector('.svd-list')?.scrollTop || 0;
      box.dir = lang === 'fa' ? 'rtl' : 'ltr';
      box.lang = lang;
      box.textContent = '';
      const parts = [headNode(), tabsNode()];
      if (state.view === 'list') parts.push(audioNode(), subNode(), ...listNode());
      else if (state.view === 'playlist') parts.push(...playlistNode());
      else if (state.view === 'running') parts.push(...runningNode());
      else if (state.view === 'paused') parts.push(...pausedNode());
      else if (state.view === 'done') parts.push(...(state.inPlaylist ? playlistDoneNode() : doneNode()));
      else if (state.view === 'cancelled') parts.push(el('div', { class: 'svd-warn' }, t('cancelled')), el('div', { class: 'svd-actions' }, el('button', { class: 'svd-btn', type: 'button', onclick: backToList }, t(state.inPlaylist ? 'plAgain' : 'back'))));
      else if (state.view === 'error') parts.push(...errorNode());
      if (state.view !== 'loading' && state.view !== 'error') { const r = routeNode(); if (r) parts.push(r); }
      box.append(...parts.filter(Boolean));
      const list = box.querySelector('.svd-list');
      if (list) list.scrollTop = keepScroll;
      // Each new video comes into view once, and again when a folded panel opens; after that the user may scroll away.
      if (batch && !box.offsetHeight) batch.at = 0;
      else if (list && batch?.list === list && batch.at !== state.item) {
        batch.at = state.item;
        const now = batch.rows[state.item - 1]?.node;
        if (now) list.scrollTop += now.getBoundingClientRect().top - list.getBoundingClientRect().top - now.offsetHeight;
      }
      if (onState) onState({ view: state.view, pct: state.pct, live: state.live && !state.inPlaylist, subFailed: state.subFailed || state.failed.length > 0, item: state.inPlaylist ? state.item : 0, count: state.count, code: state.code });
    }

    // The popup already lists running downloads above its panel, so its panel starts with the formats.
    if (playlistUrl && playlistUrl === url) switchTo(true);
    else if (options.join === false) loadFormats(); else checkRunning();
    return {
      destroy() { alive = false; stopTicker(); try { port.disconnect(); } catch { /* already gone */ } box.remove(); },
      setLang(next) { lang = next; batch = null; render(); },
      busy: () => state.view === 'running' || state.view === 'paused',
    };
  };

  // The toolbar popup's list of every download, so one started on a closed tab can still be paused or cancelled.
  SVD.renderDownloads = (root, list, lang, send) => {
    const t = (k) => SVD.t(lang, k);
    root.textContent = '';
    if (!list.length) return;
    const button = (label, onclick) => el('button', { class: 'svd-btn', type: 'button', onclick }, label);
    const active = (d) => d.state === 'running' || d.state === 'paused';
    const items = list.slice().reverse().map((d) => {
      const speed = d.speed > 0 ? ` · ${SVD.formatSize(d.speed, lang)} ${t('speedUnit')}` : '';
      const items = d.count ? `${SVD.digits(d.item, lang)} ${t('of')} ${SVD.digits(d.count, lang)} · ` : '';
      const status = { running: d.live ? t('recording') : items + SVD.formatPct(d.pct, lang) + speed, paused: items + t('paused'), done: d.ok ? `${t('saved')}: ${SVD.digits(d.ok, lang)} ${t('of')} ${SVD.digits(d.count || d.ok, lang)}` : t('saved'), cancelled: t('cancelled'), error: t(`err_${d.code}`) }[d.state] || '';
      const actions = [];
      if (d.state === 'running' && !d.live) actions.push(button(t('pause'), () => send({ cmd: 'pause', target: d.id })));
      if (d.state === 'running' && d.live) actions.push(button(t('stopSave'), () => send({ cmd: 'stopLive', target: d.id })));
      if (d.state === 'paused') actions.push(button(t('resume'), () => send({ cmd: 'resume', target: d.id })));
      if (active(d)) actions.push(button(t('cancel'), () => send({ cmd: 'cancel', target: d.id })));
      if (d.state === 'done' && d.file) actions.push(button(t('openFolder'), () => send({ cmd: 'openFolder', path: d.file })));
      return el('div', { class: 'svd-item' },
        el('div', { class: 'svd-title' }, d.title || d.url),
        active(d) && d.itemTitle ? el('div', { class: 'svd-file', dir: 'auto' }, d.itemTitle) : null,
        el('div', { class: 'svd-line' }, el('span', {}, d.label), el('span', { class: d.state === 'error' ? 'svd-err' : 'svd-muted' }, status)),
        active(d) ? el('div', { class: 'svd-bar' }, el('span', { style: `width:${d.live ? 100 : d.pct || 0}%` })) : null,
        actions.length ? el('div', { class: 'svd-actions' }, ...actions) : null);
    });
    root.append(el('div', { class: 'svd', dir: lang === 'fa' ? 'rtl' : 'ltr', lang },
      el('div', { class: 'svd-head' }, el('div', { class: 'svd-title' }, t('downloadsTitle')),
        list.some((d) => !active(d)) ? button(t('clearDone'), () => send({ cmd: 'clear' })) : null),
      ...items));
  };
})();
