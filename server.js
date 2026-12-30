// Kleine lokale server: levert de app en leest welk nummer een stream meestuurt.
// Geen pakketten nodig. Starten: node server.js
const http = require("http"), https = require("https"), fs = require("fs"), path = require("path");
const dns = require("dns"), net = require("net");
const POORT = 8820, MAP = path.join(__dirname, "app");
const SOORT = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };

// Zenderadressen komen deels uit een openbare lijst: nooit het eigen netwerk benaderen.
const prive = new net.BlockList();
[["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16], ["224.0.0.0", 3]].forEach(([a, n]) => prive.addSubnet(a, n));
[["::", 127], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["64:ff9b::", 96]].forEach(([a, n]) => prive.addSubnet(a, n, "ipv6"));
const isPrive = (ip) => prive.check(ip, net.isIPv6(ip) ? "ipv6" : "ipv4");
function zoekAdres(host, opties, klaar) {
  dns.lookup(host, { ...opties, all: true }, (fout, adressen) => {
    if (fout) return klaar(fout);
    if (adressen.some((a) => isPrive(a.address))) return klaar(new Error("geweigerd adres"));
    opties.all ? klaar(null, adressen) : klaar(null, adressen[0].address, adressen[0].family);
  });
}

// Volgt de ICY-metadata (StreamTitle) van een stream en meldt elke nieuwe titel.
// Geeft een stopfunctie terug. opEinde: de zender stuurt niets mee of de verbinding is weg.
function volgTitels(adres, opTitel, opEinde) {
  let req, uit = false, laatste = null;
  const stop = () => { uit = true; if (req) req.destroy(); };
  const einde = () => { if (uit) return; stop(); opEinde(); };
  const open = (doel, stap) => {
    let u; try { u = new URL(doel); } catch { return setImmediate(einde); }
    const host = u.hostname.replace(/^\[|\]$/g, "");
    if (!/^https?:$/.test(u.protocol) || stap > 5 || (net.isIP(host) && isPrive(host))) return setImmediate(einde);
    const dit = (u.protocol === "https:" ? https : http).get(u, { lookup: zoekAdres, headers: { "Icy-MetaData": "1", "User-Agent": "Mozilla/5.0" } }, (r) => {
      r.on("error", () => { if (dit === req) einde(); });
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
        let volgende; try { volgende = new URL(r.headers.location, u).href; } catch { return einde(); }
        req = null; r.destroy();
        return open(volgende, stap + 1);
      }
      const om = parseInt(r.headers["icy-metaint"], 10);
      if (r.statusCode !== 200 || !om || om > 1e6) return einde();
      r.on("end", einde);
      let buf = Buffer.alloc(0);
      r.on("data", (d) => {
        if (uit) return;
        buf = Buffer.concat([buf, d]);
        while (buf.length > om) {
          const n = buf[om] * 16;
          if (buf.length < om + 1 + n) return;
          const blok = buf.subarray(om + 1, om + 1 + n);
          buf = buf.subarray(om + 1 + n);
          if (!n) continue;
          let s = blok.toString("utf8");
          if (s.includes("\uFFFD")) s = blok.toString("latin1");
          const m = s.match(/StreamTitle='([\s\S]*?)';/);
          const titel = m ? m[1].trim() : "";
          if (titel !== laatste) { laatste = titel; opTitel(titel); }
        }
      });
    });
    req = dit;
    dit.setTimeout(20000, () => dit.destroy());
    dit.on("error", () => { if (dit === req) einde(); });
    dit.on("close", () => { if (dit === req) einde(); });
  };
  open(adres, 0);
  return stop;
}

// NPO geeft elke bezoeker van de kijkpagina een tijdelijk adres voor het studiobeeld.
const NPO = new Set(["www.nporadio1.nl", "www.nporadio2.nl", "www.npo3fm.nl", "www.npoklassiek.nl"]);
async function npoBeeld(site) {
  if (!NPO.has(site)) return null;
  const pagina = `https://${site}/live`, haal = (u, o) => fetch(u, { ...o, signal: AbortSignal.timeout(8000) });
  try {
    const html = await (await haal(pagina)).text();
    const adres = (html.match(/"tokenUrl":"(https:\/\/[^"\/]+\.nporadio\.nl\/[^"]+)"/) || [])[1];
    if (!adres) return null;
    const { playerToken } = await (await haal(adres)).json();
    const r = await haal("https://prod.npoplayer.nl/stream-link", { method: "POST", headers: { Authorization: playerToken, "Content-Type": "application/json" }, body: JSON.stringify({ profileName: "hls", drmType: "fairplay", referrerUrl: pagina }) });
    const { stream } = await r.json();
    return stream && !stream.drm && /^https:/.test(stream.streamURL) ? stream.streamURL : null;
  } catch { return null; }
}

// Top 2000: Radio 2 zet de positie voor de titel van elk gedraaid nummer ("#427: ..."). Geeft de laatste paar.
async function npoTop() {
  try {
    const r = await fetch("https://www.nporadio2.nl/api/tracks", { signal: AbortSignal.timeout(8000) });
    return (await r.json()).data.slice(0, 4).map((x) => { const m = /^#(\d{1,4}): (.+)$/.exec(x.title || ""); return m && { nr: +m[1], titel: m[2] }; }).filter(Boolean);
  } catch { return []; }
}

// Filmmuziek Top 400 van NPO Klassiek: de lijst met uitzendtijden, alleen in de dagen rond de uitzending. Nieuwe jaren komen er vanzelf bij.
let filmOud = null;
async function npoFilm(nu) {
  if (filmOud && Math.abs(filmOud.nu - nu) < 1500000) return filmOud.lijst;
  const site = "https://www.npoklassiek.nl", haal = (u) => fetch(u, { signal: AbortSignal.timeout(12000) });
  try {
    const html = await (await haal(site + "/thema/filmmuziek-top-400-lijst")).text();
    const edities = [], loop = (o) => { if (!o || typeof o !== "object") return; if (/^film/.test(o.slug) && o.chartDate) edities.push(o); Object.values(o).forEach(loop); };
    loop(JSON.parse((html.match(/id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/) || [])[1] || "{}"));
    const e = edities.find((x) => Math.abs(Date.parse(x.chartDate.replace(" ", "T")) - nu) < 10 * 864e5);
    let lijst = [];
    if (e) lijst = (await (await haal(site + "/api/charts/" + encodeURIComponent(e.slug))).json()).positions.map((p) => ({ nr: p.position.current, om: Date.parse(p.broadcastTime), wie: p.track.artist || "", titel: p.track.title || "" }));
    filmOud = { nu, lijst };
    return lijst;
  } catch { return null; }
}

if (require.main === module) {
  const toegestaan = new Set([`localhost:${POORT}`, `127.0.0.1:${POORT}`]);
  http.createServer((q, a) => {
    if (!toegestaan.has(q.headers.host)) { a.writeHead(403); return a.end(); }
    const u = new URL(q.url, "http://localhost");
    if (u.pathname === "/api/nu") {
      if (q.headers["sec-fetch-site"] && q.headers["sec-fetch-site"] !== "same-origin") { a.writeHead(403); return a.end(); }
      a.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store" });
      a.write(": open\n\n");
      const stop = volgTitels(u.searchParams.get("url") || "",
        (titel) => a.write(`data: ${JSON.stringify({ titel })}\n\n`),
        () => { a.write("event: einde\ndata: {}\n\n"); a.end(); });
      a.on("close", stop);
      return;
    }
    if (u.pathname === "/api/beeld") {
      npoBeeld(u.searchParams.get("site")).then((url) => { a.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }); a.end(JSON.stringify({ url })); });
      return;
    }
    if (u.pathname === "/api/top2000") {
      npoTop().then((l) => { a.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }); a.end(JSON.stringify(l)); });
      return;
    }
    if (u.pathname === "/api/film") {
      npoFilm(+u.searchParams.get("nu") || Date.now()).then((l) => { a.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }); a.end(JSON.stringify(l)); });
      return;
    }
    let pad; try { pad = decodeURIComponent(u.pathname); } catch { a.writeHead(400); return a.end(); }
    const f = path.join(MAP, pad === "/" ? "index.html" : pad);
    if (!f.startsWith(MAP + path.sep)) { a.writeHead(404); return a.end(); }
    fs.readFile(f, (e, d) => {
      if (e) { a.writeHead(404); return a.end("Niet gevonden"); }
      a.writeHead(200, { "Content-Type": SOORT[path.extname(f)] || "application/octet-stream", "Cache-Control": "no-cache" });
      a.end(d);
    });
  }).on("error", (e) => {
    if (e.code === "EADDRINUSE") { console.log("De radio draait al."); process.exit(0); }
    throw e;
  }).listen(POORT, "127.0.0.1", () => console.log(`Radio draait op http://localhost:${POORT}`));
}
module.exports = { volgTitels, npoBeeld, npoTop, npoFilm };
