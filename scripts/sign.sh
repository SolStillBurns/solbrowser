#!/usr/bin/env bash
# Signe les installateurs Windows (setup .exe) : Windows n'affiche plus « éditeur inconnu »
# une fois que le certificat a acquis sa réputation auprès de SmartScreen.
#
# Ne fait rien tant qu'aucun certificat n'est configuré. Pour l'activer, avant la compilation :
#   export SOL_SIGN_PFX=/c/chemin/certificat.pfx       (certificat de signature de code)
#   export SOL_SIGN_PASSWORD='mot de passe du .pfx'
# Facultatif : SOL_SIGN_TIMESTAMP (serveur d'horodatage, DigiCert par défaut).
set -euo pipefail
source "$(dirname "$0")/common.sh"

if [[ -z "${SOL_SIGN_PFX:-}" ]]; then
  echo "[sol] Installateur non signé (aucun certificat configuré, voir scripts/sign.sh)."
  exit 0
fi
[[ -f "$SOL_SIGN_PFX" ]] || { echo "Certificat introuvable : $SOL_SIGN_PFX" >&2; exit 1; }

# signtool.exe vient du SDK Windows, installé avec Visual Studio par « mach bootstrap ».
SIGNTOOL="$(ls -d "/c/Program Files (x86)/Windows Kits/10/bin/"*/x64/signtool.exe 2>/dev/null | sort -V | tail -1)"
if [[ -z "$SIGNTOOL" ]]; then
  SIGNTOOL="$(ls -d "$HOME/.mozbuild/win-sdk/"*/bin/*/x64/signtool.exe 2>/dev/null | sort -V | tail -1 || true)"
fi
[[ -n "$SIGNTOOL" ]] || { echo "signtool.exe introuvable (SDK Windows)" >&2; exit 1; }

cd "$(firefox_src)"
mapfile -t FILES < <(find obj-*/dist -maxdepth 3 -name "*.installer.exe")
[[ ${#FILES[@]} -gt 0 ]] || { echo "Aucun installateur à signer" >&2; exit 1; }
for f in "${FILES[@]}"; do
  echo "Signature : $f"
  "$SIGNTOOL" sign /f "$(cygpath -w "$SOL_SIGN_PFX")" /p "$SOL_SIGN_PASSWORD" \
    /fd sha256 /tr "${SOL_SIGN_TIMESTAMP:-http://timestamp.digicert.com}" /td sha256 \
    /d "Sol Browser" "$(cygpath -w "$f")"
done
