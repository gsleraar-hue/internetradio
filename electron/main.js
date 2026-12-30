const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, net, protocol, screen, shell } = require("electron");
const fs = require("fs"), path = require("path"), { pathToFileURL } = require("url");
const { autoUpdater } = require("electron-updater");
const { volgTitels, npoBeeld, npoTop, npoFilm } = require("../server.js");
const { zoek, Chromecast, AirPlay } = require("./uitzenden.js");

const APP = path.join(__dirname, "..", "app"), START = "radio://app/index.html", MAC = process.platform === "darwin";
const beeld = (n) => nativeImage.createFromPath(path.join(__dirname, "iconen", n + ".png"));
if (process.env.RADIO_TESTMAP) app.setPath("userData", process.env.RADIO_TESTMAP);
app.setAppUserModelId("nl.janwolter.radio");
// Eigen adres in plaats van een poort: botst nooit met iets anders op de computer.
protocol.registerSchemesAsPrivileged([{ scheme: "radio", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

let venster, vak, afsluiten = false, stopTitels = null, nu = { speelt: false, zender: "", titel: "" }, nieuw = null;
// Teksten komen uit de app, in de gekozen taal; dit zijn alleen de beginwaarden.
let tekst = { afspelen: "Play", stoppen: "Stop", vorige: "Previous station", volgende: "Next station", openen: "Open window", afsluiten: "Quit", speeltDoor: "Radio", speeltDoorUitleg: "", bijwerken: "Update to {v}" };
const bestand = () => path.join(app.getPath("userData"), "venster.json");
const doe = (wat) => venster && venster.webContents.send("bediening", wat);
function toon() { if (!venster) return; if (venster.isMinimized()) venster.restore(); venster.show(); venster.focus(); }

function maakVenster() {
  let b = {}; try { b = JSON.parse(fs.readFileSync(bestand(), "utf8")); } catch { /* eerste keer */ }
  const zichtbaar = Number.isFinite(b.x) && screen.getAllDisplays().some(({ workArea: w }) => b.x + 100 > w.x && b.x + 100 < w.x + w.width && b.y >= w.y && b.y + 40 < w.y + w.height);
  venster = new BrowserWindow({
    width: b.width || 776, height: b.height || 804, ...(zichtbaar ? { x: b.x, y: b.y } : {}),
    minWidth: 380, minHeight: 480, show: false, title: "Radio", icon: beeld("app"), backgroundColor: "#0f2f2b", autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false }
  });
  venster.once("ready-to-show", () => venster.show());
  venster.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: "deny" }; });
  venster.webContents.on("will-navigate", (e, url) => { if (url !== START) e.preventDefault(); });
  // Geluid van zenders vrijgeven om te bewerken (Gelijk volume); geldt alleen voor geluid en beeld, niet voor andere gegevens.
  venster.webContents.session.webRequest.onHeadersReceived((d, klaar) => {
    if (d.resourceType !== "media" || !d.responseHeaders) return klaar({});
    const h = {}; for (const k in d.responseHeaders) if (!/^access-control-allow-(origin|credentials)$/i.test(k)) h[k] = d.responseHeaders[k];
    klaar({ responseHeaders: { ...h, "Access-Control-Allow-Origin": ["*"] } });
  });
  venster.webContents.session.setPermissionRequestHandler((w, soort, klaar) => klaar(soort === "fullscreen"));
  venster.on("close", (e) => {
    fs.writeFileSync(bestand(), JSON.stringify(venster.getNormalBounds()));
    // Speelt er iets, dan gaat de radio door in het systeemvak; anders sluit het programma.
    if (!afsluiten && nu.speelt) {
      e.preventDefault(); venster.hide();
      if (process.platform !== "win32") return;   // alleen Windows kent een ballon bij de klok
      const gemeld = path.join(app.getPath("userData"), "gemeld");
      if (!fs.existsSync(gemeld)) {
        fs.writeFileSync(gemeld, "");
        vak.displayBalloon({ iconType: "custom", icon: beeld("app"), title: tekst.speeltDoor, content: tekst.speeltDoorUitleg });
      }
    }
  });
  venster.on("closed", () => { venster = null; });
  venster.on("show", tekenKnoppen);
  venster.loadURL(START);
}

function tekenKnoppen() {
  if (!venster || process.platform !== "win32") return;
  venster.setThumbarButtons([
    { tooltip: tekst.vorige, icon: beeld("vorige"), click: () => doe("vorige") },
    { tooltip: nu.speelt ? tekst.stoppen : tekst.afspelen, icon: beeld(nu.speelt ? "stop" : "speel"), click: () => doe("wissel") },
    { tooltip: tekst.volgende, icon: beeld("volgende"), click: () => doe("volgende") }
  ]);
}
function tekenVak() {
  vak.setToolTip((nu.speelt ? [nu.zender, nu.titel].filter(Boolean).join("\n") : "Radio").slice(0, 120));
  vak.setContextMenu(Menu.buildFromTemplate([
    { label: (nu.zender || "Radio").replace(/&/g, "&&"), enabled: false },
    { type: "separator" },
    { label: nu.speelt ? tekst.stoppen : tekst.afspelen, click: () => doe("wissel") },
    { label: tekst.vorige, click: () => doe("vorige") },
    { label: tekst.volgende, click: () => doe("volgende") },
    { type: "separator" },
    ...(nieuw ? [{ label: tekst.bijwerken.replace("{v}", nieuw), click: installeer }] : []),
    { label: tekst.openen, click: toon },
    { label: tekst.afsluiten, click: () => { afsluiten = true; app.quit(); } }
  ]));
}

// Afspelen op een ander apparaat (uitzenden.js).
let apparaten = [], uit = null;
const meldUit = (soort, waarde) => { if (venster) venster.webContents.send("uitzend", soort, waarde); };
function verbreek() { const u = uit; uit = null; if (u) { u.removeAllListeners(); u.on("mislukt", () => {}); u.sluit(); } }
async function verbind(id) {
  verbreek();
  const a = apparaten.find((x) => x.id === id); if (!a) return "mis";
  const u = uit = a.soort === "cast" ? new Chromecast(a) : new AirPlay(a);
  u.on("stand", (s) => meldUit("stand", s)); u.on("volume", (v) => meldUit("volume", v));
  u.on("einde", () => { if (uit === u) { uit = null; meldUit("einde"); } });
  try { await u.open(); } catch (e) { console.error("uitzenden:", a.naam, e.message); if (uit === u) verbreek(); return /470|pairing/.test(e.message) ? "code" : "mis"; }
  if (uit !== u) { u.sluit(); return "mis"; }
  return "goed";
}
// Chromecast wil weten wat voor geluid er komt; dat staat bij de stream zelf.
async function soortStream(url) {
  if (/\.m3u8/i.test(url)) return "application/x-mpegURL";
  const stop = new AbortController(), klok = setTimeout(() => stop.abort(), 4000);
  try {
    const s = ((await net.fetch(url, { signal: stop.signal })).headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    return /mpegurl/.test(s) ? "application/x-mpegURL" : /aac/.test(s) ? "audio/aac" : /^(audio|application\/ogg)/.test(s) ? s : "audio/mpeg";
  } catch { return "audio/mpeg"; } finally { clearTimeout(klok); stop.abort(); }
}

// Nieuwe versies: op GitHub kijken, op de achtergrond ophalen, installeren bij afsluiten of via de knop.
// Op de Mac kan een programma zonder Apple-handtekening zichzelf niet vervangen: daar opent de knop de downloadpagina.
const UITGAVEN = "gsleraar-hue/internetradio/releases/latest";
function installeer() { if (!nieuw) return; if (MAC) return void shell.openExternal("https://github.com/" + UITGAVEN); afsluiten = true; autoUpdater.quitAndInstall(false, true); }   // false: met zichtbaar venster
function zoekUpdates() {
  if (!app.isPackaged) return;
  const meld = (versie) => { nieuw = versie; tekenVak(); if (venster) venster.webContents.send("update", nieuw); };
  const kijk = MAC ? async () => {
    try {
      const v = (await (await net.fetch("https://api.github.com/repos/" + UITGAVEN)).json()).tag_name.slice(1);
      if (v.localeCompare(app.getVersion(), "en", { numeric: true }) > 0) meld(v);
    } catch { /* geen internet: later opnieuw */ }
  } : () => autoUpdater.checkForUpdates().catch(() => { /* geen internet: later opnieuw */ });
  if (!MAC) { autoUpdater.autoInstallOnAppQuit = false; autoUpdater.on("error", () => {}); autoUpdater.on("update-downloaded", (i) => meld(i.version)); }
  setTimeout(kijk, 5000); setInterval(kijk, 6 * 3600 * 1000);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", toon);
  // Eerst het geluid stoppen (hier en op een ander apparaat), dan pas weg: zo blijft er in Windows geen open geluidskanaal achter.
  let stil = false;
  app.on("before-quit", (e) => {
    afsluiten = true; if (stopTitels) stopTitels();
    if (stil || !venster || venster.webContents.isCrashed()) { if (uit) { e.preventDefault(); verbreek(); setTimeout(() => app.quit(), 400); } return; }
    e.preventDefault();
    if (stil === null) return;   // is al bezig met stoppen
    stil = null;
    const weg = () => { if (stil) return; stil = true; verbreek(); setTimeout(() => app.quit(), 400); };
    ipcMain.once("stil", weg); setTimeout(weg, 2500);   // antwoordt het venster niet, dan toch sluiten
    venster.webContents.send("wordstil");
  });
  app.on("activate", toon);
  app.on("window-all-closed", () => app.quit());
  app.whenReady().then(() => {
    Menu.setApplicationMenu(MAC ? Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { role: "windowMenu" }]) : null);   // op de Mac horen Cmd+Q en Cmd+V in een menu
    protocol.handle("radio", (vraag) => {
      const f = path.join(APP, decodeURIComponent(new URL(vraag.url).pathname));
      if (!f.startsWith(APP + path.sep)) return new Response("", { status: 404 });
      return net.fetch(pathToFileURL(f).href).catch(() => new Response("", { status: 404 }));
    });
    ipcMain.on("titels", (e, id, url) => {
      if (stopTitels) stopTitels();
      stopTitels = url ? volgTitels(String(url), (t) => { if (venster) venster.webContents.send("titel", id, t); }, () => {}) : null;
    });
    ipcMain.on("installeer", installeer);
    ipcMain.handle("zoekapparaten", async () => (apparaten = await zoek()).map(({ id, naam, soort }) => ({ id, naam, soort })));
    ipcMain.handle("verbind", (e, id) => verbind(String(id)));
    ipcMain.on("verbreek", verbreek);
    ipcMain.on("uitzend", async (e, z) => {
      const u = uit; if (!u) return;
      if (!z) return u.stop();
      if (!u.speel) return;
      u.beurt = z.url; const type = await soortStream(String(z.url));
      if (uit === u && u.beurt === z.url) u.speel({ url: String(z.url), naam: String(z.naam), logo: z.logo ? String(z.logo) : "", type });
    });
    ipcMain.on("uitvolume", (e, v) => { if (uit) uit.volume(Math.max(0, Math.min(100, Math.round(+v) || 0))); });
    ipcMain.on("geluid", (e, b) => { if (uit && uit.geluid) uit.geluid(Buffer.from(b)); });
    ipcMain.handle("top2000", npoTop);
    ipcMain.handle("film", (e, nu) => npoFilm(+nu));
    ipcMain.handle("npobeeld", (e, site) => npoBeeld(String(site)));
    ipcMain.on("stand", (e, s) => { nu = { speelt: !!s.speelt, zender: String(s.zender || ""), titel: String(s.titel || "") }; if (uit && uit.titel) uit.titel(nu.titel || nu.zender, nu.titel ? nu.zender : ""); for (const k in tekst) if (s.tekst && s.tekst[k]) tekst[k] = String(s.tekst[k]); tekenVak(); tekenKnoppen(); });
    vak = new Tray(MAC ? beeld("vak").resize({ height: 18 }) : beeld("vak")); vak.on("click", toon); tekenVak();
    maakVenster(); zoekUpdates();
  });
}
