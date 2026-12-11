/* Flights dashboard — reads data/dashboard.json and data/flights_prices.csv from
   the private tracker repository through the GitHub API. */
(function () {
  "use strict";

  const DEFAULT_REPO = "patricklpanizo/price-tracker";
  const STALE_HOURS = 13;           // tracker runs every 6h; warn if nothing new for this long
  const $ = id => document.getElementById(id);
  const store = {
    get repo() { return localStorage.getItem("ft.repo") || DEFAULT_REPO; },
    set repo(v) { localStorage.setItem("ft.repo", v); },
    get token() { return localStorage.getItem("ft.token") || ""; },
    set token(v) { v ? localStorage.setItem("ft.token", v) : localStorage.removeItem("ft.token"); },
    get cache() { try { return JSON.parse(localStorage.getItem("ft.cache")); } catch { return null; } },
    set cache(v) { try { localStorage.setItem("ft.cache", JSON.stringify(v)); } catch { /* quota */ } },
  };
  const ui = { trip: null, sort: "date", open: new Set(), selectedDepart: null };
  let data = null;       // { dashboard, prices: [rows], fetchedAt }
  let lastFetch = 0;

  /* ── formatting ─────────────────────────────────────────── */
  const brlFmt = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
  const brl = v => brlFmt.format(v);
  const parseDay = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const dayLabel = s => parseDay(s).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  const shortDay = d => d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const when = d => d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) + ", " +
                    d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  function ago(d) {
    const min = Math.round((Date.now() - d.getTime()) / 60000);
    if (min < 1) return "just now";
    if (min < 60) return `${min} min ago`;
    const h = Math.round(min / 60);
    if (h < 48) return `${h} h ago`;
    return `${Math.round(h / 24)} days ago`;
  }
  const DAY_NAMES = { Mon: "Mondays", Tue: "Tuesdays", Wed: "Wednesdays", Thu: "Thursdays",
                      Fri: "Fridays", Sat: "Saturdays", Sun: "Sundays" };
  const keyOf = r => `${r.origin}-${r.destination}-${r.depart}-${r.return || "OW"}`;
  function tripDates(c) {
    let s = dayLabel(c.depart);
    if (c.return) s += " → " + dayLabel(c.return);
    else s += " · one-way";
    return s;
  }
  function stopsText(c) {
    if (c.stops == null) return "";
    if (c.stops === 0) return "nonstop";
    const via = c.via && c.via.length ? ` (${c.via.join(", ")})` : "";
    return `${c.stops} stop${c.stops > 1 ? "s" : ""}${via}`;
  }
  function landsText(q) {  // BTG knows when the return lands
    if (!q.return_lands) return null;
    const d = new Date(q.return_lands);
    return "back " + d.toLocaleDateString("en-GB", { weekday: "short" }) + " " + q.return_lands.slice(11, 16);
  }
  function flightMeta(c, multiRoute) {
    return [
      multiRoute ? `${c.origin} → ${c.destination}` : null,
      (c.airlines || []).join(" / "),
      stopsText(c),
      c.depart_time ? `leaves ${c.depart_time}` : null,
    ].filter(Boolean).join(" · ");
  }

  /* Each date can have a Google Flights price and a BTG price; show the cheaper one. */
  function effective(c) {
    const g = c.price != null ? { source: "Google Flights", price: c.price, airlines: c.airlines, stops: c.stops,
      via: c.via, depart_time: c.depart_time, checked_at: c.checked_at, url: c.google_url } : null;
    const b = c.btg && c.btg.price != null ? { source: "BTG", price: c.btg.price, airlines: c.btg.airlines,
      stops: c.btg.stops, via: c.btg.via, depart_time: c.btg.depart_time, return_lands: c.btg.return_lands,
      checked_at: c.btg.checked_at, url: c.btg_url } : null;
    const win = g && b ? (b.price < g.price ? b : g) : (g || b);
    return win ? { ...c, ...win, google: g, btgq: b } : null;
  }
  const currentOf = t => (t.current || []).map(effective).filter(Boolean);
  function siteButtons(c, small) {
    const links = [["Google Flights", c.google_url], ["BTG", c.btg_url], ["Skyscanner", c.skyscanner_url]]
      .filter(([, u]) => u);
    links.sort((a, b) => (b[0] === c.source) - (a[0] === c.source));  // cheapest source first
    return links.map(([label, url], i) => h("a", {
      class: "btn" + (small ? " small" : "") + (i === 0 ? " primary" : ""), href: url, target: "_blank", rel: "noopener",
    }, label));
  }

  /* ── tiny DOM helper (strings always go in as text) ─────── */
  function h(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const k in attrs || {}) {
      if (k === "class") n.className = attrs[k];
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] != null && attrs[k] !== false) n.setAttribute(k, attrs[k]);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid instanceof Node ? kid : String(kid));
    return n;
  }
  const svgIcon = (d) => {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true");
    const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("d", d); p.setAttribute("fill", "none"); p.setAttribute("stroke", "currentColor");
    p.setAttribute("stroke-width", "2.4"); p.setAttribute("stroke-linecap", "round"); p.setAttribute("stroke-linejoin", "round");
    s.appendChild(p); return s;
  };

  /* ── data loading ───────────────────────────────────────── */
  class ApiError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

  async function api(path, raw = true) {
    const res = await fetch(`https://api.github.com/repos/${store.repo}${path}`, {
      headers: {
        Authorization: `Bearer ${store.token}`,
        Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      cache: "no-store",
    });
    if (!res.ok) throw new ApiError(res.status, `GitHub answered ${res.status}`);
    return res.text();
  }

  function parseCSV(text) {
    const rows = []; let row = [], field = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
        else field += ch;
      } else if (ch === '"') q = true;
      else if (ch === ",") { row.push(field); field = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && text[i + 1] === "\n") i++;
        row.push(field); field = "";
        if (row.length > 1 || row[0] !== "") rows.push(row);
        row = [];
      } else field += ch;
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    const [head, ...body] = rows;
    return head ? body.map(r => Object.fromEntries(head.map((k, i) => [k, r[i] ?? ""]))) : [];
  }

  async function load() {
    if (!store.token) { renderWelcome(); return; }
    const btn = $("refresh");
    btn.classList.add("spinning");
    $("content").classList.add("stale");
    try {
      const dash = JSON.parse(await api("/contents/data/dashboard.json"));
      let prices = [];
      try { prices = parseCSV(await api("/contents/data/flights_prices.csv")); }
      catch (e) { if (!(e instanceof ApiError && e.status === 404)) throw e; }
      let btgPrices = [];
      try { btgPrices = parseCSV(await api("/contents/data/btg_prices.csv")); }
      catch (e) { if (!(e instanceof ApiError && e.status === 404)) throw e; }
      data = { dashboard: dash, prices, btgPrices, fetchedAt: Date.now() };
      store.cache = data;
      lastFetch = Date.now();
      render();
    } catch (e) {
      if (e instanceof ApiError && e.status === 404 && !data) {
        renderMessage("No flight data yet",
          "The tracker hasn't saved any prices yet. Run “Flights – check prices” once in the repository's Actions tab, then come back.");
      } else if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
        openSettings("Your GitHub key was refused (it may have expired). Please paste a new one.");
      } else if (data) {
        render(`Couldn't reach GitHub — showing prices saved ${ago(new Date(data.fetchedAt))}.`);
      } else {
        renderMessage("Couldn't load prices", e.message || String(e));
      }
    } finally {
      btn.classList.remove("spinning");
      $("content").classList.remove("stale");
    }
  }

  /* ── views ──────────────────────────────────────────────── */
  function renderWelcome() {
    $("updated").textContent = "";
    $("content").replaceChildren(h("div", { class: "welcome" },
      h("h2", null, "Track your flight prices"),
      h("p", null, "Connect the app to your tracker repository to see prices and their history."),
      h("button", { class: "btn primary", onclick: () => openSettings() }, "Connect")));
  }
  function renderMessage(title, msg) {
    $("content").replaceChildren(h("div", { class: "card" }, h("h2", null, title), h("p", { class: "muted" }, msg)));
  }

  function setBanner(msgs) {
    const b = $("banner");
    b.replaceChildren();
    b.hidden = !msgs.length;
    if (msgs.length) b.append(h("span", { class: "dot", "aria-hidden": "true" }), h("div", null, ...msgs.map(m => h("div", null, m))));
  }

  function render(offlineNote) {
    const dash = data.dashboard;
    const updated = new Date(dash.updated_at);
    $("updated").textContent = `Prices checked ${ago(updated)}`;

    const banners = [];
    if (offlineNote) banners.push(offlineNote);
    if ((Date.now() - updated) / 3.6e6 > STALE_HOURS)
      banners.push(`No new prices for ${ago(updated).replace(" ago", "")}. Check the Actions tab on GitHub.`);
    if (dash.tracker_trouble) banners.push("Google has been blocking most searches lately, so some prices may be out of date.");
    setBanner(banners);

    const trips = dash.trips || [];
    if (!trips.length) { renderMessage("No trips", "Add a trip to config.yaml in your tracker repository."); return; }
    if (!ui.trip) ui.trip = localStorage.getItem("ft.trip");
    if (!trips.find(t => t.name === ui.trip)) ui.trip = trips[0].name;
    const tabs = $("trip-tabs");
    tabs.hidden = trips.length < 2;
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "Destinations");
    tabs.replaceChildren(...trips.map(t => {
      const cheapest = currentOf(t).reduce((m, c) => (m == null || c.price < m ? c.price : m), null);
      const hit = t.alert_below != null && cheapest != null && cheapest <= t.alert_below;
      return h("button", {
        role: "tab", "aria-selected": String(t.name === ui.trip),
        onclick: () => {
          ui.trip = t.name; localStorage.setItem("ft.trip", t.name);
          ui.open.clear(); ui.selectedDepart = null; render(); window.scrollTo({ top: 0 });
        },
      },
        h("span", { class: "tab-name" }, t.name),
        h("span", { class: "tab-price" }, cheapest != null ? (hit ? "✓ " : "") + "from " + brl(cheapest) : "no prices yet"));
    }));

    const trip = trips.find(t => t.name === ui.trip);
    $("content").replaceChildren(...tripView(trip));
    drawCharts(trip);
  }

  let chartJobs = [];
  function tripView(trip) {
    chartJobs = [];
    const current = currentOf(trip);
    const multiRoute = trip.origins.length > 1 || trip.destinations.length > 1;
    const validKeys = new Set(current.map(c => c.key));
    const rows = [
      ...data.prices.map(r => ({ ...r, source: "Google Flights" })),
      ...(data.btgPrices || []).map(r => ({ ...r, source: "BTG" })),
    ].filter(r => r.trip === trip.name).map(r => ({ ...r, price: +r.price, key: keyOf(r) }));
    const liveRows = rows.filter(r => validKeys.has(r.key));

    // per-run cheapest (for "over time")
    const runs = new Map();
    for (const r of liveRows) {
      const cur = runs.get(r.checked_at);
      if (!cur || r.price < cur.price) runs.set(r.checked_at, r);
    }
    const runPts = [...runs.values()].sort((a, b) => a.checked_at.localeCompare(b.checked_at))
      .map(r => ({ t: new Date(r.checked_at), v: r.price, label: `${when(new Date(r.checked_at))} · ${tripDates(r)} · ${r.source}` }));

    // per-combination history
    const byKey = new Map();
    for (const r of rows) { if (!byKey.has(r.key)) byKey.set(r.key, []); byKey.get(r.key).push(r); }
    for (const list of byKey.values()) list.sort((a, b) => a.checked_at.localeCompare(b.checked_at));

    const out = [];
    /* summary card */
    const best = current.length ? current.reduce((a, b) => (b.price < a.price ? b : a)) : null;
    const rules = [
      trip.depart_weekdays ? trip.depart_weekdays.map(d => DAY_NAMES[d] || d).join(", ") : null,
      trip.depart_after != null ? `leaves after ${String(trip.depart_after).padStart(2, "0")}:00` : null,
      trip.depart_before != null ? `leaves before ${String(trip.depart_before).padStart(2, "0")}:00` : null,
      trip.nights ? (trip.nights[0] === trip.nights[1] ? `${trip.nights[0]} nights` : `${trip.nights[0]}–${trip.nights[1]} nights`) : "one-way",
      trip.home_by ? `home by ${trip.home_by}` : null,
      trip.max_stops === "fewest" ? "fewest stops" : trip.max_stops === 0 ? "nonstop" : trip.max_stops != null ? `max ${trip.max_stops} stop${trip.max_stops > 1 ? "s" : ""}` : null,
      `${trip.adults} adult${trip.adults > 1 ? "s" : ""}`,
      `${shortDay(parseDay(trip.depart_from))} – ${shortDay(parseDay(trip.depart_to))} ${trip.depart_to.slice(0, 4)}`,
    ].filter(Boolean).join(" · ");

    const summary = h("section", { class: "card" },
      h("p", { class: "route" }, `${trip.origins.join(" / ")} → ${trip.destinations.join(" / ")}`),
      h("p", { class: "trip-rules" }, rules));
    if (!best) {
      summary.append(h("p", { class: "muted" }, "No prices found yet for this trip. They'll appear after the next run."));
      out.push(summary);
      return out;
    }

    const lowest = liveRows.length ? liveRows.reduce((a, b) => (b.price < a.price ? b : a)) : null;
    // change vs ~7 days ago (or since the first run)
    let change = null, changeNote = "";
    if (runPts.length > 1) {
      const cutoff = Date.now() - 7 * 86400e3;
      const older = runPts.filter(p => p.t.getTime() <= cutoff);
      const ref = older.length ? older[older.length - 1] : runPts[0];
      change = best.price - ref.v;
      changeNote = older.length ? "vs 7 days ago" : `since ${shortDay(ref.t)}`;
    }
    const target = trip.alert_below;
    summary.append(...[
      h("p", { class: "hero-label" }, `Cheapest right now · on ${best.source}`),
      h("p", { class: "hero" }, brl(best.price)),
      h("p", { class: "hero-detail" }, tripDates(best)),
      h("p", { class: "hero-detail2" }, flightMeta(best, multiRoute) + ` · checked ${ago(new Date(best.checked_at))}`),
      target != null && best.price <= target
        ? h("div", { class: "badge" }, svgIcon("M5 12.5l4.5 4.5L19 7.5"), "At or below your target") : null,
      h("div", { class: "stats" },
        stat("Target", target != null ? brl(target) : "Not set", target != null && best.price > target ? `${brl(best.price - target)} to go` : ""),
        stat("Lowest seen", lowest ? brl(lowest.price) : "—", lowest ? shortDay(new Date(lowest.checked_at)) : ""),
        stat(trip.adults > 1 ? "Per person" : "Change", trip.adults > 1 ? brl(best.price / trip.adults) : null, trip.adults > 1 ? "" : changeNote,
             trip.adults > 1 ? null : change)),
      h("div", { class: "actions" }, ...siteButtons(best)),
    ].filter(Boolean));
    out.push(summary);

    /* over-time chart */
    const overTime = h("div");
    out.push(h("section", { class: "card" },
      h("h2", null, "Cheapest fare over time"),
      h("p", { class: "sub" }, "Lowest price found across all your dates and both sources, at each check (every 6 hours)"),
      overTime,
      runPts.length < 2 ? h("p", { class: "empty-chart" }, "The history line builds up as the tracker runs.") : null));
    chartJobs.push(() => Charts.lineChart(overTime, {
      points: runPts.length ? runPts : [{ t: new Date(data.dashboard.updated_at), v: best.price, label: when(new Date(data.dashboard.updated_at)) }],
      target, format: brl, height: 180, ariaLabel: "Cheapest fare over time",
    }));

    /* by-departure-date chart */
    const byDate = new Map();
    for (const c of current) {
      const cur = byDate.get(c.depart);
      if (!cur || c.price < cur.price) byDate.set(c.depart, c);
    }
    const dates = [...byDate.keys()].sort();
    if (dates.length > 1) {
      const colBox = h("div");
      out.push(h("section", { class: "card" },
        h("h2", null, "Price by departure date"),
        h("p", { class: "sub" }, "Current cheapest fare for each departure. Tap a column to see that date."),
        colBox));
      chartJobs.push(() => Charts.columnChart(colBox, {
        items: dates.map(d => {
          const c = byDate.get(d), dt = parseDay(d);
          return { key: d, v: c.price, day: String(dt.getDate()),
                   month: dt.toLocaleDateString("en-GB", { month: "short" }), label: tripDates(c) };
        }),
        target, format: brl, selectedKey: ui.selectedDepart, height: 190, ariaLabel: "Price by departure date",
        onSelect: d => {
          ui.selectedDepart = d;
          const first = current.filter(c => c.depart === d).sort((a, b) => a.price - b.price)[0];
          if (first) ui.open = new Set([first.key]);
          render();
          const rowEl = document.querySelector(`[data-key="${CSS.escape(first.key)}"]`);
          if (rowEl) rowEl.scrollIntoView({ behavior: "smooth", block: "center" });
        },
      }));
    }

    /* list of all dates (also the table view of the charts) */
    const sorted = [...current].sort(ui.sort === "price"
      ? (a, b) => a.price - b.price
      : (a, b) => (a.depart + (a.return || "")).localeCompare(b.depart + (b.return || "")) || a.price - b.price);
    const list = h("ul", { class: "rows" });
    for (const c of sorted) list.append(rowView(c, byKey.get(c.key) || [], best, multiRoute, target));
    out.push(h("section", { class: "card" },
      h("div", { class: "list-head" },
        h("div", null, h("h2", null, "All dates"), h("p", { class: "sub", style: "margin:0" }, `${current.length} of ${trip.combinations} combinations priced`)),
        h("div", { class: "seg", role: "group", "aria-label": "Sort" },
          ...["date", "price"].map(s => h("button", {
            "aria-pressed": String(ui.sort === s), onclick: () => { ui.sort = s; render(); },
          }, s === "date" ? "Date" : "Price")))),
      list));

    const lr = data.dashboard.last_run || {};
    out.push(h("p", { class: "footer-note" },
      `Last run: ${lr.searches ?? "?"} searches${lr.failures ? `, ${lr.failures} failed` : ""}. Prices are round-trip totals. ` +
      "Google Flights checks every date; BTG checks a few dates each run (its total adds the outbound and return fares). Confirm before buying."));
    return out;
  }

  function stat(label, value, note, delta) {
    const v = delta != null ? deltaEl(delta, true) : h("div", { class: "value" }, value ?? "—");
    if (delta != null) v.classList.add("value");
    return h("div", { class: "stat" }, h("div", { class: "label" }, label), v, note ? h("div", { class: "note" }, note) : null);
  }

  function deltaEl(d, big) {
    if (d === 0) return h("span", { class: "delta flat" }, big ? "No change" : "no change");
    const down = d < 0;
    return h("span", { class: "delta " + (down ? "down" : "up") },
      (down ? "↓ " : "↑ ") + brl(Math.abs(d)));
  }

  function rowView(c, hist, best, multiRoute, target) {
    const open = ui.open.has(c.key);
    // change since this source's previous check of the same dates
    const prev = hist.filter(r => r.source === c.source && r.checked_at < c.checked_at).pop() || null;
    const li = h("li", { class: "row" + (open ? " open" : ""), "data-key": c.key });
    const btn = h("button", {
      "aria-expanded": String(open),
      onclick: () => { open ? ui.open.delete(c.key) : ui.open.add(c.key); render(); },
    },
      h("span", { class: "dates" }, tripDates(c)),
      h("span", { class: "price" + (c.key === best.key ? " best" : "") }, brl(c.price)),
      h("span", { class: "meta" }, flightMeta(c, multiRoute) + (c.source === "BTG" ? " · on BTG" : "")),
      h("span", { class: "rdelta" }, prev ? deltaEl(c.price - prev.price) : h("span", { class: "delta flat" }, "new")));
    li.append(btn);
    if (open) {
      const chartBox = h("div");
      const low = hist.length ? hist.reduce((a, b) => (b.price < a.price ? b : a)) : null;
      const srcLine = (name, q) => h("div", { class: "src" + (q && q.source === c.source ? " win" : "") },
        h("span", { class: "src-name" }, name),
        h("span", { class: "src-price" }, q ? brl(q.price) : "—"),
        h("span", { class: "src-note" }, q
          ? [(q.airlines || []).join(" / "), stopsText(q), landsText(q), `checked ${ago(new Date(q.checked_at))}`].filter(Boolean).join(" · ")
          : (name === "BTG" && c.btg_checked_at ? `no matching flights · checked ${ago(new Date(c.btg_checked_at))}`
             : name === "BTG" ? "not checked yet" : "no price this run")));
      // one point per check: the cheaper source at that check
      const perCheck = new Map();
      for (const r of hist) { const p = perCheck.get(r.checked_at); if (!p || r.price < p.price) perCheck.set(r.checked_at, r); }
      const merged = [...perCheck.values()].sort((a, b) => a.checked_at.localeCompare(b.checked_at));
      li.append(h("div", { class: "detail" },
        h("div", { class: "sources" }, srcLine("Google Flights", c.google), srcLine("BTG", c.btgq)),
        h("p", { class: "muted" },
          (low ? `Lowest seen ${brl(low.price)} on ${shortDay(new Date(low.checked_at))} (${low.source})` : "") +
          (merged.length ? ` · ${merged.length} check${merged.length > 1 ? "s" : ""}` : "")),
        chartBox,
        h("div", { class: "actions", style: "margin-top:10px" }, ...siteButtons(c, true))));
      const pts = merged.length
        ? merged.map(r => ({ t: new Date(r.checked_at), v: r.price, label: `${when(new Date(r.checked_at))} · ${r.airlines || ""} · ${r.source}` }))
        : [{ t: new Date(c.checked_at), v: c.price, label: when(new Date(c.checked_at)) }];
      chartJobs.push(() => Charts.lineChart(chartBox, { points: pts, target, format: brl, height: 140, ariaLabel: `Price history for ${tripDates(c)}` }));
    }
    return li;
  }

  function drawCharts() { for (const job of chartJobs) job(); }

  /* ── settings ───────────────────────────────────────────── */
  function openSettings(error) {
    $("repo").value = store.repo;
    $("token").value = store.token;
    $("settings-error").textContent = error || "";
    if (!$("settings").open) $("settings").showModal();
  }
  $("open-settings").onclick = () => openSettings();
  $("forget").onclick = () => {
    store.token = ""; localStorage.removeItem("ft.cache"); data = null;
    $("settings").close(); renderWelcome();
  };
  $("settings-form").addEventListener("submit", async e => {
    e.preventDefault();
    const repo = $("repo").value.trim().replace(/^https?:\/\/github\.com\//, "").replace(/\/$/, "");
    const token = $("token").value.trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) { $("settings-error").textContent = "Repository should look like owner/name."; return; }
    if (!token) { $("settings-error").textContent = "Paste your GitHub key."; return; }
    $("save").disabled = true;
    const oldRepo = store.repo, oldToken = store.token;
    store.repo = repo; store.token = token;
    try {
      await api("", false);
      $("settings").close();
      load();
    } catch (err) {
      store.repo = oldRepo; store.token = oldToken;
      $("settings-error").textContent = err instanceof ApiError && err.status === 404
        ? "That key can't see this repository. Check the name and the key's repository access."
        : err instanceof ApiError && err.status === 401 ? "GitHub didn't accept this key." : "Couldn't reach GitHub. Try again.";
    } finally { $("save").disabled = false; }
  });

  /* ── start ──────────────────────────────────────────────── */
  $("refresh").onclick = () => load();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && store.token && Date.now() - lastFetch > 5 * 60e3) load();
  });
  let resizeTimer;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (data) render(); }, 150);
  });

  const cached = store.cache;
  if (store.token && cached && cached.dashboard) { data = cached; render(); }
  load();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
