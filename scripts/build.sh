#!/usr/bin/env bash
# Usage : scripts/build.sh <linux|windows|macos>
# Sous Windows : lancer depuis le terminal MozillaBuild (C:\mozilla-build\start-shell.bat).
set -euo pipefail
source "$(dirname "$0")/common.sh"
PLATFORM="${1:?plateforme : linux, windows ou macos}"

"$ROOT/scripts/prepare.sh" "$PLATFORM"
cd "$(firefox_src)"
./mach --no-interactive bootstrap --application-choice browser --no-agentic-tools
# SOL_JOBS limite le nombre de compilations en parallèle (utile quand la mémoire est juste).
if [[ -n "${SOL_JOBS:-}" ]]; then
  export CARGO_BUILD_JOBS="$SOL_JOBS"
  ./mach build -j "$SOL_JOBS"
else
  ./mach build
fi
./mach package

if [[ "$PLATFORM" == "windows" ]]; then
  # Installeur NSIS (setup.exe) en plus de l'archive zip.
  ./mach build installer
  echo "Installeur : $(ls obj-*/dist/install/sea/*.exe)"
fi
if [[ "$PLATFORM" == "linux" ]]; then
  "$ROOT/scripts/appimage.sh"
fi
echo "Paquet : $(ls obj-*/dist/*.tar.* obj-*/dist/*.zip obj-*/dist/*.dmg 2>/dev/null | head -1)"
