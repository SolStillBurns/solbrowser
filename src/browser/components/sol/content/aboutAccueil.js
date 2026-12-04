/* about:accueil : page d'accueil et nouvel onglet de Sol.
 * Aucun contenu distant : l'heure, une recherche, et les sites que la personne a choisis
 * (réglage sol.home.sites). Rien n'est préinstallé. */
"use strict";

const PREF_SITES = "sol.home.sites";
const { PlacesUtils } = ChromeUtils.importESModule("resource://gre/modules/PlacesUtils.sys.mjs");

// --- Heure et date ---
const clock = document.getElementById("clock");
const date = document.getElementById("date");
function tick() {
  const now = new Date();
  clock.textContent = now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  date.textContent = now.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
}
tick();
setInterval(tick, 10_000);

// --- Recherche avec le moteur par défaut (DuckDuckGo dans Sol) ---
// La page est privilégiée : une navigation lancée par `location.href` vers un site web est
// refusée sans message. On passe donc par la fenêtre du navigateur, comme la barre d'adresse.
function openInThisTab(url) {
  const win = window.browsingContext.topChromeWindow;
  win.openTrustedLinkIn(url, "current", { userContextId: window.browsingContext.originAttributes.userContextId });
}

document.getElementById("search").addEventListener("submit", e => {
  e.preventDefault();
  const q = document.getElementById("q").value.trim();
  if (!q) {
    return;
  }
  (async () => {
    await Services.search.init();
    const engine = await Services.search.getDefault();
    openInThisTab(engine.getSubmission(q).uri.spec);
  })().catch(err => {
    console.error("Sol : recherche impossible", err);
    openInThisTab("https://duckduckgo.com/?q=" + encodeURIComponent(q));
  });
});

// --- Sites choisis ---
function readSites() {
  try {
    const list = JSON.parse(Services.prefs.getStringPref(PREF_SITES, "[]"));
    return Array.isArray(list) ? list.filter(s => s && typeof s.url == "string") : [];
  } catch (e) {
    return [];
  }
}

function writeSites(list) {
  Services.prefs.setStringPref(PREF_SITES, JSON.stringify(list));
}

function normalizeUrl(input) {
  let text = input.trim();
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) {
    text = "https://" + text;
  }
  const url = new URL(text);
  if (url.protocol != "https:" && url.protocol != "http:") {
    throw new Error("adresse web uniquement");
  }
  return url.href;
}

function siteName(site) {
  if (site.name) {
    return site.name;
  }
  try {
    return new URL(site.url).hostname.replace(/^www\./, "");
  } catch (e) {
    return site.url;
  }
}

// Icône du site lue dans l'historique local (aucune requête réseau). Sinon, la lettre reste.
async function showFavicon(tile, url) {
  try {
    const icon = await PlacesUtils.favicons.getFaviconForPage(Services.io.newURI(url), 64);
    if (!icon) {
      return;
    }
    const img = document.createElement("img");
    img.alt = "";
    img.src = "page-icon:" + url;
    img.addEventListener("load", () => tile.replaceChildren(img), { once: true });
  } catch (e) {}
}

function render() {
  const list = document.getElementById("sites");
  const sites = readSites();
  const items = sites.map((site, i) => {
    const li = document.createElement("li");
    const a = document.createElement("a");
    a.href = site.url;
    a.addEventListener("click", ev => {
      if (ev.button == 0 && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey) {
        ev.preventDefault();
        openInThisTab(site.url);
      }
    });
    const tile = document.createElement("span");
    tile.className = "tile";
    tile.textContent = siteName(site).charAt(0).toUpperCase();
    showFavicon(tile, site.url);
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = siteName(site);
    a.append(tile, name);
    const remove = document.createElement("button");
    remove.className = "remove";
    remove.title = "Retirer";
    remove.textContent = "×";
    remove.addEventListener("click", () => {
      const next = readSites();
      next.splice(i, 1);
      writeSites(next);
    });
    li.append(a, remove);
    return li;
  });
  const addLi = document.createElement("li");
  const add = document.createElement("button");
  add.className = "add";
  const plus = document.createElement("span");
  plus.className = "tile";
  plus.textContent = "+";
  const label = document.createElement("span");
  label.className = "name";
  label.textContent = "Ajouter";
  add.append(plus, label);
  add.addEventListener("click", () => {
    document.getElementById("add-site").hidden = false;
    document.getElementById("site-url").focus();
  });
  addLi.append(add);
  list.replaceChildren(...items, addLi);
}

document.getElementById("add-site").addEventListener("submit", e => {
  e.preventDefault();
  const urlInput = document.getElementById("site-url");
  try {
    const url = normalizeUrl(urlInput.value);
    const name = document.getElementById("site-name").value.trim();
    writeSites([...readSites(), name ? { url, name } : { url }]);
    e.target.reset();
    e.target.hidden = true;
  } catch (err) {
    urlInput.setCustomValidity("Adresse invalide");
    urlInput.reportValidity();
    urlInput.addEventListener("input", () => urlInput.setCustomValidity(""), { once: true });
  }
});
document.getElementById("cancel-site").addEventListener("click", () => {
  const form = document.getElementById("add-site");
  form.reset();
  form.hidden = true;
});

const observer = () => render();
Services.prefs.addObserver(PREF_SITES, observer);
window.addEventListener("unload", () => Services.prefs.removeObserver(PREF_SITES, observer));
render();

// --- État honnête de la vie privée (lu dans les réglages) ---
const telemetryOff = Services.prefs.getBoolPref("datareporting.healthreport.uploadEnabled", false) === false;
const chip = document.getElementById("chip-privacy");
if (!telemetryOff) {
  chip.textContent = "Télémétrie : voir about:sol";
}

// --- Suggestions pendant la frappe : historique et marque-pages locaux, rien n'est envoyé ---
const q = document.getElementById("q");
const box = document.getElementById("suggest");
let suggestions = [];
let active = -1;
let pending = 0;

function escapeLike(text) {
  return text.replace(/[/%_]/g, c => "/" + c);
}

async function querySuggestions(text) {
  const db = await PlacesUtils.promiseDBConnection();
  const rows = await db.executeCached(
    `SELECT url, title FROM moz_places
     WHERE hidden = 0 AND url LIKE 'http%' AND (url LIKE :q ESCAPE '/' OR title LIKE :q ESCAPE '/')
     ORDER BY frecency DESC LIMIT 6`,
    { q: `%${escapeLike(text)}%` }
  );
  return rows.map(r => ({ url: r.getResultByName("url"), title: r.getResultByName("title") }));
}

function renderSuggestions() {
  box.hidden = !suggestions.length;
  box.replaceChildren(...suggestions.map((s, i) => {
    const li = document.createElement("li");
    li.setAttribute("role", "option");
    li.setAttribute("aria-selected", String(i == active));
    const title = document.createElement("span");
    title.className = "s-title";
    title.textContent = s.title || s.url;
    const url = document.createElement("span");
    url.className = "s-url";
    url.textContent = s.url.replace(/^https?:\/\/(www\.)?/, "");
    li.append(title, url);
    li.addEventListener("mousedown", e => {
      e.preventDefault();
      openInThisTab(s.url);
    });
    return li;
  }));
}

q.addEventListener("input", () => {
  const text = q.value.trim();
  const ticket = ++pending;
  active = -1;
  if (text.length < 2) {
    suggestions = [];
    renderSuggestions();
    return;
  }
  setTimeout(async () => {
    if (ticket != pending) {
      return;
    }
    try {
      suggestions = await querySuggestions(text);
    } catch (e) {
      suggestions = [];
    }
    if (ticket == pending) {
      renderSuggestions();
    }
  }, 120);
});

q.addEventListener("keydown", e => {
  if (!suggestions.length) {
    return;
  }
  if (e.key == "ArrowDown" || e.key == "ArrowUp") {
    e.preventDefault();
    const n = suggestions.length;
    active = e.key == "ArrowDown" ? (active + 1) % n : (active - 1 + n) % n;
    renderSuggestions();
  } else if (e.key == "Enter" && active >= 0) {
    e.preventDefault();
    openInThisTab(suggestions[active].url);
  } else if (e.key == "Escape") {
    suggestions = [];
    renderSuggestions();
  }
});
q.addEventListener("blur", () => {
  box.hidden = true;
});
q.addEventListener("focus", () => {
  box.hidden = !suggestions.length;
});
