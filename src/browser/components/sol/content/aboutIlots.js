/* about:ilots : profil de protection, réglages des îlots, sites gardés connectés. */
"use strict";

const { IslandsService } = ChromeUtils.importESModule("resource:///modules/IslandsService.sys.mjs");

const PROFILE_TEXT = {
  equilibre: "Équilibré : pas d'îlots, cookies et cache effacés à la fermeture. Le plus compatible.",
  strict: "Strict : un îlot par onglet, liens visités masqués, données effacées à la fermeture.",
  paranoia: "Paranoïa : un îlot par visite, empreinte uniformisée, WebGL et WebRTC coupés, historique effacé. Certains sites peuvent mal fonctionner.",
};
const startProfile = Services.prefs.getStringPref("sol.privacyProfile", "strict");

function readPref(name, type) {
  if (type === "bool") return String(Services.prefs.getBoolPref(name, false));
  if (type === "int") return String(Services.prefs.getIntPref(name, 0));
  return Services.prefs.getStringPref(name, "");
}

function writePref(name, type, value) {
  if (type === "bool") {
    Services.prefs.setBoolPref(name, value === "true");
    // Le nettoyage des liens vaut aussi en navigation privée.
    if (name == "privacy.query_stripping.enabled") {
      Services.prefs.setBoolPref("privacy.query_stripping.enabled.pbmode", value === "true");
    }
    return;
  }
  if (type === "int") Services.prefs.setIntPref(name, parseInt(value, 10));
  else Services.prefs.setStringPref(name, value);
}

function render() {
  for (const group of document.querySelectorAll(".choices[data-pref]")) {
    const current = readPref(group.dataset.pref, group.dataset.type);
    for (const b of group.querySelectorAll("button")) {
      b.setAttribute("aria-pressed", String(b.dataset.value === current));
    }
  }
  for (const row of document.querySelectorAll("[data-show-unless]")) {
    const [name, value] = row.dataset.showUnless.split("=");
    row.hidden = Services.prefs.getStringPref(name, "") == value;
  }
  const profile = Services.prefs.getStringPref("sol.privacyProfile", "strict");
  document.getElementById("profile-hint").textContent = PROFILE_TEXT[profile] ?? "";
  document.getElementById("restart-box").hidden = profile == startProfile;
  renderPinned();
}

function renderPinned() {
  const list = document.getElementById("pinned");
  const pinned = IslandsService.pinned;
  if (!pinned.length) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "Aucun pour l'instant.";
    list.replaceChildren(li);
    return;
  }
  list.replaceChildren(...pinned.map(p => {
    const li = document.createElement("li");
    li.className = "pinned-row";
    const text = document.createElement("span");
    text.textContent = p.sites.join(", ");
    const forget = document.createElement("button");
    forget.textContent = "Oublier et déconnecter";
    forget.addEventListener("click", () => {
      IslandsService.unpin(p.userContextId);
      renderPinned();
    });
    li.append(text, forget);
    return li;
  }));
}

const watched = [];
for (const group of document.querySelectorAll(".choices[data-pref]")) {
  watched.push(group.dataset.pref);
  group.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (b) writePref(group.dataset.pref, group.dataset.type, b.dataset.value);
  });
}
const observer = () => render();
for (const name of watched) Services.prefs.addObserver(name, observer);
Services.prefs.addObserver("sol.islands.pinned", observer);
window.addEventListener("unload", () => {
  for (const name of watched) Services.prefs.removeObserver(name, observer);
  Services.prefs.removeObserver("sol.islands.pinned", observer);
});

document.getElementById("restart").addEventListener("click", () => {
  Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit | Ci.nsIAppStartup.eRestart);
});

render();
