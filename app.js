"use strict";
const App = {
  books: [], covers: {}, adapter: null, busy: false,
  device() { let d = localStorage.getItem("device"); if (!d) { d = "tel-" + uid().slice(0, 4); localStorage.setItem("device", d); } return d; },
  getAdapter() {
    const t = localStorage.getItem("test_base");
    if (t) return new HttpAdapter(t);
    return new DriveAdapter(localStorage.getItem("client_id") || CFG.CLIENT_ID, localStorage.getItem("folder") || CFG.FOLDER_NAME);
  },
  // quando dal PC arriva una versione nuova, compare un avviso: un tocco e l'app si ricarica
  watchUpdates() {
    const sw = navigator.serviceWorker;
    let had = !!sw.controller;                       // alla prima installazione non avvisa
    sw.addEventListener("controllerchange", () => { if (had) this.updateBanner(); had = true; });
    sw.register("sw.js").then(reg => {
      document.addEventListener("visibilitychange", () => { if (!document.hidden) reg.update().catch(() => { }); });
    }).catch(() => { });
  },
  updateBanner() {
    if (document.getElementById("updBar")) return;
    const b = document.createElement("button"); b.id = "updBar"; b.textContent = "Nuova versione installata · tocca per ricaricare";
    b.style.cssText = "position:fixed;left:12px;right:12px;bottom:12px;z-index:99999;padding:13px;border:0;border-radius:10px;background:#e8890c;color:#fff;font-weight:bold;font-size:15px;box-shadow:0 3px 12px rgba(0,0,0,.4)";
    b.onclick = () => location.reload();
    document.body.appendChild(b);
  },
  async init() {
    await State.load(); Sync.paint();
    if ("serviceWorker" in navigator) this.watchUpdates();
    $("q").oninput = () => this.render();
    $("btnSync").onclick = () => this.sync(true);
    $("btnMenu").onclick = () => this.menu();
    $("btnFt").onclick = () => FTS.ui();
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
      this.lastSync = Date.now(); try { localStorage.setItem("lastok", new Date().toISOString()); } catch (e) { }
      msg(`Sincronizzato ${new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })} — ${r.books} libri, ${r.downloaded} scaricati, ${r.changes} aggiornamenti`);
      await this.render();
      FTS.update().catch(() => { });
    } catch (e) { console.error(e); logErr(bg ? "sync automatica" : "sync", e); msg((bg ? "Sincronizzazione automatica non riuscita: " : "Sincronizzazione non riuscita: ") + e.message); }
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
  async statusSheet() {
    const dt = s => { if (!s) return "mai"; const d = new Date(s); return isNaN(d) ? "?" : d.toLocaleString("it-IT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); };
    const mb = n => n >= 1048576 ? (n / 1048576).toFixed(n >= 104857600 ? 0 : 1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
    let tok = null; try { tok = JSON.parse(localStorage.getItem("gd_tok") || "null"); } catch (e) { }
    const sess = !localStorage.getItem("gd_ok") ? "non collegato a Google" : (tok && tok.e > Date.now() ? "attiva (rinnovo automatico)" : "da rinnovare al prossimo sync");
    let errs = []; try { errs = JSON.parse(localStorage.getItem("errlog") || "[]"); } catch (e) { }
    const rq = (await DB.get("kv", "audioreq")) || [], st = (await DB.get("kv", "audiost")) || { books: {} };
    const act = Object.values(st.books || {}).filter(x => x.state === "queued" || x.state === "running").length;
    let u = 0, q = 0; try { const e = await navigator.storage.estimate(); u = e.usage || 0; q = e.quota || 0; } catch (e) { }
    const n = (await DB.all("books")).length, last = localStorage.getItem("lastok");
    const age = last ? Math.floor((Date.now() - new Date(last)) / 86400000) : null;
    const h = `<div class="set"><div class="row">Versione app<small style="display:block">${APP_VER} · dispositivo ${esc(this.device())}</small></div>
      <div class="row">Ultima sincronizzazione riuscita<small style="display:block">${dt(last)}${age !== null && age >= 2 ? " ⚠️ " + age + " giorni fa" : ""}</small></div>
      <div class="row">Accesso a Google<small style="display:block">${sess}</small></div>
      <div class="row">Libri sul telefono<small style="display:block">${n} nel catalogo · app ${mb(u)}${q ? " su " + mb(q) : ""}</small></div>
      <div class="row">Audio<small style="display:block">${rq.length} richieste in attesa di invio · ${act} in coda/lavorazione sul minipc</small></div>
      <div class="row">Ultimi errori<small style="display:block">${errs.length ? errs.map(x => dt(x.t) + " · " + esc(x.w) + ": " + esc(x.m)).join("<br>") : "nessuno"}</small></div>
      <div class="btns"><button id="stRef">Aggiorna app</button><button id="stClr">Cancella errori</button></div>
      <p style="font-size:12px;opacity:.7">"Aggiorna app" scarica l'ultima versione dal sito e riavvia. Libri, note e audio scaricati restano.</p></div>`;
    sheet("Stato", h, b => {
      b.querySelector("#stClr").onclick = () => { localStorage.removeItem("errlog"); closeSheet(); this.statusSheet(); };
      b.querySelector("#stRef").onclick = async () => {
        try { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); for (const k of await caches.keys()) await caches.delete(k); } catch (e) { }
        location.reload();
      };
    });
  },
  menu() {
    const cid = localStorage.getItem("client_id") || CFG.CLIENT_ID, folder = localStorage.getItem("folder") || CFG.FOLDER_NAME;
    sheet("Impostazioni", `<div class="set"><label>Nome dispositivo<input id="mDev" type="text" value="${esc(this.device())}"></label>
      <label>Cartella su Drive<input id="mFol" type="text" value="${esc(folder)}"></label>
      <label>Sincronizzazione automatica mentre l'app è aperta<select id="mAuto">${[[0, "Mai (solo apertura e chiusura libro)"], [10, "Ogni 10 minuti"], [20, "Ogni 20 minuti"], [30, "Ogni 30 minuti"], [60, "Ogni ora"]].map(([v, l]) => `<option value="${v}" ${v === +(localStorage.getItem("autosync") ?? 30) ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label>Invio del punto mentre leggi<select id="mLive">${[[0, "Solo alla chiusura del libro"], [30, "Ogni 30 secondi"], [60, "Ogni minuto"], [120, "Ogni 2 minuti"], [300, "Ogni 5 minuti"]].map(([v, l]) => `<option value="${v}" ${v === Live.every() ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label>ID cliente Google<input id="mCid" type="text" value="${esc(cid)}" style="width:55%"></label>
      <div class="btns"><button id="mSave">Salva</button><button id="mOut">Scollega Google</button></div>
      <div class="btns"><button id="mSpace">Spazio sul telefono…</button><button id="mStat">Stato…</button></div>
      <p style="color:var(--mut);font-size:13px">I libri e le note sono salvati su questo dispositivo: puoi leggere anche offline. La sincronizzazione richiede la connessione.</p></div>`, b => {
      b.querySelector("#mSave").onclick = () => { localStorage.setItem("device", b.querySelector("#mDev").value.trim().replace(/[^\w-]/g, "") || this.device());
        localStorage.setItem("folder", b.querySelector("#mFol").value.trim()); localStorage.setItem("client_id", b.querySelector("#mCid").value.trim()); localStorage.setItem("autosync", b.querySelector("#mAuto").value); localStorage.setItem("livesec", b.querySelector("#mLive").value); closeSheet(); };
      b.querySelector("#mSpace").onclick = () => { closeSheet(); this.spaceSheet(); };
      b.querySelector("#mStat").onclick = () => { closeSheet(); this.statusSheet(); };
      b.querySelector("#mOut").onclick = () => { ["gd_ok","gd_tok","gd_user"].forEach(k => localStorage.removeItem(k)); closeSheet(); };
    });
  },
};
// ---------- sincronizzazione del punto di lettura mentre si legge
const Live = {
  last: 0, snooze: 0, checking: false,
  every() { return +(localStorage.getItem("livesec") ?? 60); },
  linked() { return !!(localStorage.getItem("gd_ok") || localStorage.getItem("test_base")); },
  online() { return navigator.onLine !== false && this.linked(); },
  expired() {
    if (localStorage.getItem("test_base")) return false;
    try { const j = JSON.parse(localStorage.getItem("gd_tok") || "null"); return !j || Date.now() >= j.e - 30000; } catch (e) { return true; }
  },
  async send(why) {
    if (!this.online() || !Sync.dirty()) return;
    if (this.expired()) return this.askLogin();
    this.last = Date.now();
    await Sync.push(why);
  },
  // si sta ascoltando (voce o audiolibro)?
  listening() { return !!((typeof TTS !== "undefined" && TTS.on && !TTS.paused) || (typeof Aud !== "undefined" && Aud.a && !Aud.a.paused)); },
  was: false,
  tick() {
    const s = this.every(); if (!s || !Reader.cur) return;
    const on = this.listening(), stopped = this.was && !on; this.was = on;
    // in secondo piano si invia solo mentre si ascolta, piu' un'ultima volta quando l'ascolto si ferma
    if (document.visibilityState !== "visible") {
      if (this.expired()) return;
      if (stopped) return this.send("ascolto fermato");
      if (!on) return;
    }
    if (Date.now() - this.last >= s * 1000) this.send("lettura");
  },
  bar(id, html) {
    let d = document.getElementById(id);
    if (!d) {
      d = document.createElement("div"); d.id = id;
      d.style.cssText = "position:fixed;left:12px;right:12px;top:64px;z-index:99998;padding:10px 12px;border-radius:10px;background:#e8890c;color:#fff;font-weight:bold;font-size:14px;box-shadow:0 3px 12px rgba(0,0,0,.4);display:flex;gap:8px;align-items:center";
      document.body.appendChild(d);
    }
    d.innerHTML = `<span style="flex:1">${html}</span><button class="ok" style="padding:8px 12px"></button><button class="no" style="padding:8px 12px">✕</button>`;
    return d;
  },
  drop(id) { const d = document.getElementById(id); if (d) d.remove(); },
  // l'accesso Google dura un'ora e si rinnova solo con un tocco: avvisa invece di fallire in silenzio
  askLogin() {
    if (Date.now() < this.snooze || document.getElementById("liveLogin")) return;
    const ad = App.getAdapter(); if (ad._gis) ad._gis().catch(() => { });   // caricato prima, cosi' la finestra Google si apre al tocco
    const d = this.bar("liveLogin", "Accesso Google scaduto: il punto non viene inviato");
    const ok = d.querySelector(".ok"); ok.textContent = "Rinnova";
    ok.onclick = async () => {
      try { await ad.ready(true); this.drop("liveLogin"); await this.send("accesso rinnovato"); if (Reader.cur) this.check(); }
      catch (e) { logErr("rinnovo accesso", e); }
    };
    d.querySelector(".no").onclick = () => { this.snooze = Date.now() + 15 * 60000; this.drop("liveLogin"); };
  },
  // un altro dispositivo e' andato avanti (o indietro) in questo libro dopo l'ultima lettura fatta qui?
  async check() {
    const R = Reader.cur; if (!R || this.checking || !this.online()) return;
    if (this.expired()) return this.askLogin();
    this.checking = true;
    try {
      const ad = App.getAdapter(); ad.noRefresh = true; await ad.ready(false);
      const mine = App.device() + ".json", id = R.book.id; let best = null;
      for (const f of await ad.list("state")) {
        if (!f.name.endsWith(".json") || f.name === mine) continue;
        const r = await ad.readJson("state", f.name), p = r && r.books && r.books[id];
        if (p && p.pos && (!best || p.upd > best.upd)) best = { ...p, dev: r.device };
      }
      const here = State.progress(id);
      if (!best || Reader.cur !== R || (here && (best.upd <= here.upd || Math.abs(best.pct - here.pct) < 0.3))) return;
      const d = this.bar("livePos", `Su ${esc(best.dev === "pc" ? "minipc" : best.dev || "altro dispositivo")} sei al ${(+best.pct).toFixed(0)}%`);
      const ok = d.querySelector(".ok"); ok.textContent = "Vai lì";
      ok.onclick = () => { this.drop("livePos"); if (Reader.cur !== R) return; R.hasMoved = true; Hist.goto(R, best, R.cp, "ritorno"); };
      d.querySelector(".no").onclick = () => this.drop("livePos");
    } catch (e) { console.warn("controllo posizione", e.message); }
    finally { this.checking = false; }
  },
};
(function () {
  const open = Reader.open, close = Reader.close;
  Reader.open = async function (book, hit) { Live.drop("livePos"); await open.call(this, book, hit); Live.last = Date.now(); if (this.cur && !hit) Live.check(); };
  Reader.close = function (silent) { Live.drop("livePos"); return close.call(this, silent); };
  setInterval(() => Live.tick(), 10000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && Reader.cur) Live.check(); });
  window.addEventListener("online", () => { if (Reader.cur) Live.send("rete tornata"); });
})();
App.init();
