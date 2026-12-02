/* about:tor : état de Tor dans l'instance Tor, bouton d'ouverture dans Sol normal. */
"use strict";

const { SolTor } = ChromeUtils.importESModule("resource:///modules/SolTor.sys.mjs");

const PHASES = {
  off: "Arrêté",
  starting: "Connexion au réseau Tor…",
  ready: "Connecté",
  missing: "Tor absent",
  error: "Erreur",
};

function render() {
  const s = SolTor.state;
  const phase = document.getElementById("phase");
  phase.textContent = PHASES[s.phase] ?? s.phase;
  phase.className = s.phase;
  document.getElementById("progress").value = s.progress;
  document.getElementById("summary").textContent = s.summary;
  document.getElementById("log").textContent = s.log.join("\n");
  document.getElementById("new-identity").disabled = s.phase != "ready";
}

if (SolTor.isTorInstance) {
  document.getElementById("lead").textContent =
    "Cette fenêtre passe par le réseau Tor. Les sites voient l'adresse d'un relais Tor, pas la tienne.";
  document.getElementById("tor-instance").hidden = false;
  document.getElementById("new-identity").addEventListener("click", () =>
    SolTor.newIdentity(window.browsingContext.topChromeWindow)
  );
  const observer = () => render();
  Services.obs.addObserver(observer, "sol-tor-status");
  window.addEventListener("unload", () => Services.obs.removeObserver(observer, "sol-tor-status"));
  render();
} else {
  document.getElementById("lead").textContent =
    "Ouvre une fenêtre séparée de Sol qui fait passer toute sa navigation par le réseau Tor.";
  document.getElementById("normal-instance").hidden = false;
  document.getElementById("open-tor").addEventListener("click", () =>
    SolTor.openTorWindow(window.browsingContext.topChromeWindow)
  );
}
