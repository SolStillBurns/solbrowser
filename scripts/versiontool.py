"""Outils portables (Linux, macOS, MozillaBuild sous Windows) pour version.json et les sources Firefox.

Écrit en Python plutôt qu'en commandes shell : sous Windows, les processus msys2 (tar, sha256sum...)
plantent parfois au démarrage (« Cannot fork »), alors que Python tourne nativement.

  python3 scripts/versiontool.py get <fichier> <clé>
  python3 scripts/versiontool.py set <fichier> <clé> <valeur>
  python3 scripts/versiontool.py latest-firefox
  python3 scripts/versiontool.py fetch-source <version.json> <dossier build>
  python3 scripts/versiontool.py hash-inputs <racine> <chemin>...
  python3 scripts/versiontool.py auto-jobs
"""
import hashlib
import json
import os
import shutil
import sys
import tarfile
import urllib.request

ARCHIVE = "https://archive.mozilla.org/pub/firefox/releases"


def read(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def write(path, data):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
        f.write("\n")


def latest_firefox():
    url = "https://product-details.mozilla.org/1.0/firefox_versions.json"
    with urllib.request.urlopen(url) as r:
        return json.load(r)["LATEST_FIREFOX_VERSION"]


def download(url, dest):
    tmp = dest + ".part"
    print(f"Téléchargement : {url}", flush=True)
    with urllib.request.urlopen(url) as r, open(tmp, "wb") as f:
        shutil.copyfileobj(r, f, length=1024 * 1024)
    os.replace(tmp, dest)


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def fetch_source(version_file, build_dir):
    data = read(version_file)
    version = data["firefox"]
    tarball_name = f"firefox-{version}.source.tar.xz"
    base = f"{ARCHIVE}/{version}"
    os.makedirs(build_dir, exist_ok=True)
    tarball = os.path.join(build_dir, tarball_name)

    if not os.path.exists(tarball):
        download(f"{base}/source/{tarball_name}", tarball)

    expected = data.get("sha256", "")
    if not expected:
        # Première fois pour cette version : somme officielle de Mozilla, puis figée dans version.json.
        with urllib.request.urlopen(f"{base}/SHA256SUMS") as r:
            for line in r.read().decode().splitlines():
                digest, _, name = line.partition(" ")
                if name.strip() == f"source/{tarball_name}":
                    expected = digest
                    break
        if not expected:
            sys.exit(f"Somme de contrôle introuvable pour {tarball_name}")
        data["sha256"] = expected
        write(version_file, data)

    actual = sha256(tarball)
    if actual != expected:
        os.remove(tarball)
        sys.exit(f"Somme de contrôle invalide pour {tarball_name} (fichier supprimé, relancer)")

    target = os.path.join(build_dir, f"firefox-{version}")
    stamp = os.path.join(target, ".sol-sources-extracted")
    if os.path.exists(stamp):
        print(f"Sources déjà extraites dans {target}")
        return
    # Le dossier peut déjà contenir une compilation restaurée depuis le cache (obj-*) :
    # on ne le vide pas. L'extraction garde les dates d'origine des fichiers, plus
    # anciennes que les fichiers compilés, donc rien n'est recompilé inutilement.
    print(f"Extraction de {tarball_name}…", flush=True)
    with tarfile.open(tarball, "r:xz") as tar:
        tar.extractall(build_dir, filter="tar")
    if not os.path.isdir(target):
        sys.exit(f"Dossier attendu absent après extraction : {target}")
    open(stamp, "w").close()
    print(f"Sources prêtes dans {target}")


def hash_inputs(root, paths):
    """Empreinte SHA-256 du contenu de tous les fichiers sous `paths` (ordre stable)."""
    files = []
    for p in paths:
        full = os.path.join(root, p)
        if os.path.isfile(full):
            files.append(p.replace(os.sep, "/"))
        for dirpath, _, names in os.walk(full):
            for n in names:
                files.append(os.path.relpath(os.path.join(dirpath, n), root).replace(os.sep, "/"))
    h = hashlib.sha256()
    for rel in sorted(set(files)):
        h.update(rel.encode() + b"\0")
        with open(os.path.join(root, rel), "rb") as f:
            h.update(f.read())
    return h.hexdigest()


def total_memory_gb():
    if sys.platform == "win32":
        import ctypes

        class MemStatus(ctypes.Structure):
            _fields_ = [
                ("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong),
                ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
                ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
                ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
            ]

        st = MemStatus()
        st.dwLength = ctypes.sizeof(MemStatus)
        ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(st))
        return st.ullTotalPhys / 2**30
    if sys.platform == "darwin":
        out = __import__("subprocess").run(["sysctl", "-n", "hw.memsize"], capture_output=True, text=True)
        return int(out.stdout.strip()) / 2**30
    return os.sysconf("SC_PHYS_PAGES") * os.sysconf("SC_PAGE_SIZE") / 2**30


def auto_jobs():
    """Compilations en parallèle sans saturer la machine : 2,5 Go de mémoire par tâche
    (Rust et l'édition de liens en demandent beaucoup), et un cœur laissé libre."""
    cpus = os.cpu_count() or 2
    mem = total_memory_gb()
    by_mem = int(max(mem - 2, 1) // 2.5)
    return max(1, min(cpus - 1, by_mem)), cpus, mem


def main(argv):
    cmd = argv[1]
    if cmd == "get":
        print(read(argv[2]).get(argv[3], ""))
    elif cmd == "set":
        data = read(argv[2])
        data[argv[3]] = argv[4]
        write(argv[2], data)
    elif cmd == "latest-firefox":
        print(latest_firefox())
    elif cmd == "fetch-source":
        fetch_source(argv[2], argv[3])
    elif cmd == "auto-jobs":
        jobs, cpus, mem = auto_jobs()
        # Rust : certaines bibliothèques (firefox-on-glean, gkrust) prennent 4 à 6 Go chacune.
        cargo = max(1, min(jobs, int(max(mem - 2, 1) // 5)))
        print(f"{jobs} {cpus} {mem:.1f} {cargo}")
    elif cmd == "hash-inputs":
        print(hash_inputs(argv[2], argv[3:]))
    else:
        sys.exit(f"commande inconnue : {cmd}")


if __name__ == "__main__":
    main(sys.argv)
