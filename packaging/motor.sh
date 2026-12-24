#!/bin/bash
# Letölti a böngésző motorját (CEF) H.264- és AAC-dekóderrel. A hivatalos csomagból ezek hiányoznak, nélkülük nem megy a Twitch és az élő YouTube.
# Forrás: https://github.com/anomalyco/cef-builds, nyilvános építés: https://github.com/Brendonovich/cef-builds/actions/runs/48451209147
set -euo pipefail
cd "$(dirname "$0")/.."
V=158.0.7; FULL="$V+g8900448+chromium-158.0.8127.108"; OUT=target/cef/$V
fetch() { # <platform> <folder> <sha256>: a changed file must never get into the browser, so the fingerprint is fixed here
  local name="cef_binary_${FULL}_$1_minimal" dir="$OUT/$2"
  [ "$(cat "$dir/.motor" 2>/dev/null)" = "$3" ] && return
  mkdir -p "$OUT/le"
  curl -fL --retry 3 -sS -o "$OUT/le/$1.tar.bz2" "https://github.com/anomalyco/cef-builds/releases/download/${FULL//+/%2B}/${name//+/%2B}.tar.bz2"
  echo "$3  $OUT/le/$1.tar.bz2" | sha256sum -c -
  rm -rf "$dir.uj"; mkdir -p "$dir.uj"; tar -xjf "$OUT/le/$1.tar.bz2" -C "$dir.uj" --strip-components=1
  # the layout the cef crate expects: everything next to the library
  mv "$dir.uj"/Release/* "$dir.uj"/Resources/* "$dir.uj"/; rmdir "$dir.uj"/Release "$dir.uj"/Resources
  printf '{ "type": "minimal", "name": "%s.tar.bz2", "sha1": "%s" }\n' "$name" "$(sha1sum "$OUT/le/$1.tar.bz2" | cut -d' ' -f1)" > "$dir.uj/archive.json"
  echo "$3" > "$dir.uj/.motor"; rm -rf "$dir"; mv "$dir.uj" "$dir"; rm "$OUT/le/$1.tar.bz2"
}
fetch linux64 cef_linux_x86_64 660cb52d5e8436c417173f503ef0ad0ebbb68bac2bd95da28665da672d2d6ff8 & A=$!
fetch windows64 cef_windows_x86_64 c489f316efc1eab60e2d3c7b5af6b6431d1216581d21dfd0e54ff6e6248e32a7 & B=$!
wait $A; wait $B; rmdir "$OUT/le" 2>/dev/null || true
