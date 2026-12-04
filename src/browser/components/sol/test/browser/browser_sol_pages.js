"use strict";
// Les pages Sol s'ouvrent, ont la navigation du Centre Sol et n'affichent pas d'erreur.

const PAGES = ["about:sol", "about:ilots", "about:apparence", "about:tor", "about:accueil"];

for (const url of PAGES) {
  add_task(async function page_loads() {
    const errors = [];
    const listener = {
      observe(msg) {
        if (msg instanceof Ci.nsIScriptError && msg.flags == Ci.nsIScriptError.errorFlag) {
          if (msg.sourceName?.startsWith("chrome://browser/content/sol/")) {
            errors.push(msg.errorMessage);
          }
        }
      },
    };
    Services.console.registerListener(listener);
    const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, url);
    await new Promise(r => setTimeout(r, 300));
    Services.console.unregisterListener(listener);

    const hasNav = await SpecialPowers.spawn(tab.linkedBrowser, [], () =>
      !!content.document.querySelector(".sol-nav, #search")
    );
    ok(hasNav, `${url} : navigation ou recherche présente`);
    Assert.deepEqual(errors, [], `${url} : aucune erreur de script`);
    BrowserTestUtils.removeTab(tab);
  });
}

add_task(async function home_search_opens_results() {
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "about:accueil");
  const loaded = BrowserTestUtils.browserLoaded(tab.linkedBrowser, false, url => !url.startsWith("about:"));
  await SpecialPowers.spawn(tab.linkedBrowser, [], () => {
    content.document.getElementById("q").value = "sol";
    content.document.getElementById("search").requestSubmit();
  });
  const url = await loaded;
  ok(/[?&]q=sol\b/.test(url), `la recherche ouvre la page de résultats (${url})`);
  BrowserTestUtils.removeTab(tab);
});
