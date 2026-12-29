// Start een gebouwd programma met een leeg profiel, speelt een paar zenders en kijkt of het geluid loopt.
// node test-app.mjs <pad naar het programma>
import { spawn } from "child_process"; import fs from "fs"; import os from "os"; import path from "path";
const wacht = (ms) => new Promise((r) => setTimeout(r, ms)), POORT = 9777;
const radio = spawn(process.argv[2], ["--remote-debugging-port=" + POORT], { env: { ...process.env, RADIO_TESTMAP: fs.mkdtempSync(path.join(os.tmpdir(), "radio-")) }, stdio: "ignore" });
let code = 1;
try {
  let blad;
  for (let i = 0; i < 60 && !blad; i++) { await wacht(500); try { blad = (await (await fetch(`http://127.0.0.1:${POORT}/json`)).json()).find((x) => x.type === "page"); } catch { /* nog niet op */ } }
  if (!blad) throw new Error("programma start niet");
  const ws = new WebSocket(blad.webSocketDebuggerUrl), klaar = {}; let n = 0;
  await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (klaar[m.id]) klaar[m.id](m.result); };
  const doe = (method, params = {}) => new Promise((r) => { klaar[++n] = r; ws.send(JSON.stringify({ id: n, method, params })); });
  const js = async (expression) => (await doe("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true })).result?.value;
  await wacht(3000);
  let goed = 0;
  for (const z of [0, 1, 6, 12]) {
    await js(`document.querySelectorAll(".kies")[${z}].click()`); await wacht(7000);
    const r = JSON.parse(await js(`JSON.stringify({ zender: naam.textContent, stand: stand.textContent, tijd: audio.currentTime })`));
    console.log(r); if (r.tijd > 1) goed++;
  }
  fs.writeFileSync("proef.png", Buffer.from((await doe("Page.captureScreenshot")).data, "base64"));
  console.log(goed + " van 4 zenders spelen");
  // Lange infotekst: loopt vanzelf naar het eind, in stapjes kleiner dan een pixel, en gaat dan terug naar het begin.
  await doe("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  await js(`speel.click()`); await wacht(3000);
  await js(`(() => { const s = document.createElement("span"); s.textContent = "Dit is een lange zin om het scrollen te proberen. ".repeat(9); document.body.classList.add("feiten"); feit.hidden = false; feittekst.replaceChildren(s); })()`);
  const plek = `0 - new DOMMatrix(getComputedStyle(feittekst.firstChild).transform).m42`, rest = await js(`feittekst.firstChild.offsetHeight - feittekst.clientHeight`), loop = [];
  for (let i = 0; i < 60; i++) { await wacht(1000); loop.push(+(+(await js(plek))).toFixed(2)); if (Math.max(...loop) >= rest - 1 && loop.at(-1) < 1) break; }
  const top = loop.indexOf(Math.max(...loop)), scrolt = rest > 10 && loop[top] >= rest - 1 && loop.at(-1) < 1 && loop.slice(1, top + 1).every((x, i) => x >= loop[i]) && loop.some((x) => x % 1);
  console.log("tekst " + (scrolt ? "scrolt goed" : "scrolt NIET goed"), "ruimte " + rest, loop.join(" "));
  if (goed >= 2 && scrolt) code = 0;
} catch (e) { console.log("FOUT", e.message); }
radio.kill(); process.exit(code);
