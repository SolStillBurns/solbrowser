/* Sol Browser : bouton « Brûler ».
 * Un clic ouvre un petit menu avec trois portées :
 * - Brûler ce site : historique, cookies, stockage, cache et permissions du site de l'onglet ;
 * - Brûler la dernière heure : historique, téléchargements, cookies et cache de la dernière heure ;
 * - Tout brûler : tout l'historique et toutes les traces, puis les onglets sont fermés.
 *   Les « sites gardés connectés » (îlots épinglés) gardent leur connexion.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  CustomizableUI: "moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs",
  FormHistory: "resource://gre/modules/FormHistory.sys.mjs",
  IslandsService: "resource:///modules/IslandsService.sys.mjs",
});

const HOME_URL = "about:accueil";
const CD = Ci.nsIClearDataService;

function clear(fn) {
  return new Promise(resolve => fn(() => resolve()));
}

function siteOfTab(tab) {
  const uri = tab?.linkedBrowser?.currentURI;
  if (!uri || !/^https?$/.test(uri.scheme)) {
    return null;
  }
  try {
    return Services.eTLD.getBaseDomain(uri);
  } catch (e) {
    return uri.host || null;
  }
}

export const SolBurn = {
  onWindowReady(win) {
    this._createButton();
    this._bindSplitViewKeys(win);
  },

  _createButton() {
    if (lazy.CustomizableUI.getWidget("sol-burn-button")?.provider == lazy.CustomizableUI.PROVIDER_API) {
      return;
    }
    try {
      lazy.CustomizableUI.createWidget({
        id: "sol-burn-button",
        type: "button",
        label: "Brûler",
        tooltiptext: "Effacer l'historique et les traces",
        defaultArea: lazy.CustomizableUI.AREA_NAVBAR,
        onCommand: e => this.showMenu(e.target),
      });
    } catch (e) {}
  },

  showMenu(button) {
    const win = button.ownerGlobal;
    const doc = win.document;
    let popup = doc.getElementById("sol-burn-popup");
    if (!popup) {
      popup = doc.createXULElement("menupopup");
      popup.id = "sol-burn-popup";
      const make = (id, label, fn) => {
        const item = doc.createXULElement("menuitem");
        item.id = id;
        item.setAttribute("label", label);
        item.addEventListener("command", () => fn(win).catch(console.error));
        popup.append(item);
        return item;
      };
      make("sol-burn-site", "Brûler ce site", w => this.burnSite(w));
      make("sol-burn-hour", "Brûler la dernière heure", w => this.burnLastHour(w));
      popup.append(doc.createXULElement("menuseparator"));
      make("sol-burn-all", "Tout brûler (historique, traces, onglets)", w => this.burnAll(w));
      doc.getElementById("mainPopupSet").append(popup);
    }
    const site = siteOfTab(win.gBrowser.selectedTab);
    const siteItem = doc.getElementById("sol-burn-site");
    siteItem.setAttribute("label", site ? `Brûler ${site}` : "Brûler ce site");
    siteItem.disabled = !site;
    popup.openPopup(button, "after_start");
  },

  async burnSite(win) {
    const site = siteOfTab(win.gBrowser.selectedTab);
    if (!site) {
      return;
    }
    await clear(cb =>
      Services.clearData.deleteDataFromSite(site, {}, true, CD.CLEAR_FORGET_ABOUT_SITE, cb)
    );
    // Les onglets du site sont fermés : leur page reviendrait sinon avec de nouvelles traces.
    for (const w of Services.wm.getEnumerator("navigator:browser")) {
      const tabs = w.gBrowser.tabs.filter(t => siteOfTab(t) == site);
      if (tabs.length == w.gBrowser.tabs.length) {
        w.gBrowser.addTrustedTab(HOME_URL);
      }
      w.gBrowser.removeTabs(tabs, { animate: false, skipPermitUnload: true });
    }
    Services.obs.notifyObservers(null, "browser:purge-session-history-for-domain", site);
  },

  async burnLastHour() {
    const to = Date.now() * 1000;
    const from = to - 3600 * 1000 * 1000;
    const flags =
      CD.CLEAR_HISTORY | CD.CLEAR_DOWNLOADS | CD.CLEAR_COOKIES | CD.CLEAR_DOM_STORAGES | CD.CLEAR_ALL_CACHES;
    await clear(cb => Services.clearData.deleteDataInTimeRange(from, to, true, flags, cb));
    await lazy.FormHistory.update({ op: "remove", firstUsedStart: from });
  },

  async burnAll(win) {
    // Historique, téléchargements, caches et état de session : partout.
    const global =
      CD.CLEAR_HISTORY | CD.CLEAR_DOWNLOADS | CD.CLEAR_ALL_CACHES | CD.CLEAR_AUTH_CACHE |
      CD.CLEAR_CONTENT_BLOCKING_RECORDS | CD.CLEAR_BOUNCE_TRACKING_PROTECTION_STATE;
    await clear(cb => Services.clearData.deleteData(global, cb));
    await lazy.FormHistory.update({ op: "remove" });

    // Cookies et stockage : partout sauf dans les îlots des sites gardés connectés.
    const kept = new Set(lazy.IslandsService.pinned.map(p => p.userContextId));
    const contexts = new Set([0, ...lazy.IslandsService._live.keys()]);
    for (const id of contexts) {
      if (!kept.has(id)) {
        await clear(cb => Services.clearData.deleteDataFromOriginAttributesPattern({ userContextId: id }, cb));
      }
    }
    await clear(cb => Services.clearData.deleteDataFromOriginAttributesPattern({ privateBrowsingId: 1 }, cb));

    // Onglets et onglets fermés récemment : une seule fenêtre neuve sur la page d'accueil.
    Services.obs.notifyObservers(null, "browser:purge-session-history");
    const others = [...Services.wm.getEnumerator("navigator:browser")].filter(w => w != win);
    const fresh = win.gBrowser.addTrustedTab(HOME_URL);
    win.gBrowser.removeAllTabsBut(fresh, { animate: false, skipPermitUnload: true });
    for (const w of others) {
      w.close();
    }
  },

  // Vue partagée (fonction de Firefox 161) : Ctrl+Alt+V pour l'ouvrir, Ctrl+Alt+Maj+V pour la séparer.
  _bindSplitViewKeys(win) {
    const doc = win.document;
    const add = doc.getElementById("key_addTabSplitView");
    const separate = doc.getElementById("key_separateTabSplitView");
    if (!add || add.getAttribute("key")) {
      return;
    }
    add.setAttribute("key", "V");
    add.setAttribute("modifiers", "accel,alt");
    separate?.setAttribute("key", "V");
    separate?.setAttribute("modifiers", "accel,alt,shift");
    // Un keyset n'est relu qu'à son insertion : on le réinsère pour activer les nouveaux raccourcis.
    const keyset = add.parentElement;
    keyset.parentElement.append(keyset);
  },
};
