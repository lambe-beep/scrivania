"use strict";
const COLORS = { yellow: "#ffe066", green: "#a8e6a1", blue: "#9fd3ff", pink: "#ffb3d1", violet: "#d2b4f5" };
const MIME = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", css: "text/css",
  ttf: "font/ttf", otf: "font/otf", woff: "font/woff", woff2: "font/woff2", mp3: "audio/mpeg", mp4: "video/mp4" };
const IMG = /\.(jpe?g|png|gif|webp|bmp|avif)$/i;
const natkey = s => s.toLowerCase().split(/(\d+)/).map(x => (/^\d+$/.test(x) ? x.padStart(12, "0") : x)).join("");
const dec = new TextDecoder("utf-8");
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function posixJoin(base, rel) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(rel)) return rel;
  const parts = (rel.startsWith("/") ? rel : base + "/" + rel).split("/"), out = [];
  for (const p of parts) { if (!p || p === ".") continue; if (p === "..") out.pop(); else out.push(p); }
  return out.join("/");
}
const dirOf = p => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const dc = s => { try { return decodeURIComponent(s); } catch (e) { return s; } };

function ttsChunks(text, start = 0, maxLen = 400, minLen = 80) {
  const re = /.+?(?:[.!?…]+["»”’)\]]*(?=\s|$)|\n+|$)/gys, out = []; re.lastIndex = start;
  let bs = null, be = null, m;
  while ((m = re.exec(text)) && m[0].length) {
    const s = m.index, e = s + m[0].length; if (!text.slice(s, e).trim()) continue;
    if (bs === null) { bs = s; be = e; } else be = e;
    if (be - bs >= minLen) { out.push([bs, be]); bs = null; }
    if (re.lastIndex >= text.length) break;
  }
  if (bs !== null) out.push([bs, be]);
  const res = [];
  for (let [s, e] of out) {
    while (e - s > maxLen * 1.5) { let cut = text.lastIndexOf(" ", s + maxLen); if (cut <= s) cut = s + maxLen; res.push([s, cut]); s = cut; }
    res.push([s, e]);
  }
  return res;
}

const Prefs = {
  d: Object.assign({ theme: "Chiaro", fs: 110, zoom: 100, czoom: 100, cbzcont: true, voice: "", rate: 1, pitch: 1, vlang: "it",
    wake: false, follow: true, font: "", lh: 1.5, margin: 0.6, indent: 0, ls: 0, ws: 0, width: 48, book: false, align: "" }, JSON.parse(localStorage.getItem("prefs") || "{}")),
  pc: null,        // impostazioni del minipc (settings.json), aggiornate a ogni sincronizzazione
  set(k, v) { this.d[k] = v; localStorage.setItem("prefs", JSON.stringify(this.d)); },
};
try { Prefs.pc = JSON.parse(localStorage.getItem("pcsettings") || "null"); } catch (e) { }
const THEMES = {
  Chiaro: "html,body{background:#fff!important;color:#111!important}",
  Scuro: "html,body{background:#1e1e1e!important;color:#d4d4d4!important}body *{background-color:transparent!important;color:inherit!important}a,a *{color:#6cb6ff!important}img{opacity:.9}",
  Seppia: "html,body{background:#f4ecd8!important;color:#5b4636!important}body *{background-color:transparent!important;color:inherit!important}a,a *{color:#8a5a2b!important}",
  Nero: "html,body{background:#000!important;color:#c8c8c8!important}body *{background-color:transparent!important;color:inherit!important}a,a *{color:#6cb6ff!important}img{opacity:.85}",
};
const THEME_BG = { Chiaro: "#fff", Scuro: "#1e1e1e", Seppia: "#f4ecd8", Nero: "#000" };
// caratteri incorporati nell'app (funzionano anche offline) + caratteri di sistema
const FONTS = [
  { id: "", label: "Come il libro" },
  { id: "Literata", label: "Literata (serif per lettura)", file: "literata" }, { id: "Merriweather", label: "Merriweather (serif)", file: "merriweather" },
  { id: "Lora", label: "Lora (serif)", file: "lora" }, { id: "Source Serif 4", label: "Source Serif", file: "source-serif-4" },
  { id: "Crimson Pro", label: "Crimson Pro (serif classico)", file: "crimson-pro" },
  { id: "Atkinson Hyperlegible", label: "Atkinson (alta leggibilità)", file: "atkinson-hyperlegible" },
  { id: "Open Sans", label: "Open Sans (sans)", file: "open-sans" }, { id: "OpenDyslexic", label: "OpenDyslexic (dislessia)", file: "opendyslexic" },
  { id: "Georgia,'Noto Serif',serif", label: "Serif di sistema (Georgia)", sys: true },
  { id: "'Segoe UI',Roboto,'Noto Sans',Arial,sans-serif", label: "Sans di sistema", sys: true },
  { id: "'Courier New',monospace", label: "Monospazio", sys: true },
];
function fontFaceCss() {
  const base = new URL("lib/fonts/", location.href).href; let c = "";
  for (const f of FONTS) if (f.file) for (const w of [400, 700]) for (const s of ["normal", "italic"])
    c += `@font-face{font-family:'${f.id}';font-weight:${w};font-style:${s};font-display:swap;src:url(${base}${f.file}-latin-${w}-${s}.woff2) format('woff2')}`;
  return c;
}
// traduce il carattere scelto sul minipc (es. "Georgia", "Segoe UI") in un carattere disponibile sul telefono
function mapFont(fam) {
  if (!fam) return "";
  const n = fam.toLowerCase(), hit = FONTS.find(f => f.file && (n === f.id.toLowerCase() || n.startsWith(f.id.toLowerCase())));
  if (hit) return `'${hit.id}',serif`;
  if (/mono|courier|consolas|lucida console/.test(n)) return "'Courier New',monospace";
  if (/georgia|times|garamond|palatino|book|cambria|serif|minion|baskerville|caslon|constantia|charter/.test(n) && !/sans/.test(n)) return "Georgia,'Noto Serif',serif";
  return "'Segoe UI',Roboto,'Noto Sans',Arial,sans-serif";
}
// impostazioni effettive: se "segui il minipc" e disponibili, tema/carattere/impaginazione sono quelli del minipc
function eff() {
  const d = Prefs.d, pc = Prefs.pc;
  const e = { theme: d.theme, font: d.font, lh: d.lh, margin: d.margin, indent: d.indent, ls: d.ls, ws: d.ws, width: d.width, book: d.book,
    fs: d.fs, align: d.align, following: false };
  if (d.follow && pc) {
    const L = pc.layout || {};
    Object.assign(e, { theme: THEMES[pc.theme] ? pc.theme : "Chiaro", font: mapFont(pc.font), following: true });
    if (L.lh !== undefined) Object.assign(e, { lh: L.lh, margin: L.margin, indent: L.indent, ls: L.ls, ws: L.ws, width: L.width, book: !!L.book });
  }
  return e;
}
function epubCss(e) {
  let c = fontFaceCss() + THEMES[e.theme] || "";
  c += `body{font-size:${e.fs}%!important;margin:0 auto!important;padding:14px 16px 60px!important;max-width:${e.width}em;overflow-wrap:break-word}`;
  c += "img,svg,video{max-width:100%!important;height:auto}";
  if (e.font) c += `body,body *{font-family:${e.font}!important}`;
  if (!e.book) c += `body p{margin-top:0!important;margin-bottom:${e.margin}em!important;text-indent:${e.indent}em!important}`
    + `body,body *{line-height:${e.lh}!important;word-spacing:${e.ws}px!important;letter-spacing:${e.ls}px!important}`;
  if (e.align) c += `body p,body li{text-align:${e.align}!important;${e.align === "justify" ? "hyphens:auto;-webkit-hyphens:auto" : ""}}`;
  return c;
}

function sheet(title, html, onReady) {
  $("sheetTitle").textContent = title; $("sheetBody").innerHTML = html; $("sheet").hidden = false;
  if (onReady) onReady($("sheetBody"));
}
function closeSheet() { $("sheet").hidden = true; }
$("sheetX").onclick = closeSheet; $("sheet").onclick = e => { if (e.target.id === "sheet") closeSheet(); };

// ===================================================================== lettore
const Reader = {
  cur: null,
  async open(book, hit) {
    const blob = await DB.get("files", book.id);
    if (!blob) { alert("File non scaricato: sincronizza."); return; }
    this.close(true); TTS.wire(); Aud.wire(); Ink.unbind(); Ink.setOn(false); $("rPen").hidden = true;
    $("shelf").hidden = true; $("reader").hidden = false; $("rTitle").textContent = book.title; $("rBody").innerHTML = "";
    const saved = State.progress(book.id);
    const R = this.cur = { book, saved: saved && saved.pos, pct0: saved ? saved.pct : 0, secs: 0, last: Date.now(), openedAt: Date.now(), tts: null };
    R.timer = setInterval(() => this.tick(), 1000);
    ["touchstart", "scroll", "click"].forEach(ev => document.addEventListener(ev, () => { R.last = Date.now(); }, { passive: true, capture: true }));
    try {
      const buf = new Uint8Array(await blob.arrayBuffer());
      if (book.fmt === "EPUB") R.k = await openEpub(R, buf);
      else if (book.fmt === "PDF") R.k = await openPdf(R, buf);
      else R.k = await openCbz(R, buf);
      if (hit && R.jumpTo) setTimeout(() => { if (Reader.cur === R) R.jumpTo(hit.ch, hit.s, hit.e); }, 350);
    } catch (e) { console.error(e); alert("Impossibile aprire il libro: " + e.message); this.close(); }
  },
  tick() {
    const R = this.cur; if (!R) return;
    if (document.visibilityState === "visible" && (Date.now() - R.last < 90000 || R.tts)) R.secs++;
  },
  close(silent) {
    const R = this.cur; if (!R) return;
    clearInterval(R.timer); TTS.stop(); Aud.unbind(); if (R.k && R.k.destroy) R.k.destroy();
    const pct = (State.progress(R.book.id) || {}).pct || 0;
    State.addLog(R.book.id, R.secs, R.pct0, pct); State.saveNow(); Sync.push("chiusura libro");
    Ink.unbind(); Ink.setOn(false); $("rPen").hidden = true;
    this.cur = null; $("selbar").hidden = true; $("ttsbar").hidden = true; $("rBody").innerHTML = "";
    if (!silent) { $("reader").hidden = true; $("shelf").hidden = false; if (typeof App !== "undefined") { App.render(); setTimeout(() => App.sync(false, true), 400); } }
  },
  save(pos, pct) { const R = this.cur; if (!R) return; if (this.moved(R, pos, pct)) State.setProgress(R.book.id, pos, pct); $("rStat").textContent = pct.toFixed(0) + "%"; $("rSlider").value = Math.round(pct * 10); },
  // false finche' si e' ancora nel punto in cui il libro e' stato aperto
  moved(R, pos, pct) {
    if (R.hasMoved || !R.saved) return (R.hasMoved = true);
    if (Date.now() - R.openedAt < 1500) return false;
    const diff = pos.page !== undefined ? pos.page !== R.saved.page : (pos.idx !== R.saved.idx || Math.abs(pct - R.pct0) >= 0.15);
    return (R.hasMoved = diff);
  },
};
$("rBack").onclick = () => Reader.close();
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") { State.saveNow(); Sync.push("app in background"); } else if (typeof Aud !== "undefined") Aud.refresh(); });
window.addEventListener("pagehide", () => { State.saveNow(); Sync.push("pagehide"); });

// ===================================================================== EPUB
async function openEpub(R, buf) {
  const files = fflate.unzipSync(buf);
  const lower = {}; for (const k of Object.keys(files)) lower[k.toLowerCase()] = k;
  const get = p => { p = dc(p); return files[p] || files[lower[p.toLowerCase()]]; };
  const text = p => { const f = get(p); return f ? dec.decode(f) : null; };
  const xml = s => new DOMParser().parseFromString(s, "application/xml");
  const cont = xml(text("META-INF/container.xml"));
  const opfPath = cont.querySelector("rootfile").getAttribute("full-path");
  const opf = xml(text(opfPath)), base = dirOf(opfPath);
  const man = {}; for (const it of opf.getElementsByTagName("item")) man[it.getAttribute("id")] = { href: it.getAttribute("href"), mt: it.getAttribute("media-type") || "", pr: it.getAttribute("properties") || "" };
  const spine = []; for (const ir of opf.getElementsByTagName("itemref")) { const m = man[ir.getAttribute("idref")]; if (m) spine.push(posixJoin(base, dc(m.href.split("#")[0]))); }
  const titles = {};
  const clean = s => s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  for (const m of Object.values(man)) {
    try {
      const p = posixJoin(base, dc(m.href.split("#")[0]));
      if (m.pr.split(" ").includes("nav")) { const t = text(p) || ""; for (const a of t.matchAll(/<a[^>]+href="([^"]+)"[^>]*>(.*?)<\/a>/gs)) { const k = posixJoin(dirOf(p), dc(a[1].split("#")[0])); if (!titles[k]) titles[k] = clean(a[2]); } }
      else if (m.mt === "application/x-dtbncx+xml") { const t = text(p) || ""; for (const a of t.matchAll(/<navLabel>\s*<text>(.*?)<\/text>.*?<content[^>]+src="([^"]+)"/gs)) { const k = posixJoin(dirOf(p), dc(a[2].split("#")[0])); if (!titles[k]) titles[k] = clean(a[1]); } }
    } catch (e) { }
  }
  const labels = spine.map((f, i) => `${i + 1}. ` + (titles[f] || f.split("/").pop().replace(/\.[^.]+$/, "")));
  const N = spine.length, urls = {};
  const resUrl = p => { p = dc(p); const f = get(p); if (!f) return null; const key = lower[p.toLowerCase()] || p;
    return urls[key] || (urls[key] = URL.createObjectURL(new Blob([f], { type: MIME[(key.split(".").pop() || "").toLowerCase()] || "application/octet-stream" }))); };
  const cssFix = (css, dir) => css.replace(/url\(\s*(['"]?)([^)'"]+)\1\s*\)/g, (m, q, u) => /^(data:|#|[a-z]+:)/i.test(u) ? m : `url("${resUrl(posixJoin(dir, u)) || u}")`);

  const frame = document.createElement("iframe"); $("rBody").appendChild(frame);
  frame.srcdoc = "<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'></head><body></body></html>";
  await new Promise(r => frame.onload = r);
  const win = frame.contentWindow, doc = frame.contentDocument;
  try { if (localStorage.getItem("force_fb")) win.__rdFB = true; } catch (e) { }
  const sc = doc.createElement("script"); sc.textContent = await (await fetch("lib/rd.js")).text(); doc.head.appendChild(sc);
  const rd = win.__rd;
  const themeEl = doc.createElement("style"); doc.head.appendChild(themeEl);
  function applyTheme() { const e = eff(); themeEl.textContent = epubCss(e); $("rBody").style.background = THEME_BG[e.theme]; }
  applyTheme();
  let HL = [];
  const hlList = () => State.hlOf(R.book.id).map(h => ({ id: h.uid, ch: h.ch, start: h.start, end: h.end, color: h.color }));
  function refreshHl() { HL = hlList(); rd.setHighlights(HL); }

  function addChapter(i, where) {
    if (i < 0 || i >= N || doc.querySelector(`.__chap[data-ch="${i}"]`)) return false;
    const path = spine[i], src = text(path) || "", dir = dirOf(path);
    let d = new DOMParser().parseFromString(src, "application/xhtml+xml");
    if (d.getElementsByTagName("parsererror").length) d = new DOMParser().parseFromString(src, "text/html");
    const body = d.body || d.getElementsByTagName("body")[0]; if (!body) return false;
    for (const l of d.querySelectorAll("link[rel~=stylesheet],link[rel=Stylesheet]")) {
      const hp = posixJoin(dir, dc((l.getAttribute("href") || "").split("#")[0])), css = text(hp);
      if (css && !doc.querySelector(`style[data-src="${CSS.escape(hp)}"]`)) { const s = doc.createElement("style"); s.setAttribute("data-src", hp); s.textContent = cssFix(css, dirOf(hp)); doc.head.insertBefore(s, themeEl); }
    }
    for (const st of d.getElementsByTagName("style")) { const s = doc.createElement("style"); s.textContent = cssFix(st.textContent, dir); doc.head.insertBefore(s, themeEl); }
    for (const el of body.querySelectorAll("*")) {
      for (const a of ["src", "poster", "xlink:href"]) { const v = el.getAttribute(a); if (v && !/^(#|[a-z][a-z0-9+.-]*:)/i.test(v)) { const u = resUrl(posixJoin(dir, v)); if (u) el.setAttribute(a, u); } }
      if (el.localName === "image" || (el.localName === "img" && !el.getAttribute("src"))) { const v = el.getAttribute("href"); if (v && !/^[a-z]+:/i.test(v)) { const u = resUrl(posixJoin(dir, v)); if (u) el.setAttribute("href", u); } }
      if (el.localName === "a") { const v = el.getAttribute("href");
        if (v && !/^[a-z][a-z0-9+.-]*:/i.test(v)) { const [pp, fr] = v.split("#"); el.setAttribute("href", "#__lk:" + (pp ? posixJoin(dir, dc(pp)) : path) + "|" + (fr || "")); }
        else if (v) el.setAttribute("target", "_blank"); }
    }
    const dv = doc.createElement("div"); dv.className = "__chap"; dv.setAttribute("data-ch", i);
    for (const n of body.childNodes) dv.appendChild(doc.importNode(n, true));
    if (where === "start") { const first = doc.querySelector(".__chap"), h0 = doc.documentElement.scrollHeight; doc.body.insertBefore(dv, first); win.scrollBy(0, doc.documentElement.scrollHeight - h0); }
    else doc.body.appendChild(dv);
    rd.setHighlights(HL); return true;
  }
  function openAt(idx, frac) {
    idx = Math.max(0, Math.min(N - 1, idx)); rd.clear(); win.scrollTo(0, 0); addChapter(idx, "end");
    if (idx + 1 < N) addChapter(idx + 1, "end");
    setTimeout(() => { rd.setFrac(idx, frac || 0); }, 60);
  }
  function gotoPath(p, frag) {
    Reader.markJump(); const i = spine.indexOf(p); if (i < 0) return; openAt(i, 0);
    if (frag) setTimeout(() => { const e = doc.getElementById(frag) || doc.querySelector(`[name="${CSS.escape(frag)}"]`); if (e) win.scrollTo(0, win.scrollY + e.getBoundingClientRect().top - 20); }, 120);
  }
  function gotoHl(h) {
    openAt(h.ch, 0); setTimeout(() => rd.scrollToRange(h.start, h.end, h.ch), 160);
  }
  R.jumpTo = (ch, s, e) => { Reader.markJump(); gotoHl({ ch, start: s, end: e }); };

  // --- selezione / tocchi
  let selTimer;
  doc.addEventListener("selectionchange", () => {
    clearTimeout(selTimer); selTimer = setTimeout(() => {
      const s = rd.selection(); if (!s) { if (!R.noteEdit) $("selbar").hidden = true; return; }
      showSelBar(JSON.parse(s));
    }, 280);
  });
  doc.addEventListener("click", e => {
    const a = e.target.closest && e.target.closest("a[href^='#__lk:']");
    if (a) { e.preventDefault(); const [p, f] = a.getAttribute("href").slice(6).split("|"); gotoPath(p, f); return; }
    const s = win.getSelection(); if (s && !s.isCollapsed) return;
    const id = rd.hlAt(e.clientX, e.clientY); if (id) { e.preventDefault(); editHl(id); return; }
    Comfort.tap(e, win);
  });
  function hexOk(c) { return COLORS[c] || c; }
  function showSelBar(sel) {
    const bar = $("selbar"); bar.hidden = false;
    bar.innerHTML = Object.keys(COLORS).filter(c => c !== "violet").map(c => `<button class="dot" data-c="${c}" style="background:${COLORS[c]}"></button>`).join("")
      + `<button data-a="kw">★ Parola chiave</button><button data-a="note">✎ Nota</button><button data-a="look">Cerca</button><button data-a="x">✕</button>`;
    bar.onclick = e => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.c) { createHl(sel, b.dataset.c); }
      else if (b.dataset.a === "kw") createHl(sel, "violet", "consultazione");
      else if (b.dataset.a === "note") { const h = createHl(sel, "yellow"); editHl(h.uid); }
      else if (b.dataset.a === "look") lookup(sel.text, sel);
      win.getSelection().removeAllRanges(); bar.hidden = true;
    };
  }
  function createHl(sel, color, kind) {
    const h = State.addHl({ book: R.book.id, ch: sel.ch, start: sel.start, end: sel.end, text: sel.text, color, note: "", kind: kind || "", url: "", ctx: sel.ctx || "" });
    refreshHl(); return h;
  }
  function lookup(t, sel) {
    const q = encodeURIComponent(t.trim().slice(0, 200)), w = t.trim().split(/\s+/);
    const links = [["Google Traduttore", `https://translate.google.com/?sl=auto&tl=it&text=${q}&op=translate`, "google"],
      ["Wikizionario", `https://it.wiktionary.org/wiki/${encodeURIComponent(w[0].toLowerCase())}`, "wikt"],
      ["Google", `https://www.google.com/search?q=${q}`, "google"]];
    if (w.length === 1) links.splice(1, 0, ["Treccani", `https://www.treccani.it/vocabolario/ricerca/${encodeURIComponent(w[0].toLowerCase())}/`, "treccani"]);
    sheet("Consulta: " + t.trim().slice(0, 40), links.map((l, i) => `<div class="row" data-i="${i}">${esc(l[0])}</div>`).join("") + `<div class="row" data-i="k">★ Salva come parola chiave</div>`, body => {
      body.onclick = e => { const r = e.target.closest(".row"); if (!r) return; const i = r.dataset.i;
        if (i === "k") { createHl(sel, "violet", "consultazione"); closeSheet(); return; }
        window.open(links[i][1], "_blank"); createHl(sel, "violet", links[i][2]).url = links[i][1]; State.save(); refreshHl(); };
    });
  }
  function editHl(id) {
    const h = State.d.hl[id]; if (!h) return; R.noteEdit = true;
    sheet(h.color === "violet" ? "Parola chiave" : "Evidenziazione", `<div class="row">“${esc(h.text.slice(0, 300))}”</div><div class="set">
      <textarea id="hlNote" placeholder="Nota…">${esc(h.note || "")}</textarea><div class="btns" id="hlCols">`
      + Object.keys(COLORS).map(c => `<button class="dot" data-c="${c}" style="background:${COLORS[c]};${h.color === c ? "outline:3px solid #fff" : ""}"></button>`).join("")
      + `</div><div class="btns"><button id="hlSave">Salva</button><button id="hlDel">Elimina</button>${h.url ? '<button id="hlUrl">Apri consultazione</button>' : ""}</div></div>`, body => {
      body.querySelector("#hlCols").onclick = e => { const b = e.target.closest("button"); if (b) { State.updHl(id, { color: b.dataset.c }); refreshHl(); editHl(id); } };
      body.querySelector("#hlSave").onclick = () => { State.updHl(id, { note: body.querySelector("#hlNote").value }); R.noteEdit = false; closeSheet(); refreshHl(); };
      body.querySelector("#hlDel").onclick = () => { State.delHl(id); R.noteEdit = false; closeSheet(); refreshHl(); };
      const u = body.querySelector("#hlUrl"); if (u) u.onclick = () => window.open(h.url, "_blank");
    });
  }
  $("sheetX").addEventListener("click", () => { R.noteEdit = false; });

  // --- barre
  $("rToc").onclick = () => sheet("Indice", '<div class="row" data-ft="1">🔎 Cerca nel testo del libro…</div>' + labels.map((l, i) => `<div class="row" data-i="${i}">${esc(l)}</div>`).join(""), b => { b.onclick = e => { const r = e.target.closest(".row"); if (!r) return; if (r.dataset.ft) { closeSheet(); FTS.ui(R.book.id); return; } closeSheet(); Reader.markJump(); openAt(+r.dataset.i, 0); }; });
  $("rAnn").onclick = () => {
    const hs = State.hlOf(R.book.id);
    sheet(`Note ed evidenziazioni (${hs.length})`, hs.map(h => `<div class="row" data-u="${h.uid}" style="display:flex;align-items:center;gap:6px"><div class="go" style="flex:1;min-width:0"><span class="sw" style="background:${hexOk(h.color)}"></span>${esc(h.text.slice(0, 160))}<small>${esc(labels[h.ch] || "")}${h.note ? " — " + esc(h.note) : ""}</small></div><button class="ed" title="Modifica" style="padding:8px 10px">✎</button><button class="dl" title="Elimina" style="padding:8px 10px">🗑</button></div>`).join("") || "<div class='row'>Nessuna.</div>",
      b => { b.onclick = e => { const r = e.target.closest(".row"); if (!r || !r.dataset.u) return; const u = r.dataset.u;
        if (e.target.closest(".dl")) { if (confirm("Eliminare questa evidenziazione?")) { State.delHl(u); refreshHl(); $("rAnn").onclick(); } return; }
        if (e.target.closest(".ed")) { closeSheet(); editHl(u); return; }
        closeSheet(); gotoHl(State.d.hl[u]); }; });
  };
  function settingsSheet() {
    const e = eff(), fol = e.following, dis = fol ? "disabled" : "";
    const sl = (id, lab, min, max, step, v, unit = "") => `<label>${lab} <span id="v_${id}">${v}${unit}</span></label><input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${v}" ${dis} style="width:100%">`;
    sheet("Aspetto del testo", `<div class="set">
      <label>Segui le impostazioni del minipc<input type="checkbox" id="sFol" ${Prefs.d.follow ? "checked" : ""}></label>
      <p style="color:var(--mut);font-size:13px;margin:0 0 6px">${Prefs.pc ? (fol ? "Tema, carattere e impaginazione arrivano dal minipc (aggiornati a ogni sincronizzazione). Dimensione e allineamento restano per questo dispositivo." : "Impostazioni personalizzate per questo dispositivo.") : "Impostazioni del minipc non ancora ricevute: sincronizza."}</p>
      <label>Tema<select id="sT" ${dis}>${Object.keys(THEMES).map(t => `<option ${t === e.theme ? "selected" : ""}>${t}</option>`).join("")}</select></label>
      <label>Carattere<select id="sFont" ${dis}>${FONTS.map(f => `<option value="${esc(f.id)}" ${f.id === (fol ? "__none__" : Prefs.d.font) ? "selected" : ""}>${esc(f.label)}</option>`).join("")}</select></label>
      ${sl("sF", "Dimensione testo", 70, 260, 5, e.fs, "%")}
      <label>Allineamento<select id="sAl"><option value="" ${e.align === "" ? "selected" : ""}>Come il libro</option><option value="left" ${e.align === "left" ? "selected" : ""}>A sinistra</option><option value="justify" ${e.align === "justify" ? "selected" : ""}>Giustificato</option></select></label>
      <label>Usa l'impaginazione del libro<input type="checkbox" id="sBook" ${e.book ? "checked" : ""} ${dis}></label>
      ${sl("sLh", "Interlinea", 1, 2.6, 0.1, +(+e.lh).toFixed(1))}
      ${sl("sMg", "Spazio tra i paragrafi (em)", 0, 3, 0.1, +(+e.margin).toFixed(1))}
      ${sl("sIn", "Rientro prima riga (em)", 0, 4, 0.5, +(+e.indent).toFixed(1))}
      ${sl("sLs", "Spaziatura lettere (px)", -1, 5, 0.5, +(+e.ls).toFixed(1))}
      ${sl("sWs", "Spaziatura parole (px)", -2, 10, 0.5, +(+e.ws).toFixed(1))}
      ${sl("sWd", "Larghezza del testo (em)", 20, 90, 2, Math.round(e.width))}
      <div class="btns"><button id="sReset" ${dis}>Ripristina</button></div></div>`, b => {
      const set = (k, v) => { Prefs.set(k, v); applyTheme(); };
      const bind = (id, key, num) => { const el = b.querySelector("#" + id), out = b.querySelector("#v_" + id); el.oninput = ev => { const v = num ? +ev.target.value : ev.target.value; if (out) out.textContent = v + (id === "sF" ? "%" : ""); set(key, v); }; };
      b.querySelector("#sFol").onchange = ev => { Prefs.set("follow", ev.target.checked); if (!ev.target.checked && Prefs.pc) { const x = eff0(); } applyTheme(); settingsSheet(); };
      // passando a "personalizzato" si parte dai valori del minipc
      function eff0() { const pc = Prefs.pc; if (pc) { const L = pc.layout || {}; Prefs.set("theme", THEMES[pc.theme] ? pc.theme : "Chiaro"); Prefs.set("font", FONTS.some(f => f.id === mapFont(pc.font)) ? mapFont(pc.font) : ""); if (L.lh !== undefined) ["lh", "margin", "indent", "ls", "ws", "width"].forEach(k => Prefs.set(k, L[k])); Prefs.set("book", !!L.book); } }
      bind("sT", "theme"); bind("sFont", "font"); bind("sF", "fs", true); bind("sAl", "align"); bind("sLh", "lh", true); bind("sMg", "margin", true);
      bind("sIn", "indent", true); bind("sLs", "ls", true); bind("sWs", "ws", true); bind("sWd", "width", true);
      b.querySelector("#sBook").onchange = ev => set("book", ev.target.checked);
      b.querySelector("#sReset").onclick = () => { Object.entries({ theme: "Chiaro", font: "", fs: 110, lh: 1.5, margin: 0.6, indent: 0, ls: 0, ws: 0, width: 48, book: false, align: "" }).forEach(([k, v]) => Prefs.set(k, v)); applyTheme(); settingsSheet(); };
    });
  }
  $("rSet").onclick = settingsSheet;
  $("rPrev").onclick = () => openAt((R.idx || 0) - 1, 0); $("rNext").onclick = () => openAt((R.idx || 0) + 1, 0);
  $("rSlider").oninput = e => { Reader.markJump(); const p = e.target.value / 10 / 100 * N, i = Math.floor(p); clearTimeout(R.sl); R.sl = setTimeout(() => openAt(Math.min(N - 1, i), p - i), 250); };

  // --- posizione e salvataggio
  let last = "", lo = 0, hi = 0;
  const poll = setInterval(() => {
    const s = rd.pos(); if (!s) return; const p = JSON.parse(s);
    if (p.bot && p.hi + 1 < N) addChapter(p.hi + 1, "end");
    if (p.top && p.lo > 0) addChapter(p.lo - 1, "start");
    const pct = (p.ch + p.frac) / N * 100, key = p.ch + ":" + p.frac.toFixed(3);
    R.idx = p.ch; if (key !== last) { last = key; Reader.save({ type: "epub", idx: p.ch, frac: +p.frac.toFixed(4) }, pct); }
  }, 500);

  // --- lettura vocale
  R.tts = null;
  TTS.bind({
    async start() { const s = JSON.parse(rd.textFrom(true)); return { text: s.text, start: s.start, ch: s.ch }; },
    async next(ch) { if (ch + 1 >= N) return null; addChapter(ch + 1, "end"); const s = rd.textOf(ch + 1); return s ? { ...JSON.parse(s), ch: ch + 1 } : null; },
    mark(s, e, ch) { rd.ttsSet(s, e, ch); }, clear() { rd.ttsClear(); },
  });

  Aud.bind(R.book, {
    async start() { return JSON.parse(rd.textFrom(true)); },
    async openCh(ch) { let s = rd.textOf(ch); if (!s) { openAt(ch, 0); await new Promise(r => setTimeout(r, 200)); s = rd.textOf(ch); } return JSON.parse(s); },
    pos() { const s = rd.pos(); return s ? JSON.parse(s) : null; },
    mark(s, e, ch) { rd.ttsSet(s, e, ch); }, clear() { rd.ttsClear(); },
  });

  refreshHl();
  const sv = R.saved && R.saved.type === "epub" ? R.saved : { idx: 0, frac: 0 };
  R.goPos = p => openAt(p.idx || 0, p.frac || 0); R.lab = p => labels[p.idx] || "";
  R.snip = () => { const t = JSON.parse(rd.textFrom(true)); return (t.text || "").slice(t.start || 0, (t.start || 0) + 70).replace(/\s+/g, " ").trim(); };
  openAt(sv.idx || 0, sv.frac || 0);
  return { destroy() { clearInterval(poll); Object.values(urls).forEach(u => URL.revokeObjectURL(u)); }, N };
}

// ===================================================================== lettura vocale
// --- lettura in background: audio silenzioso + controlli nella schermata di blocco (Media Session) + schermo acceso opzionale
const Keep = {
  a: null, wl: null, idle: 0,
  wav() {
    const n = 8000 * 30, b = new Uint8Array(44 + n), v = new DataView(b.buffer), s = (o, x) => { for (let i = 0; i < x.length; i++) v.setUint8(o + i, x.charCodeAt(i)); };
    s(0, "RIFF"); v.setUint32(4, 36 + n, true); s(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); s(36, "data"); v.setUint32(40, n, true);
    for (let i = 0; i < n; i++) b[44 + i] = 127 + (i & 1);   // quasi silenzio (non completamente zero, cosi' il sistema lo considera audio in riproduzione)
    return URL.createObjectURL(new Blob([b], { type: "audio/wav" }));
  },
  start() {
    clearTimeout(this.idle);
    try {
      if (!this.a) { this.a = new Audio(this.wav()); this.a.loop = true; this.a.volume = 0.02; }
      const p = this.a.play(); if (p && p.catch) p.catch(() => { });
      const ms = navigator.mediaSession;
      if (ms) {
        const R = Reader.cur; ms.metadata = new MediaMetadata({ title: R ? R.book.title : "Lettura", artist: "Ebook Scrivania" }); ms.playbackState = "playing";
        const h = (n, f) => { try { ms.setActionHandler(n, f); } catch (e) { } };
        h("play", () => $("tPlay").click()); h("pause", () => $("tPlay").click()); h("stop", () => $("tStop").click());
        h("previoustrack", () => $("tPrev").click()); h("nexttrack", () => $("tNext").click());
      }
    } catch (e) { }
    this.wake(true);
  },
  stop(paused) {
    // in pausa la traccia silenziosa continua (per 10 minuti), cosi' gli auricolari possono far ripartire la lettura
    clearTimeout(this.idle);
    const off = () => { try { if (this.a) this.a.pause(); } catch (e) { } };
    if (paused) this.idle = setTimeout(off, 600000); else off();
    try { if (navigator.mediaSession) navigator.mediaSession.playbackState = paused ? "paused" : "none"; } catch (e) { }
    this.wake(false);
  },
  async wake(on) {
    try {
      if (on && Prefs.d.wake && navigator.wakeLock && !this.wl) { this.wl = await navigator.wakeLock.request("screen"); this.wl.addEventListener("release", () => { this.wl = null; }); }
      if (!on && this.wl) { await this.wl.release(); this.wl = null; }
    } catch (e) { }
  },
};
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !TTS.on || TTS.paused) return;
  Keep.wake(true);
  if (window.speechSynthesis && !TTS.edgeVoice() && !speechSynthesis.speaking) TTS.restart();   // se il sistema ha fermato la voce a schermo spento, riparte dalla frase corrente
});

// ---------- voci neurali di Edge (funzionano solo nel browser Microsoft Edge) ----------
const Edge = (function () {
  // Token di accesso: porting da edge-tts 7.4.3 (rany2, LGPL-3.0)
  const TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4", VER = "143.0.3650.75";
  const K = [0x428A2F98,0x71374491,0xB5C0FBCF,0xE9B5DBA5,0x3956C25B,0x59F111F1,0x923F82A4,0xAB1C5ED5,0xD807AA98,0x12835B01,0x243185BE,0x550C7DC3,0x72BE5D74,0x80DEB1FE,0x9BDC06A7,0xC19BF174,0xE49B69C1,0xEFBE4786,0x0FC19DC6,0x240CA1CC,0x2DE92C6F,0x4A7484AA,0x5CB0A9DC,0x76F988DA,0x983E5152,0xA831C66D,0xB00327C8,0xBF597FC7,0xC6E00BF3,0xD5A79147,0x06CA6351,0x14292967,0x27B70A85,0x2E1B2138,0x4D2C6DFC,0x53380D13,0x650A7354,0x766A0ABB,0x81C2C92E,0x92722C85,0xA2BFE8A1,0xA81A664B,0xC24B8B70,0xC76C51A3,0xD192E819,0xD6990624,0xF40E3585,0x106AA070,0x19A4C116,0x1E376C08,0x2748774C,0x34B0BCB5,0x391C0CB3,0x4ED8AA4A,0x5B9CCA4F,0x682E6FF3,0x748F82EE,0x78A5636F,0x84C87814,0x8CC70208,0x90BEFFFA,0xA4506CEB,0xBEF9A3F7,0xC67178F2];
  const H0 = [0x6A09E667,0xBB67AE85,0x3C6EF372,0xA54FF53A,0x510E527F,0x9B05688C,0x1F83D9AB,0x5BE0CD19];
  const STATE = [0xFD9FBEA2,0x91243CE7,0xBE499094,0xCD2E1E0A,0x6C006F49,0x04BD35AB,0xFEB0A7E4,0x03EFFBD2];
  const SCHED = [0xEB24BF9E,0x1558691F,0xA0C09EE2,0x0CFA32BA,0xA622EE8C,0xD1DD9491,0xC0DD25A0,0xF9E70AB6,0xF0C31573,0x7058CE4E,0x7188E606,0x00E5AB33,0xD258B060,0x72766564];
  const ADJ = 0xC9DC06A7;
  const ror = (x,n) => ((x>>>n)|(x<<(32-n)))>>>0;
  const s0 = x => (ror(x,7)^ror(x,18)^(x>>>3))>>>0;
  const s1 = x => (ror(x,17)^ror(x,19)^(x>>>10))>>>0;
  function rounds(st, w, first) {
    let [a,b,c,d,e,f,g,h] = st;
    for (let i = first; i < 64; i++) {
      const k = (first === 14 && i === 14) ? ADJ : K[i];
      const t1 = (h + ((ror(e,6)^ror(e,11)^ror(e,25))>>>0) + ((g^(e&(f^g)))>>>0) + k + w[i])>>>0;
      const t2 = (((ror(a,2)^ror(a,13)^ror(a,22))>>>0) + (((a&b)|(c&(a|b)))>>>0))>>>0;
      [a,b,c,d,e,f,g,h] = [(t1+t2)>>>0, a, b, c, (d+t1)>>>0, e, f, g];
    }
    return [a,b,c,d,e,f,g,h];
  }
  function expand(w, first) { for (let i = first; i < 64; i++) w.push((s1(w[i-2]) + w[i-7] + s0(w[i-15]) + w[i-16])>>>0); }
  const be = (d,a,b) => { let v = 0; for (let i = a; i < b; i++) v = v*256 + (d[i]||0); return v>>>0; };
  function sha(data) {
    const w = new Array(14).fill(0); w.push(be(data,0,3)); w.push(be(data,3,7));
    for (let i = 16; i < 30; i++) {
      let v = SCHED[i-16];
      if (i-2 >= 14) v += i === 16 ? (s1(w[i-2]) ^ 0x000B92C0)>>>0 : s1(w[i-2]);
      if (i-7 >= 14) v += w[i-7];
      if (i-15 >= 14) v += i === 29 ? (s0(w[i-15]) ^ 0x059C0B80)>>>0 : s0(w[i-15]);
      w.push(v>>>0);
    }
    w.push((s1(w[28]) + w[23] + s0(w[15]) + w[14] + ADJ - K[14])>>>0);
    expand(w, 31);
    let st = rounds(STATE, w, 14).map((x,i) => (H0[i]+x)>>>0);
    const len = 57 + data.length, rest = Array.from(data.slice(7)); rest.push(0x80);
    const zeros = (((55-len)%64)+64)%64; for (let i = 0; i < zeros; i++) rest.push(0);
    const bits = len*8; for (let i = 7; i >= 0; i--) rest.push(Math.floor(bits / 2**(8*i)) & 255);
    for (let o = 0; o < rest.length; o += 64) {
      const ww = []; for (let i = 0; i < 16; i++) ww.push(be(rest, o+4*i, o+4*i+4));
      expand(ww, 16);
      st = rounds(st, ww, 0).map((x,i) => (st[i]+x)>>>0);
    }
    return st;
  }
  const mul = (a,b) => Math.imul(a,b)>>>0;
  const rol16 = v => ((v<<16)|(v>>>16))>>>0;
  const COEF = [[0xE82E91B1,0xB32700D0],[0x44DE24C6,0x88DFF51D],[0x3BEB65BC,0x29514038],[0xC89C5933,0xB328CBDF],[0x8D1EC211,0xD405B4D5],[0x314EF5D5,0x26E55F3C],[0xE92491B1,0x607801C6],[0xF0A5B9D5,0x82B2C1FB],[0x06064CF3,0xFA51A3DA],[0xDA79FA60,0x207CC464],[0xBED20560,0x3C3C74F3],[0x89F9C9F8,0xD2D14B61],[0x35FA38C6,0xBB04A2C1],[0xCB49E3C6,0xC5626167]];
  function cs64(data, dig) {
    const le = x => (((x&255)<<24)|((x&0xff00)<<8)|((x>>>8)&0xff00)|(x>>>24))>>>0;
    const ka = (le(dig[0])|1)>>>0, kb = (le(dig[1])|1)>>>0;
    const fac = [mul(ka,0x82893933), mul(kb,0x82893933)];
    const terms = COEF.map((c,i) => mul(c[0], fac[i%2])), offs = COEF.map(c => c[1]);
    const d = [0, ...data]; while (d.length % 4) d.push(0);
    const words = []; for (let i = 0; i < d.length; i += 4) words.push((d[i] | d[i+1]<<8 | d[i+2]<<16 | d[i+3]<<24)>>>0);
    if (words.length % 2) words.push(0);
    words.forEach((word,i) => {
      let t = mul(word, i%2 === 0 ? ka : kb), o = mul(rol16(word), i%2 === 0 ? 0xEF0569FB : 0xC31713DB);
      if (i === 0) { t = (t + mul(0xF2F90B1A, fac[0]))>>>0; o = (o + 0x0B1A0000)>>>0; }
      terms.push(t); offs.push(o);
    });
    let sa = 0, sl = 0, state = 0, acc = 0;
    for (let i = 0; i < terms.length; i += 2) {
      const x = terms[i], y = terms[i+1];
      let t = rol16((offs[i]+x)>>>0), q = mul(t, 0x76F50F34);
      sa = (sa + mul(rol16(q), 0xC3EFEA97) + q)>>>0;
      t = rol16((offs[i+1]+y)>>>0); q = mul(t, 0x1881CE3C);
      sl = (mul(rol16(q), 0x35BD1EC9) + q)>>>0;
      sa = (sa + sl)>>>0;
      state = (mul(state, ka) + x)>>>0;
      state = mul(rol16(state), 0xCF98B111); state = mul(rol16(state), 0x87085B9F);
      state = mul(rol16(state), 0x12CEB96D); state = mul(rol16(state), 0x257E1D83);
      acc = (acc + state)>>>0;
      t = (mul(state, kb) + y)>>>0;
      t = mul(rol16(t), 0xA27416F5); t = mul(rol16(t), 0xD38396FF);
      state = mul(rol16(mul(rol16(t), 0x7C932B89)), 0xBFA49F69);
      acc = (acc + state)>>>0;
    }
    return [(sl ^ state)>>>0, (sa ^ acc)>>>0];
  }
  function gec(unix) {
    let t = Math.floor(unix) + 11644473600; t -= t % 300;
    const data = Array.from(new TextEncoder().encode(t + "0000000" + TOKEN));
    const dig = sha(data), c = cs64(data, dig);
    const hex = (v) => v.toString(16).padStart(8,"0");
    const leHex = v => [0,8,16,24].map(s => ((v>>>s)&255).toString(16).padStart(2,"0")).join("");
    return (leHex(c[0]) + leHex(c[1]) + "-" + dig.map(hex).join("")).toUpperCase();
  }

  const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2,"0")).join("");
  const esc = s => s.replace(/[&<>]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]));

  function synth(text, voice) {
    return new Promise((ok, ko) => {
      const url = "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=" + TOKEN +
        "&ConnectionId=" + rid() + "&Sec-MS-GEC=" + gec(Date.now()/1000) + "&Sec-MS-GEC-Version=2-" + VER;
      const ws = new WebSocket(url); ws.binaryType = "arraybuffer";
      const parts = []; let opened = false, done = false;
      const timer = setTimeout(() => { done = true; ws.close(); ko(new Error("nessuna risposta in 20 secondi")); }, 20000);
      const end = (err) => { if (done) return; done = true; clearTimeout(timer); ws.close();
        err ? ko(err) : parts.length ? ok(new Blob(parts, {type:"audio/mpeg"})) : ko(new Error("collegato, ma non è arrivato audio")); };
      ws.onopen = () => {
        opened = true; const ts = new Date().toString();
        ws.send("X-Timestamp:" + ts + "\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n" +
          '{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"true","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n');
        ws.send("X-RequestId:" + rid() + "\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:" + ts + "Z\r\nPath:ssml\r\n\r\n" +
          "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='it-IT'><voice name='" + voice + "'><prosody pitch='+0Hz' rate='+0%' volume='+0%'>" + esc(text) + "</prosody></voice></speak>");
      };
      ws.onmessage = e => {
        if (typeof e.data === "string") { if (e.data.includes("Path:turn.end")) end(); return; }
        const n = new DataView(e.data).getUint16(0);
        const head = new TextDecoder().decode(new Uint8Array(e.data, 2, n));
        if (head.includes("Path:audio") && e.data.byteLength > 2 + n) parts.push(e.data.slice(2 + n));
      };
      ws.onclose = e => end(opened && parts.length ? null : new Error(opened ? "chiuso dal server (codice " + e.code + " " + e.reason + ")" : "collegamento rifiutato dal server (codice " + e.code + ")"));
    });
  }

  const cache = new Map();                       // frasi gia' chieste (anche in anticipo)
  return {
    available: () => /EdgA?\//.test(navigator.userAgent),
    voices: ["Isabella", "Diego", "Elsa"].map(n => ({ voiceURI: "edge:it-IT-" + n + "Neural", name: n + " (Edge)", lang: "it-IT", localService: false, edge: "it-IT-" + n + "Neural" })),
    get(text, voice) {
      const k = voice + "|" + text; let p = cache.get(k);
      if (!p) {
        p = synth(text, voice).catch(() => synth(text, voice));      // un secondo tentativo
        p.catch(() => cache.delete(k));
        cache.set(k, p);
        if (cache.size > 8) cache.delete(cache.keys().next().value);
      }
      return p;
    },
  };
})();

const TTS = {
  b: null, on: false, paused: false, voices: [], gen: 0,
  bind(b) { this.b = b; },
  au: null, url: "",
  edgeVoice() { const v = this.voices.find(x => x.voiceURI === Prefs.d.voice); return v && v.edge; },
  hush() { if (window.speechSynthesis) speechSynthesis.cancel(); if (this.au) { this.au.onended = this.au.onerror = null; this.au.pause(); } },
  clean(c) {
    return this.text.slice(c[0], c[1]).replace(/\u00ad/g, "").replace(/[\u0000-\u001f]/g, " ")
      // via le virgolette dei dialoghi (dopo un punto la voce le legge come "punto")
      .replace(/["<>\u00ab\u00bb\u2039\u203a\u201c\u201d\u201e\u201f\u226a\u226b\u300a\u300b\uff02\uff1c\uff1e]+/g, " ").replace(/\s+/g, " ")
      // perche' la voce non dica "punto": niente spazio prima della punteggiatura, uno dopo se la frase e' incollata
      .replace(/ ([.,;:!?]+)(?![\p{L}\p{N}])/gu, "$1")
      .replace(/(?<!\.)\.\.(?!\.)/g, ".").replace(/([!?\u2026])\.(?!\.)/g, "$1")   // punti doppi rimasti dopo aver tolto le virgolette
      .replace(/(\p{Ll}{2,}[.!?\u2026]+["\u00bb\u201d\u2019)\]]*)(?=["\u00ab\u201c\u2018(\[]*[\p{Lu}\p{N}])/gu, "$1 ")
      .trim();
  },
  async speakEdge(g, c, voice) {
    const t = this.clean(c), skip = () => { this.i++; this.speak(g); };
    if (!/[\p{L}\p{N}]/u.test(t)) return skip();
    let blob;
    try { blob = await Edge.get(t, voice); }
    catch (e) {
      if (g !== this.gen) return;
      this.paused = true; this.gen++; this.ui();
      return alert("La voce di Edge non risponde (" + e.message + ").\nControlla internet e premi ▶ per riprovare.");
    }
    if (g !== this.gen || !this.on || this.paused) return;
    for (const n of this.ch_chunks.slice(this.i + 1, this.i + 3)) { const x = this.clean(n); if (/[\p{L}\p{N}]/u.test(x)) Edge.get(x, voice).catch(() => { }); }
    const a = this.au || (this.au = new Audio());
    if (typeof EQ !== "undefined") EQ.attach(a);
    if (this.url) URL.revokeObjectURL(this.url);
    a.src = this.url = URL.createObjectURL(blob);
    a.defaultPlaybackRate = a.playbackRate = Prefs.d.rate || 1;
    a.onended = () => { if (g === this.gen) skip(); };
    a.onerror = () => { if (g === this.gen) skip(); };
    this.b.mark(c[0], c[1], this.ch);
    a.play().catch(() => { if (g === this.gen) { this.paused = true; this.gen++; this.ui(); } });
  },
  ui() { if (this.on && !this.paused) Keep.start(); else Keep.stop(this.on); $("tPlay").textContent = this.on && !this.paused ? "⏸" : "▶"; $("tPlay").title = this.on && !this.paused ? "Pausa" : "Avvia"; $("rTts").style.outline = this.on ? "2px solid var(--acc)" : ""; },
  init() {
    const load = () => {
      const all = (window.speechSynthesis ? speechSynthesis.getVoices() : []).slice();
      if (Edge.available()) {
        all.push(...Edge.voices);
        if (!all.some(v => v.voiceURI === Prefs.d.voice)) Prefs.set("voice", Edge.voices[0].voiceURI);
      }
      this.voices = all;
      const sel = $("tLang"), langs = [...new Set(all.map(v => v.lang.slice(0, 2).toLowerCase()))].sort();
      const names = { it: "Italiano", en: "Inglese", fr: "Francese", es: "Spagnolo", de: "Tedesco", pt: "Portoghese", ru: "Russo", ja: "Giapponese", zh: "Cinese", nl: "Olandese" };
      sel.innerHTML = `<option value="*">Tutte le lingue (${all.length})</option>` + langs.map(l => `<option value="${l}">${names[l] || l.toUpperCase()}</option>`).join("");
      if (Prefs.d.vlang !== "*" && !langs.includes(Prefs.d.vlang)) Prefs.set("vlang", langs.includes("it") ? "it" : "*");
      sel.value = Prefs.d.vlang; fill();
    };
    const fill = () => {
      const L = Prefs.d.vlang, list = this.voices.filter(v => L === "*" || v.lang.slice(0, 2).toLowerCase() === L).sort((a, b) => a.name.localeCompare(b.name));
      $("tVoice").innerHTML = list.map(v => `<option ${v.voiceURI === Prefs.d.voice ? "selected" : ""} value="${esc(v.voiceURI)}">${esc(v.name)} (${v.lang})${v.localService ? "" : " ☁"}</option>`).join("") || "<option>Nessuna voce</option>";
      if (list.length && !list.some(v => v.voiceURI === Prefs.d.voice)) Prefs.set("voice", list[0].voiceURI);
    };
    if (window.speechSynthesis) { load(); speechSynthesis.onvoiceschanged = load; }
    $("tLang").onchange = e => { Prefs.set("vlang", e.target.value); fill(); if (this.on) this.restart(); };
    $("tVoice").onchange = e => { Prefs.set("voice", e.target.value); if (this.on) this.restart(); };
    const rv = () => { $("tRateV").textContent = String(+(+$("tRate").value).toFixed(1)).replace(".", ",") + "x"; };
    $("tRate").value = Prefs.d.rate; rv(); $("tRate").oninput = rv; $("tRate").onchange = e => { Prefs.set("rate", +e.target.value); if (this.on) this.restart(); };
    $("tRateV").onclick = e => { e.preventDefault(); $("tRate").value = 1; rv(); $("tRate").onchange({ target: $("tRate") }); };   // tocco sul numero: torna a 1x
    $("tWake").checked = !!Prefs.d.wake; $("tWake").onchange = e => { Prefs.set("wake", e.target.checked); if (this.on && !this.paused) Keep.wake(e.target.checked); };
    $("tPitch").value = Prefs.d.pitch; $("tPitch").onchange = e => { Prefs.set("pitch", +e.target.value); if (this.on) this.restart(); };
    this.wire();
    $("tPlay").onclick = () => { if (!this.on || this.paused) Keep.start(); if (!this.on) this.play(); else if (this.paused) { this.paused = false; this.ui(); this.restart(); } else { this.paused = true; this.gen++; this.hush(); this.ui(); } };
    $("tStop").onclick = () => { this.stop(); $("ttsbar").hidden = true; };
    $("tPrev").onclick = () => { if (this.on) { this.i = Math.max(0, this.i - 1); this.paused = false; this.ui(); this.restart(); } };
    $("tNext").onclick = () => { if (this.on) { this.i++; this.paused = false; this.ui(); this.restart(); } };
    this.ui();
  },
  wire() { $("rTts").onclick = () => { if (!$("ttsbar").hidden && !this.on) { $("ttsbar").hidden = true; return; } $("ttsbar").hidden = false; if (!this.on) { Keep.start(); this.play(); } }; },
  async play() {
    if (typeof Aud !== "undefined" && Aud.a && !Aud.a.paused) Aud.pause();
    if (!window.speechSynthesis || !this.b) return alert("Lettura vocale non disponibile su questo browser.");
    const s = await this.b.start(); if (!s) return;
    this.on = true; this.paused = false; this.ui(); this.set(s.text, s.start, s.ch);
  },
  set(text, start, ch) { this.text = text; this.ch = ch; this.ch_chunks = ttsChunks(text, start); this.i = 0; this.restart(); },
  restart() { this.gen++; this.hush(); const g = this.gen; setTimeout(() => this.speak(g), 80); },
  speak(g) {
    if (g !== this.gen || !this.on || this.paused) return;
    const c = this.ch_chunks[this.i];
    if (!c) { this.b.next(this.ch).then(n => { if (g !== this.gen) return; if (!n) return this.stop(); this.set(n.text, 0, n.ch); }); return; }
    const ev = this.edgeVoice(); if (ev) return this.speakEdge(g, c, ev);
    const u = new SpeechSynthesisUtterance(this.clean(c)); u.rate = Prefs.d.rate; u.pitch = Prefs.d.pitch || 1;
    const v = this.voices.find(x => x.voiceURI === Prefs.d.voice); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = "it-IT";
    u.onend = () => { if (g !== this.gen) return; this.i++; this.speak(g); };
    u.onerror = () => { if (g === this.gen) { this.i++; this.speak(g); } };
    this.b.mark(c[0], c[1], this.ch); speechSynthesis.speak(u);
  },
  stop() { this.on = false; this.paused = false; this.gen++; this.hush(); if (this.b && this.b.clear) try { this.b.clear(); } catch (e) { } this.ui(); },
};

// ===================================================================== PDF (scorrimento continuo)
async function openPdf(R, buf) {
  const pdfjs = await import("./lib/pdf.min.mjs"); pdfjs.GlobalWorkerOptions.workerSrc = "lib/pdf.worker.min.mjs";
  const pdf = await pdfjs.getDocument({ data: buf }).promise, N = pdf.numPages;
  const wrap = document.createElement("div"); wrap.className = "pdfwrap"; $("rBody").appendChild(wrap);
  const p1 = await pdf.getPage(1), vp1 = p1.getViewport({ scale: 1 });
  let pages = [], page = Math.min(N - 1, Math.max(0, (R.saved && R.saved.page) || 0)), io = null, lastSaved = -1;
  R.goPos = p => go(p.page || 0); R.lab = p => "pagina " + ((p.page || 0) + 1);
  R.jumpTo = ch => { Reader.markJump(); go(ch); };
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const width = () => Math.max(200, wrap.clientWidth * Prefs.d.zoom / 100);
  async function render(i) {
    const P = pages[i]; if (!P || P.busy || P.done === width()) return; P.busy = true;
    try {
      const pg = await pdf.getPage(i + 1), vp0 = pg.getViewport({ scale: 1 }), w = width(), vp = pg.getViewport({ scale: w / vp0.width * dpr });
      const cv = P.cv; cv.width = vp.width; cv.height = vp.height; cv.style.width = w + "px"; cv.style.height = (w * vp0.height / vp0.width) + "px";
      P.div.style.height = (w * vp0.height / vp0.width) + "px";
      await pg.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise; P.done = w;
    } catch (e) { } P.busy = false;
  }
  function release(i) { const P = pages[i]; if (P && P.done && !P.busy) { P.cv.width = 1; P.cv.height = 1; P.done = 0; } }
  function build() {
    if (io) io.disconnect(); wrap.innerHTML = ""; pages = [];
    const w = width(), h = w * vp1.height / vp1.width;
    for (let i = 0; i < N; i++) {
      const d = document.createElement("div"); d.className = "pgdiv"; d.style.cssText = `width:${w}px;height:${h}px`; const cv = document.createElement("canvas"); cv.style.width = w + "px"; d.appendChild(cv); wrap.appendChild(d);
      pages.push({ div: d, cv, done: 0, busy: false }); d._i = i;
    }
    io = new IntersectionObserver(es => { for (const e of es) { const i = e.target._i; if (e.isIntersecting) render(i); else release(i); } }, { root: wrap, rootMargin: "1500px 0px" });
    pages.forEach(p => io.observe(p.div));
    Ink.refresh();
  }
  function cur() {
    const y = wrap.scrollTop + wrap.clientHeight * 0.25; let lo = 0, hi = N - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (pages[m].div.offsetTop <= y) lo = m; else hi = m - 1; } return lo;
  }
  function go(p) { page = Math.max(0, Math.min(N - 1, p)); wrap.scrollTop = pages[page].div.offsetTop; }
  let st; wrap.addEventListener("scroll", () => { clearTimeout(st); st = setTimeout(() => { const p = cur(); if (p !== lastSaved) { lastSaved = p; page = p; Reader.save({ type: "pdf", page: p }, (p + 1) / N * 100); } }, 150); }, { passive: true });
  build(); go(page); setTimeout(() => go(page), 300);
  $("rPen").hidden = false; Ink.bind(wrap, R.book.id, () => pages.map((p, i) => ({ el: p.div, page: i })));
  Reader.save({ type: "pdf", page }, (page + 1) / N * 100);
  $("rPrev").onclick = () => go(cur() - 1); $("rNext").onclick = () => go(cur() + 1);
  $("rSlider").oninput = e => { Reader.markJump(); clearTimeout(R.sl); R.sl = setTimeout(() => go(Math.round(e.target.value / 1000 * (N - 1))), 200); };
  $("rToc").onclick = () => sheet("Vai a pagina", `<div class="set"><label>Pagina (1-${N})<input id="pg" type="text" inputmode="numeric" value="${cur() + 1}"></label><div class="btns"><button id="go">Vai</button></div></div>`, b => { b.querySelector("#go").onclick = () => { closeSheet(); Reader.markJump(); go(+b.querySelector("#pg").value - 1); }; });
  $("rAnn").onclick = () => sheet("Evidenziazioni", "<div class='row'>Le evidenziazioni dei PDF non sono ancora disponibili (come sul minipc).</div>");
  $("rSet").onclick = () => sheet("Aspetto", `<div class="set"><label>Larghezza pagina <span id="zv">${Prefs.d.zoom}%</span></label><input id="z" type="range" min="30" max="300" step="5" value="${Prefs.d.zoom}" style="width:100%"><p style="color:var(--mut);font-size:13px">Sopra il 100% scorri lateralmente per vedere tutta la pagina.</p></div>`, b => { b.querySelector("#z").oninput = e => { b.querySelector("#zv").textContent = e.target.value + "%"; }; b.querySelector("#z").onchange = e => { Prefs.set("zoom", +e.target.value); const p = cur(); build(); go(p); }; });
  async function pageText(p) { const pg = await pdf.getPage(p + 1), tcn = await pg.getTextContent(); return tcn.items.map(i => i.str).join(" "); }
  TTS.bind({ async start() { return { text: await pageText(cur()), start: 0, ch: cur() }; },
    async next(ch) { if (ch + 1 >= N) return null; go(ch + 1); return { text: await pageText(ch + 1), ch: ch + 1 }; }, mark() { }, clear() { } });
  return { destroy() { if (io) io.disconnect(); pdf.destroy(); } };
}

// ===================================================================== CBZ (continuo o pagina singola)
async function openCbz(R, buf) {
  const files = fflate.unzipSync(buf, { filter: f => IMG.test(f.name) });
  const names = Object.keys(files).sort((a, b) => (natkey(a) < natkey(b) ? -1 : 1)), N = names.length;
  if (!N) throw new Error("nessuna immagine");
  const url = i => { const n = names[i], e = n.split(".").pop().toLowerCase(); return URL.createObjectURL(new Blob([files[n]], { type: MIME[e] || "image/jpeg" })); };
  const wrap = document.createElement("div"); wrap.className = "cbzwrap"; $("rBody").appendChild(wrap);
  let page = Math.min(N - 1, Math.max(0, (R.saved && R.saved.page) || 0));
  const toggleMode = () => { Prefs.set("cbzcont", !Prefs.d.cbzcont); Reader.open(R.book); };
  $("rToc").onclick = () => sheet("Vai a pagina", `<div class="set"><label>Pagina (1-${N})<input id="pg" type="text" inputmode="numeric" value="${page + 1}"></label><div class="btns"><button id="go">Vai</button></div></div>`, b => { b.querySelector("#go").onclick = () => { closeSheet(); Reader.markJump(); go(+b.querySelector("#pg").value - 1); }; });
  $("rAnn").onclick = () => sheet("Fumetto", "<div class='row'>Pulsanti ◀ ▶ in basso per cambiare pagina. Nell'impostazione Aa puoi scegliere tra scorrimento continuo e pagina singola.</div>");
  $("rTts").onclick = () => alert("La lettura vocale non è disponibile per i fumetti.");
  $("rSet").onclick = () => sheet("Aspetto", `<div class="set"><label>Larghezza pagina <span id="zv">${Prefs.d.czoom}%</span></label><input id="cz" type="range" min="30" max="300" step="5" value="${Prefs.d.czoom}" style="width:100%">
    <label>Scorrimento continuo<input type="checkbox" id="mc" ${Prefs.d.cbzcont ? "checked" : ""}></label></div>`, b => {
    b.querySelector("#cz").oninput = e => { b.querySelector("#zv").textContent = e.target.value + "%"; Prefs.set("czoom", +e.target.value); applyW(); };
    b.querySelector("#mc").onchange = () => { closeSheet(); toggleMode(); }; });
  let go, destroy, applyW = () => { };
  R.goPos = p => go(p.page || 0); R.lab = p => "pagina " + ((p.page || 0) + 1);
  if (Prefs.d.cbzcont) {
    const imgs = [], urls = {}; let lastSaved = -1;
    for (let i = 0; i < N; i++) { const im = document.createElement("img"); im._i = i; im.style.cssText = `display:block;width:${Prefs.d.czoom}%;height:auto;min-height:70vh;margin:0 auto;background:#222`; wrap.appendChild(im); imgs.push(im); }
    applyW = () => { const p = cur(); imgs.forEach(im => { im.style.width = Prefs.d.czoom + "%"; if (im.getAttribute("src") || im.complete) im.style.height = "auto"; }); go(p); };
    const io = new IntersectionObserver(es => { for (const e of es) { const im = e.target, i = im._i;
      if (e.isIntersecting) { if (!urls[i]) { urls[i] = url(i); im.onload = () => { im.style.minHeight = "0"; im.style.height = "auto"; }; im.src = urls[i]; } }
      else if (urls[i] && im.complete) { im.style.height = im.clientHeight + "px"; im.style.minHeight = "0"; URL.revokeObjectURL(urls[i]); delete urls[i]; im.removeAttribute("src"); } } }, { root: wrap, rootMargin: "2500px 0px" });
    imgs.forEach(im => io.observe(im));
    $("rPen").hidden = false; Ink.bind(wrap, R.book.id, () => imgs.map((im, i) => ({ el: im, page: i }))); imgs.forEach(im => Ink.ro.observe(im));
    const cur = () => { const y = wrap.scrollTop + wrap.clientHeight * 0.25; let lo = 0, hi = N - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (imgs[m].offsetTop <= y) lo = m; else hi = m - 1; } return lo; };
    go = p => { page = Math.max(0, Math.min(N - 1, p)); wrap.scrollTop = imgs[page].offsetTop; };
    let st; wrap.addEventListener("scroll", () => { clearTimeout(st); st = setTimeout(() => { const p = cur(); if (p !== lastSaved) { lastSaved = p; page = p; Reader.save({ page: p }, (p + 1) / N * 100); } }, 150); }, { passive: true });
    $("rPrev").onclick = () => go(cur() - 1); $("rNext").onclick = () => go(cur() + 1);
    $("rSlider").oninput = e => { Reader.markJump(); clearTimeout(R.sl); R.sl = setTimeout(() => go(Math.round(e.target.value / 1000 * (N - 1))), 200); };
    setTimeout(() => go(page), 80); setTimeout(() => go(page), 500); Reader.save({ page }, (page + 1) / N * 100);
    destroy = () => { io.disconnect(); Object.values(urls).forEach(u => URL.revokeObjectURL(u)); };
  } else {
    const img = document.createElement("img"); wrap.appendChild(img); let fit = "w", cu = null;
    $("rPen").hidden = false; Ink.bind(wrap, R.book.id, () => [{ el: img, page }]); Ink.ro.observe(img); img.addEventListener("load", () => Ink.refresh());
    const apply = () => { if (fit === "w") { img.style.cssText = `width:${Prefs.d.czoom}%;height:auto;max-width:none;display:block;margin:0 auto`; } else { img.style.cssText = "height:100%;width:auto;max-width:100%"; } };
    applyW = () => apply();
    go = p => { page = Math.max(0, Math.min(N - 1, p)); const old = cu; cu = url(page); img.src = cu; apply(); wrap.scrollTo(0, 0); Ink.refresh(); if (old) setTimeout(() => URL.revokeObjectURL(old), 3000); Reader.save({ page }, (page + 1) / N * 100); };
    let lt = 0; wrap.addEventListener("click", e => {
      if (Ink.on) return;
      const t = Date.now(); if (t - lt < 280) { fit = fit === "w" ? "h" : "w"; apply(); lt = 0; return; } lt = t;
      const x = e.clientX / window.innerWidth; setTimeout(() => { if (lt !== t) return; if (x < .3) go(page - 1); else if (x > .7) go(page + 1); }, 290); });
    let sx = 0; wrap.addEventListener("touchstart", e => { sx = e.changedTouches[0].clientX; }, { passive: true });
    wrap.addEventListener("touchend", e => { if (Ink.on && e.changedTouches[0].touchType === "stylus") return; const d = e.changedTouches[0].clientX - sx; if (Math.abs(d) > 90 && fit === "h") go(page + (d < 0 ? 1 : -1)); }, { passive: true });
    $("rPrev").onclick = () => go(page - 1); $("rNext").onclick = () => go(page + 1);
    $("rSlider").oninput = e => { Reader.markJump(); clearTimeout(R.sl); R.sl = setTimeout(() => go(Math.round(e.target.value / 1000 * (N - 1))), 150); };
    go(page); destroy = () => { if (cu) URL.revokeObjectURL(cu); };
  }
  return { destroy };
}
TTS.init(); Ink.initUi();

// ===================================================================== tasto Indietro del telefono
// Chrome salta le voci di cronologia aggiunte senza un tocco dell'utente: la voce "sentinella" viene quindi
// (ri)creata anche al primo tocco successivo. Indietro due volte entro 3 secondi = uscita.
(function () {
  let armed = false, last = 0;
  const sentinel = () => { if (armed) return; try { history.pushState({ scr: 1 }, ""); armed = true; } catch (e) { } };
  history.replaceState({ scr: 0 }, ""); sentinel();
  addEventListener("pointerdown", sentinel, true); addEventListener("keydown", sentinel, true);
  const toast = t => {
    const d = document.createElement("div"); d.textContent = t;
    d.style.cssText = "position:fixed;left:50%;bottom:90px;transform:translateX(-50%);background:#000d;color:#fff;padding:10px 16px;border-radius:20px;z-index:99;font-size:14px";
    document.body.appendChild(d); setTimeout(() => d.remove(), 2500);
  };
  addEventListener("popstate", () => {
    armed = false;
    if (!$("sheet").hidden) { closeSheet(); return sentinel(); }
    if (!$("selbar").hidden) { $("selbar").hidden = true; return sentinel(); }
    if (!$("ttsbar").hidden && !TTS.on) { $("ttsbar").hidden = true; return sentinel(); }
    if (!$("reader").hidden) { Reader.close(); return sentinel(); }
    const now = Date.now();
    if (now - last < 3000) { try { window.close(); } catch (e) { } return; }   // secondo Indietro: lascia uscire
    last = now; toast("Premi ancora Indietro per uscire"); sentinel();
  });
})();
