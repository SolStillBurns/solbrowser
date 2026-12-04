/* Sol Browser : fenêtre Tor.
 *
 * Dans Sol normal : bouton « Fenêtre Tor » qui lance une instance séparée de Sol, avec son propre
 * profil (dossier « sol-tor » à côté du profil courant). Aucune donnée n'est partagée avec Sol normal.
 *
 * Dans l'instance Tor (réglage sol.tor.instance, écrit dans le user.js de ce profil) :
 * - démarre le tor fourni avec Sol (dossier tor/ à côté de l'exécutable), sur un port local libre ;
 * - fait passer toutes les connexions par Tor (SOCKS5, DNS résolu par Tor) ;
 * - isole les circuits par site : chaque site visité reçoit ses propres circuits Tor ;
 * - tant que Tor n'est pas prêt, tout est bloqué (proxy vers un port fermé), jamais de connexion directe.
 */

import { AppConstants } from "resource://gre/modules/AppConstants.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  CustomizableUI: "moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs",
  Subprocess: "resource://gre/modules/Subprocess.sys.mjs",
});

const PREF_INSTANCE = "sol.tor.instance";
const PREF_EXTERNAL_PORT = "sol.tor.externalSocksPort";
const BLOCKED_PORT = 9; // port « discard », fermé : la connexion échoue au lieu de partir en direct
const STATUS_TOPIC = "sol-tor-status";
const TOR_PROFILE_DIRNAME = "sol-tor";

// Réglages imposés au profil Tor à chaque lancement.
const TOR_USER_PREFS = {
  "sol.tor.instance": true,
  "network.proxy.type": 1,
  "network.proxy.socks": "127.0.0.1",
  "network.proxy.socks_port": BLOCKED_PORT,
  "network.proxy.socks_version": 5,
  "network.proxy.socks_remote_dns": true,
  "network.proxy.socks5_remote_dns": true,
  "network.proxy.no_proxies_on": "",
  "network.proxy.allow_hijacking_localhost": true,
  "network.proxy.failover_direct": false,
  "network.proxy.share_proxy_settings": false,
  "network.dns.disabled": true,
  "network.dns.disablePrefetch": true,
  "network.trr.mode": 5,
  "network.http.http3.enable": false,
  "network.prefetch-next": false,
  "network.predictor.enabled": false,
  "network.http.speculative-parallel-limit": 0,
  "media.peerconnection.enabled": false,
  "geo.enabled": false,
  "browser.privatebrowsing.autostart": true,
  "privacy.resistFingerprinting": true,
  "privacy.resistFingerprinting.letterboxing": true,
  "browser.startup.page": 1,
  "browser.startup.homepage": "about:tor",
  "startup.homepage_welcome_url": "",
  "browser.aboutwelcome.enabled": false,
  "browser.newtabpage.enabled": false,
  "browser.shell.checkDefaultBrowser": false,
};

function nsFile(path) {
  const f = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
  f.initWithPath(path);
  return f;
}

function freeLocalPort() {
  const ss = Cc["@mozilla.org/network/server-socket;1"].createInstance(Ci.nsIServerSocket);
  ss.init(-1, true, 1);
  const port = ss.port;
  ss.close();
  return port;
}

export const SolTor = {
  // phase : off | starting | ready | missing | error
  state: { phase: "off", progress: 0, summary: "", log: [] },
  _proc: null,
  _port: 0,
  _nonce: String(Math.random()).slice(2),

  get isTorInstance() {
    return Services.prefs.getBoolPref(PREF_INSTANCE, false);
  },

  init() {
    if (!this.isTorInstance) {
      return;
    }
    this._registerFilter();
    Services.obs.addObserver(() => this._stop(), "quit-application");
    this.start().catch(e => this._setState({ phase: "error", summary: String(e) }));
  },

  // --- Sol normal : ouvrir la fenêtre Tor ---

  openTorWindow(win) {
    if (this.isTorInstance) {
      win?.OpenBrowserWindow();
      return;
    }
    this._launchTorInstance().catch(e => console.error("Sol : fenêtre Tor non ouverte", e));
  },

  async _launchTorInstance() {
    const dir = PathUtils.join(PathUtils.parent(PathUtils.profileDir), TOR_PROFILE_DIRNAME);
    await IOUtils.makeDirectory(dir, { ignoreExisting: true, createAncestors: true });
    const lines = Object.entries(TOR_USER_PREFS).map(
      ([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`
    );
    await IOUtils.writeUTF8(
      PathUtils.join(dir, "user.js"),
      `// Écrit par Sol à chaque ouverture de la fenêtre Tor. Ne pas modifier.\n${lines.join("\n")}\n`
    );
    // Même exécutable, autre profil : si l'instance Tor tourne déjà, elle ouvre une nouvelle fenêtre.
    const exe = Services.dirsvc.get("XREExeF", Ci.nsIFile);
    const proc = Cc["@mozilla.org/process/util;1"].createInstance(Ci.nsIProcess);
    proc.init(exe);
    const args = ["--profile", dir];
    proc.runwAsync(args, args.length);
  },

  _createButton() {
    if (lazy.CustomizableUI.getWidget("sol-tor-button")?.provider == lazy.CustomizableUI.PROVIDER_API) {
      return;
    }
    try {
      lazy.CustomizableUI.createWidget({
        id: "sol-tor-button",
        type: "button",
        label: "Fenêtre Tor",
        tooltiptext: "Ouvrir une fenêtre séparée qui passe par le réseau Tor",
        defaultArea: lazy.CustomizableUI.AREA_NAVBAR,
        onCommand: e => this.openTorWindow(e.target.ownerGlobal),
      });
    } catch (e) {
      // Déjà créé.
    }
  },

  onWindowReady(win) {
    this._createButton();
    const doc = win.document;
    if (this.isTorInstance) {
      doc.documentElement.setAttribute("sol-tor", "");
    }
    const anchor = doc.getElementById("menu_newPrivateWindow");
    if (anchor && !doc.getElementById("sol-menu-tor")) {
      const item = doc.createXULElement("menuitem");
      item.id = "sol-menu-tor";
      item.setAttribute("label", "Nouvelle fenêtre Tor");
      item.addEventListener("command", () => this.openTorWindow(win));
      anchor.after(item);
    }
  },

  // --- Instance Tor : lancer tor ---

  _setState(patch) {
    Object.assign(this.state, patch);
    Services.obs.notifyObservers(null, STATUS_TOPIC);
  },

  _torPaths() {
    const binDir = Services.dirsvc.get("GreBinD", Ci.nsIFile).path;
    const torDir = PathUtils.join(binDir, "tor");
    const exe = PathUtils.join(torDir, AppConstants.platform == "win" ? "tor.exe" : "tor");
    return { torDir, exe };
  },

  async start() {
    if (this._proc || this.state.phase == "ready") {
      return;
    }
    const external = Services.prefs.getIntPref(PREF_EXTERNAL_PORT, 0);
    if (external > 0) {
      // Tor déjà installé sur l'ordinateur (réglage avancé).
      this._port = external;
      this._setState({ phase: "ready", progress: 100, summary: `Tor externe, port ${external}` });
      return;
    }
    const { torDir, exe } = this._torPaths();
    if (!(await IOUtils.exists(exe))) {
      this._setState({ phase: "missing", summary: "Tor n'est pas inclus dans cette version de Sol." });
      return;
    }

    const dataDir = PathUtils.join(PathUtils.profileDir, "tor-data");
    await IOUtils.makeDirectory(dataDir, { ignoreExisting: true });
    const torrc = PathUtils.join(dataDir, "torrc");
    if (!(await IOUtils.exists(torrc))) {
      await IOUtils.writeUTF8(torrc, "# Réglages Tor supplémentaires (ponts, etc.).\n");
    }
    const defaults = PathUtils.join(dataDir, "torrc-defaults");
    await IOUtils.writeUTF8(defaults, "");
    const port = freeLocalPort();
    const args = [
      "--defaults-torrc", defaults,
      "-f", torrc,
      "--ignore-missing-torrc",
      "--DataDirectory", dataDir,
      "--SocksPort", `127.0.0.1:${port}`,
      "--ClientOnly", "1",
      "--AvoidDiskWrites", "1",
      "--Log", "notice stdout",
      "__OwningControllerProcess", String(Services.appinfo.processID),
    ];
    for (const geo of ["geoip", "geoip6"]) {
      const p = PathUtils.join(torDir, geo);
      if (await IOUtils.exists(p)) {
        args.push(geo == "geoip" ? "--GeoIPFile" : "--GeoIPv6File", p);
      }
    }

    this._setState({ phase: "starting", progress: 0, summary: "Démarrage de Tor…", log: [] });
    this._proc = await lazy.Subprocess.call({
      command: exe,
      arguments: args,
      workdir: torDir,
      stderr: "stdout",
      environmentAppend: true,
      environment: AppConstants.platform == "linux" ? { LD_LIBRARY_PATH: torDir } : {},
    });
    this._port = port;
    this._readLog(this._proc);
    this._proc.wait().then(({ exitCode }) => {
      this._proc = null;
      if (this.state.phase != "off") {
        this._setState({ phase: "error", summary: `Tor s'est arrêté (code ${exitCode}).` });
      }
    });
  },

  async _readLog(proc) {
    let buf = "";
    for (;;) {
      const chunk = await proc.stdout.readString();
      if (!chunk) {
        break;
      }
      buf += chunk;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      for (const line of lines) {
        this._onLogLine(line);
      }
    }
  },

  _onLogLine(line) {
    const log = [...this.state.log, line].slice(-40);
    const m = line.match(/Bootstrapped (\d+)%[^:]*:\s*(.*)$/);
    if (m) {
      const progress = parseInt(m[1], 10);
      this._setState({
        log,
        progress,
        phase: progress >= 100 ? "ready" : "starting",
        summary: progress >= 100 ? "Connecté au réseau Tor." : m[2],
      });
    } else {
      this._setState({ log });
    }
  },

  _stop() {
    this._setState({ phase: "off" });
    this._proc?.kill();
    this._proc = null;
  },

  // Nouvelle identité : nouveaux circuits, données effacées, fenêtres remplacées par une neuve.
  async newIdentity(win) {
    this._nonce = String(Math.random()).slice(2);
    await new Promise(resolve =>
      Services.clearData.deleteData(Ci.nsIClearDataService.CLEAR_ALL, resolve)
    );
    const old = [...Services.wm.getEnumerator("navigator:browser")];
    const fresh = win.OpenBrowserWindow();
    fresh.addEventListener("load", () => old.forEach(w => w.close()), { once: true });
  },

  // --- Instance Tor : tout le trafic par Tor, circuits séparés par site ---

  _registerFilter() {
    const pps = Cc["@mozilla.org/network/protocol-proxy-service;1"].getService(
      Ci.nsIProtocolProxyService
    );
    pps.registerChannelFilter(this._makeFilter(), 1000000);
  },

  // Séparé de _registerFilter pour être testé sans toucher au réseau du navigateur de test.
  _makeFilter() {
    const pps = Cc["@mozilla.org/network/protocol-proxy-service;1"].getService(
      Ci.nsIProtocolProxyService
    );
    return {
      QueryInterface: ChromeUtils.generateQI(["nsIProtocolProxyChannelFilter"]),
      applyFilter: (channel, defaultProxy, callback) => {
        const ready = this.state.phase == "ready" && this._port;
        const port = ready ? this._port : BLOCKED_PORT;
        // Tor (IsolateSOCKSAuth, actif par défaut) donne des circuits différents à chaque
        // couple identifiant/mot de passe SOCKS : un identifiant par site visité.
        const user = ready ? this._isolationKey(channel) : "blocked";
        callback.onProxyFilterResult(
          pps.newProxyInfoWithAuth(
            "socks", "127.0.0.1", port, user, this._nonce, "", "",
            Ci.nsIProxyInfo.TRANSPARENT_PROXY_RESOLVES_HOST, 0xffffffff, null
          )
        );
      },
    };
  },

  _isolationKey(channel) {
    try {
      const li = channel.loadInfo;
      let uri = null;
      if (li?.externalContentPolicyType == Ci.nsIContentPolicy.TYPE_DOCUMENT) {
        uri = channel.URI;
      } else {
        uri = li?.browsingContext?.top?.currentURI ?? null;
      }
      if (!uri) {
        const pk = li?.originAttributes?.partitionKey || li?.originAttributes?.firstPartyDomain;
        return pk || "sol-sans-site";
      }
      try {
        return Services.eTLD.getBaseDomain(uri);
      } catch (e) {
        return uri.host || "sol-sans-site";
      }
    } catch (e) {
      return "sol-sans-site";
    }
  },
};
