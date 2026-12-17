// Numbers and row grouping shown in the panel.
(() => {
  const SVD = (globalThis.SVD = globalThis.SVD || {});

  const toFa = (s) => String(s).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]).replace(/\./g, '٫');
  const digits = (s, lang) => (lang === 'fa' ? toFa(s) : String(s));

  const UNITS = { fa: ['بایت', 'کیلوبایت', 'مگابایت', 'گیگابایت'], en: ['B', 'KB', 'MB', 'GB'] };

  SVD.formatSize = (bytes, lang) => {
    if (bytes === null || bytes === undefined || !(bytes >= 0)) return lang === 'fa' ? '؟' : '?';
    let v = bytes;
    let i = 0;
    while (v >= 1024 && i < 3) { v /= 1024; i++; }
    const n = i >= 2 ? (Math.round(v * 10) / 10).toString() : Math.round(v).toString();
    return `${digits(n, lang)} ${UNITS[lang][i]}`;
  };

  SVD.formatPct = (n, lang) => (lang === 'fa' ? `${toFa(n)}٪` : `${n}%`);

  SVD.formatDuration = (seconds, lang) => {
    if (!(seconds >= 0)) return '';
    const s = Math.round(seconds);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const pad = (x) => String(x).padStart(2, '0');
    return digits(h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`, lang);
  };

  SVD.groupFilters = (rows) => {
    const exts = [...new Set(rows.filter((r) => r.kind !== 'audio').map((r) => r.ext))];
    const out = ['all', ...exts];
    if (rows.some((r) => r.kind === 'audio')) out.push('audio');
    return out;
  };

  SVD.filterRows = (rows, filter) => {
    if (filter === 'all') return rows;
    if (filter === 'audio') return rows.filter((r) => r.kind === 'audio');
    return rows.filter((r) => r.kind !== 'audio' && r.ext === filter);
  };

  SVD.digits = digits;
})();
