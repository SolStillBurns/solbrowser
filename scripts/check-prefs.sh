#!/usr/bin/env bash
# Signale les prefs Firefox réglées dans sol.cfg qui n'existent plus dans l'arbre source.
# Les prefs propres à Sol (préfixe sol.) sont ignorées.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="${1:?chemin vers les sources Firefox}"
CFG="$ROOT/src/browser/sol-settings/sol.cfg"

list_prefs() {
  # Appels pref("x", ...), lockPref("x", ...), defaultPref("x", ...)
  grep -oE '(lockPref|defaultPref|pref)\("[^"]+"' "$CFG" | cut -d'"' -f2
  # Clés des objets de profils : lignes du type   "x": valeur,
  grep -oE '^[[:space:]]+"[A-Za-z0-9_.-]+":' "$CFG" | cut -d'"' -f2
}

missing=0
while read -r pref; do
  [[ -z "$pref" || "$pref" == sol.* ]] && continue
  if ! grep -rqF "\"$pref\"" "$SRC/modules/libpref" "$SRC/browser/app/profile" 2>/dev/null \
     && ! grep -qF "name: $pref" "$SRC/modules/libpref/init/StaticPrefList.yaml" 2>/dev/null; then
    echo "Pref introuvable dans cette version : $pref"
    missing=1
  fi
done < <(list_prefs | sort -u)
[[ $missing -eq 0 ]] && echo "Toutes les prefs existent."
exit 0
