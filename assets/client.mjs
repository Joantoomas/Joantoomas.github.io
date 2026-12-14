import { search } from "./search.mjs";

const root = new URL("../", import.meta.url);
// Owner switch: opening any page with ?notrack stops this browser from being
// counted (Umami reads the flag before sending anything); ?track undoes it.
{
  const q = new URLSearchParams(location.search);
  if (q.has("notrack") || q.has("track")) {
    const off = q.has("notrack");
    try {
      if (off) localStorage.setItem("umami.disabled", "1");
      else localStorage.removeItem("umami.disabled");
    } catch {}
    history.replaceState(null, "", location.pathname + location.hash);
    const note = Object.assign(document.createElement("div"), { textContent: off ? "This browser is no longer counted in the analytics." : "This browser is counted in the analytics again." });
    note.style.cssText = "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:99;background:#f4f3ef;color:#121315;padding:10px 16px;border-radius:999px;font-size:13px";
    document.body.append(note);
    setTimeout(() => note.remove(), 5000);
  }
}
// Analytics events: what gets clicked, which sections get read and how long
// a visit lasts. Only the site's own labels are sent, nothing about the
// visitor. Does nothing while the tracker is off or blocked.
const track = (name, data) => window.umami?.track(name, data);
const clean = (text, max = 50) => (text || "").replace(/[↗→↑←]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
const page = "/" + location.pathname.slice(root.pathname.length).replace(/index\.html$/, "");
const pageName = page === "/" ? "Home" : page.replace(/^\/cases\//, "").replace(/\/$/, "").replace(/^./, (c) => c.toUpperCase());
const zone = (el) => {
  if (el.closest("header.header")) return "Menu";
  if (el.closest("footer")) return "Footer";
  const job = el.closest(".rm-job");
  if (job) return "Career: " + clean(job.querySelector("h3")?.textContent, 30);
  const s = el.closest("main section");
  if (!s) return "Top";
  if (s.classList.contains("hero")) return "Hero";
  if (s.classList.contains("contactband")) return "Contact band";
  return clean(s.getAttribute("aria-label") || s.id || s.querySelector("h1,h2,h3")?.textContent || s.className.split(" ")[0], 40);
};
addEventListener("click", (e) => {
  const el = e.target.closest?.("a, button");
  if (!el) return;
  const what = clean(el.getAttribute("aria-label") || el.textContent) || "(image)";
  const where = zone(el);
  let to = "";
  if (el.href) {
    const url = new URL(el.href);
    to = url.origin === location.origin ? "/" + url.pathname.slice(root.pathname.length) + url.hash : url.hostname;
  }
  track("Click", { page: pageName, where, what, to, path: `${pageName} › ${where} › ${what}` });
  if (el.matches('a[href*="linkedin.com"]')) track("Contact click", { page: pageName, where });
});
addEventListener("input", (e) => {
  const tool = e.target.closest?.("[data-model], [data-prio], form");
  if (!tool || tool.dataset.tracked || e.target.type !== "range") return;
  tool.dataset.tracked = "1";
  track("Click", { page: pageName, where: zone(tool), what: "Moved a slider", to: "", path: `${pageName} › ${zone(tool)} › Moved a slider` });
});
// Time is counted only while the tab is visible. A section counts as being
// read while it crosses the middle of the screen.
{
  const zones = [...document.querySelectorAll("main section, main .rm-job")].filter((el) => !el.querySelector("section, .rm-job"));
  const current = new Set();
  const seconds = new Map();
  if ("IntersectionObserver" in window) {
    const watch = new IntersectionObserver((entries) => entries.forEach((en) => current[en.isIntersecting ? "add" : "delete"](en.target)), { rootMargin: "-40% 0px -40% 0px" });
    zones.forEach((el) => watch.observe(el));
  }
  const stays = { 10: "10 s", 30: "30 s", 60: "1 min", 180: "3 min", 300: "5 min" };
  const reads = { 5: "Seen (5 s)", 30: "Read (30 s)" };
  let total = 0;
  setInterval(() => {
    if (document.visibilityState !== "visible") return;
    total += 1;
    if (stays[total]) track("Stayed", { page: pageName, time: stays[total], path: `${pageName} › ${stays[total]}` });
    for (const el of current) {
      const t = (seconds.get(el) || 0) + 1;
      seconds.set(el, t);
      if (reads[t]) track("Section", { page: pageName, section: zone(el), depth: reads[t], path: `${pageName} › ${zone(el)} › ${reads[t]}` });
    }
  }, 1000);
}
const legacy = location.hash.slice(1);
if (
  location.pathname === root.pathname ||
  location.pathname === root.pathname + "index.html"
) {
  if (/^(work|ai|personal|agents|about)$/.test(legacy))
    location.replace(new URL(legacy + "/", root));
  if (/^case\/[a-z0-9-]+$/.test(legacy))
    location.replace(new URL("cases/" + legacy.slice(5) + "/", root));
}
for (const button of document.querySelectorAll("[data-filter]")) {
  button.onclick = () => {
    const type = button.dataset.filter;
    document.querySelectorAll("[data-filter]").forEach((item) => {
      item.classList.toggle("active", item === button);
      item.setAttribute("aria-pressed", String(item === button));
    });
    document.querySelectorAll("[data-category]").forEach((item) => {
      item.hidden = type !== "All" && item.dataset.category !== type;
    });
  };
}
// My work: filter the grid of pieces by skill.
for (const button of document.querySelectorAll("[data-pcf]")) {
  button.onclick = () => {
    const tag = button.dataset.pcf;
    document.querySelectorAll("[data-pcf]").forEach((item) => {
      item.classList.toggle("active", item === button);
      item.setAttribute("aria-pressed", String(item === button));
    });
    document.querySelectorAll(".pc-grid .rm-unit").forEach((u) => {
      u.hidden = tag !== "All" && !u.dataset.tags.split(" ").includes(tag);
    });
  };
}
// My work: the cases as a small database. A kind chip and the search box narrow it together.
// work/#ai, #founder… opens it already filtered.
const db = document.querySelector(".db");
if (db) {
  const items = [...db.querySelectorAll(".db-item")], chips = [...db.querySelectorAll("[data-dbf]")];
  const q = db.querySelector(".db-q"), count = db.querySelector(".db-count"), empty = db.querySelector(".db-empty");
  let kind = "All";
  const apply = () => {
    const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
    let n = 0;
    for (const item of items) {
      const ok = (kind === "All" || item.dataset.kinds.split(" ").includes(kind)) && words.every((w) => item.dataset.find.includes(w));
      item.hidden = !ok;
      n += ok;
    }
    for (const chip of chips) {
      chip.classList.toggle("active", chip.dataset.dbf === kind);
      chip.setAttribute("aria-pressed", String(chip.dataset.dbf === kind));
    }
    count.textContent = n === items.length ? `${n} projects` : `${n} of ${items.length}`;
    empty.hidden = n > 0;
  };
  for (const chip of chips) chip.onclick = () => { kind = chip.dataset.dbf; apply(); };
  q.oninput = apply;
  const fromHash = () => {
    const hit = chips.find((c) => c.dataset.dbf.toLowerCase() === location.hash.slice(1));
    if (hit) { kind = hit.dataset.dbf; apply(); }
  };
  addEventListener("hashchange", fromHash);
  fromHash();
}
// AI page: four things to open, one panel at a time. ai/#ask, #evals… opens that one.
const aiTabs = [...document.querySelectorAll("[data-ai]")];
if (aiTabs.length) {
  const show = (id, focus) => {
    for (const tab of aiTabs) {
      const on = tab.dataset.ai === id;
      tab.classList.toggle("active", on);
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
      document.querySelector("#ai-panel-" + tab.dataset.ai).hidden = !on;
      if (on && focus) tab.focus();
    }
  };
  aiTabs.forEach((tab, i) => {
    tab.onclick = () => { show(tab.dataset.ai); track("Click", { page: "AI", where: "Pick one", what: tab.dataset.ai, to: "", path: `AI › Pick one › ${tab.dataset.ai}` }); };
    tab.onkeydown = (e) => {
      const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (step) show(aiTabs[(i + step + aiTabs.length) % aiTabs.length].dataset.ai, true);
    };
  });
  const fromHash = () => { if (aiTabs.some((t) => t.dataset.ai === location.hash.slice(1))) show(location.hash.slice(1)); };
  addEventListener("hashchange", fromHash);
  show(aiTabs[0].dataset.ai);
  fromHash();
}
const copy = document.querySelector("#copy");
if (copy)
  copy.onclick = async () => {
    const text = document.querySelector("#json");
    try {
      await navigator.clipboard.writeText(text.textContent);
      copy.textContent = "Copied";
    } catch {
      const range = document.createRange();
      range.selectNodeContents(text);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      copy.textContent = "Selected for copying";
    }
  };
const form = document.querySelector("#askform");
if (form) {
  const input = document.querySelector("#askquery"),
    output = document.querySelector("#askanswer");
  const index = JSON.parse(document.querySelector("#search-data").textContent);
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  };
  const run = () => {
    const { entries, cases } = search(input.value, index);
    const panel = el("div", "answer");
    const close = el("button", "answerclose", "Close ✕");
    close.type = "button";
    close.onclick = () => { output.replaceChildren(); input.focus(); };
    panel.append(close);
    if (!entries.length && !cases.length) {
      panel.append(
        el("h3", "", "No supported answer"),
        "Try a company, a capability or a question like “a difficult decision”.",
      );
      output.replaceChildren(panel);
      return;
    }
    panel.append(el("h3", "", "From the portfolio"));
    const list = el("div", "hits");
    for (const entry of entries) {
      const link = el("a", "hit");
      link.href = entry.url.replace(/^https:\/\/[^/]+\/(?:portfolio\/)?/, root.href);
      link.append(
        el("span", "hitkind", entry.kind + " · " + entry.company),
        el("strong", "", entry.title),
        el("p", "", entry.text.length > 230 ? entry.text.slice(0, 228).replace(/\s\S*$/, "") + "…" : entry.text),
      );
      list.append(link);
    }
    panel.append(list);
    if (cases.length) {
      const related = el("div", "hitcases");
      related.append(el("span", "", "Case studies"));
      for (const item of cases) {
        const link = el("a", "", item.name + " ↗");
        link.href = new URL("cases/" + item.id + "/", root);
        related.append(link);
      }
      panel.append(related);
    }
    output.replaceChildren(panel);
  };
  // Suggestions stay out of the way until the search bar is used.
  const panel = form.closest(".heroask");
  const more = (on) => panel && panel.classList.toggle("open", on);
  if (panel) {
    input.addEventListener("focus", () => more(true));
    input.addEventListener("click", () => more(true));
    addEventListener("pointerdown", (e) => panel.contains(e.target) || more(false));
    addEventListener("focusin", (e) => panel.contains(e.target) || more(false));
    addEventListener("keydown", (e) => e.key === "Escape" && more(false));
  }
  form.onsubmit = (event) => {
    event.preventDefault();
    run();
    track("Search", { query: input.value.trim().slice(0, 80), from: "typed" });
    more(false);
  };
  document.querySelectorAll("[data-question]").forEach(
    (button) =>
      (button.onclick = () => {
        input.value = button.textContent.replace(/ ↗$/, "");
        run();
        track("Search", { query: input.value, from: "suggestion" });
        more(false);
      }),
  );
}

// Truvi: highlight the levers each initiative moved.
const tree = document.querySelector("[data-tree]");
if (tree)
  tree.querySelectorAll("[data-hit]").forEach((button) => {
    button.onclick = () => {
      const on = button.getAttribute("aria-pressed") !== "true";
      tree.querySelectorAll("[data-hit]").forEach((b) => b.setAttribute("aria-pressed", String(b === button && on)));
      const hit = on ? button.dataset.hit.split(" ") : [];
      tree.classList.toggle("focus", on);
      tree.querySelectorAll("[data-lever]").forEach((n) => n.classList.toggle("lit", hit.includes(n.dataset.lever)));
    };
  });

// Truvi: the scenario model (per-guest values from April 2024).
const model = document.querySelector("[data-model]");
if (model) {
  const value = (name) => model.querySelector(`[name=${name}]`).valueAsNumber / 100;
  const base = 0.7 * 0.65 * (0.75 * 21.8 + 0.25 * 6.36);
  const update = () => {
    const rpgj = value("start") * value("finish") * (value("waiver") * 21.8 + (1 - value("waiver")) * 6.36 + value("hero") * 9.5);
    for (const name of ["start", "finish", "waiver", "hero"])
      model.querySelector(`[data-out=${name}]`).textContent = Math.round(value(name) * 1000) / 10 + "%";
    model.querySelector("[data-rpgj]").textContent = "€" + rpgj.toFixed(2);
    const delta = Math.round((rpgj / base - 1) * 100);
    model.querySelector("[data-delta]").textContent =
      Math.abs(delta) < 1 ? "Starting point" : (delta > 0 ? "+" : "") + delta + "% vs starting point";
  };
  model.oninput = () => {
    model.querySelectorAll("[data-preset]").forEach((b) => b.setAttribute("aria-pressed", "false"));
    update();
  };
  model.querySelectorAll("[data-preset]").forEach((button) => {
    button.onclick = () => {
      const values = button.dataset.preset.split(",");
      ["start", "finish", "waiver", "hero"].forEach((name, i) => (model.querySelector(`[name=${name}]`).value = values[i]));
      update();
      model.querySelectorAll("[data-preset]").forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
    };
  });
  update();
}

// Truvi hub: side rail appears after the header and follows the chapter in view.
const rail = document.querySelector(".tv-rail");
if (rail && "IntersectionObserver" in window) {
  const head = document.querySelector(".tv-head");
  // Shown between the header and the closing block (next case + contact), which is wider than the chapters.
  const end = document.querySelector(".case-end");
  const seen = new Map();
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) seen.set(e.target, e.isIntersecting);
    rail.classList.toggle("on", !seen.get(head) && !(end && seen.get(end)));
  });
  io.observe(head);
  if (end) io.observe(end);
  const links = [...rail.querySelectorAll("[data-rail]")];
  const spy = new IntersectionObserver(
    (entries) => {
      for (const e of entries) if (e.isIntersecting) links.forEach((a) => a.classList.toggle("lit", a.dataset.rail === e.target.id));
    },
    { rootMargin: "-35% 0px -60% 0px" },
  );
  links.forEach((a) => { const s = document.getElementById(a.dataset.rail); if (s) spy.observe(s); });
}

// Prioritisation on the metric tree: uplift on a lever -> revenue per guest journey -> per effort point.
const prio = document.querySelector("[data-prio]");
if (prio) {
  const base = { start: 70, finish: 65, waiver: 75, hero: 0 };
  const price = { waiver: 21.81, deposit: 6.36, hero: 9.5 };
  const levers = ["finish", "start", "waiver", "hero"];
  const names = Object.fromEntries([...prio.querySelectorAll("[data-init]")].map((r) => [r.dataset.init, r.querySelector("b").textContent]));
  const rpg = (v) => (v.waiver / 100) * price.waiver + (1 - v.waiver / 100) * price.deposit + (v.hero / 100) * price.hero;
  const rpgj = (v) => (v.start / 100) * (v.finish / 100) * rpg(v);
  const b0 = rpgj(base);
  const pct = (x) => (x >= 0 ? "+" : "") + (Math.round(x * 1000) / 10).toFixed(1) + "%";
  const eur = (x) => "€" + x.toFixed(2);
  const q = (sel) => prio.querySelector(sel);
  const update = (focus) => {
    const all = { ...base };
    const scores = [];
    for (const k of levers) {
      const on = q(`[data-on="${k}"]`).checked;
      const up = Math.max(0, Number(q(`[data-up="${k}"]`).value) || 0);
      const effort = Number(q(`[data-effort="${k}"]`).value) || 1;
      const alone = { ...base, [k]: Math.min(100, base[k] + up) };
      const gain = rpgj(alone) / b0 - 1;
      q(`[data-rev="${k}"]`).textContent = pct(gain);
      q(`[data-score="${k}"]`).textContent = (Math.round((gain * 1000) / effort) / 10).toFixed(1);
      q(`[data-init="${k}"]`).classList.toggle("off", !on);
      if (on) { all[k] = Math.min(100, base[k] + up); scores.push([k, gain / effort]); }
    }
    q('[data-val="start"]').textContent = all.start + "%";
    q('[data-val="finish"]').textContent = all.finish + "%";
    q('[data-val="waiver"]').textContent = all.waiver + "%";
    q('[data-val="deposit"]').textContent = 100 - all.waiver + "%";
    q('[data-val="hero"]').textContent = all.hero + "%";
    q('[data-val="rpg"]').textContent = eur(rpg(all));
    q('[data-val="rpgj"]').textContent = eur(rpgj(all));
    q('[data-val="rpgj-delta"]').textContent = pct(rpgj(all) / b0 - 1) + " with all selected initiatives";
    prio.querySelectorAll("[data-node]").forEach((n) => n.classList.toggle("changed", n.dataset.node in all && all[n.dataset.node] !== base[n.dataset.node]));
    scores.sort((a, b) => b[1] - a[1]);
    const max = scores[0]?.[1] || 1;
    q("[data-rank]").innerHTML = scores
      .map(([k, s]) => `<li data-for="${k}"><span>${names[k]}</span><i style="width:${Math.max(4, (s / max) * 100)}%"></i><b>${(Math.round(s * 1000) / 10).toFixed(1)}</b></li>`)
      .join("");
  };
  const light = (k) => {
    prio.querySelectorAll("[data-node]").forEach((n) => n.classList.toggle("lit", !!k && (n.dataset.node === k || n.dataset.node === "rpgj" || (["waiver", "hero"].includes(k) && n.dataset.node === "rpg") || (k === "waiver" && n.dataset.node === "deposit"))));
  };
  prio.addEventListener("input", () => update());
  prio.addEventListener("change", () => update());
  prio.querySelectorAll("[data-init]").forEach((r) => {
    r.addEventListener("mouseenter", () => light(r.dataset.init));
    r.addEventListener("focusin", () => light(r.dataset.init));
    r.addEventListener("mouseleave", () => light(null));
  });
  update();
}

// Back links return to wherever the visitor came from (Home, Work, another case), not a fixed list.
const from = (() => {
  try {
    const u = new URL(document.referrer);
    return u.origin === location.origin && u.pathname.startsWith(root.pathname) && u.pathname !== location.pathname ? u : null;
  } catch {
    return null;
  }
})();
if (from) {
  const rest = from.pathname.slice(root.pathname.length).replace(/index\.html$/, "");
  const names = { "": "home", "work/": "my work", "ai/": "AI", "about/": "about", "agents/": "agents" };
  let moved = false;
  addEventListener("hashchange", () => (moved = true));
  for (const a of document.querySelectorAll("a.back")) {
    if (new URL(a.href).pathname !== from.pathname) {
      a.href = from.href;
      a.textContent = "← Back" + (rest in names ? " to " + names[rest] : "");
    }
    a.onclick = (e) => {
      if (!moved && history.length > 1) {
        e.preventDefault();
        history.back();
      }
    };
  }
}

// The AI answer card on the Home: its code loads when the browser is idle,
// or at once if the visitor reaches for the card first.
const ama = document.querySelector("#ama");
if (ama) {
  let loading;
  const load = (openNow) => (loading ||= import("./ask.mjs")).then((m) => m.start(ama, { openNow, track }));
  const eager = () => load(true);
  ama.addEventListener("pointerdown", eager, { once: true });
  ama.addEventListener("focusin", () => load(false), { once: true });
  (window.requestIdleCallback || ((f) => setTimeout(f, 600)))(() => load(false));
}
