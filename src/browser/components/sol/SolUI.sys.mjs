/* Sol Browser : interface modulable.
 * - active le thème Sol au premier lancement (ensuite on respecte le choix de la personne) ;
 * - applique dans chaque fenêtre les réglages sol.ui.* choisis dans about:apparence ;
 * - charge les thèmes CSS personnels de <profil>/chrome/sol-themes. */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  AboutNewTab: "resource:///modules/AboutNewTab.sys.mjs",
  AddonManager: "resource://gre/modules/AddonManager.sys.mjs",
  BrowserWindowTracker: "resource:///modules/BrowserWindowTracker.sys.mjs",
  BuiltInThemes: "resource:///modules/BuiltInThemes.sys.mjs",
  setInterval: "resource://gre/modules/Timer.sys.mjs",
  CustomizableUI: "moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs",
});

const THEME_ID = "sol@solbrowser.org";
const PREF_THEME_APPLIED = "sol.theme.applied";
const PREF_AUTOHIDE = "sol.ui.autohideNavbar";
const PREF_GAP = "sol.ui.contentGap";
const PREF_STYLE = "sol.ui.solStyle";
const PREF_USER_THEMES = "sol.ui.userThemes";
const PREF_DENSITY = "browser.uidensity";
const PREF_CLEANED = "sol.ui.firefoxButtonsRemoved";
// Boutons propres à Firefox retirés une fois de la barre (la personne peut les remettre).
const FIREFOX_WIDGETS = ["firefox-view-button", "fxa-toolbar-menu-button"];
const HOME_URL = "about:accueil";
const LAYOUT_SHEET = "chrome://browser/content/sol/sol-layout.css";

const EXAMPLE_THEME = `/* Exemple de thème CSS personnel pour Sol.
 * Coche-le dans about:apparence pour l'appliquer. Il agit sur l'interface, pas sur les sites.
 * Astuce : Ctrl+Alt+Maj+I ouvre la boîte à outils du navigateur pour trouver les sélecteurs
 * (activer d'abord devtools.chrome.enabled et devtools.debugger.remote-enabled dans about:config). */

/* Onglet actif : liseré dégradé feu. */
.tab-background[selected] {
  border-bottom: 2px solid transparent;
  border-image: linear-gradient(90deg, #f6c453, #e5502a) 1;
}

/* Barre d'adresse plus arrondie. */
#urlbar-background {
  border-radius: 14px !important;
}
`;

function themesDir() {
  return PathUtils.join(PathUtils.profileDir, "chrome", "sol-themes");
}

export const SolUI = {
  _windows: new Set(),
  _loadedUserSheets: new WeakMap(),
  _themeStamp: Date.now(),

  init() {
    // Onglets qui expirent : vérification chaque minute (rien ne se passe si sol.tabs.expire = "off").
    lazy.setInterval(() => this._expireTabs(), 60 * 1000);
    // Nouvel onglet : la page d'accueil Sol (sauf dans l'instance Tor, qui garde about:tor).
    if (!Services.prefs.getBoolPref("sol.tor.instance", false)) {
      lazy.AboutNewTab.newTabURL = HOME_URL;
    }
    for (const p of [PREF_AUTOHIDE, PREF_GAP, PREF_DENSITY, PREF_STYLE]) {
      Services.prefs.addObserver(p, () => this._forEachWindow(w => this._applyLayout(w)));
    }
    Services.prefs.addObserver(PREF_USER_THEMES, () =>
      this._forEachWindow(w => this._applyUserThemes(w))
    );
    if (!Services.prefs.getBoolPref(PREF_THEME_APPLIED, false)) {
      this._applyTheme().catch(e => console.error("Sol : thème non appliqué", e));
    }
  },

  async _applyTheme() {
    let addon = await lazy.AddonManager.getAddonByID(THEME_ID);
    if (!addon) {
      await lazy.BuiltInThemes.ensureBuiltInThemes();
      addon = await lazy.AddonManager.getAddonByID(THEME_ID);
    }
    if (!addon) {
      return;
    }
    if (!addon.isActive) {
      await addon.enable();
    }
    Services.prefs.setBoolPref(PREF_THEME_APPLIED, true);
  },

  // Appelé pour chaque nouvelle fenêtre (browser-window-delayed-startup).
  onWindowReady(win) {
    if (!win || this._windows.has(win)) {
      return;
    }
    this._windows.add(win);
    // Barre d'adresse vide sur la page d'accueil, comme pour about:home.
    if (Array.isArray(win.gInitialPages) && !win.gInitialPages.includes(HOME_URL)) {
      win.gInitialPages.push(HOME_URL);
    }
    win.addEventListener("unload", () => this._windows.delete(win), { once: true });
    win.windowUtils.loadSheetUsingURIString(LAYOUT_SHEET, win.windowUtils.AUTHOR_SHEET);
    this._applyLayout(win);
    this._applyUserThemes(win);
    this._addMenuItem(win);
    this._removeFirefoxWidgets();
  },

  _removeFirefoxWidgets() {
    if (Services.prefs.getBoolPref(PREF_CLEANED, false)) {
      return;
    }
    for (const id of FIREFOX_WIDGETS) {
      try {
        lazy.CustomizableUI.removeWidgetFromArea(id);
      } catch (e) {}
    }
    Services.prefs.setBoolPref(PREF_CLEANED, true);
  },

  _forEachWindow(fn) {
    for (const win of this._windows) {
      if (!win.closed) {
        fn(win);
      }
    }
  },

  _applyLayout(win) {
    const root = win.document.documentElement;
    const autohide = Services.prefs.getBoolPref(PREF_AUTOHIDE, false);
    if (autohide) {
      // Hauteur réelle de la barre, mesurée avant de la masquer (elle change avec la densité).
      root.removeAttribute("sol-autohide-navbar");
      win.requestAnimationFrame(() => {
        const h = win.document.getElementById("nav-bar")?.getBoundingClientRect().height;
        if (h) {
          root.style.setProperty("--sol-navbar-height", `${Math.ceil(h)}px`);
        }
        root.setAttribute("sol-autohide-navbar", "");
      });
    } else {
      root.removeAttribute("sol-autohide-navbar");
    }

    root.toggleAttribute("sol-style", Services.prefs.getBoolPref(PREF_STYLE, true));

    const gap = Math.max(0, Math.min(32, Services.prefs.getIntPref(PREF_GAP, 0)));
    if (gap) {
      root.style.setProperty("--sol-content-gap", `${gap}px`);
      root.setAttribute("sol-content-gap", "");
    } else {
      root.removeAttribute("sol-content-gap");
    }
  },

  _expireTabs() {
    const mode = Services.prefs.getStringPref("sol.tabs.expire", "off");
    if (mode != "unload" && mode != "close") {
      return;
    }
    const minutes = Math.max(5, Services.prefs.getIntPref("sol.tabs.expireMinutes", 240));
    const limit = Date.now() - minutes * 60 * 1000;
    this._forEachWindow(win => {
      const gBrowser = win.gBrowser;
      const expired = gBrowser.tabs.filter(
        tab =>
          !tab.pinned &&
          !tab.selected &&
          !tab.multiselected &&
          !tab.hasAttribute("soundplaying") &&
          !tab.splitview &&
          tab.lastAccessed &&
          tab.lastAccessed < limit &&
          (mode == "close" || tab.linkedPanel)
      );
      for (const tab of expired) {
        if (mode == "unload") {
          gBrowser.discardBrowser(tab);
        } else {
          gBrowser.removeTab(tab, { animate: false });
        }
      }
    });
  },

  // Entrée « Apparence de Sol… » dans le menu contextuel des barres d'outils.
  _addMenuItem(win) {
    const doc = win.document;
    const popup = doc.getElementById("toolbar-context-menu");
    if (!popup || doc.getElementById("sol-context-apparence")) {
      return;
    }
    const item = doc.createXULElement("menuitem");
    item.id = "sol-context-apparence";
    item.setAttribute("label", "Apparence de Sol…");
    item.addEventListener("command", () => this.openApparence(win));
    popup.append(item);
  },

  openApparence(win) {
    win.switchToTabHavingURI("about:apparence", true);
  },

  // --- Thèmes CSS personnels ---

  enabledUserThemes() {
    return Services.prefs
      .getStringPref(PREF_USER_THEMES, "")
      .split("|")
      .filter(Boolean);
  },

  setUserThemeEnabled(name, enabled) {
    const list = new Set(this.enabledUserThemes());
    if (enabled) {
      list.add(name);
    } else {
      list.delete(name);
    }
    Services.prefs.setStringPref(PREF_USER_THEMES, [...list].join("|"));
  },

  async listUserThemes() {
    const dir = themesDir();
    if (!(await IOUtils.exists(dir))) {
      return [];
    }
    const children = await IOUtils.getChildren(dir);
    return children
      .map(p => PathUtils.filename(p))
      .filter(n => n.toLowerCase().endsWith(".css"))
      .sort();
  },

  async openUserThemesFolder() {
    const dir = themesDir();
    await IOUtils.makeDirectory(dir, { ignoreExisting: true, createAncestors: true });
    const example = PathUtils.join(dir, "exemple.css");
    if (!(await IOUtils.exists(example))) {
      await IOUtils.writeUTF8(example, EXAMPLE_THEME);
    }
    const file = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
    file.initWithPath(dir);
    try {
      file.launch();
    } catch (e) {
      file.reveal();
    }
  },

  // Relit les fichiers depuis le disque (après une modification).
  reloadUserThemes() {
    this._themeStamp = Date.now();
    this._forEachWindow(w => this._applyUserThemes(w));
  },

  _applyUserThemes(win) {
    const utils = win.windowUtils;
    for (const uri of this._loadedUserSheets.get(win) ?? []) {
      try {
        utils.removeSheetUsingURIString(uri, utils.AUTHOR_SHEET);
      } catch (e) {}
    }
    const loaded = [];
    const dir = themesDir();
    for (const name of this.enabledUserThemes()) {
      // Un nom de fichier seul, jamais un chemin : on reste dans le dossier des thèmes.
      if (name.includes("/") || name.includes("\\") || !name.toLowerCase().endsWith(".css")) {
        continue;
      }
      const file = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
      file.initWithPath(PathUtils.join(dir, name));
      if (!file.exists()) {
        continue;
      }
      const uri = `${Services.io.newFileURI(file).spec}?v=${this._themeStamp}`;
      try {
        utils.loadSheetUsingURIString(uri, utils.AUTHOR_SHEET);
        loaded.push(uri);
      } catch (e) {
        console.error(`Sol : thème ${name} non chargé`, e);
      }
    }
    this._loadedUserSheets.set(win, loaded);
  },
};
