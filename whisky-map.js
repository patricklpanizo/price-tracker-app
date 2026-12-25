/* Map of Scotland's whisky regions for the Whiskey Catalogue.
   maps/ holds only public geography (borders, relief, rivers, distilleries); which of them
   the owner has tasted comes from the private catalogue at run time. */
"use strict";
window.WhiskyMap = function ({ h, norm, T, many, getIdeas, openWhiskey, photo }) {
  const NS = "http://www.w3.org/2000/svg", F = T.facts, ratingOf = T.ratingOf, nameOf = T.nameOf;
  const s = (tag, attrs, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, v); e.append(...kids.filter(x => x != null)); return e; };
  // label = where the name sits on the map of the whole country, in map units (10 m)
  const REGIONS = {
    speyside: { name: "Speyside", color: "#e0697f", label: [30300, 17300], view: [22300, 18600, 8600, 9000], text: "The valley of the River Spey, with more distilleries than anywhere else in Scotland. Mostly unpeated malts, from light and floral to rich and sherried. By law it lies inside the Highland region, so its bottles may use either name." },
    highland: { name: "Highlands", color: "#d9a441", label: [15500, 24500], view: [9000, 8000, 28000, 32000], text: "The largest region, and the most varied: light and floral in one place, rich or coastal in another. Its southern border runs roughly from Greenock to the River Tay." },
    islands: { name: "Islands", color: "#5f9fdb", label: [6900, 14800], view: [2000, 0, 32000, 44000], text: "Skye, Orkney, Mull, Jura, Arran and others. A popular grouping rather than an official one: by law these islands are part of the Highlands. Often coastal, sometimes smoky." },
    islay: { name: "Islay", color: "#3fb8a6", label: [7000, 46200], view: [4900, 37200, 6200, 5700], text: "One small island with some of the smokiest whiskies in the world, along with a few gentle, unpeated ones. Pronounced “EYE-la”." },
    campbeltown: { name: "Campbeltown", color: "#f08a4b", label: [11200, 48300], view: [9500, 41700, 5200, 5200], text: "A small town at the end of the Kintyre peninsula. It was once a whisky capital with more than twenty distilleries; only a handful remain." },
    lowland: { name: "Lowlands", color: "#86b86a", label: [24500, 42000], view: [15500, 31500, 20500, 20500], text: "The south of the country, around Glasgow and Edinburgh. Traditionally light, soft and unpeated. Most of Scotland's grain whisky also comes from here." } };
  let map = null, loading = null, sel = null, view = null;
  const load = () => loading || (loading = fetch("maps/scotland.json").then(r => { if (!r.ok) throw new Error("map"); return r.json(); }).then(j => { map = j; map.distilleries = j.distilleries.map(([name, x, y, region]) => ({ name, x, y, region, keys: name.split(/[()]/).map(key).filter(Boolean) })); return map; }).catch(e => { loading = null; throw e; }));
  const key = v => norm(v || "").replace(/\bdistillery\b|^the |^isle of /g, "").replace(/[^a-z0-9]/g, "");
  const ALIAS = { ancnoc: "knockdhu", portcharlotte: "bruichladdich", octomore: "bruichladdich", glendeveron: "macduff", thedeveron: "macduff", ledaig: "tobermory", oldballantruan: "tomintoul", benriach: "benriach", longrow: "springbank", hazelburn: "springbank" };
  const isScotch = w => /^GB-SCT$/.test(F(w).cc || "") || key(F(w).country) === "scotland";
  function find(w) {   // the distillery behind a bottle; for a blend, the one at its heart
    if (!map || !T.isWhiskey(w)) return null;
    for (const v of [(w.info || {}).home, F(w).distillery, w.brand]) { const k = ALIAS[key(v)] || key(v), d = k && map.distilleries.find(x => x.keys.includes(k)); if (d && (isScotch(w) || !F(w).country)) return d; }
    return null;
  }
  const short = d => d.name.replace(/ \(.*/, "");

  function render(all) {
    const box = h("div", { class: "wk-mapbox" }, h("p", { class: "muted" }, "Drawing the map…"));
    load().then(() => box.replaceChildren(...draw(all))).catch(() => box.replaceChildren(h("p", { class: "cg-missing" }, "The map couldn't be loaded. Check the connection and open this page again.")));
    return box;
  }
  function draw(all) {
    const scotch = all.filter(w => T.isWhiskey(w) && isScotch(w)), mine = new Map(), lost = [];
    for (const w of scotch) { const d = find(w); if (d) (mine.get(d) || mine.set(d, []).get(d)).push(w); else lost.push(w); }
    const inRegion = r => [...mine].filter(([d]) => d.region === r).flatMap(([, l]) => l);
    const full = [0, 0, map.w, map.h];
    if (!view) view = full.slice();
    const regionShapes = Object.fromEntries(Object.entries(REGIONS).map(([k, r]) => [k, s("path", { d: map.regions[k].d, class: "wm-region", "data-region": k, style: `--c:${r.color}` })]));
    const image = (href, x, y, w, hh, cls) => s("image", { href, x, y, width: w, height: hh, preserveAspectRatio: "none", class: cls });
    const details = map.detail.map(d => [d, null]), detailLayer = s("g"), marks = s("g", { class: "wm-marks" });
    const rivers = s("g", { class: "wm-rivers" }, s("path", { d: map.rivers.c, class: "c" }), s("path", { d: map.rivers.b, class: "b" }), s("path", { d: map.rivers.a, class: "a" }));
    const svg = s("svg", { class: "wm", viewBox: view.join(" "), role: "img", "aria-label": `Map of Scotland's whisky regions. I have tasted whiskies from ${many(mine.size, "distillery", "distilleries")}; the same information is listed below the map.` },
      image("maps/scotland-relief.webp", 0, 0, map.w, map.h), detailLayer, rivers, ...["highland", "lowland", "islands", "speyside", "islay", "campbeltown"].map(k => regionShapes[k]), marks);
    const panel = h("div", { class: "wm-panel", "aria-live": "polite" });
    const chips = h("div", { class: "wk-chips wm-chips", role: "group", "aria-label": "Go to a region" }, ...Object.entries(REGIONS).map(([k, r]) => { const n = inRegion(k).length;
      return h("button", { type: "button", "data-r": k, "aria-pressed": "false", onclick: () => pickRegion(k, true) }, h("i", { class: "wm-dot", style: `background:${r.color}` }), r.name, n ? h("small", null, n) : null); }));

    /* ── what is drawn at the current zoom ── */
    const wide = () => svg.clientWidth || 350;
    function layout() {
      svg.setAttribute("viewBox", view.map(v => Math.round(v)).join(" "));
      const k = view[2] / wide(), zoom = map.w / view[2], put = [[wide() - 58, 0, wide(), zoom > 1.02 ? 162 : 110]], out = [];   // names stay clear of the zoom buttons
      svg.style.setProperty("--k", k); svg.style.touchAction = zoom > 1.02 ? "none" : "pan-y"; svg.classList.toggle("zoomed", zoom > 1.02);
      for (const d of details) { const [f, x, y, w, hh] = d[0], near = zoom > 2.6 && x < view[0] + view[2] && x + w > view[0] && y < view[1] + view[3] && y + hh > view[1];
        if (near && !d[1]) { d[1] = image(f, x, y, w, hh, "wm-detail"); detailLayer.append(d[1]); } if (d[1]) d[1].style.display = near ? "" : "none"; }
      const seen = (x, y) => x > view[0] && y > view[1] && x < view[0] + view[2] && y < view[1] + view[3];
      const clash = r => put.some(q => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1]), px = (x, y) => [(x - view[0]) / k, (y - view[1]) / k];
      const claim = (x, y, w, hh, dx, dy) => { const [a, b] = px(x, y), r = [a + dx, b + dy, a + dx + w, b + dy + hh]; if (clash(r)) return false; put.push(r); return true; };
      const at = (x, y, cls, ...kids) => s("g", { transform: `translate(${x} ${y}) scale(${k})`, class: cls }, ...kids);
      // my distilleries, joined into one marker while they are too close to tell apart
      const groups = [];
      for (const [d, l] of mine) { const g = groups.find(g => Math.hypot(g.x - d.x, g.y - d.y) / k < 27 && zoom < 13.5); if (g) { g.items.push([d, l]); g.x = g.items.reduce((t, i) => t + i[0].x, 0) / g.items.length; g.y = g.items.reduce((t, i) => t + i[0].y, 0) / g.items.length; } else groups.push({ x: d.x, y: d.y, items: [[d, l]] }); }
      const pins = [];
      for (const g of groups.filter(g => seen(g.x, g.y))) { const n = g.items.reduce((t, i) => t + i[1].length, 0), one = g.items.length === 1, d = g.items[0][0], on = one && sel === d;
        claim(g.x, g.y, 28, one ? 34 : 28, -14, one ? -32 : -14);
        const pin = at(g.x, g.y, "wm-pin" + (one ? "" : " many") + (on ? " on" : ""), s("circle", { r: 22, cy: one ? -16 : 0, fill: "transparent" }), one ? s("path", { d: "M0 0C-3-7-11-12-11-20a11 11 0 0 1 22 0C11-12 3-7 0 0z" }) : s("circle", { r: 14, class: "ball" }),
          s("text", { y: one ? -15.5 : 5, "text-anchor": "middle" }, String(n)));
        pin.setAttribute("role", "button"); pin.setAttribute("tabindex", "0"); pin.setAttribute("aria-label", one ? `${short(d)}: ${many(n)}` : `${many(n)} from ${g.items.length} distilleries close together. Zoom in.`);
        pin.__act = () => one ? pickDistillery(d) : fit(g.items.map(i => i[0])); pins.push([pin, g, one, d]); }
      const text = (x, y, t, cls, dx, dy, w, hh, anchor) => { const left = anchor === "middle" ? dx - w / 2 : anchor === "end" ? dx - w : dx, a = (x - view[0]) / k + left; if (!seen(x, y) || a < 2 || a + w > wide() - 2 || !claim(x, y, w, hh, left, dy - hh + 3)) return; const e = at(x, y, cls, s("text", { x: dx, y: dy, "text-anchor": anchor }, t)); out.push(e); return true; };
      for (const [, g, one, d] of pins) if (one && zoom > 1.9) text(g.x, g.y, short(d), "wm-name mine", 0, 14, short(d).length * 7.4 + 6, 16, "middle") || text(g.x, g.y, short(d), "wm-name mine", 14, -12, short(d).length * 7.4 + 6, 16, "start") || text(g.x, g.y, short(d), "wm-name mine", -14, -12, short(d).length * 7.4 + 6, 16, "end");
      if (zoom < 3) for (const [k2, r] of Object.entries(REGIONS)) text(...r.label, r.name, "wm-regionname", 0, 5, r.name.length * 9, 18, "middle");
      const dots = [];
      for (const d of map.distilleries) if (!mine.has(d) && seen(d.x, d.y)) { const e = at(d.x, d.y, "wm-other" + (sel === d ? " on" : ""), s("circle", { r: 15, fill: "transparent" }), s("circle", { r: zoom > 4 ? 4.2 : zoom > 2 ? 3 : 2, class: "ball" })); e.__act = () => pickDistillery(d); dots.push(e); }
      for (const [n, x, y, l] of map.towns) if (zoom > [0, 0, 1.7, 5][l]) { if (text(x, y, n, "wm-town", 7, 4, n.length * 6.4 + 8, 14, "start") || text(x, y, n, "wm-town", -7, 4, n.length * 6.4 + 8, 14, "end")) dots.push(at(x, y, "wm-town", s("rect", { x: -2.5, y: -2.5, width: 5, height: 5 }))); }
      if (zoom > 3.2) for (const d of map.distilleries) if (!mine.has(d)) text(d.x, d.y, short(d), "wm-name", 8, 4, short(d).length * 6.3 + 6, 13, "start") || text(d.x, d.y, short(d), "wm-name", -8, 4, short(d).length * 6.3 + 6, 13, "end");
      marks.replaceChildren(...dots, ...out, ...pins.map(p => p[0]));
      for (const [k2, e] of Object.entries(regionShapes)) { e.classList.toggle("on", sel === k2); e.classList.toggle("off", !!REGIONS[sel] && sel !== k2); }
      chips.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(sel === b.dataset.r)));
      minus.disabled = zoom <= 1.001; plus.disabled = zoom >= 29.9; whole.hidden = zoom <= 1.02;
    }
    /* ── moving around ── */
    const ratio = map.h / map.w;
    const clamp = v => { const w = Math.min(map.w, Math.max(map.w / 30, v[2])), hh = w * ratio; return [Math.min(map.w - w, Math.max(0, v[0])), Math.min(map.h - hh, Math.max(0, v[1])), w, hh]; };
    let frame = 0, anim = 0;
    const soon = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; layout(); }); };
    const move = v => { view = clamp(v); soon(); };
    function fly(target) { cancelAnimationFrame(anim); const from = view.slice(), to = clamp(target); if (matchMedia("(prefers-reduced-motion: reduce)").matches) return move(to);
      const t0 = performance.now(), step = t => { const p = Math.min(1, (t - t0) / 420), e = 1 - (1 - p) ** 3, w = from[2] * (to[2] / from[2]) ** e, q = Math.abs(to[2] - from[2]) < 1 ? e : (w - from[2]) / (to[2] - from[2]); view = [from[0] + (to[0] - from[0]) * q, from[1] + (to[1] - from[1]) * q, w, w * ratio]; layout(); if (p < 1) anim = requestAnimationFrame(step); else { view = to; layout(); } }; anim = requestAnimationFrame(step); }
    const around = ([x, y, w, hh]) => { const W = Math.max(w, hh / ratio); return [x + w / 2 - W / 2, y + hh / 2 - W * ratio / 2, W, W * ratio]; };
    const zoomBy = (f, cx = view[0] + view[2] / 2, cy = view[1] + view[3] / 2) => { const w = Math.min(map.w, Math.max(map.w / 30, view[2] / f)), q = w / view[2]; return [cx - (cx - view[0]) * q, cy - (cy - view[1]) * q, w, w * ratio]; };
    const fit = ds => { const xs = ds.map(d => d.x), ys = ds.map(d => d.y), a = Math.min(...xs), b = Math.min(...ys), w = Math.max(...xs) - a, hh = Math.max(...ys) - b, pad = Math.max(w, hh, 500) * 0.3; fly(around([a - pad, b - pad, w + 2 * pad, hh + 2 * pad])); };
    const btn = (label, text, act, cls) => h("button", { type: "button", class: cls, "aria-label": label, title: label, onclick: act }, text);
    const plus = btn("Zoom in", "+", () => fly(zoomBy(2))), minus = btn("Zoom out", "−", () => fly(zoomBy(0.5))), whole = btn("Show all of Scotland", "All", () => { sel = null; about(); fly(full); }, "all");
    const fingers = new Map(); let moved = 0, start = null, tapped = null;
    const spot = e => { const r = svg.getBoundingClientRect(); return [view[0] + (e.clientX - r.left) / r.width * view[2], view[1] + (e.clientY - r.top) / r.height * view[3]]; };
    svg.addEventListener("pointerdown", e => { cancelAnimationFrame(anim); fingers.set(e.pointerId, [e.clientX, e.clientY]); if (fingers.size === 1) { moved = 0; tapped = e.target; } start = null; });
    svg.addEventListener("pointermove", e => { const old = fingers.get(e.pointerId); if (!old) return; const now = [e.clientX, e.clientY], k = view[2] / wide();
      if (fingers.size === 1) { moved += Math.hypot(now[0] - old[0], now[1] - old[1]); if (view[2] < map.w - 1 && moved > 4) { if (!svg.hasPointerCapture(e.pointerId)) svg.setPointerCapture(e.pointerId); move([view[0] - (now[0] - old[0]) * k, view[1] - (now[1] - old[1]) * k, view[2], view[3]]); } }
      fingers.set(e.pointerId, now);
      if (fingers.size === 2) { moved = 99; const [a, b] = [...fingers.values()], gap = Math.hypot(a[0] - b[0], a[1] - b[1]), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (start) { const m = spot({ clientX: start.mid[0], clientY: start.mid[1] }), v = zoomBy(gap / start.gap, ...m), kk = v[2] / wide(); move([v[0] - (mid[0] - start.mid[0]) * kk, v[1] - (mid[1] - start.mid[1]) * kk, v[2], v[3]]); view = clamp(view); }
        start = { gap, mid }; } });
    const lift = e => { const was = fingers.delete(e.pointerId); start = null; if (!was || e.type !== "pointerup" || fingers.size || moved > 8) return;
      for (let n = tapped; n && n !== svg; n = n.parentNode) { if (n.__act) return n.__act(); if (n.dataset && n.dataset.region) return pickRegion(n.dataset.region, false); } sel = null; about(); layout(); };
    svg.addEventListener("pointerup", lift); svg.addEventListener("pointercancel", lift);
    svg.addEventListener("dblclick", e => { e.preventDefault(); fly(zoomBy(2.2, ...spot(e))); });
    svg.addEventListener("wheel", e => { if (!e.ctrlKey && view[2] > map.w - 1) return; e.preventDefault(); move(zoomBy(Math.exp(-e.deltaY / 300), ...spot(e))); }, { passive: false });
    svg.addEventListener("keydown", e => { if (e.key !== "Enter" && e.key !== " ") return; for (let n = e.target; n && n !== svg; n = n.parentNode) if (n.__act) { e.preventDefault(); return n.__act(); } });

    /* ── the text under the map ── */
    const bottleRow = w => h("li", null, h("button", { type: "button", class: "wm-bottle", onclick: () => openWhiskey(w.id) }, photo(w, (w.photos || [])[0], "thumb"), h("span", null, h("strong", null, nameOf(w)), h("small", null, (w.info || {}).home ? `A blend; ${w.info.home} is its heart` : [F(w).age != null ? `${F(w).age} years` : "No age stated", F(w).abv != null && `${F(w).abv}%`].filter(Boolean).join(" · "))), ratingOf(w) != null ? h("b", null, ratingOf(w)) : null));
    const title = (name, color, sub) => h("header", null, h("h3", null, h("i", { class: "wm-dot", style: `background:${color}` }), name), h("p", { class: "muted small" }, sub));
    const say = (...kids) => panel.replaceChildren(...kids.filter(x => x != null));
    function about() {
      const r = REGIONS[sel];
      if (r) { const l = inRegion(sel), n = map.distilleries.filter(d => d.region === sel).length, rated = l.filter(w => ratingOf(w) != null);
        say(title(r.name, r.color, [`${many(n, "distillery", "distilleries")} on this map`, l.length ? `I've tasted ${many(l.length)}` : "nothing tasted yet", rated.length && `my average ${(rated.reduce((t, w) => t + ratingOf(w), 0) / rated.length).toFixed(1)}`].filter(Boolean).join(" · ")), h("p", null, r.text), l.length ? h("ul", null, ...l.map(bottleRow)) : null);
      } else if (sel) { const l = mine.get(sel) || [], next = getIdeas().filter(i => ALIAS[key(i.distillery)] === sel.keys[0] || sel.keys.includes(key(i.distillery))).filter(i => !T.tasted(i, all));
        say(title(short(sel), REGIONS[sel.region].color, `${REGIONS[sel.region].name} · ${l.length ? many(l.length) + " tasted" : "not tasted yet"}`), l.length ? h("ul", null, ...l.map(bottleRow)) : null, next.length ? h("p", null, `Suggested in Try next: ${T.and(next.map(i => i.name))}.`) : null);
      } else say(h("p", { class: "muted" }, mine.size ? `${many([...mine.values()].flat().length)} from ${many(mine.size, "distillery", "distilleries")}. Tap a gold marker to see the bottles, or a region to read about it. Small dots are distilleries I haven't tried.` : "Scottish whiskies you add will appear here. Tap a region to read about it."));
    }
    function pickRegion(k, go) { sel = k; about(); if (go) { const v = REGIONS[k].view; fly(around(v)); svg.scrollIntoView({ block: "nearest", behavior: "smooth" }); } else layout(); }
    function pickDistillery(d) { sel = d; about(); layout(); }
    about(); if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => soon()).observe(svg); requestAnimationFrame(layout);
    if (draw.goto) { const d = draw.goto; draw.goto = null; sel = d; about(); view = clamp(around([d.x - 2200, d.y - 3200, 4400, 6400])); setTimeout(() => svg.scrollIntoView({ block: "nearest" }), 60); }
    return [chips, h("div", { class: "wm-frame" }, svg, h("div", { class: "wm-zoom" }, plus, minus, whole)), panel,
      h("section", { class: "cg-sec wk-block" }, h("h3", null, "My whiskies by region"), ...Object.entries(REGIONS).map(([k, r]) => { const l = inRegion(k); return h("div", { class: "wm-list" }, h("h4", null, h("i", { class: "wm-dot", style: `background:${r.color}` }), r.name, h("small", null, l.length || "none yet")), l.length ? h("ul", null, ...l.map(bottleRow)) : null); }),
        lost.length ? h("p", { class: "muted small" }, `Not on the map, because the distillery isn't in its list: ${T.and(lost.map(nameOf))}.`) : null),
      h("p", { class: "muted small wm-credit" }, "Region borders follow the Scotch Whisky Regulations 2009; the line between Highlands and Lowlands is approximate, and Shetland isn't shown. The list has 86 malt distilleries, so the newest ones are missing, and positions can be a little off. Borders contain National Statistics and OS data © Crown copyright and database right (Open Government Licence). Relief: Terrain Tiles on AWS. Lochs: Natural Earth. Distilleries: University of Strathclyde list.")];
  }
  return { render, load, find, show: d => { draw.goto = d; } };
};
