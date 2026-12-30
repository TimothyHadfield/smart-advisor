// Post-processing of a parsed UVU catalog program (after the course catalog is known).
// Pure functions; used by scripts/fetch-program.mjs and scripts/fetch-all.mjs, tested in tests/parser.test.mjs.
import { electiveKind } from '../../js/rules.js';

// ---------- Gen Ed categories ----------
// A choice in a Gen Ed area is recognised by the subjects of its options; its name then comes from the
// sample plan label of the same category, or the plain category name.
const AI_CODES = new Set(['HIST 1700', 'HIST 1740', 'HIST 2700', 'HIST 2710', 'POLS 1000', 'POLS 1100', 'ECON 1740']);
export const GE_CATS = [
  { key: 'ai', name: 'American Institutions', label: /american|institution/i, subj: (c) => AI_CODES.has(c) || /^(?:HIST|POLS) /.test(c) },
  { key: 'math', name: 'Quantitative Literacy', label: /\bmath|quantitative|\bQL\b|statistic/i, subj: (c) => /^(?:MATH|MAT|STAT) /.test(c) },
  { key: 'eng', name: 'English', label: /english|writing|composition/i, subj: (c) => /^ENGL /.test(c) },
  { key: 'bio', name: 'Biology', label: /biolog|life science/i, subj: (c) => /^(?:BIOL|BOT|ZOOL|MICR) /.test(c) },
  { key: 'phys', name: 'Physical Science', label: /physical science/i, subj: (c) => /^(?:CHEM|PHYS|GEO|ASTR|PHSC|METO) /.test(c) },
  { key: 'fine', name: 'Fine Arts', label: /fine art/i, subj: (c) => /^(?:ART|ARTH|MUSC|THEA|DANC) /.test(c) },
  { key: 'soc', name: 'Social/Behavioral Science', label: /social|behavio/i, subj: (c) => /^(?:PSY|SOC|ANTH|ECON|GEOG|FAMS|SOSC) /.test(c) },
  { key: 'comm', name: 'Communication', label: /communicat/i, subj: (c) => /^COMM /.test(c) },
];
const isGenArea = (area) => !area || /general\s+education/i.test(area);
const catOfLabel = (label) => GE_CATS.find((c) => c.label.test(label)) || null;
function catOfChoice(it) {
  const codes = it.options.flatMap((o) => o.codes);
  if (!codes.length) return null;
  // the American Institutions list is recognised anywhere; other categories only in a Gen Ed area
  if (codes.every((c) => AI_CODES.has(c))) return GE_CATS[0];
  if (!isGenArea(it.area)) return null;
  return GE_CATS.find((cat) => it.options.every((o) => o.codes.every(cat.subj))) || null;
}

// ---------- loose label matching ----------
const STOP = new Set(['distribution', 'distributions', 'course', 'courses', 'ge', 'general', 'education', 'requirement', 'requirements', 'choose', 'from', 'the', 'approved', 'list', 'any', 'a', 'an', 'of', 'and', 'or', 'credit', 'credits', 'class', 'classes', 'one', 'see', 'to', 'in', 'for', 'area', 'select', 'complete', 'take', 'hours', 'hour']);
export const coreWords = (s) => s.replace(/\([^)]*\)/g, ' ').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter((w) => w && !STOP.has(w) && !/^\d+$/.test(w));
const wordIn = (w, list) => list.some((x) => x === w || (w.length >= 4 && x.startsWith(w)) || (x.length >= 4 && w.startsWith(x)));
// 0 = no match; higher = closer
export function labelMatch(a, b) {
  if (a.trim().toLowerCase() === b.trim().toLowerCase()) return 3;
  const ca = catOfLabel(a), cb = catOfLabel(b);
  if (ca && cb && ca !== cb) return 0;
  const wa = coreWords(a), wb = coreWords(b);
  if (!wa.length || !wb.length) return 0;
  if (wa.every((w) => wordIn(w, wb)) || wb.every((w) => wordIn(w, wa))) return ca && ca === cb ? 2 : 1.5;
  if (ca && ca === cb) return 1;
  return 0;
}

// ---------- naming choice groups ----------
// Choice groups whose only label is "Complete one of the following:" get a name. Never by credits alone:
//  1. a Gen Ed list (all options American Institutions courses, or all MATH/MAT/STAT in a Gen Ed area, ...)
//     takes the sample plan's label of that category ("American Institution (Choose from ...)"), else
//     the category's plain name;
//  2. a plan label that names a subject of the options ("CS Elective" over CS courses);
//  3. a plan label adding up to the group's credits whose words appear in the options' course titles
//     ("Large Ensemble" over "Wind Ensemble", ...) or that is an "<X> Elective" label for a credit pick
//     ("EE Elective" x2 = 6 credits);
//  otherwise "Choose N" / "Choose N credits" / "Choose 1 track".
export function nameChoices(items, gradPlan, courses = {}) {
  const known = new Set(items.filter((i) => i.type !== 'course').map((i) => i.label));
  const pool = new Map(); // label -> credits on the plan
  // (a plan row for one class, "MUSC 1150 , or equivalent exam", "ART 4840", names no list; "HUM 3000+" does)
  const oneClass = (l) => /^\(?[A-Z]{2,5} \d{4}[A-Z]{0,2}(?![\dA-Za-z]|\s*\+)/.test(l);
  for (const t of gradPlan) for (const x of t.items) if (x.label && !known.has(x.label) && !oneClass(x.label)) pool.set(x.label, (pool.get(x.label) || 0) + (x.credits || 0));
  const take = (l) => { pool.delete(l); return l; };
  const done = new Set();
  // a requirement label the plan uses word for word already links the two: keep it (unless it is a Gen Ed
  // list, which takes its category name: two "Complete one of the following:" lists can't share one label)
  const planLabels = new Set(gradPlan.flatMap((t) => t.items.map((x) => x.label)).filter(Boolean));
  const generic = (it) => it.type === 'choice' && !done.has(it) && /^complete /i.test(it.label) && (!planLabels.has(it.label) || catOfChoice(it));
  // pass 0: a plan label with the same courses listed under it ("Complete a minimum of 5 credits from the
  // following courses:" + indented PHYS rows) is that list's name: it shares most of the options' codes
  const listed = [];
  for (const t of gradPlan) for (const x of t.items) if (x.label && x.options?.length) listed.push(x);
  for (const it of items) {
    if (!generic(it)) continue;
    const mine = new Set(it.options.flatMap((o) => [...o.codes, ...(o.alts || [])]));
    const hits = [...new Set(listed.filter((x) => {
      const theirs = x.options.flat();
      return theirs.filter((c) => mine.has(c)).length >= Math.max(1, Math.ceil(theirs.length / 2));
    }).map((x) => x.label))];
    if (hits.length !== 1) continue;
    if (hits[0] === it.label) done.add(it); // the plan already calls this list by its own words
    else if (pool.has(hits[0])) { it.label = take(hits[0]); done.add(it); }
  }
  // pass 1: Gen Ed categories (most certain), so later passes can't steal their labels
  for (const it of items) {
    if (done.has(it) && catOfChoice(it)) it.ge = catOfChoice(it).key;
    if (!generic(it)) continue;
    const cat = catOfChoice(it);
    if (!cat) continue;
    const hit = [...pool.keys()].find((l) => cat.label.test(l) && catOfLabel(l) === cat);
    it.label = hit ? take(hit) : cat.name;
    it.ge = cat.key;
  }
  for (const it of items) {
    if (!generic(it)) continue;
    const subjects = new Set(it.options.flatMap((o) => o.codes.map((c) => c.split(' ')[0])));
    const labels = [...pool.keys()].filter((l) => !catOfLabel(l) || catOfChoice(it));
    let hit = labels.find((l) => l.split(/[^A-Za-z]+/).some((w) => w.length >= 2 && w === w.toUpperCase() && subjects.has(w)));
    if (!hit) {
      const titleWords = new Set(it.options.flatMap((o) => o.codes.flatMap((c) => coreWords(courses[c]?.title || ''))).filter((w) => w.length >= 5));
      hit = labels.find((l) => pool.get(l) === it.credits && coreWords(l).some((w) => w.length >= 5 && !/^electives?$/.test(w) && titleWords.has(w)));
    }
    if (!hit) {
      // the plan repeats the instruction in other words ("Complete three hours from the following courses:"
      // vs "Choose three hours from the following recommended courses:") with the same credits
      const own = coreWords(it.label).filter((w) => w !== 'following');
      if (own.length) {
        const same = labels.filter((l) => pool.get(l) === it.credits && own.every((w) => wordIn(w, coreWords(l))));
        if (same.length === 1) hit = same[0];
        // the list's own words hold the plan's name for it ("Complete one of these choral/instrumental tracks",
        // "Choral/Instrumental Track")
        if (!hit && !it.tracks) hit = labels.find((l) => { const w = coreWords(l); return w.length >= 2 && w.every((x) => wordIn(x, own)) && !/\belectives?\b/i.test(l); });
      }
    }
    if (!hit && !it.tracks) {
      // (a bare "Elective" only for a list under an "Electives" area header)
      // ("BFA Specialization Elective" is no name for a list of the core)
      const el = labels.filter((l) => /\belectives?\b/i.test(l) && !(/\bspeciali[sz]ation\b/i.test(l) && /\bcore\b/i.test(it.area || '')) && (!/^electives?$/i.test(l.trim()) || /elective/i.test(it.area || '')) && pool.get(l) === it.credits && !catOfLabel(l));
      if (el.length === 1) hit = el[0];
    }
    // a list of classes taken again each semester (all "R" codes) and the one plan row that comes back every
    // semester, adding up to the same credits: "Large Ensemble" x6 = the six credits of choirs and orchestras
    if (!hit && !it.tracks && it.options.every((o) => o.codes.every((c) => /\dR$/.test(c)))) {
      const again = labels.filter((l) => pool.get(l) === it.credits && gradPlan.filter((t) => t.items.some((x) => x.label === l)).length >= 3);
      if (again.length === 1) hit = again[0];
    }
    if (hit) { it.label = take(hit); continue; }
    it.label = it.tracks ? `Choose ${it.pick.tracks || 1} track${(it.pick.tracks || 1) > 1 ? 's' : ''}` : it.pick.credits ? `Choose ${it.pick.credits} credits` : `Choose ${it.pick.count}`;
  }
  // a borrowed plan label that states a different number than the list asks for ("Complete 3 credits ..."
  // on a 6-credit list) would mislead: the list goes back to its own words, and the plan items that carried
  // the old label follow it (their words stay in `text`)
  const says = (l) => +((l || '').match(/\b(?:complete|choose|select|take)\s+(?:any\s+|a minimum of\s+|at least\s+)?(\d+)\s+(?:credits?|credit hours?|hours?)\b/i)?.[1] || 0) || null;
  const used = new Set(items.filter((i) => i.type !== 'course').map((i) => i.label));
  for (const it of items) {
    if (it.type !== 'choice' || !it.pick.credits) continue;
    const n = says(it.label);
    if (!n || n === it.pick.credits) continue;
    const old = it.label;
    const own = it.text && (says(it.text) ?? it.pick.credits) === it.pick.credits && !used.has(it.text) ? it.text : null;
    let label = own || `Choose ${it.pick.credits} credits`;
    for (let k = 2; used.has(label); k++) label = `${own || `Choose ${it.pick.credits} credits`} (${k})`;
    it.label = label;
    used.add(label);
    if (items.some((x) => x !== it && x.label === old)) continue;
    for (const t of gradPlan) for (const x of t.items) if (x.label === old) { x.text = x.text || old; x.label = label; }
  }
}

// ---------- lists that are not the whole choice ----------
// A row that any class fills, with a few classes suggested under it, is not a pick from those few. Changes the
// items in place (run after nameChoices; stored files of an older year can be passed through it too):
//  1. "Any 1000-level course or higher" / "Complete 34 credits of 1000-level or higher courses" / "Choose any
//     classes ...": a free slot; the listed classes are `recommended` (not the ones a note merely mentions);
//  2. "Social Studies Composite | 18" over five 3-credit rows + "Complete any one ECON course numbered 1000 or
//     higher": the rows and the notes add up to the credits exactly, so all of it is required, nothing is picked;
//  3. "Complete 15 credits from the following:" over "Any CS course numbered 3000 or higher ..." + CS 2550, or
//     "Six credits numbered higher than 3050 in the same language" / LANG 3000: the words are the choice and the
//     list only adds to it, so the slot stays open.
const ANY_CLASS = /\bany (?:courses? (?:numbered )?1000|1000[- ]level courses?)\b|\bcredits of 1000[- ]level or higher courses\b|^choose any classes\b/i;
const ANY_SUBJECT = /^(?:complete )?any (one|two|three|four) ([A-Z]{2,5}(?:\/[A-Z]{2,5})*) courses? numbered \d{4} or higher\.?$/i;
const COUNT = { one: 1, two: 2, three: 3, four: 4 };
// The sample plan's "General Elective" / "Elective" rows then stand for the one free slot (as do rows that carried
// the list's old name), so linkPlan can't tie them to another list ("FIN Elective").
export function openLists(items, gradPlan = []) {
  const free = [];
  fillSlots(items, free);
  if (free.length !== 1) return;
  const { old, now } = free[0], kept = new Set(items.map((i) => i.label));
  for (const t of gradPlan) for (const x of t.items) {
    const own = x.text || x.label;
    if (!x.label || (!(x.label === old && !kept.has(old)) && !(/^(?:general |free )?electives?(?:\s*\(.*\))?$/i.test(own) && !kept.has(own)))) continue;
    if (now !== own) x.text = own;
    x.label = now;
  }
}
function fillSlots(items, free) {
  for (let at = 0; at < items.length; at++) {
    const it = items[at];
    if (it.type !== 'choice' || it.tracks) continue;
    const notes = it.notes || [];
    const listed = it.options.filter((o) => !o.fromText).flatMap((o) => [...o.codes, ...(o.alts || [])]);
    const slot = (label, text) => {
      const { type, pick, options, open, label: l, text: t, ...rest } = it;
      items[at] = { type: 'placeholder', area: rest.area, label, ...rest, ...(text && text !== label ? { text } : {}), ...(listed.length ? { recommended: [...new Set(listed)] } : {}) };
    };
    const words = [it.label, it.text].find((s) => s && ANY_CLASS.test(s));
    if (words && it.pick.credits) {
      // ("Choose any classes. It is recommended that you select ...": the first sentence is the row's name)
      slot(words.replace(/^(choose any classes)\b[\s\S]*$/i, '$1'), words);
      free.push({ old: it.label, now: items[at].label });
      continue;
    }
    if (!it.pick.credits && !(it.options.length === 1 && it.credits)) continue;
    const sum = it.options.reduce((a, o) => a + (o.credits || 0) * (o.repeat || 1), 0);
    const parts = notes.map((n) => n.match(ANY_SUBJECT));
    if (it.pick.credits && parts.length && parts.every(Boolean) && it.options.every((o) => o.credits && !o.crMax && o.codes.length === 1)
      && sum + parts.reduce((a, m) => a + 3 * COUNT[m[1].toLowerCase()], 0) === it.pick.credits) {
      const mark = { ...(it.minGrade ? { minGrade: it.minGrade } : {}), ...(it.gate ? { gate: it.gate, gateText: it.gateText } : {}) };
      const all = [
        ...it.options.map((o) => ({ type: 'course', area: it.area, code: o.codes[0], alts: o.alts || [], credits: o.credits, src: it.src, ...mark, ...(o.minGrade ? { minGrade: o.minGrade } : {}) })),
        ...parts.map((m, k) => ({ type: 'placeholder', area: it.area, label: notes[k].replace(/\.$/, ''), credits: 3 * COUNT[m[1].toLowerCase()], src: `${it.src} › ${notes[k]}`, ...mark })),
      ];
      items.splice(at, 1, ...all);
      at += all.length - 1;
      continue;
    }
    const wide = it.pick.credits ? sum < it.pick.credits && notes.find((n) => /^any [A-Z]{2,5} courses? numbered \d{4} or higher/i.test(n))
      : notes.find((n) => /^\w+ credits numbered (?:higher than )?\d{4}/i.test(n));
    if (wide) slot(it.label, [it.text, wide.replace(/\.$/, ''), ...listed.map((c) => `or ${c}`)].filter(Boolean).join(' '));
  }
}

// Plan labels that name a requirement loosely ("HUMANITIES" for "Humanities Distribution") take the
// requirement's label, so the planner can order the box by the plan; the plan's own words stay in `text`.
export function linkPlan(items, gradPlan) {
  const reqLabels = [...new Set(items.filter((i) => i.type !== 'course').map((i) => i.label))];
  for (const t of gradPlan) for (const x of t.items) {
    if (!x.label || reqLabels.includes(x.label)) continue;
    // a bare "Elective" requirement only takes a plan label that says no more than that
    // ("American Institutions Elective" is not the free "Elective")
    const bare = (l) => coreWords(l).every((w) => /^electives?$/.test(w));
    const scored = reqLabels.filter((l) => !bare(l) || bare(x.label)).map((l) => [l, labelMatch(x.label, l)]).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]);
    if (!scored.length || (scored[1] && scored[1][1] === scored[0][1])) continue; // none, or a tie
    x.text = x.label;
    x.label = scored[0][0];
  }
  linkElectives(items, gradPlan);
}

// "Humanities Distribution | 4 (Note: Fulfilled with Foreign Language 2020G/2020)": the note is the requirement, and only
// `src` kept it (Anthropology BA, Art History BA). It becomes the row's text, as on the pages that put it in the name.
export function languageNotes(items) {
  let n = 0;
  for (const it of items) {
    if (it.type !== 'placeholder' || it.text || !/general\s+education/i.test(it.area || '') || /2020/.test(it.label)) continue;
    const m = /\(Note: \(?(Fulfilled (?:with|by) [^()]*\bLanguage\b[^()]*2020[^()]*)\)?/i.exec(it.src || '');
    if (m) { it.text = m[1].trim(); n++; }
  }
  return n;
}

// The sample plan's plain "Elective" / "General Elective" rows are the program's free electives ("Any course numbered
// 1000 or higher | 28"), not the list that happens to share the word ("Any anthropology elective numbered 3000 or
// higher", "COMM Elective"): Anthropology BA put its upper-division anthropology in the first semester. Works on
// stored files too (a row's own words are in `text`). -> how many rows changed
const BARE = /^(?:general |free )?electives?(?:\s*\(.*\))?$/i;
export function linkElectives(items, gradPlan) {
  const slots = items.filter((i) => i.type !== 'course'), mine = slots.filter((i) => !/general\s+education/i.test(i.area || ''));
  const labels = new Set(slots.map((i) => i.label));
  const rows = gradPlan.flatMap((t) => t.items).filter((x) => x.label && !x.code && BARE.test((x.text || x.label).trim()) && !labels.has(x.text || x.label));
  let n = 0;
  for (const upper of [false, true]) {
    const some = rows.filter((x) => upper === /upper[- ]division/i.test(x.text || x.label));
    if (!some.length) continue;
    const kind = (i) => electiveKind(i.label, i.area) || (/^any course (?:numbered )?1000\b|\bfrom any department\b/i.test(i.label) ? 'any' : null);
    let free = mine.filter((i) => i.type === 'placeholder' && kind(i) === 'any');
    if (!free.length) free = mine.filter((i) => i.type === 'placeholder' && BARE.test(i.label));
    if (!free.length) continue;
    // several: the one whose credits are nearest to the rows' own
    const sum = some.reduce((a, x) => a + (x.credits || 0), 0), off = (i) => Math.abs((i.credits || 0) - sum);
    const to = free.sort((a, b) => off(a) - off(b))[0].label;
    for (const x of some) if (x.label !== to) { x.text = x.text || x.label; x.label = to; n++; }
  }
  return n;
}

// ---------- emphasis pages without their core ----------
// "Complete the requirements | 44" points at a core that is not on the page (pre-engineering emphases,
// mechatronics AAS emphases). The sample plan holds it: the plan courses not named by the page, plus
// plan labels (Gen Ed first), when they add up to exactly the missing credits. Returns 'graduation plan' or null.
const UNRESOLVED = /^complete (?:the )?(?:core )?requi?re?m?e?n?ts?$/i;
export function spliceCore(items, gradPlan) {
  const at = items.findIndex((it) => it.type === 'placeholder' && UNRESOLVED.test(it.label) && it.credits);
  if (at < 0) return null;
  const ph = items[at];
  const named = new Set();
  for (const it of items) {
    if (it.type === 'course') [it.code, ...it.alts].forEach((c) => named.add(c));
    if (it.type === 'choice') it.options.forEach((o) => [...o.codes, ...(o.alts || [])].forEach((c) => named.add(c)));
  }
  const plan = gradPlan.flatMap((t) => t.items);
  const codeItems = plan.filter((x) => x.code && ![x.code, ...(x.alts || [])].some((c) => named.has(c)));
  let sum = codeItems.reduce((a, x) => a + (x.credits || 0), 0);
  const otherLabels = items.filter((it) => it !== ph && it.type !== 'course').map((it) => it.label);
  const labels = plan.filter((x) => x.label && x.credits && !otherLabels.some((l) => labelMatch(x.label, l) >= 1.5));
  const chosen = [];
  for (const pass of [(x) => catOfLabel(x.label), (x) => !catOfLabel(x.label)]) {
    for (const x of labels.filter(pass)) if (sum + x.credits <= ph.credits && sum < ph.credits) { chosen.push(x); sum += x.credits; }
  }
  if (sum !== ph.credits) return null;
  const core = plan.filter((x) => codeItems.includes(x) || chosen.includes(x)).map((x) => x.code
    ? { type: 'course', area: ph.area, code: x.code, alts: x.alts || [], credits: x.credits, fromPlan: true }
    : { type: 'placeholder', area: catOfLabel(x.label) ? 'General Education Requirements' : ph.area, label: x.label, credits: x.credits, fromPlan: true });
  items.splice(at, 1, ...core);
  return 'graduation plan';
}

// ---------- credits ----------
// Credits the program table left blank ("A & B" rows, "(undefined)" in option titles, choice headers with
// no hours) come from the course catalog: option = sum of its courses, count-choice = count x cheapest option.
// Also: an "A & B | 4" pair splits the row's hours (catalog credits for B, the rest for A); a repeatable
// course ("Must be taken 2 times") holds the credits of all its repeats (credits = total, creditsEach = one).
export function fillCredits(items, courses) {
  const cr = (code) => courses[code]?.credits ?? null;
  const crMax = (code) => courses[code]?.creditsMax ?? null;
  const repeatFix = (x, code) => {
    if (!x.repeat || x.credits == null) return;
    const c = cr(code);
    if (c && x.credits === c && c * x.repeat !== x.credits) x.credits = c * x.repeat;
    x.creditsEach = Math.round((x.credits / x.repeat) * 100) / 100;
  };
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.type === 'course') {
      if (it.pairHours != null) {
        const pair = it.pair, n = pair.length;
        const crs = pair.map(cr);
        const H = it.pairHours;
        const sum = (xs) => xs.reduce((a, b) => a + b, 0);
        let out = null;
        const unknown = crs.filter((x) => x == null).length;
        const rep = it.pairRepeat;
        if (!unknown && sum(crs) === H) out = crs;
        // "A & B (Take twice) | 6" = both courses repeated: 2x2 + 2x1
        else if (!unknown && rep && sum(crs) * rep === H) {
          out = crs.map((x) => x * rep);
          for (let k = 0; k < n && items[i + k]?.code === pair[k]; k++) items[i + k].repeat = rep;
        }
        // one code with no catalog entry (a lab): it takes what the row's hours leave
        else if (unknown === 1 && H - sum(crs.filter((x) => x != null)) > 0) out = crs.map((x) => x ?? H - sum(crs.filter((y) => y != null)));
        // catalog numbers that don't add up to the row: the first (main) course keeps its own credits, the
        // other code of a pair gets the rest ("DCPR 1010 & 1010L | 3" = 2 + 1)
        else if (!unknown && n === 2 && H - crs[0] > 0) out = [crs[0], H - crs[0]];
        else if (!unknown) { const rest = sum(crs.slice(1)); out = [H - rest > 0 ? H - rest : crs[0], ...crs.slice(1)]; }
        if (out) for (let k = 0; k < n && items[i + k]?.code === pair[k]; k++) items[i + k].credits = out[k];
        delete it.pairHours; delete it.pair; delete it.pairRepeat;
      }
      if (it.credits == null) it.credits = cr(it.code);
      if (!it.crMax && crMax(it.code) && it.credits === cr(it.code)) it.crMax = crMax(it.code);
      repeatFix(it, it.code);
    }
    if (it.type !== 'choice') continue;
    for (const o of it.options) {
      if (o.credits == null) {
        const parts = o.codes.map(cr);
        if (parts.every((x) => x != null)) o.credits = parts.reduce((a, b) => a + b, 0);
        if (o.codes.length === 1 && crMax(o.codes[0]) && !o.crMax) o.crMax = crMax(o.codes[0]);
      }
      repeatFix(o, o.codes[0]);
    }
    if (it.credits == null) {
      if (it.pick.credits) it.credits = it.pick.credits;
      else {
        const known = it.options.map((o) => o.credits).filter((x) => x != null).sort((a, b) => a - b);
        if (known.length) it.credits = known.slice(0, it.pick.count || 1).reduce((a, b) => a + b, 0);
      }
    }
    // a track's own "choose one course from the following" holds count x its cheapest option
    for (const [k, s] of (it.subs || []).entries()) {
      if (s.credits != null || !s.pick.count) continue;
      const known = it.options.filter((o) => o.sub === k && o.credits != null).map((o) => o.credits).sort((a, b) => a - b);
      if (known.length >= s.pick.count) s.credits = known.slice(0, s.pick.count).reduce((a, b) => a + b, 0);
    }
    // a list with a few named courses plus "any CS 3000+ course" can be finished with an unlisted course
    if (it.open == null && (it.notes || []).some((n) => /\b(?:any|other)\b[^.]*(?:\d{4}|courses?|electives?|approved)|\bapproved\b|\d{4}\s*\+/i.test(n))) it.open = true;
  }
}

// Sample plan "A & B | 5" items: B becomes its own item; credits split by catalog credits.
export function splitPlanPairs(gradPlan, courses) {
  const cr = (c) => courses[c]?.credits ?? null;
  for (const t of gradPlan) {
    const out = [];
    for (const x of t.items) {
      if (!x.with) { out.push(x); continue; }
      const codes = [x.code, ...x.with];
      const crs = codes.map(cr);
      const { with: w, ...first } = x;
      if (crs.every((c) => c != null) && x.credits != null) {
        const rest = crs.slice(1).reduce((a, b) => a + b, 0);
        first.credits = x.credits - rest > 0 ? x.credits - rest : crs[0];
        out.push(first, ...w.map((c, k) => ({ code: c, credits: crs[k + 1] })));
      } else out.push(first, ...w.map((c) => ({ code: c, credits: cr(c) })));
    }
    t.items = out;
  }
}

// ---------- admission ----------
// Programs a student must be formally accepted into (cohorts: nursing, dental hygiene, respiratory
// therapy, PA, auditions ...). The planner may use it later; the note is the catalog's own sentence.
const ADM = /formally (?:accepted|admitted)|formal (?:acceptance|admission)|accepted into the (?:[A-Z][\w/-]* )+program|acceptance into the [A-Z]|competitive,? (?:point-based |merit-based )?(?:application|admission)|merit-based,? competitive admission|admission is competitive|matriculation into a cohort|must be accepted into (?:the )?program|admission to the [A-Z][\w-]* program/i;
// UVU's four ways of asking for every Gen Ed before admission. (A graduation line, "Completion of general education and
// specified departmental requirements", says no "all".)
export const GENED_FIRST = /\bcompletion of all general education (?:requirements|courses)\b|\bgeneral education coursework completed?\b|\bpass all general education and pre-?requisite courses\b|\bcomplete all pre-professional and general education courses\b/i;
// Also `admissionInfo` = { note?, text?, before[], beforeFrom?, beforeLabels?, beforeAll?, beforeGened?, gated[], minGrade? }:
// - gated: program courses the catalog says need program admission (course prerequisites, requirement
//   notes such as "Must be accepted into Program to take these Courses")
// - before: courses to finish before applying: the codes the page's Matriculation/Admission Requirements
//   section names; with no such list, the sample plan's courses in the terms before the first gated course
//   (beforeLabels = that plan's placeholder slots, e.g. "Quantitative Literacy")
export function admissionInfo(html, items, courses, gradPlan = [], matric = null) {
  const main = html.slice(Math.max(0, html.indexOf('<main')), html.indexOf('</main>') > 0 ? html.indexOf('</main>') : undefined).replace(/<script[\s\S]*?<\/script>/g, '');
  const t = main.replace(/<(?:br|p|li|tr|div|h\d)[^>]*>/gi, '. ').replace(/<[^>]+>/g, ' ').replace(/&#160;|&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&rsquo;/g, "'").replace(/\s+/g, ' ');
  const sent = t.split(/(?<=[.!?])\s+/).map((s) => s.replace(/^[.\s]+/, '').trim()).find((s) => s.length < 300 && ADM.test(s) && !/\bnot (?:accepted|admitted)\b/i.test(s)); // ("for those who are not accepted into ...")
  const out = sent ? { admission: true, admissionNote: sent } : {};
  const gated = new Set();
  for (const [c, x] of Object.entries(courses)) if (x?.gate === 'admission') gated.add(c);
  for (const it of items) {
    if (it.gate !== 'admission') continue;
    if (it.type === 'course') gated.add(it.code);
    for (const o of it.options || []) o.codes.forEach((c) => gated.add(c));
  }
  if (!sent && !matric && !gated.size) return out;
  const info = { ...(sent ? { note: sent } : {}), ...(matric?.text ? { text: matric.text } : {}), before: [], gated: [...gated].sort() };
  if (matric?.codes?.length) {
    info.before = matric.codes.filter((c) => !gated.has(c));
    info.beforeFrom = 'matriculation section';
  } else if (gated.size) {
    const first = gradPlan.findIndex((term) => term.items.some((x) => x.code && [x.code, ...(x.alts || [])].some((c) => gated.has(c))));
    if (first > 0) {
      const early = gradPlan.slice(0, first).flatMap((term) => term.items);
      info.before = [...new Set(early.filter((x) => x.code).map((x) => x.code))];
      const labels = [...new Set(early.filter((x) => !x.code && x.label && x.credits).map((x) => x.label))]; // slots, not plan notes
      if (labels.length) info.beforeLabels = labels;
      info.beforeFrom = 'graduation plan';
    }
  }
  // "must complete all Pre-Professional and General Education courses ... before they are formally admitted" (the two
  // teacher programs): with the listed codes, all that the sample plan puts before the first gated class
  if (/\bcomplete all Pre-Professional and General Education courses\b/i.test(t)) info.beforeAll = true;
  // every Gen Ed row is done before applying, wherever the sample plan puts it ("Completion of all General Education
  // requirements and 70% of content area courses"; the 70% is not modelled: UVU doesn't say of which list)
  if (GENED_FIRST.test(`${t} ${matric?.text || ''}`)) info.beforeGened = true;
  if (matric?.minGrade) info.minGrade = matric.minGrade;
  out.admissionInfo = info;
  return out;
}

// ---------- alternatives with different credits ----------
// "ZOOL 4400 (4) or ZOOL 2600 (3) | 3": the row counts one number, but the student earns the catalog
// credits of the course they take. creditsBy = each alternative's catalog credits; prefer = the
// alternative the sample plan uses (when it is not the first code).
export function altCredits(items, gradPlan, courses) {
  const planCodes = new Set(gradPlan.flatMap((t) => t.items.map((x) => x.code)).filter(Boolean));
  for (const it of items) {
    if (it.type !== 'course' || !it.alts?.length) continue;
    const all = [it.code, ...it.alts];
    const by = Object.fromEntries(all.map((c) => [c, courses[c]?.credits ?? null]).filter(([, v]) => v != null));
    if (new Set(Object.values(by)).size > 1) it.creditsBy = by;
    const inPlan = all.filter((c) => planCodes.has(c));
    if (inPlan.length === 1 && inPlan[0] !== it.code) it.prefer = inPlan[0];
  }
}
