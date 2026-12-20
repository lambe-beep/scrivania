"use strict";
// ===================================================================== libri cartacei
// Catalogo dei libri di carta: scansione ISBN con la fotocamera, inserimento a mano, Luogo + Posizione.
// Dati nel telefono: DB kv "fisici". Sincronizzazione: cartella Drive "fisici" (un file per dispositivo + pc.json scritto dal minipc).
const Fis = {
  S: null, hold: false, lastPh: null, stream: null, timer: null, ret: "list", editId: null, lastId: null, _pt: null,
  async load() {
    if (!this.S) { this.S = (await DB.get("kv", "fisici")) || { items: {}, luogo: "", pos: "", dirty: false }; if (!this.S.items) this.S.items = {}; }
    return this.S;
  },
  async save() { await DB.put("kv", "fisici", this.S); },
  list() { return Object.values(this.S.items).filter(x => !x.del); },
  async put(r) {
    r.upd = nowIso(); this.S.items[r.id] = r; this.S.dirty = true; await this.save();
    clearTimeout(this._pt); this._pt = setTimeout(() => this.push().catch(() => { }), 4000);
  },
  newRec(m) {
    return { id: uid(), isbn: m.isbn || "", titolo: m.titolo || "", autore: m.autore || "", editore: m.editore || "", anno: m.anno || "", cover: m.cover || "",
      luogo: this.S.luogo || "", posizione: this.S.pos || "", data: nowIso(), ver: !!m.ver, pend: !!m.pend, del: false, upd: nowIso() };
  },
  // ---------- ISBN
  isbnOk(c) {
    if (!/^97[89]\d{10}$/.test(c)) return false;
    let s = 0; for (let i = 0; i < 12; i++) s += (+c[i]) * (i % 2 ? 3 : 1);
    return (10 - s % 10) % 10 === +c[12];
  },
  // ---------- ricerca dati online (Google Books, poi Open Library)
  async _gj(url) { const r = await fetch(url); if (!r.ok) throw new Error("http " + r.status); return r.json(); },
  _gb(v) {
    const i = v.volumeInfo || {}, ids = i.industryIdentifiers || [], im = (i.imageLinks || {}).thumbnail || (i.imageLinks || {}).smallThumbnail || "";
    const isbn = (ids.find(x => x.type === "ISBN_13") || ids.find(x => x.type === "ISBN_10") || {}).identifier || "";
    return { titolo: [i.title, i.subtitle].filter(Boolean).join(": "), autore: (i.authors || []).join(", "), editore: i.publisher || "",
      anno: (i.publishedDate || "").slice(0, 4), cover: im.replace(/^http:/, "https:"), isbn };
  },
  _ol(d) {
    return { titolo: d.title || "", autore: (d.author_name || (d.authors || []).map(a => a.name) || []).join(", "), editore: ((d.publisher || d.publishers || [])[0] || {}).name || (d.publisher || [])[0] || "",
      anno: String(d.first_publish_year || (d.publish_date || "").slice(-4) || ""), cover: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : (d.cover && d.cover.medium) || "", isbn: (d.isbn || [])[0] || "" };
  },
  // null = non trovato; eccezione = rete non disponibile
  async lookup(isbn) {
    let netErr = null;
    try { const j = await this._gj(`https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}&maxResults=1`); if (j.items && j.items[0]) { const m = this._gb(j.items[0]); if (m.titolo) return { ...m, isbn }; } }
    catch (e) { netErr = e; }
    try { const j = await this._gj(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`); const d = j["ISBN:" + isbn]; if (d) { const m = this._ol(d); if (m.titolo) return { ...m, isbn }; } netErr = null; }
    catch (e) { netErr = netErr || e; }
    if (netErr) throw netErr; return null;
  },
  async suggest(q) {
    let out = [];
    try { const j = await this._gj(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=8&printType=books`); out = (j.items || []).map(v => this._gb(v)).filter(m => m.titolo); } catch (e) { }
    if (!out.length) { try { const j = await this._gj(`https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=8&fields=title,author_name,first_publish_year,publisher,isbn,cover_i`); out = (j.docs || []).map(d => this._ol(d)).filter(m => m.titolo); } catch (e) { } }
    return out;
  },
  // ---------- sincronizzazione
  // carica su Drive le foto delle copertine non ancora inviate (una per file, in "fotocop"); poi le toglie dal telefono
  async upPhotos(ad) {
    for (const r of Object.values(this.S.items)) {
      if (!r.fid || r.del) continue;
      const k = "fisfoto:" + r.fid, jpg = await DB.get("kv", k); if (!jpg) continue;
      await ad.writeJson("fotocop", r.fid + ".json", { id: r.id, fid: r.fid, jpg }); await DB.del("kv", k);
    }
  },
  async push() {
    await this.load(); if (!this.S.dirty || navigator.onLine === false) return false;
    const ad = App.getAdapter(); ad.noRefresh = true;
    try { await ad.ready(false); await this.upPhotos(ad); await ad.writeJson("fisici", App.device() + ".json", { device: App.device(), updated: nowIso(), items: Object.values(this.S.items) }); this.S.dirty = false; await this.save(); return true; }
    catch (e) { return false; }
  },
  async sync(adapter, device, onMsg) {
    await this.load(); let ch = 0;
    for (const f of await adapter.list("fisici")) {
      if (!f.name.endsWith(".json") || f.name === device + ".json") continue;
      const r = await adapter.readJson("fisici", f.name);
      for (const x of (r && r.items) || []) { const c = this.S.items[x.id]; if (!c || (c.upd || "") < (x.upd || "")) { this.S.items[x.id] = x; ch++; } }
    }
    for (const r of Object.values(this.S.items)) {          // completa i dati dei libri salvati senza rete
      if (!r.pend || r.del || !r.isbn) continue;
      try { const m = await this.lookup(r.isbn); r.pend = false; if (m) { Object.assign(r, { titolo: m.titolo, autore: m.autore, editore: m.editore, anno: m.anno, cover: m.cover }); r.ver = false; } r.upd = nowIso(); this.S.dirty = true; ch++; }
      catch (e) { break; }
    }
    try { await this.upPhotos(adapter); } catch (e) { }
    if (this.S.dirty || ch) await adapter.writeJson("fisici", device + ".json", { device, updated: nowIso(), items: Object.values(this.S.items) });
    this.S.dirty = false; await this.save();
    if (this.root && !this.root.hidden) this.renderList();
    return ch;
  },
  // ---------- interfaccia
  css() {
    if (document.getElementById("fisCss")) return;
    const s = document.createElement("style"); s.id = "fisCss";
    s.textContent = `#fis{position:fixed;inset:0;z-index:30;background:var(--bg);display:flex;flex-direction:column}
#fis .pos{display:flex;gap:8px;padding:8px 10px;background:#1b202c}#fis .pos label{flex:1;font-size:12px;color:var(--mut);display:flex;flex-direction:column;gap:2px}
#fis input,#fis select{background:var(--card);color:var(--fg);border:1px solid var(--bd);border-radius:10px;padding:9px;font-size:16px;min-width:0;width:100%}
#fis .act{display:flex;gap:8px;padding:8px 10px}#fis .act button{flex:1}
#fis .pane{flex:1;overflow:auto;padding:0 10px 30px;-webkit-overflow-scrolling:touch}
#fis video{width:100%;max-height:48vh;background:#000;border-radius:12px;object-fit:cover}
#fis .fmsg{padding:8px 4px;font-size:14px;color:var(--mut);min-height:22px}
#fis .fr{display:flex;gap:10px;align-items:center;padding:9px 4px;border-bottom:1px solid var(--bd)}
#fis .fr img,#fis .fr .nc{width:38px;height:56px;object-fit:cover;border-radius:4px;background:#111;flex:0 0 auto}
#fis .fr .tx{flex:1;min-width:0;font-size:15px}#fis .fr small{display:block;color:var(--mut);font-size:12px;margin-top:2px}
#fis .bd.ph{background:#7a3d00;color:#ffd0a0}#fis .bd{display:inline-block;background:#6b4e00;color:#ffd666;border-radius:6px;font-size:11px;padding:0 5px;margin-left:6px}
#fis .frm label{display:block;font-size:12px;color:var(--mut);margin-top:8px}
#fis .btns{display:flex;gap:8px;margin-top:12px}#fis .btns button{flex:1}
#fis .card2{background:var(--card);border:1px solid var(--bd);border-radius:12px;padding:10px;margin:8px 0}`;
    document.head.appendChild(s);
  },
  build() {
    if (this.root) return; this.css();
    const d = this.root = document.createElement("section"); d.id = "fis"; d.hidden = true;
    d.innerHTML = `<header class="bar"><button id="fBack">‹</button><h1 id="fTit" style="flex:1">Libri cartacei</h1></header>
<div class="pos"><label>Luogo<input id="fLuogo" list="fLuoghi" placeholder="es. casa, studio" autocomplete="off"></label><label>Posizione<input id="fPos" list="fPosiz" placeholder="es. scaffale 2, ripiano 3" autocomplete="off"></label></div>
<datalist id="fLuoghi"></datalist><datalist id="fPosiz"></datalist>
<div class="act"><button id="fScan">📷 Scansiona</button><button id="fFoto">📸 Copertina</button><button id="fMan">✍ A mano</button><button id="fLst">📚 Elenco</button></div><input type="file" id="fFile" accept="image/*" capture="environment" hidden>
<div class="pane" id="fScanP" hidden><video id="fVid" playsinline muted></video><canvas id="fCv" hidden></canvas><div class="fmsg" id="fMsg"></div><div id="fCard"></div><div id="fLast"></div></div>
<div class="pane" id="fFormP" hidden></div>
<div class="pane" id="fListP"><input id="fQ" type="search" placeholder="Cerca titolo, autore, ISBN, luogo…" style="margin:6px 0"><div class="fmsg" id="fCnt"></div><div id="fRows"></div></div>`;
    document.body.appendChild(d);
    const $f = i => d.querySelector("#" + i);
    $f("fBack").onclick = () => this.close();
    $f("fLuogo").oninput = async () => { this.S.luogo = $f("fLuogo").value.trim(); await this.save(); this.lists(); };
    $f("fPos").oninput = async () => { this.S.pos = $f("fPos").value.trim(); await this.save(); };
    $f("fScan").onclick = () => this.showScan(); $f("fFoto").onclick = () => $f("fFile").click(); $f("fFile").onchange = e => this.onPhoto(e); $f("fMan").onclick = () => this.showForm(null, "list"); $f("fLst").onclick = () => this.showList();
    $f("fQ").oninput = () => this.renderList();
  },
  lists() {
    const L = new Map(), P = new Map(), cur = this.S.luogo;
    for (const x of this.list().sort((a, b) => (b.upd || "").localeCompare(a.upd || ""))) { if (x.luogo) L.set(x.luogo, 1); if (x.posizione && (!cur || x.luogo === cur)) P.set(x.posizione, 1); }
    this.root.querySelector("#fLuoghi").innerHTML = [...L.keys()].map(v => `<option value="${esc(v)}">`).join("");
    this.root.querySelector("#fPosiz").innerHTML = [...P.keys()].map(v => `<option value="${esc(v)}">`).join("");
  },
  async open() {
    await this.load(); this.build(); this.root.hidden = false;
    this.root.querySelector("#fLuogo").value = this.S.luogo || ""; this.root.querySelector("#fPos").value = this.S.pos || "";
    this.lists(); this.showList();
  },
  close() { this.stopCam(); this.root.hidden = true; this.push().catch(() => { }); },
  pane(n) { for (const p of ["fScanP", "fFormP", "fListP"]) this.root.querySelector("#" + p).hidden = p !== n; if (n !== "fScanP") this.stopCam(); },
  showList() { this.pane("fListP"); this.renderList(); },
  renderList() {
    const q = this.root.querySelector("#fQ").value.toLowerCase().split(/\s+/).filter(Boolean), all = this.list();
    const rows = all.filter(x => { const h = [x.titolo, x.autore, x.isbn, x.luogo, x.posizione, x.editore].join(" ").toLowerCase(); return q.every(w => h.includes(w)); })
      .sort((a, b) => (a.titolo || "").localeCompare(b.titolo || "", "it"));
    const att = all.filter(x => x.ric == 1).length;
    this.root.querySelector("#fCnt").textContent = `${rows.length} di ${all.length} libri` + (att ? ` · 📸 ${att} copertine in attesa di riconoscimento sul PC` : "");
    const box = this.root.querySelector("#fRows"); box.innerHTML = "";
    for (const x of rows.slice(0, 300)) {
      const r = document.createElement("div"); r.className = "fr";
      r.innerHTML = `${x.cover ? `<img src="${esc(x.cover)}" loading="lazy" alt="">` : '<div class="nc"></div>'}<div class="tx">${esc(x.titolo || (x.ric == 1 ? "(copertina in attesa del PC)" : x.ric == 2 ? "(copertina non letta: scrivi il titolo)" : "(senza titolo)"))}${x.ric == 1 ? '<span class="bd ph">📸 in attesa</span>' : x.ver ? '<span class="bd">da verificare</span>' : ""}<small>${esc(x.autore)}</small><small>📍 ${esc([x.luogo, x.posizione].filter(Boolean).join(" › ") || "posizione non indicata")}</small></div>`;
      r.onclick = () => this.showForm(x.id, "list"); box.appendChild(r);
    }
    if (rows.length > 300) box.insertAdjacentHTML("beforeend", `<div class="fmsg">Altri ${rows.length - 300}: restringi la ricerca.</div>`);
  },
  // ---------- modulo (nuovo / modifica) con suggerimenti
  showForm(id, ret, pre) {
    this.editId = id; this.ret = ret || "list"; this.pane("fFormP");
    const x = id ? this.S.items[id] : { ...(pre || {}), luogo: this.S.luogo, posizione: this.S.pos };
    const p = this.root.querySelector("#fFormP");
    p.innerHTML = `<div class="frm"><label>Titolo<input id="mT" value="${esc(x.titolo || "")}" autocomplete="off"></label><div id="mSug"></div>
      <label>Autore<input id="mA" value="${esc(x.autore || "")}"></label><label>Editore<input id="mE" value="${esc(x.editore || "")}"></label>
      <label>Anno<input id="mY" inputmode="numeric" value="${esc(x.anno || "")}"></label><label>ISBN<input id="mI" inputmode="numeric" value="${esc(x.isbn || "")}"></label>
      <label>Luogo<input id="mL" list="fLuoghi" value="${esc(x.luogo || "")}"></label><label>Posizione<input id="mP" list="fPosiz" value="${esc(x.posizione || "")}"></label>
      <div class="btns"><button id="mOk">Salva</button><button id="mNo">Annulla</button>${id ? '<button id="mDel">Elimina</button>' : ""}</div></div>`;
    const g = i => p.querySelector("#" + i); let cover = x.cover || "", picked = !!id && !x.ver, tm;
    g("mT").oninput = () => { picked = false; clearTimeout(tm); const q = g("mT").value.trim(); if (q.length < 3) { g("mSug").innerHTML = ""; return; }
      tm = setTimeout(async () => { const L = await this.suggest(q + (g("mA").value ? " " + g("mA").value : "")); if (g("mT").value.trim() !== q) return;
        const s = g("mSug"); s.innerHTML = L.length ? "" : '<div class="fmsg">Nessun suggerimento (puoi salvare comunque).</div>';
        for (const m of L) { const r = document.createElement("div"); r.className = "fr"; r.innerHTML = `${m.cover ? `<img src="${esc(m.cover)}" alt="">` : '<div class="nc"></div>'}<div class="tx">${esc(m.titolo)}<small>${esc(m.autore)} ${esc(m.editore)} ${esc(m.anno)}</small></div>`;
          r.onclick = () => { g("mT").value = m.titolo; g("mA").value = m.autore; g("mE").value = m.editore; g("mY").value = m.anno; if (m.isbn) g("mI").value = m.isbn; cover = m.cover; picked = true; s.innerHTML = ""; }; s.appendChild(r); } }, 450); };
    g("mNo").onclick = () => this.afterForm();
    if (id) g("mDel").onclick = async () => { if (!confirm("Eliminare questo libro dal catalogo?")) return; const r = this.S.items[id]; r.del = true; await this.put(r); this.lists(); this.afterForm(); };
    g("mOk").onclick = async () => {
      const t = g("mT").value.trim(); if (!t && !g("mI").value.trim()) { g("mT").focus(); return; }
      if (!id) {                                                   // libro nuovo: avvisa se esiste gia'
        const dup = this.findDup(t, g("mA").value, g("mI").value);
        if (dup && !confirm(`Già in catalogo: «${dup.titolo}»${dup.autore ? " di " + dup.autore : ""}\n📍 ${[dup.luogo, dup.posizione].filter(Boolean).join(" › ") || "posizione non indicata"}\n\nAggiungere un'altra copia?`)) return;
      }
      const r = id ? this.S.items[id] : this.newRec({});
      Object.assign(r, { titolo: t, autore: g("mA").value.trim(), editore: g("mE").value.trim(), anno: g("mY").value.trim(), isbn: g("mI").value.replace(/[^\dXx]/g, ""), cover,
        luogo: g("mL").value.trim(), posizione: g("mP").value.trim(), ver: !picked });
      if (t) r.ric = 0;
      if (!id) { this.S.luogo = r.luogo; this.S.pos = r.posizione; this.root.querySelector("#fLuogo").value = r.luogo; this.root.querySelector("#fPos").value = r.posizione; }
      await this.put(r); this.lists(); this.afterForm(true);
    };
    if (!id && !x.titolo) g("mT").focus();
  },
  // stesso ISBN, oppure stesso titolo (e autore, se indicati in entrambi)
  findDup(t, a, isbn) {
    const nz = s => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const au = s => nz(s).split(" ").filter(w => w.length > 1).sort().join(" ");
    const di = (isbn || "").replace(/[^\dXx]/g, ""), nt = nz(t), na = au(a);
    return this.list().find(x => (di.length >= 10 && (x.isbn || "").replace(/[^\dXx]/g, "") === di) ||
      (nt && nz(x.titolo) === nt && (!na || !au(x.autore) || au(x.autore) === na))) || null;
  },
  afterForm(saved) {
    if (this.ret === "scan") { this.showScan(); if (saved) this.msg("✓ Salvato"); } else this.showList();
  },
  // ---------- foto della copertina (il PC la legge con Ollama)
  async shrink(file, max = 1024) {
    let bm; try { bm = await createImageBitmap(file, { imageOrientation: "from-image" }); }
    catch (e) { bm = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = URL.createObjectURL(file); }); }
    const w0 = bm.width || bm.naturalWidth, h0 = bm.height || bm.naturalHeight, k = Math.min(1, max / Math.max(w0, h0));
    const cv = document.createElement("canvas"); cv.width = Math.round(w0 * k); cv.height = Math.round(h0 * k);
    cv.getContext("2d").drawImage(bm, 0, 0, cv.width, cv.height); if (bm.close) bm.close();
    return cv.toDataURL("image/jpeg", 0.85).split(",")[1];
  },
  async onPhoto(e) {
    const f = e.target.files && e.target.files[0]; e.target.value = ""; if (!f) return;
    this.pane("fListP"); const cnt = this.root.querySelector("#fCnt"); cnt.textContent = "Salvo la foto…";
    try {
      const jpg = await this.shrink(f), r = this.newRec({ ver: true }); r.ric = 1; r.fid = r.id;
      await DB.put("kv", "fisfoto:" + r.fid, jpg); await this.put(r); this.lists();
      this.renderList(); cnt.textContent = "✓ Foto salvata: il PC la riconoscerà. " + cnt.textContent;
    } catch (er) { cnt.textContent = "Foto non riuscita (" + (er.message || er) + ")."; }
  },
  // ---------- scansione
  msg(t) { const m = this.root.querySelector("#fMsg"); if (m) m.textContent = t; },
  stopCam() { clearInterval(this.timer); this.timer = null; if (this.stream) { this.stream.getTracks().forEach(t => t.stop()); this.stream = null; } },
  async showScan() {
    this.pane("fScanP"); this.hold = false; this.root.querySelector("#fCard").innerHTML = ""; this.paintLast();
    const v = this.root.querySelector("#fVid"); this.msg("Avvio la fotocamera…");
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false });
      v.srcObject = this.stream; await v.play();
    } catch (e) { this.msg("Fotocamera non disponibile (" + (e.name || e.message) + "). Usa «A mano»."); return; }
    let det = null;
    if ("BarcodeDetector" in window) { try { const f = await BarcodeDetector.getSupportedFormats(); if (f.includes("ean_13")) det = new BarcodeDetector({ formats: ["ean_13"] }); } catch (e) { } }
    if (!det) { try { await this.loadZx(); } catch (e) { this.msg("Lettore di codici non disponibile. Usa «A mano»."); return; } }
    this.msg("Inquadra il codice a barre sul retro del libro."); const cv = this.root.querySelector("#fCv"); let busy = false;
    this.timer = setInterval(async () => {
      if (busy || this.hold || !v.videoWidth) return; busy = true;
      try {
        let code = null;
        if (det) { const r = await det.detect(v); if (r.length) code = r[0].rawValue; }
        else code = this.decodeZx(v, cv);
        if (code) await this.onCode(code);
      } catch (e) { } busy = false;
    }, 220);
  },
  loadZx() {
    if (window.ZXing) return Promise.resolve();
    return new Promise((res, rej) => { const s = document.createElement("script"); s.src = "lib/zxing.min.js"; s.onload = res; s.onerror = () => rej(new Error("zxing")); document.head.appendChild(s); });
  },
  decodeZx(v, cv) {
    const Z = window.ZXing, w = Math.min(v.videoWidth, 960), h = Math.round(v.videoHeight * w / v.videoWidth); cv.width = w; cv.height = h;
    cv.getContext("2d", { willReadFrequently: true }).drawImage(v, 0, 0, w, h);
    if (!this._rd) { const hs = new Map(); hs.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13]); hs.set(Z.DecodeHintType.TRY_HARDER, true); this._rd = new Z.MultiFormatReader(); this._rd.setHints(hs); }
    try { return this._rd.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(cv)))).getText(); } catch (e) { return null; }
  },
  async onCode(c) {
    if (!this.isbnOk(c)) { if (c !== this._bad) { this._bad = c; this.msg("Questo non è un ISBN (" + c + "): cerca il codice che inizia con 978 o 979."); } return; }
    if (c === this.lastCode && Date.now() - this.lastT < 4000) return;
    this.lastCode = c; this.lastT = Date.now(); this.hold = true; try { navigator.vibrate && navigator.vibrate(60); } catch (e) { }
    const dup = this.list().filter(x => x.isbn === c);
    if (dup.length) {
      const d = dup[0], box = this.root.querySelector("#fCard");
      box.innerHTML = `<div class="card2">Già in catalogo: <b>${esc(d.titolo)}</b><br><small>📍 ${esc([d.luogo, d.posizione].filter(Boolean).join(" › ") || "posizione non indicata")}</small><div class="btns"><button id="dCopy">Aggiungi un'altra copia</button><button id="dSkip">Salta</button></div></div>`;
      box.querySelector("#dCopy").onclick = () => { box.innerHTML = ""; this.addByIsbn(c); }; box.querySelector("#dSkip").onclick = () => { box.innerHTML = ""; this.hold = false; this.msg("Inquadra il prossimo."); };
      return;
    }
    await this.addByIsbn(c);
  },
  async addByIsbn(c) {
    this.hold = true; this.msg("Cerco " + c + "…"); let m = null, net = false;
    try { m = await this.lookup(c); } catch (e) { net = true; }
    if (m) { const r = this.newRec(m); await this.put(r); this.lastId = r.id; this.lists(); this.msg("✓ " + r.titolo); this.paintLast(); this.hold = false; return; }
    if (net) { const r = this.newRec({ isbn: c, titolo: "ISBN " + c, ver: true, pend: true }); await this.put(r); this.lastId = r.id; this.msg("Senza rete: salvato l'ISBN, i dati si completano alla prossima sincronizzazione."); this.paintLast(); this.hold = false; return; }
    this.msg("ISBN " + c + " non trovato online: scrivi il titolo."); this.showForm(null, "scan", { isbn: c });
  },
  paintLast() {
    const b = this.root.querySelector("#fLast"), x = this.lastId && this.S.items[this.lastId]; b.innerHTML = "";
    if (!x || x.del) return;
    b.innerHTML = `<div class="fr">${x.cover ? `<img src="${esc(x.cover)}" alt="">` : '<div class="nc"></div>'}<div class="tx">Ultimo: ${esc(x.titolo)}<small>📍 ${esc([x.luogo, x.posizione].filter(Boolean).join(" › ") || "—")}</small></div><button id="lUndo">Annulla</button></div>`;
    b.querySelector("#lUndo").onclick = async () => { x.del = true; await this.put(x); this.lastId = null; this.lists(); this.paintLast(); this.msg("Annullato."); };
  },
};
(() => { const b = document.getElementById("btnFis"); if (b) b.onclick = () => Fis.open(); })();
