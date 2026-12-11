/*
 * The Historical Flute Project: page rendering, cross-links and translations.
 * Every page is a thin HTML shell; <body data-page="…"> says what to draw.
 * No style="" in generated markup: the Content-Security-Policy of the pages blocks it.
 */
(function () {
  "use strict";
  const H = window.HFP;
  const LANGS = ["en", "fr", "it"];
  const TYPES = ["flutes", "makers", "flutists", "treatises", "repertoire"];
  // The menu and the home page index are both drawn from this list.
  const NAV = [
    { key: "learn", pages: ["history", "playing"] },
    { key: "people", pages: ["flutes", "makers", "flutists"] },
    { key: "library", pages: ["treatises", "fingerings", "repertoire", "recordings"] },
    { page: "map" },
    { key: "about", pages: ["sources", "contact", "credits"] }
  ];
  // Deep-dive pages: page name -> id of the repertoire entry whose works (`group`) live there.
  const DIVE = { mozart: "mozart-flute-works", bach: "bach-flute-sonatas" };
  const fileOf = (page) => (page === "home" ? "index" : page) + ".html";

  /* ---------------- Language ---------------- */
  let lang = new URLSearchParams(location.search).get("lang");
  if (!LANGS.includes(lang)) { try { lang = localStorage.getItem("hfp-lang"); } catch (e) { /* storage unavailable */ } }
  if (!LANGS.includes(lang)) lang = "en";
  document.documentElement.lang = lang;

  let usedFallback = false;
  const tr = (key) => H.i18n[lang][key] || H.i18n.en[key] || key;
  // Prose fields: a string (English) or { en, fr, it }. Flags when English is shown in place of a translation.
  function loc(v) {
    if (v == null) return "";
    if (typeof v !== "string" && v[lang]) return v[lang];
    if (lang !== "en") usedFallback = true;
    return typeof v === "string" ? v : v.en || "";
  }

  /* ---------------- Index and graph ---------------- */
  // Ids also arrive from the address bar, so lookup tables have no inherited keys ("constructor", "__proto__").
  const table = () => Object.create(null);
  const byKey = (list, key) => list.reduce((m, x) => ((m[x[key]] = x), m), table());

  const index = table();
  H.flutes.forEach((e) => (index[e.id] = { e, type: "flutes" }));
  H.people.forEach((e) => (index[e.id] = { e, type: e.roles[0] === "maker" ? "makers" : "flutists" }));
  H.treatises.forEach((e) => (index[e.id] = { e, type: "treatises" }));
  H.repertoire.forEach((e) => (index[e.id] = { e, type: "repertoire" }));
  const recs = byKey(H.recordings, "id");            // not nodes of the Flute Map
  const fcs = H.fingerings;                          // one fingering chart per treatise
  const fcById = byKey(fcs, "id"), fcByTreatise = byKey(fcs, "treatise");

  // An entry with `group: "<head id>"` is listed inside its head entry and folded under it on the Flute Map.
  const groups = table();
  H.repertoire.forEach((e) => { if (e.group && index[e.group]) (groups[e.group] = groups[e.group] || []).push(e); });
  Object.values(groups).forEach((g) => g.sort((a, b) => a.id.localeCompare(b.id)));

  const diveOf = table();
  Object.entries(DIVE).forEach(([page, head]) => {
    diveOf[head] = fileOf(page);
    (groups[head] || []).forEach((m) => (diveOf[m.id] = fileOf(page) + "#" + m.id));
  });
  const typeOf = (id) => (index[id] ? index[id].type : recs[id] ? "recordings" : "fingerings");
  const href = (id) => diveOf[id] || (index[id] || recs[id] || fcById[id] ? fileOf(typeOf(id)) + "#" + id : "#");
  const nameOf = (id) => {
    if (index[id]) return index[id].e.short || index[id].e.name;
    if (recs[id]) return recs[id].name;
    return fcById[id] ? `${nameOf(fcById[id].treatise)}, ${tr("fc_see")}` : id;
  };
  const lanesOf = (id) => {
    const { e, type } = index[id];
    return e.roles ? e.roles.map((r) => (r === "maker" ? "makers" : "flutists")) : [type];
  };

  const REF = /\[\[([a-z0-9-]+)(?:\|([^\]]+))?\]\]/g;
  const refsIn = (v) => (v ? Object.values(typeof v === "string" ? [v] : v) : []).flatMap((t) => [...t.matchAll(REF)].map((m) => m[1]));
  const graph = table();
  Object.keys(index).forEach((id) => (graph[id] = new Set()));
  Object.values(index).forEach(({ e }) => {
    [...(e.links || []), ...(e.flutes || []), e.author, ...["description", "bio", "tips", "curio"].flatMap((f) => refsIn(e[f]))]
      .forEach((to) => {
        if (!to || to === e.id) return;
        if (!index[to]) return console.warn(`[HFP] "${e.id}" refers to unknown id "${to}"`);
        graph[e.id].add(to); graph[to].add(e.id);
      });
  });
  const byStart = (a, b) => index[a].e.start - index[b].e.start;
  const entriesOf = (type) => (type === "makers" || type === "flutists"
    ? H.people.filter((p) => p.roles.includes(type.slice(0, -1)))
    : H[type]).slice().sort((a, b) => a.start - b.start);

  /* ---------------- Text helpers ---------------- */
  // no entity for "'": its ";" would split a {{citation}}, and every attribute here is double-quoted
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const out = (url, text, title) => `<a href="${esc(url)}" target="_blank" rel="noopener"${title ? ` title="${esc(title)}"` : ""}>${esc(text)}</a>`;
  // Search ignores case, accents and curly apostrophes: "furstenau" finds "Fürstenau".
  const fold = (s) => String(s).normalize("NFD").replace(/\p{M}/gu, "").replace(/[’‘]/g, "'").toLowerCase();
  const matches = (hay, q) => q.split(/\s+/).every((w) => hay.includes(w));
  const searchOf = (x) => [x.name, x.short, x.composer, x.place, x.origin, x.authorName, loc(x.tagline)].filter(Boolean).join(" ");

  /* ---------------- Citations ----------------
     {{key, locator; key2, locator}} in any text becomes a numbered note pointing to the
     entry's reference list; {{?}} marks a statement whose source is still being checked.
     `notes` collects the citations of one entry or chapter; without it they are hidden. */
  const CITE = /\s*\{\{([^}]+)\}\}/g;
  const parseCite = (body) => body.split(";").map((s) => {
    if (s.trim() === "?") return { key: "?" };
    const m = s.trim().match(/^([a-z0-9]+)\s*(?:,\s*(.+))?$/i);
    return m ? { key: m[1], loc: (m[2] || "").trim() } : null;
  }).filter(Boolean);
  const citesIn = (t) => [...t.matchAll(CITE)].flatMap((m) => parseCite(m[1]));
  const newNotes = (prefix) => ({ prefix, list: [], map: new Map() });
  const shortCite = (key, locator) => {
    const b = H.bib[key];
    if (!b) return key;
    return [b.author && b.author.split(" ").pop(), b.title, b.year, locator].filter(Boolean).join(", ");
  };
  function citeMark(body, notes) {
    if (!notes) return "";
    const parts = parseCite(body).map((it) => {
      if (it.key === "?") return `<a class="cite-needed" href="sources.html#verify" title="${esc(tr("cite_needed"))}">?</a>`;
      if (!H.bib[it.key]) console.warn(`[HFP] unknown source "${it.key}"`);
      const k = it.key + "|" + it.loc;
      if (!notes.map.has(k)) notes.map.set(k, notes.list.push(it));
      const n = notes.map.get(k);
      return `<a href="#${notes.prefix}-ref-${n}" title="${esc(shortCite(it.key, it.loc))}">${n}</a>`;
    });
    return `<sup class="cite">[${parts.join(", ")}]</sup>`;
  }
  // Full bibliographic reference, used in reference lists and on the Sources page.
  function fullCite(key, locator) {
    const b = H.bib[key];
    if (!b) return esc(key) + (locator ? ", " + esc(locator) : "");
    const pub = [b.edition, b.place && b.publisher ? `${b.place}: ${b.publisher}` : b.place || b.publisher, b.year, b.journal ? "" : b.volume].filter(Boolean).join(", ");
    const title = b.url ? out(b.url, b.title, b.isbn ? "ISBN " + b.isbn : b.url) : esc(b.title);
    let s = b.author ? esc(b.author) + ", " : "";
    if (b.journal) s += `‘${title}’, <em>${esc(b.journal)}</em> ${esc(b.volume || "")} (${esc(b.year)})${b.pages ? ", " + esc(b.pages) : ""}`;
    else if (b.inBook) s += `‘${title}’, in <em>${esc(b.inBook)}</em> (${esc(pub)})${b.pages ? ", " + esc(b.pages) : ""}`;
    else s += `<em>${title}</em>${pub ? ` (${esc(pub)})` : ""}`;
    if (locator) s += ", " + esc(locator);
    if (b.online) s += ", " + out(b.online, tr(b.onlineLabel || "online_summary"));
    return s;
  }

  /* ---------------- Shared pieces of markup ---------------- */
  const label = (text) => `<p class="label">${esc(text)}</p>`;
  const refsHTML = (notes) => notes.list.length ? `<div class="refs">${label(tr("refs_title"))}<ol>${notes.list.map((it, i) =>
    `<li id="${notes.prefix}-ref-${i + 1}">${fullCite(it.key, it.loc)}</li>`).join("")}</ol></div>` : "";

  function inline(s, notes) {
    return esc(s)
      .replace(CITE, (m, body) => citeMark(body, notes))
      .replace(REF, (m, id, text) => index[id] || recs[id]
        ? `<a class="xref t-${typeOf(id)}" href="${href(id)}">${text || esc(nameOf(id))}</a>` : text || id)
      .replace(/\*([^*]+)\*/g, "<em>$1</em>");
  }
  const paras = (s, notes) => s.split(/\n\n+/).map((p) => `<p>${inline(p, notes)}</p>`).join("");
  const chip = (id, text) => `<a class="chip t-${typeOf(id)}" href="${href(id)}">${esc(text || nameOf(id))}</a>`;
  const chipBlock = (title, ids) => `<div class="related">${label(title)}<div class="chips">${ids.map((id) => chip(id)).join("")}</div></div>`;
  const facts = (rows) => `<dl class="facts">${rows.filter((r) => r[1]).map(([k, v]) => `<dt>${esc(tr(k))}</dt><dd>${v}</dd>`).join("")}</dl>`;
  const bullets = (title, list) => `${label(title)}<ul class="features">${(list || []).map((f) => `<li>${inline(loc(f))}</li>`).join("")}</ul>`;
  const suggest = (id) => `<a href="contact.html?entry=${id}">${esc(tr("suggest_edit"))}</a>`;
  const pageHead = (page) => `<header class="page-head"><h1>${esc(tr("nav_" + page))}</h1><p>${esc(tr("intro_" + page))}</p></header>`;
  const withToc = (links, content) => `<div class="toc-layout"><nav class="toc" aria-label="${esc(tr("on_this_page"))}">${links.map(([id, text]) =>
    `<a href="#${id}">${esc(text)}</a>`).join("")}</nav><div class="toc-content">${content}</div></div>`;

  // image: { src, caption, credit, url }; url is the image's licence page.
  function photo(img, cls) {
    if (!img) return "";
    const cap = loc(img.caption);
    return `<figure class="photo ${cls || ""}">
      <a href="${esc(img.url)}" target="_blank" rel="noopener"><img src="${esc(img.src)}" alt="${esc(cap.replace(/\[\[[^|\]]*\|?|\]\]|\*/g, ""))}" loading="lazy" decoding="async"></a>
      <figcaption>${inline(cap)}${img.credit ? ` <span class="credit">${esc(img.credit)}</span>` : ""}</figcaption></figure>`;
  }

  // One collapsible row: every list on the site is made of these.
  function card({ id, type, title, meta, tagline, search, own, open, body, h = 3 }) {
    return `<details class="entry t-${type}" id="${id}" data-search="${esc(fold(search))}"${own ? ` data-own="${esc(fold(own))}"` : ""}${open ? " open" : ""}>
      <summary>
        <h${h} class="entry-title">${esc(title)}</h${h}>
        <span class="entry-meta">${meta.filter(Boolean).map((m) => `<span>${esc(m)}</span>`).join("")}</span>
        ${tagline ? `<span class="entry-tagline">${inline(tagline)}</span>` : ""}
      </summary>
      <div class="entry-body">${body}</div>
    </details>`;
  }

  /* ---------------- Entries ---------------- */
  const yearSpan = (e) => e.when ? loc(e.when) : (e.end === undefined ? String(e.start) : `${e.start}–${e.end === null ? tr("present") : e.end}`);
  const authorOf = (t) => t.authorName || (t.author && index[t.author] ? index[t.author].e.name : "");
  const authorLink = (t) => t.author && index[t.author]
    ? `<a class="xref t-${typeOf(t.author)}" href="${href(t.author)}">${esc(authorOf(t))}</a>` : esc(authorOf(t));
  const metaOf = (e, type) => ({
    flutes: () => [yearSpan(e), e.origin],
    makers: () => [e.dates, e.place],
    flutists: () => [e.dates, e.place],
    treatises: () => [authorOf(e), String(e.start), e.place],
    repertoire: () => [e.composer, e.dates, e.scoring]
  })[type]();

  // "Possible repertoire" comes only from repertoire.flutes, never from mentions in the text.
  function relatedHTML(e, type, skip) {
    const found = [...graph[e.id]].filter((id) => !skip.has(id)
      && !(type === "flutes" && typeOf(id) === "repertoire" && !(index[id].e.flutes || []).includes(e.id))
      && !(type === "repertoire" && typeOf(id) === "flutes")).sort(byStart);
    return TYPES.map((t) => {
      const ids = found.filter((id) => typeOf(id) === t);
      return ids.length ? chipBlock(tr(t === "repertoire" && type === "flutes" ? "rel_repertoire_flute" : "rel_" + t), ids) : "";
    }).join("");
  }

  // The works of a head entry (Mozart, Bach): title, date, scoring, one line and where the manuscripts are.
  const workList = (kids) => !kids.length ? "" : `<div class="worklist">${label(tr("dd_works"))}<ul>${kids.map((k) => `
    <li data-search="${esc(fold([k.name, k.short, k.composer, loc(k.row)].filter(Boolean).join(" ")))}">
      <a class="work-title" href="${href(k.id)}">${esc(k.name)}</a>
      <span class="work-meta">${[k.dates, k.scoring].filter(Boolean).map((m) => `<span>${esc(m)}</span>`).join("")}</span>
      ${k.row ? `<span>${inline(loc(k.row))}</span>` : ""}
      ${(k.mss || []).map((m) => `<span class="work-meta"><strong>${esc(tr("work_mss"))}</strong><span>${esc(loc(m.text))}</span>${(m.links || []).map(([text, url]) => out(url, text)).join("")}</span>`).join("")}
    </li>`).join("")}</ul></div>`;

  function entryHTML(e, type, opts = {}) {
    const notes = newNotes(e.id);
    const short = !!e.dossier && !opts.full;            // head entry on the Repertoire page: summary and list of works
    const kids = (short && groups[e.id]) || [];
    const skip = new Set();
    let figure = "", aside = "", main = "";

    if (type === "flutes") {
      const pic = photo(e.image, "wide");               // prehistoric finds have no drawing (drawing: null)
      const drawing = e.drawing ? `<figure class="wide">${H.illus.flute(e.drawing, { label: e.name })}<figcaption>${esc(tr("drawing_note"))}</figcaption></figure>` : "";
      figure = pic || drawing ? `<div class="figure-row${pic && drawing ? " two" : ""}">${pic}${drawing}</div>` : "";
      aside = facts([["period", esc(yearSpan(e))], ["origin", esc(e.origin)]]) + bullets(tr("features"), e.features);
      main = paras(loc(e.description), notes);
    } else if (type === "makers" || type === "flutists") {
      const wide = e.image && e.image.wide;             // a long instrument photo goes above the text
      if (wide) figure = photo(e.image, "wide");
      aside = (wide ? "" : photo(e.image)) +
        facts([["life", esc(e.dates)], ["place", esc(e.place)], ["roles", e.roles.map((r) => esc(tr("role_" + r))).join(", ")]]);
      main = paras(loc(e.bio), notes);
    } else if (type === "treatises") {
      aside = photo(e.image) + facts([["author", authorLink(e)], ["year", esc(e.start)], ["place", esc(e.place)], ["language", esc(e.language)]]);
      main = paras(loc(e.description), notes) + bullets(tr("contents"), e.contents);
    } else {
      [...(e.flutes || []), ...(groups[e.id] || []).map((k) => k.id)].forEach((id) => skip.add(id));
      aside = photo(e.image) +
        facts([["composer", esc(e.composer)], ["date", esc(e.dates)], ["place", esc(e.place)], ["scoring", esc(e.scoring)], ["kind", esc(tr("kind_" + e.kind))]]) +
        chipBlock(tr("playable_on"), e.flutes || []);
      main = paras(loc(short ? e.summary : e.description), notes);
      if (short) main += workList(kids) + `<p><a class="btn" href="${fileOf(e.dossier)}">${esc(tr("dd_" + e.dossier))}</a></p>`;
    }
    if (e.tips && !short) main += `<div class="box tips">${label(tr("tips"))}${paras(loc(e.tips), notes)}</div>`;
    if (e.curio && !short) main += `<div class="box">${label(tr("did_you_know"))}${paras(loc(e.curio), notes)}</div>`;

    // side column: references, connections, further reading
    let rail = refsHTML(notes) + relatedHTML(e, type, skip);
    const heard = (e.recordings || []).filter((id) => recs[id]);   // recordings that bear on this piece
    if (heard.length) rail += chipBlock(tr("rec_hear"), heard);
    const links = [];
    if (fcByTreatise[e.id]) links.push(`<a href="${href(fcByTreatise[e.id].id)}">${esc(tr("fc_see"))}</a>`);
    const rec = type === "flutists" && H.recordings.find((r) => r.person === e.id);
    if (rec) links.push(`<a href="${href(rec.id)}">${esc(tr("rec_hear"))}</a>`);
    (e.sources || []).forEach((s) => links.push(out(s.url, s.label)));
    if (e.wiki) links.push(out(`https://${lang}.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(e.wiki)}`, tr("wiki")));
    if (e.imslp) links.push(out(imslpUrl(e.imslp), type === "treatises" ? tr("imslp_t") : type === "repertoire" ? tr("imslp") : "IMSLP"));
    if (e.listen) links.push(out(`https://www.youtube.com/results?search_query=${encodeURIComponent(e.listen)}`, tr("listen")));
    if (links.length) rail += `<div class="related">${label(tr("further"))}<div class="link-list">${links.join("")}</div></div>`;

    // entries older than the map's first year are not drawn on it
    const onMap = e.start >= H.config.mapRange[0] ? `<a href="map.html?focus=${e.id}">${esc(tr("show_on_map"))}</a>` : "";

    return card({
      id: e.id, type, title: e.name, meta: metaOf(e, type), tagline: loc(e.tagline), open: opts.open, h: opts.h,
      search: [e, ...kids].map(searchOf).join(" "), own: kids.length ? searchOf(e) : "",
      body: `<div class="entry-grid${rail ? " has-rail" : ""}">${figure}<aside>${aside}</aside><div class="entry-main">${main}</div>${rail ? `<div class="entry-rail">${rail}</div>` : ""}</div>
        <p class="entry-actions">${onMap}${suggest(e.id)}</p>`
    });
  }
  const imslpUrl = (q) => `https://imslp.org/index.php?search=${encodeURIComponent(q)}`;

  /* ---------------- List pages ---------------- */
  const ERAS = H.eras.map((er) => ({ ...er, name: er.label[lang] || er.label.en }));
  const eraOf = (y) => ERAS.find((er) => y >= er.start && y < er.end) || ERAS[ERAS.length - 1];

  // Heading, search with period links, then rows ({ era, html }, already sorted) grouped by period.
  function listPage(app, page, rows, before = "", after = "") {
    const eras = [...new Set(rows.map((r) => r.era))];
    app.innerHTML = `<div class="wrap">${pageHead(page)}${before}
      <div class="toolbar">
        <input type="search" placeholder="${esc(tr("search"))}" aria-label="${esc(tr("search"))}">
        <span class="count" role="status"></span>
        <nav class="era-links" aria-label="${esc(tr("periods"))}">${eras.map((er) => `<a href="#era-${er.id}">${esc(er.name)}</a>`).join("")}</nav>
      </div>
      <div id="list">${eras.map((er) => `<section class="era-group"><h2 class="era" id="era-${er.id}">${esc(er.name)}</h2>${rows.filter((r) => r.era === er).map((r) => r.html).join("")}</section>`).join("")}</div>
      <p class="muted" id="noresults" hidden>${esc(tr("no_results"))}</p>${after}</div>`;

    const input = app.querySelector("input[type=search]");
    const all = [...app.querySelectorAll("#list .entry")];
    const filter = () => {
      const q = fold(input.value.trim());
      all.forEach((el) => (el.hidden = !!q && !matches(el.dataset.search, q)));
      // works folded inside a head entry: show the ones that match, and open it for them
      app.querySelectorAll(".entry[data-own]").forEach((head) => {
        const own = !q || matches(head.dataset.own, q);
        let hit = false;
        head.querySelectorAll(".worklist li").forEach((li) => { li.hidden = !(own || matches(li.dataset.search, q)); hit = hit || !li.hidden; });
        if (!own && hit) head.open = true;
      });
      app.querySelectorAll(".era-group").forEach((g) => (g.hidden = !g.querySelector(".entry:not([hidden])")));
      const n = all.filter((el) => !el.hidden).length;
      app.querySelector(".count").textContent = tr("count_of").replace("{n}", n).replace("{total}", all.length);
      app.querySelector("#noresults").hidden = n > 0;
    };
    input.addEventListener("input", filter);
    filter();
    // `toggle` does not bubble, hence the capture phase
    app.addEventListener("toggle", (ev) => { if (ev.target.classList.contains("entry") && ev.target.open) history.replaceState(null, "", "#" + ev.target.id); }, true);
    // an old link to a work that now lives on a deep-dive page (repertoire.html#bach-bwv1030) goes there
    const moved = location.hash.slice(1);
    if (diveOf[moved] && !document.getElementById(moved)) location.replace(diveOf[moved]);
  }

  const entryPage = (app, type) => listPage(app, type,
    entriesOf(type).filter((e) => !(e.group && groups[e.group])).map((e) => ({ era: eraOf(e.start), html: entryHTML(e, type) })));

  // arriving from another page jumps straight there; a link within the page scrolls
  function openFromHash(ev) {
    const el = document.getElementById(location.hash.slice(1));
    if (!el) return;
    for (let d = el.closest("details"); d; d = d.parentElement.closest("details")) d.open = true;
    el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
    setTimeout(() => el.scrollIntoView({ behavior: ev ? "smooth" : "instant" }), 30);
  }

  /* ---------------- Deep-dive pages (Mozart, Bach) ---------------- */
  function dossier(app, page) {
    const head = index[DIVE[page]].e;
    const works = groups[head.id] || [];
    const section = (id, title, data, tail = "") => {
      const notes = newNotes(id);
      return { id, title, html: `<section class="prose" id="${id}"><h2 class="era">${esc(title)}</h2>${paras(loc(data.text), notes)}${tail}${refsHTML(notes)}</section>` };
    };
    const c = head.cantatas;
    const sections = [
      head.buffardin && section("buffardin", tr("dd_buffardin"), head.buffardin),
      c && section("cantatas", tr("dd_cantatas"), c, `<p class="bwv-list">${c.bwv.map((n) => "BWV " + n).join(", ")}</p>
        <p class="link-list">${c.links.map(([text, url]) => out(url, text)).join("")}</p>`),
      head.news && section("news", tr("dd_news"), head.news)
    ].filter(Boolean);
    app.innerHTML = `<div class="wrap">${pageHead(page)}
      <p class="back-link"><a href="repertoire.html#${head.id}">${esc(tr("dd_back"))}</a></p>
      ${withToc([[head.id, head.short || head.name], ...works.map((w) => [w.id, w.short || w.name]), ...sections.map((s) => [s.id, s.title])],
        entryHTML(head, "repertoire", { full: true, open: true, h: 2 }) + `<h2 class="era">${esc(tr("dd_works"))}</h2>` +
        works.map((w) => entryHTML(w, "repertoire", { open: true })).join("") + sections.map((s) => s.html).join(""))}
    </div>`;
  }

  /* ---------------- Historical recordings ---------------- */
  // Tracks stored on this site have `file`; the others play from the archive that holds them (`ia: [item, file]` or `src`).
  const trackSrc = (tk) => tk.file || tk.src || `https://archive.org/download/${tk.ia[0]}/${encodeURIComponent(tk.ia[1])}`;
  const recYears = (r) => {
    const ys = r.tracks.flatMap((tk) => (String(tk.when).match(/\b1[89]\d\d\b/g) || []).map(Number));
    if (!ys.length) return "";
    const a = Math.min(...ys), b = Math.max(...ys);
    return a === b ? String(a) : `${a}–${b}`;
  };

  function trackHTML(tk) {
    // edition details (label, number, matrix, side) stay out of sight until asked for
    const detail = [tk.label, tk.matrix ? `${tr("rec_matrix")} ${tk.matrix}` : "", tk.disc].filter(Boolean);
    return `<li class="track">
      <strong>${esc(tk.title)}</strong>
      ${tk.by ? `<span>${esc(tk.by)}</span>` : ""}
      <span class="note">${esc(tk.when || "")}</span>
      <audio controls preload="none"><source src="${esc(trackSrc(tk))}" type="${tk.file ? "audio/mp4" : "audio/mpeg"}"></audio>
      <span class="note">${esc(tk.file ? tr("rec_on_site") : `${tr("rec_streams")} ${tk.host || "Internet Archive"}`)}</span>
      <details class="note"><summary>${esc(tr("rec_disc"))}</summary>
        ${detail.length ? `<p>${esc(detail.join(", "))}</p>` : ""}<p>${esc(tk.from || "")}</p>
        <p class="link-list">${(tk.links || []).map(([text, url]) => out(url, text)).join("")}</p></details>
    </li>`;
  }

  function recordingHTML(r) {
    const notes = newNotes(r.id);
    const years = recYears(r);
    const person = index[r.person] ? chipBlock(tr("nav_flutists"), [r.person]) : "";
    let main = paras(loc(r.bio), notes);
    if (r.listen) main += `<div class="box tips">${label(tr("rec_listen_for"))}${paras(loc(r.listen), notes)}</div>`;
    main += `${label(`${tr("rec_tracks")} (${r.tracks.length})`)}<ol class="tracks">${r.tracks.map(trackHTML).join("")}</ol>${refsHTML(notes)}`;
    const linked = (r.links || []).filter((id) => index[id] || recs[id]);
    if (linked.length) main += chipBlock(tr("related"), linked);
    return card({
      id: r.id, type: "recordings", title: r.name, tagline: loc(r.tagline),
      meta: [r.dates, r.place, years && `${tr("rec_recorded")} ${years}`],
      search: [r.name, r.place, loc(r.tagline), ...r.tracks.map((tk) => `${tk.title} ${tk.by || ""}`)].join(" "),
      body: `<div class="entry-grid"><aside>${facts([["life", esc(r.dates)], ["place", esc(r.place)], ["rec_recorded", esc(years)]])}${person}</aside><div class="entry-main">${main}</div></div>
        <p class="entry-actions">${suggest(r.id)}</p>`
    });
  }

  function recordings(app) {
    const X = H.recordingsExtra || {};
    const eras = ["acoustic", "electric"].map((id) => ({ id, name: tr("rec_era_" + id) }));
    const notes = newNotes("rec-extra");
    // pieces worth hearing that this page does not play: text plus a link to where they can be heard
    const wanted = (X.unavailable || []).map((o) => `<li>${inline(loc(o.text), notes)} ${(o.links || []).map(([text, url]) => out(url, text)).join(", ")}</li>`).join("");
    listPage(app, "recordings",
      H.recordings.slice().sort((a, b) => a.start - b.start).map((r) => ({ era: eras[r.start < 1925 ? 0 : 1], html: recordingHTML(r) })),
      `<section class="box prose">${label(tr("rec_note_title"))}<p>${esc(tr("rec_note"))}</p></section>`,
      `<section id="unavailable" class="prose">
        ${wanted ? `<h2>${esc(tr("rec_unavailable"))}</h2><ul>${wanted}</ul>${refsHTML(notes)}` : ""}
        ${label(tr("rec_further"))}<ul class="biblio">${(X.further || []).map((k) => `<li>${fullCite(k)}</li>`).join("")}</ul></section>`);
    // one recording at a time
    app.addEventListener("play", (ev) => app.querySelectorAll("audio").forEach((a) => { if (a !== ev.target) a.pause(); }), true);
  }

  /* ---------------- Fingering charts ---------------- */
  const capOf = (c) => (typeof c === "string" ? c : loc(c));   // printed titles are plain strings, the rest { en, fr, it }

  function fingeringHTML(f) {
    const t = index[f.treatise].e;
    const notes = newNotes(f.id);
    const gallery = `<div class="fc-gallery${f.images.length === 1 ? " one" : ""}">${f.images.map((im) => `
      <figure class="fc-fig${im.w / im.h > 1.25 ? " span" : ""}">
        <a href="${esc(im.url)}" target="_blank" rel="noopener" title="${esc(tr("fc_open"))}"><img src="assets/img/fingerings/${im.file}.jpg" width="${im.w}" height="${im.h}" alt="${esc(capOf(im.caption))}" loading="lazy" decoding="async"></a>
        <figcaption>${esc(capOf(im.caption))} <span class="credit">${esc(f.credit)}, ${out(im.url, tr("fc_open"))}</span></figcaption></figure>`).join("")}</div>`;
    const aside = facts([["fc_treatise", `<a class="xref t-treatises" href="${href(t.id)}">${esc(t.short || t.name)}</a>`], ["author", authorLink(t)],
      ["year", esc(t.start)], ["fc_edition", esc(f.edition)], ["fc_scan", esc(f.credit)]]);
    const main = paras(loc(f.note), notes) + refsHTML(notes) + chipBlock(tr("related"), [t.id, t.author].filter((id) => index[id]));
    return card({
      id: f.id, type: "fingerings", title: t.short || t.name, meta: metaOf(t, "treatises"), tagline: loc(f.tagline),
      search: [t.name, t.short, authorOf(t), t.place, loc(f.tagline), ...f.images.map((im) => capOf(im.caption))].join(" "),
      body: `${gallery}<div class="entry-grid"><aside>${aside}</aside><div class="entry-main">${main}</div></div><p class="entry-actions">${suggest(f.id)}</p>`
    });
  }

  function fingerings(app) {
    const missing = ((H.fingeringsExtra || {}).missing || []).filter((id) => index[id]).sort(byStart);
    listPage(app, "fingerings",
      fcs.slice().sort((a, b) => byStart(a.treatise, b.treatise)).map((f) => ({ era: eraOf(index[f.treatise].e.start), html: fingeringHTML(f) })),
      `<section class="box prose">${label(tr("fc_howto_title"))}<p>${esc(tr("fc_howto"))}</p></section>`,
      missing.length ? `<section id="missing" class="prose"><h2>${esc(tr("fc_missing_h"))}</h2>
        <p class="muted">${esc(tr("fc_missing_t"))} <a href="contact.html">${esc(tr("nav_contact"))}</a></p>
        <div class="chips">${missing.map((id) => chip(id)).join("")}</div></section>` : "");
  }

  /* ---------------- Home ---------------- */
  function home(app) {
    const lineup = [["renaissance-flute", "1500"], ["hotteterre-flute", "1680"], ["classical-keyed-flute", "1790"], ["boehm-1847", "1847"]];
    const curios = Object.values(index).filter(({ e }) => e.curio);
    app.innerHTML = `<div class="wrap">
      <section class="hero">
        <h1>${esc(tr("home_title"))}</h1>
        <p class="lede">${esc(tr("home_lede"))}</p>
        <div class="hero-actions">
          <button type="button" class="find-field" data-find>${ICON_SEARCH}${esc(tr("find_ph"))}</button>
          <a class="btn" href="map.html">${esc(tr("home_map_cta"))}</a>
          <a class="btn secondary" href="history.html">${esc(tr("home_history_cta"))}</a>
        </div>
      </section>
      <ul class="lineup">${lineup.map(([id, year]) => `<li><a href="${href(id)}"><span><strong>${year}</strong> ${esc(nameOf(id))}</span>${H.illus.flute(index[id].e.drawing, { label: nameOf(id) })}</a></li>`).join("")}</ul>
      <section class="motivation"><p>${esc(tr("home_p1"))}</p><p>${esc(tr("home_p2"))}</p></section>
      <h2>${esc(tr("home_explore"))}</h2>
      <div class="explore">${NAV.map((g) => `<section><h3>${esc(tr(g.page ? "nav_" + g.page : "navg_" + g.key))}</h3><ul>${(g.pages || [g.page]).map((p) =>
        `<li class="t-${p}"><a href="${fileOf(p)}">${esc(tr("nav_" + p))}</a><span>${esc(tr("navd_" + p))}</span></li>`).join("")}</ul></section>`).join("")}
      </div>
      <section class="box prose" id="curio"></section>
    </div>`;

    const box = app.querySelector("#curio");
    let i = Math.floor(Math.random() * curios.length);
    const show = () => {
      const { e } = curios[i % curios.length];
      box.innerHTML = `${label(tr("did_you_know"))}${paras(loc(e.curio))}<p class="chips">${chip(e.id)}<button type="button" class="chip">${esc(tr("another"))}</button></p>`;
    };
    box.addEventListener("click", (ev) => { if (ev.target.closest("button")) { i++; show(); box.querySelector("button").focus(); } });
    show();
  }

  /* ---------------- History and How they played ---------------- */
  function chapters(app, page) {
    const list = H[page];
    app.innerHTML = `<div class="wrap">${pageHead(page)}
      ${withToc(list.map((c) => [c.id, loc(c.title)]), list.map((c) => {
        const notes = newNotes(c.id);
        const ids = [...new Set(refsIn(c.body))].filter((id) => index[id]).sort(byStart);
        return `<section class="chapter" id="${c.id}">
          <p class="dates">${esc(c.dates)}</p><h2>${esc(loc(c.title))}</h2>
          ${photo(c.image, "chapter-photo")}${paras(loc(c.body), notes)}${refsHTML(notes)}
          <div class="chips">${ids.map((id) => chip(id)).join("")}</div></section>`;
      }).join(""))}
    </div>`;
  }

  /* ---------------- Contact and suggestions ---------------- */
  // No server: the form builds an e-mail in the visitor's mail app, or copies it for them.
  function contact(app) {
    const pre = new URLSearchParams(location.search).get("entry");
    const option = (value, text, on) => `<option value="${value}"${on ? " selected" : ""}>${esc(text)}</option>`;
    const entries = [
      ...TYPES.map((t) => [t, entriesOf(t).filter((e) => index[e.id].type === t).map((e) => e.id)]),
      ["recordings", H.recordings.map((r) => r.id)], ["fingerings", fcs.map((f) => f.id)]
    ].map(([t, ids]) => `<optgroup label="${esc(tr("nav_" + t))}">${ids.map((id) => option(id, nameOf(id), id === pre)).join("")}</optgroup>`).join("");

    app.innerHTML = `<div class="wrap">${pageHead("contact")}
      <form class="form">
        <div class="row2">
          <label><span>${esc(tr("f_name"))}</span><input name="name" autocomplete="name"></label>
          <label><span>${esc(tr("f_email"))}</span><input name="email" type="email" autocomplete="email"></label>
        </div>
        <div class="row2">
          <label><span>${esc(tr("f_type"))}</span><select name="type">${["new", "correction", "source", "other"].map((v) =>
            option(v, tr("t_" + v), v === "correction" && pre)).join("")}</select></label>
          <label><span>${esc(tr("f_entry"))}</span><select name="entry">${option("", tr("f_entry_none"))}${entries}</select></label>
        </div>
        <label><span>${esc(tr("f_message"))}</span><textarea name="message" required maxlength="4000" placeholder="${esc(tr("f_message_ph"))}"></textarea></label>
        <div class="form-actions">
          <button class="btn" type="submit">${esc(tr("f_send"))}</button>
          <button class="btn secondary" type="button" id="copy">${esc(tr("f_copy"))}</button>
          <a href="mailto:${esc(H.config.contactEmail)}">${esc(H.config.contactEmail)}</a>
        </div>
        <p class="muted" role="status"></p>
        <p class="muted">${esc(tr("f_note"))}</p>
      </form>
    </div>`;

    const form = app.querySelector("form");
    const compose = () => {
      const f = new FormData(form);
      const type = tr("t_" + f.get("type")), entry = f.get("entry");
      return {
        subject: `[${H.config.siteName}] ${type}${entry ? ": " + nameOf(entry) : ""}`,
        body: [`${tr("f_type")}: ${type}`,
          entry ? `${tr("f_entry")}: ${nameOf(entry)} (${new URL(href(entry), location.href).href})` : null,
          `${tr("f_name")}: ${f.get("name") || "-"}`, `${tr("f_email")}: ${f.get("email") || "-"}`, "", f.get("message")]
          .filter((line) => line !== null).join("\n")
      };
    };
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const m = compose();
      location.href = `mailto:${H.config.contactEmail}?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.body)}`;
    });
    app.querySelector("#copy").addEventListener("click", async () => {
      if (!form.reportValidity()) return;
      const m = compose();
      let key = "f_copied";
      try { await navigator.clipboard.writeText(`${H.config.contactEmail}\n${m.subject}\n\n${m.body}`); } catch (e) { key = "f_copy_failed"; }
      form.querySelector("[role=status]").textContent = tr(key).replace("{email}", H.config.contactEmail);
    });
  }

  /* ---------------- Credits ---------------- */
  function credits(app) {
    const C = H.credits;
    app.innerHTML = `<div class="wrap">${pageHead("credits")}
      <div class="credits">
        <figure><img src="${esc(C.photo)}" alt="${esc(C.name)}" width="640" height="960"></figure>
        <div class="prose">
          <h2>${esc(C.name)}</h2>
          ${paras(loc(C.bio))}
          <p><a class="btn secondary" href="${esc(C.website)}" target="_blank" rel="noopener">${esc(tr("credits_website"))}: ${esc(C.website.replace(/^https?:\/\/(www\.)?/, ""))}</a></p>
          <h3>${esc(tr("credits_about"))}</h3>
          <p>${esc(loc(C.about))}</p>
          <h3>${esc(tr("credits_instruments"))}</h3>
          <p class="chips">${C.instruments.map((id) => chip(id)).join("")}</p>
          <h3>${esc(tr("credits_sources"))}</h3>
          <p>${esc(loc(C.sourcesText))}</p>
          <section class="box tips" id="support">
            <h3>${esc(tr("support_title"))}</h3>
            <p>${esc(tr("support_text"))}</p>
            <p><a class="btn" href="${esc(H.config.donateUrl)}" target="_blank" rel="noopener">${esc(tr("support_btn"))} (${esc(H.config.donateLabel)})</a></p>
          </section>
        </div>
      </div>
    </div>`;
  }

  /* ---------------- Sources ---------------- */
  // Every text-bearing unit of the site: entries, chapters, recordings and charts.
  function textUnits() {
    const unit = (id, chipHTML, texts) => ({ id, chip: chipHTML, texts: texts.map(loc).filter(Boolean) });
    const pageChip = (url, cls, text) => `<a class="chip ${cls}" href="${url}">${esc(text)}</a>`;
    return [
      ...Object.values(index).map(({ e }) => unit(e.id, chip(e.id),
        [e.description, e.bio, e.tips, e.curio, e.cantatas && e.cantatas.text, e.buffardin && e.buffardin.text, e.news && e.news.text])),
      ...["history", "playing"].flatMap((p) => H[p].map((c) => unit(c.id, pageChip(`${p}.html#${c.id}`, "", loc(c.title)), [c.body]))),
      ...H.recordings.map((r) => unit(r.id, chip(r.id), [r.bio, r.listen])),
      ...fcs.map((f) => unit(f.id, chip(f.id, nameOf(f.treatise)), [f.note])),
      unit("rec-extra", pageChip("recordings.html#unavailable", "t-recordings", tr("rec_unavailable")), ((H.recordingsExtra || {}).unavailable || []).map((o) => o.text))
    ];
  }

  function sources(app) {
    const units = textUnits();
    const citedIn = table();                             // source key -> (unit id -> chip)
    const needs = [], uncited = [];
    units.forEach((u) => {
      const cs = u.texts.flatMap(citesIn);
      cs.forEach((c) => { if (c.key !== "?") (citedIn[c.key] = citedIn[c.key] || new Map()).set(u.id, u.chip); });
      if (cs.some((c) => c.key === "?")) needs.push(u);
      else if (!cs.length && u.texts.length) uncited.push(u);
    });
    const count = (k) => (citedIn[k] ? citedIn[k].size : 0);
    const used = (k) => count(k) ? `<details class="used"><summary>${esc(tr("src_used_in"))} (${count(k)})</summary><div class="chips">${[...citedIn[k].values()].join("")}</div></details>` : "";
    const bibList = (kind) => `<ul class="biblio">${Object.keys(H.bib).filter((k) => H.bib[k].kind === kind).sort((a, b) => count(b) - count(a))
      .map((k) => `<li id="src-${k}">${fullCite(k)}${H.bib[k].note ? `<p class="note">${esc(loc(H.bib[k].note))}</p>` : ""}${used(k)}</li>`).join("")}</ul>`;
    const treatises = entriesOf("treatises").map((e) =>
      `<li>${esc(authorOf(e))}, <a class="xref t-treatises" href="${href(e.id)}"><em>${esc(e.name)}</em></a> (${esc(e.place)}, ${e.start})</li>`).join("");
    // web pages linked from the entries for further reading, merged by address
    const byUrl = new Map();
    Object.values(index).forEach(({ e }) => (e.sources || []).forEach((src) => {
      if (!byUrl.has(src.url)) byUrl.set(src.url, { ...src, ids: [] });
      byUrl.get(src.url).ids.push(e.id);
    }));
    const pages = [...byUrl.values()].sort((a, b) => a.label.localeCompare(b.label)).map((src) =>
      `<li>${out(src.url, src.label)} <span class="chips">${src.ids.sort(byStart).map((id) => chip(id)).join("")}</span></li>`).join("");
    const toCheck = Object.keys(H.bib).filter((k) => H.bib[k].verify && citedIn[k]).map((k) => `<li>${fullCite(k)}</li>`).join("");
    const parts = [["secondary", "src_secondary"], ["primary", "src_primary"], ["online", "src_online"], ["verify", "src_verify"]];

    app.innerHTML = `<div class="wrap">${pageHead("sources")}
      ${withToc(parts.map(([id, key]) => [id, tr(key)]), `
        <section class="box prose">${label(tr("src_method"))}${paras(tr("src_method_text"))}</section>
        <h2 class="era" id="secondary">${esc(tr("src_secondary"))}</h2>${bibList("secondary")}
        <h2 class="era" id="primary">${esc(tr("src_primary"))}</h2><p class="muted">${esc(tr("src_primary_note"))}</p>${bibList("primary")}<ul class="biblio">${treatises}</ul>
        <h2 class="era" id="online">${esc(tr("src_online"))}</h2><p class="muted">${esc(tr("src_online_note"))}</p>${bibList("online")}
        <details class="used"><summary>${esc(tr("src_pages"))}</summary><ul class="biblio">${pages}</ul></details>
        <h2 class="era" id="verify">${esc(tr("src_verify"))}</h2><p class="muted">${esc(tr("src_verify_note"))}</p>
        ${needs.length ? `<h3>${esc(tr("src_needs"))}</h3><div class="chips">${needs.map((u) => u.chip).join("")}</div>` : ""}
        ${uncited.length ? `<h3>${esc(tr("src_uncited"))}</h3><div class="chips">${uncited.map((u) => u.chip).join("")}</div>` : ""}
        ${toCheck ? `<h3>${esc(tr("src_pages_pending"))}</h3><ul class="biblio">${toCheck}</ul>` : ""}`)}
    </div>`;
  }

  /* ---------------- Header, footer, site-wide search ---------------- */
  const ICON_SEARCH = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`;
  const LOGO = `<svg width="28" height="28" viewBox="0 0 30 30" aria-hidden="true"><g transform="rotate(-35 15 15)"><rect x="1" y="12.5" width="28" height="5" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="6" cy="15" r="1.2" fill="currentColor"/><circle cx="14" cy="15" r=".9" fill="currentColor"/><circle cx="17.5" cy="15" r=".9" fill="currentColor"/><circle cx="21" cy="15" r=".9" fill="currentColor"/></g></svg>`;

  function chrome(page) {
    const cur = DIVE[page] ? "repertoire" : page;        // a deep-dive page lights up its parent in the menu
    const here = (p) => (p === cur ? ' aria-current="page"' : "");
    const item = (p) => `<a class="nav-item t-${p}" href="${fileOf(p)}"${here(p)}><strong>${esc(tr("nav_" + p))}</strong><span>${esc(tr("navd_" + p))}</span></a>`;
    const group = (g) => g.page
      ? `<a class="nav-top" href="${fileOf(g.page)}"${here(g.page)}>${esc(tr("nav_" + g.page))}</a>`
      : `<details class="nav-group" name="menu"><summary class="nav-top${g.pages.includes(cur) ? " current" : ""}">${esc(tr("navg_" + g.key))}</summary><div class="nav-panel">${g.pages.map(item).join("")}</div></details>`;

    const head = document.getElementById("site-header");
    head.className = "site-header";
    head.innerHTML = `<a class="skip" href="#app">${esc(tr("skip"))}</a>
      <div class="header-row">
        <a class="brand" href="index.html">${LOGO}<span>${esc(H.config.siteName)}</span></a>
        <button type="button" class="find-btn" data-find aria-keyshortcuts="/">${ICON_SEARCH}<span>${esc(tr("find"))}</span></button>
        <button class="menu-btn" type="button" aria-expanded="false" aria-controls="site-nav">${esc(tr("menu"))}</button>
        <nav class="site-nav" id="site-nav" aria-label="${esc(tr("menu"))}">
          ${NAV.map(group).join("")}
          <div class="lang-switch" role="group" aria-label="Language">${LANGS.map((l) =>
            `<button type="button" data-lang="${l}" aria-pressed="${l === lang}">${l.toUpperCase()}</button>`).join("")}</div>
        </nav>
      </div>`;

    const nav = head.querySelector(".site-nav"), menuBtn = head.querySelector(".menu-btn");
    const closeGroups = () => nav.querySelectorAll("details[open]").forEach((d) => (d.open = false));
    const menu = (on) => {
      nav.classList.toggle("open", on);
      menuBtn.setAttribute("aria-expanded", on);
      const current = nav.querySelector("summary.current");
      if (on && current) current.parentElement.open = true;   // the drawer opens on the section you are in
    };
    menuBtn.addEventListener("click", () => menu(!nav.classList.contains("open")));
    document.addEventListener("click", (ev) => { if (!head.contains(ev.target)) closeGroups(); });
    document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") { closeGroups(); menu(false); } });
    nav.querySelector(".lang-switch").addEventListener("click", (ev) => {
      const l = ev.target.dataset.lang;
      if (!l) return;
      try { localStorage.setItem("hfp-lang", l); } catch (e) { /* ignore */ }
      const u = new URL(location.href);
      u.searchParams.set("lang", l);
      location.href = u;
    });

    const foot = document.getElementById("site-footer");
    foot.className = "site-footer wrap";
    foot.innerHTML = `<div class="support-band"><p>${esc(tr("support_band"))}</p>
        <a class="btn" href="${esc(H.config.donateUrl)}" target="_blank" rel="noopener">${esc(tr("support_btn"))} (${esc(H.config.donateLabel)})</a></div>
      <div class="foot-row"><span>${esc(H.config.siteName)}. ${esc(tr("footer"))}</span>
        <span class="link-list"><a href="contact.html">${esc(tr("nav_contact"))}</a><a href="#top">${esc(tr("to_top"))}</a></span></div>`;
    if (page !== "home") document.title = `${tr("nav_" + page)} · ${H.config.siteName}`;
  }

  // Every entry, chapter, recording and chart, from any page. Opens with the button, "/" or Ctrl/Cmd+K.
  function finder() {
    let rows, dialog, input, results;
    const row = (url, name, type, text) => ({ url, name, type, key: fold(name), text: fold(`${name} ${text} ${tr("nav_" + type)}`) });
    function build() {
      rows = [
        ...Object.values(index).map(({ e, type }) => row(href(e.id), e.name, type, searchOf(e))),
        ...["history", "playing"].flatMap((p) => H[p].map((c) => row(`${p}.html#${c.id}`, loc(c.title), p, ""))),
        ...H.recordings.map((r) => row(href(r.id), r.name, "recordings", r.tracks.map((tk) => tk.title).join(" "))),
        ...fcs.map((f) => row(href(f.id), nameOf(f.treatise), "fingerings", authorOf(index[f.treatise].e)))
      ];
      dialog = document.createElement("dialog");
      dialog.className = "finder";
      dialog.setAttribute("aria-label", tr("find"));
      dialog.innerHTML = `<div class="finder-bar"><input type="search" placeholder="${esc(tr("find_ph"))}" aria-label="${esc(tr("find"))}"><button type="button">${esc(tr("close"))}</button></div><ul aria-live="polite"></ul>`;
      document.body.append(dialog);
      input = dialog.querySelector("input");
      results = dialog.querySelector("ul");
      input.addEventListener("input", () => {
        const q = fold(input.value.trim());
        const hits = q ? rows.filter((r) => matches(r.text, q)).sort((a, b) => b.key.includes(q) - a.key.includes(q)).slice(0, 40) : [];
        results.innerHTML = hits.map((r) => `<li><a class="t-${r.type}" href="${r.url}"><strong>${esc(r.name)}</strong><span>${esc(tr("nav_" + r.type))}</span></a></li>`).join("")
          || (q ? `<li class="muted">${esc(tr("no_results"))}</li>` : "");
      });
      input.addEventListener("keydown", (ev) => { const first = results.querySelector("a"); if (ev.key === "Enter" && first) first.click(); });
      // close on: the button, a click on the backdrop, or a chosen result
      dialog.addEventListener("click", (ev) => { if (ev.target === dialog || ev.target.closest("button, a")) dialog.close(); });
    }
    const open = () => { if (!dialog) build(); if (!dialog.open) dialog.showModal(); input.select(); };
    document.addEventListener("click", (ev) => { if (ev.target.closest("[data-find]")) open(); });
    document.addEventListener("keydown", (ev) => {
      const typing = ev.target.closest?.("input, textarea, select");
      if ((ev.key === "/" && !typing) || (ev.key.toLowerCase() === "k" && (ev.metaKey || ev.ctrlKey))) { ev.preventDefault(); open(); }
    });
  }

  /* ---------------- Boot ---------------- */
  const page = document.body.dataset.page;
  const app = document.getElementById("app");
  document.body.classList.add("t-" + page);
  chrome(page);
  finder();
  if (TYPES.includes(page)) entryPage(app, page);
  else if (DIVE[page]) dossier(app, page);
  else if (page === "history" || page === "playing") chapters(app, page);
  else if (page === "map") H.renderMap(app, { index, graph, href, nameOf, tr, loc, esc, lanesOf, TYPES, pageHead, yearSpan, imslpUrl, eraLabel: (er) => er.label[lang] || er.label.en });
  else ({ home, sources, contact, recordings, fingerings, credits })[page](app);

  if (usedFallback && lang !== "en") {
    const head = app.querySelector(".page-head, .hero");
    if (head) head.insertAdjacentHTML("afterend", `<p class="fallback-note">${esc(tr("fallback"))}</p>`);
  }
  openFromHash();
  window.addEventListener("hashchange", openFromHash);
})();
