#!/bin/bash
# Új verzió kiadása; mindenki, akinél fut a Prizma, néhány órán belül megkapja:  packaging/release.sh 1.2.0 "Mi változott"
# Kell hozzá: bejelentkezett gh, a Windows-telepítőhöz pedig a build-windows.sh elején felsorolt eszközök.
set -euo pipefail
cd "$(dirname "$0")/.."
V="${1:?Add meg a verziót, például 1.2.0}"; NOTES="${2:?Írd le, mi változott}"
[[ $V =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "A verzió három szám legyen, például 1.2.0"; exit 1; }
sed -i "0,/^version = .*/s//version = \"$V\"/" Cargo.toml packaging/setup/Cargo.toml
sed -i -E "s/^((FILE|PRODUCT)VERSION) .*/\1 ${V//./,},0/; s/(VALUE \"(File|Product)Version\", ).*/\1\"$V\"/" packaging/setup/setup.rc
cargo test --release --lib
packaging/build-linux.sh
packaging/build-windows.sh
git add -A; git diff --cached --quiet || git commit -m "Prizma $V" -m "$NOTES"
git tag "v$V"; git push origin HEAD "v$V"
gh release create "v$V" PrizmaSetup.exe prizma-linux-x64.tar.xz --title "Prizma $V" --notes "$NOTES"
