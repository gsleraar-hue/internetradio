/* Hoes en feitje bij een nummer. Hoes: iTunes. Feitje: uit de inleiding van een Wikipedia-artikel.
   Alleen als het zeker klopt. Bij het feitje: het artikel moet over het nummer of de artiest gaan én de ander noemen. Anders niets. */
(() => {
  const NUMMER = /\b(nummer|single|lied|liedje|song|hit|titel|musiktitel|chanson|canci[oó]n|sencillo|tema|kerstnummer|ballad|ballade|instrumental)\b/i;
  const ARTIEST = /\b(zanger|zangeres|singer|band|\p{L}*groep|\p{L}*band|duo|zangduo|trio|rapper|muzikant|musician|musicus|songwriter|liedjesschrijver|sänger(in)?|\p{L}*musiker(in)?|musikgruppe|musikprojekt|chanteu(r|se)|groupe|musicien(ne)?|cantante|banda|grupo|dúo|m[uú]sico|cantautora?|dj|producer|producent|muziekproject|girl group|boy band|orkest|orchestra)\b/iu;
  const GEEN = /\b(album|film|studioalbum|soundtrack|musical|boek|roman|televisie\p{L}*|television|serie|series|radio-?dj|diskjockey|presentator|presentatrice|presenter|radioprogramma|radiozender|radio station)\b/iu;
  const plat = (s) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/&|\+/g, " en ").replace(/\b(and|und|et|y)\b/g, "en").replace(/^the /, "").replace(/[^\p{L}\d]+/gu, "");
  const kaal = (s) => s.replace(/[([][^)\]]*[)\]]/g, " ").replace(/\s(ft|feat|featuring|met|with|vs)\b\.?.*$/i, "").replace(/["“”]/g, "").replace(/\s+/g, " ").trim();
  const eerste = (s) => s.split(/\s*(?:,|;|\/|\s&\s|\sx\s)\s*/i)[0].trim();

  function delen(titel) {
    const d = titel.split(/\s+[-–—]\s+/).map(kaal).filter(Boolean);
    return d.length === 2 && d.every((x) => plat(x).length > 1) ? d : null;
  }

  async function haalArtikelen(taal, a, b, signaal) {
    const r = await fetch(`https://${taal}.wikipedia.org/w/api.php?` + new URLSearchParams({
      action: "query", format: "json", formatversion: 2, origin: "*", redirects: 1,
      generator: "search", gsrsearch: `"${a}" "${b}"`, gsrlimit: 12, gsrnamespace: 0,
      prop: "extracts|info|pageprops", exintro: 1, explaintext: 1, exlimit: 12, inprop: "url", ppprop: "disambiguation"
    }), { signal: signaal, headers: { "Api-User-Agent": "InternetRadio/1.5" } });   // Wikipedia vraagt programma's zich te melden
    if (!r.ok) throw new Error(r.status);
    return ((await r.json()).query?.pages || []).filter((p) => p.extract && !p.pageprops);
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
    let uit = zinnen[0] || "";
    for (const z of zinnen.slice(1)) { if ((uit + " " + z).length > 230) break; uit += " " + z; }
    return uit;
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

  // Geeft { over, tekst, url, taal } of null.
  window.zoekFeit = async (titel, taal, signaal) => {
    const d = delen(titel); if (!d) return null;
    const artiesten = [];
    for (const l of taal === "en" ? ["en"] : [taal, "en"]) {
      const paginas = await haalArtikelen(l, eerste(d[0]), eerste(d[1]), signaal);
      const past = (p, deel) => { const k = plat(p.title.replace(/\s*\([^)]*\)$/, "")); return k === plat(deel) || k === plat(eerste(deel)); };
      const maak = (p) => ({ over: p.title.replace(/\s*\([^)]*\)$/, ""), tekst: kort(p.extract, l), url: p.fullurl, taal: l });
      const nummers = paginas.filter((p) => soort(p) === "nummer" && [[0, 1], [1, 0]].some(([i, j]) => past(p, d[i]) && plat(p.extract).includes(plat(eerste(d[j])))));
      if (nummers.length === 1) { const f = maak(nummers[0]); if (f.tekst.length >= 80) return f; }
      const wie = paginas.filter((p) => soort(p) === "artiest" && (past(p, d[0]) || past(p, d[1])));
      if (wie.length === 1) artiesten.push(maak(wie[0]));
    }
    return artiesten.find((f) => f.tekst.length >= 60) || null;
  };
})();
