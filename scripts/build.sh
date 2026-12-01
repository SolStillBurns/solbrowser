#!/usr/bin/env bash
# Usage : scripts/build.sh <linux|macos|windows>
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PLATFORM="${1:?plateforme : linux, macos ou windows}"
VERSION="$(jq -r .firefox "$ROOT/version.json")"
SRC="$ROOT/build/firefox-${VERSION}"

"$ROOT/scripts/prepare.sh" "$PLATFORM"
cd "$SRC"
./mach --no-interactive bootstrap --application-choice browser
./mach build
./mach package

# Place les réglages Sol à côté du binaire (autoconfig + policies).
DIST="$(ls -d obj-*/dist/sol-browser 2>/dev/null || ls -d obj-*/dist/firefox)"
cp browser/sol-settings/autoconfig.js "$DIST/defaults/pref/"
cp browser/sol-settings/sol.cfg "$DIST/"
cp browser/sol-settings/policies.json "$DIST/distribution/"
echo "Build terminé : $DIST"
