#!/usr/bin/env bash
# Construit une AppImage Linux à partir du paquet produit par `mach package`.
# Usage : scripts/appimage.sh            (après scripts/build.sh linux)
set -euo pipefail
source "$(dirname "$0")/common.sh"
SRC="$(firefox_src)"
VERSION="$(firefox_version)"
ARCH="x86_64"

TARBALL="$(ls "$SRC"/obj-*/dist/sol-browser-*.tar.* 2>/dev/null | head -1)"
[[ -n "$TARBALL" ]] || { echo "Paquet Linux introuvable : lancer d'abord scripts/build.sh linux" >&2; exit 1; }

WORK="$ROOT/build/appimage"
APPDIR="$WORK/SolBrowser.AppDir"
rm -rf "$WORK" && mkdir -p "$APPDIR/usr/lib"
tar -xf "$TARBALL" -C "$APPDIR/usr/lib"        # donne usr/lib/sol-browser/

# Point d'entrée de l'AppImage.
cat > "$APPDIR/AppRun" <<'APPRUN'
#!/bin/sh
HERE="$(dirname "$(readlink -f "$0")")"
exec "$HERE/usr/lib/sol-browser/sol-browser" "$@"
APPRUN
chmod +x "$APPDIR/AppRun"

# Entrée de menu et icône.
cat > "$APPDIR/sol-browser.desktop" <<'DESKTOP'
[Desktop Entry]
Type=Application
Name=Sol Browser
GenericName=Navigateur web
Comment=Navigateur centré sur la vie privée
Exec=sol-browser %u
Icon=sol-browser
Terminal=false
Categories=Network;WebBrowser;
MimeType=text/html;text/xml;application/xhtml+xml;x-scheme-handler/http;x-scheme-handler/https;
StartupWMClass=sol-browser
DESKTOP
ICON="$(ls "$APPDIR"/usr/lib/sol-browser/browser/chrome/icons/default/default128.png 2>/dev/null | head -1)"
[[ -n "$ICON" ]] || { echo "Icône introuvable dans le paquet" >&2; exit 1; }
cp "$ICON" "$APPDIR/sol-browser.png"

# appimagetool : téléchargé une fois dans build/.
TOOL="$ROOT/build/appimagetool-${ARCH}.AppImage"
if [[ ! -x "$TOOL" ]]; then
  curl -fL --retry 3 -o "$TOOL" \
    "https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-${ARCH}.AppImage"
  chmod +x "$TOOL"
fi

OUT="$ROOT/build/SolBrowser-${VERSION}-${ARCH}.AppImage"
# --appimage-extract-and-run : marche aussi sans FUSE (CI, conteneurs).
ARCH="$ARCH" "$TOOL" --appimage-extract-and-run "$APPDIR" "$OUT"
echo "AppImage : $OUT"
