/* Sol Browser : prévient quand ta version de Sol a du retard sur les correctifs de sécurité.
 * Une fois par jour au plus, une seule requête sans cookie vers product-details.mozilla.org
 * (la liste publique des versions de Firefox). Rien d'autre n'est envoyé.
 * Désactivable : sol.update.check = false (about:config). Sol ne se met pas à jour tout seul :
 * il faut recompiler (voir l'issue ouverte automatiquement sur GitHub). */

import { AppConstants } from "resource://gre/modules/AppConstants.sys.mjs";

const PREF_CHECK = "sol.update.check";
const PREF_LAST = "sol.update.lastCheck";
const PREF_LATEST = "sol.update.latest";
const URL = "https://product-details.mozilla.org/1.0/firefox_versions.json";
const DAY = 24 * 60 * 60;

export const SolUpdate = {
  _checking: null,

  get current() {
    return AppConstants.MOZ_APP_VERSION_DISPLAY;
  },

  get latest() {
    return Services.prefs.getStringPref(PREF_LATEST, "");
  },

  get outdated() {
    const latest = this.latest;
    return !!latest && Services.vc.compare(latest, this.current) > 0;
  },

  onWindowReady(win) {
    if (!Services.prefs.getBoolPref(PREF_CHECK, true) || Services.prefs.getBoolPref("sol.tor.instance", false)) {
      return;
    }
    this.check()
      .then(() => this._notify(win))
      .catch(e => console.warn("Sol : vérification des mises à jour impossible", e));
  },

  async check(force = false) {
    const now = Math.floor(Date.now() / 1000);
    if (!force && now - Services.prefs.getIntPref(PREF_LAST, 0) < DAY) {
      return;
    }
    this._checking ??= (async () => {
      const r = await fetch(URL, { credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" });
      const data = await r.json();
      if (typeof data.LATEST_FIREFOX_VERSION == "string") {
        Services.prefs.setStringPref(PREF_LATEST, data.LATEST_FIREFOX_VERSION);
      }
      Services.prefs.setIntPref(PREF_LAST, now);
    })().finally(() => (this._checking = null));
    await this._checking;
  },

  _notify(win) {
    if (!this.outdated || win.closed || !win.gNotificationBox) {
      return;
    }
    if (win.gNotificationBox.getNotificationWithValue("sol-update")) {
      return;
    }
    win.gNotificationBox.appendNotification(
      "sol-update",
      {
        label: `Correctifs de sécurité disponibles : Sol est basé sur Firefox ${this.current}, la version ${this.latest} est sortie. Recompile Sol pour en profiter.`,
        priority: win.gNotificationBox.PRIORITY_WARNING_MEDIUM,
      },
      [
        {
          label: "Comment faire",
          callback: () => {
            win.openTrustedLinkIn("about:sol#mises-a-jour", "tab");
            return true;
          },
        },
      ]
    );
  },
};
