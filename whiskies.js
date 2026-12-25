/* Whiskey Catalogue (with a few cognacs and rums) — every bottle comes from catalog/whiskies.json in the private
   repository (photos in catalog/photos/), and bottles to suggest from
   catalog/whisky-ideas.json. Nothing about a whiskey is written here.
   `review` is always the owner's own words and rating; `basics` is what the owner
   typed from the label; `info` is always online research. */
"use strict";
window.WhiskeyCatalogue = function ({ h: make, kit, ApiError, flagOf, norm, isoToday, saveError, getWhiskies, getIdeas, setWhiskies }) {
  const h = (tag, attrs, ...kids) => make(tag, attrs, ...kids.flat(Infinity));   // groups inside groups are fine
  const T = window.WhiskyTaste, FILE = "/contents/catalog/whiskies.json";
  const change = kit.listFile(FILE, "whiskies", setWhiskies);
  const PAGES = [["catalogue", "Catalogue"], ["map", "Map"], ["ranking", "Ranking"], ["taste", "My taste"], ["next", "Try next"]];
  const CATEGORIES = ["Single Malt", "Blended Malt", "Blended Scotch", "Blended Whisky", "Single Grain", "Single Pot Still", "Blended Irish", "Bourbon", "Tennessee", "Rye", "Canadian"];
  const SPIRITS = { whiskey: ["Whiskey", "whiskey", "whiskies"], cognac: ["Cognac", "cognac", "cognacs"], rum: ["Rum", "rum", "rums"], calvados: ["Calvados", "calvados", "calvados"], other: ["Other", "other bottle", "other bottles"] };
  const OTHER_CATEGORIES = { cognac: ["VS Cognac", "VSOP Cognac", "XO Cognac", "Extra Cognac"], calvados: ["Calvados"], rum: ["Aged Rum", "Solera Rum", "Overproof Rum", "Blended Rum", "Single Estate Rum", "White Rum", "Agricole Rum", "Cachaça"], other: ["Brandy", "Armagnac", "Tequila", "Mezcal"] };
  const COUNTRIES = [["Scotland", "GB-SCT"], ["Ireland", "IE"], ["Northern Ireland", "GB-NIR"], ["United States", "US"], ["Japan", "JP"], ["Canada", "CA"], ["Brazil", "BR"], ["India", "IN"], ["Taiwan", "TW"], ["Australia", "AU"], ["England", "GB-ENG"], ["Wales", "GB-WLS"], ["Sweden", "SE"], ["France", "FR"], ["Germany", "DE"], ["Argentina", "AR"], ["South Africa", "ZA"], ["Israel", "IL"], ["Switzerland", "CH"], ["Barbados", "BB"], ["Jamaica", "JM"], ["Cuba", "CU"], ["Guatemala", "GT"], ["Venezuela", "VE"], ["Dominican Republic", "DO"], ["Nicaragua", "NI"], ["Panama", "PA"], ["Guyana", "GY"], ["Trinidad and Tobago", "TT"], ["Martinique", "MQ"], ["Colombia", "CO"], ["Spain", "ES"], ["Mexico", "MX"]];
  const SCALE = ["", "Very poor", "Very poor", "Below average", "Below average", "Average", "Average", "Very good", "Very good", "Outstanding", "Outstanding"];
  const NONE = { q: "", spirit: "", country: "", region: "", category: "", distillery: "", age: "", abv: "", flavour: "", peat: "", rating: "" };
  const view = { ...NONE, page: localStorage.getItem("ft.wkPage") || "catalogue", sort: localStorage.getItem("ft.wkSort") || "name", rank: "rating", dim: "category", open: "", filters: false };

  /* ── reading a whiskey ───────────────────────────────────── */
  const infoOf = w => w.info || {}, reviewOf = w => w.review || {}, F = T.facts, ratingOf = T.ratingOf, nameOf = T.nameOf;
  const spiritOf = T.spiritOf, isWhiskey = T.isWhiskey;
  const countText = l => Object.entries(SPIRITS).map(([k, [, a, b]]) => [l.filter(w => spiritOf(w) === k).length, a, b]).filter(x => x[0]).map(([n, a, b]) => many(n, a, b)).join(" · ") || "0 bottles";
  const done = w => infoOf(w).status === "done";
  const listText = v => (Array.isArray(v) ? v.join(", ") : v) || "";
  const num = n => String(Math.round(n * 10) / 10), one = n => n.toFixed(1);
  const many = (n, a = "whiskey", b = "whiskies") => `${n} ${n === 1 ? a : b}`;
  const ageText = f => f.age != null ? `${num(f.age)} years` : f.nas ? "No age stated" : "";
  const dateText = d => new Date(d + "T12:00").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const missing = w => h("span", { class: "cg-missing" }, done(w) ? "Not found" : infoOf(w).status === "unidentified" ? "Unknown" : "Not researched yet");
  const flag = cc => { const sub = /^GB-(SCT|ENG|WLS)$/.exec(cc || ""); return sub ? "🏴" + [...`gb${sub[1].toLowerCase()}`].map(c => String.fromCodePoint(0xE0000 + c.charCodeAt(0))).join("") + "\u{E007F}" : cc ? flagOf(cc.slice(0, 2)) : ""; };
  const place = f => f.country ? `${flag(f.cc)} ${[f.region, f.country].filter(Boolean).join(", ")}`.trim() : f.region;

  /* ── small visual pieces ─────────────────────────────────── */
  const drawing = document.createElement("template");
  drawing.innerHTML = '<svg viewBox="0 0 60 120" aria-hidden="true"><path d="M23 4h14v8H23z" fill="#8d6528"/><path d="M25 12h10v22c0 6 13 9 13 20v56a6 6 0 0 1-6 6H18a6 6 0 0 1-6-6V54c0-11 13-14 13-20z" fill="#7a4a1f"/><path d="M12 66h36v32H12z" fill="#e2c485"/><path d="M20 76h20M24 84h12" stroke="#6d1f2c" stroke-width="2.4" stroke-linecap="round"/></svg>';
  const bottle = () => h("span", { class: "wk-bottle" }, drawing.content.cloneNode(true));
  function photo(w, path, cls) {
    const box = h("div", { class: "cg-photo " + (cls || "") });
    const blank = text => box.replaceChildren(h("div", { class: "cg-nophoto" }, bottle(), h("span", null, text)));
    if (!path) { blank("No picture yet"); return box; }
    box.classList.add("loading");
    kit.photoUrl(path).then(src => { box.classList.remove("loading"); box.replaceChildren(h("img", { src, alt: `My photo of ${nameOf(w)}`, decoding: "async" })); })
      .catch(() => { box.classList.remove("loading"); blank("Picture unavailable"); });
    return box;
  }
  const medal = r => h("span", { class: "wk-medal" + (r >= 9 ? " top" : ""), "aria-label": `My rating: ${num(r)} out of 10` }, h("b", null, num(r)), h("small", null, "/10"));
  const tags = (list, cls) => h("div", { class: "cg-tags" }, ...list.map(t => h("span", { class: "cg-tag " + (cls || "") }, `${T.iconOf((T.TAGS.includes(t) && t) || T.mentioned(t)[0])} ${t}`)));
  const badge = c => h("span", { class: "wk-conf " + c.toLowerCase() }, c);
  const LEVELS = [["alcohol", "Alcohol feel", ["Gentle", "Soft", "Moderate", "Warm", "Hot"]], ["body", "Body", T.BODY.slice(1)], ["peat", "Peat", ["Trace", "Light", "Medium", "Strong", "Very strong"]], ["smoke", "Smoke", ["Trace", "Light", "Medium", "Strong", "Very strong"]], ["cask", "Cask influence", ["Slight", "Light", "Medium", "Strong", "Dominant"]], ["complexity", "Complexity", ["Simple", "Straightforward", "Layered", "Complex", "Very complex"]]];
  function level(w, key, label, names) {
    const v = (infoOf(w).levels || {})[key], text = v === 0 ? "None" : v ? names[v - 1] : null;
    return h("div", { class: "wk-level" }, h("span", null, label), h("span", { class: "wk-steps", "aria-hidden": "true" }, ...names.map((_, i) => h("i", { class: i < (v || 0) ? "on" : "" }))), h("strong", null, text || missing(w)));
  }
  function levels(w) {   // known ones as meters, the rest in one line
    const all = LEVELS.filter(l => isWhiskey(w) || !["peat", "smoke"].includes(l[0])), known = all.filter(l => (infoOf(w).levels || {})[l[0]] != null), rest = all.filter(l => !known.includes(l)).map(l => l[1].toLowerCase());
    return [known.length ? h("div", { class: "wk-levels" }, ...known.map(l => level(w, ...l))) : null, rest.length ? h("p", { class: "cg-missing" }, `No reliable description found for ${T.and(rest)}.`) : null];
  }
  // a row in any chart: tapping it lists the whiskies behind the number
  function bars(id, rows, { max, value, width, label }) {
    return h("ul", { class: "wk-bars" }, ...rows.map(r => {
      const key = `${id}|${r.value}`, open = view.open === key;
      return h("li", { class: open ? "open" : "" }, h("button", { type: "button", "aria-expanded": String(open), "data-bar": key, "aria-label": `${r.value}: ${label(r)}`, title: label(r),
        onclick: () => { view.open = open ? "" : key; const y = scrollY; refreshView(); scrollTo(0, y); const again = document.querySelector(`[data-bar="${CSS.escape(key)}"]`); if (again) again.focus({ preventScroll: true }); } },
        h("span", { class: "wk-bar-name" }, r.value), h("span", { class: "wk-track" }, width(r) == null ? null : h("i", { style: `width:${Math.max(1.5, width(r) / max * 100)}%` })), h("span", { class: "wk-bar-value" }, value(r))),
        open ? h("div", { class: "wk-behind" }, ...r.items.slice().sort((x, y) => (ratingOf(y) || 0) - (ratingOf(x) || 0)).map(whiskeyLink)) : null);
    }));
  }
  const whiskeyLink = w => h("button", { type: "button", class: "wk-link", onclick: () => openWhiskey(w.id) }, nameOf(w), ratingOf(w) != null ? h("b", null, num(ratingOf(w))) : null);

  /* ── catalogue ───────────────────────────────────────────── */
  const facets = w => T.features(w);
  function filtered() {
    const q = norm(view.q.trim()).split(/\s+/).filter(Boolean);
    const last = v => v || "\uffff";
    const by = { name: () => 0, country: (a, b) => last(F(a).country).localeCompare(last(F(b).country)), region: (a, b) => last(F(a).region).localeCompare(last(F(b).region)),
      age: (a, b) => (F(b).age ?? -1) - (F(a).age ?? -1), abv: (a, b) => (F(b).abv ?? -1) - (F(a).abv ?? -1), rating: (a, b) => (ratingOf(b) ?? -1) - (ratingOf(a) ?? -1) };
    return getWhiskies().filter(w => {
      const x = facets(w), f = F(w), r = ratingOf(w);
      if (q.length) { const hay = norm([nameOf(w), f.distillery, f.country, f.region, f.category, SPIRITS[spiritOf(w)][0], ...x.flavour].join(" ")); if (!q.every(t => hay.includes(t))) return false; }
      if (view.spirit && spiritOf(w) !== view.spirit) return false;
      for (const d of ["country", "region", "category", "distillery", "age", "abv", "flavour", "peat"]) if (view[d] && !x[d].includes(view[d])) return false;
      if (view.rating === "none") return r == null;
      return !view.rating || (r != null && r >= Number(view.rating));
    }).sort((a, b) => (by[view.sort] || by.name)(a, b) || nameOf(a).localeCompare(nameOf(b)));
  }
  function card(w) {
    const f = F(w), r = ratingOf(w), text = reviewOf(w).text || "";
    return h("button", { class: "cg-card wk-card" + (r >= 9 ? " top" : ""), type: "button", "data-id": w.id, onclick: () => openWhiskey(w.id) },
      photo(w, (w.photos || [])[0]), r != null ? medal(r) : null,
      h("span", { class: "cg-card-body" },
        w.brand ? h("span", { class: "cg-brand" }, w.brand) : null, h("strong", { class: "cg-name" }, w.name || w.brand),
        h("span", { class: "cg-line" }, place(f) || "Origin not recorded"), f.category ? h("span", { class: "cg-line" }, f.category) : null,
        h("span", { class: "cg-line" }, [ageText(f), f.abv != null && `${num(f.abv)}%`].filter(Boolean).join(" · ") || "Age and ABV not recorded"),
        text ? h("span", { class: "cg-excerpt" }, `“${text}”`) : h("span", { class: "cg-excerpt none" }, "No review written yet")));
  }
  const activeFilters = () => Object.keys(NONE).filter(k => k !== "q" && k !== "spirit" && view[k]).length;
  function grid() {
    const list = filtered();
    return h("div", { id: "wk-results" }, h("p", { class: "cg-count", "aria-live": "polite" }, countText(list)),
      list.length ? h("div", { class: "cg-grid" }, ...list.map(card)) : h("div", { class: "card cg-empty" }, h("h2", null, "Nothing matches"), h("p", { class: "muted" }, "Try another word, or clear the filters."),
        h("button", { class: "btn", onclick: () => { Object.assign(view, NONE); refreshView(); } }, "Clear filters")));
  }
  let refreshView = () => {};
  function updateGrid() {
    const old = document.getElementById("wk-results"); if (old) old.replaceWith(grid());
    const n = activeFilters(), s = document.getElementById("wk-filter-count"); if (s) s.textContent = n ? `Filters (${n})` : "Filters";
  }
  function catalogue(all) {
    const values = d => { const order = T.analyse(all).groups[d].map(g => g.value); return ["age", "abv", "peat"].includes(d) ? order : order.sort((a, b) => a.localeCompare(b)); };
    const select = (label, key, options) => h("label", { class: "cg-select" }, h("span", null, label), h("select", { "data-key": key, onchange: e => { view[key] = e.target.value; if (key === "sort") localStorage.setItem("ft.wkSort", view.sort); updateGrid(); } },
      ...options.map(([v, l]) => h("option", { value: v, selected: view[key] === v ? "" : null }, l))));
    const facet = (label, d, any = "All") => { const v = values(d); if (view[d] && !v.includes(view[d])) view[d] = ""; return select(label, d, [["", any], ...v.map(x => [x, x])]); };
    const search = h("input", { id: "wk-search", type: "search", placeholder: "Name, distillery, place or flavor", "aria-label": "Search by name, distillery, country, region or flavor", autocomplete: "off", spellcheck: "false", oninput: e => { view.q = e.target.value; updateGrid(); } });
    search.value = view.q;
    const boxes = [facet("Country", "country"), facet("Region", "region"), facet("Category", "category"), facet("Distillery", "distillery"), facet("Age", "age"), facet("Alcohol", "abv"), facet("Flavor", "flavour"), facet("Peat", "peat"),
      select("My rating", "rating", [["", "All"], ["9", "9 or more"], ["8", "8 or more"], ["7", "7 or more"], ["5", "5 or more"], ["none", "Not rated yet"]])];
    const n = activeFilters(), types = Object.keys(SPIRITS).filter(k => all.some(w => spiritOf(w) === k));
    if (view.spirit && !types.includes(view.spirit)) view.spirit = "";
    const kinds = types.length < 2 ? null : h("div", { class: "wk-chips wk-types", role: "group", "aria-label": "Type of bottle" }, ...[["", "All"], ...types.map(k => [k, SPIRITS[k][0]])].map(([k, l]) => h("button", { type: "button", "data-spirit": k || "all", "aria-pressed": String(view.spirit === k), onclick: () => { view.spirit = k; refreshView(); } }, l)));
    return [h("div", { class: "cg-tools" }, kinds, search,
      select("Sort by", "sort", [["name", "A to Z"], ["rating", "My rating, best first"], ["country", "Country"], ["region", "Region"], ["age", "Age, oldest first"], ["abv", "ABV, strongest first"]]),
      h("details", { class: "wk-filters", open: view.filters ? "" : null, ontoggle: e => { view.filters = e.target.open; } }, h("summary", { id: "wk-filter-count" }, n ? `Filters (${n})` : "Filters"), h("div", { class: "cg-selects" }, ...boxes),
        h("button", { class: "btn small", onclick: () => { Object.assign(view, NONE); refreshView(); } }, "Clear filters"))), grid()];
  }

  /* ── ranking ─────────────────────────────────────────────── */
  function ranking(all) {
    const a = T.analyse(all), rest = all.filter(w => ratingOf(w) == null).sort((x, y) => nameOf(x).localeCompare(nameOf(y)));
    const position = w => 1 + a.rated.filter(x => ratingOf(x) > ratingOf(w)).length;   // equal ratings share a place
    const row = w => { const r = ratingOf(w), f = F(w);
      return h("li", null, h("button", { type: "button", class: "wk-rank" + (r != null && position(w) <= 3 ? " podium" : ""), onclick: () => openWhiskey(w.id) }, h("span", { class: "wk-pos" }, r == null ? "–" : position(w)), photo(w, (w.photos || [])[0], "thumb"),
        h("span", { class: "wk-rank-text" }, h("strong", null, nameOf(w)), h("span", null, [f.distillery !== w.brand && f.distillery, f.region || f.country, f.category].filter(Boolean).join(" · "))), r == null ? h("span", { class: "wk-rate-me" }, "Rate it") : medal(r))); };
    const keyOf = { country: w => F(w).country, region: w => F(w).region, distillery: w => F(w).distillery, category: w => F(w).category, spirit: w => SPIRITS[spiritOf(w)][0] }[view.rank];
    const body = [];
    if (!a.rated.length) body.push(h("div", { class: "card cg-empty" }, h("h2", null, "No ratings yet"), h("p", { class: "muted" }, "Open a bottle and tap a number from 1 to 10. The ranking builds itself.")));
    else if (!keyOf) body.push(h("ol", { class: "wk-ranks" }, ...a.ranking.map(row)));
    else {
      const map = new Map(); for (const w of a.ranking) { const k = keyOf(w) || "Not recorded"; (map.get(k) || map.set(k, []).get(k)).push(w); }
      const avg = l => l.reduce((s, w) => s + ratingOf(w), 0) / l.length;
      for (const [k, l] of [...map].sort((x, y) => avg(y[1]) - avg(x[1]))) body.push(h("h3", { class: "wk-group" }, k, h("span", null, `average ${one(avg(l))}`, l.length < 3 ? ` · only ${l.length}` : ` · ${l.length} rated`)), h("ol", { class: "wk-ranks" }, ...l.map(row)));
    }
    return [a.rated.length ? h("div", { class: "cg-tools" }, h("label", { class: "cg-select" }, h("span", null, "Arrange by"), h("select", { onchange: e => { view.rank = e.target.value; refreshView(); } },
      ...[["rating", "My rating"], ["country", "Country"], ["region", "Region"], ["distillery", "Distillery"], ["category", "Category"], ["spirit", "Type"]].map(([v, l]) => h("option", { value: v, selected: view.rank === v ? "" : null }, l))))) : null,
      a.rated.length && a.rated.length < 5 ? h("p", { class: "cg-idnote" }, `Only ${a.rated.length} rated so far, so this order can still change a lot.`) : null,
      ...body, rest.length ? h("h3", { class: "wk-group" }, "Not rated yet", h("span", null, rest.length)) : null, rest.length ? h("ol", { class: "wk-ranks" }, ...rest.map(row)) : null];
  }

  /* ── My Whiskey Preferences ──────────────────────────────── */
  const block = (title, hint, ...kids) => h("section", { class: "cg-sec wk-block" }, h("h3", null, title), hint ? h("p", { class: "muted small" }, hint) : null, ...kids);
  const others = all => { const l = all.filter(w => !isWhiskey(w)); return l.length ? h("p", { class: "cg-idnote" }, `Only whiskies count here, so ${countText(l).replace(/ · (?=[^·]*$)/, " and ").replaceAll(" · ", ", ")} ${l.length === 1 ? "is" : "are"} left out. ${l.length === 1 ? "It still appears" : "They still appear"} in the catalogue and the ranking.`) : null; };
  function taste(everything) {
    const all = everything.filter(isWhiskey);
    const a = T.analyse(all, getIdeas()), s = a.summary, out = [others(everything)].filter(Boolean);
    const tile = (label, value, note) => h("div", { class: "wk-tile" }, h("span", null, label), h("strong", null, value), note ? h("small", null, note) : null);
    const best = a.ranking[0], worst = a.ranking[a.ranking.length - 1];
    out.push(h("section", { class: "cg-mine wk-palate" }, h("h3", null, "My palate in words"),
      s.established.length ? [h("p", { class: "wk-kind" }, "Established"), h("p", { class: "wk-prose" }, s.established.join(" "))] : null,
      s.preliminary.length ? [h("p", { class: "wk-kind" }, "Still preliminary"), h("p", { class: "wk-prose soft" }, s.preliminary.join(" "))] : null,
      !s.established.length && !s.preliminary.length ? h("p", { class: "wk-prose soft" }, a.ready ? "No pattern is clear yet: your scores don't point in one direction." : "Not enough to say anything about your palate yet.") : null, h("p", { class: "cg-sign" }, s.note)));
    out.push(h("div", { class: "wk-tiles" }, tile("Tasted", a.total), tile("Rated", a.rated.length), tile("My average", a.average == null ? "–" : one(a.average), a.rated.length && a.rated.length < 5 ? "few ratings" : null), tile("Countries", a.groups.country.length)));
    if (best) out.push(h("div", { class: "wk-ends" }, h("div", null, h("span", null, "Highest rated"), whiskeyLink(best)), worst !== best ? h("div", null, h("span", null, "Lowest rated"), whiskeyLink(worst)) : null));

    out.push(block("Preference profile", "Strong: at least 4 whiskies pointing the same way. Emerging: 2 or 3. Undetermined: not enough to tell.",
      h("dl", { class: "wk-profile" }, ...a.profile.map(p => h("div", null, h("dt", null, p.topic), h("dd", null, p.text && p.confidence !== "Undetermined" ? h("strong", null, p.text) : h("span", { class: "cg-missing" }, "No clear preference"), p.text && p.confidence !== "Undetermined" ? h("small", null, p.why) : null), badge(p.confidence))))));

    const LOOK = { consistent: ["Consistently enjoyed", "yes"], occasional: ["Sometimes enjoyed", "some"], mixed: ["Mixed or neutral", "mixed"], disliked: ["Not for me", "no"], "no verdict": ["Tasted, not judged", "open"], unexplored: ["Not explored yet", "new"] };
    out.push(block("Flavor map", "Built from flavors you marked as liked or disliked (full weight) and from the flavors of whiskies you rated 7 or more, or 4 or less (half weight).",
      h("ul", { class: "wk-key" }, ...Object.values(LOOK).map(([l, c]) => h("li", null, h("i", { class: "wk-mark " + c, "aria-hidden": "true" }), l))),
      h("div", { class: "wk-map" }, ...T.FAMILIES.map(fam => h("div", { class: "wk-family" }, h("h4", null, fam), h("div", null, ...a.flavours.filter(f => f.family === fam).map(f => h("span", { class: "wk-fl " + LOOK[f.state][1], title: `${f.tag}: ${LOOK[f.state][0].toLowerCase()}${f.n ? `, ${f.good} good and ${f.bad} bad out of ${f.n}` : ""}` }, h("i", { class: "wk-mark " + LOOK[f.state][1], "aria-hidden": "true" }), f.tag, h("span", { class: "sr" }, `: ${LOOK[f.state][0]}`), f.n ? h("small", null, `${f.good}/${f.n}`) : null)))))),
      h("p", { class: "muted small" }, "The small number is how many of the whiskies with that flavor went well."),
      a.combinations.length ? [h("h4", null, "Combinations that work for me"), h("ul", { class: "cg-list" }, ...a.combinations.map(c => h("li", null, h("strong", null, c.tags.join(" + ")), ` — average ${one(c.average)} over ${c.rated}${c.rated < 3 ? " (few)" : ""}`)))] : null));

    const reach = Math.max(1, ...a.drivers.map(d => Math.abs(d.effect)));
    out.push(block("What drives my ratings", "How far each trait sits above or below your own average. Things that go together aren't always the cause: if most of your sherry-cask whiskies are also from one region, both will show up.",
      a.drivers.length ? [h("ul", { class: "wk-key" }, h("li", null, h("i", { class: "wk-swatch up" }), "Above my average"), h("li", null, h("i", { class: "wk-swatch down" }), "Below my average")),
        h("ul", { class: "wk-div" }, ...a.drivers.map(d => h("li", { title: `${d.value}: average ${one(d.average)} over ${d.rated} rated` }, h("span", { class: "wk-div-name" }, h("small", null, d.label), d.value),
          h("span", { class: "wk-div-track", "aria-hidden": "true" }, h("i", { class: d.effect > 0 ? "up" : "down", style: `width:${Math.abs(d.effect) / reach * 50}%` })), h("span", { class: "wk-div-value" }, h("strong", null, one(d.average)), h("small", null, `${d.rated} rated`)), badge(d.confidence)))),
        h("p", { class: "muted small" }, `Your overall average is ${one(a.average)}. Small groups are deliberately pulled towards it, so one unusual whiskey can't decide the picture.`)]
        : h("p", { class: "cg-missing" }, a.rated.length < 5 ? `Needs at least 5 ratings; you have ${a.rated.length}.` : "Nothing stands out yet: no trait is clearly above or below your average.")));

    if (a.extremes) out.push(block("My best against my least favorite", `The ${a.extremes.top.length} highest and ${a.extremes.low.length} lowest rated. The bars show how many of each have the flavor.`,
      h("ul", { class: "wk-key" }, h("li", null, h("i", { class: "wk-swatch up" }), "Highest rated"), h("li", null, h("i", { class: "wk-swatch down" }), "Lowest rated")),
      h("ul", { class: "wk-versus" }, ...a.extremes.rows.map(r => { const t = Math.round(r.top * a.extremes.top.length), l = Math.round(r.low * a.extremes.low.length);
        return h("li", null, h("span", null, r.tag), h("div", null, h("span", { class: "wk-track" }, r.top ? h("i", { style: `width:${r.top * 100}%` }) : null), h("b", null, t)), h("div", { class: "low" }, h("span", { class: "wk-track" }, r.low ? h("i", { style: `width:${r.low * 100}%` }) : null), h("b", null, l))); }))));

    const label = T.DIMS.find(d => d[0] === view.dim)[1], rows = a.groups[view.dim], top = view.dim === "distillery" || view.dim === "flavour" ? rows.slice(0, 12) : rows, unknown = all.filter(w => !T.features(w)[view.dim].some(Boolean)).length;
    const rated = top.filter(g => g.rated).sort((x, y) => ["age", "abv", "body", "peat"].includes(view.dim) ? 0 : y.average - x.average);
    out.push(block("The numbers", "Choose what to look at. Tap a bar to see the whiskies behind it.",
      h("div", { class: "wk-chips", role: "group", "aria-label": "Look at" }, ...T.DIMS.map(([d, l]) => h("button", { type: "button", "aria-pressed": String(view.dim === d), onclick: () => { view.dim = d; view.open = ""; const y = scrollY; refreshView(); scrollTo(0, y); } }, l))),
      h("div", { class: "wk-pair" },
        h("div", null, h("h4", null, `${label}: how many I've tasted`), top.length ? bars("n", top, { max: Math.max(...top.map(g => g.count)), width: g => g.count, value: g => g.count, label: g => many(g.count) }) : h("p", { class: "cg-missing" }, "Not recorded yet"),
          top.length < rows.length ? h("p", { class: "muted small" }, `Showing the 12 most frequent of ${rows.length}.`) : null, unknown ? h("p", { class: "muted small" }, `Not recorded for ${many(unknown)}.`) : null),
        h("div", null, h("h4", null, `${label}: my average rating`), rated.length ? bars("r", rated, { max: 10, width: g => g.average, value: g => [one(g.average), g.rated < 3 ? h("small", null, `only ${g.rated}`) : null], label: g => `average ${one(g.average)} out of 10, ${g.rated} rated` }) : h("p", { class: "cg-missing" }, "No ratings yet")))));

    if (a.rated.length) { const hist = Array.from({ length: 10 }, (_, i) => { const items = a.rated.filter(w => Math.min(10, Math.floor(ratingOf(w))) === i + 1); return { n: i + 1, items }; }), max = Math.max(...hist.map(x => x.items.length));
      out.push(block("How I use the scale", null, h("div", { class: "wk-hist", role: "img", "aria-label": hist.filter(x => x.items.length).map(x => `${x.items.length} rated ${x.n}`).join(", ") }, ...hist.map(x => h("div", { title: `${x.n} — ${SCALE[x.n].toLowerCase()}: ${many(x.items.length)}` }, h("b", null, x.items.length || ""), h("i", { style: `height:${x.items.length / max * 90}px` }), h("span", null, x.n)))),
        h("p", { class: "muted small" }, "1–2 very poor, 3–4 below average, 5–6 average, 7–8 very good, 9–10 outstanding."))); }
    return out;
  }

  /* ── what to try next ────────────────────────────────────── */
  function ideaCard(s, kind) {
    const i = s.idea, near = s.near, key = i.id, why = [];
    if (kind === "closest" && near) { const shared = i.tags.filter(t => T.features(near).flavour.includes(t)); why.push(`Closest to ${nameOf(near)}${ratingOf(near) != null ? `, which you rated ${num(ratingOf(near))}` : ""}${shared.length ? `: they share ${T.and(shared.slice(0, 3)).toLowerCase()}` : ""}.`); }
    if (kind === "gems") why.push(`${i.gem}.`);
    if (kind === "novelty") why.push(`Something new: ${T.and(s.novelty)}.`);
    if (kind === "benchmark") why.push(`A reference for ${i.benchmark}.`);
    const line = (k, v) => v ? h("p", null, h("b", null, k), " ", v) : null;
    return h("details", { class: "wk-idea", "data-idea": key }, h("summary", null, h("span", { class: "wk-idea-head" }, h("strong", null, i.name), h("span", { class: "cg-line" }, [`${flag(i.cc)} ${i.region}`, i.category].join(" · ")), h("span", { class: "cg-line" }, [i.age ? `${i.age} years` : "No age stated", `${num(i.abv)}%`].join(" · ")), h("span", { class: "wk-why" }, why[0]), i.caution ? h("span", { class: "wk-caution" }, i.caution) : null)),
      h("div", { class: "wk-idea-body" }, tags(i.tags, "soft"), line("Tastes like:", i.notes), line("Casks:", `${i.cask_text}.`), line("Distillery:", `${i.distillery}, ${i.country}.`),
        s.like && s.like.length ? line("You may appreciate:", `${T.and(s.like.slice(0, 4)).toLowerCase()}, which went well for you before.`) : null,
        near && kind !== "closest" ? line("Reminds of:", `${nameOf(near)}${ratingOf(near) != null ? ` (you gave it ${num(ratingOf(near))})` : ""}.`) : null,
        kind !== "novelty" && s.novelty && s.novelty.length ? line("New for you:", `${T.and(s.novelty)}.`) : s.newTags && s.newTags.length && kind ? line("Flavors you haven't recorded:", `${T.and(s.newTags).toLowerCase()}.`) : null,
        s.avoid && s.avoid.length ? line("Careful:", `it has ${T.and(s.avoid).toLowerCase()}, which you tend not to enjoy.`) : null,
        line("Price abroad:", i.price ? `${i.price}. Prices in Brazil will differ.` : "no reliable price found."), line("Availability:", `${i.availability}.`),
        h("p", { class: "wk-src" }, "Sources: ", ...i.sources.filter(x => /^https?:\/\//i.test(x.url)).flatMap((x, n) => [n ? ", " : "", h("a", { href: x.url, target: "_blank", rel: "noopener" }, x.title)])),
        h("button", { type: "button", class: "btn small", onclick: () => openEditor(null, i) }, "I've tasted this one")));
  }
  function next(all) {
    const ideas = getIdeas(), a = T.analyse(all.filter(isWhiskey), ideas), r = a.recommendations, out = [h("p", { class: "wk-label" }, "Suggestions only: you haven't tasted these.")];
    if (!ideas.length) return [h("p", { class: "cg-missing" }, "The list of suggestions couldn't be loaded. Refresh to try again.")];
    const group = (title, hint, list, kind) => list.length ? block(title, hint, h("div", { class: "wk-ideas" }, ...list.map(s => ideaCard(s, kind)))) : null;
    if (!r.ready) out.push(h("p", { class: "cg-idnote" }, `These aren't personal yet. Once 3 whiskies have a rating or flavors marked as liked or disliked, suggestions follow your taste. You have ${a.verdicts}.`), group("Classics to start from", "Well-known references, each for a different style.", r.benchmark, "benchmark"));
    else {
      if (a.preliminary) out.push(h("p", { class: "cg-idnote" }, `Based on ${a.verdicts} whiskies, so treat these as first guesses. They get better with every rating.`));
      out.push(group("Closest matches", "Most like the ones you enjoyed.", r.closest, "closest"), group("Hidden gems", "Less famous bottles that fit your taste.", r.gems, "gems"),
        group("New experiences", "Different on purpose, without flavors you dislike.", r.novelty, "novelty"), group("Benchmark whiskies", "References worth knowing, best fit first.", r.benchmark, "benchmark"));
      if (a.explore.length) out.push(block("Unexplored territory", "Places and styles you haven't recorded, with a good first bottle.", h("ul", { class: "wk-explore" }, ...a.explore.map(e => h("li", null, h("small", null, e.label), h("strong", null, e.value), h("span", null, `Start with ${T.and(e.picks.map(p => p.idea.name)).replace(" and ", " or ")}`))))));
    }
    out.push(h("p", { class: "muted small" }, `Chosen from ${ideas.length} researched bottles, checked in December 2026. Prices and stock change.`));
    return out;
  }

  /* ── map of Scotland (whisky-map.js) ─────────────────────── */
  const scotland = window.WhiskyMap({ h, norm, T, many, getIdeas, openWhiskey: id => openWhiskey(id), photo });
  function mapButton(w) {   // only for a Scottish whiskey whose distillery is on the map
    if (!isWhiskey(w) || F(w).cc !== "GB-SCT") return null;
    const slot = h("div", { class: "wm-goto" });
    scotland.load().then(() => { const d = scotland.find(w); if (d) slot.append(h("button", { type: "button", class: "btn small", onclick: () => { dialog().close(); scotland.show(d); view.page = "map"; localStorage.setItem("ft.wkPage", "map"); refreshView(); scrollTo(0, 0); } }, "See it on the map")); }).catch(() => {});
    return slot;
  }

  /* ── the page ────────────────────────────────────────────── */
  function render(container, rerender) {
    refreshView = rerender;
    const all = getWhiskies(), active = document.activeElement, typing = active && active.id === "wk-search" ? active.selectionStart : null;
    if (!PAGES.some(p => p[0] === view.page)) view.page = "catalogue";
    const go = p => { view.page = p; view.open = ""; localStorage.setItem("ft.wkPage", p); refreshView(); };
    const HEAD = { catalogue: ["Tasting journal", "Bottles I have tasted"], ranking: ["My ratings", "Favorites ranking"], taste: ["From my reviews and ratings only", "My Whiskey Preferences"], next: ["Recommendations", "What to try next"], map: ["Where they come from", "Whisky map of Scotland"] }[view.page];
    const countries = new Set(all.map(w => F(w).country).filter(Boolean)).size, rated = all.filter(w => ratingOf(w) != null).length;
    const out = [h("nav", { class: "wk-pages", "aria-label": "Whiskey Catalogue" }, ...PAGES.map(([k, l]) => h("button", { type: "button", "aria-current": view.page === k ? "page" : null, onclick: () => go(k) }, l))),
      h("section", { class: "cg-hero" }, h("p", { class: "cg-kicker" }, HEAD[0]), h("h2", null, HEAD[1]),
        view.page === "catalogue" ? [h("p", { class: "cg-stats" }, all.length ? `${countText(all)}${countries ? ` · ${countries} ${countries === 1 ? "country" : "countries"}` : ""} · ${rated} rated` : "Your impressions, your photos, and the story of each bottle."), h("button", { class: "btn primary", onclick: () => openEditor() }, "Add a bottle")] : null)];
    if (view.page === "next") out.push(...next(all));
    else if (view.page === "map") out.push(scotland.render(all));
    else if (!all.length) out.push(h("div", { class: "card cg-empty" }, bottle(), h("h2", null, "The shelf is empty"), h("p", { class: "muted" }, view.page === "catalogue" ? "Add your first bottle with a photo, your own review and a rating. Everything you save stays in your private repository." : "This fills itself as you add whiskies and rate them.")));
    else if (view.page === "taste" && !all.some(isWhiskey)) out.push(others(all));
    else out.push(...{ catalogue, ranking, taste }[view.page](all));
    container.replaceChildren(h("div", { class: "wk" }, ...out));
    if (typing != null) { const s = document.getElementById("wk-search"); if (s) { s.focus(); s.setSelectionRange(typing, typing); } }
  }

  /* ── one whiskey ─────────────────────────────────────────── */
  const dialog = () => document.getElementById("whiskey-dialog");
  const PAIR = { cheese: "🧀", chocolate: "🍫", meat: "🥩", seafood: "🦪", dessert: "🍰", food: "🍽️", fruit: "🍇", coffee: "☕", tea: "🍵", cocktail: "🍸", water: "💧", beer: "🍺" };
  const PAIR_GROUPS = [["On the plate", ["cheese", "chocolate", "meat", "seafood", "dessert", "food", "fruit"]], ["In the glass", ["coffee", "tea", "cocktail", "water", "beer"]]];
  function rater(w) {   // tap a number to save it; tap the same number again to clear it
    const now = ratingOf(w), note = h("p", { class: "wk-rate-note", role: "status" }, now == null ? "Not rated. Tap a number from 1 to 10." : `${num(now)} — ${SCALE[Math.floor(now)].toLowerCase()}. Tap ${Number.isInteger(now) ? "it again to clear, or another to change" : "a number to change it"}.`);
    const row = h("div", { class: "wk-rate", role: "group", "aria-label": "My rating, 1 to 10" }, ...Array.from({ length: 10 }, (_, i) => i + 1).map(n => h("button", { type: "button", "aria-pressed": String(now != null && Math.floor(now) === n), "aria-label": `${n} — ${SCALE[n]}`, onclick: async () => {
      const value = now === n ? null : n;
      row.querySelectorAll("button").forEach(b => { b.disabled = true; }); note.textContent = "Saving…";
      try { await change(list => { const x = list.find(y => y.id === w.id); if (!x) throw new Error("This bottle is no longer in the catalogue"); x.review = { ...(x.review || {}), rating: value }; }, "App: rate a whiskey"); refreshView(); const top = dialog().scrollTop; openWhiskey(w.id); dialog().scrollTop = top; }
      catch (e) { row.querySelectorAll("button").forEach(b => { b.disabled = false; }); note.textContent = e instanceof ApiError ? saveError(e) : e.message || String(e); note.classList.add("error"); }
    } }, n)));
    return [row, note];
  }
  function openWhiskey(id) {
    const w = getWhiskies().find(x => x.id === id);
    if (!w) return;
    const i = infoOf(w), f = F(w), r = reviewOf(w), dlg = dialog(), ready = done(w), o = T.wordsOf(w), rating = ratingOf(w);
    let n = 0;
    const section = (title, ...kids) => h("section", { class: "cg-sec" }, h("h3", null, h("span", { class: "cg-num" }, ++n), title), ...kids);
    const fact = (k, v) => h("div", { class: "cg-fact" }, h("dt", null, k), h("dd", null, v || missing(w)));
    const para = (k, v) => h("div", { class: "cg-para" }, h("h4", null, k), h("p", null, v || missing(w)));
    const opt = (k, v) => v && v.length ? para(k, listText(v)) : null;
    const yes = (v, a, b) => v === true ? a : v === false ? b : null;
    const nose = i.nose || {}, palate = i.palate || {}, finish = i.finish || {}, p = i.production || {}, s = i.history || {}, pairs = i.pairings || [];
    const photos = w.photos || [], safe = (i.sources || []).filter(x => /^https?:\/\//i.test(x.url));
    const notes = (title, main, second, rest) => [h("h4", { class: "wk-stage" }, title), main && main.length ? tags(main) : rest ? null : h("p", null, missing(w)), second && second.length ? tags(second, "soft") : null, rest ? h("p", { class: "wk-after" }, rest) : null];

    dlg.replaceChildren(
      h("button", { type: "button", class: "dlg-close", "aria-label": "Close", onclick: () => dlg.close() }, "✕"),
      h("div", { class: "cg-gallery" }, ...(photos.length ? photos : [null]).map(x => photo(w, x, "large"))),
      h("div", { class: "cg-page" },
        h("header", { class: "cg-head wk-head" }, h("div", null, w.brand ? h("p", { class: "cg-brand" }, w.brand) : null, h("h2", null, w.name || w.brand), h("p", { class: "cg-line" }, [place(f), f.category, ageText(f), f.abv != null && `${num(f.abv)}%`].filter(Boolean).join(" · "))), rating != null ? medal(rating) : null),

        section("Overview", h("dl", { class: "cg-facts" }, fact("Distillery or producer", f.distillery || i.producer), fact("Country", f.country && `${flag(f.cc)} ${f.country}`), fact("Region", f.region), fact("Category", f.category), fact("Age", ageText(f)), fact("Alcohol (ABV)", f.abv != null && `${num(f.abv)}%`),
          fact("Bottle size", i.bottle_ml && `${i.bottle_ml / 10} cl`), fact("Price", i.price), fact("Availability", i.availability)), i.release ? h("p", { class: "cg-idnote" }, h("strong", null, "This exact release: "), i.release) : null, mapButton(w)),

        (n++, h("section", { class: "cg-sec cg-mine" }, h("h3", null, h("span", { class: "cg-num" }, n), "My personal review"),
          r.text ? h("blockquote", null, r.text) : h("p", { class: "cg-missing" }, "You haven't written a review for this one."),
          r.tasting_notes ? [h("h4", null, "My tasting notes"), h("p", { class: "wk-mynotes" }, r.tasting_notes)] : null,
          o.liked.length ? [h("h4", null, "I liked"), tags(o.liked)] : null, o.disliked.length ? [h("h4", null, "I didn't like"), tags(o.disliked, "soft")] : null,
          h("h4", null, "My rating"), ...rater(w),
          r.price_note ? h("p", { class: "cg-price" }, "Price I noted ", h("strong", null, r.price_note)) : null,
          h("p", { class: "cg-sign" }, ["My own words", w.tasted_on && `tasted ${dateText(w.tasted_on)}`].filter(Boolean).join(" · ")),
          h("button", { class: "btn small", onclick: () => openEditor(w) }, "Edit my entry"))),

        h("p", { class: "cg-divider" }, ready ? "From here on: professional notes and research, not my tasting" : i.status === "unidentified" ? "Not identified, so not researched" : "Online research for this bottle hasn't been done yet"),
        i.id_note ? h("p", { class: "cg-idnote" }, i.id_note) : null,
        ...(!ready ? [] : [
          section("Professional tasting notes", ...notes("Nose", nose.main, nose.secondary, nose.text), ...notes("Palate", palate.main, palate.secondary, palate.text),
            h("dl", { class: "cg-facts" }, ...[["Texture", palate.texture], ["Sweetness", palate.sweetness], ["Acidity", palate.acidity], ["Bitterness", palate.bitterness], ["Spice", palate.spice]].filter(x => x[1]).map(x => fact(...x))),
            ...notes("Finish", finish.main, null, finish.text), h("dl", { class: "cg-facts" }, fact("Length", finish.length)), h("h4", null, "Overall flavor profile"), i.tags && i.tags.length ? tags(i.tags) : h("p", null, missing(w)), i.profile ? h("p", { class: "wk-after" }, i.profile) : null),
          section("Strength & character", levels(w), i.level_note ? h("p", { class: "muted small" }, i.level_note) : null,
            (i.levels || {}).alcohol == null ? null : h("p", { class: "muted small" }, "Alcohol feel is how strong it seems when you drink it, which can differ from the ABV on the label."),
            h("dl", { class: "cg-facts" }, isWhiskey(w) ? fact("Peated", yes(i.peated, "Yes", "No")) : null, fact("Chill filtered", yes(i.chill_filtered, "Yes", "No")), fact("Color", yes(i.natural_color, "Natural", "Color added")), fact("Bottled at", yes(i.cask_strength, "Cask strength", "Diluted to strength")))),
          section("How it is made", h("dl", { class: "cg-facts" }, fact(isWhiskey(w) ? "Grains" : "Made from", listText(p.grains)), isWhiskey(w) ? fact("Malted or unmalted", p.malted) : null, fact("Distillation", p.distillation), fact("Stills", p.still), fact("Fermentation", p.fermentation), fact("Bottling type", p.bottling)),
            para("Casks", listText(p.casks) || listText(i.casks)), opt("Maturation", p.maturation), opt("Finishing", p.finishing), opt("What this does to the flavor", p.influence)),
          section("Pairings", pairs.length ? PAIR_GROUPS.flatMap(([title, kinds]) => { const g = pairs.filter(x => kinds.includes(x.kind)); return g.length ? [h("h4", null, title), h("ul", { class: "cg-pairs" }, ...g.map(x => h("li", null, h("span", { "aria-hidden": "true" }, PAIR[x.kind]), h("div", null, h("strong", null, x.name), h("p", null, x.why)))))] : []; }) : h("p", null, missing(w)), i.pairing_note ? h("p", { class: "muted small" }, i.pairing_note) : null),
          section("Maker, history & curiosities", h("dl", { class: "cg-facts" }, fact("Founded", s.founded && String(s.founded)), fact("Founder", listText(s.founders)), fact("Owner", s.owner), fact("Where", s.location)), opt("The distillery", s.distillery), opt("This bottling", s.expression), opt("The name", s.name_meaning), opt("Reputation", s.reputation),
            i.facts && i.facts.length ? [h("h4", null, "Interesting facts"), h("ul", { class: "cg-list" }, ...i.facts.map(x => h("li", null, x)))] : null, h("h4", null, "Awards"), i.awards && i.awards.length ? h("ul", { class: "cg-list" }, ...i.awards.map(x => h("li", null, x))) : h("p", { class: "cg-missing" }, "None found")),
          section("Sources & references", i.unverified && i.unverified.length ? [h("h4", null, "Couldn't be verified"), h("ul", { class: "cg-list" }, ...i.unverified.map(x => h("li", null, x)))] : null, h("h4", null, "Where this comes from"),
            safe.length ? h("ol", { class: "cg-sources" }, ...safe.map(x => h("li", null, h("a", { href: x.url, target: "_blank", rel: "noopener" }, x.title || x.url)))) : h("p", { class: "cg-missing" }, "No sources recorded"), i.checked ? h("p", { class: "muted small" }, `Researched on ${dateText(i.checked)}`) : null)])));
    if (!dlg.open) dlg.showModal();
    dlg.scrollTop = 0;
  }

  /* ── add / edit (saved to the private repository) ────────── */
  function openEditor(w, idea) {
    const dlg = dialog(), editing = !!w, r = w ? reviewOf(w) : {}, f = w ? F(w) : idea ? { ...idea } : {};
    const input = (value, attrs) => { const x = h("input", { type: "text", autocomplete: "off", maxlength: "90", ...attrs }); x.value = value ?? ""; return x; };
    const field = (label, x, hint) => h("label", null, label, x, hint ? h("span", { class: "hint" }, hint) : null);
    const area = (value, rows, placeholder) => { const x = h("textarea", { rows, placeholder }); x.value = value || ""; return x; };
    const datalist = (id, values) => h("datalist", { id }, ...values.map(v => h("option", { value: v })));
    const brand = input(w && w.brand, { placeholder: "e.g. the name in big letters" }), name = input(w ? w.name : idea && idea.name, { placeholder: "Age, cask, edition…" });
    const number = (value, attrs) => input(value, { type: "number", inputmode: "decimal", ...attrs });
    const rating = number(r.rating, { min: "1", max: "10", step: "0.1", placeholder: "Leave empty if not rated" });
    const label = { distillery: input(f.distillery), country: input(f.country, { list: "wk-countries" }), region: input(f.region, { placeholder: "e.g. Speyside" }), category: input(f.category, { list: "wk-categories" }), age: number(f.age, { min: "0", max: "100", step: "1" }), abv: number(f.abv, { min: "20", max: "90", step: "0.1" }) };
    const day = h("input", { type: "date", max: isoToday() }); day.value = (w && w.tasted_on) || "";
    const type = h("select", { onchange: () => fillCategories() }, ...Object.entries(SPIRITS).map(([k, [l]]) => h("option", { value: k, selected: (w ? spiritOf(w) : "whiskey") === k ? "" : null }, l)));
    const categories = h("datalist", { id: "wk-categories" }), fillCategories = () => categories.replaceChildren(...(OTHER_CATEGORIES[type.value] || CATEGORIES).map(v => h("option", { value: v })));
    fillCategories();
    const text = area(r.text, "6", "What you thought, in your own words"), notes = area(r.tasting_notes, "3", "Optional: aromas and flavors you noticed"), price = input(r.price_note, { placeholder: "Optional" });
    const files = h("input", { type: "file", accept: "image/*", multiple: "" });
    // none → liked → didn't like → none
    const mood = new Map([...(r.liked || []).map(t => [t, 1]), ...(r.disliked || []).map(t => [t, -1])]);
    const chip = t => { const b = h("button", { type: "button", onclick: () => { const m = mood.get(t) || 0; mood.set(t, m === 0 ? 1 : m === 1 ? -1 : 0); paint(); } });
      const paint = () => { const m = mood.get(t) || 0; b.className = m === 1 ? "yes" : m === -1 ? "no" : ""; b.replaceChildren(`${m === 1 ? "♥ " : m === -1 ? "✕ " : ""}${t}`); b.setAttribute("aria-label", `${t}: ${m === 1 ? "liked" : m === -1 ? "didn't like" : "not marked"}`); };
      paint(); return b; };
    const err = h("p", { class: "error", role: "alert" }), caption = editing ? "Save changes" : "Add to catalogue", save = h("button", { type: "submit", class: "btn primary" }, caption);
    const finish = id => { dlg.close(); refreshView(); if (id) openWhiskey(id); };
    const form = h("form", { novalidate: "", onsubmit: async e => {
      e.preventDefault(); err.textContent = "";
      const b = brand.value.trim(), nm = name.value.trim(), score = rating.value.trim() === "" ? null : Number(rating.value);
      const bad = !b && !nm ? "Write the brand or the name of the bottle." : rating.validity.badInput || (score != null && !(score >= 1 && score <= 10)) ? "The rating goes from 1 to 10. Leave it empty if you don't want to rate it."
        : label.abv.validity.badInput || (label.abv.value && !(Number(label.abv.value) >= 20 && Number(label.abv.value) <= 90)) ? "Check the ABV: it should be a number like 43." : label.age.validity.badInput || (label.age.value && !(Number(label.age.value) >= 0 && Number(label.age.value) <= 100)) ? "Check the age: it should be a number of years." : "";
      if (bad) { err.textContent = bad; return; }
      save.disabled = true; save.textContent = "Saving…";
      try {
        const id = editing ? w.id : `whisky-${kit.slug(`${b} ${nm}`, "bottle")}-${Date.now().toString(36)}`;
        const added = await kit.savePhotos(id, files.files, "App: whiskey picture", (k, n) => { save.textContent = `Saving picture ${k} of ${n}…`; });
        await change(list => {
          let x = list.find(y => y.id === id);
          if (!x) { x = { id, added: isoToday(), photos: [], info: { status: "pending" } }; if (idea) x.idea = idea.id; list.push(x); }
          const info = x.info || {}, basics = {};
          for (const [k, el] of Object.entries(label)) { const raw = el.value.trim(), v = raw === "" ? null : ["age", "abv"].includes(k) ? Number(raw) : raw; if (v != null && v !== info[k]) basics[k] = v; }
          if (basics.country) { const c = COUNTRIES.find(([l]) => norm(l) === norm(basics.country)); if (c) { basics.country = c[0]; basics.cc = c[1]; } }
          Object.assign(x, { brand: b, name: nm, basics, photos: [...(x.photos || []), ...added],
            review: { ...(x.review || {}), text: text.value.trim(), tasting_notes: notes.value.trim(), rating: score, liked: T.TAGS.filter(t => mood.get(t) === 1), disliked: T.TAGS.filter(t => mood.get(t) === -1), price_note: price.value.trim() } });
          if (type.value === "whiskey") delete x.spirit; else x.spirit = type.value;
          if (day.value) x.tasted_on = day.value; else delete x.tasted_on;
        }, editing ? "App: edit a whiskey" : "App: add a whiskey");
        finish(id);
      } catch (e2) { err.textContent = e2 instanceof ApiError ? saveError(e2) : (e2.message || String(e2)); }
      finally { save.disabled = false; save.textContent = caption; }
    } }, h("h2", null, editing ? "Edit my entry" : "Add a bottle"),
      field("Type", type), field("Brand", brand), field("Name", name), field(editing ? "Add pictures" : "Pictures", files), field("My review", text),
      h("div", { class: "grid2" }, field("My rating (1–10)", rating), field("Tasted on", day)),
      field("My tasting notes", notes),
      h("fieldset", { class: "wk-moods" }, h("legend", null, "Flavors"), h("p", { class: "hint" }, "Tap once if you liked it, twice if you didn't. On whiskies, this is what teaches the app your taste."), h("div", null, ...T.TAGS.map(chip))),
      h("details", { class: "wk-label-facts", open: !editing && !idea ? null : "" }, h("summary", null, "From the label (optional)"), field("Distillery", label.distillery), h("div", { class: "grid2" }, field("Country", label.country), field("Region", label.region), field("Category", label.category), field("Age in years", label.age), field("ABV %", label.abv), field("Price I paid", price))),
      datalist("wk-countries", COUNTRIES.map(c => c[0])), categories, err, save,
      editing ? h("button", { type: "button", class: "btn danger", onclick: async () => {
        if (!confirm(`Remove ${nameOf(w)} and your review from the catalogue?`)) return;
        try { await change(list => { const k = list.findIndex(y => y.id === w.id); if (k >= 0) list.splice(k, 1); }, "App: remove a whiskey"); finish(); }
        catch (e2) { err.textContent = saveError(e2); }
      } }, "Remove from catalogue") : null);
    dlg.replaceChildren(h("button", { type: "button", class: "dlg-close", "aria-label": "Close", onclick: () => dlg.close() }, "✕"), form);
    if (!dlg.open) dlg.showModal();
    dlg.scrollTop = 0;
  }

  return { render };
};
