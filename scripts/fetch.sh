#!/usr/bin/env bash
# Télécharge et vérifie les sources de Firefox à la version figée dans version.json.
# Usage : scripts/fetch.sh [--latest]
# --latest (ou un champ firefox vide) met d'abord version.json à jour avec la dernière version stable.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [[ "${1:-}" == "--latest" || -z "$(jq -r .firefox version.json)" ]]; then
  latest="$(curl -fsSL https://product-details.mozilla.org/1.0/firefox_versions.json | jq -r .LATEST_FIREFOX_VERSION)"
  echo "Dernière version stable : $latest"
  jq --arg v "$latest" '.firefox = $v | .sha256 = ""' version.json > version.json.tmp && mv version.json.tmp version.json
fi

VERSION="$(jq -r .firefox version.json)"
EXPECTED="$(jq -r .sha256 version.json)"
BASE="https://archive.mozilla.org/pub/firefox/releases/${VERSION}/source"
TARBALL="firefox-${VERSION}.source.tar.xz"

mkdir -p build
if [[ ! -f "build/${TARBALL}" ]]; then
  curl -fL --retry 3 -o "build/${TARBALL}" "${BASE}/${TARBALL}"
fi

ACTUAL="$(sha256sum "build/${TARBALL}" | cut -d' ' -f1)"
if [[ -z "$EXPECTED" ]]; then
  # Premier téléchargement d'une version : on vérifie contre la liste SHA256SUMS de Mozilla, puis on fige la somme.
  curl -fsSL "https://archive.mozilla.org/pub/firefox/releases/${VERSION}/SHA256SUMS" \
    | grep " source/${TARBALL}\$" | cut -d' ' -f1 > build/expected.sha256
  EXPECTED="$(cat build/expected.sha256)"
  jq --arg s "$EXPECTED" '.sha256 = $s' version.json > version.json.tmp && mv version.json.tmp version.json
fi
if [[ "$ACTUAL" != "$EXPECTED" ]]; then
  echo "Somme de contrôle invalide pour ${TARBALL}" >&2
  exit 1
fi

rm -rf "build/firefox-${VERSION}"
tar -xJf "build/${TARBALL}" -C build
echo "Sources prêtes dans build/firefox-${VERSION}"
