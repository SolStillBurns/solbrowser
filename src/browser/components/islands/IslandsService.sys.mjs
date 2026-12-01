/* Sol Browser : îlots.
 *
 * Un îlot est un userContextId (le même mécanisme que les conteneurs Firefox) :
 * Gecko sépare déjà cookies, stockage, cache, connexions et permissions par userContextId.
 * Ce service décide seulement quel îlot reçoit chaque onglet, et quand effacer ses données.
 *
 *  - Îlots éphémères : un par onglet ouvert par l'utilisateur, ids dans une plage réservée,
 *    jamais déclarés dans ContextualIdentityService, effacés quand leur dernier onglet ferme.
 *  - Îlots épinglés : de vrais conteneurs Firefox (visibles, colorés), associés à des sites.
 *  - Héritage : Firefox fait déjà ouvrir les liens, popups et window.open d'un onglet dans le
 *    même userContextId ; ce service ne touche pas à ces ouvertures.
 *
 * Prefs : sol.islands.mode ("off" | "tab" | "navigation"), sol.islands.graceSeconds,
 *         sol.islands.pinned (JSON), sol.islands.live (JSON, interne), sol.islands.nextId (interne).
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  BrowserWindowTracker: "resource:///modules/BrowserWindowTracker.sys.mjs",
  ContextualIdentityService:
    "moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs",
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

// Plage réservée aux îlots éphémères, loin des ids des conteneurs créés par l'utilisateur.
const EPHEMERAL_MIN = 1_000_000;
const EPHEMERAL_MAX = 0x7fffffff;

const PREF_MODE = "sol.islands.mode";
const PREF_GRACE = "sol.islands.graceSeconds";
const PREF_PINNED = "sol.islands.pinned";
const PREF_LIVE = "sol.islands.live";
const PREF_NEXT = "sol.islands.nextId";

const PINNED_COLORS = ["blue", "turquoise", "green", "yellow", "orange", "red", "pink", "purple"];

function readJSONPref(name, fallback) {
  try {
    return JSON.parse(Services.prefs.getStringPref(name, ""));
  } catch (e) {
    return fallback;
  }
}

function writeJSONPref(name, value) {
  Services.prefs.setStringPref(name, JSON.stringify(value));
}

/** Site de premier niveau (eTLD+1) d'une URL, ou null pour about:, file:, etc. */
function siteOf(url) {
  try {
    const uri = typeof url == "string" ? Services.io.newURI(url) : url;
    if (!uri.schemeIs("http") && !uri.schemeIs("https")) {
      return null;
    }
    return Services.eTLD.getBaseDomain(uri);
  } catch (e) {
    // Adresse IP, localhost, URL invalide.
    try {
      return Services.io.newURI(url).host || null;
    } catch (e2) {
      return null;
    }
  }
}

export const IslandsService = {
  _initialized: false,
  // Îlots éphémères vivants : userContextId -> { fresh: bool }
  _live: new Map(),
  // Îlots en attente d'effacement : userContextId -> timer actif
  _pendingPurge: new Set(),

  get mode() {
    return Services.prefs.getStringPref(PREF_MODE, "tab");
  },

  get enabled() {
    return this.mode != "off";
  },

  isEphemeral(userContextId) {
    return userContextId >= EPHEMERAL_MIN && userContextId <= EPHEMERAL_MAX;
  },

  /* ------------------------------------------------------------------ */
  /* Démarrage                                                            */
  /* ------------------------------------------------------------------ */

  /** Catégorie browser-before-ui-startup : avant la première fenêtre. */
  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;

    // Tout îlot éphémère de la session précédente (fermeture normale, plantage) est purgé.
    // Les onglets restaurés gardent leur id mais repartent sans aucune donnée.
    const leftovers = readJSONPref(PREF_LIVE, []);
    for (const id of leftovers) {
      this._clearData(id);
    }
    writeJSONPref(PREF_LIVE, []);

    Services.obs.addObserver(this, "http-on-modify-request");
    Services.obs.addObserver(this, "quit-application-granted");
  },

  /** Catégorie browser-window-delayed-startup : une fois par fenêtre. */
  onWindowReady(win) {
    if (!this._initialized) {
      this.init();
    }
    if (lazy.PrivateBrowsingUtils.isWindowPrivate(win)) {
      // Les fenêtres privées sont déjà un îlot à part, effacé à leur fermeture.
      return;
    }
    this._wrapAddTab(win);
    win.gBrowser.tabContainer.addEventListener("TabClose", this);
    win.gBrowser.tabContainer.addEventListener("TabOpen", this);
    this._addTabMenuItems(win);

    // Onglets restaurés par la session : on les recense comme îlots vivants.
    for (const tab of win.gBrowser.tabs) {
      this._trackTab(tab);
    }
  },

  /* ------------------------------------------------------------------ */
  /* Affectation des onglets                                              */
  /* ------------------------------------------------------------------ */

  /**
   * Choisit l'îlot d'un nouvel onglet. Renvoie undefined pour laisser Firefox décider.
   *
   * Firefox (Tabbrowser.addTab, version 161) fait déjà hériter l'îlot de l'onglet d'origine quand
   * userContextId est absent et qu'il y a un onglet ouvreur : window.open (openerBrowser) ou lien
   * ouvert depuis l'onglet courant (relatedToCurrent, ou referrerInfo avec un référent).
   * Les liens cliqués dans une page passent déjà le userContextId de leur onglet.
   * On n'intervient donc que pour les onglets sans origine : Ctrl+T, favoris, liens externes.
   */
  resolveUserContextId(uri, params = {}) {
    if (!this.enabled || params.userContextId != null) {
      return params.userContextId;
    }
    const relatedToCurrent =
      params.relatedToCurrent ?? !!params.referrerInfo?.originalReferrer;
    if (params.openWindowInfo || params.openerBrowser || relatedToCurrent) {
      return undefined; // héritage géré par Firefox
    }
    const pinned = this.pinnedIslandForUrl(uri);
    if (pinned) {
      return pinned;
    }
    return this.allocateEphemeral();
  },

  allocateEphemeral() {
    let id = Services.prefs.getIntPref(PREF_NEXT, EPHEMERAL_MIN);
    if (id < EPHEMERAL_MIN || id >= EPHEMERAL_MAX) {
      id = EPHEMERAL_MIN;
    }
    while (this._live.has(id)) {
      id++;
    }
    Services.prefs.setIntPref(PREF_NEXT, id + 1);
    this._live.set(id, { fresh: true });
    this._saveLive();
    return id;
  },

  _wrapAddTab(win) {
    const gBrowser = win.gBrowser;
    if (gBrowser._solIslandsWrapped) {
      return;
    }
    gBrowser._solIslandsWrapped = true;
    const service = this;
    const original = gBrowser.addTab;
    // Tabbrowser est une classe (Tabbrowser.sys.mjs) : la propriété posée sur l'instance
    // masque la méthode du prototype, et addTrustedTab / addAdjacentTab passent par this.addTab.
    gBrowser.addTab = function (uriString, params = {}) {
      if (!params.skipSolIslands && !params.createLazyBrowser) {
        params = {
          ...params,
          userContextId: service.resolveUserContextId(uriString, params),
        };
      }
      return original.call(this, uriString, params);
    };
  },

  _trackTab(tab) {
    const id = tab.userContextId;
    if (this.isEphemeral(id)) {
      if (!this._live.has(id)) {
        this._live.set(id, { fresh: false });
        this._saveLive();
      }
      this._pendingPurge.delete(id);
    }
  },

  /* ------------------------------------------------------------------ */
  /* Sites épinglés : interception avant l'envoi de la requête            */
  /* ------------------------------------------------------------------ */

  /**
   * Un onglet vide (îlot éphémère tout neuf) qui part vers un site épinglé est rouvert
   * dans l'îlot épinglé, avant que la requête ne parte. L'onglet vide est fermé.
   */
  observe(subject, topic) {
    if (topic == "quit-application-granted") {
      // L'effacement des îlots restants se fait au prochain démarrage (init), pour ne pas
      // ralentir la fermeture.
      return;
    }
    if (topic != "http-on-modify-request" || !this.enabled) {
      return;
    }
    const channel = subject.QueryInterface(Ci.nsIHttpChannel);
    const loadInfo = channel.loadInfo;
    if (loadInfo.externalContentPolicyType != Ci.nsIContentPolicy.TYPE_DOCUMENT) {
      return;
    }
    const userContextId = loadInfo.originAttributes.userContextId;
    if (!this.isEphemeral(userContextId)) {
      return;
    }
    const state = this._live.get(userContextId);
    const pinnedId = this.pinnedIslandForUrl(channel.URI);
    if (state) {
      const wasFresh = state.fresh;
      state.fresh = false;
      if (!wasFresh || !pinnedId) {
        return;
      }
    } else if (!pinnedId) {
      return;
    }

    const browser = loadInfo.browsingContext?.top?.embedderElement;
    const win = browser?.ownerGlobal;
    const tab = win?.gBrowser?.getTabForBrowser(browser);
    if (!tab) {
      return;
    }
    channel.cancel(Cr.NS_BINDING_ABORTED);
    const url = channel.URI.spec;
    // Hors de l'observateur réseau : on manipule les onglets au tour suivant.
    Services.tm.dispatchToMainThread(() => {
      this._reopenTab(win, tab, url, pinnedId);
    });
  },

  _reopenTab(win, tab, url, userContextId) {
    const gBrowser = win.gBrowser;
    const newTab = gBrowser.addAdjacentTab(tab, url, {
      triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
      userContextId,
      tabGroup: tab.group,
      skipSolIslands: true,
    });
    if (gBrowser.selectedTab == tab) {
      gBrowser.selectedTab = newTab;
    }
    gBrowser.removeTab(tab, { animate: false });
  },

  /** Rouvre l'onglet dans un nouvel îlot éphémère (menu de l'onglet). */
  reopenInNewIsland(tab) {
    const win = tab.ownerGlobal;
    const url = tab.linkedBrowser.currentURI.spec;
    this._reopenTab(win, tab, url, this.allocateEphemeral());
  },

  /* ------------------------------------------------------------------ */
  /* Îlots épinglés                                                       */
  /* ------------------------------------------------------------------ */

  /** Liste : [{ userContextId, name, sites: ["exemple.fr", ...] }] */
  get pinned() {
    return readJSONPref(PREF_PINNED, []);
  },

  pinnedIslandForUrl(url) {
    const site = siteOf(url);
    if (!site) {
      return 0;
    }
    const entry = this.pinned.find(p => p.sites.includes(site));
    return entry ? entry.userContextId : 0;
  },

  /**
   * Épingle le site de l'onglet : crée (ou réutilise) un conteneur nommé d'après le site,
   * autorise ses cookies à survivre à la fermeture, et y rouvre l'onglet.
   * Les données de la session en cours ne sont pas déplacées : il faudra se reconnecter une fois.
   */
  pinTab(tab) {
    const url = tab.linkedBrowser.currentURI;
    const site = siteOf(url);
    if (!site) {
      return;
    }
    let userContextId = this.pinnedIslandForUrl(url);
    if (!userContextId) {
      const pinned = this.pinned;
      const color = PINNED_COLORS[pinned.length % PINNED_COLORS.length];
      const identity = lazy.ContextualIdentityService.create(site, "fingerprint", color);
      userContextId = identity.userContextId;
      pinned.push({ userContextId, name: site, sites: [site] });
      writeJSONPref(PREF_PINNED, pinned);
    }
    this._keepCookiesOnShutdown(site, userContextId);
    this._reopenTab(tab.ownerGlobal, tab, url.spec, userContextId);
  },

  /** Ajoute un site à un îlot épinglé existant (groupes de sites, SSO d'entreprise). */
  addSiteToPinned(userContextId, site) {
    const pinned = this.pinned;
    const entry = pinned.find(p => p.userContextId == userContextId);
    if (!entry || entry.sites.includes(site)) {
      return;
    }
    entry.sites.push(site);
    writeJSONPref(PREF_PINNED, pinned);
    this._keepCookiesOnShutdown(site, userContextId);
  },

  unpin(userContextId) {
    const pinned = this.pinned.filter(p => p.userContextId != userContextId);
    writeJSONPref(PREF_PINNED, pinned);
    lazy.ContextualIdentityService.remove(userContextId);
    this._clearData(userContextId);
  },

  _keepCookiesOnShutdown(site, userContextId) {
    // L'effacement à la fermeture épargne les sites dont les cookies sont « autorisés ».
    // Avec permissions.isolateBy.userContext, la permission vaut pour cet îlot seulement.
    for (const scheme of ["https", "http"]) {
      const principal = Services.scriptSecurityManager.createContentPrincipal(
        Services.io.newURI(`${scheme}://${site}`),
        { userContextId }
      );
      Services.perms.addFromPrincipal(
        principal,
        "cookie",
        Ci.nsICookiePermission.ACCESS_ALLOW
      );
    }
  },

  /* ------------------------------------------------------------------ */
  /* Fermeture des onglets et effacement                                  */
  /* ------------------------------------------------------------------ */

  handleEvent(event) {
    const tab = event.target;
    if (event.type == "TabOpen") {
      this._trackTab(tab);
      return;
    }
    if (event.type != "TabClose") {
      return;
    }
    const id = tab.userContextId;
    if (!this.isEphemeral(id)) {
      return;
    }
    // L'onglet en cours de fermeture est encore dans la liste : on l'exclut.
    if (this._countTabs(id, tab) > 0) {
      return;
    }
    this._schedulePurge(id);
  },

  _countTabs(userContextId, excludeTab = null) {
    let count = 0;
    for (const win of lazy.BrowserWindowTracker.orderedWindows) {
      for (const t of win.gBrowser.tabs) {
        if (t != excludeTab && !t.closing && t.userContextId == userContextId) {
          count++;
        }
      }
    }
    return count;
  },

  _schedulePurge(userContextId) {
    // Délai de grâce : « Rouvrir l'onglet fermé » dans ce délai retrouve sa session.
    const grace = Services.prefs.getIntPref(PREF_GRACE, 10) * 1000;
    this._pendingPurge.add(userContextId);
    lazy.setTimeout(() => {
      if (!this._pendingPurge.has(userContextId)) {
        return; // un onglet a été rouvert dans l'îlot entre-temps
      }
      if (this._countTabs(userContextId) > 0) {
        this._pendingPurge.delete(userContextId);
        return;
      }
      this._pendingPurge.delete(userContextId);
      this._live.delete(userContextId);
      this._saveLive();
      this._clearData(userContextId);
    }, grace);
  },

  _clearData(userContextId) {
    // Efface tout ce que Gecko range sous cet userContextId : cookies, stockage, cache,
    // service workers, connexions, permissions, etc.
    Services.clearData.deleteDataFromOriginAttributesPattern({ userContextId });
  },

  _saveLive() {
    writeJSONPref(PREF_LIVE, [...this._live.keys()]);
  },

  /* ------------------------------------------------------------------ */
  /* Menu de l'onglet                                                     */
  /* ------------------------------------------------------------------ */

  _addTabMenuItems(win) {
    const doc = win.document;
    const menu = doc.getElementById("tabContextMenu");
    if (!menu || doc.getElementById("sol-islands-pin")) {
      return;
    }
    const separator = doc.createXULElement("menuseparator");
    const pin = doc.createXULElement("menuitem");
    pin.id = "sol-islands-pin";
    pin.setAttribute("label", "Garder ce site connecté");
    const fresh = doc.createXULElement("menuitem");
    fresh.id = "sol-islands-reopen";
    fresh.setAttribute("label", "Rouvrir dans un nouvel îlot");
    menu.append(separator, pin, fresh);

    pin.addEventListener("command", () => this.pinTab(win.TabContextMenu.contextTab));
    fresh.addEventListener("command", () =>
      this.reopenInNewIsland(win.TabContextMenu.contextTab)
    );
    menu.addEventListener("popupshowing", () => {
      const tab = win.TabContextMenu.contextTab;
      const hasSite = !!siteOf(tab?.linkedBrowser.currentURI);
      const isPinned = !!tab && !this.isEphemeral(tab.userContextId) && tab.userContextId != 0;
      pin.hidden = !this.enabled || !hasSite || isPinned;
      fresh.hidden = !this.enabled || !hasSite;
      separator.hidden = pin.hidden && fresh.hidden;
    });
  },
};
