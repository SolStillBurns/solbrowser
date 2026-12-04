"use strict";
// Onglets qui expirent : jamais par défaut ; en mode « close », un onglet inactif est fermé,
// mais jamais l'onglet affiché ni un onglet épinglé.

const { SolUI } = ChromeUtils.importESModule("resource:///modules/SolUI.sys.mjs");

add_task(async function off_by_default() {
  const tab = BrowserTestUtils.addTab(gBrowser, "about:blank");
  tab.updateLastAccessed(Date.now() - 48 * 3600 * 1000);
  SolUI._expireTabs();
  ok(tab.isConnected, "rien n'expire quand l'option est désactivée");
  BrowserTestUtils.removeTab(tab);
});

add_task(async function close_mode_closes_old_background_tabs_only() {
  await SpecialPowers.pushPrefEnv({ set: [["sol.tabs.expire", "close"], ["sol.tabs.expireMinutes", 30]] });
  const old = BrowserTestUtils.addTab(gBrowser, "about:blank");
  const pinned = BrowserTestUtils.addTab(gBrowser, "about:blank");
  gBrowser.pinTab(pinned);
  const recent = BrowserTestUtils.addTab(gBrowser, "about:blank");
  const longAgo = Date.now() - 2 * 3600 * 1000;
  old.updateLastAccessed(longAgo);
  pinned.updateLastAccessed(longAgo);
  recent.updateLastAccessed(Date.now());
  gBrowser.selectedTab.updateLastAccessed(longAgo);

  SolUI._expireTabs();

  ok(!old.isConnected, "l'onglet inactif depuis 2 h est fermé");
  ok(pinned.isConnected, "l'onglet épinglé reste");
  ok(recent.isConnected, "l'onglet récent reste");
  ok(gBrowser.selectedTab.isConnected, "l'onglet affiché reste");

  gBrowser.unpinTab(pinned);
  BrowserTestUtils.removeTab(pinned);
  BrowserTestUtils.removeTab(recent);
});
