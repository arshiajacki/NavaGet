#!/bin/sh
# Removes NavaGet's helper for this user on macOS or Linux. The extension itself is removed in the browser.
NAME=com.smart.video_downloader
case "$(uname -s)" in
  Darwin)
    SUP="$HOME/Library/Application Support"
    DEST="$SUP/NavaGet"
    for b in "$SUP/Google/Chrome" "$SUP/Google/Chrome Beta" "$SUP/Chromium" "$SUP/BraveSoftware/Brave-Browser" "$SUP/Microsoft Edge" "$SUP/Mozilla"; do
      rm -f "$b/NativeMessagingHosts/$NAME.json"
    done
    ;;
  Linux)
    DEST="${XDG_DATA_HOME:-$HOME/.local/share}/navaget"
    CONF="${XDG_CONFIG_HOME:-$HOME/.config}"
    for b in "$CONF/google-chrome" "$CONF/google-chrome-beta" "$CONF/chromium" "$CONF/BraveSoftware/Brave-Browser" "$CONF/BraveSoftware/Brave-Origin" "$CONF/microsoft-edge"; do
      rm -f "$b/NativeMessagingHosts/$NAME.json"
    done
    rm -f "$HOME/.mozilla/native-messaging-hosts/$NAME.json" "$HOME/snap/firefox/common/.mozilla/native-messaging-hosts/$NAME.json"
    ;;
  *) echo "This is for macOS and Linux."; exit 1 ;;
esac
# Only the folder setup.sh made, by its exact name.
case "$DEST" in */NavaGet|*/navaget) rm -rf "$DEST" ;; esac
echo "Removed. Now remove the extension at chrome://extensions or about:addons."
