#!/bin/sh
# Installs NavaGet's helper for the current user on macOS or Linux: no sudo, nothing outside the home folder.
# Run from the unzipped package:  sh setup.sh
set -e
SRC=$(cd "$(dirname "$0")" && pwd)
NAME=com.smart.video_downloader
ARCH=$(uname -m)
[ "$ARCH" = aarch64 ] && ARCH=arm64
[ "$ARCH" = amd64 ] && ARCH=x86_64

case "$(uname -s)" in
  Darwin) DEST="$HOME/Library/Application Support/NavaGet" ;;
  Linux) DEST="${XDG_DATA_HOME:-$HOME/.local/share}/navaget" ;;
  *) echo "This installer is for macOS and Linux. On Windows, run setup.bat."; exit 1 ;;
esac

for d in bin host plugins extension; do
  [ -d "$SRC/$d" ] || { echo "Missing folder in the package: $d"; exit 1; }
done
[ -d "$SRC/bin/$ARCH" ] || { echo "This package has no programs for this processor ($ARCH)."; exit 1; }

# Copied over rather than replaced: Chrome remembers the extension folder's path across updates.
# A running helper (browser open) keeps its programs busy: Linux refuses to overwrite them ("Text file busy").
# Removing them first is allowed; the running copy keeps its old file until it exits.
rm -rf "$DEST/bin"
mkdir -p "$DEST/bin"
for d in host plugins extension; do
  mkdir -p "$DEST/$d"
  cp -R "$SRC/$d/." "$DEST/$d/"
done
cp "$SRC/bin/yt-dlp" "$DEST/bin/"
cp "$SRC/bin/$ARCH/"* "$DEST/bin/"
chmod +x "$DEST/bin/"* "$DEST/host/host.sh"
# Files from an unzipped download are quarantined on macOS, and quarantined programs are blocked from running.
if [ "$(uname -s)" = Darwin ]; then xattr -dr com.apple.quarantine "$DEST" 2>/dev/null || true; fi

EXT_ID=$(tr -d ' \r\n' < "$SRC/setup/extension-id.txt")
FIREFOX_ID=$(tr -d ' \r\n' < "$SRC/setup/firefox-id.txt")
HOST=$(printf '%s' "$DEST/host/host.sh" | sed 's/\\/\\\\/g; s/"/\\"/g')
FOUND=""

write_manifest() { # $1 folder, $2 the line naming who may connect
  mkdir -p "$1"
  printf '{\n  "name": "%s",\n  "description": "NavaGet helper",\n  "path": "%s",\n  "type": "stdio",\n  %s\n}\n' "$NAME" "$HOST" "$2" > "$1/$NAME.json"
}
# $1 the browser's own folder, $2 its manifests subfolder, $3 "always" to write even before the browser first ran.
chromium() {
  if [ "$3" = always ] || [ -d "$1" ]; then
    write_manifest "$1/$2" "\"allowed_origins\": [\"chrome-extension://$EXT_ID/\"]"
    FOUND="$FOUND
  $1"
  fi
}
firefox() {
  if [ "$3" = always ] || [ -d "$1" ]; then
    write_manifest "$1/$2" "\"allowed_extensions\": [\"$FIREFOX_ID\"]"
    FOUND="$FOUND
  $1"
  fi
}

if [ "$(uname -s)" = Darwin ]; then
  SUP="$HOME/Library/Application Support"
  chromium "$SUP/Google/Chrome" NativeMessagingHosts always
  chromium "$SUP/Google/Chrome Beta" NativeMessagingHosts
  chromium "$SUP/Chromium" NativeMessagingHosts
  chromium "$SUP/BraveSoftware/Brave-Browser" NativeMessagingHosts
  chromium "$SUP/Microsoft Edge" NativeMessagingHosts
  firefox "$SUP/Mozilla" NativeMessagingHosts always
else
  CONF="${XDG_CONFIG_HOME:-$HOME/.config}"
  chromium "$CONF/google-chrome" NativeMessagingHosts always
  chromium "$CONF/google-chrome-beta" NativeMessagingHosts
  chromium "$CONF/chromium" NativeMessagingHosts
  chromium "$CONF/BraveSoftware/Brave-Browser" NativeMessagingHosts
  chromium "$CONF/BraveSoftware/Brave-Origin" NativeMessagingHosts
  chromium "$CONF/microsoft-edge" NativeMessagingHosts
  firefox "$HOME/.mozilla" native-messaging-hosts always
  firefox "$HOME/snap/firefox/common/.mozilla" native-messaging-hosts
fi

echo ""
echo "Helper installed in: $DEST"
echo "Registered for:$FOUND"
echo ""
if [ -f "$SRC/NavaGet-firefox.xpi" ]; then
  echo "Firefox: drag this file into a Firefox window and click Add:"
  echo "  $SRC/NavaGet-firefox.xpi"
  echo ""
fi
echo "Chrome:"
echo "  1. Open chrome://extensions"
echo "  2. Turn on Developer mode (top corner)"
echo "  3. Click \"Load unpacked\" and choose this folder:"
echo "     $DEST/extension"
echo ""
echo "Do not delete that folder: the browser loads the extension and its helper from there."
