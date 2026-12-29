// ---------- equalizzatore: agisce sulle voci di Edge e sugli audiolibri di questa app ----------
const EQ = {
  presets: { "Normale": [0, 0, 0, 0], "Voce chiara": [-4, 4, 2, 0], "Voce calda": [4, 0, -3, 0], "Sera": [-2, 0, -7, 0] },   // bassi, medi, alti, volume (dB)
  els: [], ctx: null, nodes: null,
  get() { try { const v = JSON.parse(localStorage.getItem("eq")); if (Array.isArray(v) && v.length === 4) return v.map(Number); } catch (e) { } return [0, 0, 0, 0]; },
  set(v) { localStorage.setItem("eq", JSON.stringify(v)); this.update(); },
  active() { return this.get().some(x => x !== 0); },
  attach(a) {
    if (this.els.some(x => x.a === a)) return;
    this.els.push({ a, on: false });
    a.addEventListener("play", () => this.update());
  },
  build() {
    const C = window.AudioContext || window.webkitAudioContext, c = this.ctx = new C({ latencyHint: "playback" });
    const f = (type, freq, q) => { const n = c.createBiquadFilter(); n.type = type; n.frequency.value = freq; if (q) n.Q.value = q; return n; };
    const low = f("lowshelf", 220), mid = f("peaking", 2000, 0.8), high = f("highshelf", 4500), gain = c.createGain(), lim = c.createDynamicsCompressor();
    lim.knee.value = 0; lim.attack.value = 0.003; lim.release.value = 0.2;     // evita distorsioni quando si alza il volume
    low.connect(mid); mid.connect(high); high.connect(gain); gain.connect(lim); lim.connect(c.destination);
    this.nodes = { low, mid, high, gain, lim };
    c.onstatechange = () => { if (c.state !== "running" && this.els.some(x => x.on && !x.a.paused)) c.resume().catch(() => { }); };
  },
  // finche' e' tutto a zero l'audio non passa di qui: si comporta come senza equalizzatore
  async update() {
    try {
      if (!this.ctx) { if (!this.active()) return; this.build(); }
      const [l, m, h, g] = this.get(), n = this.nodes;
      n.low.gain.value = l; n.mid.gain.value = m; n.high.gain.value = h; n.gain.gain.value = Math.pow(10, g / 20);
      const boost = Math.max(l, m, h, 0) + g > 0;
      n.lim.threshold.value = boost ? -3 : 0; n.lim.ratio.value = boost ? 20 : 1;
      if (this.ctx.state !== "running") await Promise.race([this.ctx.resume(), new Promise(r => setTimeout(r, 400))]);
      if (this.ctx.state !== "running") return;          // non collega l'audio a un motore fermo: resterebbe muto
      for (const x of this.els) if (!x.on) { this.ctx.createMediaElementSource(x.a).connect(n.low); x.on = true; }
    } catch (e) { console.warn("equalizzatore", e.message); }
  },
  open() {
    const names = ["Bassi", "Medi", "Alti", "Volume in più"];
    sheet("Equalizzatore", `<div style="display:flex;flex-direction:column;gap:12px;padding:4px 2px">
      <div style="display:flex;flex-wrap:wrap;gap:8px">${Object.keys(this.presets).map(p => `<button data-p="${p}">${p}</button>`).join("")}</div>
      ${names.map((t, i) => `<label style="display:flex;flex-direction:row;align-items:center;gap:10px"><span style="width:110px">${t}</span><input data-i="${i}" type="range" min="${i === 3 ? 0 : -10}" max="${i === 3 ? 9 : 10}" step="1" style="flex:1"><span data-v="${i}" style="width:48px;text-align:right"></span></label>`).join("")}
      <div style="font-size:12px;opacity:.7">Vale per le voci di Edge e per gli audiolibri, solo in questa app. Non agisce sulla voce di sistema del telefono.</div></div>`, box => {
      const paint = () => { const v = this.get(); box.querySelectorAll("input[data-i]").forEach(r => { r.value = v[r.dataset.i]; }); box.querySelectorAll("[data-v]").forEach(s => { const x = v[s.dataset.v]; s.textContent = (x > 0 ? "+" : "") + x + " dB"; }); };
      box.querySelectorAll("[data-p]").forEach(b => b.onclick = () => { this.set(this.presets[b.dataset.p].slice()); paint(); });
      box.querySelectorAll("input[data-i]").forEach(r => r.oninput = () => { const v = this.get(); v[r.dataset.i] = +r.value; this.set(v); paint(); });
      paint();
    });
  },
};
(function () {
  for (const id of ["ttsbar", "audbar"]) {
    const bar = document.getElementById(id); if (!bar) continue;
    const row = document.createElement("div"); row.className = "trow";
    const b = document.createElement("button"); b.textContent = "🎚 Equalizzatore"; b.className = "eqbtn"; b.onclick = () => EQ.open();
    row.appendChild(b); bar.appendChild(row);
  }
})();
