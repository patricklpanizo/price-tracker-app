/* Cigar Catalogue — every cigar comes from catalog/cigars.json in the private
   repository (photos in catalog/photos/). Nothing about a cigar is written here.
   `review` is always the owner's own words; `info` is always online research. */
"use strict";
window.CigarCatalogue = function ({ h, api, ApiError, b64enc, b64dec, flagOf, norm, isoToday, saveError, store, getCigars, setCigars }) {
  const FILE = "/contents/catalog/cigars.json";
  const PHOTO_CACHE = "cigar-photos";
  const STRENGTHS = ["Mild", "Medium", "Medium-Full", "Full"];
  const view = { q: "", country: "", strength: "", sort: localStorage.getItem("ft.cigarSort") || "name" };

  const infoOf = c => c.info || {};
  const researched = c => infoOf(c).status === "done";
  const countryOf = c => infoOf(c).country || c.country || "";
  const ccOf = c => infoOf(c).cc || c.cc || "";
  const vitolaOf = c => infoOf(c).vitola || c.vitola || "";
  const levelOf = c => STRENGTHS.indexOf(infoOf(c).strength) + 1;   // 0 = unknown
  const nameOf = c => [c.brand, c.name].filter(Boolean).join(" ");
  const listText = v => (Array.isArray(v) ? v.join(", ") : v) || "";
  const missing = c => h("span", { class: "cg-missing" }, researched(c) ? "Not found" : infoOf(c).status === "unidentified" ? "Unknown" : "Not researched yet");

  /* ── photos: private, so they are read with the key and kept on this phone ── */
  const urls = new Map();
  function photoUrl(path) {
    if (!urls.has(path)) urls.set(path, (async () => {
      const cache = "caches" in window ? await caches.open(PHOTO_CACHE).catch(() => null) : null;
      const key = `${location.origin}/_cigar/${encodeURIComponent(store.repo)}/${path}`;
      let res = cache && await cache.match(key);
      if (!res) {
        res = await fetch(`https://api.github.com/repos/${store.repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}`, {
          headers: { Authorization: `Bearer ${store.token}`, Accept: "application/vnd.github.raw+json", "X-GitHub-Api-Version": "2022-11-28" } });
        if (!res.ok) throw new ApiError(res.status, `GitHub answered ${res.status}`);
        if (cache) await cache.put(key, res.clone()).catch(() => {});
      }
      const type = /\.png$/i.test(path) ? "image/png" : /\.webp$/i.test(path) ? "image/webp" : "image/jpeg";
      return URL.createObjectURL(new Blob([await res.arrayBuffer()], { type }));
    })().catch(e => { urls.delete(path); throw e; }));
    return urls.get(path);
  }
  function forgetPhotos() {
    for (const p of urls.values()) p.then(u => URL.revokeObjectURL(u)).catch(() => {});
    urls.clear();
    if ("caches" in window) caches.delete(PHOTO_CACHE).catch(() => {});
  }
  function photo(c, path, cls) {
    const box = h("div", { class: "cg-photo " + (cls || "") });
    const blank = text => box.replaceChildren(h("div", { class: "cg-nophoto" }, cigarShape(infoOf(c)), h("span", null, text)));
    if (!path) { blank("No picture yet"); return box; }
    box.classList.add("loading");
    photoUrl(path).then(src => {
      box.classList.remove("loading");
      box.replaceChildren(h("img", { src, alt: `My photo of ${nameOf(c)}`, decoding: "async" }));
    }).catch(() => { box.classList.remove("loading"); blank("Picture unavailable"); });
    return box;
  }

  /* ── small visual pieces ─────────────────────────────────── */
  // drawn to proportion: length in inches, ring gauge in 64ths of an inch
  function cigarShape(info) {
    const len = info.length_in || 5.5, ring = info.ring || 50;
    return h("div", { class: "cg-shape", "aria-hidden": "true", style: `width:${Math.min(100, len / 8 * 100)}%;aspect-ratio:${(len / (ring / 64)).toFixed(2)}` }, h("i"), h("b"));
  }
  function strengthDots(c, big) {
    const n = levelOf(c);
    return h("span", { class: "cg-strength" + (big ? " big" : ""), role: "img", "aria-label": n ? `Strength: ${STRENGTHS[n - 1]}` : "Strength unknown" },
      ...STRENGTHS.map((s, i) => h("i", { class: i < n ? "on" : "" })));
  }
  const FLAVOURS = [[/coffee|espresso|mocha/, "☕"], [/chocolate|cocoa/, "🍫"], [/cedar|wood|oak/, "🪵"], [/pepper|spic|chil/, "🌶️"], [/nut|almond|cashew|hazel/, "🥜"],
    [/cream|butter|milk/, "🧈"], [/honey|caramel|molasses|sugar|sweet|toffee/, "🍯"], [/leather/, "👞"], [/earth|mineral|soil/, "⛰️"], [/citrus|orange|lemon/, "🍊"],
    [/cherry|berry|fruit|raisin|plum|fig/, "🍒"], [/floral|flower/, "🌸"], [/grass|hay|herb|tea/, "🌿"], [/bread|toast|biscuit/, "🍞"], [/vanilla/, "🍦"], [/smok|char/, "💨"], [/cinnamon|clove|nutmeg/, "🧂"]];
  const flavourIcon = t => (FLAVOURS.find(([re]) => re.test(t.toLowerCase())) || [0, "🍂"])[1];
  const tags = (list, cls) => h("div", { class: "cg-tags" }, ...list.map(t => h("span", { class: "cg-tag " + (cls || "") }, `${flavourIcon(t)} ${t}`)));
  const PAIR = { whisky: "🥃", bourbon: "🥃", rum: "🥃", cognac: "🥃", wine: "🍷", port: "🍷", beer: "🍺", cocktail: "🍸", champagne: "🥂", coffee: "☕", tea: "🍵", soft: "🥤", food: "🍽️", chocolate: "🍫", cheese: "🧀", fruit: "🍇" };
  const PAIR_GROUPS = [["In the glass", ["whisky", "bourbon", "rum", "cognac", "wine", "port", "beer", "cocktail", "champagne"]], ["Coffee & no alcohol", ["coffee", "tea", "soft"]], ["On the plate", ["food", "chocolate", "cheese", "fruit"]]];

  /* ── catalogue ───────────────────────────────────────────── */
  function filtered() {
    const q = norm(view.q.trim());
    const by = { name: () => 0, country: (a, b) => (countryOf(a) || "\uffff").localeCompare(countryOf(b) || "\uffff"), strength: (a, b) => (levelOf(a) || 9) - (levelOf(b) || 9) };
    return getCigars().filter(c => (!q || q.split(/\s+/).every(w => norm(nameOf(c)).includes(w))) &&
      (!view.country || countryOf(c) === view.country) && (!view.strength || infoOf(c).strength === view.strength))
      .sort((a, b) => (by[view.sort] || by.name)(a, b) || nameOf(a).localeCompare(nameOf(b)));
  }

  function card(c) {
    const review = (c.review && c.review.text) || "";
    return h("button", { class: "cg-card", type: "button", "data-id": c.id, onclick: () => openCigar(c.id) },
      photo(c, (c.photos || [])[0]),
      h("span", { class: "cg-card-body" },
        c.brand ? h("span", { class: "cg-brand" }, c.brand) : null,
        h("strong", { class: "cg-name" }, c.name || c.brand),
        h("span", { class: "cg-line" }, countryOf(c) ? `${flagOf(ccOf(c))} ${countryOf(c)}` : "Country unknown"),
        h("span", { class: "cg-line" }, strengthDots(c), " ", infoOf(c).strength || "—"),
        vitolaOf(c) ? h("span", { class: "cg-line" }, vitolaOf(c)) : null,
        review ? h("span", { class: "cg-excerpt" }, `“${review}”`) : h("span", { class: "cg-excerpt none" }, "No review written yet")));
  }

  function grid() {
    const list = filtered();
    return h("div", { id: "cg-results" },
      h("p", { class: "cg-count", "aria-live": "polite" }, `${list.length} ${list.length === 1 ? "cigar" : "cigars"}`),
      list.length ? h("div", { class: "cg-grid" }, ...list.map(card))
        : h("div", { class: "card cg-empty" }, h("h2", null, "Nothing matches"), h("p", { class: "muted" }, "Try another name, or clear the filters."),
          h("button", { class: "btn", onclick: () => { Object.assign(view, { q: "", country: "", strength: "" }); refreshView(); } }, "Clear filters")));
  }
  let refreshView = () => {};
  const updateGrid = () => { const old = document.getElementById("cg-results"); if (old) old.replaceWith(grid()); };

  function render(container, rerender) {
    refreshView = rerender;
    const all = getCigars();
    const active = document.activeElement, typing = active && active.id === "cg-search" ? active.selectionStart : null;
    const countries = [...new Set(all.map(countryOf).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    if (view.country && !countries.includes(view.country)) view.country = "";
    const out = [h("section", { class: "cg-hero" },
      h("p", { class: "cg-kicker" }, "Tasting journal"),
      h("h2", null, "Cigars I have smoked"),
      all.length ? h("p", { class: "cg-stats" }, `${all.length} ${all.length === 1 ? "cigar" : "cigars"}`,
        countries.length ? ` · ${countries.length} ${countries.length === 1 ? "country" : "countries"}` : "",
        ` · ${all.filter(c => c.review && c.review.text).length} reviewed`) : h("p", { class: "cg-stats" }, "Your impressions, your photos, and what each cigar is about."),
      h("button", { class: "btn primary", onclick: () => openEditor() }, "Add a cigar"))];
    if (!all.length) {
      out.push(h("div", { class: "card cg-empty" }, cigarShape({}), h("h2", null, "The humidor is empty"),
        h("p", { class: "muted" }, "Add your first cigar with a photo and your own review. Everything you save stays in your private repository.")));
    } else {
      const select = (label, key, options) => h("label", { class: "cg-select" }, h("span", null, label),
        h("select", { onchange: e => { view[key] = e.target.value; if (key === "sort") localStorage.setItem("ft.cigarSort", view.sort); updateGrid(); } },
          ...options.map(([v, l]) => h("option", { value: v, selected: view[key] === v ? "" : null }, l))));
      const search = h("input", { id: "cg-search", type: "search", placeholder: "Search by name or brand", "aria-label": "Search cigars by name or brand", autocomplete: "off", spellcheck: "false",
        oninput: e => { view.q = e.target.value; updateGrid(); } });
      search.value = view.q;
      out.push(h("div", { class: "cg-tools" }, search, h("div", { class: "cg-selects" },
        select("Country", "country", [["", "All"], ...countries.map(c => [c, c])]),
        select("Strength", "strength", [["", "All"], ...STRENGTHS.map(s => [s, s])]),
        select("Sort by", "sort", [["name", "A to Z"], ["country", "Country"], ["strength", "Strength"]]))), grid());
    }
    container.replaceChildren(...out);
    if (typing != null) { const s = document.getElementById("cg-search"); if (s) { s.focus(); s.setSelectionRange(typing, typing); } }
  }

  /* ── one cigar ───────────────────────────────────────────── */
  const dialog = () => document.getElementById("cigar-dialog");
  function openCigar(id) {
    const c = getCigars().find(x => x.id === id);
    if (!c) return;
    const i = infoOf(c), dlg = dialog(), done = researched(c);
    const section = (n, title, ...kids) => h("section", { class: "cg-sec" }, h("h3", null, h("span", { class: "cg-num" }, n), title), ...kids);
    const fact = (k, v) => h("div", { class: "cg-fact" }, h("dt", null, k), h("dd", null, v || missing(c)));
    const para = (k, v) => h("div", { class: "cg-para" }, h("h4", null, k), h("p", null, v || missing(c)));
    const size = [i.length_in ? `${i.length_in}″${i.length_mm ? ` (${i.length_mm} mm)` : ""}` : null, i.ring ? `ring ${i.ring}` : null].filter(Boolean).join(" × ");
    const photos = c.photos || [];
    const pairs = i.pairings || [], f = i.flavor || {}, s = i.smoking || {};
    const safe = (i.sources || []).filter(x => /^https?:\/\//i.test(x.url));
    const strengthNow = levelOf(c);

    dlg.replaceChildren(
      h("button", { type: "button", class: "dlg-close", "aria-label": "Close", onclick: () => dlg.close() }, "✕"),
      h("div", { class: "cg-gallery" }, ...(photos.length ? photos : [null]).map(p => photo(c, p, "large"))),
      h("div", { class: "cg-page" },
        h("header", { class: "cg-head" }, c.brand ? h("p", { class: "cg-brand" }, c.brand) : null, h("h2", null, c.name || c.brand),
          h("p", { class: "cg-line" }, [countryOf(c) && `${flagOf(ccOf(c))} ${countryOf(c)}`, vitolaOf(c)].filter(Boolean).join(" · "))),

        section(1, "Cigar overview",
          h("dl", { class: "cg-facts" }, fact("Manufacturer", i.manufacturer), fact("Country", countryOf(c) && `${flagOf(ccOf(c))} ${countryOf(c)}`),
            fact("Vitola", vitolaOf(c)), fact("Size", size), fact("Smoking time", i.smoking_time)),
          h("div", { class: "cg-true" }, cigarShape(i), h("span", null, i.length_in && i.ring ? "Drawn in proportion" : "Size not known, so this is only a sketch")),
          h("div", { class: "cg-leaves" }, ...[["Wrapper", i.wrapper], ["Binder", i.binder], ["Filler", i.filler]].map(([k, v]) =>
            h("div", { class: "cg-leaf " + k.toLowerCase() }, h("span", null, k), h("strong", null, listText(v) || missing(c)))))),

        h("section", { class: "cg-sec cg-mine" }, h("h3", null, h("span", { class: "cg-num" }, 2), "My personal review"),
          c.review && c.review.text ? h("blockquote", null, c.review.text) : h("p", { class: "cg-missing" }, "You haven't written a review for this one."),
          c.review && c.review.price_note ? h("p", { class: "cg-price" }, h("span", null, "Price I noted"), " ", h("strong", null, c.review.price_note)) : null,
          h("p", { class: "cg-sign" }, ["My own words", c.smoked_on && `smoked ${new Date(c.smoked_on + "T12:00").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`].filter(Boolean).join(" · ")),
          h("button", { class: "btn small", onclick: () => openEditor(c) }, "Edit my entry")),

        h("p", { class: "cg-divider" }, done ? "From here on: online research, not my tasting" : i.status === "unidentified" ? "Not identified, so not researched" : "Online research for this cigar hasn't been done yet"),
        i.id_note ? h("p", { class: "cg-idnote" }, i.id_note) : null,
        ...(!done ? [] : [
          section(3, "Flavor & tasting notes",
            f.main && f.main.length ? [h("h4", null, "Main notes"), tags(f.main)] : para("Main notes"),
            f.secondary && f.secondary.length ? [h("h4", null, "Secondary notes"), tags(f.secondary, "soft")] : para("Secondary notes"),
            para("How it evolves", f.evolution), para("Aroma", listText(f.aroma)), para("Overall profile", f.profile)),
          section(4, "Strength & smoking characteristics",
            h("div", { class: "cg-scale" }, strengthDots(c, true), h("div", { class: "cg-scale-labels", "aria-hidden": "true" },
              ...STRENGTHS.map((x, n) => h("span", { class: n + 1 === strengthNow ? "on" : "" }, x)))),
            h("dl", { class: "cg-facts" }, fact("Strength", i.strength), fact("Body", i.body), fact("Complexity", i.complexity)),
            para("Draw and burn", s.draw_burn), para("Overall experience", s.overall)),
          section(5, "Pairing recommendations", pairs.length ? PAIR_GROUPS.flatMap(([title, kinds]) => {
            const g = pairs.filter(p => kinds.includes(p.kind));
            return g.length ? [h("h4", null, title), h("ul", { class: "cg-pairs" }, ...g.map(p => h("li", null, h("span", { "aria-hidden": "true" }, PAIR[p.kind]), h("div", null, h("strong", null, p.name), h("p", null, p.why)))))] : [];
          }) : para("Pairings"), pairs.length && i.pairing_note ? h("p", { class: "muted small" }, i.pairing_note) : null),
          section(6, "Background & interesting facts", para("History", i.history),
            i.facts && i.facts.length ? h("ul", { class: "cg-list" }, ...i.facts.map(x => h("li", null, x))) : null,
            h("h4", null, "Awards"), i.awards && i.awards.length ? h("ul", { class: "cg-list" }, ...i.awards.map(x => h("li", null, x))) : h("p", { class: "cg-missing" }, "None found")),
          section(7, "Sources & references",
            i.unverified && i.unverified.length ? h("div", { class: "cg-unverified" }, h("h4", null, "Couldn't be verified"), h("ul", { class: "cg-list" }, ...i.unverified.map(x => h("li", null, x)))) : null,
            h("h4", null, "Where this comes from"),
            safe.length ? h("ol", { class: "cg-sources" }, ...safe.map(x => h("li", null, h("a", { href: x.url, target: "_blank", rel: "noopener" }, x.title || x.url)))) : h("p", { class: "cg-missing" }, "No sources recorded"),
            i.checked ? h("p", { class: "muted small" }, `Researched on ${new Date(i.checked + "T12:00").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`) : null)])));
    if (!dlg.open) dlg.showModal();
    dlg.scrollTop = 0;
  }

  /* ── add / edit (saved to the private repository) ────────── */
  async function change(edit, message) {
    for (let attempt = 0; ; attempt++) {
      let sha, json = { version: 1, cigars: [] };
      try { const j = JSON.parse(await api(FILE, false)); sha = j.sha; json = JSON.parse(b64dec(j.content)); }
      catch (e) { if (!(e instanceof ApiError && e.status === 404)) throw e; }
      edit(json.cigars);
      try {
        await api(FILE, false, "PUT", { message, content: b64enc(JSON.stringify(json, null, 2) + "\n"), ...(sha ? { sha } : {}) });
        setCigars(json);
        return;
      } catch (e) {
        if (e instanceof ApiError && (e.status === 409 || e.status === 422) && attempt === 0) continue;  // changed meanwhile
        throw e;
      }
    }
  }
  // resized through a canvas, which also drops the location stored inside phone photos
  async function shrink(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image(); img.src = url; await img.decode();
      const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
      const cv = document.createElement("canvas");
      cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
      cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
      return cv.toDataURL("image/jpeg", 0.85).split(",")[1];
    } catch { throw new Error(`“${file.name}” isn't a picture this phone can open`); }
    finally { URL.revokeObjectURL(url); }
  }
  const slug = s => norm(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "cigar";

  function openEditor(c) {
    const dlg = dialog(), editing = !!c;
    const text = (value, attrs) => { const n = h("input", { type: "text", autocomplete: "off", maxlength: "80", ...attrs }); n.value = value || ""; return n; };
    const field = (label, input, hint) => h("label", null, label, input, hint ? h("span", { class: "hint" }, hint) : null);
    const brand = text(c && c.brand, { placeholder: "e.g. the name on the band" }), name = text(c && c.name, { placeholder: "Line or model" });
    const vitola = text(c && vitolaOf(c), { placeholder: "e.g. Robusto" });
    const day = h("input", { type: "date", max: isoToday() }); day.value = (c && c.smoked_on) || "";
    const review = h("textarea", { rows: "6", placeholder: "What you tasted and thought, in your own words" }); review.value = (c && c.review && c.review.text) || "";
    const files = h("input", { type: "file", accept: "image/*", multiple: "" });
    const err = h("p", { class: "error", role: "alert" });
    const label = editing ? "Save changes" : "Add to catalogue";
    const save = h("button", { type: "submit", class: "btn primary" }, label);
    const done = id => { dlg.close(); refreshView(); if (id) openCigar(id); };
    const form = h("form", { onsubmit: async e => {
      e.preventDefault();
      const b = brand.value.trim(), n = name.value.trim();
      if (!b && !n) { err.textContent = "Write the brand or the name of the cigar."; return; }
      save.disabled = true; save.textContent = "Saving…"; err.textContent = "";
      try {
        const id = editing ? c.id : `${slug(`${b} ${n}`)}-${Date.now().toString(36)}`;
        const added = [];
        for (const [k, file] of [...files.files].entries()) {
          save.textContent = `Saving picture ${k + 1} of ${files.files.length}…`;
          const path = `catalog/photos/${id}-${Date.now().toString(36)}${k}.jpg`;
          await api(`/contents/${path}`, false, "PUT", { message: "App: cigar picture", content: await shrink(file) });
          added.push(path);
        }
        await change(list => {
          let x = list.find(y => y.id === id);
          if (!x) { x = { id, added: isoToday(), photos: [], info: { status: "pending" } }; list.push(x); }
          Object.assign(x, { brand: b, name: n, review: { ...(x.review || {}), text: review.value.trim() }, photos: [...(x.photos || []), ...added] });
          if (vitola.value.trim() !== vitolaOf(x)) { x.vitola = vitola.value.trim(); if (x.info) delete x.info.vitola; }
          if (day.value) x.smoked_on = day.value; else delete x.smoked_on;
        }, editing ? "App: edit a cigar" : "App: add a cigar");
        done(id);
      } catch (e2) { err.textContent = e2 instanceof ApiError ? saveError(e2) : (e2.message || String(e2)); }
      finally { save.disabled = false; save.textContent = label; }
    } }, h("h2", null, editing ? "Edit my entry" : "Add a cigar"),
      field("Brand", brand), field("Cigar", name),
      h("div", { class: "grid2" }, field("Size (vitola)", vitola), field("Smoked on", day)),
      field("My review", review), field(editing ? "Add pictures" : "Pictures", files),
      err, save,
      editing ? h("button", { type: "button", class: "btn danger", onclick: async () => {
        if (!confirm(`Remove ${nameOf(c)} and your review from the catalogue?`)) return;
        try { await change(list => { const k = list.findIndex(y => y.id === c.id); if (k >= 0) list.splice(k, 1); }, "App: remove a cigar"); done(); }
        catch (e2) { err.textContent = saveError(e2); }
      } }, "Remove from catalogue") : null);
    dlg.replaceChildren(h("button", { type: "button", class: "dlg-close", "aria-label": "Close", onclick: () => dlg.close() }, "✕"), form);
    if (!dlg.open) dlg.showModal();
    dlg.scrollTop = 0;
  }

  return { render, forgetPhotos };
};
