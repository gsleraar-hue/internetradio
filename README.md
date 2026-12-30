# Radio

Internet radio for Windows and Mac, styled as an old tuner: drag the dial under the needle and the glass lights up when a station plays.

**[Download the latest version](https://github.com/gsleraar-hue/internetradio/releases/latest)**

- **Windows:** `Radio-installatie-x.y.z.exe`. The installer is not code-signed, so Windows may ask you to confirm. After that the app updates itself.
- **Mac** (Apple silicon and Intel): `Radio-mac-x.y.z.dmg`. Open it and drag Radio to Applications. The app is not registered with Apple, so macOS blocks the first start: open System Settings > Privacy & Security, scroll down and click Open Anyway. New versions are announced in the app; you download them yourself.

Features:

- 21 Dutch stations, ten of them with live video from the studio
- Popular stations for more than 50 countries: pick a country above the list
- Search stations worldwide by name, country and genre
- Cover art (iTunes), a photo of the artist and facts about the song or artist (Wikipedia) (light bulb icon to switch off)
- Play on another device: Chromecast and AirPlay 2 speakers (cast icon)
- Choose sound quality (high or data saver) and picture quality
- Dresses up for the NPO Radio 2 Top 2000 and the NPO Klassiek Film Music Top 400, with the chart position
- Even volume: a switch that evens out loud ads and quiet passages
- Mute button (or press M), song facts that scroll by themselves
- Current song, list of songs you heard, favourites, sleep timer
- Keeps playing near the clock when you close the window
- Languages: Nederlands, English, Deutsch, Français, Español (globe icon, top right of the list)

## Nederlands

Internetradio voor Windows en Mac, vormgegeven als een oude radio. Installeren met het bestand bij [de laatste versie](https://github.com/gsleraar-hue/internetradio/releases/latest).

- **Windows:** het `.exe`-bestand. Daarna werkt het programma zichzelf bij.
- **Mac** (Apple-processor en Intel): het `.dmg`-bestand. Sleep Radio naar Apps. macOS houdt de eerste start tegen, omdat het programma niet bij Apple is aangemeld: ga naar Systeeminstellingen > Privacy en beveiliging, scrol omlaag en klik op Open toch. Een nieuwe versie meldt het programma, maar je haalt hem zelf op.
 De taal kies je met de wereldbol rechts boven de zenderlijst.

### Zelf aanpassen

| Bestand | Wat |
| --- | --- |
| `app/zenders.js` | Vaste zenders, volgorde op de schaal, en welke zenders beeld hebben (`BEELD`) |
| `app/talen.js` | Alle teksten; een taal toevoegen is een blok kopiëren en vertalen |
| `app/feiten.js` | Zoekt hoes (iTunes) en feitje (Wikipedia) bij een nummer |
| `app/app.js`, `app/stijl.css`, `app/index.html` | De app |
| `electron/` | Venster, icoon bij de klok, taakbalkknoppen, bijwerken |
| `electron/uitzenden.js` | Afspelen op Chromecast en AirPlay |
| `server.js` | Leest nummertitels uit de stream; ook lokale server voor de browserversie |

```
npm install
npx install-electron   # als Electron zelf nog ontbreekt
npm start              # programma starten
npm test               # zenden alle vaste zenders nog uit?
npm run bouw           # installatiebestand maken in installatie/
```

Browserversie: `node server.js` en dan http://localhost:8820, of dubbelklik op `Start radio.cmd`.

### Nieuwe versie uitbrengen

1. Verhoog `version` in `package.json` en draai `npm run bouw`.
2. Maak op GitHub een release met tag `v<versie>` en voeg uit `installatie/` toe: het `.exe`-bestand, het `.exe.blockmap`-bestand en `latest.yml`. Zonder `latest.yml` vindt het programma de nieuwe versie niet.
3. De Mac-versie bouwt GitHub zelf (`.github/workflows/mac.yml`) en zet hem na ongeveer tien minuten bij de release.

## Credits

Station directory: [Radio Browser](https://www.radio-browser.info). Video: [hls.js](https://github.com/video-dev/hls.js) (Apache 2.0). AirPlay: [node-airplay](https://github.com/sonn-audio/node-airplay) (Apache 2.0). Streams, names and logos belong to the stations.
