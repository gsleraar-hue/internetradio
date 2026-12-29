const { contextBridge, ipcRenderer } = require("electron");
let nr = 0, op = null;
ipcRenderer.on("titel", (e, id, titel) => { if (id === nr && op) op(titel); });
contextBridge.exposeInMainWorld("radioApp", {
  volgTitels: (url, cb) => { op = cb; ipcRenderer.send("titels", ++nr, url); },
  stopTitels: () => { op = null; ipcRenderer.send("titels", ++nr, null); },
  npoBeeld: (site) => ipcRenderer.invoke("npobeeld", site),
  stand: (s) => ipcRenderer.send("stand", s),
  opUpdate: (cb) => ipcRenderer.on("update", (e, versie) => cb(versie)),
  installeer: () => ipcRenderer.send("installeer"),
  opBediening: (cb) => ipcRenderer.on("bediening", (e, wat) => cb(wat))
});
