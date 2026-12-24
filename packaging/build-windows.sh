#!/bin/bash
# Builds PrizmaSetup.exe on Linux. Needs: rustup 1.98.1 + x86_64-pc-windows-msvc, cargo-xwin, llvm, wine, python3-pillow, xz.
set -euo pipefail
cd "$(dirname "$0")/.."
packaging/motor.sh
export PATH="$HOME/.cargo/bin:$PATH"
T=x86_64-pc-windows-msvc
export RUSTFLAGS="-C target-feature=+crt-static --remap-path-prefix=$HOME=" # no user name in the published program
export WINEPREFIX="${WINEPREFIX:-$PWD/target/wine}"
nice cargo +1.98.1 xwin build --release --lib --target $T
(cd packaging/setup && nice cargo +1.98.1 xwin build --release --target $T --target-dir ../../target/setup)
CEF=$(ls -d target/cef/*/cef_windows_x86_64 | tail -1); D=target/dist/Prizma; SETUP=target/setup/$T/release/prizma-setup.exe
rm -rf $D; mkdir -p $D/locales
cp $CEF/{libcef,chrome_elf,d3dcompiler_47,dxcompiler,vk_swiftshader,vulkan-1}.dll $CEF/{vk_swiftshader_icd.json,icudtl.dat,resources.pak,chrome_100_percent.pak,chrome_200_percent.pak,v8_context_snapshot.bin,CREDITS.html} $D/
cp $CEF/locales/{en-US,hu,de,es,fr}*.pak $D/locales/
cp target/$T/release/prizma.dll $D/
cp $CEF/bootstrap.exe $D/prizma.exe # CEF's sandbox launcher: loads the .dll of the same name
${WINE:-wine} $SETUP --stamp $D/prizma.exe
python3 packaging/setup/pack.py setup $SETUP $D PrizmaSetup.exe
