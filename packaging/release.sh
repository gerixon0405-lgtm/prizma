#!/bin/bash
# Publishes a new version; everybody running Prizma gets it within a few hours:  packaging/release.sh 1.2.0 "What is new"
# Needs gh signed in, and the tools listed at the top of build-windows.sh for the Windows installer.
set -euo pipefail
cd "$(dirname "$0")/.."
V="${1:?Give the version, like 1.2.0}"; NOTES="${2:?Say what is new}"
[[ $V =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "The version has to be three numbers, like 1.2.0"; exit 1; }
sed -i "0,/^version = .*/s//version = \"$V\"/" Cargo.toml packaging/setup/Cargo.toml
sed -i -E "s/^((FILE|PRODUCT)VERSION) .*/\1 ${V//./,},0/; s/(VALUE \"(File|Product)Version\", ).*/\1\"$V\"/" packaging/setup/setup.rc
cargo test --release --lib
packaging/build-linux.sh
packaging/build-windows.sh
git add -A; git diff --cached --quiet || git commit -m "Prizma $V" -m "$NOTES"
git tag "v$V"; git push origin HEAD "v$V"
gh release create "v$V" PrizmaSetup.exe prizma-linux-x64.tar.xz --title "Prizma $V" --notes "$NOTES"
