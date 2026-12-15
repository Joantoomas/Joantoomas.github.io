// "Ask me anything": behaviour of the AI answer card on the Home.
// Design and measures: docs/ai-search-design/HANDOFF.md. Markup: heroAsk() in
// views.mjs. Styles: the "Ask me anything" block in style.css.
//
// The card and the open panel are one element. --p (0 closed → 1 open) drives
// its shape and --pd the dots; this file only moves those two numbers, the
// space the panel takes in the page and the scroll, all on the same curve.

const OPEN_MS = 850, DOTS_MS = 900; // desktop: card and dots
// Full screen (tablet and mobile) opens in stages: the card takes a breath, grows,
// the dots fly group after group, and the labels and the text come last (style.css).
const WIND_MS = 150, FULL_MS = 900, FULL_DOTS_AT = 250, FULL_DOTS_MS = 900, FULL_STAGGER = 50, FULL_CLOSE_MS = 600;
// A cited entry: its badge, then its line to the node; the next one starts CITE_GAP later.
const CITE_GAP = 350, CITE_MARK = 250, CITE_LINE = 450, GLIDE_MS = 400;
const PANEL_H = 540, PANEL_GAP = 34; // the panel and the space under it
const TYPE_MS = 70, TYPE_HOLD = 22; // example questions: per letter, and ticks to hold
const INTRO_MS = 2000; // the halo and the example questions arrive this long after load
const TICK_MS = 30; // the clock of a question: one letter typed, two letters answered
const WAVE_MS = 960; // one pass of the light across the map
const TIMEOUT_MS = 20000; // after this long without an answer, the keyword search takes over
const COL_H = 384; // the right column in a 540 px panel; a longer answer makes the panel grow
const root = new URL("../", import.meta.url);

// A question as the page compares it: lower case, no punctuation (askKey in askmap.mjs).
const askKey = (q) => String(q).toLowerCase().replace(/[^\p{L}\p{N}+ ]/gu, " ").replace(/\s+/g, " ").trim();
const VERDICTS = { yes: "YES", partly: "YES, IN PART", no: "NO", answer: "ANSWER" };

// A cubic-bezier curve as a function of time (0 → 1).
const curve = (x1, y1, x2, y2) => {
  const bez = (t, a, b) => 3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0, hi = 1, t = x;
    for (let i = 0; i < 24; i++) {
      const v = bez(t, x1, x2);
      if (Math.abs(v - x) < 1e-5) break;
      if (v < x) lo = t; else hi = t;
      t = (lo + hi) / 2;
    }
    return bez(t, y1, y2);
  };
};
const ease = curve(0.2, 0.8, 0.2, 1); // the curve of every move in the design
const inOut = curve(0.65, 0, 0.35, 1); // the full-screen opening: slow start, slow end

let started;
export function start(ama, { openNow = false, track = () => {} } = {}) {
  if (started) return started;
  const gap = ama.parentElement;
  const slot = document.querySelector(".ama-slot");
  const input = ama.querySelector("#amaq"), form = ama.querySelector("#amaform");
  const submit = form.querySelector("button");
  const openBtn = ama.querySelector(".ama-open"), closeBtn = ama.querySelector(".ama-close");
  const card = ama.querySelector(".ama-card"), col = ama.querySelector(".ama-col"), tip = ama.querySelector(".ama-tip"), map = ama.querySelector(".ama-map");
  const header = document.querySelector(".header");
  const examples = JSON.parse(ama.dataset.examples || "[]");
  const full = matchMedia("(max-width: 1060px)");
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const touch = matchMedia("(pointer: coarse)");

  // Everything that comes after the panel in the page: it is pushed down with a
  // transform while the panel opens, so the page is laid out once, not per frame.
  const after = [];
  for (let el = gap; el && el !== document.body; el = el.parentElement)
    for (let sib = el.nextElementSibling; sib; sib = sib.nextElementSibling)
      if (!/^(SCRIPT|STYLE)$/.test(sib.tagName)) after.push(sib);

  let p = 0, pd = 0, open = false, typing = false, raf = 0, isFull = false, backTo = null, entries = null, panelH = PANEL_H;
  // On full screen every group of dots has its own progress (--pd0, --pd1…), so they can leave one after another.
  let pdg = new Array(1 + Math.max(...[...ama.querySelectorAll(".ama-dot")].map((d) => +d.dataset.g))).fill(0);
  const setAll = (v) => { p = pd = v; pdg.fill(v); };

  const setShape = () => {
    ama.style.setProperty("--p", p.toFixed(4));
    ama.style.setProperty("--pd", pd.toFixed(4));
    pdg.forEach((v, k) => ama.style.setProperty("--pd" + k, v.toFixed(4)));
  };
  const setSpace = () => {
    if (isFull) return;
    const room = panelH + PANEL_GAP;
    gap.style.height = p > 0 ? room + "px" : "";
    const shift = p > 0 && p < 1 ? `translateY(${(-room * (1 - p)).toFixed(2)}px)` : "";
    for (const el of after) el.style.transform = shift;
  };

  // Where the page should rest while the panel is open: the hero buttons stay
  // in view above it and the results strip starts below, as in the design.
  const openScroll = () => {
    const top = gap.getBoundingClientRect().top + scrollY;
    const head = header ? header.offsetHeight : 74;
    const offset = Math.max(head + 16, Math.min(head + 174, innerHeight - PANEL_H - 40));
    return Math.max(0, Math.round(top - offset));
  };

  function settle() {
    if (!open) {
      if (isFull) {
        isFull = false;
        ama.classList.remove("is-full");
        for (const v of ["--cxl", "--cyl", "--cwl"]) ama.style.removeProperty(v);
        document.documentElement.style.overflow = "";
      }
      closeBtn.hidden = true;
      setPanel(PANEL_H, false);
    }
  }
  // The open panel's height: 540, or more when the answer needs it.
  function setPanel(h, smooth) {
    panelH = h;
    ama.classList.toggle("is-grow", smooth);
    gap.classList.toggle("is-grow", smooth);
    if (h === PANEL_H) ama.style.removeProperty("--Hl"); else ama.style.setProperty("--Hl", h + "px");
    if (open && !isFull) gap.style.height = h + PANEL_GAP + "px";
  }

  function animate(to) {
    cancelAnimationFrame(raf);
    const from = p, fromD = pd, fromG = [...pdg], t0 = performance.now();
    const ms = OPEN_MS, msD = DOTS_MS;
    const s0 = scrollY;
    let s1 = s0;
    if (!isFull) {
      if (to) { backTo = s0; gap.style.height = PANEL_H + PANEL_GAP + "px"; s1 = openScroll(); }
      else if (backTo !== null) s1 = backTo;
    }
    if (calm.matches) {
      // Reduced motion: no flight, a simple fade between the two states.
      ama.classList.add("is-fading");
      setTimeout(() => {
        setAll(to); setShape(); setSpace();
        if (!isFull) scrollTo({ top: s1, behavior: "instant" });
        settle();
        ama.classList.remove("is-fading");
      }, 250);
      return;
    }
    if (isFull) return animateFull(to, from, fromG, t0);
    const step = (now) => {
      const t = now - t0, e = ease(t / ms);
      p = from + (to - from) * e;
      pd = fromD + (to - fromD) * ease(t / msD);
      pdg.fill(pd);
      setShape(); setSpace();
      if (s1 !== s0) scrollTo({ top: s0 + (s1 - s0) * e, behavior: "instant" });
      if (t < msD) raf = requestAnimationFrame(step);
      else { setAll(to); setShape(); setSpace(); settle(); }
    };
    raf = requestAnimationFrame(step);
  }

  // Full screen. Opening, in stages: 0–150 ms the halo lights and the card grows 2 %;
  // 150–1050 ms it grows to the screen; from 250 ms the dots fly, each group 50 ms after
  // the one before, 900 ms each. Closing is one move of 600 ms with no waits.
  function animateFull(to, from, fromG, t0) {
    const wind = to && from < 0.01 ? WIND_MS : 0;
    const ms = to ? FULL_MS : FULL_CLOSE_MS, msD = to ? FULL_DOTS_MS : FULL_CLOSE_MS;
    const dotsAt = to ? wind + FULL_DOTS_AT - WIND_MS : 0, stagger = to ? FULL_STAGGER : 0;
    const end = Math.max(wind + ms, dotsAt + stagger * (pdg.length - 1) + msD);
    ama.classList.toggle("is-wind", wind > 0);
    const step = (now) => {
      const t = now - t0, e = inOut((t - wind) / ms);
      p = from + (to - from) * e;
      pdg = fromG.map((v, k) => v + (to - v) * inOut((t - dotsAt - stagger * k) / msD));
      pd = pdg[0];
      // The breath: up to 2 % in the first stage, given back as the card grows.
      const up = Math.min(1, t / wind), pre = wind ? (t < wind ? 1 - (1 - up) * (1 - up) : 1 - e) : 0;
      card.style.scale = pre > 0.001 ? (1 + 0.02 * pre).toFixed(4) : "";
      if (t >= wind) ama.classList.remove("is-wind");
      setShape();
      if (t < end) raf = requestAnimationFrame(step);
      else { setAll(to); card.style.scale = ""; setShape(); settle(); }
    };
    raf = requestAnimationFrame(step);
  }

  function openIt() {
    if (open) return;
    open = true;
    if (full.matches && !isFull) {
      // Tablet and mobile: the card grows from where it is to the full screen.
      const r = slot.getBoundingClientRect();
      isFull = true;
      ama.style.setProperty("--cxl", r.left + "px");
      ama.style.setProperty("--cyl", r.top + "px");
      ama.style.setProperty("--cwl", r.width + "px");
      card.style.transformOrigin = `${(r.left + r.width / 2).toFixed(1)}px ${(r.top + r.height / 2).toFixed(1)}px`;
      ama.classList.add("is-full");
      document.documentElement.style.overflow = "hidden";
    }
    ama.classList.add("is-open", "is-ready", "had-intro");
    ama.classList.remove("is-pre");
    openBtn.setAttribute("aria-expanded", "true");
    closeBtn.hidden = false;
    col.inert = false;
    input.tabIndex = 0; submit.tabIndex = 0;
    // Open, the field keeps typing its example questions; without them it shows a plain hint.
    if (!typing) input.placeholder = "Ask me anything…";
    // On a phone or tablet the keyboard waits until the field is touched.
    (isFull || touch.matches ? closeBtn : input).focus({ preventScroll: true });
    loadEntries();
    animate(1);
    track("Ask open");
  }

  function closeIt() {
    if (!open) return;
    open = false;
    reset();
    scroller.scrollTop = 0;
    ama.classList.remove("is-open", "is-ready");
    ama.classList.remove("is-grow"); gap.classList.remove("is-grow");
    openBtn.setAttribute("aria-expanded", "false");
    col.inert = true;
    input.tabIndex = -1; submit.tabIndex = -1;
    input.value = "";
    hideTip();
    animate(0);
    openBtn.focus({ preventScroll: true });
  }

  // Titles and types of the entries, for the label that follows the pointer.
  let saved = [], loading = null;
  function loadEntries() {
    return (loading ||= fetch(new URL("./ask-map.json", import.meta.url))
      .then((r) => r.json())
      .then((d) => { entries = d.entries; saved = d.answers || []; })
      .catch(() => { entries = []; }));
  }
  const hideTip = () => { tip.style.opacity = 0; };
  map.addEventListener("pointerover", (event) => {
    const dot = event.target.closest(".ama-dot");
    if (!dot || !open || p < 1 || !ama.classList.contains("is-ready") || full.matches) return;
    const e = entries && entries[+dot.dataset.i];
    if (!e) return;
    tip.replaceChildren(e.title + " ", Object.assign(document.createElement("span"), { textContent: "· " + e.kind }));
    // The label stays inside the map: at most half of it wide, on the side with room.
    const mapW = ama.clientWidth - 480, k = mapW / 680;
    tip.style.maxWidth = Math.min(300, Math.floor(mapW / 2) - 26) + "px";
    const x = +dot.style.getPropertyValue("--x") * k, y = +dot.style.getPropertyValue("--y");
    const w = tip.offsetWidth, h = tip.offsetHeight;
    const left = x + 16 + w <= mapW - 8 ? x + 16 : x - 16 - w;
    const top = Math.min(PANEL_H - h - 8, Math.max(8, y - 14));
    tip.style.transform = `translate(${Math.round(Math.min(mapW - w - 8, Math.max(8, left)))}px, ${Math.round(top)}px)`;
    tip.style.opacity = 1;
  });
  map.addEventListener("pointerout", (event) => event.target.closest(".ama-dot") && hideTip());

  openBtn.addEventListener("click", openIt);
  input.addEventListener("focus", openIt);
  closeBtn.addEventListener("click", closeIt);
  addEventListener("keydown", (event) => event.key === "Escape" && open && closeIt());
  // Leaving the breakpoint with the panel open would strand it: close it flat.
  full.addEventListener("change", () => {
    if (!open) return;
    cancelAnimationFrame(raf);
    reset();
    scroller.scrollTop = 0;
    open = false; setAll(0);
    card.style.scale = "";
    ama.classList.remove("is-open", "is-ready", "is-grow", "is-wind"); gap.classList.remove("is-grow");
    openBtn.setAttribute("aria-expanded", "false");
    col.inert = true; input.tabIndex = -1; submit.tabIndex = -1;
    setShape(); gap.style.height = ""; for (const el of after) el.style.transform = "";
    settle();
  });
  // ── Asking ───────────────────────────────────────────────────────────────
  // One question: it is typed (suggestions), the map is read (the wave, at least
  // one pass and until the answer arrives), then the answer writes itself while
  // the entries it cites light up. States and copy: HANDOFF.md, section 3.
  const total = +ama.dataset.total;
  const dots = [...ama.querySelectorAll(".ama-dot")];
  const readyBox = col.querySelector(".ama-ready"), asked = col.querySelector(".ama-asked");
  const steps = [...asked.querySelectorAll(".ama-trace li")];
  const ans = asked.querySelector(".ama-ans"), pill = asked.querySelector(".ama-verdict");
  const typed = asked.querySelector(".ama-typed"), caret = asked.querySelector(".ama-caret"), live = asked.querySelector(".ama-live");
  const quote = asked.querySelector(".ama-quote");
  const cta = asked.querySelector(".ama-cta"), sources = asked.querySelector(".ama-sources"), kept = asked.querySelector(".ama-kept");
  const chipsBox = col.querySelector(".ama-chips"), chips = [...chipsBox.querySelectorAll(".ama-chip")], fine = col.querySelector(".ama-fine");
  const lines = ama.querySelector(".ama-lines"), marks = ama.querySelector(".ama-marks"), hub = ama.querySelector(".ama-hub");
  const scroller = ama.querySelector(".ama-in");
  const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || "", textContent: text || "" });
  let clock = 0, runs = 0, shown = null, moves = [], pulses = [];

  const step = (i, text, state) => { steps[i].lastChild.textContent = text; steps[i].className = state; };
  // The trace once the answer starts: one small line under the answer card.
  const keep = (text, state) => { kept.lastChild.textContent = text; kept.className = "ama-kept " + state; };

  // Where the answer comes from. The suggested questions have theirs saved in the page:
  // instant and free. Any other question goes to the backend (data-api, the Worker in
  // worker/), which answers { verdict, answer, evidence }; when it says the limit is
  // reached (429), fails, or there is no backend yet, the keyword search takes over.
  // ?ask=slow, ?ask=down and ?ask=limit rehearse those cases.
  function getAnswer(q) {
    const rehearse = new URLSearchParams(location.search).get("ask");
    return loadEntries().then(() => {
      const hit = saved.find((a) => a.q.includes(askKey(q))), api = ama.dataset.api;
      if (!rehearse && !hit && api)
        return fetch(api, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ q }), signal: AbortSignal.timeout(TIMEOUT_MS) }).then((r) => {
          if (!r.ok) throw new Error(r.status === 429 ? "limit" : "unavailable");
          return r.json();
        });
      return new Promise((ok, fail) => {
        setTimeout(() => (rehearse === "limit" ? fail(new Error("limit")) : rehearse === "down" || !hit ? fail(new Error("unavailable")) : ok(hit)), rehearse === "slow" ? 6000 : 0);
      });
    });
  }
  // Without the AI: the entries that match the words, found by the site's own search.
  async function keywordMatches(q) {
    try {
      const { search } = await import("./search.mjs");
      const found = search(q, JSON.parse(document.querySelector("#search-data").textContent));
      return [...new Set([...found.entries.map((e) => e.id), ...found.cases.map((c) => "case-" + c.id)])].slice(0, 3);
    } catch { return []; }
  }

  // What the panel shows for a result: the label, the text, the cited dots and the three lines of the trace.
  function view(out) {
    const at = new Map(entries.map((e, i) => [e.id, i]));
    // Up to five sources: an overview answer covers several companies (skill v14).
    const cites = (out.evidence || []).map((id) => at.get(id)).filter((i) => i !== undefined).slice(0, 5), n = cites.length;
    if (out.failed) {
      const limit = out.failed === "limit";
      return {
        kind: "fallback", label: "AI UNAVAILABLE", tone: "", cites, cta: !n, startAt: 300, arrive: cites.map((_, k) => k * CITE_GAP + CITE_MARK),
        text: (limit ? "The AI has answered its limit of questions for now" : "The AI cannot answer right now") +
          (n ? ", so these are the entries that match your words. Nothing here was written by AI." : ", and no entry matches your words. Ask me and I will answer you myself."),
        kept: `${limit ? "AI at its question limit" : "AI unavailable"} · searched all ${total} entries by keyword · ${n} match${n === 1 ? "" : "es"}`, state: "warn",
      };
    }
    if (!VERDICTS[out.verdict])
      return {
        kind: "none", label: "NOT IN MY WORK", tone: "none", cites: [], cta: true, text: out.answer, startAt: 300, arrive: [],
        kept: `Read all ${total} entries · nothing to cite: it says so instead of guessing`, state: "warn",
      };
    return {
      kind: "answer", label: VERDICTS[out.verdict], tone: out.verdict, cites, cta: false, text: out.answer,
      // My own sentence behind the answer, when the engine found one in the entries it cites.
      quote: out.quote && at.has(out.quoteFrom) ? { text: out.quote, from: entries[at.get(out.quoteFrom)] } : null,
      // The text waits for the first line to reach the node; each source for its own.
      startAt: n ? CITE_MARK + CITE_LINE : 300, arrive: cites.map((_, k) => k * CITE_GAP + CITE_MARK + CITE_LINE),
      kept: `Read all ${total} entries · kept ${n} · ` + (n ? `writing only from ${n === 1 ? "that one" : "those"}…` : "writing…"), state: "act",
      after: `Read all ${total} entries · kept ${n} · ` + (n ? `written only from ${n === 1 ? "that one" : "those"}` : "answer written"),
    };
  }

  // Badges, their labels and the lines to the node, placed from where the dots really are.
  // With grow they arrive in a chain: a badge, its line to the node, a beat of the node
  // and the label; then the next entry.
  function drawCites(v, grow) {
    lines.replaceChildren(); marks.replaceChildren();
    for (const a of pulses.splice(0)) a.cancel();
    if (!v.cites.length) return;
    const m = map.getBoundingClientRect(), h = hub.getBoundingClientRect();
    const hx = h.left + h.width / 2 - m.left, hy = h.top + h.height / 2 - m.top;
    const mapW = ama.clientWidth - 480, labels = [], badges = [];
    const at = v.cites.map((i) => { const d = dots[i].getBoundingClientRect(); return { x: d.left + d.width / 2 - m.left, y: d.top + d.height / 2 - m.top }; });
    // Badges that would sit on each other move apart a little, so every number can be read.
    const apart = isFull ? 25 : 28;
    for (let pass = 0; pass < 12; pass++)
      for (let a = 0; a < at.length; a++)
        for (let b = a + 1; b < at.length; b++) {
          const dx = at[b].x - at[a].x, dy = at[b].y - at[a].y, d = Math.hypot(dx, dy) || 0.01;
          if (d >= apart) continue;
          const push = (apart - d) / 2, ux = d < 0.1 ? Math.cos(a + b) : dx / d, uy = d < 0.1 ? Math.sin(a + b) : dy / d;
          at[a].x -= ux * push; at[a].y -= uy * push; at[b].x += ux * push; at[b].y += uy * push;
        }
    v.cites.forEach((i, n) => {
      const { x, y } = at[n];
      if (v.kind === "answer") {
        const line = el("i", "ama-line"), turn = `rotate(${Math.atan2(hy - y, hx - x)}rad)`;
        Object.assign(line.style, { left: x + "px", top: y + "px", width: Math.hypot(hx - x, hy - y) + "px", transform: turn + (grow ? " scaleX(0)" : "") });
        lines.append(line);
        if (grow) {
          line.style.transitionDelay = n * CITE_GAP + CITE_MARK + "ms";
          requestAnimationFrame(() => requestAnimationFrame(() => { line.style.transform = turn; }));
          pulses.push(hub.animate([{ scale: 1 }, { scale: 1.6, offset: 0.4 }, { scale: 1 }], { duration: 200, delay: v.arrive[n], easing: "ease-out" }));
        }
      }
      const mark = el("span", "ama-mark", n + 1), label = el("span", "ama-mlabel", entries[i].title);
      Object.assign(mark.style, { left: x + "px", top: y + "px" });
      // On the map the first three carry their title. A fourth and a fifth source (overview
      // answers) show only their number: the list beside the answer names them all.
      const named = n < 3;
      marks.append(mark, ...(named ? [label] : []));
      badges.push({ left: x - 15, top: y - 15, w: 30, h: 30 });
      if (!isFull && named) {
        label.style.maxWidth = Math.min(250, Math.floor(mapW / 2) - 30) + "px";
        labels.push({ label, n, x, y, w: label.offsetWidth, h: label.offsetHeight });
      }
      if (grow) {
        mark.style.transitionDelay = n * CITE_GAP + "ms"; label.style.transitionDelay = v.arrive[n] + "ms";
        requestAnimationFrame(() => requestAnimationFrame(() => { mark.classList.add("on"); label.classList.add("on"); }));
      } else { mark.classList.add("on"); label.classList.add("on"); }
    });
    // Each label goes beside its badge, like the hover label; when that place is taken by
    // another badge or label it steps up or down, and then carries its number.
    const hits = (a, b) => a.left < b.left + b.w + 4 && b.left < a.left + a.w + 4 && a.top < b.top + b.h + 4 && b.top < a.top + a.h + 4;
    const placed = [];
    const names = isFull ? [] : [...ama.querySelectorAll(".ama-g")].map((g) => { const r = g.getBoundingClientRect(); return { left: r.left - m.left, top: r.top - m.top, w: r.width, h: r.height }; });
    for (const l of labels) {
      const spots = [];
      for (const dy of [0, 1, -1, 2, -2, 3, -3])
        for (const left of [l.x + 20, l.x - 20 - l.w]) spots.push({ left, top: l.y - 14 + dy * (l.h + 6), w: l.w, h: l.h, moved: dy !== 0 });
      const fits = (b) => b.left >= 8 && b.left + b.w <= mapW - 8 && b.top >= 8 && b.top + b.h <= PANEL_H - 8;
      const free = (b) => !placed.some((o) => hits(b, o)) && !badges.some((o, k) => k !== l.n && hits(b, o));
      const box = spots.find((b) => fits(b) && free(b) && !names.some((o) => hits(b, o))) || spots.find((b) => fits(b) && free(b)) || spots.find(fits) || spots[0];
      placed.push(box);
      if (box.moved) l.label.prepend(el("b", "", l.n + 1));
      Object.assign(l.label.style, { left: Math.round(box.left) + "px", top: Math.round(box.top) + "px" });
    }
  }

  // The answer card takes its final size before the text starts, and a long answer makes the panel grow with it.
  function fit(text) {
    ans.style.minHeight = "";
    typed.textContent = text;
    const cardH = ans.offsetHeight, need = asked.offsetHeight + 14 + chipsBox.offsetHeight + 14 + fine.offsetHeight;
    typed.textContent = "";
    ans.style.minHeight = cardH + "px";
    if (isFull) return;
    // A few pixels over still fit with a tighter gap; more than that and the panel grows.
    const extra = need - COL_H > 13 ? need - COL_H : 0;
    setPanel(PANEL_H + extra, !calm.matches);
    // If the taller panel runs off the screen, the page follows it as far as the header allows.
    const r = gap.getBoundingClientRect(), head = header ? header.offsetHeight : 74;
    const over = r.top + panelH + 24 - innerHeight;
    if (over > 0 && r.top - head - 16 > 0) scrollBy({ top: Math.min(over, r.top - head - 16), behavior: calm.matches ? "instant" : "smooth" });
  }

  function reset() {
    clearInterval(clock); runs++; shown = null;
    for (const a of [...moves.splice(0), ...pulses.splice(0)]) a.cancel();
    ama.classList.remove("is-think", "is-lit", "is-busy", "has-answer");
    for (const d of dots) { d.classList.remove("cited"); d.firstChild.style.transitionDelay = ""; }
    for (const c of chips) c.classList.remove("on");
    lines.replaceChildren(); marks.replaceChildren();
    asked.hidden = true; readyBox.hidden = false;
    ans.style.minHeight = ""; typed.textContent = ""; live.textContent = ""; sources.replaceChildren(); cta.hidden = true; caret.hidden = true;
    quote.hidden = true; quote.classList.remove("on");
    keep("", "");
    if (open) ama.classList.add("is-ready");
  }

  // from: the chip that asked it (its kind and label), or nothing when the visitor typed it.
  function run(q, suggested, from) {
    q = q.trim().slice(0, 400);
    if (!q) return;
    reset();
    const mine = runs, still = calm.matches;
    let out = null, v = null, phase = "ask", nq = suggested && !still ? 0 : q.length, na = 0, t0 = 0, ta = 0, arrived = 0;
    getAnswer(q).catch(async (e) => ({ failed: e.message, evidence: await keywordMatches(q) })).then((r) => { if (mine === runs) out = r; });

    ama.classList.remove("is-ready");
    ama.classList.add("is-busy");
    hideTip();
    readyBox.hidden = true; asked.hidden = false;
    for (const c of chips) c.classList.toggle("on", askKey(c.dataset.q) === askKey(q));
    step(0, `Reading 0 of ${total} entries…`, ""); step(1, "Keep what answers it, set aside the rest", ""); step(2, "Write only from what is kept", "");
    pill.textContent = "···"; pill.dataset.tone = "";
    input.value = q.slice(0, nq);
    if (isFull || touch.matches) input.blur();
    if (isFull) scroller.scrollTo({ top: 0, behavior: still ? "instant" : "smooth" });
    // Analytics get the site's own labels only: a typed question is never sent there.
    const how = from ? from.dataset.kind : "Typed", what = from ? from.textContent : "(typed)";
    track("Ask", { from: suggested ? "suggestion" : "typed", how, what, path: `${how} › ${what}` });

    const finish = () => {
      clearInterval(clock);
      typed.textContent = v.text; caret.hidden = true;
      for (const s of sources.children) s.classList.add("on");
      quote.classList.add("on");
      if (v.after) keep(v.after, "");
      ama.classList.remove("is-busy");
    };
    clock = setInterval(() => {
      if (phase === "ask") {
        if (nq < q.length) input.value = q.slice(0, ++nq);
        else { phase = "think"; t0 = performance.now(); ama.classList.add("is-think"); step(0, `Reading 0 of ${total} entries…`, "on act"); }
        return;
      }
      if (phase === "think") {
        const t = performance.now() - t0;
        step(0, `Reading ${Math.min(total, Math.round((t / (WAVE_MS * 0.8)) * total))} of ${total} entries…`, "on act");
        if (!out && t > TIMEOUT_MS) out = { failed: "unavailable", evidence: [] };
        if (out && !arrived) arrived = Math.max(1, Math.ceil(t / WAVE_MS)) * WAVE_MS;
        // The wave always ends its pass: the answer waits for it, never cuts it.
        if (!out || t < (still ? 400 : arrived)) return;
        v = shown = view(out);
        phase = "answer"; ta = performance.now();
        // The trace folds into one line under the card, and the card rises to sit right under the question.
        const moved = [ans, chipsBox, fine], was = moved.map((e) => e.getBoundingClientRect());
        ama.classList.remove("is-think");
        ama.classList.add("is-lit");
        ama.classList.toggle("has-answer", v.kind === "answer");
        v.cites.forEach((i, n) => { if (!still) dots[i].firstChild.style.transitionDelay = n * CITE_GAP + "ms"; dots[i].classList.add("cited"); });
        keep(v.kept, v.state);
        pill.textContent = v.label; pill.dataset.tone = v.tone;
        // Every answer ends with the way to the real me: a button when there is nothing to cite, a quiet link otherwise.
        cta.hidden = false; cta.classList.toggle("soft", !v.cta);
        cta.firstChild.textContent = v.cta ? "Ask me directly ↗" : "Ask me this directly ↗";
        quote.hidden = !v.quote;
        if (v.quote) {
          quote.children[1].textContent = "“" + v.quote.text + "”";
          Object.assign(quote.children[2], { href: new URL(v.quote.from.link, root), textContent: "From " + v.quote.from.title + " ↗" });
        }
        track("Ask result", { result: v.label, how, path: `${how} › ${v.label}` });
        sources.replaceChildren(...v.cites.map((i, n) => {
          const a = el("a", "ama-src"), text = el("span", "", entries[i].title + " ");
          a.href = new URL(entries[i].link, root);
          text.append(el("em", "", "· " + entries[i].kind));
          a.append(el("b", "", n + 1), text, el("u", "", "↗"));
          return a;
        }));
        live.textContent = v.label + ". " + v.text + (v.quote ? " In my own words: " + v.quote.text : "");
        fit(v.text);
        if (!still)
          moved.forEach((e, i) => {
            const now = e.getBoundingClientRect(), dy = was[i].top - now.top, dh = e === ans ? Math.max(0, now.height - was[i].height) : 0;
            if (Math.abs(dy) < 0.5 && !dh) return;
            const from = { transform: `translateY(${dy.toFixed(1)}px)` }, to = { transform: "translateY(0)" };
            if (e === ans) { from.clipPath = `inset(0 0 ${dh.toFixed(1)}px 0 round 10px)`; to.clipPath = "inset(0 0 0 0 round 10px)"; }
            moves.push(e.animate([from, to], { duration: GLIDE_MS, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }));
          });
        drawCites(v, !still);
        // On a phone the map and the answer rarely fit with the title and the field: those scroll away.
        if (isFull && scroller.scrollHeight > scroller.clientHeight + 4)
          scroller.scrollTo({ top: Math.min(scroller.scrollHeight - scroller.clientHeight, form.offsetHeight + 62 + 4), behavior: still ? "instant" : "smooth" });
        caret.hidden = still;
        if (still) finish();
        return;
      }
      const since = performance.now() - ta;
      [...sources.children].forEach((s, i) => s.classList.toggle("on", since >= v.arrive[i]));
      if (since < v.startAt) return;
      na += 2;
      typed.textContent = v.text.slice(0, na);
      if (na >= v.text.length) finish();
    }, TICK_MS);
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (input.value.trim()) run(input.value, false); else input.focus();
  });
  for (const chip of chips) chip.addEventListener("click", () => run(chip.dataset.q, true, chip));
  // The badges and lines follow the dots when the window changes size.
  let resized = 0;
  addEventListener("resize", () => {
    if (!shown) return;
    clearTimeout(resized);
    resized = setTimeout(() => shown && drawCites(shown, false), 120);
  });


  // Example questions type themselves into the field, at rest and open (they show while it is empty).
  // They start INTRO_MS after load: the field's own hint fades out, they fade in.
  let k = 0, n = 0;
  const type = () => {
    if (document.hidden) return;
    const text = examples[k];
    if (n < text.length + TYPE_HOLD) n++;
    else { k = (k + 1) % examples.length; n = 0; }
    input.placeholder = text.slice(0, n);
  };
  if (examples.length && !calm.matches)
    setTimeout(() => {
      if (!open) ama.classList.add("is-pre");
      setTimeout(() => {
        input.placeholder = "";
        ama.classList.remove("is-pre");
        typing = true;
        setInterval(type, TYPE_MS);
      }, 300);
    }, Math.max(0, INTRO_MS - 300 - performance.now()));

  started = { open: openIt, close: closeIt };
  if (openNow) openIt();
  return started;
}
