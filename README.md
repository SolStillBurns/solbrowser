# Sol Browser

Navigateur centré sur la vie privée, basé sur Firefox (Gecko), inspiré de LibreWolf mais plus modelable.

- Zéro télémétrie, vérifiable dans `about:sol` (chaque réglage y est lu en direct), uBlock Origin intégré, effacement à la fermeture
- DuckDuckGo comme moteur de recherche par défaut
- Profils de vie privée en un clic : Équilibré, Strict (par défaut), Paranoïa
- **Îlots** : chaque onglet a ses propres cookies, stockage, cache et connexions, effacés à sa fermeture
- Fenêtre Tor à la demande (prévu)

Plan d'architecture : voir le document de conception du projet.

## Fonctionnement du dépôt

Le dépôt ne contient pas le code de Firefox. Il fige une version, la télécharge, applique nos patches et ajoute nos fichiers.

```
version.json        version de Firefox figée + somme de contrôle
mozconfigs/         options de build (common + linux / macos / windows)
patches/series      patches appliqués aux fichiers Mozilla existants, dans l'ordre
src/browser/components/islands/   îlots : IslandsService.sys.mjs + tests
src/browser/sol-settings/         sol.cfg (réglages + profils), policies.json (uBlock Origin)
branding/           noms de marque Sol (appliqués sur le branding « unofficial »)
scripts/            fetch, prepare, build, check-prefs
```

## Construire

Prérequis : environ 40 Go de disque et 16 Go de RAM (32 conseillés).

### Windows (prioritaire)

1. Installer [MozillaBuild](https://wiki.mozilla.org/MozillaBuild) et Git, puis ouvrir `C:\mozilla-build\start-shell.bat`.
2. Cloner le dépôt dans un chemin court sans espaces (par exemple `C:\src\solbrowser`).
3. Lancer :

```sh
scripts/fetch.sh            # télécharge et vérifie Firefox (--latest pour passer à la dernière version)
scripts/build.sh windows    # prepare + mach bootstrap + build + zip + installeur
```

L'installeur est produit dans `build/firefox-<version>/obj-*/dist/` (`solbrowser-<version>.en-US.win64.installer.exe`). Pour le refaire sans recompiler : `bash scripts/installer.sh`.

### Linux

Prérequis : `curl`, `python3`, `xz`, `patch`. Puis `scripts/fetch.sh && scripts/build.sh linux`.
Le build Linux produit aussi une AppImage : `build/SolBrowser-<version>-x86_64.AppImage`.

### Sur GitHub Actions

Les workflows « Build Windows » et « Build Linux » se lancent uniquement à la main (onglet Actions → « Run workflow » ; ne pas utiliser « Re-run jobs », qui reprend l'ancienne version du workflow).

Un build complet dure environ 3h30 sur les machines d'un dépôt privé (2 cœurs, 7,7 Go de RAM). La compilation est sauvegardée à la fin de chaque lancement, même raté ou interrompu par la limite de temps : relancer reprend là où elle s'était arrêtée. Seule une machine coupée brutalement par GitHub perd le travail du lancement en cours.

## Îlots

Chaque onglet ouvert par l'utilisateur reçoit un îlot éphémère : un `userContextId` propre, donc des cookies, un stockage, un cache et des connexions séparés. Les liens, popups et `window.open` héritent de l'îlot de leur onglet, ce qui garde les connexions SSO fonctionnelles. Quand le dernier onglet d'un îlot ferme, ses données sont effacées après `sol.islands.graceSeconds` secondes.

Clic droit sur un onglet :
- « Garder ce site connecté » : épingle le site dans un îlot persistant, rouvert automatiquement pour ce site ;
- « Rouvrir dans un nouvel îlot » : repart d'une session vierge.

Mode réglé par `sol.islands.mode` : `off`, `tab` (par défaut) ou `navigation` (prévu, se comporte comme `tab` pour l'instant).

Tests : `./mach test browser/components/islands` dans l'arbre préparé.

## Profils de vie privée

Le profil actif est la pref `sol.privacyProfile` (`equilibre`, `strict`, `paranoia`). Ses valeurs deviennent les valeurs par défaut au démarrage ; changer de profil demande un redémarrage.
