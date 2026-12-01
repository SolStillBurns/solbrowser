# Fonctions communes, chargées par les autres scripts.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PYTHON="$(command -v python3 || command -v python)"
json() { "$PYTHON" -I "$ROOT/scripts/versiontool.py" "$@"; }
firefox_version() { json get "$ROOT/version.json" firefox; }
firefox_src() { echo "$ROOT/build/firefox-$(firefox_version)"; }
