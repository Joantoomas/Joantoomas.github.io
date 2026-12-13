// Deterministic portfolio search: no model, no network. It ranks the public
// knowledge entries (decisions, experiments, results…) and the case studies
// for a recruiter-style query, with light stemming, prefix matching and
// intent synonyms.

const stopwords = new Set(
  `a an and any are as at about be been by can could did do does done ever example examples experience
  for from give had has have he her his how i in into is it its joan joans me most my of on one or
  portfolio product projects project show some tell that the their them there they this to was were
  what when where which who why with work worked working would you your has his he s case cases time`.split(/\s+/),
);

// Intent groups: a query term from a group also looks for the other terms,
// at a lower weight. Written in plain words; they are stemmed on load.
const groups = [
  "monetization monetize revenue pricing price payment pay waiver upsell business model subscription unit economics",
  "scratch zero founder cofounder startup launch launched build built building mvp new",
  "lead leader leadership team squad mentor mentoring coaching manage stakeholder people ownership",
  "ai llm claude gpt model models agent agents prompt artificial intelligence machine coach",
  "evaluate evaluation evals eval quality judge benchmark cost latency",
  "decision decide trade off tradeoff difficult hard choose chose bet prioritization dilemma",
  "marketplace two sided supply demand courier couriers driver drivers employer employers matching",
  "discovery research interview interviews user users persona personas insight insights journey problem",
  "fail failed failure mistake mistakes error incident wrong lesson lessons learning learnings pivot pivots kill",
  "impact result results outcome outcomes metric metrics kpi measurable number numbers growth",
  "experiment experiments experimentation ab test testing hypothesis significance variant",
  "strategy strategic okr okrs vision roadmap planning plan goals north star",
  "growth acquisition funnel conversion paid ads media marketing seo retention",
  "data analytics sql dashboard model forecast spreadsheet",
  "ecommerce d2c dropshipping store shop",
  "fundraising funding investors venture capital raised",
];

export const normalize = (text) =>
  String(text)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/0\s*(→|->|to)\s*1|zero to one/g, " scratch ")
    .replace(/a\/b/g, " ab ");

export function stem(word) {
  let w = word.replace(/isation/g, "ization").replace(/is(e|ed|es|ing)$/, "iz$1");
  for (let pass = 0; pass < 2; pass++)
    for (const suffix of ["ations", "ation", "ings", "ing", "ies", "ers", "ed", "es", "er", "ly", "s", "e"])
      if (w.endsWith(suffix) && w.length - suffix.length >= 3) {
        w = w.slice(0, -suffix.length) + (suffix === "ies" ? "y" : "");
        break;
      }
  return w;
}

export const terms = (text) =>
  (normalize(text).match(/[a-z0-9]+/g) || [])
    .filter((w) => !stopwords.has(w))
    .map(stem);

const synonymsOf = new Map();
for (const group of groups) {
  const stems = [...new Set(terms(group))];
  for (const s of stems)
    synonymsOf.set(s, [...new Set([...(synonymsOf.get(s) || []), ...stems])].filter((x) => x !== s));
}

const matches = (term, tokens) => {
  if (tokens.has(term)) return true;
  if (term.length < 4) return false;
  for (const token of tokens)
    if (token.length >= 4 && (token.startsWith(term) || term.startsWith(token))) return true;
  return false;
};

const blocked =
  /confidential|private document|password|credential|home address|phone number|internal spreadsheet|salary/i;

function rank(query, docs) {
  const wanted = [...new Set(terms(query))];
  if (!wanted.length || blocked.test(query)) return [];
  return docs
    .map((doc) => {
      let score = 0,
        hit = 0;
      for (const term of wanted) {
        let best = 0;
        for (const [candidate, weight] of [
          [term, 1],
          ...(synonymsOf.get(term) || []).map((s) => [s, 0.45]),
        ]) {
          const value = matches(candidate, doc.strong)
            ? 3 * weight
            : matches(candidate, doc.body)
              ? weight
              : 0;
          best = Math.max(best, value);
        }
        if (best) hit++;
        score += best;
      }
      return { doc, score: score * (1 + 0.25 * Math.max(0, hit - 1)) };
    })
    .filter((r) => r.score >= 1)
    .sort((a, b) => b.score - a.score);
}

const index = (strong, body) => ({
  strong: new Set(terms(strong.join(" "))),
  body: new Set(terms(body.join(" "))),
});

export function search(query, { projects = [], knowledge = [] }) {
  const caseDocs = projects.map((item) => ({
    item,
    ...index(
      [item.id, item.name, item.company, ...(item.tags || []), ...(item.keywords || [])],
      [item.subtitle || "", item.context, item.approach, item.outcome],
    ),
  }));
  const entryDocs = knowledge.map((item) => ({
    item,
    ...index(
      [item.title, item.kind, item.company || "", ...(item.tags || [])],
      [item.text, item.caseName || ""],
    ),
  }));
  const ranked = rank(query, entryDocs);
  const top = ranked[0]?.score || 0;
  const entries = ranked
    .filter((r) => r.score >= top * 0.45)
    .slice(0, 5)
    .map((r) => r.doc.item);
  // Case studies behind the best entries come first, then direct case matches.
  const byId = new Map(projects.map((p) => [p.id, p]));
  const cases = [
    ...new Set([
      ...entries.map((e) => byId.get(e.case)).filter(Boolean),
      ...rank(query, caseDocs).map((r) => r.doc.item),
    ]),
  ].slice(0, 3);
  return { entries, cases };
}

export const findCases = (query, projects) => search(query, { projects }).cases;
