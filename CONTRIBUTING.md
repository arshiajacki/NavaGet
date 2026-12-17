# Contributing to NavaGet

Bug reports, site fixes and translations are welcome. For a bigger change, open an issue first so we can agree on the approach.

## Layout

```
extension/        the MV3 browser extension, plain JavaScript with no build step
  lib/            sites.js (button sites), routing.js (proxy routes), format.js, i18n.js (all user text, fa and en)
  ui/panel.js     the format panel, shared by the on-video button and the toolbar popup
  content.js      the on-video button, in a shadow root
  background.js   the bridge to the helper; adds cookies, proxy and folder
host/             the native messaging helper, JavaScript run by Deno on all three systems
  core.js         pure functions, such as buildRows, which turns yt-dlp's formats into the list
  host.js         the message loop and the yt-dlp processes
plugins/svd/      a yt-dlp plugin for Aparat
setup/            install and uninstall: .ps1 for Windows, .sh for macOS and Linux
tools/            build, identity, screenshots, Firefox signing and live checks
tests/            automated tests and fixture pages
```

## Requirements

- Node.js 22 or newer, for the tests and tools.
- On your PATH: `deno`, `yt-dlp`, `ffmpeg` and `ffprobe`.
- Building the packages runs `tools/build.ps1`, so it needs Windows PowerShell.

## Tests

Run from the repository root:

```bash
node --test "tests/host/*.test.mjs"
node --test tests/ext/lib.test.mjs
```

On Windows, also the setup test, with an empty folder:

```bash
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tests\setup.tests.ps1 -WorkDir "%TEMP%\navaget-setup-test"
```

`tests/ui/fixture.html` and `tests/ui/options-fixture.html` show the button, panel and settings with a stand-in for the browser API: serve the repository with `python -m http.server` and open them.

## Building the packages

```bash
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools\build.ps1
```

This writes `dist/NavaGet-windows.zip`, and `NavaGet-mac.zip` and `NavaGet-linux.zip` when their programs are in `vendor/`. `vendor/` is not in git; fill it from the official releases, checking each file against its published checksum:

```
vendor/windows/yt-dlp.exe, deno.exe             optional; otherwise the copies on PATH are used
vendor/mac/yt-dlp                               yt-dlp_macos
vendor/mac/arm64/deno, ffmpeg, ffprobe          Apple silicon
vendor/mac/x86_64/deno, ffmpeg, ffprobe         Intel
vendor/linux/yt-dlp                             yt-dlp_linux
vendor/linux/x86_64/deno, ffmpeg, ffprobe
```

To try a change in your own browser, run `dist\NavaGet\setup\setup.ps1` after the build and press Reload on the extension. A change only in `host/` applies the next time the helper starts.

The README images come from `node tools/make-screenshots.mjs`, which renders the real panel on `tools/showcase/` pages with headless Chrome.

## Rules that keep it working

- `extension/manifest.json` and `firefox/manifest.json` are generated: edit `tools/make-identity.mjs` and run it. It keeps the `key`, and a new key would change the extension id and cut off existing installs.
- The extension never sends a format string or command-line argument, only the id of the row the user picked. The helper builds every yt-dlp argument, and the URL always comes after `--`.
- Nothing but framed messages may go to the helper's stdout.
- Every user-facing string goes into both `fa` and `en` in `extension/lib/i18n.js`; a test checks that the keys match.
- `.ps1` files must be ASCII only, because Windows PowerShell 5.1 reads files without a BOM as ANSI.
- `.sh` files must keep LF line endings (`.gitattributes` enforces it).
- Cookies are only written to a temporary `svd-*.txt` file that is deleted afterwards. Never put cookies or signed URLs in logs or fixtures.
- SOCKS proxies stay `socks5h://`, so DNS is resolved through the proxy.

## Adding a site to the button

1. Add a row to `SITES` in `extension/lib/sites.js`. Each video's link must be found on the page itself; if the `<video>` is not in the page, give an `anchor`.
2. Add the domain to `sitePatterns` in `tools/make-identity.mjs` and run it.
3. For a site in Iran, add a direct route to `DEFAULT_SETTINGS.rules` in `extension/lib/routing.js`.
4. Add a test to `tests/ext/lib.test.mjs`.
5. If yt-dlp does not know the site, or its extractor is broken, write a plugin like `plugins/svd/yt_dlp_plugins/extractor/aparat_api.py`.

## Releasing

1. Raise the version in `tools/make-identity.mjs` and run it.
2. Sign the Firefox build with `tools\sign-firefox.ps1` (it needs an addons.mozilla.org API key and rebuilds the packages).
3. Attach the three zips from `dist/` to a GitHub release.
