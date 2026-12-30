// Vaste Nederlandse zenders. Volgorde = volgorde op de afstemschaal.
// [id, naam, soort, stream, logo, kbps, zuinige stream, kbps daarvan]
window.ZENDERS = [
  ["npo1", "NPO Radio 1", "Nieuws en sport", "https://icecast.omroep.nl/radio1-bb-mp3", "https://www.nporadio1.nl/svg/npo_radio1_logo.svg", 192, "https://icecast.omroep.nl/radio1-bb-aac", 64],
  ["npo2", "NPO Radio 2", "Pop en classics", "https://icecast.omroep.nl/radio2-bb-mp3", "https://www.nporadio2.nl/svg/npo_radio2_logo.svg", 192, "https://icecast.omroep.nl/radio2-bb-aac", 64],
  ["npo3fm", "NPO 3FM", "Pop en alternatief", "https://icecast.omroep.nl/3fm-bb-mp3", "https://www.npo3fm.nl/apple-touch-icon.png", 192, "https://icecast.omroep.nl/3fm-bb-aac", 64],
  ["npoklassiek", "NPO Klassiek", "Klassiek", "https://icecast.omroep.nl/radio4-bb-mp3", "https://www.npoklassiek.nl/svg/npo-klassiek-logo.svg", 192, "https://icecast.omroep.nl/radio4-bb-aac", 64],
  ["npo5", "NPO Radio 5", "Jaren 60 en 70", "https://icecast.omroep.nl/radio5-bb-mp3", "https://www.nporadio5.nl/apple-touch-icon.png", 192, "https://icecast.omroep.nl/radio5-bb-aac", 64],
  ["538", "Radio 538", "Hits en dance", "https://playerservices.streamtheworld.com/api/livestream-redirect/RADIO538.mp3", "https://www.538.nl/favicon.ico", 128, "https://playerservices.streamtheworld.com/api/livestream-redirect/RADIO538AAC.aac", 96],
  ["qmusic", "Qmusic", "Hits", "https://stream.qmusic.nl/qmusic/mp3", "https://qmusic.nl/favicon.ico", 128, "https://stream.qmusic.nl/qmusic/aac", 96],
  ["sky", "Sky Radio", "Easy listening", "https://playerservices.streamtheworld.com/api/livestream-redirect/SKYRADIO.mp3", "https://www.skyradio.nl/favicon.ico", 128, "https://playerservices.streamtheworld.com/api/livestream-redirect/SKYRADIOAAC.aac", 64],
  ["radio10", "Radio 10", "Classics", "https://playerservices.streamtheworld.com/api/livestream-redirect/RADIO10.mp3", "https://www.radio10.nl/favicon.ico", 128, "https://playerservices.streamtheworld.com/api/livestream-redirect/RADIO10AAC.aac", 96],
  ["joe", "JOE", "Classics", "https://stream.joe.nl/joe/mp3", "https://joe.nl/favicon.ico", 128, "https://stream.joe.nl/joe/aac", 96],
  ["veronica", "Radio Veronica", "Rock en classics", "https://playerservices.streamtheworld.com/api/livestream-redirect/VERONICA.mp3", "https://www.radioveronica.nl/veronica/favicon.ico", 128, "https://playerservices.streamtheworld.com/api/livestream-redirect/VERONICAAAC.aac", 64],
  ["kink", "KINK", "Alternatief", "https://playerservices.streamtheworld.com/api/livestream-redirect/KINK.mp3", "https://kink.nl/static/apple-touch-icon.png", 192, "https://playerservices.streamtheworld.com/api/livestream-redirect/KINKAAC.aac", 128],
  ["arrow", "Arrow Classic Rock", "Classic rock", "https://stream.gal.io/arrow", "https://www.arrow.nl/images/arrow-logo.png", 192, "https://stream.player.arrow.nl/arrowcr", 96],
  ["100nl", "100% NL", "Nederlandstalig", "https://stream.100p.nl/100pctnl.mp3", "https://www.100p.nl/favicon.ico", 128],
  ["slam", "SLAM!", "Dance", "https://stream.slam.nl/slam", "https://www.slam.nl/favicon.ico", 128, "https://stream.slam.nl/slam_aac", 96],
  ["sublime", "Sublime", "Soul, funk en jazz", "https://playerservices.streamtheworld.com/api/livestream-redirect/SUBLIME.mp3", "https://www.sublime.nl/favicon.ico", 192, "https://playerservices.streamtheworld.com/api/livestream-redirect/SUBLIMEAAC.aac", 96],
  ["pinguin", "Pinguin Indie", "Indie", "https://streams.pinguinradio.com/PinguinRadio320.mp3", "https://pinguinradio.com/favicon.ico", 320, "https://streams.pinguinradio.com/PinguinRadio192.mp3", 192],
  ["bnr", "BNR Nieuwsradio", "Nieuws en economie", "https://stream.bnr.nl/bnr_mp3_128_20", "https://static.bnr.nl/assets/bnr-next/logo.png", 128, "https://stream.bnr.nl/bnr_aac_96_20", 96],
  ["oost", "Radio Oost", "Regionaal, Overijssel", "https://streams.rtvoost.nl/audio/oost/mp3", "https://s.regiogroei.cloud/img/favicons/oost/apple-touch-icon.png", 128],
  ["tukker", "Tukker FM", "Regionaal, Twente", "https://stream.tukkerfm.nl/tukkerfm", "https://www.tukkerfm.nl/assets/theme/tukker/apple-touch-icon.png", 192],
  ["brabant", "Omroep Brabant", "Regionaal, Brabant", "https://streaming.omroepbrabant.nl/mp3hq", "https://www.omroepbrabant.nl/favicon.ico", 256, "https://streaming.omroepbrabant.nl/mp3", 128]
].map(function (z) { return { id: z[0], naam: z[1], soort: z[2], url: z[3], logo: z[4], kbps: z[5], laag: z[6], kbpsLaag: z[7], land: "NL" }; });

// Live beeld uit de studio. "npo:" = adres per keer ophalen bij de site van de zender (server.js).
window.BEELD = {
  npo1: "npo:www.nporadio1.nl",
  npo2: "npo:www.nporadio2.nl",
  npo3fm: "npo:www.npo3fm.nl",
  npoklassiek: "npo:www.npoklassiek.nl",
  538: "https://radio538.prd1.talpatvcdn.nl/22e9bbf9616547d7bc162c993009c533/index.m3u8",
  qmusic: "https://stream.qmusic.nl/qmusic/videohls.m3u8",
  radio10: "https://radio10.prd1.talpatvcdn.nl/2b725bc7c93f477eaf0e43955ea8a6c1/index.m3u8",
  veronica: "https://mediahuis.akamaized.net/clear/veronica/muxed.m3u8",
  bnr: "https://bnr-cache-cdp.triple-it.nl/studio/index.m3u8",
  brabant: "https://d3slqp9xhts6qb.cloudfront.net/live/omroepbrabant/visualradio/index.m3u8"
};
