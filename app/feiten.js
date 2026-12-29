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
      prop: "extracts|info|pageprops|pageimages", exintro: 1, explaintext: 1, exlimit: 12, inprop: "url", ppprop: "disambiguation", piprop: "thumbnail", pithumbsize: 330, pilimit: 12
    }), { signal: signaal, headers: { "Api-User-Agent": "InternetRadio/1.8" } });   // Wikipedia vraagt programma's zich te melden
    if (!r.ok) throw new Error(r.status);
    return ((await r.json()).query?.pages || []).filter((p) => p.extract && !p.pageprops);
  }
  const haalArtikelen = (taal, a, b, signaal) => haal(taal, { generator: "search", gsrsearch: `"${a}" "${b}"`, gsrlimit: 12, gsrnamespace: 0 }, signaal);

  // Foto: alleen van het artikel over precies deze artiest. Bestaan er twee muzikanten met die naam, dan geen foto.
  const SOORTEN = { nl: ["band", "zanger", "zangeres", "groep", "rapper"], en: ["band", "singer", "musician", "group", "rapper"], de: ["Band", "Sänger", "Sängerin", "Musiker"], fr: ["groupe", "chanteur", "chanteuse", "musicien"], es: ["banda", "cantante", "grupo", "músico"] };
  const naam = (p) => p.title.replace(/\s*\([^)]*\)$/, "");
  const heet = (p, deel) => plat(naam(p)) === plat(deel) || plat(naam(p)) === plat(eerste(deel));
  function foto(paginas, artiest) {
    const wie = paginas.filter((p) => soort(p) === "artiest" && heet(p, artiest));
    const bron = wie.length === 1 && wie[0].thumbnail?.source;
    return bron && !/\.svg|logo/i.test(bron) ? { foto: bron, wie: naam(wie[0]), wieUrl: wie[0].fullurl } : null;
  }
  async function zoekFoto(talen, artiest, tekst, signaal) {
    const kort = eerste(artiest), i = tekst.toLowerCase().indexOf(kort.toLowerCase()), zoals = i < 0 ? kort : tekst.slice(i, i + kort.length);   // schrijfwijze van Wikipedia, niet "TAKE THAT"
    for (const l of talen) {
      const f = foto(await haal(l, { titles: [zoals, ...SOORTEN[l].map((x) => `${zoals} (${x})`)].join("|") }, signaal), artiest);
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

  // Geeft { over, zinnen, url, taal, foto?, wie?, wieUrl? } of null.
  window.zoekFeit = async (titel, taal, signaal) => {
    const d = delen(titel); if (!d) return null;
    const talen = taal === "en" ? ["en"] : [taal, "en"], artiesten = [], alles = [];
    for (const l of talen) {
      const paginas = await haalArtikelen(l, eerste(d[0]), eerste(d[1]), signaal);
      alles.push(paginas);
      const maak = (p) => ({ over: naam(p), zinnen: kort(p.extract, l), url: p.fullurl, taal: l });
      const nummers = paginas.map((p) => ({ p, i: soort(p) !== "nummer" ? -1 : [0, 1].findIndex((i) => heet(p, d[i]) && plat(p.extract).includes(plat(eerste(d[1 - i])))) })).filter((x) => x.i >= 0);
      if (nummers.length === 1) {
        const f = maak(nummers[0].p), artiest = d[1 - nummers[0].i];
        if (f.zinnen.join(" ").length >= 80) {
          let beeld = alles.map((x) => foto(x, artiest)).find(Boolean) || null;
          if (!beeld) try { beeld = await zoekFoto(talen, artiest, nummers[0].p.extract, signaal); } catch { /* feitje zonder foto */ }
          return { ...f, ...beeld };
        }
      }
      const wie = paginas.filter((p) => soort(p) === "artiest" && (heet(p, d[0]) || heet(p, d[1])));
      if (wie.length === 1) artiesten.push({ ...maak(wie[0]), ...foto(paginas, naam(wie[0])) });
    }
    const f = artiesten.find((x) => x.zinnen.join(" ").length >= 60);
    return f ? { ...artiesten.find((x) => x.foto && plat(x.over) === plat(f.over)), ...f } : null;
  };
})();
