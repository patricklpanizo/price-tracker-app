/* Small dependency-free SVG charts: a line chart (price over time) and a
   column chart (price by departure date). Text is always set with textContent. */
(function () {
  const NS = "http://www.w3.org/2000/svg";

  function el(tag, attrs, parent) {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs || {}) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  function text(parent, x, y, str, cls, anchor) {
    const t = el("text", { x, y, class: cls, "text-anchor": anchor || "start" }, parent);
    t.textContent = str;
    return t;
  }

  /* clean tick values covering [lo, hi] */
  function niceTicks(lo, hi, count) {
    if (lo === hi) { lo -= 1; hi += 1; }
    const raw = (hi - lo) / count;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) || 10 * mag;
    const start = Math.floor(lo / step) * step;
    const ticks = [];
    for (let v = start; v <= hi + step * 0.001; v += step) ticks.push(Math.round(v * 100) / 100);
    if (ticks[ticks.length - 1] < hi) ticks.push(ticks[ticks.length - 1] + step);
    return ticks;
  }
  /* axis ticks: one style per axis — compact (12K) once the axis reaches 10,000 */
  function tickFmt(axisMax) {
    return v => axisMax >= 10000
      ? (v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "K"
      : v.toLocaleString("pt-BR");
  }
  const full = v => Math.round(v).toLocaleString("pt-BR");

  function tooltip(container) {
    let tip = container.querySelector(".tooltip");
    if (!tip) {
      tip = document.createElement("div");
      tip.className = "tooltip";
      tip.hidden = true;
      container.appendChild(tip);
    }
    return {
      show(x, y, value, label) {
        tip.replaceChildren();
        const s = document.createElement("strong"); s.textContent = value;
        const l = document.createElement("span"); l.textContent = label;
        tip.append(s, l);
        tip.hidden = false;
        const w = tip.offsetWidth, cw = container.clientWidth;
        tip.style.left = Math.max(0, Math.min(cw - w, x - w / 2)) + "px";
        tip.style.top = Math.max(-8, y - tip.offsetHeight - 12) + "px";
      },
      hide() { tip.hidden = true; },
    };
  }

  /**
   * Line chart.
   * opts: { points: [{t: Date, v: number, label: string}], target: number|null,
   *         format: v => string, height, ariaLabel,
   *         targetText (label of the reference line), tickFormat, area (default true) }
   */
  function lineChart(container, opts) {
    container.replaceChildren();
    container.classList.add("chart");
    const pts = opts.points;
    const W = Math.max(container.clientWidth, 260);
    const H = opts.height || 180;
    const m = { top: 18, right: 16, bottom: 24, left: 40 };
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, height: H, role: "img", "aria-label": opts.ariaLabel || "" }, container);
    const pw = W - m.left - m.right, ph = H - m.top - m.bottom;

    const vals = pts.map(p => p.v);
    if (opts.target != null) vals.push(opts.target);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const pad = Math.max((hi - lo) * 0.12, hi * 0.02);
    const ticks = niceTicks(lo - pad, hi + pad, 3);
    lo = ticks[0]; hi = ticks[ticks.length - 1];
    const y = v => m.top + ph - ((v - lo) / (hi - lo)) * ph;

    const t0 = pts[0].t.getTime(), t1 = pts[pts.length - 1].t.getTime();
    const span = t1 - t0;
    const x = t => pts.length === 1 ? m.left + pw / 2 : m.left + ((t.getTime() - t0) / span) * pw;

    // grid + y ticks
    const fmtTick = opts.tickFormat || tickFmt(hi);
    for (const tv of ticks) {
      el("line", { x1: m.left, x2: W - m.right, y1: y(tv), y2: y(tv), class: "gridline" }, svg);
      text(svg, m.left - 6, y(tv) + 4, fmtTick(tv), "tick", "end");
    }
    // x ticks: up to 4 evenly spaced dates
    const xTicks = pts.length === 1 ? [pts[0].t] :
      [0, 1 / 3, 2 / 3, 1].map(f => new Date(t0 + span * f));
    const short = span < 2 * 86400e3, long = span > 330 * 86400e3;
    xTicks.forEach((t, i) => {
      const label = short && pts.length > 1
        ? t.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
        : t.toLocaleDateString("en-GB", long ? { month: "short", year: "numeric" } : { day: "numeric", month: "short" });
      const anchor = pts.length === 1 ? "middle" : i === 0 ? "start" : i === xTicks.length - 1 ? "end" : "middle";
      text(svg, x(t), H - 6, label, "tick", anchor);
    });

    // target reference line (under the data line)
    if (opts.target != null) {
      el("line", { x1: m.left, x2: W - m.right, y1: y(opts.target), y2: y(opts.target), class: "target" }, svg);
      text(svg, m.left + 4, y(opts.target) - 5, opts.targetText || "Target " + opts.format(opts.target), "target-label");
    }

    if (pts.length > 1) {
      const d = pts.map((p, i) => (i ? "L" : "M") + x(p.t).toFixed(1) + "," + y(p.v).toFixed(1)).join("");
      if (opts.area !== false)
        el("path", { d: d + `L${x(pts[pts.length - 1].t)},${m.top + ph}L${x(pts[0].t)},${m.top + ph}Z`, class: "area" }, svg);
      el("path", { d, class: "line" }, svg);
    }
    // end dot + end label
    const last = pts[pts.length - 1];
    const lx = x(last.t), ly = y(last.v);
    el("circle", { cx: lx, cy: ly, r: 4.5, class: "dot" }, svg);
    // label above the end dot unless the line (last ~90px) or the target line is in the way
    const near = pts.filter(p => lx - x(p.t) < 90 && p !== last).map(p => y(p.v));
    const lineAbove = near.some(py => py < ly - 2);
    let labelY = lineAbove ? ly + 18 : ly - 10;
    const ty = opts.target != null ? y(opts.target) : null;
    if (ty != null && Math.abs(labelY - 4 - ty) < 10) labelY = lineAbove ? ly - 10 : ly + 18;
    if (labelY > m.top + ph - 2) labelY = ly - 10;
    text(svg, pts.length === 1 ? lx : lx - 8, labelY, opts.format(last.v), "value-label",
         pts.length === 1 ? "middle" : "end");

    // crosshair + tooltip (hover, touch, keyboard)
    const tip = tooltip(container);
    const cross = el("line", { y1: m.top, y2: m.top + ph, class: "crosshair", visibility: "hidden" }, svg);
    const ring = el("circle", { r: 5, class: "dot", visibility: "hidden" }, svg);
    let idx = -1;
    function showAt(i) {
      idx = Math.max(0, Math.min(pts.length - 1, i));
      const p = pts[idx], px = x(p.t), py = y(p.v);
      cross.setAttribute("x1", px); cross.setAttribute("x2", px); cross.setAttribute("visibility", "visible");
      ring.setAttribute("cx", px); ring.setAttribute("cy", py); ring.setAttribute("visibility", "visible");
      tip.show(px, py, opts.format(p.v), p.label);
    }
    function hide() { cross.setAttribute("visibility", "hidden"); ring.setAttribute("visibility", "hidden"); tip.hide(); idx = -1; }
    function nearest(clientX) {
      const r = svg.getBoundingClientRect();
      const px = (clientX - r.left) * (W / r.width);
      let best = 0, bd = Infinity;
      pts.forEach((p, i) => { const dd = Math.abs(x(p.t) - px); if (dd < bd) { bd = dd; best = i; } });
      return best;
    }
    const hit = el("rect", { x: m.left - 8, y: 0, width: pw + 16, height: H, class: "hit" }, svg);
    hit.addEventListener("pointermove", e => showAt(nearest(e.clientX)));
    hit.addEventListener("pointerdown", e => showAt(nearest(e.clientX)));
    hit.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") hide(); });
    container.tabIndex = 0;
    container.onkeydown = e => {
      if (e.key === "ArrowLeft") { showAt(idx < 0 ? pts.length - 1 : idx - 1); e.preventDefault(); }
      if (e.key === "ArrowRight") { showAt(idx < 0 ? 0 : idx + 1); e.preventDefault(); }
      if (e.key === "Escape") hide();
    };
    container.onblur = hide;
  }

  /**
   * Column chart, one column per item, from a zero baseline.
   * opts: { items: [{key, day, month, v|null, label}], target, format, selectedKey, onSelect, height, ariaLabel }
   */
  function columnChart(container, opts) {
    container.replaceChildren();
    container.classList.add("chart");
    const items = opts.items;
    const W = Math.max(container.clientWidth, 260);
    const H = opts.height || 190;
    const m = { top: 32, right: 8, bottom: 34, left: 40 };
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, height: H, role: "img", "aria-label": opts.ariaLabel || "" }, container);
    const pw = W - m.left - m.right, ph = H - m.top - m.bottom;

    const vals = items.map(i => i.v).filter(v => v != null);
    if (opts.target != null) vals.push(opts.target);
    const ticks = niceTicks(0, Math.max(...vals) * 1.08, 3);
    const hi = ticks[ticks.length - 1];
    const y = v => m.top + ph - (v / hi) * ph;
    const fmtTick = tickFmt(hi);
    for (const tv of ticks) {
      el("line", { x1: m.left, x2: W - m.right, y1: y(tv), y2: y(tv), class: tv === 0 ? "baseline" : "gridline" }, svg);
      text(svg, m.left - 6, y(tv) + 4, fmtTick(tv), "tick", "end");
    }

    const slot = pw / items.length;
    const bw = Math.max(4, Math.min(24, slot - 6));
    const min = Math.min(...items.filter(i => i.v != null).map(i => i.v));
    const showDay = slot >= 16 ? 1 : Math.ceil(16 / slot);
    let prevMonth = null;
    const tip = tooltip(container);

    items.forEach((it, i) => {
      const cx = m.left + slot * (i + 0.5);
      if (i % showDay === 0) text(svg, cx, H - 18, it.day, "tick", "middle");
      if (it.month !== prevMonth) { text(svg, cx, H - 4, it.month, "tick", "middle"); prevMonth = it.month; }
      if (it.v == null) { text(svg, cx, y(0) - 4, "–", "tick", "middle"); return; }
      const top = y(it.v), base = y(0), r = Math.min(4, bw / 2, base - top);
      const x0 = cx - bw / 2, x1 = cx + bw / 2;
      el("path", {
        d: `M${x0},${base}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x1 - r}Q${x1},${top} ${x1},${top + r}V${base}Z`,
        class: "bar" + (it.key === opts.selectedKey ? " selected" : ""),
      }, svg);
      if (it.v === min || it.key === opts.selectedKey) text(svg, cx, top - 6, full(it.v), "value-label", "middle");
    });

    if (opts.target != null) {
      el("line", { x1: m.left, x2: W - m.right, y1: y(opts.target), y2: y(opts.target), class: "target" }, svg);
      // name + number as a key in the top margin, clear of the columns
      const t = text(svg, W - m.right, 10, "Target " + opts.format(opts.target), "target-label", "end");
      const tw = t.getComputedTextLength ? t.getComputedTextLength() : 90;
      el("line", { x1: W - m.right - tw - 26, x2: W - m.right - tw - 6, y1: 6, y2: 6, class: "target" }, svg);
    }

    // hit areas: the whole column slot, taller than the bar
    items.forEach((it, i) => {
      if (it.v == null) return;
      const cx = m.left + slot * (i + 0.5);
      const h = el("rect", { x: m.left + slot * i, y: 0, width: slot, height: H, class: "hit",
                             tabindex: 0, role: "button", "aria-label": `${it.label}: ${opts.format(it.v)}` }, svg);
      const show = () => tip.show(cx, y(it.v), opts.format(it.v), it.label);
      h.addEventListener("pointerenter", e => { if (e.pointerType === "mouse") show(); });
      h.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") tip.hide(); });
      h.addEventListener("focus", show);
      h.addEventListener("blur", () => tip.hide());
      h.addEventListener("click", () => { show(); opts.onSelect && opts.onSelect(it.key); });
      h.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); opts.onSelect && opts.onSelect(it.key); } });
    });
  }

  /**
   * Twelve-month chart. mode "range": a floating bar from lo to v per month
   * (temperature); mode "column": a column from zero (rain).
   * opts: { items: [{key, name, lo?, v, label}], mode, highlight: Set(keys),
   *         format: v => string, cls, height, ariaLabel }
   * Highlighted months are drawn in full colour and labelled; the rest are faded.
   */
  function monthChart(container, opts) {
    container.replaceChildren();
    container.classList.add("chart", opts.cls || "");
    const items = opts.items, hl = opts.highlight || new Set();
    const range = opts.mode === "range";
    const W = Math.max(container.clientWidth, 260);
    const H = opts.height || 200;
    const m = { top: 20, right: 6, bottom: 22, left: 34 };
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, height: H, role: "img", "aria-label": opts.ariaLabel || "" }, container);
    const pw = W - m.left - m.right, ph = H - m.top - m.bottom;

    const his = items.map(i => i.v), los = range ? items.map(i => i.lo) : [0];
    const ticks = range ? niceTicks(Math.min(...los) - 2, Math.max(...his) + 2, 4) : niceTicks(0, Math.max(...his) * 1.12, 4);
    const lo = ticks[0], hi = ticks[ticks.length - 1];
    const y = v => m.top + ph - ((v - lo) / (hi - lo)) * ph;
    for (const tv of ticks) {
      el("line", { x1: m.left, x2: W - m.right, y1: y(tv), y2: y(tv), class: !range && tv === 0 ? "baseline" : "gridline" }, svg);
      text(svg, m.left - 6, y(tv) + 4, tv.toLocaleString("pt-BR"), "tick", "end");
    }
    const slot = pw / items.length;
    const bw = Math.max(6, Math.min(22, slot - 6));
    const tip = tooltip(container);
    items.forEach((it, i) => {
      const cx = m.left + slot * (i + 0.5), on = hl.has(it.key);
      text(svg, cx, H - 5, slot < 24 ? it.name[0] : it.name, "tick" + (on ? " tick-on" : ""), "middle");
      if (it.v == null) return;
      const top = y(it.v), bot = range ? y(it.lo) : y(lo);
      const r = Math.min(4, bw / 2, (bot - top) / 2), x0 = cx - bw / 2, x1 = cx + bw / 2;
      const d = range
        ? `M${x0},${bot - r}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x1 - r}Q${x1},${top} ${x1},${top + r}V${bot - r}Q${x1},${bot} ${x1 - r},${bot}H${x0 + r}Q${x0},${bot} ${x0},${bot - r}Z`
        : `M${x0},${bot}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x1 - r}Q${x1},${top} ${x1},${top + r}V${bot}Z`;
      el("path", { d, class: "mbar" + (on ? "" : " faded") }, svg);
      if (on) {
        text(svg, cx, top - 5, opts.format(it.v), "value-label small", "middle");
        if (range) text(svg, cx, bot + 12, opts.format(it.lo), "value-label small", "middle");
      }
      const hit = el("rect", { x: m.left + slot * i, y: 0, width: slot, height: H, class: "hit", tabindex: 0,
                               role: "img", "aria-label": it.label }, svg);
      const show = () => tip.show(cx, top, range ? `${opts.format(it.lo)} – ${opts.format(it.v)}` : opts.format(it.v), it.name + (on ? " · your dates" : ""));
      hit.addEventListener("pointerenter", show);
      hit.addEventListener("pointerdown", show);
      hit.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") tip.hide(); });
      hit.addEventListener("focus", show);
      hit.addEventListener("blur", () => tip.hide());
    });
  }

  window.Charts = { lineChart, columnChart, monthChart };
})();
