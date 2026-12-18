# Third-party software

NavaGet's own code is under the [MIT license](LICENSE). The release packages also carry these programs, unchanged, as they are published by their authors. Each keeps its own license.

| Program | Used for | License | Source code |
|---|---|---|---|
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | reading formats and downloading | [Unlicense](https://github.com/yt-dlp/yt-dlp/blob/master/LICENSE); its standalone builds bundle Python and other parts listed in [THIRD_PARTY_LICENSES.txt](https://github.com/yt-dlp/yt-dlp/blob/master/THIRD_PARTY_LICENSES.txt) | [github.com/yt-dlp/yt-dlp](https://github.com/yt-dlp/yt-dlp) |
| [Deno](https://deno.com) | runs the helper program, and yt-dlp's JavaScript challenges | [MIT](https://github.com/denoland/deno/blob/main/LICENSE.md) | [github.com/denoland/deno](https://github.com/denoland/deno) |
| [FFmpeg](https://ffmpeg.org) and FFprobe | joining video and audio, converting formats, recording live streams | [GPL v3](https://www.gnu.org/licenses/gpl-3.0.html) builds (the `gpl` variants below) | [ffmpeg.org/download.html](https://ffmpeg.org/download.html#get-sources) |

FFmpeg builds in the packages, with the build scripts and exact sources each one was made from:

- Windows: [yt-dlp/FFmpeg-Builds](https://github.com/yt-dlp/FFmpeg-Builds)
- macOS: [Martin Riedl's FFmpeg builds](https://ffmpeg.martin-riedl.de)
- Linux: [BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds)

The extension's interface uses the [Vazirmatn](https://github.com/rastikerdar/vazirmatn) font by Saber Rastikerdar, unchanged, under the [SIL Open Font License 1.1](extension/ui/fonts/OFL.txt).

NavaGet runs these programs as separate processes and does not link to them. If you need the source of the exact FFmpeg build in a release and cannot get it from the links above, open an issue and it will be provided.
