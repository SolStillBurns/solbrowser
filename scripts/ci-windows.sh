#!/usr/bin/env bash
# Build Windows en CI, lancé dans le bash de MozillaBuild (voir .github/workflows/build-windows.yml).
set -euo pipefail
# Outils de MozillaBuild (python, etc.), comme le fait start-shell.bat.
export PATH="/c/mozilla-build/bin:/c/mozilla-build/python3:/c/mozilla-build/python3/Scripts:$PATH"
cd "$(dirname "$0")/.."
echo "Dossier : $(pwd)"
scripts/fetch.sh
scripts/build.sh windows
