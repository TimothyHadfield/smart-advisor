// Gen Ed class lists (pure; data from data/gened.json, built by scripts/fetch-gened.mjs).
//
// A program's Gen Ed box ("Fine Arts Distribution", "Biology or Physical Science", "American Institutions")
// is matched to the catalog's Gen Ed areas by words. Picking a class from the list marks the box taken and
// remembers the class in the same taken list: "<box id>=<code>" (e.g. "ph:7=DANC 1010"), so it syncs
// with the account like any other taken key (no new fields).

// area key -> words in a program's box label (typos seen in the catalog included)
export const GE_WORDS = [
  ['wc', /\benglish\b|\bwriting\b|composition/],
  ['ql', /quantitativ|\bmath|\bql\b|statistic/],
  ['ai', /american institution|\bus institution|\bamerican\b.*\binstitution|institutions?\b/],
  ['pg', /personal|civic/],
  ['arts', /fine art|\barts?\b/],
  ['hum', /\bhuman[it]|foreign language/],
  ['life', /biolog|life science/],
  ['phys', /physical science/],
  ['soc', /social|behavi?or|political science/],
];

/** A box label -> the Gen Ed area keys it names, in the order above ([] when none). */
export function areasFor(label) {
  const s = String(label || '')
    .toLowerCase()
    .replace(/\([^)]*\)?/g, ' ') // "(COMM 1020 recommended)", "(Choose from list: https://…)"
    .replace(/https?:\S+/g, ' ');
  return GE_WORDS.filter(([, re]) => re.test(s)).map(([k]) => k);
}

// What a row says about languages, in UVU's own words (label + note):
//   'run'   one language, class after class: "One Foreign Language", "Language Requirement", "8 credits of the same
//           Foreign Language"
//   '2020'  a Gen Ed row that a fourth-semester language class fills: "Humanities (Fulfilled with Foreign Language 2020G/2020)"
//   'other' "Humanities Distribution (non-language courses only)"
//   null    nothing
export function languageRow(node) {
  const s = `${node?.label || ''} ${node?.title || ''}`;
  if (!/language/i.test(s)) return null;
  if (/general\s+education/i.test(node.area || '')) return /non-language/i.test(s) ? 'other' : /\blanguage\b[^,;.]*\b2020|\b2020G?\b[^,;.]*\blanguage\b/i.test(s) ? '2020' : null;
  if (/\belectives?\b|any courses|\bliterature\b|not previously/i.test(s)) return null;
  return /\b(?:one|same|a second) (?:foreign )?language\b|\bforeign language courses in\b|^(?:foreign )?language(?: requirement\b.*)?$|same foreign language/i.test(String(node.label || '').trim()) ? 'run' : null;
}
const LANG = /^(?:ASL|CHIN|FREN|GER|GRK|JPNS|LATN|PORT|RUS|SPAN|LANG) /;

/**
 * The class list for a flowchart box, or null when it has none.
 *   node   : a planner unit (placeholder / choice) with label, area, options
 *   gened  : data/gened.json ({ areas })
 *   opts.aas    : the program is an Associate of Applied Science (its own English / math lists)
 *   opts.courses: catalog courses ({ code: {title, credits} }) for a choice box's own options
 * A choice box with options lists those (they are what the program accepts); anything else lists the
 * catalog areas its label names. Returns { name, groups: [{ key, name, courses: [{code, title, credits}] }] }.
 */
export function genEdList(node, gened, { aas = false, courses = {} } = {}) {
  if (!node || (node.kind !== 'placeholder' && node.kind !== 'choice')) return null;
  if (!/general\s+education/i.test(node.area || '')) return null;
  if (node.kind === 'choice' && node.options?.length) {
    const list = node.options.map((o) => {
      const code = o.codes.join(' + ');
      const title = o.codes.map((c) => courses[c]?.title || '').filter(Boolean).join(' + ');
      return { code, codes: [...o.codes], title, credits: o.credits ?? null };
    });
    return { name: node.label, groups: [{ key: 'opts', name: '', courses: list }] };
  }
  const keys = areasFor(node.label);
  const areas = gened?.areas || [];
  const groups = keys.map((k) => areas.find((a) => a.key === k && !!a.aas === aas) || areas.find((a) => a.key === k && !a.aas)).filter(Boolean)
    .map((a) => ({ key: a.key, name: a.name, courses: a.courses }));
  const lang = languageRow(node);
  if (lang) for (const g of groups) if (g.key === 'hum') g.courses = g.courses.filter((c) => (lang === '2020' ? LANG.test(c.code) && /\b2020G?$/.test(c.code) : lang === 'other' ? !LANG.test(c.code) : true));
  if (!groups.length) return null;
  return { name: node.label, groups };
}

/** Search a list's classes by code or title words ("danc", "dance", "DANC1010"). */
export function filterList(list, q) {
  const words = String(q || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return list.groups;
  const hit = (c) => {
    const hay = `${c.code} ${c.code.replace(/\s+/g, '')} ${(c.alts || []).join(' ')} ${c.title}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  };
  return list.groups.map((g) => ({ ...g, courses: g.courses.filter(hit) })).filter((g) => g.courses.length);
}

// ---------- the chosen class, kept in the taken list ----------
export const pickKey = (id, code) => `${id}=${code}`;
/** The class picked for a box (from the taken list), or null. */
export function pickedOf(taken, id) {
  const pre = `${id}=`;
  for (const k of taken) if (typeof k === 'string' && k.startsWith(pre)) return k.slice(pre.length);
  return null;
}
/** Taken list with the box taken by a class (any earlier pick replaced). codes: course codes to add too. */
export function withPick(taken, id, code, codes = []) {
  const out = new Set([...taken].filter((k) => !(typeof k === 'string' && k.startsWith(`${id}=`))));
  out.add(id);
  out.add(pickKey(id, code));
  for (const c of codes) out.add(c);
  return out;
}
/** The pick keys of a box (to remove when it's untaken). */
export const pickKeysOf = (taken, id) => [...taken].filter((k) => typeof k === 'string' && k.startsWith(`${id}=`));

// ---------- a class chosen for a plan row still ahead ----------
// Never in the taken list: settings.intro.picks = { [major]: { [plan item id]: "HUM 1010" | "HIST 2700 + HIST 2710" } }
// (js/start.js normIntro keeps it; the 20 synced settings are full). It lies over the plan: which semester a row is
// in, its credits and the graduation date stay the planner's.
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/** Saved picks without anything broken; programs with none are left out. */
export function normPicks(v) {
  const out = {};
  for (const [prog, m] of Object.entries(isObj(v) ? v : {})) {
    const rows = Object.entries(isObj(m) ? m : {}).filter(([, c]) => typeof c === 'string' && c && c.length < 80).slice(0, 80);
    if (rows.length) out[prog] = Object.fromEntries(rows);
  }
  return out;
}
export const pickUnit = (id) => String(id).replace(/#.*$/, '');
/**
 * The picks that hold for this plan: Map(item id -> { code, codes, alts, title, credits }).
 *   saved   : { item id: class } of the major · listFor(item) -> the classes that can fill that row, or null
 *   taken   : a class taken since is not planned any more
 * A list's rows are numbered again when one of them is done ("#1" becomes "#0"): a pick whose row is gone goes to
 * the first free row of the same requirement that takes it.
 */
export function plannedPicks(plan, saved, listFor, taken = new Set()) {
  const out = new Map(), used = new Set(), left = [];
  const items = (plan?.semesters || []).flatMap((s) => s.items);
  const put = (it, code) => {
    const c = (listFor(it) || []).find((x) => x.code === code), codes = c && (c.codes || [c.code, ...(c.and || [])]);
    if (!c || used.has(`${it.unitId}=${code}`) || codes.every((k) => taken.has(k))) return false;
    used.add(`${it.unitId}=${code}`);
    out.set(it.id, { code, codes: [...codes], alts: c.alts || [], title: c.title || '', credits: c.credits ?? null });
    return true;
  };
  for (const [id, code] of Object.entries(saved || {})) {
    const it = items.find((x) => x.id === id);
    if (!it || !put(it, code)) left.push([id, code]);
  }
  for (const [id, code] of left) for (const it of items) if (it.unitId === pickUnit(id) && !out.has(it.id) && put(it, code)) break;
  return out;
}

// The credits a chosen class counts for: its own, not the row's (HIST 2700 + 2710 are 6). One the catalog gives a range
// ("1 to 6 credits") counts for the row's credits, as far as the range goes.
export function pickCredits(pick, row, courses = {}) {
  const c = pick.codes.length === 1 ? courses[pick.codes[0]] : null;
  if (pick.credits == null) return row;
  return c?.creditsMax > pick.credits ? Math.min(c.creditsMax, Math.max(pick.credits, row)) : pick.credits;
}
// The plan with the classes chosen for its rows, each at its own credits, so a semester's total and the credit limit are
// true. make(sizes) -> the plan · lay(plan) -> plannedPicks · -> { plan, got, sizes } (sizes null: every row fits)
export function planWithPicks(make, lay, courses = {}) {
  let sizes = null, plan = make(null), got = lay(plan);
  for (let k = 0; k < 4; k++) {
    const next = { ...(sizes || {}) };
    let off = false;
    for (const s of plan.semesters) for (const it of s.items) if (got.has(it.id) && next[it.id] == null) {
      next[it.id] = pickCredits(got.get(it.id), it.credits, courses);
      if (next[it.id] !== it.credits) off = true;
    }
    if (!off) break;
    sizes = next; plan = make(sizes); got = lay(plan);
  }
  return { plan, got, sizes };
}
// The credits of one of a plan row's classes, for the Schedule: the row's own when it is one class (Culinary's internship
// is 6 of its 1 to 8 credits), the catalog's when the row is two; null: ask the catalog
export function classCredits(it, code) {
  const codes = it.pick?.codes || it.codeList || (it.code ? [it.code] : it.codes || []);
  return codes.length === 1 && codes[0] === code ? it.credits ?? null : null;
}
