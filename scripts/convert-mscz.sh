#!/usr/bin/env bash
# Converts every MuseScore file (.mscz, .mscx) in a folder to compressed
# MusicXML (.mxl) with the MuseScore command line.
# Usage: scripts/convert-mscz.sh IN_DIR [OUT_DIR]
# Set MSCORE to the MuseScore binary if it is not found automatically.
set -euo pipefail

in=${1:?usage: convert-mscz.sh IN_DIR [OUT_DIR]}
out=${2:-$in}
mkdir -p "$out"

find_mscore() {
  if [[ -n "${MSCORE:-}" ]]; then echo "$MSCORE"; return; fi
  for candidate in \
    "/Applications/MuseScore 4.app/Contents/MacOS/mscore" \
    "/Applications/MuseScore 3.app/Contents/MacOS/mscore" \
    "$HOME/Applications/MuseScore 4.app/Contents/MacOS/mscore"; do
    [[ -x "$candidate" ]] && { echo "$candidate"; return; }
  done
  for name in mscore4portable mscore4 musescore4 mscore musescore MuseScore4 MuseScore; do
    command -v "$name" >/dev/null 2>&1 && { command -v "$name"; return; }
  done
  for candidate in /opt/MuseScore*/bin/mscore* "$HOME"/Applications/MuseScore*.AppImage "$HOME"/Downloads/MuseScore*.AppImage; do
    [[ -x "$candidate" ]] && { echo "$candidate"; return; }
  done
  return 1
}

mscore=$(find_mscore) || { echo "MuseScore not found. Install MuseScore 4 or set MSCORE=/path/to/mscore." >&2; exit 1; }
# MuseScore needs a display on Linux; run headless when there is none.
if [[ "$(uname)" == Linux && -z "${DISPLAY:-}" ]]; then export QT_QPA_PLATFORM=offscreen; fi

converted=0 failed=0
shopt -s nullglob nocaseglob
for file in "$in"/*.mscz "$in"/*.mscx; do
  target="$out/$(basename "${file%.*}").mxl"
  if "$mscore" -o "$target" "$file" >/dev/null 2>&1 && [[ -s "$target" ]]; then
    echo "ok      $target"
    converted=$((converted + 1))
  else
    echo "failed  $file" >&2
    failed=$((failed + 1))
  fi
done
echo "$converted converted, $failed failed."
[[ $failed -eq 0 ]]
