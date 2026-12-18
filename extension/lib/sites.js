// Sites that get the on-video button. Everything else goes through the toolbar icon.
// Classic script (no modules) because content scripts cannot be modules; shared through globalThis.SVD.
(() => {
  const SVD = (globalThis.SVD = globalThis.SVD || {});

  const pagePath = (re) => (video, loc) => (re.test(loc.pathname) ? loc.origin + loc.pathname + loc.search : null);

  // Feeds hold many videos at the same URL, so the link has to come from the post around the video.
  function linkNear(video, containerSelector, linkSelector, pathRe) {
    const box = video && video.closest && video.closest(containerSelector);
    if (!box) return null;
    for (const a of box.querySelectorAll(linkSelector)) {
      if (pathRe.test(a.pathname || '')) return a.origin + a.pathname;
    }
    return null;
  }

  // Also in sitePatterns in tools/make-identity.mjs.
  SVD.PINTEREST_DOMAINS = ['pinterest.com', 'pinterest.de', 'pinterest.nl', 'pinterest.co.uk', 'pinterest.fr', 'pinterest.ca',
    'pinterest.se', 'pinterest.ch', 'pinterest.at', 'pinterest.dk', 'pinterest.es', 'pinterest.it', 'pinterest.pt',
    'pinterest.ie', 'pinterest.com.au', 'pinterest.nz', 'pinterest.jp', 'pinterest.co.kr', 'pinterest.com.mx', 'pinterest.ru'];

  const SITES = [
    {
      id: 'youtube',
      domains: ['youtube.com'],
      findVideoUrl(video, loc) {
        if (loc.pathname === '/watch') {
          const v = new URLSearchParams(loc.search).get('v');
          return v ? `https://www.youtube.com/watch?v=${v}` : null;
        }
        const m = loc.pathname.match(/^\/(shorts|live)\/([\w-]+)/);
        if (m) return `https://www.youtube.com/${m[1]}/${m[2]}`;
        return /^\/@[^/]+\/live$/.test(loc.pathname) ? loc.origin + loc.pathname : null;
      },
    },
    {
      id: 'instagram',
      domains: ['instagram.com'],
      findVideoUrl(video, loc) {
        const m = loc.pathname.match(/^\/(?:[\w.]+\/)?(reels?|p)\/([\w-]+)/);
        if (m) return `https://www.instagram.com/${m[1] === 'p' ? 'p' : 'reel'}/${m[2]}/`;
        if (/^\/stories\//.test(loc.pathname)) return loc.origin + loc.pathname;
        return linkNear(video, 'article, [role="dialog"]', 'a[href*="/reel/"], a[href*="/p/"]', /\/(reel|p)\/[\w-]+/);
      },
    },
    {
      id: 'tiktok',
      domains: ['tiktok.com'],
      findVideoUrl(video, loc) {
        if (/^\/@[^/]+\/(video\/\d+|live)/.test(loc.pathname)) return loc.origin + loc.pathname;
        // The For You feed has no links to its videos, but the player's id carries the video id.
        const wrapper = video && video.closest && video.closest('[id^="xgwrapper-"]');
        const id = wrapper && wrapper.id.match(/(\d{8,})$/);
        return id ? `https://www.tiktok.com/@/video/${id[1]}` : null;
      },
    },
    {
      id: 'facebook',
      domains: ['facebook.com', 'fb.watch'],
      findVideoUrl(video, loc) {
        if (/^\/(reel\/|watch\/?$|share\/[vr]\/|[^/]+\/videos\/|videos\/)/.test(loc.pathname)) return loc.origin + loc.pathname + loc.search;
        return linkNear(video, '[role="article"]', 'a[href*="/videos/"], a[href*="/reel/"], a[href*="/watch"]', /\/(videos|reel|watch)/);
      },
    },
    {
      id: 'twitter',
      domains: ['x.com', 'twitter.com'],
      findVideoUrl(video, loc) {
        const near = linkNear(video, 'article', 'a[href*="/status/"]', /\/status\/\d+/);
        if (near) return near.replace(/(\/status\/\d+).*/, '$1');
        const m = loc.pathname.match(/^(\/[^/]+\/status\/\d+)/);
        return m ? loc.origin + m[1] : null;
      },
    },
    {
      id: 'reddit',
      domains: ['reddit.com'],
      findVideoUrl(video, loc) {
        const post = video && video.closest && video.closest('shreddit-post');
        const link = post && post.getAttribute('permalink');
        if (link) return `https://www.reddit.com${link}`;
        return /\/comments\//.test(loc.pathname) ? loc.origin + loc.pathname : null;
      },
    },
    { id: 'twitch', domains: ['twitch.tv'], findVideoUrl: pagePath(/^\/(videos\/\d+|[^/]+\/(clip\/[\w-]+|v\/\d+)|[^/]+\/?$)/) },
    { id: 'kick', domains: ['kick.com'], findVideoUrl: pagePath(/^\/[^/]+/) },
    { id: 'vimeo', domains: ['vimeo.com'], findVideoUrl: pagePath(/\/\d+/) },
    // Its video lives inside the player's own frame, so the button anchors to the player box instead.
    { id: 'dailymotion', domains: ['dailymotion.com'], anchor: '#player-wrapper', findVideoUrl: pagePath(/^\/video\//) },
    { id: 'aparat', domains: ['aparat.com'], findVideoUrl: pagePath(/^\/v\/[\w]+/) },
    {
      // Pinterest moves visitors to a country domain by IP (a VPN in Germany gives pinterest.de); same pins everywhere.
      id: 'pinterest',
      domains: SVD.PINTEREST_DOMAINS,
      // At the end Pinterest swaps the video for a replay screen; this box stays, so the button does too. Image pins lack it.
      anchor: '[data-test-id="closeup-video-with-visibility"]',
      findVideoUrl(video, loc) {
        // Grid videos (hover previews) belong to their own pin; the big video on a pin page has no pin link around it.
        const near = linkNear(video, '[data-grid-item]', 'a[href*="/pin/"]', /^\/pin\/[\w-]+/);
        const path = near ? new URL(near).pathname : (loc.pathname.match(/^\/pin\/[\w-]+\//) || [])[0];
        return path ? `https://www.pinterest.com${path}` : null;
      },
    },
  ];

  const hostMatches = (host, domain) => host === domain || host.endsWith(`.${domain}`);

  // The YouTube playlist an address belongs to, or null. "RD..." lists are endless mixes; the helper refuses them too.
  SVD.playlistUrl = (url) => {
    const u = new URL(url);
    const list = u.searchParams.get('list') || '';
    if (!(hostMatches(u.hostname, 'youtube.com') || u.hostname === 'youtu.be') || !/^[\w-]{2,64}$/.test(list) || list.startsWith('RD')) return null;
    return `https://www.youtube.com/playlist?list=${list}`;
  };

  SVD.SITES = SITES;
  SVD.siteForHost = (host) => SITES.find((s) => s.domains.some((d) => hostMatches(host, d))) || null;
  SVD.hostMatches = hostMatches;
})();
