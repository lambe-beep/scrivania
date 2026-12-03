"use strict";
// Ricerca nel testo dei libri scaricati sul telefono (EPUB e PDF).
// Indice locale in IndexedDB (kv "ft:<id>": testo dei capitoli/pagine); la ricerca scorre il testo in memoria.
const FTS = {
  V: 1, mem: new Map(), job: null,
  fold(s) {   // minuscolo e senza accenti, SENZA cambiare la lunghezza (gli offset restano validi sul testo originale)
    return s.replace(/[^\x00-\x7f]/g, ch => { const d = ch.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); return d.length === 1 ? d : (d.charAt(0) || ch); }).toLowerCase();
  },
  tick() { return new Promise(r => setTimeout(r, 0)); },

  // ---- estrazione (gli offset del testo EPUB coincidono con quelli del lettore: nodi di testo del capitolo, senza script/style)
  async epubChunks(buf) {
    const files = fflate.unzipSync(buf), lower = {}; for (const k of Object.keys(files)) lower[k.toLowerCase()] = k;
    const get = p => { p = dc(p); return files[p] || files[lower[p.toLowerCase()]]; };
    const xml = s => new DOMParser().parseFromString(s, "application/xml");
    const cont = xml(dec.decode(get("META-INF/container.xml")));
    const opfPath = cont.querySelector("rootfile").getAttribute("full-path");
    const opf = xml(dec.decode(get(opfPath))), base = dirOf(opfPath), man = {};
    for (const it of opf.getElementsByTagName("item")) man[it.getAttribute("id")] = it.getAttribute("href");
    const spine = []; for (const ir of opf.getElementsByTagName("itemref")) { const h = man[ir.getAttribute("idref")]; if (h) spine.push(posixJoin(base, dc(h.split("#")[0]))); }
    const out = [];
    for (let i = 0; i < spine.length; i++) {
      const f = get(spine[i]); if (!f) continue;
      const src = dec.decode(f);
      let d = new DOMParser().parseFromString(src, "application/xhtml+xml");
      if (d.getElementsByTagName("parsererror").length) d = new DOMParser().parseFromString(src, "text/html");
      const body = d.body || d.getElementsByTagName("body")[0]; if (!body) continue;
      const w = d.createTreeWalker(body, NodeFilter.SHOW_TEXT, null); let parts = [], n;
      while ((n = w.nextNode())) { const p = n.parentNode && n.parentNode.nodeName; if (p !== "SCRIPT" && p !== "STYLE" && p !== "NOSCRIPT") parts.push(n.data); }
      const x = parts.join(""); if (x.trim().length < 20) continue;
      const h = d.querySelector("h1,h2,h3");
      out.push({ n: i, t: h ? h.textContent.replace(/\s+/g, " ").trim().slice(0, 80) : "", x });
      if (i % 8 === 7) await this.tick();
    }
    return out;
  },
  async pdfChunks(buf) {
    const pdfjs = await import("./lib/pdf.min.mjs"); pdfjs.GlobalWorkerOptions.workerSrc = "lib/pdf.worker.min.mjs";
    const pdf = await pdfjs.getDocument({ data: buf }).promise, out = [];
    try {
      for (let p = 1; p <= Math.min(pdf.numPages, 2500); p++) {
        const pg = await pdf.getPage(p), tc = await pg.getTextContent(); pg.cleanup();
        const x = tc.items.map(i => i.str).join(" ").replace(/\s+/g, " ").trim();
        if (x.length >= 20) out.push({ n: p - 1, t: "pag. " + p, x });
      }
    } finally { pdf.destroy(); }
    return out;
  },

  // ---- indicizzazione dei libri scaricati (solo quelli nuovi o cambiati)
  update(onMsg) {
    if (this.job) { this.onMsg = onMsg || this.onMsg; return this.job; }
    this.onMsg = onMsg;
    return this.job = (async () => {
      try {
        const books = (await DB.all("books")).filter(b => b.fmt === "EPUB" || b.fmt === "PDF");
        const have = new Set(await DB.keys("files")), todo = [];
        for (const b of books) { if (!have.has(b.id)) continue; const e = await DB.get("kv", "ft:" + b.id); if (!e || e.v !== this.V || e.rev !== b.rev) todo.push(b); }
        for (const k of await DB.keys("kv")) if (typeof k === "string" && k.startsWith("ft:") && !have.has(k.slice(3))) { await DB.del("kv", k); this.mem.delete(k.slice(3)); }
        let i = 0;
        for (const b of todo) {
          i++; if (this.onMsg) this.onMsg(`Preparo l'indice: ${i}/${todo.length} - ${b.title}`);
          let ch = [], err = "";
          try {
            const blob = await DB.get("files", b.id), buf = new Uint8Array(await blob.arrayBuffer());
            ch = b.fmt === "EPUB" ? await this.epubChunks(buf) : await this.pdfChunks(buf);
          } catch (e) { err = String(e && e.message || e).slice(0, 120); console.error("indice", b.title, e); if (typeof logErr === "function") logErr("indice", e); }
          await DB.put("kv", "ft:" + b.id, { v: this.V, rev: b.rev, ch, err }); this.mem.delete(b.id);
          await this.tick();
        }
        return todo.length;
      } finally { this.job = null; }
    })();
  },
  async load(id) {
    let m = this.mem.get(id); if (m) return m;
    const e = await DB.get("kv", "ft:" + id); if (!e) return null;
    m = { ch: e.ch.map(c => ({ n: c.n, t: c.t, f: this.fold(c.x) })) }; this.mem.set(id, m); return m;
  },

  // ---- ricerca: parole (tutte), "frase esatta", prefisso*
  parse(q) {
    const L = "\\p{L}\\p{N}", res = [];
    for (const tk of q.match(/"[^"]+"|\S+/g) || []) {
      const quoted = tk.length > 2 && tk[0] === '"' && tk[tk.length - 1] === '"', pre = !quoted && tk.endsWith("*");
      const words = this.fold(tk.replace(/[^\p{L}\p{N}\s]/gu, " ")).split(/\s+/).filter(Boolean); if (!words.length) continue;
      const body = words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^" + L + "]+");
      res.push(new RegExp(`(?<![${L}])${body}${pre ? `[${L}]*` : `(?![${L}])`}`, "gu"));
    }
    return res;
  },
  async search(q, { or = false, only = null } = {}) {
    const res = this.parse(q); if (!res.length) return [];
    const out = [];
    for (const b of await DB.all("books")) {
      if ((b.fmt !== "EPUB" && b.fmt !== "PDF") || (only && b.id !== only)) continue;
      const m = await this.load(b.id); if (!m) continue;
      const hits = [];
      for (const c of m.ch) {
        let score = 0, first = -1, len = 0, ok = true;
        for (const re of res) {
          re.lastIndex = 0; let n = 0, mm, fi = -1, fl = 0;
          while (n < 25 && (mm = re.exec(c.f))) { if (!n) { fi = mm.index; fl = mm[0].length; } n++; if (!mm[0].length) re.lastIndex++; }
          if (!n) { if (!or) { ok = false; break; } } else { score += n; if (first < 0 || fi < first) { first = fi; len = fl; } }
        }
        if (ok && score > 0) hits.push({ n: c.n, t: c.t, score, s: first, l: len });
      }
      if (hits.length) { hits.sort((x, y) => y.score - x.score); out.push({ book: b, score: hits.slice(0, 3).reduce((a, h) => a + h.score, 0) + Math.min(hits.length, 20), hits: hits.slice(0, 3), total: hits.length }); }
      await this.tick();
    }
    out.sort((x, y) => y.score - x.score);
    return out.slice(0, 40);
  },
  async snippets(r) {   // aggiunge a ogni passaggio il brano di testo attorno alla parola
    const e = await DB.get("kv", "ft:" + r.book.id); if (!e) return;
    for (const h of r.hits) {
      const c = e.ch.find(c => c.n === h.n); if (!c) continue;
      const a = Math.max(0, h.s - 90), b = Math.min(c.x.length, h.s + h.l + 90), cl = s => esc(s.replace(/\s+/g, " "));
      h.sn = (a ? "…" : "") + cl(c.x.slice(a, h.s)) + "<mark>" + cl(c.x.slice(h.s, h.s + h.l)) + "</mark>" + cl(c.x.slice(h.s + h.l, b)) + (b < c.x.length ? "…" : "");
    }
  },

  // ---- interfaccia
  async go(id, n, s, l) {
    closeSheet(); const R = Reader.cur;
    if (R && R.book.id === id && R.jumpTo) { R.jumpTo(n, s, s + l); return; }
    const b = await DB.get("books", id); if (b) Reader.open(b, { ch: n, s, e: s + l });
  },
  ui(only) {
    sheet(only ? "Cerca nel libro" : "Cerca nel testo dei libri", `<div class="set"><input id="ftq" type="search" placeholder="parole, “frase esatta”, prefisso*" autocomplete="off" style="width:100%;box-sizing:border-box;padding:10px;font-size:16px">
      <label style="flex-direction:row;align-items:center;gap:8px;font-size:14px"><input type="checkbox" id="ftor"> Basta una parola</label>
      <div id="ftst" style="font-size:13px;opacity:.8;min-height:16px"></div></div><div id="ftres"></div>`, b => {
      const q = b.querySelector("#ftq"), st = b.querySelector("#ftst"), rs = b.querySelector("#ftres"); let seq = 0;
      const run = async () => {
        const text = q.value.trim(); if (!text) return; const my = ++seq; rs.innerHTML = ""; st.textContent = "Cerco…";
        try {
          await this.update(m => { if (my === seq) st.textContent = m; });
          const t0 = performance.now(), res = await this.search(text, { or: b.querySelector("#ftor").checked, only });
          for (const r of res) await this.snippets(r);
          if (my !== seq) return;
          st.textContent = res.length ? `${res.length} libri in ${((performance.now() - t0) / 1000).toFixed(1)} s` : "Nessun risultato nei libri scaricati sul telefono";
          rs.innerHTML = res.map(r => `<div class="ftb"><div class="row" style="font-weight:600">${esc(r.book.title)}<small>${r.total} passaggi</small></div>` + r.hits.map(h =>
            `<div class="row fth" data-id="${esc(r.book.id)}" data-n="${h.n}" data-s="${h.s}" data-l="${h.l}"><small>${esc(h.t || "cap. " + (h.n + 1))}</small><div class="sn">${h.sn || ""}</div></div>`).join("") + `</div>`).join("");
        } catch (e) { console.error(e); st.textContent = "Errore: " + e.message; }
      };
      q.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); q.blur(); run(); } };
      rs.onclick = e => { const r = e.target.closest(".fth"); if (r) this.go(r.dataset.id, +r.dataset.n, +r.dataset.s, +r.dataset.l); };
      this.update(m => { if (!q.value.trim()) st.textContent = m; }).then(n => { if (!q.value.trim() && n) st.textContent = "Indice pronto"; }).catch(() => { });
      setTimeout(() => q.focus(), 50);
    });
  },
};
