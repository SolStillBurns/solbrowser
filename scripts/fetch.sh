#!/usr/bin/env bash
# Télécharge, vérifie et extrait les sources de Firefox à la version figée dans version.json.
# Usage : scripts/fetch.sh [--latest]
# --latest (ou un champ firefox vide) met d'abord version.json à jour avec la dernière version stable.
set -euo pipefail
source "$(dirname "$0")/common.sh"
cd "$ROOT"

if [[ "${1:-}" == "--latest" || -z "$(firefox_version)" ]]; then
  latest="$(json latest-firefox)"
  echo "Dernière version stable : $latest"
  json set version.json firefox "$latest"
  json set version.json sha256 ""
fi

json fetch-source "$ROOT/version.json" "$ROOT/build"
