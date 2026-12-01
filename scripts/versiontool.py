"""Petit utilitaire JSON portable (Linux, macOS, MozillaBuild sous Windows), à la place de jq.

  python3 scripts/versiontool.py get <fichier> <clé>
  python3 scripts/versiontool.py set <fichier> <clé> <valeur>
  python3 scripts/versiontool.py latest-firefox      # dernière version stable publiée par Mozilla
"""
import json
import sys
import urllib.request


def main(argv):
    cmd = argv[1]
    if cmd == "get":
        with open(argv[2], encoding="utf-8") as f:
            print(json.load(f).get(argv[3], ""))
    elif cmd == "set":
        with open(argv[2], encoding="utf-8") as f:
            data = json.load(f)
        data[argv[3]] = argv[4]
        with open(argv[2], "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2)
            f.write("\n")
    elif cmd == "latest-firefox":
        url = "https://product-details.mozilla.org/1.0/firefox_versions.json"
        with urllib.request.urlopen(url) as r:
            print(json.load(r)["LATEST_FIREFOX_VERSION"])
    else:
        sys.exit(f"commande inconnue : {cmd}")


if __name__ == "__main__":
    main(sys.argv)
