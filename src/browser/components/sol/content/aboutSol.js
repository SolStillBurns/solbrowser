/* about:sol : liste les envois coupés et les connexions qui restent, avec la valeur
 * réellement lue dans le navigateur. Ne rien écrire ici qui ne soit pas vérifié en direct. */
"use strict";

const { AppConstants } = ChromeUtils.importESModule(
  "resource://gre/modules/AppConstants.sys.mjs"
);

function pref(name) {
  switch (Services.prefs.getPrefType(name)) {
    case Services.prefs.PREF_BOOL:
      return Services.prefs.getBoolPref(name);
    case Services.prefs.PREF_INT:
      return Services.prefs.getIntPref(name);
    case Services.prefs.PREF_STRING:
      return Services.prefs.getStringPref(name);
    default:
      return undefined;
  }
}

// Ligne "coupé" pour un groupe de réglages : coupé seulement si aucun n'est à true.
function allOff(label, names) {
  return {
    label,
    off: () => names.every(n => pref(n) !== true),
    detail: () => names.map(n => `${n} = ${pref(n)}`).join(" · "),
  };
}

// Envois de Firefox coupés dans Sol. `off` dit si c'est bien coupé, d'après la valeur lue.
const OFF = [
  {
    label: "Télémétrie (statistiques d'utilisation envoyées à Mozilla)",
    off: () => !AppConstants.MOZ_TELEMETRY_REPORTING || pref("datareporting.healthreport.uploadEnabled") === false,
    detail: () => `Compilée sans envoi : ${!AppConstants.MOZ_TELEMETRY_REPORTING ? "oui" : "non"} · datareporting.healthreport.uploadEnabled = ${pref("datareporting.healthreport.uploadEnabled")}`,
  },
  {
    label: "Ping d'usage quotidien",
    off: () => pref("datareporting.usage.uploadEnabled") !== true,
    detail: () => `datareporting.usage.uploadEnabled = ${pref("datareporting.usage.uploadEnabled")}`,
  },
  {
    label: "Études et expériences à distance (Normandy, Shield)",
    off: () => pref("app.normandy.enabled") === false && pref("app.shield.optoutstudies.enabled") === false,
    detail: () => `app.normandy.enabled = ${pref("app.normandy.enabled")} · app.shield.optoutstudies.enabled = ${pref("app.shield.optoutstudies.enabled")}`,
  },
  {
    label: "Rapports de plantage",
    off: () => !AppConstants.MOZ_CRASHREPORTER,
    detail: () => `Module de rapport ${AppConstants.MOZ_CRASHREPORTER ? "présent" : "retiré de la compilation"}`,
  },
  {
    label: "Mises à jour automatiques via les serveurs de Mozilla",
    off: () => !AppConstants.MOZ_UPDATER,
    detail: () => `Module de mise à jour ${AppConstants.MOZ_UPDATER ? "présent" : "retiré de la compilation"}`,
  },
  {
    label: "Mesure publicitaire (Privacy-Preserving Attribution)",
    off: () => pref("dom.private-attribution.submission.enabled") !== true,
    detail: () => `dom.private-attribution.submission.enabled = ${pref("dom.private-attribution.submission.enabled")}`,
  },
  {
    label: "Suggestions sponsorisées dans la barre d'adresse",
    off: () => pref("browser.urlbar.suggest.quicksuggest.sponsored") !== true,
    detail: () => `browser.urlbar.suggest.quicksuggest.sponsored = ${pref("browser.urlbar.suggest.quicksuggest.sponsored")}`,
  },
  {
    label: "Raccourcis de marques préinstallés sur la page d'accueil",
    off: () => !pref("browser.newtabpage.activity-stream.default.sites") && pref("browser.topsites.contile.enabled") !== true,
    detail: () => `default.sites = "${pref("browser.newtabpage.activity-stream.default.sites") ?? ""}" · browser.topsites.contile.enabled = ${pref("browser.topsites.contile.enabled")}`,
  },
  allOff("Articles et contenus recommandés sur la page d'accueil", [
    "browser.newtabpage.activity-stream.feeds.section.topstories",
    "browser.newtabpage.activity-stream.showWeather",
  ]),
  allOff("Suggestions Firefox Suggest, tendances et météo dans la barre d'adresse", [
    "browser.urlbar.quicksuggest.enabled",
    "browser.urlbar.suggest.quicksuggest.nonsponsored",
    "browser.urlbar.suggest.trending",
    "browser.urlbar.suggest.weather",
    "browser.urlbar.suggest.yelp",
    "browser.urlbar.suggest.mdn",
  ]),
  allOff("Recommandations d'extensions et de fonctionnalités", [
    "extensions.htmlaboutaddons.recommendations.enabled",
    "browser.newtabpage.activity-stream.asrouter.userprefs.cfr.addons",
    "browser.newtabpage.activity-stream.asrouter.userprefs.cfr.features",
    "browser.urlbar.suggest.addons",
  ]),
  allOff("Compte Mozilla et synchronisation", ["identity.fxaccounts.enabled"]),
  allOff("Assistant IA et fonctions d'IA", [
    "browser.ml.enable",
    "browser.ml.chat.enabled",
    "browser.ml.linkPreview.enabled",
    "browser.tabs.groups.smart.enabled",
  ]),
  allOff("Promotions Mozilla (VPN, Relay, « Plus de Mozilla »)", [
    "browser.vpn_promo.enabled",
    "browser.preferences.moreFromMozilla",
    "browser.promo.pin.enabled",
  ]),
  allOff("Signalement de sites cassés à Mozilla", ["ui.new-webcompat-reporter.enabled"]),
  {
    label: "Analyse à distance des fichiers téléchargés (Google)",
    off: () => pref("browser.safebrowsing.downloads.remote.enabled") === false,
    detail: () => `browser.safebrowsing.downloads.remote.enabled = ${pref("browser.safebrowsing.downloads.remote.enabled")}`,
  },
  {
    label: "Test de connexion au démarrage (portail captif)",
    off: () => pref("network.captive-portal-service.enabled") === false,
    detail: () => `network.captive-portal-service.enabled = ${pref("network.captive-portal-service.enabled")}`,
  },
];

// Connexions qui restent. `active` dit si elle a lieu avec les réglages actuels.
const STILL = [
  {
    label: "Listes de sites dangereux (Safe Browsing, Google)",
    active: () => pref("browser.safebrowsing.malware.enabled") || pref("browser.safebrowsing.phishing.enabled"),
    why: "Sol télécharge régulièrement des listes de sites frauduleux pour te prévenir. Aucune adresse visitée n'est envoyée en clair : seuls des débuts d'empreintes le sont quand un site ressemble à une entrée de la liste. Désactivable dans Paramètres, Vie privée.",
  },
  {
    label: "Listes de sécurité de Mozilla (Remote Settings)",
    active: () => true,
    why: "Révocation des certificats, extensions dangereuses bloquées, listes anti-pistage. Ces téléchargements ne contiennent aucune donnée sur toi.",
  },
  {
    label: "Mises à jour des extensions (addons.mozilla.org)",
    active: () => pref("extensions.update.enabled") === true,
    why: "Garde uBlock Origin et tes extensions à jour.",
  },
  {
    label: "Listes de filtres du bloqueur (uBlock Origin)",
    active: () => true,
    why: "Le bloqueur de pubs et de traqueurs intégré télécharge ses listes de filtres (sur GitHub et des miroirs publics) pour rester efficace. Ces téléchargements ne contiennent aucune donnée sur toi.",
  },
  {
    label: "Vérification des mises à jour (product-details.mozilla.org)",
    active: () => pref("sol.update.check") !== false,
    why: "Une fois par jour, Sol télécharge la liste publique des versions de Firefox pour te prévenir des correctifs de sécurité. Sans cookie ni identifiant. Désactivable avec sol.update.check dans about:config.",
  },
  {
    label: "Suggestions de recherche pendant la frappe (DuckDuckGo)",
    active: () => pref("browser.search.suggest.enabled") === true,
    why: "Ce que tu tapes dans la barre d'adresse est envoyé au moteur de recherche pour proposer des suggestions. Désactivable dans Paramètres, Recherche.",
  },
];

function row(table, stateText, stateClass, label, detail) {
  const tr = document.createElement("tr");
  const state = document.createElement("td");
  state.className = `state ${stateClass}`;
  state.textContent = stateText;
  const text = document.createElement("td");
  text.textContent = label;
  const small = document.createElement("div");
  small.className = "detail";
  small.textContent = detail;
  text.append(small);
  tr.append(state, text);
  table.append(tr);
}

function render() {
  const off = document.getElementById("off");
  for (const item of OFF) {
    const ok = item.off();
    row(off, ok ? "Coupé" : "Actif", ok ? "ok" : "warn", item.label, item.detail());
  }
  const still = document.getElementById("still");
  for (const item of STILL) {
    const on = item.active();
    row(still, on ? "Actif" : "Coupé", on ? "info" : "ok", item.label, item.why);
  }
}

render();

// --- Mises à jour de sécurité ---
const { SolUpdate } = ChromeUtils.importESModule("resource:///modules/SolUpdate.sys.mjs");
function renderUpdate() {
  const el = document.getElementById("update-status");
  const latest = SolUpdate.latest;
  if (!latest) {
    el.textContent = `Sol est basé sur Firefox ${SolUpdate.current}. Dernière version pas encore vérifiée.`;
  } else if (SolUpdate.outdated) {
    el.textContent = `Sol est basé sur Firefox ${SolUpdate.current}, la version ${latest} est sortie : recompile Sol.`;
    el.className = "warn";
  } else {
    el.textContent = `Sol est à jour (Firefox ${SolUpdate.current}).`;
    el.className = "ok";
  }
}
document.getElementById("update-check").addEventListener("click", async () => {
  try {
    await SolUpdate.check(true);
  } catch (e) {
    document.getElementById("update-status").textContent = "Vérification impossible (hors ligne ?).";
    return;
  }
  renderUpdate();
});
renderUpdate();
