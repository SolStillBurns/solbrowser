"use strict";
// Fenêtre Tor : tant que Tor n'est pas prêt, tout part vers un port fermé (jamais en direct) ;
// une fois prêt, chaque site a son propre identifiant SOCKS (circuits séparés).

const { SolTor } = ChromeUtils.importESModule("resource:///modules/SolTor.sys.mjs");
const { NetUtil } = ChromeUtils.importESModule("resource://gre/modules/NetUtil.sys.mjs");

function docChannel(url) {
  return NetUtil.newChannel({
    uri: url,
    loadUsingSystemPrincipal: true,
    contentPolicyType: Ci.nsIContentPolicy.TYPE_DOCUMENT,
  });
}

function runFilter(url) {
  return new Promise(resolve =>
    SolTor._makeFilter().applyFilter(docChannel(url), null, { onProxyFilterResult: resolve })
  );
}

add_task(async function blocked_until_ready() {
  const saved = { ...SolTor.state };
  SolTor.state.phase = "starting";
  const proxy = await runFilter("https://example.com/");
  is(proxy.type, "socks", "toujours un proxy SOCKS");
  is(proxy.host, "127.0.0.1", "proxy local");
  is(proxy.port, 9, "port fermé tant que Tor démarre");
  Object.assign(SolTor.state, saved);
});

add_task(async function one_identity_per_site() {
  const saved = { state: { ...SolTor.state }, port: SolTor._port };
  SolTor.state.phase = "ready";
  SolTor._port = 45678;
  const a1 = await runFilter("https://www.example.com/a");
  const a2 = await runFilter("https://sub.example.com/b");
  const b = await runFilter("https://example.org/");
  is(a1.port, 45678, "port de Tor une fois prêt");
  ok(a1.flags & Ci.nsIProxyInfo.TRANSPARENT_PROXY_RESOLVES_HOST, "DNS résolu par Tor");
  is(a1.username, "example.com", "identifiant = site");
  is(a1.username, a2.username, "même site, même circuit");
  isnot(a1.username, b.username, "autre site, autre circuit");
  Object.assign(SolTor.state, saved.state);
  SolTor._port = saved.port;
});
