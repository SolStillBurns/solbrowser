/* about:apparence : chaque bouton écrit un vrai réglage. Sol (SolUI.sys.mjs) et Firefox
 * observent ces réglages et mettent toutes les fenêtres à jour. */
"use strict";

const { SolUI } = ChromeUtils.importESModule("resource:///modules/SolUI.sys.mjs");
const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");

function readPref(name, type) {
  const p = Services.prefs;
  if (type === "bool") return String(p.getBoolPref(name, false));
  if (type === "int") return String(p.getIntPref(name, 0));
  return p.getStringPref(name, "");
}

function writePref(name, type, value) {
  const p = Services.prefs;
  if (type === "bool") p.setBoolPref(name, value === "true");
  else if (type === "int") p.setIntPref(name, parseInt(value, 10));
  else p.setStringPref(name, value);
}

function renderChoices() {
  for (const group of document.querySelectorAll(".choices[data-pref]")) {
    const current = readPref(group.dataset.pref, group.dataset.type);
    for (const b of group.querySelectorAll("button")) {
      b.setAttribute("aria-pressed", String(b.dataset.value === current));
    }
  }
  for (const row of document.querySelectorAll("[data-show-if]")) {
    row.hidden = !Services.prefs.getBoolPref(row.dataset.showIf, false);
  }
}

for (const group of document.querySelectorAll(".choices[data-pref]")) {
  group.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (b) writePref(group.dataset.pref, group.dataset.type, b.dataset.value);
  });
}

const watched = [...document.querySelectorAll(".choices[data-pref]")].map(g => g.dataset.pref);
const observer = () => renderChoices();
for (const name of watched) Services.prefs.addObserver(name, observer);
window.addEventListener("unload", () => {
  for (const name of watched) Services.prefs.removeObserver(name, observer);
});

// Thèmes installés (Sol, sombre, clair, et ceux ajoutés par la personne).
async function renderThemes() {
  const box = document.getElementById("themes");
  const themes = await AddonManager.getAddonsByTypes(["theme"]);
  themes.sort((a, b) => (a.id === "sol@solbrowser.org" ? -1 : b.id === "sol@solbrowser.org" ? 1 : 0));
  box.replaceChildren(...themes.map(t => {
    const b = document.createElement("button");
    b.textContent = t.name;
    b.setAttribute("aria-pressed", String(t.isActive));
    b.addEventListener("click", async () => {
      await t.enable();
      renderThemes();
    });
    return b;
  }));
}

// Thèmes CSS personnels : fichiers du dossier <profil>/chrome/sol-themes.
async function renderUserThemes() {
  const list = document.getElementById("user-themes");
  const files = await SolUI.listUserThemes();
  const enabled = SolUI.enabledUserThemes();
  if (!files.length) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "Aucun fichier .css pour l'instant. Un exemple commenté est créé à l'ouverture du dossier.";
    list.replaceChildren(li);
    return;
  }
  list.replaceChildren(...files.map(name => {
    const li = document.createElement("li");
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = enabled.includes(name);
    box.addEventListener("change", () => SolUI.setUserThemeEnabled(name, box.checked));
    label.append(box, name);
    li.append(label);
    return li;
  }));
}

document.getElementById("open-folder").addEventListener("click", async () => {
  await SolUI.openUserThemesFolder();
  renderUserThemes();
});
document.getElementById("reload-themes").addEventListener("click", () => {
  SolUI.reloadUserThemes();
  renderUserThemes();
});

renderChoices();
renderThemes();
renderUserThemes();
