/* Sol Browser : réglages d'interface appliqués au démarrage.
 * Pour l'instant : active le thème Sol (noir, feu, or) au premier lancement.
 * Ensuite on ne touche plus au thème, pour respecter le choix de la personne. */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  AddonManager: "resource://gre/modules/AddonManager.sys.mjs",
  BuiltInThemes: "resource:///modules/BuiltInThemes.sys.mjs",
});

const THEME_ID = "sol@solbrowser.org";
const PREF_THEME_APPLIED = "sol.theme.applied";

export const SolUI = {
  init() {
    if (Services.prefs.getBoolPref(PREF_THEME_APPLIED, false)) {
      return;
    }
    this._applyTheme().catch(e => console.error("Sol : thème non appliqué", e));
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
};
