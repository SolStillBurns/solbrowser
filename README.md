# Sol Browser

Navigateur centré sur la vie privée, basé sur Firefox (Gecko), inspiré de LibreWolf mais plus modelable.

- Zéro télémétrie, uBlock Origin intégré, effacement à la fermeture
- Profils de vie privée en un clic : Équilibré, Strict (par défaut), Paranoïa
- **Îlots** : chaque onglet a ses propres cookies, stockage, cache et connexions (en cours)
- Fenêtre Tor à la demande (prévu)

Plan d'architecture : voir le document de conception du projet.

## Fonctionnement du dépôt

Le dépôt ne contient pas le code de Firefox. Il fige une version, la télécharge, applique nos patches et ajoute nos fichiers.

```
version.json        version de Firefox figée + somme de contrôle
mozconfigs/         options de build (common + linux / macos / windows)
patches/series      patches appliqués aux fichiers Mozilla existants, dans l'ordre
src/                fichiers ajoutés tels quels dans l'arbre Firefox
settings/sol.cfg    réglages verrouillés + profils de vie privée (autoconfig)
settings/policies.json  politiques d'entreprise (uBlock Origin, télémétrie coupée)
scripts/            fetch, prepare, build, check-prefs
```

## Construire

Prérequis : `curl`, `jq`, `xz`, `patch`, environ 40 Go de disque et 16 Go de RAM (32 conseillés).

```sh
scripts/fetch.sh            # télécharge et vérifie Firefox (--latest pour passer à la dernière version)
scripts/build.sh linux      # prepare + mach bootstrap + build + package
```

Le binaire se trouve ensuite dans `build/firefox-<version>/obj-*/dist/`.

## Profils de vie privée

Le profil actif est la pref `sol.privacyProfile` (`equilibre`, `strict`, `paranoia`). Ses valeurs deviennent les valeurs par défaut au démarrage ; changer de profil demande un redémarrage.
