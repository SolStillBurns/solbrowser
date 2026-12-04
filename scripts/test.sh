#!/usr/bin/env bash
# Lance les tests automatiques de Sol (îlots, Brûler, onglets qui expirent, fenêtre Tor, pages Sol).
# Usage : bash scripts/test.sh <windows|linux>
# La première fois, recompile avec les tests activés (SOL_TESTS=1), ce qui prend un moment.
set -euo pipefail
source "$(dirname "$0")/common.sh"
PLATFORM="${1:?plateforme : windows ou linux}"
SOL_TESTS=1 SOL_LOCALE=en-US "$ROOT/scripts/build.sh" "$PLATFORM"
cd "$(firefox_src)"
./mach mochitest browser/components/islands browser/components/sol
