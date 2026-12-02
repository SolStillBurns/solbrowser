"""Télécharge et vérifie Tor (« Tor Expert Bundle » officiel du Tor Project) pour la fenêtre Tor de Sol.

  python3 scripts/tortool.py fetch <windows|linux> <version.json> <cache> <destination>

- version.json « tor » vide : prend la dernière version stable publiée, puis l'écrit dans version.json.
- Vérifie le SHA-256 de l'archive contre sha256sums-signed-build.txt (téléchargé en HTTPS).
- Si gpg est disponible, vérifie aussi la signature de ce fichier avec la clé du Tor Project.
  Sans gpg, la compilation continue avec un avertissement (le HTTPS et le SHA-256 restent vérifiés).
- Copie tor(.exe), ses bibliothèques et les fichiers geoip à plat dans <destination>.
"""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request

DIST = "https://dist.torproject.org/torbrowser"
# Clé de signature « Tor Browser Developers » (publiée sur support.torproject.org).
TOR_KEY_FPR = "EF6E286DDA85EA2A4BA7DE684E2C6E8793298290"
TOR_KEY_URL = f"https://keys.openpgp.org/vks/v1/by-fingerprint/{TOR_KEY_FPR}"
PLATFORMS = {"windows": "windows-x86_64", "linux": "linux-x86_64"}


def get(url):
    with urllib.request.urlopen(url) as r:
        return r.read()


def download(url, dest):
    print(f"Téléchargement : {url}", flush=True)
    tmp = dest + ".part"
    with urllib.request.urlopen(url) as r, open(tmp, "wb") as f:
        shutil.copyfileobj(r, f, length=1024 * 1024)
    os.replace(tmp, dest)


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def latest_stable():
    html = get(f"{DIST}/").decode("utf-8", "replace")
    versions = set(re.findall(r'href="(\d+(?:\.\d+)+)/"', html))
    if not versions:
        raise SystemExit("Aucune version de Tor trouvée sur dist.torproject.org")
    return max(versions, key=lambda v: tuple(int(x) for x in v.split(".")))


def verify_signature(sums_path, asc_path, workdir):
    gpg = shutil.which("gpg")
    if not gpg:
        print("::warning::gpg absent : signature du Tor Project non vérifiée (SHA-256 vérifié).", flush=True)
        return
    home = os.path.join(workdir, "gnupg")
    os.makedirs(home, mode=0o700, exist_ok=True)
    key = os.path.join(workdir, "tor-key.asc")
    try:
        download(TOR_KEY_URL, key)
    except Exception as e:
        print(f"::warning::Clé du Tor Project non téléchargée ({e}) : signature non vérifiée.", flush=True)
        return
    imported = subprocess.run(
        [gpg, "--homedir", home, "--batch", "--quiet", "--import", key], capture_output=True, text=True
    )
    if imported.returncode != 0:
        print("::warning::Clé du Tor Project non importée : signature non vérifiée (SHA-256 vérifié).", flush=True)
        return
    out = subprocess.run(
        [gpg, "--homedir", home, "--batch", "--status-fd", "1", "--verify", asc_path, sums_path],
        capture_output=True, text=True,
    )
    if f"VALIDSIG {TOR_KEY_FPR}" not in out.stdout and not re.search(
        rf"VALIDSIG \S+ .* {TOR_KEY_FPR}", out.stdout
    ):
        sys.stderr.write(out.stdout + out.stderr)
        raise SystemExit("Signature de Tor invalide : arrêt.")
    print("Signature du Tor Project vérifiée.", flush=True)


def fetch(platform, version_file, cache, dest):
    if platform not in PLATFORMS:
        raise SystemExit(f"Tor : plateforme non prise en charge : {platform}")
    with open(version_file, encoding="utf-8") as f:
        data = json.load(f)
    version = data.get("tor") or ""
    if not version:
        version = latest_stable()
        data["tor"] = version
        with open(version_file, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2)
            f.write("\n")
        print(f"Tor : dernière version stable {version}", flush=True)

    name = f"tor-expert-bundle-{PLATFORMS[platform]}-{version}.tar.gz"
    base = f"{DIST}/{version}"
    workdir = os.path.join(cache, version)
    os.makedirs(workdir, exist_ok=True)
    archive = os.path.join(workdir, name)
    stamp = archive + ".verified"

    if not os.path.exists(stamp):
        sums = os.path.join(workdir, "sha256sums-signed-build.txt")
        download(f"{base}/sha256sums-signed-build.txt", sums)
        download(f"{base}/sha256sums-signed-build.txt.asc", sums + ".asc")
        verify_signature(sums, sums + ".asc", workdir)
        expected = None
        with open(sums, encoding="utf-8") as f:
            for line in f:
                parts = line.split()
                if len(parts) == 2 and parts[1].lstrip("*") == name:
                    expected = parts[0].lower()
        if not expected:
            raise SystemExit(f"{name} absent de sha256sums-signed-build.txt")
        if not os.path.exists(archive) or sha256(archive) != expected:
            download(f"{base}/{name}", archive)
        got = sha256(archive)
        if got != expected:
            os.remove(archive)
            raise SystemExit(f"SHA-256 de Tor incorrect : {got} au lieu de {expected}")
        with open(stamp, "w") as f:
            f.write(expected + "\n")
        print(f"Tor {version} vérifié (SHA-256 {expected}).", flush=True)

    # Extraction : tor/ (binaire et bibliothèques, sans pluggable_transports) et data/geoip*, à plat.
    shutil.rmtree(dest, ignore_errors=True)
    os.makedirs(dest)
    with tempfile.TemporaryDirectory() as tmp:
        with tarfile.open(archive) as tar:
            tar.extractall(tmp, filter="data")
        tor_dir = os.path.join(tmp, "tor")
        for entry in os.listdir(tor_dir):
            src = os.path.join(tor_dir, entry)
            if os.path.isfile(src):
                shutil.copy2(src, dest)
        for geo in ("geoip", "geoip6"):
            src = os.path.join(tmp, "data", geo)
            if os.path.exists(src):
                shutil.copy2(src, dest)
    exe = "tor.exe" if platform == "windows" else "tor"
    if not os.path.exists(os.path.join(dest, exe)):
        raise SystemExit(f"{exe} introuvable dans {name}")
    with open(os.path.join(dest, "VERSION"), "w") as f:
        f.write(version + "\n")
    print(f"Tor {version} copié dans {dest}", flush=True)


def main(argv):
    if len(argv) == 6 and argv[1] == "fetch":
        fetch(*argv[2:])
    else:
        raise SystemExit(__doc__)


if __name__ == "__main__":
    main(sys.argv)
