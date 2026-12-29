// Geeft het geluid door als 16 bit stereo, voor AirPlay (electron/uitzenden.js).
registerProcessor("opname", class extends AudioWorkletProcessor {
  constructor() { super(); this.nieuw(); }
  nieuw() { this.uit = new Int16Array(1408 * 2); this.i = 0; }
  process([bron]) {
    const l = bron[0]; if (!l) return true;
    const r = bron[1] || l;
    for (let n = 0; n < l.length; n++) {
      this.uit[this.i++] = Math.max(-1, Math.min(1, l[n])) * 32767; this.uit[this.i++] = Math.max(-1, Math.min(1, r[n])) * 32767;
      if (this.i === this.uit.length) { this.port.postMessage(this.uit.buffer, [this.uit.buffer]); this.nieuw(); }
    }
    return true;
  }
});
