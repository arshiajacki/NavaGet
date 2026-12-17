# yt-dlp's built-in Aparat extractor needs og:title, which Aparat's pages no longer serve (checked with 2026.10.26).
# Aparat's JSON API still returns everything, so this plugin reads only that. Delete it once upstream is fixed.
import re

from yt_dlp.extractor.common import InfoExtractor
from yt_dlp.utils import ExtractorError, int_or_none, traverse_obj, url_or_none

_UNITS = {'کیلوبایت': 1024, 'مگابایت': 1024 ** 2, 'گیگابایت': 1024 ** 3, 'گیگ': 1024 ** 3, 'مگ': 1024 ** 2}


def _parse_persian_size(text):
    # The API gives sizes like "57.72 مگابایت".
    match = re.match(r'\s*([\d.]+)\s*(\S+)', str(text or ''))
    if not match or match.group(2) not in _UNITS:
        return None
    return int(float(match.group(1)) * _UNITS[match.group(2)])


class AparatApiIE(InfoExtractor):
    IE_NAME = 'aparat:api'
    _VALID_URL = r'https?://(?:www\.)?aparat\.com/(?:v/|video/video/embed/videohash/)(?P<id>[a-zA-Z0-9]+)'

    def _real_extract(self, url):
        video_id = self._match_id(url)
        data = self._download_json(
            f'https://www.aparat.com/api/fa/v1/video/video/show/videohash/{video_id}',
            video_id, query={'pr': 1, 'mf': 1})
        attrs = traverse_obj(data, ('data', 'attributes', {dict}))
        if not attrs:
            raise ExtractorError('Aparat returned no video data', expected=True)

        formats = []
        for item in traverse_obj(attrs, ('file_link_all', lambda _, v: v.get('profile'))):
            profile = item['profile']
            height = int_or_none(profile.rstrip('p'))
            for src in item.get('urls') or []:
                src = url_or_none(src)
                if src:
                    formats.append({
                        'url': src,
                        'format_id': profile,
                        'ext': 'mp4',
                        'protocol': 'https',
                        'height': height,
                        'filesize_approx': _parse_persian_size(item.get('size')),
                        # Aparat's progressive files carry both streams.
                        'vcodec': 'avc1',
                        'acodec': 'mp4a',
                    })
        if not formats:
            raise ExtractorError('Aparat returned no downloadable files', expected=True)

        return {
            'id': video_id,
            'title': attrs.get('title') or video_id,
            'description': attrs.get('description'),
            'duration': int_or_none(attrs.get('duration')),
            'thumbnail': url_or_none(attrs.get('big_poster')),
            'uploader': attrs.get('owner_username'),
            'formats': formats,
        }
