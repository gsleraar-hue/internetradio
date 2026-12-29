/* Hoes en feitje bij een nummer. Hoes: iTunes. Feitje: uit de inleiding van een Wikipedia-artikel.
   Alleen als het zeker klopt. Bij het feitje: het artikel moet over het nummer of de artiest gaan én de ander noemen. Anders niets. */
(() => {
  const NUMMER = /\b(nummer|single|lied|liedje|song|hit|titel|musiktitel|chanson|canci[oó]n|sencillo|tema|kerstnummer|ballad|ballade|instrumental)\b/i;
  const ARTIEST = /\b(zanger|zangeres|singer|band|\p{L}*groep|\p{L}*band|duo|zangduo|trio|rapper|muzikant|musician|musicus|songwriter|liedjesschrijver|sänger(in)?|\p{L}*musiker(in)?|musikgruppe|musikprojekt|chanteu(r|se)|groupe|musicien(ne)?|cantante|banda|grupo|dúo|m[uú]sico|cantautora?|dj|producer|producent|muziekproject|group|artiest|recording artist|orkest|orchestra)\b/iu;
  const GEEN = /\b(album|film|studioalbum|soundtrack|musical|boek|roman|televisie\p{L}*|television|serie|series|radio-?dj|diskjockey|presentator|presentatrice|presenter|radioprogramma|radiozender|radio station)\b/iu;
  const plat = (s) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/&|\+/g, " en ").replace(/\b(and|und|et|y)\b/g, "en").replace(/^the /, "").replace(/[^\p{L}\d]+/gu, "");
  const kaal = (s) => s.replace(/[([][^)\]]*[)\]]/g, " ").replace(/\s(ft|feat|featuring|met|with|vs)\b\.?.*$/i, "").replace(/["“”]/g, "").replace(/\s+/g, " ").trim();
  const eerste = (s) => s.split(/\s*(?:,|;|\/|\s&\s|\sx\s)\s*/i)[0].trim();

  function delen(titel) {
    const d = titel.split(/\s+[-–—]\s+/).map(kaal).filter(Boolean);
    return d.length === 2 && d.every((x) => plat(x).length > 1) ? d : null;
  }

  async function haal(taal, wat, signaal) {
    const r = await fetch(`https://${taal}.wikipedia.org/w/api.php?` + new URLSearchParams({
      action: "query", format: "json", formatversion: 2, origin: "*", redirects: 1, ...wat,
      prop: "extracts|info|pageprops|pageimages" + (wat.lllang ? "|langlinks" : ""), exintro: 1, explaintext: 1, exlimit: 12, inprop: "url", ppprop: "disambiguation", piprop: "thumbnail", pithumbsize: 330, pilimit: 12
    }), { signal: signaal, headers: { "Api-User-Agent": "InternetRadio/1.8" } });   // Wikipedia vraagt programma's zich te melden
    if (!r.ok) throw new Error(r.status);
    return ((await r.json()).query?.pages || []).filter((p) => p.extract && !p.pageprops);
  }
  const haalArtikelen = (taal, a, b, signaal, naar) => haal(taal, { ...(naar && { lllang: naar, lllimit: "max" }), generator: "search", gsrsearch: `"${a}" "${b}"`, gsrlimit: 12, gsrnamespace: 0 }, signaal);

  // Foto: alleen van het artikel over precies deze artiest. Bestaan er twee muzikanten met die naam, dan geen foto.
  const SOORTEN = { nl: ["band", "zanger", "zangeres", "groep", "rapper"], en: ["band", "singer", "musician", "group", "rapper"], de: ["Band", "Sänger", "Sängerin", "Musiker"], fr: ["groupe", "chanteur", "chanteuse", "musicien"], es: ["banda", "cantante", "grupo", "músico"] };
  const naam = (p) => p.title.replace(/\s*\([^)]*\)$/, "");
  const heet = (p, deel) => plat(naam(p)) === plat(deel) || plat(naam(p)) === plat(eerste(deel));
  function foto(paginas, artiest) {
    const wie = paginas.filter((p) => soort(p) === "artiest" && heet(p, artiest));
    const bron = wie.length === 1 && wie[0].thumbnail?.source;
    return bron && !/\.svg|logo/i.test(bron) ? { foto: bron, wie: naam(wie[0]), wieUrl: wie[0].fullurl } : null;
  }
  const haalArtiest = (l, artiest, tekst, signaal) => {
    const kort = eerste(artiest), i = tekst.toLowerCase().indexOf(kort.toLowerCase()), zoals = i < 0 ? kort : tekst.slice(i, i + kort.length);   // schrijfwijze van Wikipedia, niet "TAKE THAT"
    return haal(l, { titles: [zoals, ...SOORTEN[l].map((x) => `${zoals} (${x})`)].join("|") }, signaal);
  };
  async function zoekFoto(talen, artiest, tekst, signaal) {
    for (const l of talen) {
      const f = foto(await haalArtiest(l, artiest, tekst, signaal), artiest);
      if (f) return f;
    }
    return null;
  }

  // Wat is het volgens de eerste zin? Het eerste soortwoord telt: "is een single van het album" is een nummer, geen album.
  function soort(p) {
    const zin = p.extract.slice(0, 500), begin = zin.search(/\s(is|was|are|were|ist|sind|war|waren|est|était|sont|es|fue|son|bezeichnet)\s/i);
    const def = begin < 0 ? "" : zin.slice(begin, begin + 170);
    const plek = (re) => { const i = def.search(re); return i < 0 ? 999 : i; };
    const n = plek(NUMMER), a = plek(ARTIEST), g = plek(GEEN), laagst = Math.min(n, a, g);
    return laagst === 999 ? "" : laagst === g ? "" : laagst === n ? "nummer" : "artiest";
  }

  function kort(tekst, taal) {
    const schoon = tekst.replace(/\s*\([^()]*(?:\([^()]*\)[^()]*)*\)/g, (m) => (m.length > 14 ? "" : m)).replace(/\s+/g, " ").replace(/\s+([,.;])/g, "$1").trim();
    const zinnen = [];
    for (const { segment } of new Intl.Segmenter(taal, { granularity: "sentence" }).segment(schoon)) {
      const z = segment.trim(), vorige = zinnen.at(-1);
      if (vorige && /(\b\p{L}|\b(nr|no|St|Mr|Dr|feat|ft|ca|o\.a|m\.n))\.$/u.test(vorige)) zinnen[zinnen.length - 1] += " " + z; else if (z) zinnen.push(z);
    }
    let n = 1;
    while (n < zinnen.length && zinnen.slice(0, n + 1).join(" ").length <= 1500) n++;   // de rest is te scrollen
    return zinnen.slice(0, n);
  }

  // Geeft het adres van de hoes, of null. Eigen single of album van de artiest gaat voor een verzamelaar, en de oudste uitgave voor latere.
  const VERZAMEL = /\b(hits|best of|very best|collection|anthology|essential|ultimate|gold|platinum|singles|complete|live|remix(es)?|compilation|now that|karaoke|tribute|playlist|top \d+|karaoke version|unplugged)\b/i;
  window.zoekHoes = async (titel, signaal) => {
    const d = delen(titel); if (!d) return null;
    const r = await fetch("https://itunes.apple.com/search?" + new URLSearchParams({ term: eerste(d[0]) + " " + eerste(d[1]), entity: "song", country: "NL", limit: 40 }), { signal: signaal });
    if (!r.ok) throw new Error(r.status);
    const zelfde = (naam, deel) => plat(naam) === plat(deel) || plat(eerste(naam)) === plat(eerste(deel));
    const treffers = (await r.json()).results.filter((x) => x.artworkUrl100 && [[0, 1], [1, 0]].some(([a, n]) =>
      zelfde(x.artistName, d[a]) && plat(kaal(x.trackName.split(" - ")[0])) === plat(d[n])));
    const ANDERS = /\b(live|mix|remix|stripped|acoustic|akoestisch|demo|instrumental|session|sessions|karaoke|cover|sped up|slowed|re-?recorded|unplugged)\b/i;
    const punt = (x) => (ANDERS.test(x.trackName) && !ANDERS.test(titel) ? 3 : 0) + (VERZAMEL.test(x.collectionName || "") ? 1 : 0) + (x.collectionArtistName && plat(x.collectionArtistName) !== plat(x.artistName) ? 2 : 0);
    treffers.sort((x, y) => punt(x) - punt(y) || x.releaseDate.localeCompare(y.releaseDate));
    return treffers[0] ? treffers[0].artworkUrl100.replace(/100x100bb/, "400x400bb") : null;
  };

  /* Geeft { over, zinnen, url, taal, foto?, wie?, wieUrl? } of null.
     Eerst alles in de eigen taal: het nummer, dan de artiest. Engels pas als er in de eigen taal niets is. */
  window.zoekFeit = async (titel, taal, signaal) => {
    const d = delen(titel); if (!d) return null;
    const a = eerste(d[0]), b = eerste(d[1]);
    const maak = (p, l) => ({ over: naam(p), zinnen: kort(p.extract, l), url: p.fullurl, taal: l });
    const lang = (f, n) => (f.zinnen.join(" ").length >= n ? f : null);
    const nummerIn = (paginas) => {
      const n = paginas.map((p) => ({ p, i: soort(p) !== "nummer" ? -1 : [0, 1].findIndex((i) => heet(p, d[i]) && plat(p.extract).includes(plat(eerste(d[1 - i])))) })).filter((x) => x.i >= 0);
      return n.length === 1 ? { p: n[0].p, artiest: d[1 - n[0].i] } : null;
    };
    const artiestIn = (paginas, wie = d) => { const w = paginas.filter((p) => soort(p) === "artiest" && wie.some((x) => heet(p, x))); return w.length === 1 ? w[0] : null; };
    const talen = taal === "en" ? ["en"] : [taal, "en"], alles = [];
    const metFoto = async (f, artiest, tekst) => {
      let beeld = alles.map((x) => foto(x, artiest)).find(Boolean) || null;
      if (!beeld) try { beeld = await zoekFoto(talen, artiest, tekst, signaal); } catch { /* feitje zonder foto */ }
      return { ...f, ...beeld };
    };

    const eigen = await haalArtikelen(taal, a, b, signaal); alles.push(eigen);
    const n = nummerIn(eigen), fn = n && lang(maak(n.p, taal), 80);
    if (fn) return metFoto(fn, n.artiest, n.p.extract);
    const w = artiestIn(eigen), fw = w && lang(maak(w, taal), 60);
    if (taal === "en") return fw ? metFoto(fw, fw.over, w.extract) : null;

    const engels = await haalArtikelen("en", a, b, signaal, taal); alles.push(engels);
    const en = nummerIn(engels), ew = artiestIn(engels);
    // Het Engelse artikel verwijst zelf naar dat in de eigen taal: zo missen we er geen met een andere naam.
    const vertaald = async (p, wat, minstens) => {
      const titels = p?.langlinks?.[0]?.title; if (!titels) return null;
      const v = (await haal(taal, { titles: titels }, signaal))[0];
      return v && soort(v) === wat ? lang(maak(v, taal), minstens) : null;
    };
    const vn = en && await vertaald(en.p, "nummer", 80);
    if (vn) return metFoto(vn, en.artiest, en.p.extract);
    if (fw) return metFoto(fw, fw.over, w.extract);
    const vw = ew && await vertaald(ew, "artiest", 60);
    if (vw) return metFoto(vw, naam(ew), ew.extract);
    if (en) {
      const paginas = await haalArtiest(taal, en.artiest, en.p.extract, signaal), p = artiestIn(paginas, [en.artiest]); alles.push(paginas);
      const f = p && lang(maak(p, taal), 60);
      if (f) return metFoto(f, en.artiest, en.p.extract);
      const fe = lang(maak(en.p, "en"), 80);
      if (fe) return metFoto(fe, en.artiest, en.p.extract);
    }
    const fe = ew && lang(maak(ew, "en"), 60);
    return fe ? metFoto(fe, naam(ew), ew.extract) : null;
  };
})();
