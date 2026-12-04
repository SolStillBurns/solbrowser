#!/usr/bin/env bash
# Interface traduite (français par défaut) : récupère les traductions officielles de Firefox
# (dépôt mozilla-l10n/firefox-l10n) à la révision prévue par cette version de Firefox.
# Usage : scripts/l10n.sh fetch      (avant la compilation)
#         scripts/l10n.sh repack     (après « mach package » : paquet et installateur traduits)
# SOL_LOCALE choisit la langue (fr par défaut, en-US pour s'en passer).
set -euo pipefail
source "$(dirname "$0")/common.sh"
LOCALE="${SOL_LOCALE:-fr}"
L10N="$ROOT/build/l10n"
SRC="$(firefox_src)"
[[ "$LOCALE" != "en-US" ]] || exit 0

case "${1:-}" in
  fetch)
    REV="$("$PYTHON" -I -c 'import json, sys; print(json.load(open(sys.argv[1]))[sys.argv[2]]["revision"])' \
      "$SRC/browser/locales/l10n-changesets.json" "$LOCALE")"
    if [[ ! -d "$L10N/.git" ]]; then
      git clone --filter=blob:none --no-checkout https://github.com/mozilla-l10n/firefox-l10n.git "$L10N"
    fi
    git -C "$L10N" sparse-checkout set --no-cone "/$LOCALE/"
    if [[ "$(git -C "$L10N" rev-parse -q --verify HEAD 2>/dev/null || true)" != "$REV" ]]; then
      git -C "$L10N" fetch -q --filter=blob:none origin "$REV"
    fi
    git -C "$L10N" checkout -q --force "$REV"
    "$ROOT/scripts/sol-brandings.sh" "$L10N/$LOCALE/toolkit/toolkit/branding/brandings.ftl"
    echo "Traductions $LOCALE prêtes ($REV)"
    ;;
  repack)
    cd "$SRC"
    ./mach build -C browser/locales "installers-$LOCALE"
    ;;
  *)
    echo "Usage : scripts/l10n.sh fetch|repack" >&2
    exit 1
    ;;
esac
