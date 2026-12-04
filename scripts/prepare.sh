#!/usr/bin/env bash
# Applique patches/series, copie src/ dans l'arbre Firefox, branche nos composants, choisit le mozconfig.
# Usage : scripts/prepare.sh <linux|windows|macos>
set -euo pipefail
source "$(dirname "$0")/common.sh"
PLATFORM="${1:?plateforme : linux, windows ou macos}"
SRC="$(firefox_src)"
[[ -d "$SRC" ]] || { echo "Lancer d'abord scripts/fetch.sh" >&2; exit 1; }
[[ -f "$ROOT/mozconfigs/$PLATFORM" ]] || { echo "Plateforme inconnue : $PLATFORM" >&2; exit 1; }

cd "$SRC"
while read -r patch; do
  [[ -z "$patch" || "$patch" == \#* ]] && continue
  echo "Patch : $patch"
  patch -p1 --forward --no-backup-if-mismatch < "$ROOT/patches/$patch"
done < "$ROOT/patches/series"

# Fichiers ajoutés tels quels (îlots, réglages, branding).
cp -r "$ROOT/src/." "$SRC/"
rm -f "$SRC/.gitkeep"

# Branchements, édités par script plutôt que par patch : plus robuste aux mises à jour de Firefox.
need() { [[ -f "$1" ]] || { echo "Fichier Firefox introuvable : $1 (adapter prepare.sh)" >&2; exit 1; }; }
add_line() { grep -qxF "$2" "$1" || echo "$2" >> "$1"; }

need browser/components/moz.build
add_line browser/components/moz.build 'DIRS += ["islands"]'

add_line browser/components/moz.build 'DIRS += ["sol"]'

# Pages about:sol (vie privée) et about:apparence : déclarées comme about:policies.
need browser/components/about/AboutRedirector.cpp
need browser/components/about/components.conf
add_about() {
  local name="$1" file="$2"
  if ! grep -q "{\"$name\", " browser/components/about/AboutRedirector.cpp; then
    sed -i -E "s|^( *)\\{\"policies\", |\\1{\"$name\", \"chrome://browser/content/sol/$file\",\\n\\1 nsIAboutModule::ALLOW_SCRIPT \| nsIAboutModule::IS_SECURE_CHROME_UI},\\n\\1{\"policies\", |" \
      browser/components/about/AboutRedirector.cpp
    grep -q "{\"$name\", " browser/components/about/AboutRedirector.cpp \
      || { echo "Entrée about:$name non ajoutée dans AboutRedirector.cpp" >&2; exit 1; }
  fi
  if ! grep -q "^    '$name',$" browser/components/about/components.conf; then
    sed -i "s/^    'settings',\$/    'settings',\n    '$name',/" browser/components/about/components.conf
    grep -q "^    '$name',$" browser/components/about/components.conf \
      || { echo "Page $name non ajoutée dans about/components.conf" >&2; exit 1; }
  fi
}
add_about sol aboutSol.html
add_about apparence aboutApparence.html
add_about tor aboutTor.html
add_about accueil aboutAccueil.html
add_about ilots aboutIlots.html

need browser/components/BrowserComponents.manifest
add_line browser/components/BrowserComponents.manifest \
  'category browser-before-ui-startup resource:///modules/IslandsService.sys.mjs IslandsService.init'
add_line browser/components/BrowserComponents.manifest \
  'category browser-window-delayed-startup resource:///modules/IslandsService.sys.mjs IslandsService.onWindowReady'
add_line browser/components/BrowserComponents.manifest \
  'category browser-before-ui-startup resource:///modules/SolUI.sys.mjs SolUI.init'
add_line browser/components/BrowserComponents.manifest \
  'category browser-window-delayed-startup resource:///modules/SolUI.sys.mjs SolUI.onWindowReady'
add_line browser/components/BrowserComponents.manifest \
  'category browser-before-ui-startup resource:///modules/SolTor.sys.mjs SolTor.init'
add_line browser/components/BrowserComponents.manifest \
  'category browser-window-delayed-startup resource:///modules/SolTor.sys.mjs SolTor.onWindowReady'
add_line browser/components/BrowserComponents.manifest \
  'category browser-window-delayed-startup resource:///modules/SolBurn.sys.mjs SolBurn.onWindowReady'
add_line browser/components/BrowserComponents.manifest \
  'category browser-window-delayed-startup resource:///modules/SolUpdate.sys.mjs SolUpdate.onWindowReady'

# Thème Sol intégré (noir, feu, or) : fichiers dans browser.jar et entrée dans la liste des thèmes intégrés.
# La version doit rester égale à celle de src/browser/themes/addons/sol/manifest.json.
need browser/themes/addons/jar.mn
add_line browser/themes/addons/jar.mn '  content/builtin-themes/sol                       (sol/*.svg)'
add_line browser/themes/addons/jar.mn '  content/builtin-themes/sol/manifest.json         (sol/manifest.json)'
need browser/themes/BuiltInThemeConfig.sys.mjs
SOL_THEME_VERSION="$("$PYTHON" -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' \
  "$ROOT/src/browser/themes/addons/sol/manifest.json")"
sed -i '/"sol@solbrowser.org"/d' browser/themes/BuiltInThemeConfig.sys.mjs
sed -i "s|^export const BuiltInThemeConfig = new Map(\[\$|&\n  [\"sol@solbrowser.org\", { version: \"$SOL_THEME_VERSION\", path: \"resource://builtin-themes/sol/\" }],|" \
  browser/themes/BuiltInThemeConfig.sys.mjs
grep -q '"sol@solbrowser.org"' browser/themes/BuiltInThemeConfig.sys.mjs \
  || { echo "Thème Sol non ajouté dans BuiltInThemeConfig.sys.mjs" >&2; exit 1; }

need browser/moz.build
add_line browser/moz.build 'DIRS += ["sol-settings"]'

# Activation de sol.cfg : ajoutée au fichier de prefs par défaut que Firefox installe déjà
# (defaults/pref/channel-prefs.js), recopié tel quel au build.
CHANNEL_PREFS=browser/app/profile/channel-prefs.js
need "$CHANNEL_PREFS"
if [[ -n "$(tail -c1 "$CHANNEL_PREFS")" ]]; then echo >> "$CHANNEL_PREFS"; fi
while IFS= read -r line; do
  if [[ "$line" == pref\(* ]]; then
    add_line "$CHANNEL_PREFS" "$line"
  fi
done < "$ROOT/src/browser/sol-settings/autoconfig.js"

need browser/installer/package-manifest.in
if ! grep -q '^\[sol\]' browser/installer/package-manifest.in; then
  cat >> browser/installer/package-manifest.in <<'MANIFEST'

[sol]
@RESPATH@/sol.cfg
@RESPATH@/distribution/policies.json
MANIFEST
fi
add_line browser/installer/package-manifest.in '@RESPATH@/tor/*'
add_line browser/installer/package-manifest.in '@RESPATH@/distribution/extensions/*'

# Noms de fonctions affichés : « Sol » à la place de « Firefox » (les mentions vraies de Mozilla,
# comme le magasin de certificats ou les règles des extensions, restent telles quelles).
BRANDINGS=toolkit/locales/en-US/toolkit/branding/brandings.ftl
need "$BRANDINGS"
sed -i -E \
  -e 's/^-screenshots-brand-name = .*/-screenshots-brand-name = Sol Screenshots/' \
  -e 's/^-translations-brand-name = .*/-translations-brand-name = Sol Translations/' \
  -e 's/^-firefox-suggest-brand-name = .*/-firefox-suggest-brand-name = Sol Suggest/' \
  -e 's/^-firefox-home-brand-name = .*/-firefox-home-brand-name = Sol Home/' \
  -e 's/^-firefoxview-brand-name = .*/-firefoxview-brand-name = Sol View/' \
  -e 's/^-firefoxlabs-brand-name = .*/-firefoxlabs-brand-name = Sol Labs/' \
  "$BRANDINGS"
grep -q '^-firefox-home-brand-name = Sol Home$' "$BRANDINGS" \
  || { echo "brandings.ftl non modifié (adapter prepare.sh)" >&2; exit 1; }

# Branding Sol : base « unofficial », puis nos noms et nos images (branding/sol, générées par make-branding.py).
need browser/branding/unofficial/configure.sh
rm -rf browser/branding/sol
cp -r browser/branding/unofficial browser/branding/sol
cp "$ROOT/branding/brand.ftl" browser/branding/sol/locales/en-US/brand.ftl
cp "$ROOT/branding/brand.properties" browser/branding/sol/locales/en-US/brand.properties
cp -r "$ROOT/branding/sol/." browser/branding/sol/
# configure.sh refuse qu'une variable soit définie deux fois : on remplace les lignes existantes.
sed -i -E \
  -e 's/^MOZ_APP_DISPLAYNAME=.*/MOZ_APP_DISPLAYNAME="Sol Browser"/' \
  -e 's/^MOZ_MACBUNDLE_ID=.*/MOZ_MACBUNDLE_ID=solbrowser/' \
  browser/branding/sol/configure.sh
grep -q '^MOZ_APP_DISPLAYNAME="Sol Browser"' browser/branding/sol/configure.sh \
  || { echo "MOZ_APP_DISPLAYNAME non remplacé dans configure.sh" >&2; exit 1; }
if [[ -f browser/branding/sol/branding.nsi ]]; then
  sed -i -E \
    -e 's/^(!define (BrandFullNameInternal|BrandShortName|BrandFullName)) .*/\1 "Sol Browser"/' \
    -e 's/^(!define CompanyName) .*/\1 "Sol"/' \
    browser/branding/sol/branding.nsi
fi

cat "$ROOT/mozconfigs/common" "$ROOT/mozconfigs/$PLATFORM" > "$SRC/mozconfig"

"$ROOT/scripts/check-prefs.sh" "$SRC"
echo "Arbre prêt : $SRC"
