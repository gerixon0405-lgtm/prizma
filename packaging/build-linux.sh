#!/bin/bash
# Lefordítja a Prizmát, és összeállítja a letölthető Linux-csomagot: prizma-linux-x64.tar.xz
# --install: csomag helyett rögtön a saját fiókodba telepíti
set -euo pipefail
cd "$(dirname "$0")/.."
packaging/motor.sh
export RUSTFLAGS="--remap-path-prefix=$HOME=" # no user name in the published program
nice cargo build --release --bin prizma
R=target/release; D=target/dist/linux/prizma; mkdir -p target/dist/linux; rm -rf target/dist/linux/prizma; mkdir -p $D/locales
cp $R/{prizma,libvk_swiftshader.so,libvulkan.so.1,vk_swiftshader_icd.json,icudtl.dat,v8_context_snapshot.bin,CREDITS.html} $R/*.pak packaging/telepites.sh $D/
cp $R/locales/{hu,en-US}*.pak $D/locales/; cp ui/icon.png $D/prizma.png
strip -o $D/libcef.so $R/libcef.so # 1.5 GB -> about 250 MB
if [ "${1:-}" = --install ]; then exec $D/telepites.sh; fi
tar -C target/dist/linux -cf - --owner=0 --group=0 prizma | nice xz -T4 -6 > prizma-linux-x64.tar.xz
ls -lh prizma-linux-x64.tar.xz
