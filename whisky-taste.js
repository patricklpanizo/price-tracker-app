/* What the owner likes, worked out only from their own reviews, liked / disliked
   flavours and ratings. Pure calculations: no screen code, no stored results, so
   everything is recalculated whenever a whiskey, a review or a rating changes. */
"use strict";
window.WhiskyTaste = (function () {
  /* One flavour vocabulary, meant to be shared later with cigars (pairings).
     [name, icon, family, words that mention it (English and Portuguese)] */
  const FLAVOURS = [
    ["Fruity", "🍇", "Fruity", /\bfruit(y|s)?\b|frutad|\bfrutas?\b/], ["Citrus", "🍊", "Fruity", /citr|lemon|\blime\b|orange|grapefruit|limao|laranja|marmalade/],
    ["Orchard fruit", "🍏", "Fruity", /apple|\bpears?\b|peach|apricot|\bmaca\b|\bpera\b|pessego|damasco/], ["Tropical fruit", "🍍", "Fruity", /tropical|pineapple|mango|banana|passion ?fruit|coconut|abacaxi|\bmanga\b|maracuja|\bcoco\b/],
    ["Red berries", "🍒", "Fruity", /berr(y|ies)|cherr|plum|currant|cereja|frutas vermelhas|amora|ameixa/], ["Dried fruits", "🍇", "Fruity", /raisin|sultana|\bfigs?\b|\bdates\b|prune|dried fruit|fruit ?cake|christmas cake|uvas?.passas?|\bfigos?\b|tamara|frutas secas/],
    ["Sweet", "🍬", "Sweet", /sweet|sugar|syrup|\bdoces?\b|acucar|adocicad/], ["Honey", "🍯", "Sweet", /honey|\bmel\b/],
    ["Vanilla", "🍦", "Sweet", /vanil|baunilha|custard/], ["Caramel", "🍮", "Sweet", /caramel|toffee|butterscotch|molasses|fudge|melaco/],
    ["Oak", "🪵", "Woody", /\boak|\bwood(y|en)?\b|carvalho|madeira|amadeirad/], ["Cedar", "🌲", "Woody", /cedar|sandalwood|\bcedro\b/],
    ["Spicy", "🌶️", "Spicy", /spic(e|y)|cinnamon|clove|ginger|nutmeg|especiaria|canela|\bcravo\b|gengibre|picante/], ["Pepper", "🧂", "Spicy", /pepper|piment/],
    ["Smoky", "💨", "Smoky", /smok|\bash(y|es)?\b|bonfire|fumac|defumad|\bcinzas?\b/], ["Peaty", "🌫️", "Smoky", /\bpeat|\bturf/], ["Medicinal", "🩹", "Smoky", /medicin|iodine|\biodo\b|\btar\b/],
    ["Chocolate", "🍫", "Rich", /choc|cocoa|cacau/], ["Coffee", "☕", "Rich", /coffee|espresso|\bcafe\b/], ["Leather", "👞", "Rich", /leather|\bcouro\b/], ["Tobacco", "🍂", "Rich", /tobacco|\bcigar|tabaco|charuto/],
    ["Nutty", "🥜", "Rich", /\bnut(s|ty)?\b|almond|walnut|hazelnut|\bnoz(es)?\b|amendoa|avela|castanha/], ["Malty", "🌾", "Rich", /\bmalty\b|cereal|barley|biscuit|\bbread|maltad|cevada|biscoito/],
    ["Creamy", "🧈", "Rich", /cream|butter(y)?\b|cremos|amanteigad/], ["Waxy", "🕯️", "Rich", /\bwax|\bcera\b/],
    ["Floral", "🌸", "Floral", /floral|flower|heather|\brose\b|\bflor(es)?\b/], ["Herbal", "🌿", "Floral", /herb|\bmint|grass|\bhay\b|eucalypt|\berva|hortela|\bmenta\b/],
    ["Maritime", "🌊", "Maritime", /\bsalt|salin|maritime|\bbrin(e|y)|\bsea\b|seaweed|coastal|salgad|maresia|maritim/],
  ];
  const FAMILIES = ["Fruity", "Sweet", "Woody", "Spicy", "Smoky", "Rich", "Floral", "Maritime"];
  const TAGS = FLAVOURS.map(f => f[0]);
  const iconOf = t => (FLAVOURS.find(f => f[0] === t) || [0, "🥃"])[1];
  const familyOf = t => (FLAVOURS.find(f => f[0] === t) || [])[2];
  const plain = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const NEGATED = /\b(no|not|without|never|lacks?|lacking|isn.?t|wasn.?t|sem|nao|nem|pouc[oa]s?)\s+(\w+\s+){0,2}$/;

  /* flavours the owner names in their own words (named, not necessarily liked) */
  function mentioned(text) {
    const s = plain(text);
    return FLAVOURS.filter(([, , , re]) => {
      for (const m of s.matchAll(new RegExp(re.source, "g"))) if (!NEGATED.test(s.slice(Math.max(0, m.index - 30), m.index))) return true;
      return false;
    }).map(f => f[0]);
  }

  /* ── one whiskey seen as a list of features ──────────────── */
  const has = v => v != null && v !== "";
  function facts(w) {   // what the owner typed from the label wins over research
    const i = w.info || {}, b = w.basics || {}, pick = k => has(b[k]) ? b[k] : i[k];
    return { distillery: pick("distillery") || "", country: pick("country") || "", cc: (has(b.country) && b.country !== i.country ? b.cc : i.cc) || b.cc || "", region: pick("region") || "",
      category: pick("category") || "", age: has(pick("age")) ? Number(pick("age")) : null, nas: !has(pick("age")) && !!i.nas, abv: has(pick("abv")) ? Number(pick("abv")) : null };
  }
  // the catalogue also holds cognac, rum and calvados; anything without a type is a whiskey
  const spiritOf = w => ["cognac", "rum", "calvados", "other"].includes(w.spirit) ? w.spirit : "whiskey", isWhiskey = w => spiritOf(w) === "whiskey";
  const ratingOf = w => { const r = w.review && w.review.rating; return typeof r === "number" && r >= 1 && r <= 10 ? r : null; };
  const nameOf = w => [w.brand, w.name].filter(Boolean).join(" ");
  const ageBand = (age, nas) => age == null ? (nas ? "No age stated" : "") : age < 10 ? "Under 10 years" : age < 13 ? "10–12 years" : age < 18 ? "13–17 years" : "18 years or more";
  const abvBand = v => v == null ? "" : v <= 42 ? "40–42%" : v <= 45 ? "42–45%" : v <= 50 ? "45–50%" : "Over 50%";
  const peatBand = (peated, level) => peated === false || level === 0 ? "Unpeated" : level != null ? (level <= 2 ? "Lightly peated" : "Peated") : peated ? "Peated" : "";
  const BODY = ["", "Very light", "Light", "Medium", "Full", "Very full"];
  function wordsOf(w) {
    const r = w.review || {};
    return { liked: (r.liked || []).filter(t => TAGS.includes(t)), disliked: (r.disliked || []).filter(t => TAGS.includes(t)), named: mentioned(`${r.text || ""}\n${r.tasting_notes || ""}`) };
  }
  function features(w) {
    const f = facts(w), i = w.info || {}, l = i.levels || {}, o = wordsOf(w);
    return { country: [f.country], region: [f.region], distillery: [f.distillery], category: [f.category], age: [ageBand(f.age, f.nas)], abv: [abvBand(f.abv)],
      cask: i.casks || [], peat: [peatBand(i.peated, l.peat)], body: [l.body ? BODY[l.body] : ""],
      flavour: [...new Set([...(i.tags || []), ...o.liked, ...o.disliked, ...o.named])] };
  }
  const DIMS = [["category", "Category"], ["country", "Country"], ["region", "Region"], ["distillery", "Distillery"], ["age", "Age"], ["abv", "Alcohol (ABV)"], ["cask", "Cask"], ["peat", "Peat"], ["body", "Body"], ["flavour", "Flavor"]];
  const ORDER = { age: ["Under 10 years", "10–12 years", "13–17 years", "18 years or more", "No age stated"], abv: ["40–42%", "42–45%", "45–50%", "Over 50%"], peat: ["Unpeated", "Lightly peated", "Peated"], body: BODY.slice(1) };

  const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /* How much a group sits above or below the owner's own average. Two brakes stop
     one outlier from deciding anything: a single whiskey counts for at most 2
     points, and small groups are pulled towards zero (as if two average ones were
     added to them). */
  function signal(ratings, average) {
    const devs = ratings.map(r => clamp(r - average, -2, 2)), n = devs.length;
    const effect = devs.reduce((a, b) => a + b, 0) / (n + 2);
    const agree = n ? devs.filter(d => Math.sign(d) === Math.sign(effect)).length / n : 0;
    const confidence = n >= 4 && agree >= 0.75 && Math.abs(effect) >= 0.35 ? "Strong" : n >= 2 && agree >= 0.6 && Math.abs(effect) >= 0.25 ? "Emerging" : "Undetermined";
    return { effect, agree, confidence };
  }

  function groups(list, dim, average) {
    const map = new Map();
    for (const w of list) for (const v of features(w)[dim]) if (v) (map.get(v) || map.set(v, []).get(v)).push(w);
    const out = [...map].map(([value, items]) => {
      const ratings = items.map(ratingOf).filter(r => r != null);
      return { dim, value, items, count: items.length, rated: ratings.length, average: mean(ratings), ...(average == null ? { effect: 0, confidence: "Undetermined" } : signal(ratings, average)) };
    });
    const order = ORDER[dim];
    return out.sort((a, b) => order ? order.indexOf(a.value) - order.indexOf(b.value) : b.count - a.count || a.value.localeCompare(b.value));
  }

  /* Flavour map. The owner's explicit "liked" / "didn't like" counts fully; a
     flavour that is merely present in a whiskey rated 7+ (or 4 and below) counts
     half; 5 and 6 are neutral. */
  function flavourMap(list) {
    return TAGS.map(tag => {
      let plus = 0, minus = 0, good = 0, bad = 0, n = 0, explicit = 0; const items = [];
      for (const w of list) {
        const o = wordsOf(w), r = ratingOf(w), present = features(w).flavour.includes(tag);
        if (!present) continue;
        items.push(w);
        if (o.liked.includes(tag)) { plus += 1; good++; n++; explicit++; }
        else if (o.disliked.includes(tag)) { minus += 1; bad++; n++; explicit++; }
        else if (r != null) { n++; if (r >= 7) { plus += 0.5; good++; } else if (r <= 4) { minus += 0.5; bad++; } }
      }
      const score = (plus - minus) / (plus + minus + 1.5);
      const state = !items.length ? "unexplored" : !n ? "no verdict" : minus > plus && (n >= 2 || explicit) ? "disliked"
        : good >= 3 && good / n >= 0.75 ? "consistent" : plus > minus ? "occasional" : "mixed";
      const lead = Math.max(good, bad) / (n || 1);
      return { tag, family: familyOf(tag), items, n, good, bad, score, state, confidence: n >= 4 && lead >= 0.75 ? "Strong" : n >= 2 && lead >= 0.6 ? "Emerging" : "Undetermined" };
    });
  }
  function combinations(list) {   // flavours that keep turning up together in whiskies rated 7+
    const pairs = new Map(), rated = list.filter(w => ratingOf(w) != null);
    for (const w of rated.filter(x => ratingOf(x) >= 7)) {
      const t = features(w).flavour.slice().sort();
      for (let a = 0; a < t.length; a++) for (let b = a + 1; b < t.length; b++) { const k = `${t[a]}|${t[b]}`; (pairs.get(k) || pairs.set(k, []).get(k)).push(w); }
    }
    return [...pairs].map(([k, items]) => {
      const tags = k.split("|"), all = rated.filter(w => tags.every(t => features(w).flavour.includes(t)));
      return { tags, items, rated: all.length, average: mean(all.map(ratingOf)) };
    }).filter(p => p.items.length >= 2 && p.items.length / p.rated >= 0.75).sort((a, b) => b.items.length - a.items.length || b.average - a.average).slice(0, 4);
  }

  /* ── recommendations ─────────────────────────────────────── */
  const share = (a, b) => { const x = new Set(a), y = new Set(b); let k = 0; for (const v of x) if (y.has(v)) k++; return x.size && y.size ? k / Math.sqrt(x.size * y.size) : 0; };
  function likeness(idea, w) {
    const f = features(w), l = (w.info || {}).levels || {}, parts = [[share(idea.tags, f.flavour), 3]];
    if (idea.casks.length && f.cask.length) parts.push([share(idea.casks, f.cask), 1.5]);
    if (idea.peat != null && l.peat != null) parts.push([1 - Math.abs(idea.peat - l.peat) / 5, 1]);
    if (f.category[0]) parts.push([f.category[0] === idea.category ? 1 : 0, 0.5]);
    if (f.region[0]) parts.push([plain(f.region[0]) === plain(idea.region) ? 1 : 0, 0.5]);
    return parts.reduce((s, [v, k]) => s + v * k, 0) / parts.reduce((s, [, k]) => s + k, 0);
  }
  const words = s => plain(s).replace(/[^a-z0-9 ]+/g, "").split(/\s+/).filter(x => x && !["the", "year", "years", "old", "yo", "whisky", "whiskey", "single", "malt", "scotch", "aged"].includes(x));
  function tasted(idea, list) {
    const need = words(idea.name);
    return list.some(w => w.idea === idea.id || need.every(x => words(`${nameOf(w)} ${facts(w).age || ""}`).includes(x)));
  }
  const enjoyed = w => { const r = ratingOf(w), o = wordsOf(w); return r != null ? r >= 7 : o.liked.length > o.disliked.length; };

  function recommend(list, ideas, a) {
    const loved = list.filter(enjoyed), fresh = ideas.filter(i => !tasted(i, list));
    const flavour = new Map(a.flavours.map(f => [f.tag, f])), cask = new Map(a.groups.cask.map(g => [g.value, g]));
    const known = Object.fromEntries(["country", "category", "region"].map(d => [d, new Set(a.groups[d].map(g => plain(g.value)))]));
    const peats = new Set(a.groups.peat.map(g => g.value)), casks = new Set(a.groups.cask.map(g => g.value));
    const scored = fresh.map(i => {
      const taste = mean(i.tags.map(t => flavour.get(t).score)) || 0;
      const wood = i.casks.length ? mean(i.casks.map(c => cask.has(c) ? cask.get(c).effect / 2 : 0)) : 0;
      const near = loved.map(w => [w, likeness(i, w)]).sort((x, y) => y[1] - x[1])[0];
      const like = i.tags.filter(t => ["consistent", "occasional"].includes(flavour.get(t).state)).sort((x, y) => flavour.get(y).score - flavour.get(x).score);
      const avoid = i.tags.filter(t => flavour.get(t).state === "disliked");
      const fresh_ = [];
      if (!known.country.has(plain(i.country))) fresh_.push(`your first whiskey from ${i.country}`);
      else if (!known.region.has(plain(i.region)) && !/blend/i.test(i.region)) fresh_.push(`your first from ${i.region}`);
      if (!known.category.has(plain(i.category))) fresh_.push(`a style you haven't recorded: ${i.category}`);
      const peat = peatBand(null, i.peat);
      if (peat && peats.size && !peats.has(peat)) fresh_.push(peat === "Unpeated" ? "an unpeated whiskey" : peat === "Peated" ? "clearly peated smoke" : "a light touch of peat");
      const wood_ = i.casks.filter(c => casks.size && !casks.has(c)); if (wood_.length) fresh_.push(`${wood_.join(" and ").toLowerCase().replace("bourbon", "bourbon-cask")} maturation`.replace(/(sherry|port|wine|mizunara) maturation/, "$1-cask maturation"));
      const newTags = i.tags.filter(t => flavour.get(t).state === "unexplored");
      return { idea: i, near: near ? near[0] : null, nearness: near ? near[1] : 0, like, avoid, novelty: fresh_, newTags, score: 0.6 * taste + 0.15 * wood + 0.45 * (near ? near[1] : 0) - 0.12 * avoid.length };
    }).sort((x, y) => y.score - x.score);
    const used = new Set(), take = (n, ok, by) => { const out = scored.filter(s => !used.has(s.idea.id) && ok(s)); if (by) out.sort(by); return out.slice(0, n).map(s => { used.add(s.idea.id); return s; }); };
    if (!a.ready) return { ready: false, benchmark: scored.filter(s => s.idea.benchmark).slice(0, 8) };
    const fine = s => s.avoid.length === 0 && s.score > 0;
    const closest = take(4, s => fine(s) && s.near && s.nearness >= 0.35);
    const gems = take(3, s => fine(s) && s.idea.gem);
    const kinds = new Set(), other = s => { const k = `${s.idea.country}|${s.idea.category}`; return !kinds.has(k) && !!kinds.add(k); };   // four different directions
    const novelty = []; for (let n = 0; n < 4; n++) novelty.push(...take(1, s => s.novelty.length && s.avoid.length === 0 && !kinds.has(`${s.idea.country}|${s.idea.category}`), (x, y) => y.novelty.length - x.novelty.length || y.score - x.score).filter(other));
    const benchmark = take(4, s => s.idea.benchmark && s.avoid.length <= 1);
    return { ready: true, closest, gems, novelty, benchmark, scored };
  }
  function explore(a, rec) {   // territory not tried yet, best-suited bottles first
    if (!rec.ready) return [];
    const seen = d => new Set(a.groups[d].map(g => plain(g.value))), out = [], done = new Set();
    const consider = (dim, label, valuesOf) => {
      const had = seen(dim); if (!had.size) return;
      for (const s of rec.scored) for (const v of valuesOf(s.idea)) {
        const key = `${dim}|${v}`;
        if (!v || had.has(plain(v)) || done.has(key) || /blend of/i.test(v)) continue;
        done.add(key);
        out.push({ dim, label, value: v, picks: rec.scored.filter(x => valuesOf(x.idea).includes(v)).slice(0, 2), avoid: s.avoid });
      }
    };
    consider("region", "Region", i => [i.region]); consider("category", "Style", i => [i.category]); consider("peat", "Peat", i => [peatBand(null, i.peat)]);
    consider("cask", "Cask", i => i.casks); consider("flavour", "Flavor", i => i.tags);
    const by = d => out.filter(o => o.dim === d);
    return [...by("region").slice(0, 2), ...by("category").slice(0, 2), ...by("peat").slice(0, 1), ...by("cask").slice(0, 2), ...by("flavour").slice(0, 2)].slice(0, 6);
  }

  /* ── everything together ─────────────────────────────────── */
  function analyse(list, ideas = []) {
    const rated = list.filter(w => ratingOf(w) != null), ratings = rated.map(ratingOf), average = mean(ratings);
    const a = { list, rated, average, total: list.length, reviewed: list.filter(w => w.review && w.review.text).length };
    a.ranking = rated.slice().sort((x, y) => ratingOf(y) - ratingOf(x) || nameOf(x).localeCompare(nameOf(y)));
    a.groups = Object.fromEntries(DIMS.map(([d]) => [d, groups(list, d, average)]));
    a.flavours = flavourMap(list);
    a.combinations = combinations(list);
    const spoke = list.filter(w => { const o = wordsOf(w); return ratingOf(w) != null || o.liked.length || o.disliked.length; });
    a.verdicts = spoke.length;
    a.ready = spoke.length >= 3;                      // below this nothing is called a preference
    a.preliminary = spoke.length < 8;
    // a group that contains every rated whiskey can't explain a difference between them
    a.drivers = rated.length < 5 ? [] : DIMS.filter(([d]) => d !== "distillery").flatMap(([d, label]) => a.groups[d].map(g => ({ ...g, label })))
      .filter(g => g.confidence !== "Undetermined" && g.rated < rated.length).sort((x, y) => Math.abs(y.effect) - Math.abs(x.effect)).slice(0, 10);
    a.extremes = rated.length >= 4 ? (() => {         // what the best share that the worst don't
      const k = Math.max(2, Math.floor(rated.length / 3)), top = a.ranking.slice(0, k), low = a.ranking.slice(-k);
      const count = (set, t) => set.filter(w => features(w).flavour.includes(t)).length / set.length;
      return { top, low, rows: TAGS.map(t => ({ tag: t, top: count(top, t), low: count(low, t) })).filter(r => r.top || r.low).sort((x, y) => Math.abs(y.top - y.low) - Math.abs(x.top - x.low)).slice(0, 8) };
    })() : null;
    a.recommendations = recommend(list, ideas, a);
    a.explore = explore(a, a.recommendations);
    a.profile = profile(a);
    a.summary = summary(a);
    return a;
  }

  /* statements with a confidence level: Strong / Emerging / Undetermined */
  function profile(a) {
    const best = d => a.groups[d].filter(g => g.effect > 0 && g.confidence !== "Undetermined").sort((x, y) => (y.confidence === "Strong") - (x.confidence === "Strong") || y.effect - x.effect)[0];
    const fl = s => a.flavours.filter(f => f.state === s).sort((x, y) => Math.abs(y.score) - Math.abs(x.score));
    const line = (topic, dim) => { const g = a.ready && a.rated.length >= 4 && best(dim); return { topic, text: g ? g.value : null, why: g ? `average ${g.average.toFixed(1)} over ${g.rated} rated, against ${a.average.toFixed(1)} overall` : "", confidence: g ? g.confidence : "Undetermined" }; };
    const flavourLine = (topic, list) => { const top = list.slice(0, 4), sure = top.length && top.every(f => f.confidence === "Strong"); return { topic, text: a.ready && top.length ? top.map(f => f.tag).join(", ") : null, why: top.length ? `from ${new Set(top.flatMap(f => f.items)).size} whiskies` : "", confidence: !a.ready || !top.length ? "Undetermined" : sure ? "Strong" : top.some(f => f.confidence !== "Undetermined") ? "Emerging" : "Undetermined" }; };
    const consistent = fl("consistent");
    return [flavourLine("Flavors you enjoy", consistent.length ? consistent : fl("occasional")), flavourLine("Flavors you don't enjoy", fl("disliked")),
      line("Style", "category"), line("Country", "country"), line("Region", "region"), line("Distillery", "distillery"), line("Peat", "peat"), line("Casks", "cask"), line("Age", "age"), line("Alcohol", "abv"), line("Body", "body")];
  }
  const and = l => l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}`;
  function summary(a) {
    if (!a.total) return { established: [], preliminary: [], note: "" };
    const est = [], pre = [], get = t => a.profile.find(p => p.topic === t);
    const say = (p, f) => { if (p.text && p.confidence !== "Undetermined") (p.confidence === "Strong" ? est : pre).push(f(and(p.text.split(", ").map(x => x)))); };
    say(get("Flavors you enjoy"), x => `You come back to ${x.toLowerCase()}.`);
    say(get("Flavors you don't enjoy"), x => `${x} ${/ and /.test(x) ? "are" : "is"} usually where a whiskey loses you.`);
    say(get("Style"), x => `Among styles, ${x} has your best scores.`);
    say(get("Region"), x => `${x} stands out as a region.`);
    say(get("Peat"), x => `You score ${x.toLowerCase()} whiskies higher than the rest.`);
    say(get("Casks"), x => `Casks: ${x.toLowerCase()} tends to lift your score.`);
    say(get("Age"), x => `On age, your best scores sit at “${x.toLowerCase()}”.`);
    say(get("Alcohol"), x => `Strength around ${x.replace("Over", "over")} suits you.`);
    say(get("Body"), x => `You lean towards a ${x.toLowerCase()} body.`);
    const note = !a.ready ? `This needs at least 3 whiskies with a rating or with flavors marked as liked or disliked. You have ${a.verdicts}.`
      : a.preliminary ? `Based on only ${a.verdicts} whiskies, so read all of it as a first sketch.` : `Based on ${a.verdicts} whiskies with a rating or marked flavors.`;
    return { established: est, preliminary: pre, note };
  }

  return { FLAVOURS, FAMILIES, TAGS, DIMS, iconOf, familyOf, mentioned, tasted, facts, features, wordsOf, spiritOf, isWhiskey, ratingOf, nameOf, ageBand, abvBand, peatBand, BODY, signal, analyse, plain, and };
})();
