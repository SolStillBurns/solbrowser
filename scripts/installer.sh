#!/usr/bin/env bash
# Crée l'installeur Windows (setup .exe) à partir du paquet zip, sans recompiler.
# Usage, dans le terminal MozillaBuild, après scripts/build.sh windows :  bash scripts/installer.sh
set -euo pipefail
source "$(dirname "$0")/common.sh"
cd "$(firefox_src)"

ZIP="$(ls "$PWD"/obj-*/dist/solbrowser-*.win64.zip 2>/dev/null | head -1)"
[[ -n "$ZIP" ]] || { echo "Paquet zip introuvable : lancer d'abord scripts/build.sh windows" >&2; exit 1; }

# Firefox 161 n'a plus de cible « installer » à la racine : on appelle celle du dossier de
# l'installeur Windows, qui a besoin du chemin du zip (ZIP_IN, au format Windows).
ZIP_IN="$(cygpath -m "$ZIP")" ./mach build -C browser/installer/windows installer

EXE="$(ls obj-*/dist/*.installer.exe 2>/dev/null | head -1)"
[[ -n "$EXE" ]] || { echo "L'installeur n'a pas été créé" >&2; exit 1; }
echo "Installeur : $PWD/$EXE"
