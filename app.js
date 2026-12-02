"use strict";
const App = {
  books: [], covers: {}, adapter: null, busy: false,
  device() { let d = localStorage.getItem("device"); if (!d) { d = "tel-" + uid().slice(0, 4); localStorage.setItem("device", d); } return d; },
  getAdapter() {
    const t = localStorage.getItem("test_base");
    if (t) return new HttpAdapter(t);
    return new DriveAdapter(localStorage.getItem("client_id") || CFG.CLIENT_ID, localStorage.getItem("folder") || CFG.FOLDER_NAME);
  },
  async init() {
    await State.load(); Sync.paint();
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => { });
    $("q").oninput = () => this.render();
    $("btnSync").onclick = () => this.sync(true);
    $("btnMenu").onclick = () => this.menu();
    await this.render();
    if (localStorage.getItem("gd_ok") || localStorage.getItem("test_base")) this.sync(false);
    // sincronizzazione periodica (impostabile): solo con l'app in primo piano, per non consumare batteria
    window.addEventListener("online", () => { if (Sync.dirty() && !this.busy && (localStorage.getItem("gd_ok") || localStorage.getItem("test_base"))) this.sync(false, true); });
    setInterval(() => {
      if (Sync.dirty() && document.visibilityState === "visible" && !this.busy && !Reader.cur) Sync.push("timer");
      const m = +(localStorage.getItem("autosync") ?? 30);
      if (!m || document.visibilityState !== "visible" || this.busy || !(localStorage.getItem("gd_ok") || localStorage.getItem("test_base"))) return;
      if (Date.now() - (this.lastSync || 0) >= m * 60000) this.sync(false, true);
    }, 60000);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && Sync.dirty() && !this.busy) Sync.push("app in primo piano");
      const m = +(localStorage.getItem("autosync") ?? 30);
      if (m && document.visibilityState === "visible" && !this.busy && Date.now() - (this.lastSync || 0) >= m * 60000 && (localStorage.getItem("gd_ok") || localStorage.getItem("test_base"))) this.sync(false, true);
    });
  },
  async render() {
    this.books = (await DB.all("books")).sort((a, b) => a.title.localeCompare(b.title, "it"));
    for (const u of Object.values(this.covers)) URL.revokeObjectURL(u); this.covers = {};
    const q = $("q").value.toLowerCase().split(/\s+/).filter(Boolean), g = $("grid"); g.innerHTML = "";
    let n = 0;
    await Aud.loadIdx();
    for (const b of this.books) {
      if (q.length && !q.every(w => (b.title + " " + b.author).toLowerCase().includes(w))) continue;
      n++; const c = document.createElement("div"); c.className = "card";
      const cov = await DB.get("covers", b.id), p = State.progress(b.id);
      const url = cov ? (this.covers[b.id] = URL.createObjectURL(cov)) : "";
      c.innerHTML = `<div class="cv" style="${url ? `background-image:url(${url})` : ""}">${url ? "" : esc(b.title)}</div><span class="fm">${b.fmt}</span>${Aud.has(b.id) ? '<span class="au">🎧</span>' : Aud.busy(b.id) ? '<span class="au">⏳</span>' : ""}`
        + `<div class="pg"><i style="width:${p ? Math.min(100, p.pct) : 0}%"></i></div><div class="tt">${esc(b.title)}</div>`;
      c.onclick = () => Reader.open(b); g.appendChild(c);
    }
    $("empty").hidden = this.books.length > 0;
  },
  async sync(interactive, bg) {
    if (this.busy) return; this.busy = true; $("btnSync").disabled = true;
    const msg = m => { $("syncmsg").textContent = m; };
    try {
      const ad = this.getAdapter(); if (bg) ad.noRefresh = true;
      const r = await runSync(ad, this.device(), msg, interactive);
      this.lastSync = Date.now();
      msg(`Sincronizzato ${new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })} — ${r.books} libri, ${r.downloaded} scaricati, ${r.changes} aggiornamenti`);
      await this.render();
    } catch (e) { console.error(e); msg((bg ? "Sincronizzazione automatica non riuscita: " : "Sincronizzazione non riuscita: ") + e.message); }
    this.busy = false; $("btnSync").disabled = false;
  },
  async spaceSheet() {
    const mb = n => n >= 1048576 ? (n / 1048576).toFixed(n >= 104857600 ? 0 : 1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
    const books = new Map((await DB.all("books")).map(b => [b.id, b])), bk = new Map(), au = {}; let totB = 0, totA = 0, totC = 0;
    for (const k of await DB.keys("files")) {
      const bl = await DB.get("files", k), sz = (bl && bl.size) || 0;
      if (typeof k === "string" && k.startsWith("aud:")) { const id = k.split(":")[1], a = au[id] = au[id] || { n: 0, size: 0 }; a.n++; a.size += sz; totA += sz; }
      else { bk.set(k, sz); totB += sz; }
    }
    try { for (const k of await DB.keys("covers")) { const c = await DB.get("covers", k); totC += (c && c.size) || 0; } } catch (e) { }
    let u = 0, q = 0; try { const e = await navigator.storage.estimate(); u = e.usage || 0; q = e.quota || 0; } catch (e) { }
    const rows = [...new Set([...bk.keys(), ...Object.keys(au)])].map(id => ({ id, t: (books.get(id) || {}).title || "(libro non più presente)", b: bk.get(id) || 0, a: au[id] || null }))
      .sort((x, y) => (y.b + (y.a ? y.a.size : 0)) - (x.b + (x.a ? x.a.size : 0)));
    const h = `<div class="set"><p style="margin:0 0 8px">Libri <b>${mb(totB)}</b> · Audio <b>${mb(totA)}</b> · Copertine <b>${mb(totC)}</b><br><span style="font-size:13px;opacity:.8">Totale usato dall'app: ${mb(u)}${q ? " su " + mb(q) + " disponibili" : ""}</span></p>`
      + (rows.map(r => `<div class="row" data-id="${esc(r.id)}" style="display:flex;align-items:center;gap:6px"><div style="flex:1;min-width:0">${esc(r.t)}<small style="display:block">${r.b ? "Libro " + mb(r.b) : "Libro non scaricato"}${r.a ? " · Audio " + r.a.n + " capitoli, " + mb(r.a.size) : ""}</small></div>${r.a ? '<button class="da" style="padding:8px 10px">Elimina audio</button>' : ""}</div>`).join("") || "<div class='row'>Nessun libro scaricato.</div>")
      + `<p style="font-size:12px;opacity:.7">L'audio eliminato resta su Drive e si può riscaricare. I libri e le note restano.</p></div>`;
    sheet("Spazio sul telefono", h, b => {
      b.onclick = async e => {
        const btn = e.target.closest(".da"); if (!btn) return; const row = btn.closest(".row"), id = row.dataset.id;
        if (!confirm("Eliminare dal telefono l'audio scaricato di questo libro?")) return;
        await Aud.dropAudio(id); closeSheet(); this.spaceSheet();
      };
    });
  },
  menu() {
    const cid = localStorage.getItem("client_id") || CFG.CLIENT_ID, folder = localStorage.getItem("folder") || CFG.FOLDER_NAME;
    sheet("Impostazioni", `<div class="set"><label>Nome dispositivo<input id="mDev" type="text" value="${esc(this.device())}"></label>
      <label>Cartella su Drive<input id="mFol" type="text" value="${esc(folder)}"></label>
      <label>Sincronizzazione automatica mentre l'app è aperta<select id="mAuto">${[[0, "Mai (solo apertura e chiusura libro)"], [10, "Ogni 10 minuti"], [20, "Ogni 20 minuti"], [30, "Ogni 30 minuti"], [60, "Ogni ora"]].map(([v, l]) => `<option value="${v}" ${v === +(localStorage.getItem("autosync") ?? 30) ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label>ID cliente Google<input id="mCid" type="text" value="${esc(cid)}" style="width:55%"></label>
      <div class="btns"><button id="mSave">Salva</button><button id="mOut">Scollega Google</button></div>
      <div class="btns"><button id="mSpace">Spazio sul telefono…</button></div>
      <p style="color:var(--mut);font-size:13px">I libri e le note sono salvati su questo dispositivo: puoi leggere anche offline. La sincronizzazione richiede la connessione.</p></div>`, b => {
      b.querySelector("#mSave").onclick = () => { localStorage.setItem("device", b.querySelector("#mDev").value.trim().replace(/[^\w-]/g, "") || this.device());
        localStorage.setItem("folder", b.querySelector("#mFol").value.trim()); localStorage.setItem("client_id", b.querySelector("#mCid").value.trim()); localStorage.setItem("autosync", b.querySelector("#mAuto").value); closeSheet(); };
      b.querySelector("#mSpace").onclick = () => { closeSheet(); this.spaceSheet(); };
      b.querySelector("#mOut").onclick = () => { ["gd_ok","gd_tok","gd_user"].forEach(k => localStorage.removeItem(k)); closeSheet(); };
    });
  },
};
App.init();
