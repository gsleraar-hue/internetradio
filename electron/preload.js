const { contextBridge, ipcRenderer } = require("electron");
let nr = 0, op = null;
ipcRenderer.on("titel", (e, id, titel) => { if (id === nr && op) op(titel); });
contextBridge.exposeInMainWorld("radioApp", {
  volgTitels: (url, cb) => { op = cb; ipcRenderer.send("titels", ++nr, url); },
  stopTitels: () => { op = null; ipcRenderer.send("titels", ++nr, null); },
  npoBeeld: (site) => ipcRenderer.invoke("npobeeld", site),
  top2000: () => ipcRenderer.invoke("top2000"),
  film: (nu) => ipcRenderer.invoke("film", nu),
  zoekApparaten: () => ipcRenderer.invoke("zoekapparaten"),
  verbind: (id) => ipcRenderer.invoke("verbind", id),
  verbreek: () => ipcRenderer.send("verbreek"),
  zend: (z) => ipcRenderer.send("uitzend", z),
  zendVolume: (v) => ipcRenderer.send("uitvolume", v),
  zendGeluid: (b) => ipcRenderer.send("geluid", b),
  opUitzend: (cb) => ipcRenderer.on("uitzend", (e, soort, waarde) => cb(soort, waarde)),
  stand: (s) => ipcRenderer.send("stand", s),
  opUpdate: (cb) => ipcRenderer.on("update", (e, versie) => cb(versie)),
  installeer: () => ipcRenderer.send("installeer"),
  opBediening: (cb) => ipcRenderer.on("bediening", (e, wat) => cb(wat)),
  opStil: (cb) => ipcRenderer.on("wordstil", async () => { try { await cb(); } finally { ipcRenderer.send("stil"); } })
});
