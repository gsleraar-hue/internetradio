// Afspelen op een ander apparaat in huis: Chromecast (Google Cast) en AirPlay 2 (HomePod, Apple TV, Mac).
// Chromecast haalt de stream zelf op. Bij AirPlay stuurt deze computer het geluid door.
const dgram = require("dgram"), os = require("os"), tls = require("tls"), net = require("net");
const { EventEmitter } = require("events");
const dns = require("dns-packet");

/* ---------- Apparaten zoeken (mDNS) ----------
   Vraagt vanaf een willekeurige poort, dan komt het antwoord rechtstreeks terug: geen vaste poort en geen vraag van de firewall. */
const CAST = "_googlecast._tcp.local", AIR = "_airplay._tcp.local";
function zoek(duur = 3500) {
  return new Promise((klaar) => {
    const ptr = new Map(), srv = new Map(), txt = new Map(), ip = new Map(), dicht = [];
    const vraag = dns.encode({ type: "query", id: 1, questions: [CAST, AIR].map((name) => ({ name, type: "PTR", class: "IN" })) });
    const lees = (buf, van) => {
      let p; try { p = dns.decode(buf); } catch { return; }
      for (const r of [...p.answers, ...p.additionals]) {
        if (r.type === "PTR" && (r.name === CAST || r.name === AIR)) ptr.set(r.data, r.name);
        else if (r.type === "SRV") srv.set(r.name, { ...r.data, van });
        else if (r.type === "A") ip.set(r.name, r.data);
        else if (r.type === "TXT") txt.set(r.name, Object.fromEntries([].concat(r.data).map((b) => { const s = b.toString(), i = s.indexOf("="); return i < 0 ? [s, ""] : [s.slice(0, i), s.slice(i + 1)]; })));
      }
    };
    const adressen = Object.values(os.networkInterfaces()).flat().filter((a) => a.family === "IPv4" && !a.internal).map((a) => a.address);
    for (const adres of adressen) {
      const s = dgram.createSocket({ type: "udp4", reuseAddr: true });
      s.on("error", () => {}); s.on("message", (b, r) => lees(b, r.address));
      s.bind(0, adres, () => {
        try { s.setMulticastInterface(adres); s.setMulticastTTL(255); } catch { return; }
        for (const na of [0, 500, 1300, 2300]) dicht.push(setTimeout(() => s.send(vraag, 5353, "224.0.0.251", () => {}), na));
      });
      dicht.push(s);
    }
    setTimeout(() => {
      for (const d of dicht) { if (d.close) { try { d.close(); } catch { /* al dicht */ } } else clearTimeout(d); }
      const lijst = [];
      for (const [naam, soort] of ptr) {
        const s = srv.get(naam), t = txt.get(naam) || {}; if (!s) continue;
        const host = ip.get(s.target) || s.van;
        if (soort === CAST) lijst.push({ id: "cast:" + (t.id || naam), soort: "cast", naam: t.fn || naam.split(".")[0], model: t.md || "", host, port: s.port });
        else {
          // alleen apparaten die AirPlay 2 aankunnen zonder code (kenmerk 48)
          const hoog = parseInt((t.features || "").split(",")[1] || "0", 16);
          if (Math.floor(hoog / 0x10000) & 1 && !adressen.includes(host)) lijst.push({ id: "air:" + (t.deviceid || naam), soort: "airplay", naam: naam.slice(0, -AIR.length - 1), model: t.model || "", host, port: s.port });
        }
      }
      // Kan een apparaat allebei, dan Chromecast: dat werkt door als deze computer uitgaat of hapert.
      klaar(lijst.filter((a) => a.soort === "cast" || !lijst.some((b) => b.soort === "cast" && b.host === a.host)).sort((a, b) => a.naam.localeCompare(b.naam)));
    }, duur);
  });
}

/* ---------- Chromecast (CASTV2) ---------- */
const NS = "urn:x-cast:com.google.cast.", ONTVANGER = "CC1AD845";   // de standaardspeler van Google
const getal = (n) => { const b = []; do { b.push((n & 127) | (n > 127 ? 128 : 0)); n >>>= 7; } while (n); return Buffer.from(b); };
function pak(van, naar, ns, inhoud) {
  const veld = (nr, s) => { const b = Buffer.from(s); return Buffer.concat([getal((nr << 3) | 2), getal(b.length), b]); };
  const m = Buffer.concat([Buffer.from([8, 0]), veld(2, van), veld(3, naar), veld(4, NS + ns), Buffer.from([40, 0]), veld(6, JSON.stringify(inhoud))]);
  const kop = Buffer.alloc(4); kop.writeUInt32BE(m.length); return Buffer.concat([kop, m]);
}
function ontleed(b) {
  const v = {}; let i = 0;
  const lees = () => { let n = 0, s = 0, x; do { x = b[i++]; n += (x & 127) * 2 ** s; s += 7; } while (x & 128); return n; };
  while (i < b.length) { const k = lees(); if ((k & 7) === 0) v[k >> 3] = lees(); else { const n = lees(); v[k >> 3] = b.subarray(i, i + n).toString(); i += n; } }
  return { van: v[2], ns: (v[4] || "").slice(NS.length), inhoud: v[6] };
}

// Meldingen: "stand" (laden, live, fout), "volume" (0-100), "einde" (verbinding weg of overgenomen)
class Chromecast extends EventEmitter {
  constructor(apparaat) { super(); this.apparaat = apparaat; this.nr = 0; this.app = null; this.media = null; this.wacht = null; this.weg = false; }
  open() {
    return new Promise((goed, mis) => {
      const { host, port } = this.apparaat;
      const klok = setTimeout(() => { this.sluit(); mis(new Error("geen antwoord")); }, 15000);
      // Cast-apparaten hebben een eigen certificaat; het verkeer blijft op het thuisnetwerk.
      const s = this.s = tls.connect({ host, port, rejectUnauthorized: false }, () => {
        this.stuur("receiver-0", "tp.connection", { type: "CONNECT" });
        this.stuur("receiver-0", "receiver", { type: "LAUNCH", appId: ONTVANGER });
        this.hart = setInterval(() => { if (Date.now() - this.gehoord > 20000) return this.klaar(); this.stuur("receiver-0", "tp.heartbeat", { type: "PING" }); }, 5000);
      });
      this.gehoord = Date.now();
      this.once("open", () => { clearTimeout(klok); goed(); });
      this.once("mislukt", () => { clearTimeout(klok); mis(new Error("mislukt")); });
      let rest = Buffer.alloc(0);
      s.on("data", (d) => {
        rest = Buffer.concat([rest, d]);
        while (rest.length >= 4) { const n = rest.readUInt32BE(0); if (n > 1e6) return this.klaar(); if (rest.length < n + 4) break; this.lees(ontleed(rest.subarray(4, n + 4))); rest = rest.subarray(n + 4); }
      });
      s.on("error", () => {}); s.on("close", () => this.klaar());
    });
  }
  stuur(naar, ns, inhoud) { if (this.s && !this.s.destroyed) this.s.write(pak("radio-1", naar, ns, ns === "tp.connection" || ns === "tp.heartbeat" ? inhoud : { requestId: ++this.nr, ...inhoud })); return this.nr; }
  lees({ van, ns, inhoud }) {
    this.gehoord = Date.now();
    let m; try { m = JSON.parse(inhoud); } catch { return; }
    if (m.type === "PING") return void this.stuur(van, "tp.heartbeat", { type: "PONG" });
    if (m.type === "CLOSE" && this.app && van === this.app.transportId) return this.klaar();
    if (m.type === "LAUNCH_ERROR") { this.emit("mislukt"); return this.sluit(); }
    if (m.type === "RECEIVER_STATUS") {
      const v = m.status?.volume; if (v && typeof v.level === "number") this.emit("volume", v.muted ? 0 : Math.round(v.level * 100));
      const app = (m.status?.applications || []).find((a) => a.appId === ONTVANGER && (!this.app || a.sessionId === this.app.sessionId));
      if (this.app && !app) return this.klaar();   // iemand anders speelt nu iets af
      if (app && !this.app) { this.app = app; this.stuur(app.transportId, "tp.connection", { type: "CONNECT" }); this.emit("open"); if (this.wacht) this.speel(this.wacht); }
    }
    if (ns === "media" && /^(LOAD_FAILED|LOAD_CANCELLED|INVALID_REQUEST)$/.test(m.type) && m.requestId === this.laad && m.type !== "LOAD_CANCELLED") this.emit("stand", "fout");
    if (m.type === "MEDIA_STATUS" && m.status?.[0]) {
      const s = m.status[0];
      if (s.playerState === "PLAYING") this.emit("stand", "live");
      else if (s.playerState === "BUFFERING" || s.playerState === "LOADING") this.emit("stand", "laden");
      else if (s.playerState === "PAUSED") this.emit("stand", "pauze");
      else if (s.playerState === "IDLE" && s.idleReason === "ERROR") this.emit("stand", "fout");
      this.media = s.mediaSessionId;
    }
  }
  speel(z) {
    if (!this.app) { this.wacht = z; return; }
    this.wacht = null; this.media = null;
    this.laad = this.stuur(this.app.transportId, "media", { type: "LOAD", autoplay: true, media: {
      contentId: z.url, streamType: "LIVE", contentType: z.type || "audio/mpeg",
      metadata: { metadataType: 0, title: z.naam, subtitle: z.titel || "", images: z.logo ? [{ url: z.logo }] : [] }
    } });
  }
  stop() { if (this.app && this.media !== null) this.stuur(this.app.transportId, "media", { type: "STOP", mediaSessionId: this.media }); this.media = null; }
  volume(v) { this.stuur("receiver-0", "receiver", { type: "SET_VOLUME", volume: { level: v / 100 } }); }
  sluit() {
    if (this.app && !this.weg) this.stuur("receiver-0", "receiver", { type: "STOP", sessionId: this.app.sessionId });
    this.weg = true; clearInterval(this.hart); if (this.s) this.s.end();
  }
  klaar() { clearInterval(this.hart); if (this.s) this.s.destroy(); if (this.weg) return; this.weg = true; this.emit("mislukt"); this.emit("einde"); }
}

/* Electron mist de versleuteling chacha20-poly1305 die AirPlay gebruikt. Alleen die komt hier uit een bibliotheek; al het andere blijft van Node. */
async function vulVersleutelingAan() {
  const crypto = require("crypto"), NAAM = "chacha20-poly1305";
  if (crypto.getCiphers().includes(NAAM) || crypto.createCipheriv.aangevuld) return;
  const { chacha20poly1305 } = await import("@noble/ciphers/chacha.js"), leeg = Buffer.alloc(0);
  const maak = (oud, werk) => Object.assign(function (soort, sleutel, nonce, opties) {
    if (soort !== NAAM) return oud.call(crypto, soort, sleutel, nonce, opties);
    let aad, tag;
    return {
      setAAD(b) { aad = b; return this; }, setAuthTag(b) { tag = b; return this; }, getAuthTag: () => tag, final: () => leeg,
      update(b) { const [uit, t] = werk(chacha20poly1305(sleutel, nonce, aad), b, tag); tag = t; return uit; }
    };
  }, { aangevuld: true });
  crypto.createCipheriv = maak(crypto.createCipheriv, (c, b) => { const u = Buffer.from(c.encrypt(b)); return [u.subarray(0, -16), u.subarray(-16)]; });
  crypto.createDecipheriv = maak(crypto.createDecipheriv, (c, b, tag) => [Buffer.from(c.decrypt(Buffer.concat([b, tag]))), tag]);   // klopt het niet, dan volgt een fout
  require("module").syncBuiltinESMExports();
}

/* ---------- AirPlay 2 ----------
   Het geluid komt als 44100 Hz, 16 bit, stereo uit de app. Een klok geeft het gelijkmatig door; hapert de app even, dan gaat er stilte over de lijn. */
const FRAMES = 352, STUK = FRAMES * 4, PER_MS = 44.1 * 4;
class AirPlay extends EventEmitter {
  constructor(apparaat) { super(); this.apparaat = apparaat; this.rij = []; this.lengte = 0; this.weg = false; this.vult = true; }
  async open(ntp) {
    await vulVersleutelingAan();
    const air = this.air = await import("@sonn-audio/node-airplay"), { host, port } = this.apparaat;
    const c = this.c = await air.AirPlayConnection.open({ host, port, name: "Radio", timeoutMs: 8000, onEvent: (e) => { if (this.zender && !/^feedback returned/.test(e)) this.klaar(); } });
    try {
      this.ptp = new air.PtpEngine({ clockId: c.identity.clockId, peers: ntp ? [] : [host] });
      if (ntp) { this.ntp = new air.NtpTimingResponder(); await c.setupSession("Radio", { timing: "ntp", timingPort: await this.ntp.start() }); }
      else {
        await this.ptp.start();
        // Sommige apparaten zeggen pas hier dat ze de oude klok willen: dan opnieuw verbinden.
        if ((await c.setupSession("Radio")).wantsNtpTiming) { this.sluit(); this.weg = false; return this.open(true); }
        this.ptp.syncPeer(host);
      }
      const k = this.k = await air.RealtimeSender.bindSockets();
      const st = await air.setupRealtimeStream(c.rtsp, c.sessionUrl, { audioKey: c.hap.sharedSecret, localDataPort: k.dataPort, localControlPort: k.controlPort, streamConnectionId: Math.floor(Math.random() * 0x7fffffff) });
      this.zender = new air.RealtimeSender({ host, dataPort: st.dataPort, controlPort: st.controlPort, audioKey: c.hap.sharedSecret, ptp: this.ptp, timing: ntp ? "ntp" : "ptp" }, k.data, k.control);
      this.zender.start();
    } catch (e) { this.sluit(); throw e; }
    this.begin = performance.now(); this.gestuurd = 0;
    this.klok = setInterval(() => this.tik(), 10);
    // Vraagt het apparaat onze klok niet op, dan blijft het stil (bijvoorbeeld door een firewall). Dat is geen verbinding.
    for (let i = 0; i < 60 && !this.weg && !(ntp ? this.ntp : this.ptp).exchanges; i++) await new Promise((r) => setTimeout(r, 100));
    if (this.weg || !(ntp ? this.ntp : this.ptp).exchanges) { this.sluit(); throw new Error("volgt de klok niet"); }
  }
  geluid(buf) { this.rij.push(buf); this.lengte += buf.length; }
  neem(n) {
    const uit = Buffer.alloc(n); let i = 0;
    while (i < n && this.rij.length) { const b = this.rij[0], k = Math.min(n - i, b.length); b.copy(uit, i, 0, k); i += k; if (k === b.length) this.rij.shift(); else this.rij[0] = b.subarray(k); }
    this.lengte -= i; return uit;
  }
  tik() {
    if (this.lengte > 1000 * PER_MS) this.neem(Math.floor((this.lengte - 250 * PER_MS) / STUK) * STUK);   // te ver achter: inhalen
    if (this.vult && this.lengte > 250 * PER_MS) this.vult = false;
    const moet = Math.floor((performance.now() - this.begin) * 44.1 / FRAMES);
    try {
      while (this.gestuurd < moet) { if (this.lengte < STUK) this.vult = true; this.zender.sendPacket(this.vult ? Buffer.alloc(STUK) : this.neem(STUK)); this.gestuurd++; }
    } catch { this.klaar(); }
  }
  stop() { this.rij = []; this.lengte = 0; this.vult = true; }
  volume(v) { if (this.zender) this.air.setVolume(this.c.rtsp, this.c.sessionUrl, v).catch(() => {}); }
  titel(title, artist) { if (this.zender) this.air.setMetadata(this.c.rtsp, this.c.sessionUrl, { title, artist }, this.zender.rtpPosition).catch(() => {}); }
  sluit() {
    this.weg = true; clearInterval(this.klok);
    try { this.zender?.stop(); } catch { /* al dicht */ }
    Promise.resolve(this.c?.close?.()).catch(() => {}); this.ptp?.stop(); this.ntp?.stop(); this.zender = null;
    for (const s of [this.k?.data, this.k?.control]) try { s?.close(); } catch { /* al dicht */ }
  }
  klaar() { if (this.weg) return; this.sluit(); this.emit("einde"); }
}

module.exports = { zoek, Chromecast, AirPlay, pak, ontleed, vulVersleutelingAan };
