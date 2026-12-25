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
  const ui = { trip: null, sort: "date", open: new Set(), selectedDepart: null,
               view: localStorage.getItem("ft.view") || "flights", showOther: false,
               mode: localStorage.getItem("ft.mode") || "flights", ntnbRange: localStorage.getItem("ft.ntnb") || "1Y",
               wevCat: localStorage.getItem("ft.wevCat") || "all",
               wevWhere: JSON.parse(localStorage.getItem("ft.wevWhere") || '{"br":true,"abroad":true}'), wevPin: null,
               carsOthers: false, area: localStorage.getItem("ft.area") || "trackers",
               collection: localStorage.getItem("ft.collection") || "cigars" };
  const setArea = a => { ui.area = a; localStorage.setItem("ft.area", a); };
  const setCollection = c => { ui.collection = c; localStorage.setItem("ft.collection", c); };
  // a notification can open a tab directly: …/#cars, #events, #debentures, #flights, #cigars, #whiskies
  const hashMode = () => { const m = location.hash.slice(1); if (["flights", "debentures", "events", "cars"].includes(m)) { ui.mode = m; localStorage.setItem("ft.mode", m); setArea("trackers"); } else if (["cigars", "whiskies"].includes(m)) { setCollection(m); setArea("collection"); } };
  hashMode();
  window.addEventListener("hashchange", () => { hashMode(); if (data) render(); });
  // colour theme per destination (see style.css); unknown cities take the next one in turn
  const THEMES = { SYD: "sky", BKK: "sunset", HKG: "neon" };
  const THEME_ORDER = ["sky", "sunset", "neon", "jungle", "berry", "gold", "ocean", "rose"];
  const themeOf = (trip, i) => THEMES[trip.destinations[0]] || trip.theme || THEME_ORDER[i % THEME_ORDER.length];
  const cityOf = trip => (data.content && data.content.cities && data.content.cities[trip.destinations[0]]) || null;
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

  async function api(path, raw = true, method = "GET", body = null) {
    const res = await fetch(`https://api.github.com/repos/${store.repo}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${store.token}`,
        Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    if (!res.ok) throw new ApiError(res.status, `GitHub answered ${res.status}`);
    return res.text();
  }
  const b64enc = s => { let bin = ""; for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b); return btoa(bin); };
  const b64dec = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, "")), c => c.charCodeAt(0)));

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
      let content = null;  // weather + events written for each city (content/cities.json)
      try { content = JSON.parse(await api("/contents/content/cities.json")); }
      catch (e) { if (!(e instanceof ApiError && e.status === 404)) throw e; }
      let tripsFile = null;  // the destinations list the app edits (trips.json)
      try { tripsFile = JSON.parse(await api("/contents/trips.json")); }
      catch (e) { if (!(e instanceof ApiError && e.status === 404)) throw e; }
      let debentures = null;  // positions + NTN-B 2040 (data/debentures.json, written each business evening)
      try { debentures = JSON.parse(await api("/contents/data/debentures.json")); }
      catch (e) { if (!(e instanceof ApiError && e.status === 404)) throw e; }
      let cars = null;  // F-100 watch (data/cars.json, written every morning)
      try { cars = JSON.parse(await api("/contents/data/cars.json")); }
      catch (e) { if (!(e instanceof ApiError && e.status === 404)) throw e; }
      // My Collection: cigars and whiskies (edited in the app) and the whiskies it can suggest
      const [cigars, whiskies, whiskyIdeas] = await Promise.all(["cigars", "whiskies", "whisky-ideas"].map(f => api(`/contents/catalog/${f}.json`).then(JSON.parse)
        .catch(e => { if (e instanceof ApiError && e.status === 404) return null; throw e; })));
      data = { dashboard: dash, prices, btgPrices, content, tripsFile, debentures, cars, cigars, whiskies, whiskyIdeas, fetchedAt: Date.now() };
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

  /* trips.json is what you chose; dashboard.json is what the tracker has checked so far.
     A destination added in the app shows straight away, marked as waiting for its first check. */
  const WD = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };
  function tripsForView() {
    const dashTrips = data.dashboard.trips || [];
    if (!data.tripsFile || !Array.isArray(data.tripsFile.trips)) return dashTrips;
    const hour = v => (v == null ? null : parseInt(String(v), 10));
    return data.tripsFile.trips.filter(t => t.enabled !== false && t.depart_to >= isoToday()).map(t => {
      const nights = t.nights == null ? null : Array.isArray(t.nights) ? t.nights : [t.nights, t.nights];
      const base = {
        name: t.name, origins: t.origins.map(c => c.toUpperCase()), destinations: t.destinations.map(c => c.toUpperCase()),
        depart_from: t.depart_from, depart_to: t.depart_to,
        depart_weekdays: t.depart_weekdays ? t.depart_weekdays.map(d => WD[String(d).slice(0, 3).toLowerCase()]) : null,
        depart_after: hour(t.depart_after), depart_before: hour(t.depart_before), nights, adults: t.adults || 1,
        max_stops: t.max_stops ?? null, alert_below: t.alert_below ?? null,
        home_by: t.home_by ? String(t.home_by).replace(/^(\w)(\w\w)\w*/, (m, a, b) => a.toUpperCase() + b) : null,
        place: t.place || null, theme: t.theme || null, file: t,
      };
      const dash = dashTrips.find(d => d.name === t.name);
      if (!dash) return { ...base, current: [], pending: true };
      const days = c => Math.round((parseDay(c.return) - parseDay(c.depart)) / 864e5);
      const current = (dash.current || []).filter(c => c.depart >= base.depart_from && c.depart <= base.depart_to &&
        base.origins.includes(c.origin) && base.destinations.includes(c.destination) &&
        (!nights || (c.return && days(c) >= nights[0] && days(c) <= nights[1])));
      return { ...dash, ...base, current, pending: false };
    });
  }
  const isoToday = () => iso(new Date());

  let refreshTimer = null;
  function render(offlineNote) {
    renderBottomNav();
    renderModes();
    if (ui.area === "collection") { renderCollection(offlineNote); return; }
    if (ui.mode === "debentures") { renderDebentures(offlineNote); return; }
    if (ui.mode === "events") { renderWorldEvents(); return; }
    if (ui.mode === "cars") { renderCars(offlineNote); return; }
    $("title").textContent = document.title = "Flights";
    const dash = data.dashboard;
    const updated = new Date(dash.updated_at);
    $("updated").textContent = `Prices checked ${ago(updated)}`;

    const banners = [];
    if (offlineNote) banners.push(offlineNote);
    if ((Date.now() - updated) / 3.6e6 > STALE_HOURS)
      banners.push(`No new prices for ${ago(updated).replace(" ago", "")}. Check the Actions tab on GitHub.`);
    if (dash.tracker_trouble) banners.push("Google has been blocking most searches lately, so some prices may be out of date.");
    const trips = tripsForView();
    const waiting = trips.filter(t => t.pending || (t.place && !cityOf(t)));
    if (ui.notice && !waiting.length) ui.notice = null;
    if (ui.notice) banners.push(ui.notice);
    setBanner(banners);
    // while a new destination waits for its first check, look again every 2 minutes
    clearTimeout(refreshTimer);
    if (waiting.length) refreshTimer = setTimeout(() => { if (document.visibilityState === "visible") load(); }, 120e3);

    const tabs = $("trip-tabs");
    const addTab = h("button", { class: "tab-add", onclick: () => openTripEditor(), "aria-label": "Add a destination" },
      h("span", { class: "tab-name" }, "＋ Add"), h("span", { class: "tab-price" }, "destination"));
    if (!trips.length) {
      tabs.hidden = false;
      tabs.replaceChildren(addTab);
      document.body.className = "theme-sky";
      renderMessage("No destinations yet", "Tap ＋ Add to choose a city to track.");
      return;
    }
    if (!ui.trip) ui.trip = localStorage.getItem("ft.trip");
    if (!trips.find(t => t.name === ui.trip)) ui.trip = trips[0].name;
    tabs.hidden = false;
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "Destinations");
    tabs.replaceChildren(...trips.map((t, i) => {
      const cheapest = currentOf(t).reduce((m, c) => (m == null || c.price < m ? c.price : m), null);
      const hit = t.alert_below != null && cheapest != null && cheapest <= t.alert_below;
      const city = cityOf(t);
      return h("button", {
        role: "tab", "aria-selected": String(t.name === ui.trip), class: "theme-" + themeOf(t, i),
        onclick: () => {
          ui.trip = t.name; localStorage.setItem("ft.trip", t.name);
          ui.open.clear(); ui.selectedDepart = null; render(); window.scrollTo({ top: 0 });
        },
      },
        h("span", { class: "tab-name" }, city ? `${city.emoji} ${t.name}` : t.place ? `${flagOf(t.place.country_code)} ${t.name}` : t.name),
        h("span", { class: "tab-price" }, cheapest != null ? (hit ? "✓ " : "") + "from " + brl(cheapest)
          : t.pending ? "⏳ first check…" : "no prices yet"));
    }), ...(data.tripsFile ? [addTab] : []));

    const trip = trips.find(t => t.name === ui.trip);
    const sel = tabs.querySelector('[aria-selected="true"]');
    if (sel) requestAnimationFrame(() => sel.scrollIntoView({ block: "nearest", inline: "nearest" }));
    const theme = themeOf(trip, trips.indexOf(trip));
    document.body.className = "theme-" + theme;
    const views = [["flights", "✈️", "Flights"], ["weather", "☀️", "Weather"], ["events", "🎉", "Events"]];
    if (!cityOf(trip) && ui.view !== "flights") ui.view = "flights";
    const nav = h("nav", { class: "views", "aria-label": "Sections" }, ...views.map(([key, icon, label]) => h("button", {
      "aria-pressed": String(ui.view === key), disabled: key !== "flights" && !cityOf(trip),
      onclick: () => { ui.view = key; localStorage.setItem("ft.view", key); render(); window.scrollTo({ top: 0 }); },
    }, h("span", { "aria-hidden": "true" }, icon), label)));
    chartJobs = [];
    const body = ui.view === "weather" ? weatherView(trip) : ui.view === "events" ? eventsView(trip) : tripView(trip);
    $("content").replaceChildren(cityBanner(trip), nav, ...body);
    drawCharts(trip);
  }

  /* ── city banner (top of every section) ─────────────────── */
  function rulesText(trip) {
    return [
      trip.depart_weekdays ? trip.depart_weekdays.map(d => DAY_NAMES[d] || d).join(", ") : null,
      trip.depart_after != null ? `after ${String(trip.depart_after).padStart(2, "0")}:00` : null,
      trip.depart_before != null ? `before ${String(trip.depart_before).padStart(2, "0")}:00` : null,
      trip.nights ? (trip.nights[0] === trip.nights[1] ? `${trip.nights[0]} nights` : `${trip.nights[0]}–${trip.nights[1]} nights`) : "one-way",
      trip.home_by ? `home by ${trip.home_by}` : null,
      trip.max_stops === "fewest" ? "fewest stops" : trip.max_stops === 0 ? "nonstop" : trip.max_stops != null ? `max ${trip.max_stops} stop${trip.max_stops > 1 ? "s" : ""}` : null,
      `${trip.adults} adult${trip.adults > 1 ? "s" : ""}`,
    ].filter(Boolean);
  }
  function cityBanner(trip) {
    const city = cityOf(trip);
    const current = currentOf(trip);
    const best = current.length ? current.reduce((a, b) => (b.price < a.price ? b : a)) : null;
    return h("section", { class: "city-banner" },
      h("div", { class: "cb-top" },
        h("div", null,
          h("p", { class: "cb-kicker" }, `${trip.origins.join(" / ")} → ${trip.destinations.join(" / ")}` +
            (city ? ` · ${city.country}` : trip.place && trip.place.country ? ` · ${trip.place.country}` : "")),
          h("h2", { class: "cb-name" }, city ? `${trip.name} ${city.emoji}` : trip.place ? `${trip.name} ${flagOf(trip.place.country_code)}` : trip.name),
          city && city.tagline ? h("p", { class: "cb-tag" }, city.tagline)
            : trip.place ? h("p", { class: "cb-tag" }, [trip.place.airport, trip.place.country].filter(Boolean).join(" · ")) : null),
        h("div", { class: "cb-side" },
          best ? h("div", { class: "cb-price" }, h("span", null, "from"), h("strong", null, brl(best.price))) : null,
          trip.file ? h("button", { class: "cb-edit", onclick: () => openTripEditor(trip), "aria-label": `Edit ${trip.name}` }, "✏️ Edit") : null)),
      h("div", { class: "chips" },
        trip.file
          ? h("button", { class: "chip chip-btn", onclick: () => openTripEditor(trip, { focus: "when" }), "aria-label": "Change dates" },
              `📅 ${shortDay(parseDay(trip.depart_from))} – ${shortDay(parseDay(trip.depart_to))} ${trip.depart_to.slice(0, 4)} ✎`)
          : h("span", { class: "chip" }, `📅 ${shortDay(parseDay(trip.depart_from))} – ${shortDay(parseDay(trip.depart_to))} ${trip.depart_to.slice(0, 4)}`),
        ...rulesText(trip).map(r => h("span", { class: "chip" }, r))));
  }

  let chartJobs = [];
  function tripView(trip) {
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

    const summary = h("section", { class: "card summary" });
    if (!best) {
      summary.append(trip.pending
        ? h("div", null, h("p", { class: "hero-label" }, "⏳ First check in progress"),
            h("p", null, `The tracker is looking up flights to ${trip.name} now. Prices usually appear within 15–20 minutes; this page refreshes by itself.`))
        : h("p", { class: "muted" }, "No prices found yet for this trip. They'll appear after the next run."));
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

  /* ── trip dates (every allowed departure, with its return) ─ */
  const DOW = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  function departures(trip) {
    const days = trip.depart_weekdays ? new Set(trip.depart_weekdays.map(d => DOW[d])) : null;
    const nights = trip.nights ? trip.nights[1] : 0;
    const today = new Date();
    const out = [];
    for (let d = parseDay(trip.depart_from); d <= parseDay(trip.depart_to); d = addDays(d, 1)) {
      if (d <= today || (days && !days.has(d.getDay()))) continue;
      // overnight flights: you're in town from about two days after leaving until the return flight
      out.push({ depart: d, arrive: addDays(d, 2), ret: addDays(d, nights) });
    }
    return out;
  }
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function travelMonths(trip) {
    const deps = departures(trip);
    const set = new Set();
    if (!deps.length) return set;
    for (let d = deps[0].arrive; d <= deps[deps.length - 1].ret; d = addDays(d, 1)) set.add(d.getMonth());
    return set;
  }

  /* ── weather ────────────────────────────────────────────── */
  function weatherView(trip) {
    const city = cityOf(trip), w = city.weather;
    const months = travelMonths(trip);
    const deg = v => `${Math.round(v)}°`;
    const mm = v => `${Math.round(v)} mm`;
    const out = [];

    out.push(h("section", { class: "card verdict" },
      h("p", { class: "eyebrow" }, "☀️ Best time to go"),
      h("p", { class: "verdict-text" }, w.verdict),
      h("div", { class: "month-tiles" }, ...MONTHS.map((name, m) => {
        const mean = (w.tmin[m] + w.tmax[m]) / 2;
        const band = mean < 14 ? "cold" : mean < 18 ? "cool" : mean < 22 ? "mild" : mean < 26 ? "warm" : mean < 29 ? "hot" : "scorch";
        return h("div", { class: `mtile t-${band}${months.has(m) ? " on" : ""}` },
          h("span", { class: "mt-name" }, name, months.has(m) ? h("span", { class: "mt-trip", "aria-label": "your travel month" }, "✈️") : null),
          h("span", { class: "mt-temp" }, `${deg(w.tmin[m])}–${deg(w.tmax[m])}`),
          h("span", { class: "mt-rain" }, `💧 ${mm(w.rain[m])}`),
          w.rain_days ? h("span", { class: "mt-days" }, (n => `${n} rainy day${n === 1 ? "" : "s"}`)(Math.round(w.rain_days[m]))) : null);
      })),
      h("p", { class: "mt-legend" }, "✈️ your travel months · colour = how warm: ",
        ...["cold", "cool", "mild", "warm", "hot", "scorch"].map(b => h("span", { class: `sw t-${b}` })),
        " cool → hot")));

    const items = (vals, lo) => MONTHS.map((name, i) => ({
      key: i, name, v: vals[i], lo: lo ? lo[i] : null,
      label: lo ? `${name}: ${deg(lo[i])} to ${deg(vals[i])}` : `${name}: ${mm(vals[i])}`,
    }));
    const tBox = h("div"), rBox = h("div");
    out.push(h("section", { class: "card" },
      h("h2", null, "🌡️ Temperature"),
      h("p", { class: "sub" }, "Average daily low and high, °C · bright months are your travel dates"),
      tBox));
    out.push(h("section", { class: "card" },
      h("h2", null, "🌧️ Rain"),
      h("p", { class: "sub" }, "Average rainfall per month, mm · bright months are your travel dates"),
      rBox));
    chartJobs.push(() => Charts.monthChart(tBox, { items: items(w.tmax, w.tmin), mode: "range", highlight: months,
      format: deg, cls: "temp", height: 200, ariaLabel: `Average temperature by month in ${trip.name}` }));
    chartJobs.push(() => Charts.monthChart(rBox, { items: items(w.rain), mode: "column", highlight: months,
      format: v => String(Math.round(v)), cls: "rain", height: 180, ariaLabel: `Average rainfall by month in ${trip.name}` }));

    // the same numbers as a table
    const table = h("table", { class: "wtable" },
      h("thead", null, h("tr", null, h("th", null, "Month"), h("th", null, "Low"), h("th", null, "High"), h("th", null, "Rain"),
        w.rain_days ? h("th", null, "Rainy days") : null)),
      h("tbody", null, ...MONTHS.map((name, i) => h("tr", { class: months.has(i) ? "on" : "" },
        h("td", null, (months.has(i) ? "✈️ " : "") + name), h("td", null, deg(w.tmin[i])), h("td", null, deg(w.tmax[i])),
        h("td", null, mm(w.rain[i])), w.rain_days ? h("td", null, w.rain_days[i] != null ? String(Math.round(w.rain_days[i])) : "–") : null))));
    out.push(h("section", { class: "card" }, h("h2", null, "📋 Month by month"), h("div", { class: "table-wrap" }, table),
      h("p", { class: "source" }, `${w.station}, ${w.period} averages. Source: `,
        h("a", { href: w.source_url, target: "_blank", rel: "noopener" }, w.source), ".",
        w.rain_days ? " Rainy days = days with 1 mm or more." : "")));
    return out;
  }

  /* ── events & curiosities ───────────────────────────────── */
  const CATS = { cars: ["🏎️", "Cars"], motorcycles: ["🏍️", "Motorcycles"], whisky: ["🥃", "Whisky"], cigars: ["🚬", "Cigars"],
                 watches: ["⌚", "Watches"], culture: ["🎭", "Culture"], sport: ["🏉", "Sport"] };
  const INTERESTS = new Set(["cars", "motorcycles", "whisky", "cigars", "watches"]);
  const STATUS = { confirmed: "✓ Confirmed", expected: "Expected", tba: "Dates TBA", outside: "Not during your dates" };
  function eventDates(e) {
    if (!e.start) return null;
    const a = parseDay(e.start), b = parseDay(e.end || e.start);
    const f = (d, o) => d.toLocaleDateString("en-GB", o);
    if (e.start === (e.end || e.start)) return f(a, { weekday: "short", day: "numeric", month: "short" });
    if (a.getMonth() === b.getMonth()) return `${f(a, { weekday: "short", day: "numeric" })} – ${f(b, { weekday: "short", day: "numeric", month: "short" })}`;
    return `${f(a, { weekday: "short", day: "numeric", month: "short" })} – ${f(b, { weekday: "short", day: "numeric", month: "short" })}`;
  }
  function eventsView(trip) {
    const city = cityOf(trip);
    const deps = departures(trip);
    // cheapest current price per departure date
    const priceByDepart = new Map();
    for (const c of currentOf(trip)) {
      const p = priceByDepart.get(c.depart);
      if (p == null || c.price < p) priceByDepart.set(c.depart, c.price);
    }
    const cheapest = Math.min(...priceByDepart.values());
    const evs = (city.events || []).map(e => {
      const fits = e.start && e.status !== "outside"
        ? deps.filter(d => parseDay(e.start) <= d.ret && parseDay(e.end || e.start) >= d.arrive) : [];
      return { ...e, fits };
    });
    const during = evs.filter(e => e.fits.length)
      .sort((a, b) => (INTERESTS.has(b.cats[0]) - INTERESTS.has(a.cats[0])) || a.start.localeCompare(b.start));
    const later = evs.filter(e => !e.fits.length);
    const mine = during.filter(e => e.cats.some(c => INTERESTS.has(c))).length;

    const card = e => h("article", { class: "event cat-" + e.cats[0] },
      h("div", { class: "ev-date" }, e.start
        ? [h("span", { class: "ev-m" }, parseDay(e.start).toLocaleDateString("en-GB", { month: "short" })),
           h("span", { class: "ev-d" }, String(parseDay(e.start).getDate()))]
        : h("span", { class: "ev-m" }, "TBA")),
      h("div", { class: "ev-body" },
        h("div", { class: "ev-tags" }, ...e.cats.map(c => h("span", { class: "tag tag-" + c }, `${CATS[c][0]} ${CATS[c][1]}`)),
          h("span", { class: "status st-" + e.status }, STATUS[e.status] || e.status)),
        h("h3", null, e.name),
        h("p", { class: "ev-when" }, [eventDates(e), e.when].filter(Boolean).join(" · ")),
        h("p", { class: "ev-where" }, "📍 " + e.where),
        h("p", { class: "ev-note" }, e.note),
        e.fits.length ? h("div", { class: "fits" },
          h("span", { class: "fits-label" }, "You'd be there if you leave"),
          h("div", { class: "fit-chips" }, ...e.fits.map(d => {
            const p = priceByDepart.get(iso(d.depart));
            return h("span", { class: "fit" + (p === cheapest ? " best" : "") },
              d.depart.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) + (p ? ` · ${brl(p)}` : ""));
          }))) : null,
        e.url ? h("a", { class: "ev-link", href: e.url, target: "_blank", rel: "noopener" }, "More info ↗") : null));

    const out = [];
    const researched = !city.auto || (city.research && city.research.status === "done");
    if (researched) out.push(h("section", { class: "card events-head" },
      h("p", { class: "eyebrow" }, "🎉 What's on while you're there"),
      h("p", { class: "ev-summary" }, during.length
        ? `${during.length} event${during.length > 1 ? "s" : ""} during your dates` + (mine ? ` — ${mine} for cars, bikes, whisky, cigars or watches.` : ".")
        : "No big events found during your dates yet."),
      h("p", { class: "muted small" }, !city.auto ? data.content.note
        : city.research && city.research.status === "done"
          ? `Researched by Claude with web search on ${shortDay(parseDay(city.research.at))}. Check dates on the official sites before booking.`
          : "")));
    if (city.auto && (!city.research || city.research.status !== "done")) {
      out.push(h("section", { class: "card" },
        h("h2", null, "🔎 Not researched yet"),
        h("p", null, city.research && city.research.status === "no_key"
          ? "Events and curiosities for new cities are researched by Claude with web search. To turn that on, add an ANTHROPIC_API_KEY secret to your tracker repository (see its README). Weather is already here."
          : "Events for this city are being researched; they'll appear after the next check.")));
    }
    out.push(...during.map(card));
    if (later.length) {
      out.push(h("button", { class: "btn more", "aria-expanded": String(ui.showOther), onclick: () => { ui.showOther = !ui.showOther; render(); } },
        ui.showOther ? "Hide other events" : `Show ${later.length} more (dates not set, or outside your dates)`));
      if (ui.showOther) out.push(...later.map(card));
    }
    if (city.curiosities && city.curiosities.length) {
      out.push(h("section", { class: "card curio" },
        h("h2", null, `💡 Good to know about ${trip.name}`),
        h("ul", null, ...city.curiosities.map(([icon, txt]) => h("li", null, h("span", { class: "ci" }, icon), h("span", null, txt))))));
    }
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

  /* ── F-100 watch ────────────────────────────────────────── */
  const V8_BADGE = {
    stated: ["V8 in the ad", "v8-yes"],
    likely: ["Likely V8 · confirm", "v8-likely"],
    check: ["Check the engine", "v8-check"],
  };
  const SRC_ICON = { webmotors: "🅦", mobiauto: "🅜", napista: "🅝", armazem: "🏚️", instagram: "📸" };

  function renderCars(offlineNote) {
    $("title").textContent = document.title = "F-100 V8";
    $("trip-tabs").hidden = true;
    clearTimeout(refreshTimer);
    document.body.className = "theme-garage";
    setBanner(offlineNote ? [offlineNote] : []);
    const d = data.cars;
    if (!d || !d.sources) {
      $("updated").textContent = "";
      renderMessage("No F-100 check yet",
        "The watch runs every morning at about 8h. To run it now, open the repository's Actions tab and run “F-100 watch – new listings”.");
      return;
    }
    const checked = new Date(d.generated_at);
    $("updated").textContent = `Checked ${ago(checked)}`;
    const sinceDays = d.since ? Math.floor((Date.now() - parseDay(d.since)) / 864e5) : 0;
    const showOthers = ui.carsOthers;
    const list = showOthers ? (d.others || []) : (d.new || []);
    const isToday = r => r.found && r.found.slice(0, 10) === d.generated_at.slice(0, 10);
    const groups = [];
    for (const r of list) {
      const day = r.found.slice(0, 10);
      const g = groups[groups.length - 1];
      if (g && g.day === day) g.items.push(r); else groups.push({ day, items: [r] });
    }
    const content = [
      h("section", { class: "card car-hero" },
        h("div", { class: "car-hero-art", "aria-hidden": "true" }, "🛻"),
        h("p", { class: "hero-label" }, "Ford F-100 · V8 · all of Brazil"),
        h("p", { class: "car-hero-num" }, String(d.today_new || 0),
          h("span", null, d.today_new === 1 ? " new listing today" : " new listings today")),
        h("p", { class: "car-hero-sub" },
          `${(d.new || []).length} new V8 match${(d.new || []).length === 1 ? "" : "es"} since ${d.since ? brDate(d.since) : "the first check"}`,
          h("br"), `${d.tracked} listings already known`),
        h("div", { class: "car-hero-pills" },
          ...d.sources.filter(s => s.ok).map(s => h("span", { class: "car-pill" }, `${SRC_ICON[s.name] || "•"} ${s.label} ${s.count}`)))),
      h("div", { class: "seg car-seg", role: "group", "aria-label": "Which listings" },
        h("button", { "aria-pressed": String(!showOthers), onclick: () => { ui.carsOthers = false; render(); } },
          `V8 matches (${(d.new || []).length})`),
        h("button", { "aria-pressed": String(showOthers), onclick: () => { ui.carsOthers = true; render(); } },
          `Other new F-100s (${(d.others || []).length})`)),
    ];
    if (!list.length) {
      content.push(h("section", { class: "card car-empty" },
        h("p", { class: "car-empty-art", "aria-hidden": "true" }, showOthers ? "🔧" : "🔭"),
        h("h3", null, showOthers ? "No other F-100s yet" : sinceDays < 1 ? "Watching starts today" : "Nothing new yet"),
        h("p", { class: "muted" }, showOthers
          ? "New F-100s that don't look like a V8 (a six, a four-cylinder or diesel, or 1972+ with no V8 mentioned) are kept here, in case you want to double-check."
          : `The ${d.tracked} F-100s listed on ${d.since ? brDate(d.since) : "the first day"} are saved as ones you already know. ` +
            "From tomorrow, every new V8 listing appears here and on your phone, with a direct link.")));
    }
    for (const g of groups) {
      content.push(h("h2", { class: "section-title" }, g.day === d.generated_at.slice(0, 10) ? "Today" : dayLabel(g.day)));
      content.push(...g.items.map(r => carCard(r, isToday(r))));
    }
    content.push(carSources(d));
    content.push(h("p", { class: "footer-note" },
      "How the V8 check works: an ad counts when it mentions a V8 (V8, 272, 292, 302, Y-block…). F-100s made in Brazil " +
      "from 1957 to 1971 left the factory with a V8, so those are shown as “likely” — confirm the engine with the seller. " +
      "From 1972 they came with a six or four-cylinder, so those only count when the ad mentions a V8. " +
      "Webmotors only shows its catalogue version, not the seller's text."));
    $("content").replaceChildren(...content);
  }

  function carCard(r, fresh) {
    const [badge, cls] = V8_BADGE[r.v8] || ["Not a V8 match", "v8-no"];
    const photo = r.photo ? h("img", { src: r.photo, alt: "", loading: "lazy", referrerpolicy: "no-referrer",
      onerror: e => e.target.parentNode.classList.add("no-photo") }) : null;
    const snippet = r.snippet && r.snippet.length > 4 ? h("details", { class: "car-text" },
      h("summary", null, r.source === "instagram" ? "Post text" : "What the ad says"), h("p", null, r.snippet)) : null;
    return h("article", { class: "card car-card" + (fresh ? " fresh" : "") },
      h("a", { class: "car-photo" + (photo ? "" : " no-photo"), href: r.url, target: "_blank", rel: "noopener" },
        photo, h("span", { class: "car-photo-fallback", "aria-hidden": "true" }, "🛻"),
        fresh ? h("span", { class: "car-new" }, "NEW") : null,
        r.year ? h("span", { class: "car-year" }, String(r.year)) : null),
      h("div", { class: "car-body" },
        h("div", { class: "car-badges" },
          h("span", { class: "v8 " + cls }, badge),
          h("span", { class: "car-src" }, `${SRC_ICON[r.source] || ""} ${r.source_label}`)),
        h("h3", { class: "car-title" }, r.title),
        h("p", { class: "car-price" }, r.price ? brl(r.price) : "Price on request"),
        h("p", { class: "car-meta" }, [r.place, r.found ? `found ${when(new Date(r.found))}` : ""].filter(Boolean).join(" · ")),
        h("p", { class: "car-why muted small" }, r.why),
        snippet,
        h("a", { class: "btn primary car-open", href: r.url, target: "_blank", rel: "noopener" }, "Open listing ↗")));
  }

  function carSources(d) {
    const rows = d.sources.map(s => h("li", { class: "car-source" },
      h("span", { class: "car-source-dot " + (s.ok ? "ok" : s.skipped ? "off" : "bad"), "aria-hidden": "true" }),
      h("div", null,
        h("a", { href: s.url, target: "_blank", rel: "noopener" }, s.label),
        h("p", { class: "muted small" }, s.ok
          ? `${s.count} F-100 listing${s.count === 1 ? "" : "s"} · checked ${ago(new Date(s.last_ok))}` +
            ((s.notes || []).length ? ` · ${s.notes.join("; ")}` : "")
          : s.name === "instagram"
            ? `Not connected yet: ${(d.instagram_accounts || []).map(a => "@" + a).join(", ")}. Needs Meta's official API key — see the tracker's README.`
            : `Couldn't be read: ${s.error}${s.last_ok ? ` · last good check ${ago(new Date(s.last_ok))}` : ""}`))));
    const blocked = (d.not_read || []).map(s => h("li", { class: "car-source" },
      h("span", { class: "car-source-dot off", "aria-hidden": "true" }),
      h("div", null, h("a", { href: s.url, target: "_blank", rel: "noopener" }, `${s.label} ↗`), h("p", { class: "muted small" }, s.note))));
    return h("section", { class: "card car-sources" },
      h("h3", null, "Sources checked every morning"), h("ul", null, ...rows),
      h("h3", null, "Check these yourself"), h("ul", null, ...blocked));
  }

  /* ── debentures ─────────────────────────────────────────── */
  /* ── bottom menu: Trackers | My Collection ────────────────
     Each area has its own row of tabs at the top. To catalogue something else
     one day, add a line to COLLECTIONS with its own render function. */
  const AREAS = [
    ["trackers", "Trackers", "M4 19V5M4 19h16M8 15l3.5-4 3 2.5L20 7"],
    ["collection", "My Collection", "M4 4h16v5H4zM5.5 9v11h13V9M10 13h4"],
  ];
  const COLLECTIONS = [["cigars", "🚬", "Cigar Catalogue"], ["whiskies", "🥃", "Whiskey Catalogue"]];
  function renderBottomNav() {
    $("bottom-nav").hidden = false;
    $("bottom-nav").replaceChildren(...AREAS.map(([key, label, icon]) => h("button", {
      "aria-current": ui.area === key ? "page" : null,
      onclick: () => { if (ui.area !== key) { setArea(key); render(); } window.scrollTo({ top: 0 }); },
    }, svgIcon(icon), h("span", null, label))));
    const lounge = ui.area === "collection";
    document.querySelector('meta[name="theme-color"]').content = lounge ? "#17100d" : "#eaf5ff";
    document.documentElement.classList.toggle("lounge", lounge);
  }
  const kit = window.CollectionKit({ api, ApiError, b64enc, b64dec, norm: s => norm(s), store });
  const shared = { h, kit, ApiError, flagOf: cc => flagOf(cc), norm: s => norm(s), isoToday, saveError };
  const cigarCatalogue = window.CigarCatalogue({ ...shared,
    getCigars: () => (data && data.cigars && data.cigars.cigars) || [],
    setCigars: json => { data.cigars = json; store.cache = data; } });
  const whiskeyCatalogue = window.WhiskeyCatalogue({ ...shared,
    getWhiskies: () => (data && data.whiskies && data.whiskies.whiskies) || [],
    getIdeas: () => (data && data.whiskyIdeas && data.whiskyIdeas.ideas) || [],
    setWhiskies: json => { data.whiskies = json; store.cache = data; } });
  const collectionNow = () => ({ cigars: cigarCatalogue, whiskies: whiskeyCatalogue }[ui.collection] || cigarCatalogue);
  function renderCollection(offlineNote) {
    $("title").textContent = document.title = "My Collection";
    $("updated").textContent = "Things I have tried and kept notes on";
    $("trip-tabs").hidden = true;
    clearTimeout(refreshTimer);
    document.body.className = "theme-lounge";
    setBanner(offlineNote ? [offlineNote] : []);
    chartJobs = [];
    collectionNow().render($("content"), () => { if (ui.area === "collection") render(); });
  }

  function renderModes() {
    if (ui.area === "collection") {
      $("modes").hidden = false;
      $("modes").style.gridTemplateColumns = `repeat(${COLLECTIONS.length}, 1fr)`;
      $("modes").replaceChildren(...COLLECTIONS.map(([key, icon, label]) => h("button", { "aria-pressed": String(ui.collection === key),
        onclick: () => { if (ui.collection !== key) { setCollection(key); render(); } window.scrollTo({ top: 0 }); } }, h("span", { "aria-hidden": "true" }, icon), label)));
      return;
    }
    $("modes").style.gridTemplateColumns = "";
    const modes = [["flights", "✈️", "Flights"], ["debentures", "📈", "Debentures"], ["events", "🌍", "Events"], ["cars", "🛻", "F-100"]];
    $("modes").hidden = false;
    $("modes").replaceChildren(...modes.map(([key, icon, label]) => h("button", {
      "aria-pressed": String(ui.mode === key),
      onclick: () => { ui.mode = key; localStorage.setItem("ft.mode", key); render(); window.scrollTo({ top: 0 }); },
    }, h("span", { "aria-hidden": "true" }, icon), label)));
  }

  const brl2Fmt = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2 });
  const sbrl = v => (v > 0.5 ? "+" : v < -0.5 ? "−" : "") + brl(Math.abs(v));
  const num = (v, d = 2) => v.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
  const spct = v => (v > 0.005 ? "+" : v < -0.005 ? "−" : "") + num(Math.abs(v)) + "%";
  const pnlClass = v => v > 0.5 ? "pnl gain" : v < -0.5 ? "pnl loss" : "pnl";
  const rateText = (index, r) => r == null ? "—" : /IPCA|IGP/.test(index || "") ? `${index.replace("+", "")} + ${num(r)}%`
    : index === "Pre" ? `${num(r)}% a.a.` : /DI/.test(index || "") ? `${index} ${num(r)}%` : `${num(r)}%`;
  const brDate = s => parseDay(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

  function renderDebentures(offlineNote) {
    $("title").textContent = document.title = "Debentures";
    $("trip-tabs").hidden = true;
    clearTimeout(refreshTimer);
    document.body.className = "theme-invest";
    setBanner(offlineNote ? [offlineNote] : []);
    chartJobs = [];
    const d = data.debentures;
    if (!d || !d.bonds) {
      $("updated").textContent = "";
      renderMessage("No debenture data yet",
        "Prices are read from ANBIMA every business evening at 21:40. To get them now, run “Debentures – daily prices” in the repository's Actions tab.");
      return;
    }
    $("updated").textContent = d.date ? `ANBIMA prices of ${dayLabel(d.date)}` : "No ANBIMA prices yet";
    const bonds = [...d.bonds].sort((a, b) => (b.priced - a.priced));
    $("content").replaceChildren(debSummary(d), debBars(bonds), ntnbCard(d.ntnb2040), debHistory(d),
      h("h2", { class: "section-title" }, "Your bonds"), ...bonds.map(bondCard),
      h("p", { class: "footer-note" }, "Market prices are ANBIMA's indicative prices (the reference for marking to market), not actual trades. " +
        "“At your rate” is the value on your purchase-rate curve, matched to your broker's balance on the day you noted it."));
    drawCharts();
  }

  function debSummary(d) {
    const t = d.totals;
    const unpriced = d.bonds.filter(b => !b.priced);
    const pct = t.curve ? (t.vs_curve / t.curve) * 100 : null;
    return h("section", { class: "card summary" },
      h("p", { class: "hero-label" }, "Market value vs your purchase rates"),
      h("p", { class: "hero " + pnlClass(t.vs_curve) }, sbrl(t.vs_curve),
        pct != null ? h("span", { class: "hero-pct" }, ` ${spct(pct)}`) : null),
      h("p", { class: "hero-detail2" },
        t.vs_curve < -0.5 ? "Selling today at market prices would give you less than holding at the rates you bought."
          : t.vs_curve > 0.5 ? "Selling today at market prices would give you more than holding at the rates you bought."
            : "Market prices match the rates you bought at.",
        ` ${t.priced} of ${t.count} bonds have a market price.`),
      h("div", { class: "stats" },
        stat("Market value", brl(t.market), "if sold today"),
        stat("At your rates", brl(t.curve), "broker's balance"),
        h("div", { class: "stat" }, h("div", { class: "label" }, "Result vs invested"),
          h("div", { class: "value " + pnlClass(t.vs_invested) }, sbrl(t.vs_invested)),
          h("div", { class: "note" }, `on ${brl(t.invested_compared ?? t.invested_priced)}` +
            ((t.vs_invested_excluded || []).length ? ` · excl. ${t.vs_invested_excluded.join(", ")}` : "")))),
      unpriced.length ? h("p", { class: "muted small" },
        `${unpriced.map(b => b.code).join(", ")}: not valued at market (see below); your broker shows ${brl(t.unpriced_broker_value)}.`) : null);
  }

  /* market vs your rate per bond: diverging bars from zero, blue = gain, red = loss, every bar labelled */
  function debBars(bonds) {
    const rows = bonds.filter(b => b.vs_curve != null);
    if (!rows.length) return null;
    const max = Math.max(...rows.map(b => Math.abs(b.vs_curve)), 1);
    return h("section", { class: "card" },
      h("h2", null, "By bond"),
      h("p", { class: "sub" }, "Market value minus the value at your rate · tap a bond for details"),
      h("div", { class: "dbars", role: "list" }, ...rows.map(b => {
        const w = (Math.abs(b.vs_curve) / max) * 50;
        const pos = b.vs_curve >= 0;
        return h("button", {
          class: "dbar", role: "listitem",
          "aria-label": `${b.code}: ${sbrl(b.vs_curve)} versus your rate`,
          onclick: () => document.getElementById("bond-" + b.code)?.scrollIntoView({ behavior: "smooth", block: "start" }),
        },
          h("span", { class: "dbar-code" }, b.code),
          h("span", { class: "dbar-track" },
            h("span", { class: "dbar-zero" }),
            h("span", { class: "dbar-fill " + (pos ? "pos" : "neg"),
              style: `width:${Math.max(w, 0.6)}%;${pos ? "left:50%" : `right:50%`}` })),
          h("span", { class: "dbar-val " + pnlClass(b.vs_curve) }, sbrl(b.vs_curve)));
      })));
  }

  function debHistory(d) {
    const pts = (d.totals.history || []).map(([day, v]) => ({ t: parseDay(day), v, label: dayLabel(day) }));
    if (pts.length < 2) return null;
    const box = h("div", { class: "chart signed" });
    chartJobs.push(() => Charts.lineChart(box, { points: pts, target: 0, targetText: "Break-even", format: sbrl,
      area: false, height: 170, ariaLabel: "Market value versus your purchase rates over time" }));
    return h("section", { class: "card" }, h("h2", null, "Market vs your rates over time"),
      h("p", { class: "sub" }, "All priced bonds together, each business day"), box);
  }

  function ntnbCard(n) {
    if (!n || !n.history || !n.history.length) {
      return h("section", { class: "card" }, h("h2", null, "NTN-B 2040"),
        h("p", { class: "muted" }, "The rate history appears after the next debentures run."));
    }
    const all = n.history.map(([day, v]) => ({ day, t: parseDay(day), v }));
    const lastT = all[all.length - 1].t;
    const RANGES = [["1M", 31], ["6M", 183], ["1Y", 366], ["5Y", 1827], ["All", Infinity]];
    const span = (lastT - all[0].t) / 864e5;
    const offered = RANGES.filter(([, days], i) => days === Infinity || span > (i ? RANGES[i - 1][1] : 0));
    if (!offered.find(([k]) => k === ui.ntnbRange)) ui.ntnbRange = offered[offered.length - 1][0];
    const days = RANGES.find(([k]) => k === ui.ntnbRange)[1];
    const pts = all.filter(p => (lastT - p.t) / 864e5 <= days)
      .map(p => ({ t: p.t, v: p.v, label: dayLabel(p.day) + (p.t.getFullYear() !== new Date().getFullYear() ? " " + p.t.getFullYear() : "") }));
    const before = dd => { const cut = lastT - dd * 864e5; let r = null; for (const p of all) if (p.t <= cut) r = p; return r; };
    const latest = n.latest || { date: all[all.length - 1].day, rate: all[all.length - 1].v, source: "" };
    const lineLast = all[all.length - 1].v;
    const change = dd => { const p = before(dd); return p ? Math.round((lineLast - p.v) * 100) : null; };
    const bp = v => v == null ? "—" : (v > 0 ? "+" : v < 0 ? "−" : "±") + Math.abs(v) + " bp";
    const box = h("div");
    chartJobs.push(() => Charts.lineChart(box, { points: pts, format: v => num(v) + "%", tickFormat: v => num(v, 1) + "%",
      area: false, height: 190, ariaLabel: `NTN-B 2040 rate, last ${ui.ntnbRange}` }));
    const seg = h("div", { class: "seg", role: "group", "aria-label": "Period" }, ...offered.map(([k]) => h("button", {
      "aria-pressed": String(k === ui.ntnbRange),
      onclick: () => { ui.ntnbRange = k; localStorage.setItem("ft.ntnb", k); render(); },
    }, k)));
    const tableRows = pts.slice(-12).reverse();
    return h("section", { class: "card" },
      h("h2", null, "NTN-B 2040"),
      h("p", { class: "sub" }, "Real rate (IPCA +) of the federal inflation-linked bond maturing 15 Aug 2040"),
      h("div", { class: "stats" },
        stat("Today", `${num(latest.rate)}%`, `${latest.source || "ANBIMA"} · ${shortDay(parseDay(latest.date))}`),
        stat("1 month", bp(change(30)), "change"),
        stat("1 year", bp(change(365)), "change")),
      h("div", { class: "list-head" }, h("span", { class: "muted small" }, n.history.length > 1 ? `${num(pts[0].v)}% → ${num(lineLast)}%` : ""), seg),
      box,
      n.history.length < 2 ? h("p", { class: "empty-chart" }, "The line builds up day by day.") : null,
      h("details", { class: "table-view" }, h("summary", null, "Show as table"),
        h("table", null, h("thead", null, h("tr", null, h("th", null, "Date"), h("th", null, "Rate"))),
          h("tbody", null, ...tableRows.map(p => h("tr", null, h("td", null, brDate(iso(p.t))), h("td", null, num(p.v) + "%")))))),
      h("p", { class: "muted small source" }, "Line: ", h("a", { href: n.source_url, target: "_blank", rel: "noopener" }, n.source),
        latest.source === "ANBIMA" ? " · Today: ANBIMA taxa indicativa" : ""));
  }

  function bondCard(b) {
    const rows = [];
    const row = (label, value, note, cls) => rows.push(h("div", { class: "kv" }, h("span", { class: "k" }, label),
      h("span", { class: "v " + (cls || "") }, value), note ? h("span", { class: "kn" }, note) : null));
    const firstBuy = b.lots.length ? b.lots.map(l => l.bought).sort()[0] : null;
    row("Invested", brl(b.invested), firstBuy ? (b.lots.length > 1 ? `${b.lots.length} purchases from ` : "") + brDate(firstBuy) : "");
    if (b.priced) {
      if (b.curve != null) row("At your rate", brl(b.curve), "broker's balance");
      row("Market value", brl(b.market), b.market_prev != null ? `${sbrl(b.market - b.market_prev)} since the day before` : "if sold today");
      if (b.vs_curve != null) row("Market vs your rate", `${sbrl(b.vs_curve)} (${spct((b.vs_curve / b.curve) * 100)})`, "", pnlClass(b.vs_curve));
      if (b.vs_invested_partial) row("Result vs invested", "—", "needs the coupons/amortizations already paid to you");
      else if (b.vs_invested != null) row("Result vs invested", `${sbrl(b.vs_invested)} (${spct((b.vs_invested / b.invested) * 100)})`,
        b.received ? `incl. ${brl(b.received)} received` : "", pnlClass(b.vs_invested));
    } else {
      if (b.broker_value != null) row("Broker's balance", brl(b.broker_value), b.broker_date ? `on ${brDate(b.broker_date)}` : "");
      if (b.pu != null) row("ANBIMA's last price", `PU ${brl2Fmt.format(b.pu)}`,
        [b.pct_par != null ? `${num(b.pct_par, 1)}% of par` : null, b.date ? brDate(b.date) : null, b.rate_mkt == null ? "no rate published" : null]
          .filter(Boolean).join(" · "));
    }
    const mkt = b.rate_mkt, mine = b.rate_buy;
    const rateLine = b.priced && mkt != null ? h("div", { class: "rates" },
      h("div", null, h("span", { class: "k" }, "Your rate"), h("strong", null, rateText(b.index, mine))),
      h("span", { class: "arrow", "aria-hidden": "true" }, "→"),
      h("div", null, h("span", { class: "k" }, "Market today"), h("strong", null, rateText(b.index, mkt))),
      mine != null ? h("p", { class: "rates-note" }, mkt > mine + 0.005
        ? "The market asks a higher rate than yours, so the bond is worth less than on your curve."
        : mkt < mine - 0.005 ? "The market asks a lower rate than yours, so the bond is worth more than on your curve."
          : "The market rate is the same as yours.") : null) : null;
    const facts = b.priced ? [
      `${num(b.quantity, 0)} unit${b.quantity === 1 ? "" : "s"}${b.quantity_estimated ? " (estimated)" : ""}`,
      b.pu != null ? `PU ${brl2Fmt.format(b.pu)}` : null,
      b.pct_par != null ? `${num(b.pct_par, 1)}% of par` : null,
      b.duration_years != null ? `duration ${num(b.duration_years, 1)} yr` : null,
    ].filter(Boolean).join(" · ") : "";
    return h("section", { class: "card bond", id: "bond-" + b.code },
      h("div", { class: "bond-head" },
        h("div", null, h("h3", null, b.code), h("p", { class: "muted small" }, titleCase(b.issuer))),
        h("div", { class: "bond-tags" },
          b.index ? h("span", { class: "tag" }, b.index) : null,
          b.maturity ? h("span", { class: "tag ghost" }, "until " + b.maturity.slice(-4)) : null,
          !b.priced ? h("span", { class: "tag warn" }, b.pu != null ? "quantity needed" : "no market price") : null)),
      rateLine,
      h("div", { class: "kvs" }, ...rows),
      facts ? h("p", { class: "muted small" }, facts) : null,
      b.lots.length > 1 ? h("ul", { class: "lots" }, ...b.lots.map(l => h("li", null,
        `${brDate(l.bought)} · ${rateText(b.index, l.rate)} · ${brl(l.invested)}` + (l.quantity && !b.quantity_estimated ? ` · ${num(l.quantity, 0)} units` : "")))) : null,
      ...(b.notes || []).map(t => h("p", { class: "note-line" }, t)));
  }
  const titleCase = s => !s ? "" : s === s.toUpperCase()
    ? s.toLowerCase().replace(/(^|[\s/(-])(\p{L})/gu, (m, a, c) => a + c.toUpperCase()).replace(/\b(S\.?a\.?|S\/a)$/i, "S.A.")
    : s;

  /* ── world events (events/data.json, same site; no GitHub key needed) ── */
  // fixed order = validated categorical palette order (blue, orange, aqua, yellow, magenta, green, violet, red)
  const WCATS = [
    { key: "new", icon: "🚗", label: "New cars", color: "#257de0", grad: "linear-gradient(135deg, #1c7ed6 0%, #5f3dc4 100%)" },
    { key: "classic", icon: "🏎️", label: "Classic cars", color: "#f47230", grad: "linear-gradient(135deg, #f76707 0%, #e03131 100%)" },
    { key: "moto", icon: "🏍️", label: "Motorcycles", color: "#00b894", grad: "linear-gradient(135deg, #0ca678 0%, #1971c2 100%)" },
    { key: "whisky", icon: "🥃", label: "Whisky", color: "#f2a600", grad: "linear-gradient(135deg, #fab005 0%, #d9480f 100%)" },
    { key: "wine", icon: "🍷", label: "Wine", color: "#ee7fac", grad: "linear-gradient(135deg, #e64980 0%, #862e9c 100%)" },
    { key: "cigars", icon: "🚬", label: "Cigars", color: "#008a17", grad: "linear-gradient(135deg, #2f9e44 0%, #7c4a1e 100%)" },
    { key: "movies", icon: "🎬", label: "Movies", color: "#6a4ce2", grad: "linear-gradient(135deg, #7048e8 0%, #c2255c 100%)" },
    { key: "edm", icon: "🎧", label: "Electronic", color: "#e34948", grad: "linear-gradient(135deg, #ff2e63 0%, #7b2ff7 55%, #0891b2 100%)" },
  ];
  const wcat = k => WCATS.find(c => c.key === k) || WCATS[0];
  let wev = null, wevLand = null, wevLoading = false, wevError = null;
  try { wev = JSON.parse(localStorage.getItem("ft.wev")); } catch { wev = null; }

  async function loadWorldEvents() {
    if (wevLoading) return;
    wevLoading = true;
    try {
      const [d, land] = await Promise.all([
        fetch("events/data.json", { cache: "no-cache" }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }),
        wevLand ? wevLand : fetch("events/land-path.txt").then(r => r.ok ? r.text() : null).catch(() => null),
      ]);
      wev = d; wevLand = land; wevError = null;
      try { localStorage.setItem("ft.wev", JSON.stringify(d)); } catch { /* quota */ }
    } catch (e) {
      wevError = wev ? null : "Couldn't load the events list. Check your connection and tap refresh.";
    } finally {
      wevLoading = false;
      if (ui.mode === "events") render();
    }
  }

  function wevSpan(ev) {
    // next.more lists further dates of the same edition (a second weekend): use the first one not over yet
    const dates = [ev.next, ...(ev.next.more || [])];
    const n = dates.find(d => (d.end || d.start) >= isoToday()) || dates[dates.length - 1];
    const monthOnly = n.start.length === 7;
    const first = parseDay(monthOnly ? n.start + "-01" : n.start);
    const last = monthOnly ? new Date(first.getFullYear(), first.getMonth() + 1, 0) : parseDay(n.end || n.start);
    return { first, last, monthOnly };
  }
  function wevWhen(ev) {
    const { first, last, monthOnly } = wevSpan(ev);
    if (monthOnly) return first.toLocaleDateString("en-GB", { month: "long", year: "numeric" }) + " · dates TBA";
    const d = x => x.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
    if (+first === +last) return d(first) + " " + first.getFullYear();
    const y = first.getFullYear() === last.getFullYear() ? "" : ` ${first.getFullYear()}`;
    return `${d(first)}${y} – ${d(last)} ${last.getFullYear()}`;
  }
  function wevCountdown(ev) {
    const { first, last, monthOnly } = wevSpan(ev);
    const today = parseDay(isoToday());
    if (last < today) return null;
    if (first <= today) return "Happening now";
    const days = Math.round((first - today) / 864e5);
    if (monthOnly) { const m = (first.getFullYear() - today.getFullYear()) * 12 + first.getMonth() - today.getMonth(); return m <= 0 ? "This month" : m === 1 ? "Next month" : `In ${m} months`; }
    return days === 1 ? "Tomorrow" : days < 60 ? `In ${days} days` : `In ${Math.round(days / 30.4)} months`;
  }
  function wevGoogle(ev) {
    const { first, last } = wevSpan(ev);
    const end = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1);
    const f = x => iso(x).replace(/-/g, "");
    const q = new URLSearchParams({ action: "TEMPLATE", text: ev.name + (ev.next.status === "confirmed" ? "" : " (expected dates)"),
      dates: `${f(first)}/${f(end)}`, details: `${ev.desc}\n\n${ev.url || ""}`, location: [ev.venue, ev.city].filter(Boolean).join(", ") });
    return "https://calendar.google.com/calendar/render?" + q;
  }

  function wevFiltered() {
    const w = ui.wevWhere;
    return wev.events.filter(e => (ui.wevCat === "all" || e.cats.includes(ui.wevCat)) &&
      ((e.br && w.br) || ((!e.br || e.worldwide) && w.abroad)));
  }

  function renderWorldEvents() {
    $("title").textContent = document.title = "Events";
    $("trip-tabs").hidden = true;
    clearTimeout(refreshTimer);
    document.body.className = "theme-party";
    setBanner([]);
    chartJobs = [];
    if (!wev || !wevLand) loadWorldEvents();
    if (!wev) {
      $("updated").textContent = "";
      if (wevError) renderMessage("Events", wevError);
      else $("content").replaceChildren(h("div", { class: "card" }, h("p", { class: "muted" }, "Loading events…")));
      return;
    }
    $("updated").textContent = `${wev.events.length} major events · checked ${shortDay(parseDay((wev.checked_cats || {})[ui.wevCat] || wev.checked))}`;
    const list = wevFiltered().map(e => ({ e, s: wevSpan(e) }));
    const today = parseDay(isoToday());
    const upcoming = list.filter(x => x.s.last >= today).sort((a, b) => a.s.first - b.s.first || a.s.monthOnly - b.s.monthOnly);
    const past = list.filter(x => x.s.last < today && !x.e.once);  // one-off shows just disappear once they are over

    const out = [wevHero(upcoming), wevFilters(), wevMap(upcoming.map(x => x.e))];
    if (!upcoming.length && !past.length) {
      out.push(h("div", { class: "card wev-empty" }, h("p", { class: "wev-empty-icon" }, wcat(ui.wevCat).icon),
        h("p", null, ui.wevCat === "cigars" && ui.wevWhere.br && !ui.wevWhere.abroad
          ? "No major cigar festival in Brazil yet — Bahia's Recôncavo makes fine cigars, but its events are small. Switch on Abroad to see Havana, the Dominican Republic and Nicaragua."
          : "No major events match these filters.")));
    }
    let month = "";
    for (const { e, s } of upcoming) {
      const key = s.first.getFullYear() * 12 + s.first.getMonth();
      if (key !== month) {
        month = key;
        out.push(h("h2", { class: "wev-month" }, s.first.toLocaleDateString("en-GB", { month: "long" }),
          h("span", null, " " + s.first.getFullYear())));
      }
      out.push(wevCard(e));
    }
    if (past.length) {
      out.push(h("h2", { class: "wev-month" }, "Next dates not out yet"));
      out.push(...past.map(x => wevCard(x.e, true)));
    }
    out.push(h("p", { class: "footer-note" },
      "A hand-picked list of the most important events in each area, checked " + brDate(wev.checked) +
      Object.entries(wev.checked_cats || {}).map(([k, d]) => ` (${wcat(k).label.toLowerCase()}: ${brDate(d)})`).join("") + ". " +
      "“Expected” dates follow each event's usual timing — confirm on the official site before booking. " +
      "Photos from Wikimedia Commons, credited on each photo."));
    $("content").replaceChildren(...out);
    wevWireCarousels();
  }

  function wevHero(upcoming) {
    const next = upcoming.find(x => x.e.next.status !== "uncertain");
    const cats = WCATS.map(c => h("span", { class: "wev-hero-ico", style: `background:${c.grad}` }, c.icon));
    return h("section", { class: "wev-hero" },
      h("div", { class: "wev-hero-icons", "aria-hidden": "true" }, ...cats),
      h("p", { class: "cb-kicker" }, "Your interests, worldwide"),
      h("h2", { class: "wev-hero-title" }, "The big events"),
      h("p", { class: "wev-hero-sub" }, `${wev.events.length} of the most important events in cars, motorcycles, whisky, wine, cigars, movies and electronic music — ` +
        `${wev.events.filter(e => e.br).length} in Brazil.`),
      next ? h("button", { class: "wev-next", onclick: () => wevScrollTo(next.e.id) },
        h("span", null, "Next up"), h("strong", null, `${wcat(next.e.cats[0]).icon} ${next.e.name}`),
        h("span", null, `${wevCountdown(next.e)} · ${flagOf(next.e.cc)} ${next.e.city}`)) : null);
  }

  function wevFilters() {
    const setCat = k => { ui.wevCat = k; localStorage.setItem("ft.wevCat", k); ui.wevPin = null; render(); };
    const toggleWhere = k => {
      const w = { ...ui.wevWhere, [k]: !ui.wevWhere[k] };
      if (!w.br && !w.abroad) w[k === "br" ? "abroad" : "br"] = true;  // never both off
      ui.wevWhere = w; localStorage.setItem("ft.wevWhere", JSON.stringify(w)); ui.wevPin = null; render();
    };
    const count = k => wev.events.filter(e => k === "all" || e.cats.includes(k)).length;
    return h("section", { class: "wev-filters" },
      h("div", { class: "wev-cats", role: "group", "aria-label": "Topic" },
        h("button", { class: "wev-cat", "aria-pressed": String(ui.wevCat === "all"), style: "--cg: linear-gradient(135deg,#f76707,#d6336c,#7048e8,#1c7ed6)", onclick: () => setCat("all") },
          h("span", { class: "wev-cat-ico" }, "✨"), "All", h("small", null, count("all"))),
        ...WCATS.map(c => h("button", { class: "wev-cat", "aria-pressed": String(ui.wevCat === c.key), style: `--cg:${c.grad};--cc:${c.color}`, onclick: () => setCat(c.key) },
          h("span", { class: "wev-cat-ico" }, c.icon), c.label, h("small", null, count(c.key))))),
      h("div", { class: "wev-where", role: "group", "aria-label": "Where" },
        h("button", { "aria-pressed": String(ui.wevWhere.br), onclick: () => toggleWhere("br") },
          h("span", { class: "wev-check", "aria-hidden": "true" }, ui.wevWhere.br ? "✓" : ""), "🇧🇷 In Brazil"),
        h("button", { "aria-pressed": String(ui.wevWhere.abroad), onclick: () => toggleWhere("abroad") },
          h("span", { class: "wev-check", "aria-hidden": "true" }, ui.wevWhere.abroad ? "✓" : ""), "🌍 Abroad")));
  }

  /* world map: equirectangular land outline (Natural Earth, public domain), one dot per event */
  function wevMap(events) {
    if (!wevLand) return null;
    const NS = "http://www.w3.org/2000/svg";
    const s = (tag, attrs, parent) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (parent) parent.append(n); return n; };
    const brOnly = ui.wevWhere.br && !ui.wevWhere.abroad;
    const vb = brOnly ? [100, 74, 56, 50] : [0, 0, 360, 142];
    const k = vb[2] / 360;
    const svg = s("svg", { viewBox: vb.join(" "), class: "wev-svg", role: "img", "aria-label": `Map of ${events.length} events` });
    const defs = s("defs", {}, svg);
    const lg = s("linearGradient", { id: "landg", x1: 0, y1: 0, x2: 1, y2: 1 }, defs);
    s("stop", { offset: "0", "stop-color": "#c5f6fa" }, lg); s("stop", { offset: "1", "stop-color": "#e5dbff" }, lg);
    s("path", { d: wevLand, class: "wev-land" }, svg);
    const tip = h("div", { class: "wev-pin-tip", hidden: true });
    // dots, a little apart when events share a city
    const seen = new Map();
    const pinned = [];
    for (const e of events) {
      let x = e.lon + 180, y = 84 - e.lat;
      const key = `${Math.round(x / (3 * k))},${Math.round(y / (3 * k))}`;
      const n = seen.get(key) || 0; seen.set(key, n + 1);
      if (n) { const a = n * 2.4; x += Math.cos(a) * 2.6 * k; y += Math.sin(a) * 2.6 * k; }
      const c = wcat(e.cats[0]);
      const g = s("g", { class: "wev-pin", tabindex: 0, role: "button", "aria-label": `${e.name}, ${wevWhen(e)}` }, svg);
      s("circle", { cx: x, cy: y, r: 7 * k, class: "wev-pin-hit" }, g);
      s("circle", { cx: x, cy: y, r: 4.2 * k, fill: c.color, class: "wev-pin-glow" }, g);
      s("circle", { cx: x, cy: y, r: 2.6 * k, fill: c.color, class: "wev-pin-dot", "stroke-width": 0.8 * k }, g);
      const show = () => {
        for (const p of pinned) p.classList.remove("on");
        g.classList.add("on"); ui.wevPin = e.id;
        tip.hidden = false;
        tip.replaceChildren(h("span", { class: "wev-pin-ico", style: `background:${c.grad}` }, c.icon),
          h("div", null, h("strong", null, e.name), h("span", null, `${wevWhen(e)} · ${flagOf(e.cc)} ${e.city}`)),
          h("button", { class: "btn small", onclick: () => wevScrollTo(e.id) }, "Show"));
      };
      g.addEventListener("click", show);
      g.addEventListener("keydown", ev => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); show(); } });
      pinned.push(g);
      if (ui.wevPin === e.id) requestAnimationFrame(show);
    }
    const present = WCATS.filter(c => events.some(e => e.cats[0] === c.key));
    return h("section", { class: "card wev-map" },
      h("div", { class: "list-head" }, h("h2", null, brOnly ? "🗺️ Brazil" : "🗺️ Around the world"),
        h("span", { class: "muted small" }, `${events.length} upcoming · tap a dot`)),
      h("div", { class: "wev-svg-wrap" }, svg),
      tip,
      present.length > 1 ? h("div", { class: "wev-legend" }, ...present.map(c =>
        h("span", null, h("i", { style: `background:${c.color}` }), c.label))) : null);
  }

  function wevScrollTo(id) {
    const el = document.getElementById("wev-" + id);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
  }

  function wevCard(e, past) {
    const c = wcat(e.cats[0]);
    const cd = past ? null : e.next.status === "uncertain" ? "Not announced" : wevCountdown(e);
    const status = e.next.status;
    const photos = e.photos || [];
    const media = h("div", { class: "wev-media", style: `--cg:${c.grad}` });
    if (photos.length) {
      const strip = h("div", { class: "wev-strip" }, ...photos.map((p, i) => h("figure", { "data-i": i },
        h("img", { src: p.src, alt: `${e.name} — photo ${i + 1}`, loading: "lazy", decoding: "async", referrerpolicy: "no-referrer",
          onerror: ev => ev.target.closest("figure").classList.add("broken") }))));
      media.append(strip);
      if (photos.length > 1) media.append(h("div", { class: "wev-dots", "aria-hidden": "true" }, ...photos.map((p, i) => h("i", { class: i ? "" : "on" }))));
    } else {
      media.classList.add("art");
      media.append(h("div", { class: "wev-art", "aria-hidden": "true" }, h("span", null, c.icon), h("i"), h("i"), h("i")));
    }
    media.append(
      h("div", { class: "wev-badges" }, ...e.cats.map(k => h("span", { class: "wev-badge", style: `background:${wcat(k).grad}` }, `${wcat(k).icon} ${wcat(k).label}`)),
        e.horror ? h("span", { class: "wev-badge horror" }, "🩸 Horror") : null),
      cd ? h("span", { class: "wev-count" + (cd === "Happening now" ? " live" : "") }, cd) : null,
      h("div", { class: "wev-place" }, `${flagOf(e.cc)} ${e.city}`));
    const credit = photos.length ? h("p", { class: "wev-credit" }) : null;
    const setCredit = i => { const p = photos[i]; if (credit && p) credit.replaceChildren("📷 ", ...(e.photo_caption ? [e.photo_caption, " · "] : []), h("a", { href: p.page, target: "_blank", rel: "noopener" }, `${p.credit} · ${p.license}`), " · Wikimedia Commons"); };
    setCredit(0);
    media._setCredit = setCredit;
    const statusTag = status === "confirmed" ? h("span", { class: "wev-status ok" }, "✓ Confirmed")
      : status === "uncertain" ? h("span", { class: "wev-status warn" }, "⚠️ Uncertain") : h("span", { class: "wev-status" }, "Expected");
    return h("article", { class: "wev-card", id: "wev-" + e.id, style: `--cg:${c.grad};--cc:${c.color}` },
      media, credit,
      h("div", { class: "wev-body" },
        h("h3", null, e.name),
        h("div", { class: "wev-facts" },
          h("div", { class: "wev-fact" }, h("span", { class: "k" }, "📅 When"),
            h("span", null, past ? `Usually ${e.usual.charAt(0).toLowerCase() + e.usual.slice(1)}` : wevWhen(e), " ", past ? null : statusTag)),
          h("div", { class: "wev-fact" }, h("span", { class: "k" }, "📍 Where"), h("span", null, [e.venue, e.city].filter(Boolean).join(" · "))),
          e.since || e.every ? h("div", { class: "wev-fact" }, h("span", { class: "k" }, "🏛️ Since"),
            h("span", null, [e.since, e.every && `every ${e.every}`,
              e.since && new Date().getFullYear() - e.since > 1 ? `${new Date().getFullYear() - e.since} years running` : null].filter(Boolean).join(" · "))) : null,
          e.next.note ? h("p", { class: "wev-note" }, e.next.note) : null),
        h("p", { class: "wev-desc" }, e.desc),
        e.highlights && e.highlights.length ? h("ul", { class: "wev-hl" }, ...e.highlights.map(t => h("li", null, t))) : null,
        h("div", { class: "wev-actions" },
          past ? null : h("a", { class: "btn primary", href: e.ics, "aria-label": `Add ${e.name} to your calendar` }, "📅 Add to Calendar"),
          past ? null : h("a", { class: "btn", href: wevGoogle(e), target: "_blank", rel: "noopener" }, "Google Cal"),
          e.url ? h("a", { class: "btn", href: e.url, target: "_blank", rel: "noopener" }, "🌐 Website") : null)));
  }

  function wevWireCarousels() {
    for (const media of document.querySelectorAll(".wev-media")) {
      const strip = media.querySelector(".wev-strip");
      if (!strip) continue;
      const dots = [...media.querySelectorAll(".wev-dots i")];
      let cur = 0;
      strip.addEventListener("scroll", () => {
        const i = Math.round(strip.scrollLeft / strip.clientWidth);
        if (i !== cur) { cur = i; dots.forEach((d, j) => d.classList.toggle("on", j === i)); media._setCredit && media._setCredit(i); }
      }, { passive: true });
    }
  }


  function drawCharts() { for (const job of chartJobs) job(); }

  /* ── add / edit destinations (saved to trips.json in the tracker repository) ── */
  let airports = null;
  async function loadAirports() {
    if (!airports) {
      const res = await fetch("airports.json");
      if (!res.ok) throw new Error("Couldn't load the airport list");
      airports = (await res.json()).airports.map(a => ({
        iata: a[0], city: a[1].replace(/\s*\(.*\)\s*$/, ""), name: a[2], country: a[3], cc: a[4], lat: a[5], lon: a[6], big: a[7],
        key: norm([a[0], a[1], a[2], a[3], a[8] || ""].join(" ")),
      }));
    }
    return airports;
  }
  const norm = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  function searchAirports(q) {
    q = norm(q.trim());
    if (q.length < 2) return [];
    const words = q.split(/\s+/);
    const scored = [];
    for (const a of airports) {
      if (!words.every(w => a.key.includes(w))) continue;
      const score = (a.iata.toLowerCase() === q ? 0 : norm(a.city).startsWith(q) ? 1 : norm(a.name).includes(q) ? 2 : 3) - a.big * 0.5;
      scored.push([score, a]);
    }
    return scored.sort((x, y) => x[0] - y[0]).slice(0, 8).map(x => x[1]);
  }
  const flagOf = cc => (cc && /^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map(c => 0x1f1e6 + c.charCodeAt(0) - 65)) : "📍");

  async function readTripsFile() {
    const j = JSON.parse(await api("/contents/trips.json", false));
    return { sha: j.sha, json: JSON.parse(b64dec(j.content)) };
  }
  async function writeTrips(change, message) {
    for (let attempt = 0; ; attempt++) {
      const f = await readTripsFile();
      change(f.json.trips);
      try {
        await api("/contents/trips.json", false, "PUT",
          { message, content: b64enc(JSON.stringify(f.json, null, 2) + "\n"), sha: f.sha });
        return f.json;
      } catch (e) {
        if (e instanceof ApiError && (e.status === 409 || e.status === 422) && attempt === 0) continue;  // changed meanwhile
        throw e;
      }
    }
  }
  function saveError(e) {
    if (e instanceof ApiError && (e.status === 403 || e.status === 404))
      return "Your GitHub key can only read. On github.com open Settings → Developer settings → Fine-grained tokens → your key, " +
             "set Repository permissions → Contents to “Read and write”, save, and try again (no need to paste the key again).";
    if (e instanceof ApiError && e.status === 401) return "GitHub didn't accept your key. Paste a new one in Settings.";
    return "Couldn't save: " + (e.message || e);
  }

  const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
  const addIsoDays = (isoStr, n) => { const d = parseDay(isoStr); d.setDate(d.getDate() + n); return iso(d); };
  const daysBetween = (a, b) => Math.round((parseDay(b) - parseDay(a)) / 864e5);
  function openTripEditor(trip, opts = {}) {
    const dlg = $("trip-dialog");
    const editing = !!trip;
    const files = (data.tripsFile && data.tripsFile.trips) || [];
    const model = files[0] || {};  // new trips copy your usual rules from the first one
    const src = editing ? trip.file : {
      origins: model.origins || ["GRU"], depart_weekdays: model.depart_weekdays || ["fri"],
      depart_after: model.depart_after ?? "18:00", nights: model.nights || [11, 11], home_by: model.home_by ?? "wed 08:00",
      adults: model.adults || 1, max_stops: model.max_stops ?? "fewest",
    };
    let place = editing ? { ...(trip.file.place || {}), iata: trip.destinations[0] } : null;

    const field = (label, input, hint) => h("label", null, label, input, hint ? h("span", { class: "hint" }, hint) : null);
    const err = h("p", { class: "error", role: "alert" });
    // destination
    const search = h("input", { type: "search", placeholder: "City or airport, e.g. Tokyo", autocomplete: "off", spellcheck: "false" });
    const results = h("div", { class: "ap-results", role: "listbox" });
    const chosen = h("div", { class: "ap-chosen" });
    const cityName = h("input", { type: "text", maxlength: "40", autocomplete: "off" });
    const showPlace = () => {
      chosen.replaceChildren();
      if (!place) { search.hidden = false; return; }
      search.hidden = true; results.replaceChildren();
      chosen.append(h("span", { class: "ap-flag" }, flagOf(place.country_code)),
        h("span", null, h("strong", null, `${place.airport || place.iata} (${place.iata})`), h("br"), h("span", { class: "muted small" }, place.country || "")),
        editing ? null : h("button", { type: "button", class: "btn small ghost", onclick: () => { place = null; showPlace(); search.focus(); } }, "Change"));
    };
    search.addEventListener("input", async () => {
      try { await loadAirports(); } catch (e) { err.textContent = e.message; return; }
      results.replaceChildren(...searchAirports(search.value).map(a => h("button", {
        type: "button", class: "ap-item", role: "option",
        onclick: () => {
          place = { iata: a.iata, city: a.city, country: a.country, country_code: a.cc, airport: a.name, lat: a.lat, lon: a.lon };
          if (!cityName.value) cityName.value = a.city || a.name;
          showPlace();
        },
      }, h("span", { class: "ap-code" }, a.iata),
        h("span", null, h("strong", null, a.city || a.name), h("br"), h("span", { class: "muted small" }, `${a.name} · ${a.country}`)))));
    });
    // dates and target
    const from = h("input", { type: "date", min: isoToday(), value: src.depart_from || "" });
    const to = h("input", { type: "date", min: isoToday(), value: src.depart_to || "" });
    // exact dates: one departure and one return date, optionally a few days either way
    const srcNights = (src.nights && (Array.isArray(src.nights) ? src.nights[1] : src.nights)) || 11;
    const exactInit = editing && !(src.depart_weekdays && src.depart_weekdays.length) && daysBetween(src.depart_from, src.depart_to) <= 6;
    const flexInit = exactInit ? Math.floor(daysBetween(src.depart_from, src.depart_to) / 2) : 0;
    const depDate = h("input", { type: "date", min: isoToday(), value: exactInit ? addIsoDays(src.depart_from, flexInit) : "" });
    const retDate = h("input", { type: "date", min: isoToday(), value: exactInit ? addIsoDays(src.depart_from, flexInit + srcNights) : "" });
    const flex = h("select", null, ...[[0, "Exact dates"], [1, "± 1 day"], [2, "± 2 days"], [3, "± 3 days"]]
      .map(([v, l]) => h("option", { value: String(v), selected: v === flexInit ? "" : null }, l)));
    let mode = exactInit ? "exact" : "weekly";
    const target = h("input", { type: "text", inputmode: "numeric", placeholder: "e.g. 9000", value: src.alert_below != null ? String(src.alert_below) : "" });
    const origin = h("input", { type: "text", maxlength: "3", autocapitalize: "characters", autocomplete: "off", value: (src.origins || ["GRU"])[0] });
    // rules
    const wdBoxes = WEEKDAYS.map(d => h("input", { type: "checkbox", value: d, checked: (src.depart_weekdays || []).map(x => String(x).slice(0, 3).toLowerCase()).includes(d) ? "" : null }));
    const hourSel = (val, anyLabel) => h("select", null, h("option", { value: "" }, anyLabel),
      ...Array.from({ length: 24 }, (_, i) => h("option", { value: String(i), selected: val != null && parseInt(val, 10) === i ? "" : null }, `${String(i).padStart(2, "0")}:00`)));
    const after = hourSel(src.depart_after, "Any time");
    const nightsIn = h("input", { type: "number", min: "1", max: "60", value: String(srcNights) });
    const [hbDay, hbTime] = src.home_by ? String(src.home_by).toLowerCase().split(/\s+/) : ["", "08:00"];
    const homeDay = h("select", null, h("option", { value: "" }, "No limit"),
      ...WEEKDAYS.map(d => h("option", { value: d, selected: hbDay.startsWith(d) ? "" : null }, WD[d])));
    const homeTime = h("input", { type: "time", value: hbTime || "08:00", step: "900" });
    const stops = h("select", null, ...[["fewest", "Fewest"], ["0", "Nonstop only"], ["1", "Up to 1 stop"], ["2", "Up to 2 stops"], ["", "Any"]]
      .map(([v, l]) => h("option", { value: v, selected: String(src.max_stops ?? "") === v ? "" : null }, l)));
    const adults = h("input", { type: "number", min: "1", max: "9", value: String(src.adults || 1) });
    const save = h("button", { type: "submit", class: "btn primary" }, editing ? "Save changes" : "Add and start tracking");

    // ── when: departure and return dates ──
    const modeBtns = [["weekly", "Every week"], ["exact", "Exact dates"]].map(([m, label]) =>
      h("button", { type: "button", "aria-pressed": String(mode === m), onclick: () => { mode = m; syncWhen(); } }, label));
    const weeklyBox = h("div", null,
      h("div", { class: "grid2" }, field("First departure", from), field("Last departure", to)),
      h("fieldset", { class: "wd" }, h("legend", null, "Leave on"),
        ...wdBoxes.map((b, i) => h("label", { class: "wd-chip" }, b, h("span", null, WD[WEEKDAYS[i]])))),
      field("Nights away", nightsIn, "Days from departure to the return flight"));
    const exactBox = h("div", null,
      h("div", { class: "grid2" }, field("Departure", depDate), field("Return flight", retDate)),
      field("Flexibility", flex, "Also check a few days earlier and later (same trip length)"));
    const preview = h("div", { class: "when-preview", "aria-live": "polite" });
    const whenCard = h("section", { class: "when" },
      h("p", { class: "eyebrow" }, "📅 When"),
      h("div", { class: "seg mode" }, ...modeBtns),
      weeklyBox, exactBox,
      h("div", { class: "grid2" }, field("Leaves after", after), h("div")),
      h("div", { class: "grid2" }, field("Land home by", homeDay, "Return must land by then"), field("at", homeTime)),
      preview);

    // the same date list the tracker will build
    function plannedDates() {
      const today = isoToday(), out = [];
      if (mode === "weekly") {
        const n = parseInt(nightsIn.value, 10);
        const wds = WEEKDAYS.filter((d, i) => wdBoxes[i].checked);
        if (!from.value || !to.value || !(n >= 1) || to.value < from.value) return null;
        for (let d = from.value > today ? from.value : today; d <= to.value; d = addIsoDays(d, 1)) {
          if (wds.length && !wds.includes(WEEKDAYS[(parseDay(d).getDay() + 6) % 7])) continue;
          out.push([d, addIsoDays(d, n)]);
          if (out.length > 200) break;
        }
      } else {
        if (!depDate.value || !retDate.value || retDate.value <= depDate.value) return null;
        const n = daysBetween(depDate.value, retDate.value), f = +flex.value;
        for (let k = -f; k <= f; k++) { const d = addIsoDays(depDate.value, k); if (d >= today) out.push([d, addIsoDays(d, n)]); }
      }
      return out;
    }
    function syncWhen() {
      modeBtns.forEach((b, i) => b.setAttribute("aria-pressed", String((i === 0 ? "weekly" : "exact") === mode)));
      weeklyBox.hidden = mode !== "weekly"; exactBox.hidden = mode !== "exact";
      const list = plannedDates();
      preview.replaceChildren();
      if (!list) { preview.append(h("p", { class: "muted small" }, mode === "weekly" ? "Choose the first and last departure dates." : "Choose the departure and return dates.")); return; }
      if (!list.length) { preview.append(h("p", { class: "muted small" }, "No departures match these settings.")); return; }
      const fmt = ([d, r]) => `${dayLabel(d)} → ${dayLabel(r)}`;
      const shown = list.length <= 4 ? list : [list[0], list[1], null, list[list.length - 1]];
      const home = homeDay.value ? ` · home by ${WD[homeDay.value]} ${homeTime.value || "08:00"}` : "";
      preview.append(
        h("p", { class: "wp-head" }, `${list.length} trip${list.length > 1 ? "s" : ""} to check`,
          h("span", { class: "muted" }, ` · ${daysBetween(list[0][0], list[0][1])} nights${home}`)),
        h("div", { class: "wp-list" }, ...shown.map(x => h("span", { class: "fit" + (x ? "" : " gap") }, x ? fmt(x) : "…"))),
        ...(list.length > 20 ? [h("p", { class: "muted small" }, "That's a lot of dates: each one gets re-checked less often.")] : []));
    }
    for (const el of [from, to, nightsIn, depDate, retDate, flex, homeDay, homeTime, ...wdBoxes])
      el.addEventListener(el.tagName === "SELECT" || el.type === "checkbox" ? "change" : "input", syncWhen);
    depDate.addEventListener("change", () => {  // keep the trip length when the departure moves
      if (depDate.value && (!retDate.value || retDate.value <= depDate.value)) retDate.value = addIsoDays(depDate.value, parseInt(nightsIn.value, 10) || 11);
      syncWhen();
    });
    syncWhen();

    const form = h("form", { method: "dialog" },
      h("h2", { id: "trip-dialog-title" }, editing ? `Edit ${trip.name}` : "Add a destination"),
      editing ? null : h("p", { class: "muted" }, "Pick the airport. Prices, weather and events appear in about 15 minutes."),
      field("Destination", h("div", null, search, results, chosen)),
      editing ? null : field("City name", cityName, "As shown in the app"),
      whenCard,
      h("div", { class: "grid2" }, field("Target price (R$)", target, "Alert when the total is at or below"), field("From", origin, "Airport code")),
      h("details", { class: "rules" }, h("summary", null, "More options"),
        h("div", { class: "grid2" }, field("Stops", stops), field("Adults", adults))),
      err,
      h("div", { class: "dialog-actions" },
        editing ? h("button", { type: "button", class: "btn ghost danger", onclick: () => removeTrip(trip, err) }, "Remove")
                : h("button", { type: "button", class: "btn ghost", onclick: () => dlg.close() }, "Cancel"),
        save));

    form.addEventListener("submit", async e => {
      e.preventDefault();
      err.textContent = "";
      if (!place) { err.textContent = "Choose the destination airport."; return; }
      let dFrom, dTo, n, days;
      if (mode === "weekly") {
        if (!from.value || !to.value) { err.textContent = "Choose the first and last departure dates."; return; }
        if (to.value < from.value) { err.textContent = "The last departure is before the first."; return; }
        dFrom = from.value; dTo = to.value; n = parseInt(nightsIn.value, 10);
        days = WEEKDAYS.filter((d, i) => wdBoxes[i].checked);
      } else {
        if (!depDate.value || !retDate.value) { err.textContent = "Choose the departure and return dates."; return; }
        if (retDate.value <= depDate.value) { err.textContent = "The return has to be after the departure."; return; }
        const f = +flex.value;
        dFrom = addIsoDays(depDate.value, -f); dTo = addIsoDays(depDate.value, f);
        n = daysBetween(depDate.value, retDate.value); days = [];
        if (dFrom < isoToday()) dFrom = isoToday();
      }
      if (dTo < isoToday()) { err.textContent = "Those dates are in the past."; return; }
      if (!(plannedDates() || []).length) { err.textContent = "No departures match these settings."; return; }
      const tval = target.value.replace(/[^\d]/g, "");
      const orig = origin.value.trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(orig)) { err.textContent = "“From” should be a 3-letter airport code, like GRU."; return; }
      if (!(n >= 1 && n <= 60)) { err.textContent = "The trip should be 1 to 60 nights."; return; }
      const rules = {
        origins: [orig], destinations: [place.iata],
        depart_from: dFrom, depart_to: dTo,
        ...(days.length && days.length < 7 ? { depart_weekdays: days } : {}),
        ...(after.value !== "" ? { depart_after: `${after.value.padStart(2, "0")}:00` } : {}),
        nights: [n, n],
        ...(homeDay.value ? { home_by: `${homeDay.value} ${homeTime.value || "08:00"}` } : {}),
        adults: Math.min(9, Math.max(1, parseInt(adults.value, 10) || 1)),
        ...(stops.value === "fewest" ? { max_stops: "fewest" } : stops.value !== "" ? { max_stops: +stops.value } : {}),
        ...(tval ? { alert_below: +tval } : {}),
      };
      save.disabled = true; save.textContent = "Saving…";
      try {
        let name;
        const json = await writeTrips(list => {
          if (editing) {
            const i = list.findIndex(t => t.name === trip.name);
            if (i < 0) throw new Error(`${trip.name} isn't in trips.json any more`);
            const keep = { name: list[i].name, place: list[i].place, theme: list[i].theme, enabled: list[i].enabled };
            list[i] = Object.fromEntries(Object.entries({ ...keep, ...rules }).filter(([, v]) => v !== undefined));
            name = trip.name;
          } else {
            const base = (cityName.value.trim() || place.city || place.iata).replace(/\s+/g, " ");
            name = base;
            for (let k = 2; list.some(t => t.name.toLowerCase() === name.toLowerCase()); k++) name = `${base} ${k}`;
            const used = new Set(list.map(t => t.theme));
            const theme = THEME_ORDER.find(t => !used.has(t)) || THEME_ORDER[list.length % THEME_ORDER.length];
            const { iata, ...where } = place;
            list.push({ name, ...rules, enabled: true, theme, place: { ...where, city: base } });
          }
        }, editing ? `App: change ${trip.name}` : `App: add ${place.city || place.iata}`);
        data.tripsFile = json;
        store.cache = data;
        ui.trip = name; localStorage.setItem("ft.trip", name);
        ui.view = "flights";
        ui.notice = editing ? `Saved. ${name} is being re-checked with the new settings.`
          : `${name} added. The tracker is checking it now: prices, weather and events appear in about 15 minutes.`;
        dlg.close();
        render(); window.scrollTo({ top: 0 });
      } catch (e2) {
        err.textContent = saveError(e2);
      } finally { save.disabled = false; save.textContent = editing ? "Save changes" : "Add and start tracking"; }
    });

    dlg.replaceChildren(h("button", { type: "button", class: "dlg-close", "aria-label": "Close", onclick: () => dlg.close() }, "✕"), form);
    showPlace();
    dlg.showModal();
    if (!editing) setTimeout(() => search.focus(), 50);
    else if (opts.focus === "when") requestAnimationFrame(() => whenCard.scrollIntoView({ block: "start" }));
  }

  async function removeTrip(trip, err) {
    if (!confirm(`Stop tracking ${trip.name}? Its price history stays saved.`)) return;
    try {
      data.tripsFile = await writeTrips(list => {
        const i = list.findIndex(t => t.name === trip.name);
        if (i >= 0) list.splice(i, 1);
      }, `App: remove ${trip.name}`);
      store.cache = data;
      ui.trip = null; localStorage.removeItem("ft.trip");
      $("trip-dialog").close();
      render(); window.scrollTo({ top: 0 });
    } catch (e) { err.textContent = saveError(e); }
  }

  /* ── settings ───────────────────────────────────────────── */
  function openSettings(error) {
    $("repo").value = store.repo;
    $("token").value = store.token;
    $("settings-error").textContent = error || "";
    if (!$("settings").open) $("settings").showModal();
  }
  $("open-settings").onclick = () => openSettings();
  $("forget").onclick = () => {
    store.token = ""; localStorage.removeItem("ft.cache"); data = null; kit.forgetPhotos();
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
  $("refresh").onclick = () => { if (ui.mode === "events") loadWorldEvents(); load(); };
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
