#!/usr/bin/env bash
# Applique patches/series, copie src/ et settings/ dans l'arbre Firefox, choisit le mozconfig.
# Usage : scripts/prepare.sh <linux|macos|windows>
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PLATFORM="${1:?plateforme : linux, macos ou windows}"
VERSION="$(jq -r .firefox "$ROOT/version.json")"
SRC="$ROOT/build/firefox-${VERSION}"
[[ -d "$SRC" ]] || { echo "Lancer d'abord scripts/fetch.sh" >&2; exit 1; }

cd "$SRC"
while read -r patch; do
  [[ -z "$patch" || "$patch" == \#* ]] && continue
  echo "Patch : $patch"
  patch -p1 --forward --no-backup-if-mismatch < "$ROOT/patches/$patch"
done < "$ROOT/patches/series"

# Fichiers ajoutés tels quels (nouveaux composants, branding).
cp -r "$ROOT/src/." "$SRC/"

# Réglages verrouillés : autoconfig + policies, embarqués dans le paquet final.
mkdir -p "$SRC/browser/app/profile" "$SRC/browser/sol-settings"
cp "$ROOT/settings/sol.cfg" "$SRC/browser/sol-settings/"
cp "$ROOT/settings/autoconfig.js" "$SRC/browser/sol-settings/"
cp "$ROOT/settings/policies.json" "$SRC/browser/sol-settings/"


cat "$ROOT/mozconfigs/common" "$ROOT/mozconfigs/$PLATFORM" > "$SRC/mozconfig"

# Vérifie que les prefs Firefox qu'on règle existent encore dans cette version.
"$ROOT/scripts/check-prefs.sh" "$SRC"
echo "Arbre prêt : $SRC"
