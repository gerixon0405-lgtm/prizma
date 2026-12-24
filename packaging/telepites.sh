#!/bin/bash
# Installs Prizma for your own account:       ./telepites.sh
# Removes it (your profiles stay):            ./telepites.sh --remove
# The browser runs this to update itself:     ./telepites.sh --update [--restart]
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; APP="${HOME:?}/.local/opt/prizma"; DATA="${XDG_DATA_HOME:-$HOME/.local/share}"; ICON="$DATA/icons/hicolor/256x256/apps/prizma.png"
say() { case "${LC_ALL:-${LC_MESSAGES:-${LANG:-}}}" in hu*) echo "$2" ;; *) echo "$1" ;; esac; }
running() { local e; for e in /proc/[0-9]*/exe; do [ "$(readlink "$e" 2>/dev/null)" = "$APP/prizma" ] && return 0; done; return 1; }
if [ "${1:-}" = --update ]; then for _ in $(seq 300); do running || break; sleep .2; done; fi
if running; then say "Prizma is running. Close it, then try again." "A Prizma éppen fut. Zárd be, majd próbáld újra."; exit 1; fi
if [ "${1:-}" = --remove ]; then rm -rf "$APP"; rm -f "$HOME/.local/bin/prizma" "$DATA/applications/prizma.desktop" "$ICON"; say "Removed. Your profiles are still here: $DATA/prizma" "Eltávolítva. A profiljaid itt maradtak: $DATA/prizma"; exit; fi
mkdir -p "$HOME/.local/opt" "$HOME/.local/bin" "$DATA/applications" "$(dirname "$ICON")"
if [ "$HERE" != "$APP.uj" ]; then rm -rf "$APP.uj"; cp -r "$HERE" "$APP.uj"; fi
# whole folders are swapped, so a failure never leaves half a browser behind
rm -rf "$APP.regi"; if [ -d "$APP" ]; then mv "$APP" "$APP.regi"; fi
mv "$APP.uj" "$APP" || { mv "$APP.regi" "$APP"; exit 1; }
rm -rf "$APP.regi"
ln -sf "$APP/prizma" "$HOME/.local/bin/prizma"; cp "$APP/prizma.png" "$ICON"
# xdg-settings does not understand quotes, so only a path that cannot do without gets them
case "$APP" in *[!A-Za-z0-9/._-]*) RUN="\"$APP/prizma\"" ;; *) RUN="$APP/prizma" ;; esac
cat > "$DATA/applications/prizma.desktop" <<D
[Desktop Entry]
Type=Application
Name=Prizma
GenericName=Web Browser
GenericName[hu]=Webböngésző
GenericName[de]=Webbrowser
GenericName[es]=Navegador web
GenericName[fr]=Navigateur web
Exec=$RUN %U
Icon=$APP/prizma.png
StartupWMClass=prizma
Categories=Network;WebBrowser;
MimeType=text/html;application/xhtml+xml;application/pdf;image/svg+xml;image/webp;image/avif;image/png;image/jpeg;image/gif;text/xml;application/xml;application/json;multipart/related;x-scheme-handler/http;x-scheme-handler/https;
Actions=privat;

[Desktop Action privat]
Name=Private window
Name[hu]=Privát ablak
Name[de]=Privates Fenster
Name[es]=Ventana privada
Name[fr]=Fenêtre privée
Exec=$RUN --prizma-incognito
D
update-desktop-database "$DATA/applications" 2>/dev/null || true
if [ "${2:-}" = --restart ]; then exec "$APP/prizma"; fi
say "Done. Look for Prizma among your applications, or start it with: prizma" "Kész. Keresd a Prizmát az alkalmazások között, vagy indítsd így: prizma"
