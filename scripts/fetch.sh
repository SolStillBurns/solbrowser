#!/usr/bin/env bash
# Télécharge et vérifie les sources de Firefox à la version figée dans version.json.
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

VERSION="$(firefox_version)"
EXPECTED="$(json get version.json sha256)"
BASE="https://archive.mozilla.org/pub/firefox/releases/${VERSION}"
TARBALL="firefox-${VERSION}.source.tar.xz"

mkdir -p build
if [[ ! -f "build/${TARBALL}" ]]; then
  curl -fL --retry 3 -o "build/${TARBALL}" "${BASE}/source/${TARBALL}"
fi

if [[ -z "$EXPECTED" ]]; then
  # Première fois pour cette version : on vérifie contre SHA256SUMS de Mozilla, puis on fige la somme.
  EXPECTED="$(curl -fsSL "${BASE}/SHA256SUMS" | grep " source/${TARBALL}\$" | cut -d' ' -f1)"
  json set version.json sha256 "$EXPECTED"
fi
ACTUAL="$(sha256sum "build/${TARBALL}" | cut -d' ' -f1)"
if [[ "$ACTUAL" != "$EXPECTED" ]]; then
  echo "Somme de contrôle invalide pour ${TARBALL}" >&2
  exit 1
fi

rm -rf "build/firefox-${VERSION}"
tar -xJf "build/${TARBALL}" -C build
echo "Sources prêtes dans build/firefox-${VERSION}"
