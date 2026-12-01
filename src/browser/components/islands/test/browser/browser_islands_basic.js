"use strict";

const { IslandsService } = ChromeUtils.importESModule(
  "resource:///modules/IslandsService.sys.mjs"
);

const PAGE =
  getRootDirectory(gTestPath).replace("chrome://mochitests/content", "https://example.com") +
  "file_storage.html";

async function openUserTab(url) {
  // Simule un onglet ouvert par l'utilisateur (Ctrl+T, barre d'adresse, favori).
  const tab = BrowserTestUtils.addTab(gBrowser, url);
  await BrowserTestUtils.browserLoaded(tab.linkedBrowser, false, url);
  return tab;
}

function readFound(tab) {
  return SpecialPowers.spawn(tab.linkedBrowser, [], () => content.wrappedJSObject.found);
}

add_task(async function two_tabs_same_site_do_not_share_data() {
  const tabA = await openUserTab(PAGE);
  const tabB = await openUserTab(PAGE);

  ok(IslandsService.isEphemeral(tabA.userContextId), "onglet A dans un îlot éphémère");
  ok(IslandsService.isEphemeral(tabB.userContextId), "onglet B dans un îlot éphémère");
  isnot(tabA.userContextId, tabB.userContextId, "îlots différents");

  const foundB = await readFound(tabB);
  is(foundB.cookie, "", "B ne voit pas le cookie posé par A");
  is(foundB.storage, null, "B ne voit pas le localStorage de A");

  BrowserTestUtils.removeTab(tabA);
  BrowserTestUtils.removeTab(tabB);
});

add_task(async function popup_inherits_island() {
  const tab = await openUserTab(PAGE);
  const popupPromise = BrowserTestUtils.waitForNewTab(gBrowser, PAGE, true);
  await SpecialPowers.spawn(tab.linkedBrowser, [PAGE], url => {
    content.window.open(url, "_blank");
  });
  const popup = await popupPromise;
  is(popup.userContextId, tab.userContextId, "window.open garde l'îlot de l'onglet");

  const found = await readFound(popup);
  is(found.cookie, "sol=present", "la popup voit les cookies de son îlot");

  BrowserTestUtils.removeTab(popup);
  BrowserTestUtils.removeTab(tab);
});

add_task(async function closing_last_tab_clears_island() {
  const tab = await openUserTab(PAGE);
  const id = tab.userContextId;
  BrowserTestUtils.removeTab(tab);

  await TestUtils.waitForCondition(
    () =>
      !Services.cookies.getCookiesWithOriginAttributes(JSON.stringify({ userContextId: id }))
        .length,
    "cookies de l'îlot effacés après fermeture"
  );

  // Un nouvel onglet ne retrouve rien, même s'il réutilisait le même id.
  const again = await openUserTab(PAGE);
  const found = await readFound(again);
  is(found.cookie, "", "aucun cookie ne survit");
  BrowserTestUtils.removeTab(again);
});

add_task(async function mode_off_keeps_default_context() {
  await SpecialPowers.pushPrefEnv({ set: [["sol.islands.mode", "off"]] });
  const tab = await openUserTab(PAGE);
  is(tab.userContextId, 0, "mode off : contexte par défaut de Firefox");
  BrowserTestUtils.removeTab(tab);
  await SpecialPowers.popPrefEnv();
});
