// Decides what --proxy value a URL gets. Pure, so it is tested without a browser.
(() => {
  const SVD = (globalThis.SVD = globalThis.SVD || {});

  SVD.DEFAULT_SETTINGS = {
    lang: 'auto',
    proxyOn: true,
    proxyMode: 'auto', // auto covers TUN and system proxy with no setup on a new machine
    proxyScheme: 'socks5',
    proxyHost: '127.0.0.1',
    proxyPort: '10808',
    outDir: '',
    rules: [
      { domain: 'aparat.com', route: 'direct' },
      { domain: '*.ir', route: 'direct' },
    ],
  };

  function ruleMatches(host, domain) {
    if (domain.startsWith('*.')) return host.endsWith(domain.slice(1));
    return host === domain || host.endsWith(`.${domain}`);
  }

  // Longest domain wins, so a specific rule can override *.ir. No match means proxy.
  SVD.matchRule = (host, rules) => {
    let best = null;
    for (const r of rules || []) {
      if (ruleMatches(host, r.domain) && (!best || r.domain.length > best.domain.length)) best = r;
    }
    return best ? best.route : 'proxy';
  };

  SVD.validatePort = (s) => /^\d{1,5}$/.test(String(s)) && +s >= 1 && +s <= 65535;
  SVD.validateHost = (s) => /^[a-zA-Z0-9.\-:\[\]]+$/.test(String(s));
  SVD.validateDomain = (s) => /^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)*$/i.test(String(s)) && (String(s).startsWith('*.') || String(s).includes('.'));

  // socks5h: DNS must resolve at the proxy, because local DNS for filtered sites returns wrong answers.
  const proxyUrl = (scheme, host, port) => `${scheme === 'socks5' ? 'socks5h' : scheme}://${host}:${port}`;

  // Firefox's proxy.settings has its own fields, with servers as "host:port" strings.
  function firefoxProxy({ proxyType, ssl, http, socks, socksVersion }) {
    if (proxyType === 'autoConfig') return { error: 'needsManual' };
    if (proxyType !== 'manual') return null;
    const server = ssl || http || socks;
    const m = String(server || '').replace(/^\w+:\/\//, '').match(/^(.+):(\d+)$/);
    if (!m) return null;
    const scheme = ssl || http ? 'http' : `socks${socksVersion === 4 ? 4 : 5}`;
    return proxyUrl(scheme, m[1], m[2]);
  }

  // Returns: '' = force direct, 'scheme://host:port', null = let yt-dlp read Windows settings,
  // or { error } when no safe answer exists.
  SVD.resolveProxy = (url, settings, chromeProxy) => {
    if (!settings.proxyOn) return '';
    let host;
    try { host = new URL(url).hostname; } catch { return '' }
    if (SVD.matchRule(host, settings.rules) === 'direct') return '';
    if (settings.proxyMode === 'manual') {
      if (!SVD.validatePort(settings.proxyPort) || !SVD.validateHost(settings.proxyHost)) return { error: 'badProxy' };
      return proxyUrl(settings.proxyScheme, settings.proxyHost, settings.proxyPort);
    }
    if (chromeProxy && chromeProxy.proxyType) return firefoxProxy(chromeProxy);
    const mode = chromeProxy && chromeProxy.mode;
    if (mode === 'fixed_servers') {
      const rules = chromeProxy.rules || {};
      const server = rules.singleProxy || rules.proxyForHttps || rules.proxyForHttp;
      if (!server) return null;
      return proxyUrl(server.scheme || 'http', server.host, server.port || 80);
    }
    if (mode === 'pac_script') return { error: 'needsManual' };
    return null;
  };

  // What the panel's route line says.
  SVD.describeRoute = (proxy) => {
    if (proxy === '') return { kind: 'direct', address: '' };
    if (proxy === null) return { kind: 'system', address: '' };
    return { kind: 'proxy', address: proxy.replace(/^\w+:\/\//, '') };
  };
})();
