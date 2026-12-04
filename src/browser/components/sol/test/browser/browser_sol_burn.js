"use strict";
// Bouton Brûler : « Brûler ce site » efface cookies et historique du site et ferme ses onglets.

const { SolBurn } = ChromeUtils.importESModule("resource:///modules/SolBurn.sys.mjs");
const { PlacesTestUtils } = ChromeUtils.importESModule("resource://testing-common/PlacesTestUtils.sys.mjs");

const PAGE =
  getRootDirectory(gTestPath).replace("chrome://mochitests/content", "https://example.com") +
  "file_storage.html";

function cookiesFor(host) {
  return Services.cookies.getCookiesFromHost(host, {}).length;
}

add_task(async function burn_site_clears_cookies_history_and_tabs() {
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, PAGE);
  await PlacesTestUtils.addVisits(PAGE);
  ok(cookiesFor("example.com") > 0, "le site a posé un cookie");
  ok(await PlacesUtils.history.hasVisits(PAGE), "la visite est dans l'historique");

  const tabCount = gBrowser.tabs.length;
  await SolBurn.burnSite(window);

  is(cookiesFor("example.com"), 0, "cookie effacé");
  ok(!(await PlacesUtils.history.hasVisits(PAGE)), "historique du site effacé");
  ok(!tab.isConnected, "l'onglet du site est fermé");
  is(gBrowser.tabs.length, tabCount - 1, "un seul onglet fermé");
});

add_task(async function burn_last_hour_clears_recent_history() {
  const url = "https://example.org/recent";
  await PlacesTestUtils.addVisits(url);
  await SolBurn.burnLastHour(window);
  ok(!(await PlacesUtils.history.hasVisits(url)), "visite récente effacée");
});
