#!/usr/bin/env bash
# Remplace « Firefox » par « Sol » dans les noms de fonctions d'un fichier brandings.ftl
# (anglais ou traduit : seules les clés comptent). Les mentions vraies de Mozilla restent.
# Usage : scripts/sol-brandings.sh <chemin/brandings.ftl>
set -euo pipefail
FILE="${1:?fichier brandings.ftl}"
[[ -f "$FILE" ]] || { echo "Introuvable : $FILE" >&2; exit 1; }
sed -i -E \
  -e 's/^-screenshots-brand-name = .*/-screenshots-brand-name = Sol Screenshots/' \
  -e 's/^-translations-brand-name = .*/-translations-brand-name = Sol Translations/' \
  -e 's/^-firefox-suggest-brand-name = .*/-firefox-suggest-brand-name = Sol Suggest/' \
  -e 's/^-firefox-home-brand-name = .*/-firefox-home-brand-name = Sol Home/' \
  -e 's/^-firefoxview-brand-name = .*/-firefoxview-brand-name = Sol View/' \
  -e 's/^-firefoxlabs-brand-name = .*/-firefoxlabs-brand-name = Sol Labs/' \
  "$FILE"
grep -q '^-firefox-home-brand-name = Sol Home$' "$FILE" \
  || { echo "brandings.ftl non modifié : $FILE" >&2; exit 1; }
