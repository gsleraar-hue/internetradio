// Controleert of alle vaste zenders nog uitzenden: node test-zenders.js (duurt ca. 15 seconden)
global.window = {}; require("./app/zenders.js");
const { volgTitels, npoBeeld } = require("./server.js");
const titel = (url) => new Promise((ok) => {
  let stop; const t = setTimeout(() => { stop(); ok("-"); }, 12000);
  stop = volgTitels(url, (s) => { if (s) { clearTimeout(t); stop(); ok(s); } }, () => { clearTimeout(t); ok("(stuurt geen titels)"); });
});
Promise.all(window.ZENDERS.map(async (z) => {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 12000);
  const stream = fetch(z.url, { signal: c.signal }).then(async (r) => {
    const d = await r.body.getReader().read();
    return (r.ok && d.value ? "OK   " : "FOUT ") + r.status + " " + r.headers.get("content-type");
  }).catch((e) => "FOUT " + (e.cause?.code || e.message)).finally(() => { clearTimeout(t); c.abort(); });
  const beeld = (async () => {
    let u = window.BEELD[z.id]; if (!u) return "";
    if (u.startsWith("npo:")) u = await npoBeeld(u.slice(4));
    if (!u) return "beeld FOUT";
    return fetch(u, { signal: AbortSignal.timeout(12000) }).then(async (r) => (r.ok && (await r.text()).startsWith("#EXTM3U") ? "beeld OK" : "beeld FOUT " + r.status)).catch(() => "beeld FOUT");
  })();
  const [s, n, b] = await Promise.all([stream, titel(z.url), beeld]);
  return `${z.naam.padEnd(20)} ${s.padEnd(26)} ${b.padEnd(15)} ${n}`;
})).then((r) => { console.log(r.join("\n")); process.exit(); });
