#!/usr/bin/env bash
# Usage : scripts/build.sh <linux|windows|macos>
# Sous Windows : lancer depuis le terminal MozillaBuild (C:\mozilla-build\start-shell.bat).
set -euo pipefail
source "$(dirname "$0")/common.sh"
PLATFORM="${1:?plateforme : linux, windows ou macos}"

# Sources de Firefox : téléchargées automatiquement si la version de version.json n'est pas
# encore là (par exemple après une mise à jour de sécurité récupérée avec git pull).
if [[ -z "$(firefox_version)" || ! -f "$(firefox_src)/.sol-sources-extracted" ]]; then
  "$ROOT/scripts/fetch.sh"
fi

# Traductions (français par défaut) : récupérées avant la configuration.
"$ROOT/scripts/l10n.sh" fetch

# Préparation refaite seulement si nos fichiers (src/, réglages, mozconfigs, branding, patches)
# ont changé depuis la dernière fois : le build reste incrémental après un « git pull ».
# Calculé en Python : sous Windows, les pipelines msys (find | xargs | sha256sum) plantent parfois (« cannot fork »).
INPUTS_HASH="$("$PYTHON" -I "$ROOT/scripts/versiontool.py" hash-inputs "$ROOT" \
  src mozconfigs branding patches scripts/prepare.sh scripts/sol-brandings.sh)-$PLATFORM-${SOL_LOCALE:-fr}-tests${SOL_TESTS:-0}"
STAMP="$(firefox_src)/.sol-prepared"
if [[ "$(cat "$STAMP" 2>/dev/null)" != "$INPUTS_HASH" ]]; then
  "$ROOT/scripts/prepare.sh" "$PLATFORM"
  echo "$INPUTS_HASH" > "$STAMP"
fi
cd "$(firefox_src)"
./mach --no-interactive bootstrap --application-choice browser --no-agentic-tools
# Nombre de compilations en parallèle : SOL_JOBS si fourni, sinon calculé d'après la mémoire
# (2,5 Go par tâche, un cœur laissé libre) pour que la machine reste utilisable pendant le build.
read -r AUTO_JOBS CPUS MEM_GB AUTO_CARGO < <("$PYTHON" -I "$ROOT/scripts/versiontool.py" auto-jobs)
JOBS="${SOL_JOBS:-$AUTO_JOBS}"
CARGO_JOBS="${SOL_CARGO_JOBS:-$(( AUTO_CARGO < JOBS ? AUTO_CARGO : JOBS ))}"
echo "[sol] $CPUS cœurs, $MEM_GB Go de mémoire : $JOBS compilations en parallèle, dont $CARGO_JOBS pour Rust (SOL_JOBS, SOL_CARGO_JOBS pour changer)"
export CARGO_BUILD_JOBS="$CARGO_JOBS"
export MOZ_PARALLEL_BUILD="$JOBS"
BUILD_ARGS=(-j "$JOBS")
# Sous Linux et macOS : priorité basse (processeur et disque), le reste du système reste fluide.
NICE=()
if command -v nice >/dev/null 2>&1 && [[ "$PLATFORM" != "windows" ]]; then
  NICE=(nice -n 10)
  if command -v ionice >/dev/null 2>&1; then
    NICE+=(ionice -c 3)
  fi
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
  timeout --signal=INT --kill-after=300 "$SOL_BUILD_TIMEOUT" "${NICE[@]}" ./mach build "${BUILD_ARGS[@]}"
  rc=$?
  set -e
  if [[ $rc -eq 124 || $rc -eq 137 ]]; then
    echo "::warning::Compilation pas encore finie (temps écoulé). Le travail fait est sauvegardé : relancer le workflow pour reprendre."
    exit 75
  fi
  [[ $rc -eq 0 ]] || exit $rc
else
  "${NICE[@]}" ./mach build "${BUILD_ARGS[@]}"
fi
# Tor pour la fenêtre Tor : copié dans dist/bin/tor avant l'empaquetage (SOL_NO_TOR=1 pour s'en passer).
DIST_BIN="$(ls -d obj-*/dist/bin | head -1)"
TOR_OUT="$DIST_BIN/tor"
if [[ "${SOL_NO_TOR:-}" == "1" || ! "$PLATFORM" =~ ^(windows|linux)$ ]]; then
  rm -rf "$TOR_OUT" && mkdir -p "$TOR_OUT"
  echo "Tor n'est pas inclus dans cette version de Sol." > "$TOR_OUT/LISEZMOI.txt"
else
  "$PYTHON" -I "$ROOT/scripts/tortool.py" fetch "$PLATFORM" "$ROOT/version.json" "$ROOT/build/tor" "$TOR_OUT"
fi
# uBlock Origin intégré : l'extension signée (addons.mozilla.org) est livrée avec Sol,
# installée au premier lancement sans téléchargement. Mises à jour ensuite par la boutique.
UBO_DIR="$DIST_BIN/distribution/extensions"
mkdir -p "$UBO_DIR"
if [[ ! -s "$UBO_DIR/uBlock0@raymondhill.net.xpi" ]]; then
  "$PYTHON" -I -c 'import sys, urllib.request; urllib.request.urlretrieve(sys.argv[1], sys.argv[2])' \
    "https://addons.mozilla.org/firefox/downloads/latest/ublock-origin/latest.xpi" \
    "$UBO_DIR/uBlock0@raymondhill.net.xpi"
fi
./mach package

LOCALE="${SOL_LOCALE:-fr}"
if [[ "$LOCALE" != "en-US" ]]; then
  # Paquet traduit (et installateur sous Windows) refait à partir du paquet anglais : quelques minutes.
  "$ROOT/scripts/l10n.sh" repack
elif [[ "$PLATFORM" == "windows" ]]; then
  "$ROOT/scripts/installer.sh"
fi
if [[ "$PLATFORM" == "windows" ]]; then
  # Signature de l'installateur, seulement si un certificat est configuré (voir scripts/sign.sh).
  "$ROOT/scripts/sign.sh"
fi
if [[ "$PLATFORM" == "linux" ]]; then
  "$ROOT/scripts/appimage.sh"
fi
echo "Paquets :"
find obj-*/dist -maxdepth 3 \( -name "solbrowser-*.zip" -o -name "solbrowser-*.tar.*" -o -name "*.installer.exe" \) -newer "$STAMP" 2>/dev/null || true
