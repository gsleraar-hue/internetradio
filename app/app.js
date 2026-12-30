(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const audio = $("audio"), band = $("band"), lijst = $("lijst");
  const STER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l2.6 5.4 5.900.8-4.300 4.100 1 5.900L12 16.900l-5.200 2.800 1-5.900L3.5 9.700l5.900-.8z"/></svg>';
  const lees = (k, anders) => { try { const v = JSON.parse(localStorage.getItem("radio." + k)); return v === null ? anders : v; } catch { return anders; } };
  const bewaar = (k, v) => { try { localStorage.setItem("radio." + k, JSON.stringify(v)); } catch { /* opslag dicht: dan alleen deze sessie */ } };
  const el = (tag, klas, tekst) => { const e = document.createElement(tag); if (klas) e.className = klas; if (tekst != null) e.textContent = tekst; return e; };

  /* ---------- Taal ---------- */
  const TALEN = window.TALEN;
  let taal = lees("taal", null);
  if (!TALEN[taal]) taal = (navigator.languages || []).map((l) => l.slice(0, 2)).find((l) => TALEN[l]) || "en";
  const t = (k, v) => (TALEN[taal][k] ?? TALEN.en[k] ?? k).replace(/\{(\w+)\}/g, (m, n) => v?.[n] ?? m);
  const naamLand = (c) => { try { return c ? new Intl.DisplayNames([taal], { type: "region" }).of(c) : ""; } catch { return ""; } };
  const soort = (z) => (z.tags !== undefined ? [naamLand(z.land), z.tags].filter(Boolean).join(", ") : TALEN[taal].soorten[z.soort] || z.soort) || "Radio";

  window.ZENDERS.forEach((z) => { if (window.BEELD[z.id]) z.beeld = window.BEELD[z.id]; });
  const bijgewerkt = (z) => (z && window.ZENDERS.find((v) => v.id === z.id)) || z;   // bewaarde zenders krijgen het actuele adres
  let favorieten = lees("favorieten", []).map(bijgewerkt);
  let gehoord = lees("gehoord", []);
  let zender = bijgewerkt(lees("laatste", null));
  let reeks = window.ZENDERS;      // de zenders op de afstemschaal
  let tab = favorieten.length ? "fav" : "nl";
  let wilSpelen = false, poging = 0, kijkt = false, hls = null, beurt = 0, herstel = 0, wacht = 0, titels = null, melding = "";

  /* ---------- Afspelen ---------- */
  let standNu = "klaar";
  let elders = null, eldersNaam = "";   // ander apparaat waarop de radio speelt: { id, naam, soort }
  function stand(sleutel, aan) { standNu = sleutel; if (elders && sleutel === "live") sleutel = standNu = "speeltOp"; $("stand").textContent = t(sleutel, { n: eldersNaam }); $("stand").classList.toggle("aan", !!aan); }

  function speel(z, nieuweReeks) {
    if (nieuweReeks) reeks = nieuweReeks;
    const anders = !zender || zender.id !== z.id;
    zender = z; bewaar("laatste", z);
    poging = 0; melding = "";
    if (anders) $("titel").textContent = ""; toonFeit("");
    start();
    tekenSpeler(); tekenBand(); markeer();
  }

  function start() {
    clearTimeout(herstel);
    wilSpelen = true;
    stand(poging ? "opnieuw" : "verbinden");
    sluitBeeld(); klaarVoorKlank();
    if (elders?.soort === "cast") {   // het apparaat haalt de zender zelf op
      leegmaken(); clearTimeout(wacht); if (klank) klank.ctx.suspend();
      window.radioApp.zend({ url: adres(zender), naam: zender.naam, logo: zender.logo });
      tekenBeeld(); volgTitels(); tekenKnop(); return;
    }
    if (kijkt && zender.beeld && !elders) startBeeld();
    else if (zender.hls) { leegmaken(); speelHls(adres(zender), opnieuw); }
    else { audio.src = adres(zender); gaSpelen(); }
    tekenBeeld();
    bewaak();
    volgTitels();
    tekenKnop();
  }

  function gaSpelen() {
    audio.play().catch((e) => {
      if (e.name === "NotAllowedError") { stop(); stand("drukAf"); }
      // andere fouten komen binnen via het error-event
    });
  }

  /* ---------- Gelijk volume ----------
     Meet hoe hard het klinkt en stuurt langzaam bij naar één niveau: omlaag bij een harde reclame, rustig omhoog bij zacht geluid.
     Alleen in het Windows-programma: een browser geeft het geluid van de meeste zenders niet vrij om te bewerken. */
  const DOEL = -18, LAAGST = -15, MAX = 9;   // dB
  let gelijk = !!window.radioApp && lees("gelijk", false), klank = null;
  function maakKlank() {
    const ctx = new AudioContext({ sampleRate: 44100 }), bron = ctx.createMediaElementSource(audio);
    const hoog = new BiquadFilterNode(ctx, { type: "highshelf", frequency: 1500, gain: 4 }), laag = new BiquadFilterNode(ctx, { type: "highpass", frequency: 38, Q: 0.5 });
    const meter = new AnalyserNode(ctx, { fftSize: 4096 }), vooruit = new DelayNode(ctx, { delayTime: 0.1 });   // iets vooruit luisteren
    const regel = ctx.createGain(), som = ctx.createGain(), uit = ctx.createGain(), aan = ctx.createGain(), langs = ctx.createGain();
    const rem = new DynamicsCompressorNode(ctx, { threshold: -6, knee: 4, ratio: 20, attack: 0.002, release: 0.15 });
    bron.connect(hoog).connect(laag).connect(meter);
    bron.connect(vooruit).connect(regel).connect(rem).connect(aan).connect(som).connect(uit).connect(ctx.destination);
    regel.connect(langs).connect(som);   // schakelaar uit: buiten de begrenzer om
    const buf = new Float32Array(meter.fftSize);
    klank = { ctx, som, regel, uit, aan, langs, kort: 0, lang: 0, db: 0, n: 0, duur: 0, bezig: "" };
    let vorige = performance.now();
    setInterval(() => {
      const nu = performance.now(), dt = Math.min((nu - vorige) / 1000, 0.5); vorige = nu;
      if (!gelijk || ctx.state !== "running") return;
      meter.getFloatTimeDomainData(buf);
      let som = 0; for (const x of buf) som += x * x;
      const p = som / buf.length, k = klank;
      if (p < 1e-5) return;   // stilte: niets bijstellen
      k.n += dt;
      const glijd = (oud, tijd) => oud + (p - oud) * (1 - Math.exp(-dt / Math.min(tijd, Math.max(k.n, dt))));
      k.kort = glijd(k.kort, 1); k.lang = glijd(k.lang, 8);
      const wens = (x) => Math.min(MAX, Math.max(LAAGST, DOEL - 10 * Math.log10(x)));
      if (k.n < 3) { if (k.n < 0.3) return; k.db = wens(k.lang); }   // zender net aan: meteen op niveau
      else {
        // Muziek gaat zelf ook op en neer: alleen ingrijpen bij een groot verschil dat aanhoudt (reclame) of een blijvend ander niveau.
        const misKort = wens(k.kort) - k.db, misLang = wens(k.lang) - k.db;
        k.duur = misKort < -6 || misKort > 7 ? k.duur + dt : 0;
        if (k.duur > (misKort < 0 ? 0.5 : 1.5)) k.bezig = "kort"; else if (!k.bezig && Math.abs(misLang) > 4.5) k.bezig = "lang";
        if (k.bezig) {
          const mis = k.bezig === "kort" ? misKort : misLang;
          k.db += mis < 0 ? Math.max(mis, -15 * dt) : Math.min(mis, 5 * dt);
          if (Math.abs(mis) < 0.7) { k.bezig = ""; k.lang = (k.lang + k.kort) / 2; }
        }
      }
      regel.gain.setTargetAtTime(10 ** (k.db / 20), ctx.currentTime, 0.04);
    }, 50);
  }
  function zetVolume(v) {
    if (elders) { window.radioApp.zendVolume(Math.sqrt(v) * 100); v = 0; }   // hier stil, daar op volume
    if (klank) { audio.volume = 1; klank.uit.gain.setTargetAtTime(v, klank.ctx.currentTime, 0.02); } else audio.volume = v;
  }
  function klaarVoorKlank() {
    if ((gelijk || elders?.soort === "airplay") && !klank) { audio.crossOrigin = "anonymous"; maakKlank(); zetVolume(volume()); }
    if (!klank) return;
    klank.ctx.resume(); schakel();
  }
  function schakel() {
    const nu = klank.ctx.currentTime;
    klank.aan.gain.setTargetAtTime(gelijk ? 1 : 0, nu, 0.03); klank.langs.gain.setTargetAtTime(gelijk ? 0 : 1, nu, 0.03);
    if (gelijk) { klank.n = klank.kort = klank.lang = klank.duur = 0; klank.bezig = ""; } else klank.regel.gain.setTargetAtTime(1, nu, 0.03);
  }
  function tekenGelijk() { $("gelijk").setAttribute("aria-pressed", gelijk); }
  $("gelijk").hidden = !window.radioApp;
  $("gelijk").onclick = () => {
    gelijk = !gelijk; bewaar("gelijk", gelijk); tekenGelijk();
    if (!klank) { if (wilSpelen && !elders) { poging = 0; start(); } }   // eerste keer: stream opnieuw openen
    else schakel();
  };

  /* ---------- Afspelen op een ander apparaat (Chromecast, AirPlay) ----------
     Alleen in het programma. Chromecast haalt de zender zelf op; bij AirPlay gaat het geluid van hier door. */
  let inHuis = [], zoekt = false, opnemer = null;
  $("uitzend").hidden = !window.radioApp;
  function keuze(naam, extra, aan, klik) { const b = el("button", aan ? "op" : ""); b.append(el("span", "", naam), el("small", "", extra)); b.setAttribute("aria-pressed", aan); b.onclick = klik; return b; }
  function tekenApparaten() {
    $("uitzend").setAttribute("aria-pressed", !!elders);
    $("apparaten").replaceChildren(el("strong", "", t("speelAfOp")), keuze(t("dezeComputer"), "", !elders, () => naarApparaat(null)),
      ...inHuis.map((a) => keuze(a.naam, a.soort === "cast" ? "Chromecast" : "AirPlay", elders?.id === a.id, () => naarApparaat(a))),
      ...(zoekt ? [el("p", "", t("zoekApparaten"))] : inHuis.length ? [] : [el("p", "", t("geenApparaten"))]));
  }
  $("apparaten").addEventListener("toggle", async (e) => {
    if (e.newState !== "open" || zoekt) return;
    zoekt = true; tekenApparaten();
    try { inHuis = await window.radioApp.zoekApparaten(); } catch { inHuis = []; }
    if (elders && !inHuis.some((a) => a.id === elders.id)) inHuis.push(elders);
    zoekt = false; tekenApparaten();
  });
  async function naarApparaat(a) {
    $("apparaten").hidePopover();
    if (a?.id === elders?.id) return;
    const speelde = wilSpelen || !!a;
    if (wilSpelen) stop();
    hier(); if (!a) { window.radioApp.verbreek(); if (speelde && zender) speel(zender); return; }
    elders = a; eldersNaam = a.naam; tekenApparaten(); tekenBeeld(); stand("verbindenMet");
    const gelukt = await window.radioApp.verbind(a.id);
    if (elders !== a) return;
    if (gelukt !== "goed") { hier(); return stand(gelukt === "code" ? "nietToegelaten" : "nietVerbonden"); }
    if (a.soort === "airplay") {
      $("volume").value = 30;   // rustig beginnen: een HomePod meldt niet hoe hard hij stond
      klaarVoorKlank();
      if (!opnemer) { await klank.ctx.audioWorklet.addModule("opname.js"); opnemer = new AudioWorkletNode(klank.ctx, "opname", { numberOfOutputs: 0, channelCount: 2, channelCountMode: "explicit" }); opnemer.port.onmessage = (e) => { if (elders?.soort === "airplay" && wilSpelen) window.radioApp.zendGeluid(e.data); }; klank.som.connect(opnemer); }
      if (elders !== a) return;
      zetVolume(volume());
    }
    if (zender) speel(zender);
  }
  // Terug naar deze computer
  function hier() { elders = null; gedempt = false; $("volume").value = lees("volume", 80); zetVolume(volume()); tekenDemp(); tekenApparaten(); tekenBeeld(); }
  if (window.radioApp) window.radioApp.opUitzend((soort, waarde) => {
    if (!elders) return;
    if (soort === "volume") {
      if (gedempt) { if (!waarde || Date.now() - dempOm < 2000) return; gedempt = false; }   // op het apparaat zelf weer harder gezet
      if (!slaapOm && !$("volume").matches(":active")) $("volume").value = waarde;
      tekenDemp();
    }
    else if (soort === "einde") { if (wilSpelen) stop(); hier(); stand("nietMeer"); }
    else if (!wilSpelen) return;
    else if (waarde === "live") stand("live", true);
    else if (waarde === "laden") stand("laden");
    else if (waarde === "fout") { stop(); stand("nietOntvangen"); }
    else if (waarde === "pauze") stop();
  });

  /* ---------- Kwaliteit ----------
     Tijdens het luisteren: hoog of zuinig geluid. Tijdens het kijken: de beeldformaten die deze zender echt uitzendt. */
  let zuinig = lees("zuinig", false), hoogte = lees("hoogte", 0);   // hoogte 0 = automatisch
  const adres = (z) => (zuinig && z.laag && poging < 2 ? z.laag : z.url);   // lukt de zuinige stream niet, dan de gewone
  const hoogtes = () => [...new Set((hls?.levels || []).map((l) => l.height).filter(Boolean))].sort((a, b) => b - a);
  function kiesNiveau(begin) {
    if (!hls) return;
    hls.capLevelToPlayerSize = !hoogte;
    const alle = hoogtes(); if (!alle.length) return;
    const h = alle.find((x) => x <= hoogte) || alle.at(-1);   // deze zender heeft dat formaat niet: het eerste dat kleiner is
    const niveau = hoogte ? hls.levels.findLastIndex((l) => l.height === h) : -1;
    if (begin && niveau >= 0) hls.currentLevel = niveau; else if (!begin) hls.nextLevel = niveau;
  }
  function tekenKwaliteit() {
    const pop = $("kwaliteiten"), beeld = document.body.classList.contains("kijkt"), rijen = [];
    if (beeld) {
      const alle = hoogtes(), nu = audio.videoHeight, gekozen = hoogte && (alle.find((x) => x <= hoogte) || alle.at(-1));
      const kies = (h) => () => { hoogte = h; bewaar("hoogte", h); kiesNiveau(); tekenKwaliteit(); };
      if (alle.length > 1) rijen.push(keuze(t("automatisch"), !hoogte && nu ? t("nuKw", { n: nu + "p" }) : "", !hoogte, kies(0)), ...alle.map((h) => keuze(h + "p", "", gekozen === h, kies(h))));
      else rijen.push(el("p", "", t("eenKwaliteit") + (nu || alle[0] ? ": " + (nu || alle[0]) + "p" : "")));
    } else {
      const k = (n) => (n ? n + " kbps" : ""), kies = (z) => () => {
        if (zuinig === z) return;
        zuinig = z; bewaar("zuinig", z); tekenKwaliteit();
        if (wilSpelen && zender.laag) { poging = 0; start(); }
      };
      rijen.push(keuze(t("hoog"), k(zender?.kbps), !zuinig, kies(false)), keuze(t("zuinig"), k(zender?.kbpsLaag), zuinig, kies(true)));
      if (zender && !zender.laag) rijen.push(el("p", "", t("eenKwaliteit")));
    }
    pop.replaceChildren(el("strong", "", t(beeld ? "beeldkwaliteit" : "geluidskwaliteit")), ...rijen);
  }
  $("kwaliteiten").addEventListener("beforetoggle", (e) => { if (e.newState === "open") tekenKwaliteit(); });
  audio.addEventListener("resize", () => { if ($("kwaliteiten").matches(":popover-open")) tekenKwaliteit(); });

  /* ---------- Beeld uit de studio ---------- */
  function sluitBeeld() { beurt++; if (hls) { hls.destroy(); hls = null; } }
  function leegmaken() { audio.removeAttribute("src"); audio.load(); }
  async function startBeeld() {
    const ik = beurt;
    leegmaken();   // het geluid komt nu uit de videostream, dus gelijk met het beeld
    let url = zender.beeld;
    if (url.startsWith("npo:")) {
      const site = url.slice(4);
      try { url = window.radioApp ? await window.radioApp.npoBeeld(site) : (await (await fetch("/api/beeld?site=" + site)).json()).url; } catch { url = null; }
      if (ik !== beurt) return;
    }
    if (!url) return zonderBeeld();
    speelHls(url, () => (poging < 1 ? opnieuw() : zonderBeeld()));
  }
  function speelHls(url, bijFout) {
    const h = hls = new Hls({ capLevelToPlayerSize: !hoogte, backBufferLength: 30 });
    let hersteld = false;
    h.on(Hls.Events.ERROR, (e, d) => {
      if (!d.fatal || h !== hls) return;
      if (d.type === Hls.ErrorTypes.MEDIA_ERROR && !hersteld) { hersteld = true; h.recoverMediaError(); }
      else bijFout();
    });
    h.on(Hls.Events.MANIFEST_PARSED, () => { if (h === hls) { kiesNiveau(true); gaSpelen(); } });
    h.loadSource(url); h.attachMedia(audio);
  }
  function zonderBeeld() {
    kijkt = false; poging = 0; start();
    melding = "geenBeeld";
  }
  function wisselBeeld() {
    kijkt = !kijkt; bewaar("kijkt", kijkt); poging = 0;
    if (!kijkt && document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
    if (wilSpelen || kijkt) start(); else tekenBeeld();
  }
  function tekenBeeld() {
    const kan = !!(zender && zender.beeld && !elders), op = kan && kijkt && wilSpelen;
    $("kijk").hidden = !kan; $("kijk").setAttribute("aria-pressed", op);
    $("kijk").lastElementChild.textContent = t(op ? "alleenGeluid" : "kijken");
    document.body.classList.toggle("kijkt", op);
    document.body.classList.toggle("mini", !!document.pictureInPictureElement);
  }
  $("kijk").onclick = wisselBeeld;
  $("mini").onclick = () => audio.requestPictureInPicture().catch(() => {});
  $("vol").onclick = audio.ondblclick = () => (document.fullscreenElement ? document.exitFullscreen() : audio.requestFullscreen()).catch(() => {});
  audio.addEventListener("enterpictureinpicture", tekenBeeld);
  audio.addEventListener("leavepictureinpicture", () => setTimeout(tekenBeeld));

  function stop() {
    sluitBeeld();
    wilSpelen = false;
    clearTimeout(herstel); clearTimeout(wacht);
    audio.pause(); audio.removeAttribute("src"); audio.load();   // live radio: verbinding echt sluiten
    if (titels) { titels.close(); titels = null; }
    $("titel").textContent = ""; toonFeit("");
    if (klank) klank.ctx.suspend();
    if (elders) window.radioApp.zend(null);
    stand("gestopt"); tekenKnop(); tekenBeeld(); zetMedia("");
  }

  // Blijft het te lang stil, dan opnieuw verbinden.
  function bewaak() { clearTimeout(wacht); wacht = setTimeout(opnieuw, 15000); }
  function opnieuw() {
    if (!wilSpelen) return;
    clearTimeout(wacht); clearTimeout(herstel);
    if (++poging > 5) { stop(); stand("nietOntvangen"); return; }
    stand("opnieuw");
    herstel = setTimeout(start, Math.min(1000 * poging, 5000));
  }
  audio.addEventListener("playing", () => { clearTimeout(wacht); poging = 0; stand(melding || "live", true); });
  audio.addEventListener("waiting", () => { if (wilSpelen) { stand("laden"); bewaak(); } });
  audio.addEventListener("error", () => { if (wilSpelen && !hls && audio.getAttribute("src")) opnieuw(); });
  audio.addEventListener("ended", opnieuw);
  // Koptelefoon eruit of een ander programma pauzeert: netjes stoppen.
  audio.addEventListener("pause", () => { if (wilSpelen && !audio.error && !audio.ended && audio.readyState > 2) stop(); });
  window.addEventListener("online", () => { if (wilSpelen && audio.paused && elders?.soort !== "cast") { poging = 0; start(); } });

  function volgTitels() {
    if (titels) titels.close();
    const van = zender;
    if (window.radioApp) {   // in het Windows-programma
      const deze = titels = { close: window.radioApp.stopTitels };
      window.radioApp.volgTitels(adres(van), (ruw) => { if (titels === deze) toonTitel(ruw, van); });
      return;
    }
    const es = titels = new EventSource("/api/nu?url=" + encodeURIComponent(adres(van)));
    es.onmessage = (e) => { if (titels === es) toonTitel(JSON.parse(e.data).titel, van); };
    es.addEventListener("einde", () => es.close());
  }

  /* ---------- Hoes en feitje bij het nummer (feiten.js) ---------- */
  let feitAan = lees("feitjes", true), feitVan = "", feitStop = null, feitKlok = 0;
  const feitCache = new Map(lees("feiten3", []));   // onthouden: radiozenders herhalen veel, zo hoeft Wikipedia maar één keer bevraagd
  function toonFeit(nummer, nogmaals) {
    if (!nummer) clearTimeout(hoesKlok);
    if (nummer === feitVan && !nogmaals) return;
    feitVan = nummer; clearTimeout(feitKlok); if (feitStop) feitStop.abort();
    $("feit").hidden = true; if (!nogmaals || !feitAan) zetHoes(null);
    if (!nummer || !feitAan) return;
    clearTimeout(hoesKlok);
    if (hoesCache.has(nummer)) zetHoes(hoesCache.get(nummer));
    else hoesKlok = setTimeout(async () => {
      try {
        const h = await window.zoekHoes(nummer, AbortSignal.timeout(10000));
        if (h) await new Promise((goed, mis) => { const i = new Image(); i.onload = goed; i.onerror = mis; i.src = h; });   // pas tonen als hij binnen is
        hoesCache.set(nummer, h); if (hoesCache.size > 200) hoesCache.delete(hoesCache.keys().next().value);
        if (feitVan === nummer && feitAan) zetHoes(h);
      } catch { /* geen hoes: zenderlogo blijft staan */ }
    }, 1500);
    const sleutel = taal + "|" + nummer;
    if (feitCache.has(sleutel)) return zetFeit(feitCache.get(sleutel));
    const zoek = async (keer) => {
      const stop = feitStop = new AbortController(), klok = setTimeout(() => stop.abort(), 10000);
      try {
        const f = await window.zoekFeit(nummer, taal, stop.signal);
        feitCache.set(sleutel, f); if (feitCache.size > 300) feitCache.delete(feitCache.keys().next().value);
        bewaar("feiten3", [...feitCache]);
        if (feitStop === stop && feitVan === nummer) zetFeit(f);
      } catch { if (feitStop === stop && feitVan === nummer && keer < 1) feitKlok = setTimeout(zoek, 45000, keer + 1); }   // te druk of geen internet: nog één keer
      finally { clearTimeout(klok); }
    };
    feitKlok = setTimeout(zoek, 2500, 0);   // even wachten: wie langs zenders draait, hoeft niets op te zoeken
  }
  let hoes = null, hoesKlok = 0;
  const hoesCache = new Map();
  function zetHoes(h) {
    if (h === hoes) return;
    hoes = h; $("beeld").classList.toggle("met-hoes", !!h);
    $("beeld").querySelector(".hoes")?.remove();
    if (h) { const i = el("img", "hoes"); i.src = h; i.alt = ""; $("beeld").prepend(i); }
    zetMedia($("titel").textContent);
  }
  function zetFeit(f) {
    $("feit").hidden = !f; if (!f) return;
    const p = $("feittekst"); p.lang = f.taal; rolTerug(4); p.replaceChildren(el("span", "", f.zinnen.join(" ")));
    $("feitbron").textContent = t("meerOver", { n: f.over }); $("feitbron").href = f.url;
    const a = $("artiest"), i = a.firstChild;
    a.hidden = true; i.onload = null; i.removeAttribute("src");
    if (f.foto) {
      a.href = f.wieUrl; a.title = f.wie; a.setAttribute("aria-label", t("meerOver", { n: f.wie }));
      i.onload = () => { a.hidden = false; }; i.src = f.foto;   // pas tonen als hij binnen is
    }
    meerTekst();
  }
  // Zendernaam en titel: lange namen iets kleiner in plaats van afgekapt.
  function pasNaam() {
    for (const [id, klein] of [["naam", 18], ["titel", 14]]) {
      const h = $(id); h.style.fontSize = "";
      if (h.scrollWidth > h.clientWidth && h.clientWidth) h.style.fontSize = Math.max(klein, Math.floor(parseFloat(getComputedStyle(h).fontSize) * h.clientWidth / h.scrollWidth * 0.985)) + "px";
    }
  }
  new ResizeObserver(pasNaam).observe(document.querySelector(".nu-tekst"));
  // Lange tekst scrolt. Onderaan vervaagt hij zolang er nog meer komt.
  // De tekst loopt vanzelf door in leestempo. De muis erop is pauze; wie zelf scrolt, houdt hem in de hand tot het volgende nummer.
  // Het lopen is een animatie met transform: scrollTop springt per hele pixel en dat schokt op deze snelheid.
  const TEMPO = 14;   // letters per seconde
  let rol = null, rolRust = 0, rolZelf = false, rolEind = false;
  const rolTekst = () => $("feittekst").firstElementChild;
  const rolRuimte = () => rolTekst() ? rolTekst().offsetHeight - $("feittekst").clientHeight : 0;
  const rolPlek = () => $("feittekst").scrollTop + (rol ? -new DOMMatrix(getComputedStyle(rolTekst()).transform).m42 : 0);
  function rolNaar(van, naar, duur, gang) {
    rol?.cancel();
    rol = rolTekst().animate([{ transform: `translateY(${-van}px)` }, { transform: `translateY(${-naar}px)` }], { duration: Math.max(1, duur), easing: gang, fill: "forwards" });
  }
  function rolTerug(rust) { rol?.cancel(); rol = null; rolRust = rust; rolZelf = rolEind = false; $("feittekst").scrollTop = 0; }
  function rolOver() {   // de gebruiker neemt het over, op de plek waar de tekst is
    if (rolZelf) return;
    const plek = rolPlek(); rol?.cancel(); rol = null; rolZelf = true; $("feittekst").scrollTop = plek;
  }
  function meerTekst() { $("feittekst").classList.toggle("verder", rolRuimte() - rolPlek() > 3); }
  function rolVerder(plek) {
    const rest = rolRuimte();
    rolNaar(plek, rest, (rest - plek) / (rolTekst().offsetHeight / rolTekst().textContent.length * TEMPO) * 1000, "linear");
  }
  setInterval(() => {
    const p = $("feittekst"), rest = rolRuimte();
    if (rolZelf || rest < 4 || rustig.matches) return;
    const stil = document.hidden || p.matches(":hover, :focus-visible");
    if (rol && rol.playState !== "finished") { if (stil) rol.pause(); else if (rol.playState === "paused") rol.play(); meerTekst(); return; }
    if (stil) return;
    meerTekst();
    if (rolRust > 0) { rolRust -= 0.1; return; }
    if (rolEind) { rolNaar(rolPlek(), 0, 700, "ease-in-out"); rolEind = false; rolRust = 20; return; }   // terug naar het begin en even rust
    if (rolPlek() < rest - 1) rolVerder(rolPlek()); else { rolEind = true; rolRust = 6; }
  }, 100);
  $("feittekst").addEventListener("scroll", meerTekst, { passive: true });
  new ResizeObserver(() => {   // andere breedte, andere regels: verder vanaf dezelfde plek
    if (rol && !rolZelf) { const plek = Math.max(0, Math.min(rolPlek(), rolRuimte())); if (rolRuimte() < 4) rolTerug(4); else if (rolRust <= 0) rolVerder(plek); }
    meerTekst();
  }).observe($("feittekst"));
  for (const e of ["wheel", "pointerdown", "keydown"]) $("feittekst").addEventListener(e, rolOver, { passive: true });
  document.fonts?.ready.then(() => { pasNaam(); meerTekst(); });
  function tekenFeitknop() { $("feitjes").setAttribute("aria-pressed", feitAan); document.body.classList.toggle("feiten", feitAan); }
  $("feitjes").onclick = () => { feitAan = !feitAan; bewaar("feitjes", feitAan); tekenFeitknop(); toonFeit(feitVan, true); };

  function toonTitel(ruw, z) {
    let nummer = (ruw || "").replace(/\s+/g, " ").trim();
    // "NPO Radio 1 - Programma - EO" → zendernaam vooraan is dubbelop
    if (nummer.toLowerCase().startsWith(z.naam.toLowerCase() + " - ")) nummer = nummer.slice(z.naam.length + 3);
    if (nummer.toLowerCase() === z.naam.toLowerCase() || !/\p{L}{2}/u.test(nummer) || /^(commercial|ad|reclame)s?[-_ ]?(in|uit|out|break)?$/i.test(nummer)) nummer = "";
    $("titel").textContent = $("titel").title = nummer; pasNaam(); toonFeit(nummer);
    zetMedia(nummer); zoekTop(nummer);
    if (!nummer || (gehoord[0] && gehoord[0].t === nummer && gehoord[0].z === z.naam)) return;
    gehoord.unshift({ t: nummer, z: z.naam, om: Date.now() });
    gehoord = gehoord.slice(0, 200); bewaar("gehoord", gehoord);
    if (tab === "gehoord") tekenLijst();
  }

  function zetMedia(nummer) {
    document.title = !zender || !wilSpelen ? "Radio" : (nummer ? nummer + " | " : "") + zender.naam;
    if (window.radioApp && zender) window.radioApp.stand({ speelt: wilSpelen, zender: zender.naam, titel: nummer, tekst: Object.fromEntries(["afspelen", "stoppen", "vorige", "volgende", "openen", "afsluiten", "speeltDoor", "speeltDoorUitleg", "bijwerken"].map((k) => [k, t(k)])) });
    if (!("mediaSession" in navigator) || !zender) return;
    navigator.mediaSession.metadata = new MediaMetadata({ title: nummer || zender.naam, artist: nummer ? zender.naam : soort(zender), artwork: hoes ? [{ src: hoes, sizes: "400x400", type: "image/jpeg" }] : [] });
    navigator.mediaSession.playbackState = wilSpelen ? "playing" : "none";
  }
  function stap(n) {
    if (!reeks.length) return;
    const i = zender ? reeks.findIndex((z) => z.id === zender.id) : -1;
    speel(reeks[i < 0 ? 0 : (i + n + reeks.length) % reeks.length]);
  }
  const wissel = () => (wilSpelen ? stop() : zender ? speel(zender) : stap(1));
  if ("mediaSession" in navigator) {
    const m = navigator.mediaSession;
    m.setActionHandler("play", () => zender && speel(zender)); m.setActionHandler("pause", stop); m.setActionHandler("stop", stop);
    m.setActionHandler("previoustrack", () => stap(-1)); m.setActionHandler("nexttrack", () => stap(1));
  }

  if (window.radioApp) window.radioApp.opStil(async () => { if (wilSpelen) stop(); if (klank) await klank.ctx.close(); await new Promise((r) => setTimeout(r, 300)); });
  if (window.radioApp) window.radioApp.opBediening((w) => (w === "wissel" ? wissel() : stap(w === "vorige" ? -1 : 1)));

  /* ---------- Speler tekenen ---------- */
  /* ---------- Toplijsten ----------
     Tijdens een grote toplijst krijgt de radio een jasje en een telwerk met de positie van het nummer.
     NPO Radio 2: Top 2000, van 25 tot en met 31 december. NPO Klassiek: Filmmuziek Top 400, zolang die volgens de lijst zelf bezig is. */
  const topDag = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam", month: "2-digit", day: "2-digit" }), MIN = 60000;
  const isZender = (id, naam) => wilSpelen && !!zender && (zender.id === id || naam.test(zender.naam));
  const opKlassiek = () => isZender("npoklassiek", /^npo (klassiek|radio ?4)$/i);
  let film = [], filmOm = 0;
  function welkJas() {
    if (isZender("npo2", /^npo radio ?2$/i) && /^12-(2[5-9]|3[01])$/.test(topDag.format(new Date()))) return "top2000";
    if (opKlassiek() && film.some((x) => x.om > Date.now() - 15 * MIN && x.om < Date.now() + 6 * MIN)) return "film";
    return "";
  }
  async function haalFilm() {
    if (!opKlassiek() || Math.abs(Date.now() - filmOm) < 30 * MIN) return;
    const nu = filmOm = Date.now();
    let l = null; try { l = window.radioApp ? await window.radioApp.film(nu) : await (await fetch("/api/film?nu=" + nu)).json(); } catch { /* geen internet */ }
    if (l) { film = l; tekenTop(); } else filmOm = nu - 28 * MIN;   // over twee minuten nog eens
  }
  let jas = "", topNr = 0, topKlok = 0;
  function tekenTop() {
    haalFilm();
    const was = jas; jas = welkJas();
    for (const k of ["top2000", "film"]) document.documentElement.classList.toggle(k, jas === k);
    $("teller").hidden = !jas;
    if (jas !== was) { topNr = 0; clearTimeout(topKlok); if (was) pasNaam(); }
    if (!jas) return;
    const vol = jas === "film" ? Math.max(...film.map((x) => x.nr)) : 2000, wielen = $("teller").lastChild;
    if (!wielen.firstChild) wielen.append(...Array.from({ length: 4 }, () => { const w = el("span"), rol = el("span"); rol.append(...["", ..."0123456789"].map((c) => el("i", "", c))); w.append(rol); return w; }));
    // Zonder nummer (nieuws, praatje) staat er gewoon TOP 2000.
    $("teller").firstChild.textContent = topNr ? "Top " + vol : "Top";
    $("teller").setAttribute("aria-label", "Top " + vol + (topNr ? ": " + topNr : ""));
    $("teller").classList.toggle("een", topNr === 1);
    [...String(topNr || vol).padStart(4, " ")].forEach((c, i) => { wielen.children[i].classList.toggle("blind", c === " "); wielen.children[i].firstChild.style.setProperty("--n", c === " " ? 0 : +c + 1); });
    if (jas !== was) { pasNaam(); zoekTop($("titel").textContent); }
  }
  // Woorden zonder accenten, leestekens en haakjes, met spaties eromheen: zo vind je "Bean" niet in "Beanstalk".
  const plat = (s) => " " + s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f']/g, "").replace(/\([^)]*\)/g, " ").replace(/[^a-z0-9]+/g, " ").trim() + " ";
  // De tijden in de filmlijst lopen minuten uit de pas: eerst op filmtitel, dan op componist, en van die de dichtstbijzijnde.
  function filmPositie(nummer) {
    const n = plat(nummer), nu = Date.now(), af = (x) => Math.abs(x.om - nu);
    const kans = film.filter((x) => af(x) < 30 * MIN).sort((a, b) => af(a) - af(b));
    const raak = (w) => w.length > 4 && n.includes(w);
    return (kans.find((x) => raak(plat(x.titel))) || kans.find((x) => x.wie.split(/ & |, | en /).some((w) => raak(" " + plat(w).trim().split(" ").at(-1) + " "))))?.nr || 0;
  }
  async function zoekTop(nummer, keer = 0) {
    clearTimeout(topKlok); if (!jas) return;
    if (!nummer) { topNr = 0; return tekenTop(); }
    if (jas === "film") { topNr = filmPositie(nummer); return tekenTop(); }
    let lijst = []; try { lijst = window.radioApp ? await window.radioApp.top2000() : await (await fetch("/api/top2000")).json(); } catch { /* geen internet: straks nog eens */ }
    if ($("titel").textContent !== nummer || jas !== "top2000") return;
    const x = lijst.find((x) => plat(x.titel).trim() && plat(nummer).includes(plat(x.titel)));
    topNr = x ? x.nr : 0;
    if (!x && keer < 5) topKlok = setTimeout(zoekTop, 15000, nummer, keer + 1);   // de site loopt soms iets achter
    tekenTop();
  }
  setInterval(tekenTop, 20000);   // na afloop gaat het jasje vanzelf weer uit

  function tekenKnop() { tekenTop(); document.body.classList.toggle("aan", wilSpelen); $("speel").classList.toggle("aan", wilSpelen); $("speel").setAttribute("aria-label", t(wilSpelen ? "stoppen" : "afspelen")); }
  function tekenSpeler() {
    if (!zender) return;
    tekenBeeld();
    if ($("naam").textContent !== zender.naam || !$("beeld").firstChild) { $("beeld").replaceChildren(maakLogo(zender)); hoes = null; $("beeld").classList.remove("met-hoes"); }
    if ($("naam").textContent !== zender.naam) { $("naam").textContent = zender.naam; pasNaam(); }
    const s = $("ster"), f = isFav(zender);
    s.hidden = false; s.setAttribute("aria-pressed", f);
    s.setAttribute("aria-label", t(f ? "favUit" : "favAan", { z: zender.naam }));
    zetMedia($("titel").textContent);
  }

  let bandReeks = null;
  function tekenBand() {
    const nieuw = bandReeks !== reeks;
    if (nieuw) {
      bandReeks = reeks;
      band.replaceChildren(el("i"), ...reeks.map((z) => { const b = el("button"); b.append(el("span", "", z.naam)); b.onclick = () => { if (!gesleept) speel(z); }; return b; }), el("i"));
    }
    knoppen().forEach((b, i) => {
      const op = !!zender && reeks[i].id === zender.id;
      b.classList.toggle("op", op);
      if (op) naarKnop(b, !nieuw);
    });
  }
  function knoppen() { return [...band.querySelectorAll("button")]; }
  const rustig = matchMedia("(prefers-reduced-motion: reduce)");
  function naarKnop(b, vloeiend) {
    band.scrollTo({ left: b.offsetLeft - band.clientWidth / 2, behavior: vloeiend && !rustig.matches ? "smooth" : "auto" });
  }
  function dichtst() {
    const m = band.scrollLeft + band.clientWidth / 2;
    return knoppen().reduce((a, b) => (Math.abs(b.offsetLeft - m) < Math.abs(a.offsetLeft - m) ? b : a), band.querySelector("button"));
  }
  // Afstemmen: slepen (muis), vegen (scherm) of scrollen; na loslaten springt de naald naar de dichtste zender.
  function licht() { const d = dichtst(); knoppen().forEach((b) => b.classList.toggle("op", b === d)); }
  let sleep = null, gesleept = false, eigen = false, rust = 0;
  function afstemmen() {
    eigen = false;
    const b = dichtst(); if (!b) return;
    const z = reeks[knoppen().indexOf(b)];
    if (zender && z.id === zender.id) naarKnop(b, true); else speel(z);
  }
  function plan() { clearTimeout(rust); rust = setTimeout(() => { if (!sleep && eigen) afstemmen(); }, 350); }
  band.addEventListener("pointerdown", (e) => {
    gesleept = false;
    if (e.pointerType === "mouse" && e.button === 0) sleep = { x: e.clientX, l: band.scrollLeft };
  });
  band.addEventListener("touchmove", () => { eigen = true; }, { passive: true });
  window.addEventListener("pointermove", (e) => {
    if (!sleep) return;
    if (e.pointerType === "mouse" && !(e.buttons & 1)) return los();   // knop buiten het venster losgelaten
    const d = e.clientX - sleep.x;
    if (Math.abs(d) > 5) { gesleept = eigen = true; band.classList.add("sleept"); }
    if (gesleept) { band.scrollTo({ left: sleep.l - d, behavior: "auto" }); licht(); }
  });
  const los = () => { if (!sleep) return; sleep = null; band.classList.remove("sleept"); if (gesleept) { clearTimeout(rust); afstemmen(); } };
  window.addEventListener("pointerup", los); window.addEventListener("pointercancel", los);
  band.addEventListener("wheel", (e) => { if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { eigen = true; plan(); } }, { passive: true });
  band.addEventListener("scroll", () => { if (eigen) { licht(); if (!sleep) plan(); } }, { passive: true });
  window.addEventListener("resize", () => { const b = band.querySelector(".op"); if (b) naarKnop(b, false); });

  /* ---------- Favorieten ---------- */
  const isFav = (z) => favorieten.some((f) => f.id === z.id);
  function wisselFav(z) {
    const favReeks = reeks === favorieten;
    favorieten = isFav(z) ? favorieten.filter((f) => f.id !== z.id) : [...favorieten, z];
    bewaar("favorieten", favorieten);
    if (favReeks) { reeks = favorieten.length ? favorieten : window.ZENDERS; tekenBand(); }
    tekenSpeler();
  }

  /* ---------- Lijsten ---------- */
  function maakLogo(z) {
    const logo = el("span", "logo", (z.naam.match(/[\p{L}\d]/u) || ["?"])[0].toUpperCase()); logo.setAttribute("aria-hidden", "true");
    if (z.logo) {
      const img = new Image(); img.alt = "";
      img.onload = () => { if (img.naturalWidth > 1) { logo.replaceChildren(img); logo.classList.add("beeld"); } };
      img.src = z.logo;
    }
    return logo;
  }
  function rij(z, bron) {
    const r = el("div", "rij"); r.dataset.id = z.id;
    const k = el("button", "kies"); k.onclick = () => speel(z, bron());
    const logo = maakLogo(z);
    const tekst = el("span", "r-tekst"); tekst.append(el("span", "r-naam", z.naam), el("span", "r-soort", z.beeld ? t("metBeeld", { s: soort(z) }) : soort(z)));
    k.append(logo, tekst);
    const s = el("button", "ster"); s.innerHTML = STER;
    const zet = () => { const f = isFav(z); s.setAttribute("aria-pressed", f); s.setAttribute("aria-label", t(f ? "favUit" : "favAan", { z: z.naam })); };
    s.onclick = () => { wisselFav(z); if (tab === "fav") tekenLijst(); else zet(); };
    zet(); r.append(k, s);
    return r;
  }
  function markeer() { lijst.querySelectorAll(".rij[data-id]").forEach((r) => r.classList.toggle("op", !!zender && r.dataset.id === zender.id)); }
  function toonZenders(zenders) {
    const d = el("div", "zenders"); d.append(...zenders.map((z) => rij(z, () => zenders)));
    lijst.replaceChildren(d); markeer();
  }
  const leeg = (sleutel) => lijst.replaceChildren(el("p", "leeg", t(sleutel)));

  function tekenLijst() {
    document.querySelectorAll("[data-tab]").forEach((b) => { const a = b.dataset.tab === tab; b.setAttribute("aria-selected", a); b.tabIndex = a ? 0 : -1; });
    $("zoekform").hidden = tab !== "zoek";
    $("landform").hidden = tab !== "nl";
    if (tab === "nl") tekenLand();
    else if (tab === "fav") favorieten.length ? toonZenders(favorieten) : leeg("leegFav");
    else if (tab === "gehoord") tekenGehoord();
    else if (gevonden) tekenGevonden(); else zoek();
  }

  function tekenGehoord() {
    if (!gehoord.length) return leeg("leegGehoord");
    const nu = new Date().toDateString();
    const rijen = gehoord.map((g) => {
      const r = el("div", "rij"), d = new Date(g.om);
      const n = el("div", "nummer"); n.append(el("span", "", g.t), el("span", "r-soort", g.z));
      const a = el("a", "", t("spotify")); a.href = "https://open.spotify.com/search/" + encodeURIComponent(g.t.replace(/ - /g, " ")); a.target = "_blank"; a.rel = "noopener";
      r.append(el("span", "tijd", d.toDateString() === nu ? d.toLocaleTimeString(taal, { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString(taal, { day: "numeric", month: "short" })), n, a);
      return r;
    });
    const wis = el("button", "meer", t("wissen")); wis.onclick = () => { gehoord = []; bewaar("gehoord", gehoord); tekenLijst(); };
    lijst.replaceChildren(...rijen, wis);
  }

  /* ---------- Zoeken (Radio Browser, open zendergids) ---------- */
  const SERVERS = ["https://de1.api.radio-browser.info", "https://fi1.api.radio-browser.info", "https://all.api.radio-browser.info"];
  const LANDEN = ["NL", "BE", "DE", "GB", "IE", "FR", "ES", "PT", "IT", "AT", "CH", "DK", "SE", "NO", "FI", "PL", "GR", "TR", "US", "CA", "BR", "AU", "ID", "SR", "JP", "ZA", "NZ", "MX", "AR", "CL", "CO", "PE", "LU", "CZ", "SK", "HU", "RO", "BG", "HR", "RS", "SI", "UA", "EE", "LV", "LT", "IS", "MA", "EG", "IL", "IN", "PH", "KR", "CW", "AW"];
  const GENRES = ["rock", "classic rock", "pop", "60s", "70s", "80s", "90s", "alternative", "metal", "blues", "jazz", "soul", "reggae", "country", "folk", "classical", "dance", "house", "ambient", "hip hop", "chanson", "news", "talk", "christmas"];
  function vulKeuzes() {
    const land = $("land").value, genre = $("genre").value;
    const landen = () => LANDEN.map((c) => [c, naamLand(c)]).sort((a, b) => a[1].localeCompare(b[1], taal)).map(([c, n]) => new Option(n, c));
    $("land").replaceChildren(new Option(t("alleLanden"), ""), ...landen());
    $("landkeuze").replaceChildren(...landen()); $("landkeuze").value = landNu;
    $("genre").replaceChildren(new Option(t("alleGenres"), ""), ...GENRES.map((w, i) => new Option(TALEN[taal].genres[i], w)));
    $("land").value = land; $("genre").value = genre;
  }

  /* De eerste lijst: Nederland is vast (zenders.js), van andere landen de populairste zenders uit de gids. */
  const landLijst = { NL: window.ZENDERS };
  const streek = (navigator.languages || []).map((l) => l.split("-")[1]).find((l) => LANDEN.includes(l));
  let landNu = lees("land", null);
  if (!LANDEN.includes(landNu)) landNu = zender || taal === "nl" ? "NL" : streek || { en: "GB", de: "DE", fr: "FR", es: "ES" }[taal];
  // wisselZender: het land is net gekozen, dus de afstemschaal gaat mee zolang er niets speelt.
  async function tekenLand(wisselZender) {
    const land = landNu, nog = () => tab === "nl" && landNu === land;
    if (!landLijst[land]) {
      leeg("bezig");
      try {
        const namen = new Set();
        const data = await haal("/json/stations/search?" + new URLSearchParams({ countrycode: land, hidebroken: "true", order: "clickcount", reverse: "true", limit: 150 }));
        landLijst[land] = data.filter(speelbaar).map(naarZender).filter((z) => { const n = z.naam.toLowerCase().replace(/[^\p{L}\d]/gu, ""); return !namen.has(n) && namen.add(n); }).slice(0, 80);
      } catch { if (nog()) gidsWeg(() => tekenLand(wisselZender)); return; }
    }
    if (!nog()) return;
    const zenders = landLijst[land];
    if (!zenders.length) return leeg("niets");
    if (wisselZender && !wilSpelen) {
      reeks = zenders;
      if (!zenders.some((z) => z.id === zender.id)) { zender = zenders[0]; stand("klaar"); }
      tekenSpeler(); tekenBand();
    }
    toonZenders(zenders);
  }
  $("landkeuze").onchange = () => { landNu = $("landkeuze").value; bewaar("land", landNu); $("tabnl").textContent = naamLand(landNu); lijst.scrollTop = 0; tekenLand(true); };

  const speelbaar = (s) => /^https?:/.test(s.url_resolved) && !/FLV/i.test(s.codec);
  function naarZender(s) {
    const tags = s.tags.split(",").map((w) => w.trim()).filter(Boolean).slice(0, 2).join(", ");
    return { id: s.stationuuid, naam: s.name.replace(/\s+/g, " ").trim() || t("naamloos"), tags, url: s.url_resolved, kbps: s.bitrate || 0, hls: !!s.hls, logo: /^https?:/.test(s.favicon) ? s.favicon : "", land: s.countrycode };
  }
  function gidsWeg(nogmaals) {
    leeg("gidsWeg");
    const b = el("button", "meer", t("nogmaals")); b.onclick = nogmaals; lijst.append(b);
  }

  let gevonden = null, meer = false, vraag = 0, wachtZoek = 0, plek = 0;
  async function haal(pad) {
    let fout;
    for (const s of SERVERS) {
      try { const r = await fetch(s + pad, { signal: AbortSignal.timeout(8000) }); if (r.ok) return await r.json(); fout = new Error(r.status); } catch (e) { fout = e; }
    }
    throw fout;
  }
  async function zoek(verder) {
    const ik = ++vraag, PER = 60;
    if (!verder) { gevonden = null; plek = 0; leeg("bezig"); }
    const p = new URLSearchParams({ hidebroken: "true", order: "clickcount", reverse: "true", limit: PER, offset: plek });
    if ($("q").value.trim()) p.set("name", $("q").value.trim());
    if ($("land").value) p.set("countrycode", $("land").value);
    if ($("genre").value) p.set("tag", $("genre").value);
    try {
      const data = await haal("/json/stations/search?" + p);
      if (ik !== vraag) return;
      const al = verder ? gevonden : [], gezien = new Set(al.map((z) => z.url));
      const nieuw = data.filter(speelbaar).map(naarZender).filter((z) => !gezien.has(z.url) && gezien.add(z.url));
      gevonden = al.concat(nieuw); plek += PER; meer = data.length === PER;
      if (tab === "zoek") tekenGevonden();
    } catch {
      if (ik === vraag && tab === "zoek") gidsWeg(() => zoek());
    }
  }
  function tekenGevonden() {
    if (!gevonden.length) return leeg("niets");
    toonZenders(gevonden);
    if (meer) { const b = el("button", "meer", t("meer")); b.onclick = () => { b.disabled = true; b.textContent = t("laden"); zoek(true); }; lijst.append(b); }
  }
  $("zoekform").addEventListener("submit", (e) => { e.preventDefault(); clearTimeout(wachtZoek); zoek(); });
  $("q").addEventListener("input", () => { clearTimeout(wachtZoek); wachtZoek = setTimeout(() => zoek(), 400); });
  $("land").onchange = $("genre").onchange = () => zoek();

  /* ---------- Slaaptimer ---------- */
  let slaapOm = 0;
  $("slaap").onchange = (e) => { const m = +e.target.value; slaapOm = m ? Date.now() + m * 60000 : 0; tikSlaap(); };
  function tikSlaap() {
    const over = slaapOm - Date.now();
    if (slaapOm && over <= 0) { slaapOm = 0; $("slaap").value = "0"; if (wilSpelen) { stop(); stand("slaapGestopt"); } zetVolume(volume()); }
    else if (slaapOm && over < 20000) zetVolume(volume() * over / 20000);   // rustig wegdraaien
    else zetVolume(volume());
    $("slaaptekst").textContent = slaapOm ? t("stoptOver", { n: over > 60000 ? Math.ceil(over / 60000) + " min" : Math.ceil(over / 1000) + " s" }) : t("slaaptimer");
  }
  setInterval(() => { if (slaapOm) tikSlaap(); }, 1000);

  /* ---------- Bediening ---------- */
  let gedempt = false, dempOm = 0;
  const volume = () => (gedempt ? 0 : (+$("volume").value / 100) ** 2);   // gevoelsmatig gelijkmatig
  function tekenDemp() { const uit = gedempt || $("volume").value === "0"; $("demp").setAttribute("aria-pressed", uit); $("demp").title = t(uit ? "geluidAan" : "geluidUit"); $("demp").setAttribute("aria-label", t("geluidUit")); }
  function demp() {
    if (!gedempt && $("volume").value === "0") { $("volume").value = 30; $("volume").oninput(); return; }   // schuif stond al op nul
    gedempt = !gedempt; dempOm = Date.now(); zetVolume(volume()); tekenDemp();
  }
  $("demp").onclick = demp;
  $("volume").value = lees("volume", 80); zetVolume(volume()); tekenGelijk(); tekenFeitknop();
  $("volume").oninput = () => { gedempt = false; tekenDemp(); zetVolume(volume()); if (!elders) bewaar("volume", +$("volume").value); };
  $("speel").onclick = wissel; $("vorige").onclick = () => stap(-1); $("volgende").onclick = () => stap(1);
  $("ster").innerHTML = STER; $("ster").onclick = () => { wisselFav(zender); if (tab !== "gehoord") tekenLijst(); };
  const tabs = [...document.querySelectorAll("[data-tab]")];
  tabs.forEach((b, i) => {
    b.onclick = () => { tab = b.dataset.tab; tekenLijst(); lijst.scrollTop = 0; if (tab === "zoek") $("q").focus(); };
    b.onkeydown = (e) => { const n = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (n) { e.stopPropagation(); const v = tabs[(i + n + tabs.length) % tabs.length]; tab = v.dataset.tab; tekenLijst(); v.focus(); } };
  });
  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    // In een invoerveld typ je gewoon. Op de volumeschuif zijn alleen de pijltjes voor de schuif zelf; M en spatie werken daar ook.
    if (e.target.closest("input, select") && (e.target.id !== "volume" || e.key.startsWith("Arrow"))) return;
    if (e.key === " " && !e.target.closest("button, a")) { e.preventDefault(); wissel(); }
    else if (e.key === "m" || e.key === "M") demp();
    else if (e.key === "ArrowRight") { e.preventDefault(); stap(1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); stap(-1); }
  });

  // Vaste teksten staan in index.html met data-t (tekst), data-label (voorgelezen naam) of data-hint (voorbeeldtekst).
  function vertaal() {
    document.documentElement.lang = taal;
    document.querySelectorAll("[data-t]").forEach((e) => { e.textContent = t(e.dataset.t); });
    document.querySelectorAll("[data-label]").forEach((e) => e.setAttribute("aria-label", t(e.dataset.label)));
    $("gelijk").title = t("gelijkUitleg"); $("gelijk").setAttribute("aria-label", t("gelijk"));
    tekenDemp();
    $("uitzend").title = t("uitzendUitleg"); $("uitzend").setAttribute("aria-label", t("uitzend"));
    $("kwaliteit").title = t("geluidskwaliteit"); $("kwaliteit").setAttribute("aria-label", t("geluidskwaliteit"));
    $("feitjes").title = t("feitjesUitleg"); $("feitjes").setAttribute("aria-label", t("feitjes"));
    if (feitVan) toonFeit(feitVan, true);
    document.querySelectorAll("[data-hint]").forEach((e) => { e.placeholder = t(e.dataset.hint); });
    $("tabnl").textContent = naamLand(landNu);
    $("taalcode").textContent = taal.toUpperCase();
    vulKeuzes();
    if ($("update").dataset.versie) $("update").textContent = t("bijwerken", { v: $("update").dataset.versie });
  }
  $("taal").append(...Object.entries(TALEN).map(([c, v]) => new Option(v.taal, c)));
  $("taal").value = taal;
  $("taal").onchange = () => {
    taal = $("taal").value; bewaar("taal", taal);
    vertaal(); $("stand").textContent = t(standNu, { n: eldersNaam }); tikSlaap(); tekenKnop(); tekenSpeler(); tekenLijst();
  };
  vertaal();

  /* ---------- Nieuwe versie (alleen Windows-programma) ---------- */
  for (const oud of ["feitcache", "feiten", "feiten2"]) localStorage.removeItem("radio." + oud);   // feitjes van voor 1.8.4
  if (window.radioApp) window.radioApp.opUpdate((versie) => { $("update").hidden = false; $("update").dataset.versie = versie; $("update").textContent = t("bijwerken", { v: versie }); });
  $("update").onclick = () => window.radioApp.installeer();

  kijkt = lees("kijkt", false);
  if (tab === "fav") reeks = favorieten;
  if (zender) { if (!reeks.some((z) => z.id === zender.id) && window.ZENDERS.some((z) => z.id === zender.id)) reeks = window.ZENDERS; stand("laatst"); }
  else { zender = reeks[0]; stand("klaar"); }
  tekenSpeler(); tekenApparaten();
  tekenBand(); tekenLijst(); tekenKnop(); tikSlaap();
  if (standNu === "klaar" && tab === "nl" && landNu !== "NL") tekenLand(true);
})();
