"""Vérifie si une nouvelle version de Firefox (correctifs de sécurité) ou de Tor est sortie.

  python3 scripts/check-updates.py <version.json>

Si oui : met à jour version.json (version et SHA-256 officiels) et écrit un résumé dans
build/update-summary.md, puis sort avec le code 10. Sinon sort avec 0.
Utilisé chaque jour par .github/workflows/check-updates.yml.
"""
import json
import os
import sys
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tortool  # noqa: E402
import versiontool  # noqa: E402

ARCHIVE = versiontool.ARCHIVE


def firefox_sha256(version):
    name = f"source/firefox-{version}.source.tar.xz"
    with urllib.request.urlopen(f"{ARCHIVE}/{version}/SHA256SUMS") as r:
        for line in r.read().decode().splitlines():
            digest, _, file = line.partition(" ")
            if file.strip() == name:
                return digest
    raise SystemExit(f"SHA-256 introuvable pour {name}")


def main(path):
    data = versiontool.read(path)
    changes = []

    latest_ff = versiontool.latest_firefox()
    if data.get("firefox") != latest_ff:
        changes.append(f"Firefox {data.get('firefox') or '?'} → {latest_ff}")
        data["firefox"] = latest_ff
        data["sha256"] = firefox_sha256(latest_ff)

    try:
        latest_tor = tortool.latest_stable()
        if data.get("tor") != latest_tor:
            changes.append(f"Tor (paquet {data.get('tor') or '?'} → {latest_tor})")
            data["tor"] = latest_tor
    except Exception as e:  # Tor indisponible : on ne bloque pas la mise à jour de Firefox.
        print(f"Tor non vérifié : {e}")

    if not changes:
        print("À jour.")
        return 0

    versiontool.write(path, data)
    root = os.path.dirname(os.path.abspath(path))
    os.makedirs(os.path.join(root, "build"), exist_ok=True)
    with open(os.path.join(root, "build", "update-summary.md"), "w", encoding="utf-8") as f:
        f.write("Nouvelle version à compiler :\n\n")
        for c in changes:
            f.write(f"- {c}\n")
        f.write(
            "\nversion.json est déjà mis à jour. Pour compiler la nouvelle version :\n\n"
            "```\ngit checkout -- version.json\ngit pull\nbash scripts/build.sh windows\n```\n\n"
            "Les sources de la nouvelle version sont téléchargées automatiquement. "
            "La compilation repart de zéro (environ 1 h sur ton PC).\n"
        )
    print("\n".join(changes))
    return 10


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
