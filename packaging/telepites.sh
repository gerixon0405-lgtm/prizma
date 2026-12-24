#!/bin/bash
# A Prizma telepítése a saját fiókodba:              ./telepites.sh
# Eltávolítás (a profilok megmaradnak):              ./telepites.sh --remove
# Ezt futtatja a böngésző is, amikor frissíti magát: ./telepites.sh --update [--restart]
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; APP="${HOME:?}/.local/opt/prizma"; DATA="${XDG_DATA_HOME:-$HOME/.local/share}"; ICON="$DATA/icons/hicolor/256x256/apps/prizma.png"
running() { local e; for e in /proc/[0-9]*/exe; do [ "$(readlink "$e" 2>/dev/null)" = "$APP/prizma" ] && return 0; done; return 1; }
if [ "${1:-}" = --update ]; then for _ in $(seq 300); do running || break; sleep .2; done; fi
if running; then echo "A Prizma éppen fut. Zárd be, majd próbáld újra."; exit 1; fi
if [ "${1:-}" = --remove ]; then rm -rf "$APP"; rm -f "$HOME/.local/bin/prizma" "$DATA/applications/prizma.desktop" "$ICON"; echo "Eltávolítva. A profiljaid itt maradtak: $DATA/prizma"; exit; fi
mkdir -p "$HOME/.local/opt" "$HOME/.local/bin" "$DATA/applications" "$(dirname "$ICON")"
if [ "$HERE" != "$APP.uj" ]; then rm -rf "$APP.uj"; cp -r "$HERE" "$APP.uj"; fi
# whole folders are swapped, so a failure never leaves half a browser behind
rm -rf "$APP.regi"; if [ -d "$APP" ]; then mv "$APP" "$APP.regi"; fi
mv "$APP.uj" "$APP" || { mv "$APP.regi" "$APP"; exit 1; }
rm -rf "$APP.regi"
ln -sf "$APP/prizma" "$HOME/.local/bin/prizma"; cp "$APP/prizma.png" "$ICON"
cat > "$DATA/applications/prizma.desktop" <<D
[Desktop Entry]
Type=Application
Name=Prizma
GenericName=Webböngésző
Exec="$APP/prizma" %U
Icon=$APP/prizma.png
StartupWMClass=prizma
Categories=Network;WebBrowser;
MimeType=text/html;x-scheme-handler/http;x-scheme-handler/https;
Actions=privat;

[Desktop Action privat]
Name=Privát ablak
Exec="$APP/prizma" --prizma-incognito
D
update-desktop-database "$DATA/applications" 2>/dev/null || true
if [ "${2:-}" = --restart ]; then exec "$APP/prizma"; fi
echo "Kész. Keresd a Prizmát az alkalmazások között, vagy indítsd így: prizma"
