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
BUILD_ARGS=()
if [[ -n "${SOL_JOBS:-}" ]]; then
  export CARGO_BUILD_JOBS="$SOL_JOBS"
  BUILD_ARGS+=(-j "$SOL_JOBS")
fi
# SOL_BUILD_TIMEOUT (secondes) arrête proprement la compilation avant la limite de GitHub,
# pour que le travail déjà fait soit sauvegardé et repris au lancement suivant.
if [[ -n "${SOL_BUILD_TIMEOUT:-}" ]]; then
  set +e
  timeout --signal=INT --kill-after=300 "$SOL_BUILD_TIMEOUT" ./mach build "${BUILD_ARGS[@]}"
  rc=$?
  set -e
  if [[ $rc -eq 124 || $rc -eq 137 ]]; then
    echo "::warning::Compilation pas encore finie (temps écoulé). Le travail fait est sauvegardé : relancer le workflow pour reprendre."
    exit 75
  fi
  [[ $rc -eq 0 ]] || exit $rc
else
  ./mach build "${BUILD_ARGS[@]}"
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
