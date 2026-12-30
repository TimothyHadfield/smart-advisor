// What a vague requirement row says ("Discipline Core" six times in Business Management AS): what to take, as far as
// the catalog's own list says it. Pure, no DOM. Used by js/app.js (chart box, plan row, Move, class sheet, Schedule)
// and scripts/build-short-titles.mjs. The first of these that fits a row's one line:
//   one class, or one left to take (Honors / Global versions of it are the same class)   "ASL 3510"
//   two or three classes                                        "MATH 1050 or 1090", "ACC 2110 or IM 2010"
//   UVU's American Institutions or Quantitative Literacy list   that name
//   classes of one to three subjects                            "STAT class", "Upper-div ENGL", "CS/IT elective"
//   most of one field                                           "Business class", "Science elective"
//   a hand name: picks{} in scripts/short-titles-hand.json, "<program id>|<catalog wording>"
//   any other list                                              "1 of 53 classes"
//   a box with no list                                          its catalog line, shortened ("Free elective")
// A name that already says something ("Math elective", "Humanities") stays.
import { fullText } from './groups.js';
import { optionDone } from './planner.js';

// ---------- does it fit ----------
// Helvetica widths per 1000 em, ASCII 32..126 (the font family of iPhone's San Francisco size class), times a safety
// factor, so the estimate errs wide; tests/short-titles.e2e.mjs measures the real boxes in WebKit.
const HELV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
// Helvetica-Bold, the same range (the requirement boxes' names are bold)
const HELV_B = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
  975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
  333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
  611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
export const BOX = { width: 85, fontPx: 12, lines: 2, safety: 1.05 };
export function textWidth(s, fontPx = BOX.fontPx, safety = BOX.safety, bold = false) {
  const t = bold ? HELV_B : HELV;
  let w = 0;
  for (const ch of s) { const c = ch.charCodeAt(0); w += c >= 32 && c <= 126 ? t[c - 32] : 600; }
  return (w / 1000) * fontPx * safety;
}
// greedy word wrap, like the browser: false when it needs more lines or a word alone is wider than a line
export function fitsBox(text, { width = BOX.width, fontPx = BOX.fontPx, lines = BOX.lines, safety = BOX.safety, bold = false } = {}) {
  const words = String(text).split(/\s+/).filter(Boolean);
  let n = 1, line = '';
  for (const w of words) {
    if (textWidth(w, fontPx, safety, bold) > width) return false;
    const next = line ? `${line} ${w}` : w;
    if (textWidth(next, fontPx, safety, bold) <= width) line = next;
    else { n++; line = w; }
  }
  return n <= lines;
}
// a requirement's label shows in a placeholder box (.box.ph b: bold 12.5px, 2 lines, the narrowest box) and as one
// plan-list row (12px, one line, PLAN.width px of text at the narrowest plan column measured)
export const PLAN = { width: 150, fontPx: 12 };
export const fitsReq = (s) => !!s && fitsBox(s, { fontPx: 12.5, bold: true }) && textWidth(s, PLAN.fontPx) <= PLAN.width;

// ---------- vague names ----------
// only the catalog's section names and its "pick from the list" words
const WORDS = 'discipline|core|electives?|major|minor|program|degree|emphasis|area|approved|directed|certificate|senior|focus|domain|general|edu?ca(?:it|ti)on|courses?|classes|credits?|requirements?|tracks?|list|pick|from|suggested|one|of|choose|or|options?|related|required|department|pre-approved|academic|concentration|foundation|additional|other|complete|the|following|\\d+';
const VAGUE = new RegExp(`^(?:(?:${WORDS})(?:\\s+|$))+$`, 'i');
export const isVague = (s) => !s || VAGUE.test(String(s).replace(/[().:/]/g, ' ').replace(/\s+/g, ' ').trim());

const AMERICAN = new Set(['HIST 1700', 'HIST 1740', 'HIST 2700', 'HIST 2710', 'POLS 1000', 'POLS 1100']);
const FIELDS = [
  ['Business', 'ACC BMED ECON ENTR FIN HM HR IM LEGL MGMT MKTG'],
  ['Computing', 'CS CYBR DGM DWDD INFO IT SE'],
  ['Digital Media', 'CINE DAGV DAPR DCPR DGM DWDD'],
  ['Arts', 'ART ARTH DANC MUSC THEA'],
  ['Life science', 'BIOL BOT BTEC MICR ZOOL'],
  ['Science', 'ASTR BIOL BOT BTEC CHEM ENVT GEO GEOG METO MICR PHYS ZOOL'],
  ['Math or science', 'ASTR BIOL CHEM MATH METO PHYS STAT'],
  ['Health', 'DENT ESMG EXSC HLSC HLTH NURS NUTR RESP'],
  ['Engineering', 'CIVE ECE EGDT ENGR ME MECH'],
  ['Social science', 'AIST ANTH CJ COMM ECON FAMS GEOG HIST POLS PSY SOC SW'],
].map(([name, s]) => [name, new Set(s.split(' '))]);

const subjOf = (c) => c.split(' ')[0];
const numOf = (c) => +(/\d{3,4}/.exec(c)?.[0] || 0);
const uniq = (l) => [...new Set(l)];
const LAB = /\blab(?:oratory)?\b/i;
const isLab = (c, courses) => LAB.test(courses[c]?.title || '') || /\dL$/.test(c);
// "HUM 1010G" and "HUM 1010H" are HUM 1010
const plainCode = (c) => c.replace(/(\d{4})[GH]$/, '$1');

// the options as lists of class codes: labs that go with their lecture and Honors / Global versions left out
export function mainChoices(options, courses = {}) {
  const seen = new Map();
  for (const o of options || []) {
    const codes = o.codes?.length ? o.codes : [o.label];
    const main = codes.filter((c, i) => i === 0 || !isLab(c, courses));
    const key = main.map(plainCode).join('+');
    if (!seen.has(key) || main.join('+') === key) seen.set(key, main); // (the plain version when the list has it)
  }
  return [...seen.values()];
}
// all the list's classes together are fewer credits than it asks for (none of them can be taken again)
function short(u, courses) {
  const codes = uniq(u.options.flatMap((o) => o.codes || []));
  if (!codes.length || codes.some((c) => /\dR/.test(c) || !courses[c]?.credits) || u.options.some((o) => o.repeat > 1)) return false;
  return codes.reduce((a, c) => a + courses[c].credits, 0) < u.credits;
}
// the classes a row may be filled with. itemId: a plan row's, for a list with tracks: "#s2.0" is the third pick list
// of the track, "#0" what the track leaves open. null: a box for all the tracks, or a list that isn't the whole choice
// (Software Engineering BS: 15 credits from CS 2550 "or any CS course numbered 3000 or higher", a note of the page)
// item: the plan row, which knows what is still open (js/planner.js: not a class of the list with a row of its own, and
// only the ones a later class accepts, openFor)
export function rowOptions(u, itemId = '', track = null, courses = {}, item = null) {
  const open = item?.open, still = (l) => (l && open ? l.filter((o) => open.includes(o.id)) : l);
  if (item?.openFor && u?.kind === 'choice') return still(u.options);
  return still(listOptions(u, itemId, track, courses));
}
function listOptions(u, itemId, track, courses) {
  if (u?.kind !== 'choice' || !u.options?.length) return null;
  if (!(u.tracks?.length > 1)) return short(u, courses) ? null : u.options;
  const s = /#s(\d+)\.\d+$/.exec(itemId || '');
  if (s) { const sb = u.subs?.[+s[1]]; return sb ? u.options.filter((o) => o.sub === +s[1] && o.section === sb.section) : null; }
  if (!/#\d+$/.test(itemId || '')) return null;
  const open = u.options.filter((o) => !u.tracks.includes(o.section) || (track && o.section === track && o.recommended));
  return open.length ? open : null;
}
// the one option a list comes down to (nothing else to pick, or one left to take), or null
export function onlyChoice(options, done = null, courses = {}) {
  if (!options?.length) return null;
  const left = done?.size ? options.filter((o) => !optionDone(o, done)) : options;
  if (!left.length || mainChoices(left, courses).length !== 1) return null;
  const main = mainChoices(left, courses)[0].join('+');
  return left.find((o) => mainChoices([o], courses)[0].join('+') === main) || left[0];
}

const say = (codes) => [codes[0], ...codes.slice(1).map((c) => (subjOf(c) === subjOf(codes[0]) ? c.split(' ')[1] : c))].join('+');
// a list's name by its classes; elective: the catalog calls it one
export function listName(options, { courses = {}, elective = false, gened = false } = {}) {
  const list = mainChoices(options, courses);
  if (!list.length) return null;
  const codes = uniq(list.flat()), subj = uniq(codes.map(subjOf));
  const first = (...tries) => tries.find((t) => t && fitsReq(t)) || null;
  if (list.length === 1) return first(say(list[0]), list[0][0]);
  if (list.length <= 3) {
    const [a, ...rest] = list.slice().sort((x, y) => x.length - y.length);
    const next = rest.map((l, i) => (subjOf(l[0]) === subjOf((rest[i - 1] || a)[0]) ? say(l).replace(/^\S+ /, '') : say(l)));
    const t = first(`${[say(a), ...next.slice(0, -1)].join(', ')} or ${next.at(-1)}`, [say(a), ...next].join(' / '));
    if (t) return t;
  }
  if (codes.length >= 4 && codes.every((c) => AMERICAN.has(plainCode(c)))) return 'American Institutions';
  if (subj.every((s) => /^(?:MAT|MATH|STAT)$/.test(s)) && codes.every((c) => numOf(c) < 2100) && (gened || (subj.includes('MAT') && list.length >= 5))) return 'Quantitative Literacy';
  const noun = elective ? 'elective' : 'class';
  const upper = codes.every((c) => numOf(c) >= 3000 && numOf(c) < 5000);
  const lab = !elective && options.filter((o) => (o.codes || []).slice(1).some((c) => isLab(c, courses))).length > options.length / 2;
  const named = (who) => [upper && `Upper-div ${who}`, lab && `${who} + lab`, `${who} ${noun}`];
  if (subj.length <= 3) { const t = first(...named(subj.join('/')), subj.length === 3 && `${subj[0]}, ${subj[1]} or ${subj[2]}`); if (t) return t; }
  for (const [name, set] of FIELDS) if (codes.filter((c) => set.has(subjOf(c))).length >= codes.length * 0.8) { const t = first(...named(name)); if (t) return t; }
  return `1 of ${list.length} classes`;
}

// u: the requirement; ctx: label (the row's catalog wording), base (the name it has now, js/shortnames.js reqName), src
// (its catalog line), prog (program id), itemId, track, done (the classes taken), courses, data (short-titles.json)
export function pickName(u, { label = u?.label, base = '', src = '', prog = '', itemId = '', track = null, done = null, courses = {}, data = null, item = null } = {}) {
  if (!u) return base;
  const options = rowOptions(u, itemId, track, courses, item);
  const only = onlyChoice(options, done, courses);
  if (only) return listName([only], { courses }) || base;
  // (only some of the list will do for a later class: the row says which, "MATH 1050 or 1055")
  if (item?.openFor && options?.length && mainChoices(options, courses).length <= 3) { const t = listName(options, { courses }); if (/\d{4}/.test(t)) return t; }
  if (!isVague(base)) return base;
  // (after the list's own name: one catalog wording, "Choose 3 credits", may head two lists of a program)
  const hand = data?.picks?.[`${prog}|${label}`] ?? data?.picks?.[`${prog}|${u.label}`];
  const named = options?.length ? listName(options, { courses, elective: /\belectives?\b/i.test(`${base} ${label} ${u.area || ''} ${String(src).split('›').pop()}`), gened: /general\s+ed/i.test(u.area || '') }) : null;
  if (hand && (!named || named.startsWith('1 of '))) return hand;
  if (named) return named;
  if (u.kind !== 'placeholder') return base;
  const s = data?.labels?.[fullText({ label, src })];
  return s && !isVague(s) ? s : base;
}
