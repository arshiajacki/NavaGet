<p align="center">
  <img src="docs/images/banner.png" alt="NavaGet: download videos right from the page" width="100%">
</p>

<p align="center">
  <a href="https://github.com/arshiajacki/NavaGet/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/arshiajacki/NavaGet?label=release&color=d6336c"></a>
  <img alt="Chrome and Firefox" src="https://img.shields.io/badge/browsers-Chrome%20%C2%B7%20Firefox-5c7cfa">
  <img alt="Windows, macOS and Linux" src="https://img.shields.io/badge/OS-Windows%20%C2%B7%20macOS%20%C2%B7%20Linux-20c997">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-868e96"></a>
</p>

<p align="center">
  <b>English</b> · <a href="README.fa.md">فارسی</a>
</p>

NavaGet puts a **Download** button on the video you are watching. Click it, pick a quality, and the file is saved to your computer: no copying links, no converter websites, no ads.

Under the hood it is a browser extension talking to a small helper program that runs [yt-dlp](https://github.com/yt-dlp/yt-dlp) and [FFmpeg](https://ffmpeg.org) on your own machine. Nothing goes through a third-party server.

## Features

- **A button on the video.** Shows up on the video in the page, also in feeds with many videos, and follows the one you are watching.
- **Every quality and format.** Up to 4K and beyond, as MP4, WEBM or MKV, with the real file size before you start. MP4 rows prefer H.264, so the file plays everywhere.
- **Audio only.** MP3, M4A or OPUS in one click.
- **Audio track and subtitles.** Picks the original language by default instead of an auto-dubbed track, and lets you choose another. Subtitles download as `.srt`, with the video or on their own.
- **Downloads keep going.** Leave the page or open another video: the download continues in the background. Pause, resume or cancel from the toolbar icon, which shows the progress.
- **Whole YouTube playlists.** Open a video inside a playlist, or click the toolbar icon on the playlist page: choose the videos, pick one quality for all, and they are saved one by one, numbered, in a folder named after the playlist. Running it again downloads only what is missing.
- **Live streams.** Record a live stream and stop it when you like; what was recorded is saved as MP4.
- **Your logins work.** For videos that need a sign-in, NavaGet can use the browser's session for that site, after you allow it.
- **Made for restricted networks.** Sends downloads through your VPN or proxy (SOCKS5 or HTTP, with a port finder), while chosen sites, such as Iranian ones, go direct.
- **English and Persian**, including right-to-left layout.

| Pick a quality | Keeps going in the background |
|---|---|
| ![The quality list opened from the button on a video](docs/images/panel-en.png) | ![The button showing download progress](docs/images/progress-en.png) |

## Supported sites

The button appears on **YouTube, Instagram, TikTok, Facebook, X (Twitter), Reddit, Twitch, Kick, Vimeo, Dailymotion, Pinterest and Aparat**.

On any other site, click the NavaGet icon in the toolbar: it works with most of [the sites yt-dlp knows](https://github.com/yt-dlp/yt-dlp/blob/master/supportedsites.md), and with many ordinary pages that have a video in them. Not every site on that list works all the time: some need a login or a certain country, some block downloaders, and a few are broken until yt-dlp catches up. Sites locked with DRM, such as Netflix and Spotify, never work. On a page with several videos, you get the first one.

## Install

1. Download the package for your system from the [latest release](https://github.com/arshiajacki/NavaGet/releases/latest): `NavaGet-windows.zip`, `NavaGet-mac.zip` or `NavaGet-linux.zip`. Each one already contains yt-dlp, FFmpeg and Deno, so there is nothing else to install.
2. Unzip it and run the setup:
   - **Windows:** double-click `setup.bat`.
   - **macOS and Linux:** open a terminal in the unzipped `NavaGet` folder and run `sh setup.sh`. No `sudo` needed.

   It installs for your user only and prints the folder of the extension at the end.
3. Add the extension to your browser:
   - **Chrome:** open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose the folder that setup printed. Do not delete that folder later; the browser loads the extension from it.
   - **Firefox 140 or newer:** drag `NavaGet-firefox.xpi` from the package into a Firefox window and click **Add**. The same setup serves both browsers.

To **update**, run the setup of the new package the same way and press **Reload** on the extension in `chrome://extensions`. yt-dlp updates itself once a day.

To **uninstall**, run `setup/uninstall.ps1` (Windows, right-click > *Run with PowerShell*) or `sh setup/uninstall.sh` (macOS, Linux), then remove the extension from the browser.

Supported systems: Windows 10 and 11 (64-bit), macOS on Apple silicon and Intel, Linux on x86-64.

## Settings

Open them from the toolbar icon, or from the extension's details page.

- **Save folder:** empty means your system's Downloads folder.
- **VPN and proxy:** off (direct, also right for a VPN in TUN mode), automatic (reads the browser or system proxy) or manual. *Find port* looks for the local port your VPN app opened, and *Test connection* opens YouTube through it.
  A VPN that is only a browser extension does not work with NavaGet, because the download runs outside the browser. Use the VPN's desktop app, or a program that opens a local port, such as v2rayN.
- **Route for each site:** which sites skip the proxy. Iranian sites go direct by default.
- **Language:** English, Persian, or the same as the browser.

## How it works

```
 browser tab            extension              helper program (your computer)
 ───────────           ───────────            ───────────────────────────────
 Download button  ──▶  background.js  ──▶  host.js on Deno  ──▶  yt-dlp + FFmpeg ──▶ file
                  ◀──  progress, list ◀──   (native messaging)
```

The extension never sends command-line arguments: it only says which row of the format list you picked, and the helper builds the yt-dlp command itself. Cookies, when you allow them for a site, are written to a temporary file that is deleted when the download ends.

## Troubleshooting

| You see | Do this |
|---|---|
| *The helper program was not found* | Run the setup again, then press Reload on the extension. |
| *Could not connect* | Check that your VPN is on and is a desktop app, not only a browser extension, or set the proxy port in the settings (*Find port* helps). |
| *This video needs a login* | Sign in to the site in the same browser, then allow NavaGet to use the login when it asks. |
| No button on a video | Use the toolbar icon instead; it works on most pages with a video yt-dlp can find. |

## Build from source

See [CONTRIBUTING.md](CONTRIBUTING.md) for the project layout, the tests and how to build the packages.

## Legal

NavaGet is a tool. Download only what you have the right to download, and respect each site's terms of service and the copyright of the people who made the videos. NavaGet does not download DRM-protected content.

## Credits and license

NavaGet is released under the [MIT license](LICENSE).

The packages include [yt-dlp](https://github.com/yt-dlp/yt-dlp) (Unlicense), [FFmpeg](https://ffmpeg.org) (GPL builds) and [Deno](https://deno.com) (MIT). See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) for their licenses and where to get their source code.
