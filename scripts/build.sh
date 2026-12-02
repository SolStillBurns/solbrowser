#!/usr/bin/env bash
# Usage : scripts/build.sh <linux|windows|macos>
# Sous Windows : lancer depuis le terminal MozillaBuild (C:\mozilla-build\start-shell.bat).
set -euo pipefail
source "$(dirname "$0")/common.sh"
PLATFORM="${1:?plateforme : linux, windows ou macos}"

# Préparation refaite seulement si nos fichiers (src/, réglages, mozconfigs, branding, patches)
# ont changé depuis la dernière fois : le build reste incrémental après un « git pull ».
INPUTS_HASH="$(cd "$ROOT" && find src mozconfigs branding patches scripts/prepare.sh -type f -print0 \
  | sort -z | xargs -0 cat | sha256sum | cut -d' ' -f1)-$PLATFORM"
STAMP="$(firefox_src)/.sol-prepared"
if [[ "$(cat "$STAMP" 2>/dev/null)" != "$INPUTS_HASH" ]]; then
  "$ROOT/scripts/prepare.sh" "$PLATFORM"
  echo "$INPUTS_HASH" > "$STAMP"
fi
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
  # Relevé mémoire et disque toutes les 5 minutes dans le journal, pour le diagnostic.
  ( while sleep 300; do
      echo "[sol] $(date -u +%H:%M) mémoire : $(free -m 2>/dev/null | awk '/Mem:/{print $3"/"$2" Mo"} /Swap:/{print "swap "$3"/"$2" Mo"}' | tr '\n' ' ')disque : $(df -h . | awk 'NR==2{print $4" libres"}')"
    done ) &
  MONITOR=$!
  trap 'kill $MONITOR 2>/dev/null || true' EXIT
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
  # Installeur .exe en plus de l'archive zip.
  "$ROOT/scripts/installer.sh"
fi
if [[ "$PLATFORM" == "linux" ]]; then
  "$ROOT/scripts/appimage.sh"
fi
echo "Paquet : $(ls obj-*/dist/*.tar.* obj-*/dist/*.zip obj-*/dist/*.dmg 2>/dev/null | head -1)"
