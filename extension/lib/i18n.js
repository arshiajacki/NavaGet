// Our own table instead of chrome.i18n, which cannot switch language at runtime.
(() => {
  const SVD = (globalThis.SVD = globalThis.SVD || {});

  const STRINGS = {
    fa: {
      download: 'دانلود این ویدیو', dismiss: 'بستن دکمه', close: 'بستن', reading: 'در حال خواندن فرمت‌ها…', all: 'همه', audio: 'صدا', audioOnly: 'فقط صدا',
      compatible: 'سازگار', compact: 'کم‌حجم', live: 'زنده', route: 'مسیر', routeDirect: 'مستقیم', routeProxy: 'پروکسی', routeSystem: 'تنظیم سیستم یا TUN',
      downloading: 'در حال دانلود', recording: 'در حال ضبط', seconds: 'ثانیه', finishing: 'در حال آماده کردن فایل…', cancel: 'لغو', stopSave: 'توقف و ذخیره',
      saved: 'ذخیره شد', another: 'دانلود فرمت دیگر', openFolder: 'باز کردن پوشه', cancelled: 'دانلود لغو شد.', back: 'برگشت به فرمت‌ها', retry: 'دوباره', details: 'جزئیات',
      allowAccess: 'اجازه استفاده از لاگین این سایت', speedUnit: 'بر ثانیه', remaining: 'مانده',
      err_network: 'وصل نشد. فیلترشکن را چک کن، یا پورت را در تنظیمات افزونه ببین.',
      err_login: 'این ویدیو لاگین می‌خواهد. در همین مرورگر وارد سایت شو و دوباره امتحان کن.',
      err_unsupported: 'این صفحه پشتیبانی نمی‌شود یا ویدیویی پیدا نشد.',
      err_drm: 'این ویدیو قفل DRM دارد و قابل دانلود نیست.',
      err_geo: 'این ویدیو از این کشور یا این آی‌پی در دسترس نیست. سرور فیلترشکن را عوض کن.',
      err_offline: 'این کانال الان پخش زنده ندارد.',
      err_noformats: 'فرمت قابل دانلودی پیدا نشد.',
      err_nohost: 'برنامه کمکی پیدا نشد. فایل setup را از بسته نصب اجرا کن.',
      err_needsManual: 'پروکسی مرورگر خودکار است و آدرسش خوانده نمی‌شود. در تنظیمات افزونه حالت دستی را انتخاب کن.',
      err_badProxy: 'آدرس یا پورت پروکسی درست نیست. تنظیمات افزونه را ببین.',
      err_badrow: 'لیست فرمت‌ها کهنه شده. دوباره امتحان کن.',
      err_badfolder: 'پوشه ذخیره معتبر نیست. تنظیمات افزونه را ببین.',
      err_badurl: 'آدرس این صفحه قابل دانلود نیست.',
      err_unknown: 'دانلود انجام نشد.', err_internal: 'خطای داخلی برنامه کمکی.',
      popupNoPage: 'این صفحه ویدیو ندارد.', settings: 'تنظیمات',
      optTitle: 'تنظیمات NavaGet', optLanguage: 'زبان', langAuto: 'مثل مرورگر', optFolder: 'پوشه ذخیره', pick: 'انتخاب', optFolderHint: 'خالی یعنی پوشه Downloads سیستم',
      optProxy: 'فیلترشکن', proxyUse: 'استفاده از پروکسی', proxyOffNote: 'پروکسی خاموش است و دانلود مستقیم انجام می‌شود. اگر TUN mode روشن است، حالت درست همین است.',
      proxyOnNote: 'برای برنامه‌هایی که پورت محلی می‌دهند، مثل v2rayN و Happ.', modeManual: 'دستی', modeManualHint: 'پورت را خودت می‌دهی', modeAuto: 'خودکار', modeAutoHint: 'از تنظیم مرورگر یا سیستم می‌خواند',
      autoNote: 'اگر در مرورگر آدرس ثابت باشد همان را به کار می‌برد، وگرنه تنظیم سیستم را. برای TUN هم همین حالت کار می‌کند.', fieldType: 'نوع', fieldHost: 'آدرس', fieldPort: 'پورت',
      test: 'تست اتصال', find: 'پیدا کردن پورت', testOk: 'وصل شد', testFail: 'روی این پورت پاسخی نیامد. فیلترشکن روشن است؟', badPort: 'پورت باید عددی بین ۱ و ۶۵۵۳۵ باشد', finding: 'در حال جستجو…', foundNone: 'پورتی پیدا نشد. پورت را از تنظیمات برنامه فیلترشکن ببین و این‌جا بزن.', foundPick: 'پیدا شد، یکی را انتخاب کن:',
      optRoutes: 'مسیر هر سایت', routesHint: 'پیش‌فرض: سایت‌های ایرانی مستقیم، بقیه از پروکسی.', add: 'افزودن', badDomain: 'دامنه معتبر بنویس، مثل example.com یا *.ir', remove: 'حذف',
      savedSettings: 'ذخیره شد', noHostShort: 'برنامه کمکی وصل نیست',
      pause: 'توقف موقت', resume: 'ادامه', paused: 'متوقف شده', downloadsTitle: 'دانلودها', clearDone: 'پاک کردن تمام‌شده‌ها',
      bgHint: 'با بستن این پنجره دانلود ادامه دارد و روی آیکون افزونه دیده می‌شود.', audioTrack: 'صدا', original: 'اصلی', minimize: 'کوچک کردن',
      subtitles: 'زیرنویس', noSubs: 'بدون زیرنویس', subsOnly: 'فقط زیرنویس', autoSub: 'خودکار',
      subFailed: 'ویدیو ذخیره شد، ولی زیرنویس دانلود نشد.',
      err_busy: 'سایت فعلاً درخواست زیادی گرفته است. چند دقیقه بعد دوباره امتحان کن.',
    },
    en: {
      download: 'Download this video', dismiss: 'Hide button', close: 'Close', reading: 'Reading formats…', all: 'All', audio: 'Audio', audioOnly: 'Audio only',
      compatible: 'Compatible', compact: 'Compact', live: 'Live', route: 'Route', routeDirect: 'Direct', routeProxy: 'Proxy', routeSystem: 'System setting or TUN',
      downloading: 'Downloading', recording: 'Recording', seconds: 's', finishing: 'Preparing the file…', cancel: 'Cancel', stopSave: 'Stop and save',
      saved: 'Saved', another: 'Download another format', openFolder: 'Open folder', cancelled: 'Download cancelled.', back: 'Back to formats', retry: 'Try again', details: 'Details',
      allowAccess: 'Allow using your login on this site', speedUnit: '/s', remaining: 'left',
      err_network: 'Could not connect. Check your VPN, or the port in the extension settings.',
      err_login: 'This video needs a login. Sign in to the site in this browser and try again.',
      err_unsupported: 'This page is not supported, or no video was found.',
      err_drm: 'This video is DRM protected and cannot be downloaded.',
      err_geo: 'This video is not available from this country or IP. Try another VPN server.',
      err_offline: 'This channel is not live right now.',
      err_noformats: 'No downloadable format was found.',
      err_nohost: 'The helper program was not found. Run setup from the install package.',
      err_needsManual: 'The browser uses an automatic proxy script, so its address cannot be read. Choose manual mode in the extension settings.',
      err_badProxy: 'The proxy address or port is not valid. Check the extension settings.',
      err_badrow: 'The format list is out of date. Try again.',
      err_badfolder: 'The save folder is not valid. Check the extension settings.',
      err_badurl: 'This page address cannot be downloaded.',
      err_unknown: 'The download did not finish.', err_internal: 'The helper program hit an internal error.',
      popupNoPage: 'This page has no video.', settings: 'Settings',
      optTitle: 'NavaGet settings', optLanguage: 'Language', langAuto: 'Same as browser', optFolder: 'Save folder', pick: 'Choose', optFolderHint: 'Empty means the system Downloads folder',
      optProxy: 'VPN and proxy', proxyUse: 'Use a proxy', proxyOffNote: 'The proxy is off, so downloads connect directly. If TUN mode is on, this is the right setting.',
      proxyOnNote: 'For apps that open a local port, such as v2rayN and Happ.', modeManual: 'Manual', modeManualHint: 'You give the port', modeAuto: 'Automatic', modeAutoHint: 'Reads from the browser or the system',
      autoNote: 'Uses the fixed address set in the browser if there is one, otherwise the system setting. Works for TUN too.', fieldType: 'Type', fieldHost: 'Address', fieldPort: 'Port',
      test: 'Test connection', find: 'Find port', testOk: 'Connected', testFail: 'No answer on this port. Is your VPN on?', badPort: 'The port must be a number from 1 to 65535', finding: 'Searching…', foundNone: 'No port found. Look up the port in your VPN app and enter it here.', foundPick: 'Found. Pick one:',
      optRoutes: 'Route for each site', routesHint: 'Default: Iranian sites go direct, the rest through the proxy.', add: 'Add', badDomain: 'Enter a valid domain, such as example.com or *.ir', remove: 'Remove',
      savedSettings: 'Saved', noHostShort: 'Helper program not connected',
      pause: 'Pause', resume: 'Resume', paused: 'Paused', downloadsTitle: 'Downloads', clearDone: 'Clear finished',
      bgHint: 'Closing this keeps the download going; it shows on the extension icon.', audioTrack: 'Audio', original: 'original', minimize: 'Minimize',
      subtitles: 'Subtitles', noSubs: 'No subtitles', subsOnly: 'Subtitles only', autoSub: 'auto-generated',
      subFailed: 'The video was saved, but the subtitles could not be downloaded.',
      err_busy: 'The site is getting too many requests right now. Try again in a few minutes.',
    },
  };

  SVD.STRINGS = STRINGS;
  SVD.t = (lang, key) => (STRINGS[lang] && STRINGS[lang][key]) || STRINGS.en[key] || key;
  SVD.resolveLang = (setting, uiLanguage) => {
    if (setting === 'fa' || setting === 'en') return setting;
    return String(uiLanguage || '').toLowerCase().startsWith('fa') ? 'fa' : 'en';
  };
})();
