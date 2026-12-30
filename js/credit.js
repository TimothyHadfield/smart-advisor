// Outside credit: AP, IB, CLEP and DSST scores -> the UVU classes they give. Pure: no DOM (js/app.js draws it;
// tests/credit.test.mjs). Tim picked (2026-10-22): the "AP/IB/CLEP/DSST calculator from UVU's own tables" and the
// "UVU-credit limits check". Sources and quotes: docs/outside-credit-evidence.md.
//
// Saved: settings.credit = [{ id: 'AP Biology', s: 3 }] (s = the lowest score of the row picked, 0 = below them all).
// Never in done[]: what it gives is worked out from UVU's table each time and laid over the student's real classes
// (over()), so a class the audit has counts once, removing a score takes back exactly what it gave, and an old save
// without the setting is unchanged. A line UVU's page leaves unclear ("ask") counts for nothing.

import { areasFor, languageRow } from './gened.js';

export const MAX_ENTRIES = 60;
/** The saved list, cleaned: known shape, one row per exam (the newest). */
export function normEntries(v) {
  const out = new Map();
  for (const e of Array.isArray(v) ? v : []) {
    if (!e || typeof e.id !== 'string' || !e.id || e.id.length > 120 || !Number.isFinite(e.s)) continue;
    out.delete(e.id);
    out.set(e.id, { id: e.id, s: e.s });
  }
  return [...out.values()].slice(0, MAX_ENTRIES);
}
export const putEntry = (list, e) => normEntries([...normEntries(list), e]);
export const dropEntry = (list, id) => normEntries(list).filter((e) => e.id !== id);

// "SOC 1010G" and "SOC 1010" are the same class when asking "do they have it already?"
const bare = (c) => c.replace(/[A-Z]{1,2}$/, '');
const COURSE = /^[A-Z]{2,5} \d{4}[A-Z]{0,2}$/;
/** Every class in a taken list: the codes, and the ones picked for Gen Ed boxes. */
export function heldCodes(taken) {
  const out = new Set();
  for (const k of taken) { const c = typeof k === 'string' ? k.slice(k.indexOf('=') + 1) : ''; if (COURSE.test(c)) out.add(bare(c)); }
  return out;
}
export const ELECTIVE = /^credit:(\d+(?:\.\d+)?):(.+)$/; // a taken key that is only elective credit (js/planner.js outsideClasses)

/**
 * What the saved scores give. real = the student's real taken list (audit + added by hand).
 * inProgram(code) -> a class of the chosen programs; boxes = open-able Gen Ed boxes (planner placeholders that have
 * a class list); needsList(box, code) (A.A.S.) -> the class must be on the box's own list too.
 * cap = UVU's most prior-learning credits for this degree (null = no such limit known, 0 = none allowed).
 * -> { rows: [{ id, s, test, exam, low, high, url, read, credits, gives: [{ code, title, credits, how, why }] }],
 *      add: [keys], codes: [class codes added], hours: { code: credits }, credits }
 * how: 'class' | 'box' | 'elective' (counts as that) or 'have' | 'ask' | 'over' | 'none' (counts for nothing)
 */
export function evaluate({ entries, data, real = new Set(), inProgram = () => false, boxes = [], boxOk = () => true, cap = null, gi = null }) {
  const held = heldCodes(real), add = [], codes = [], hours = {}, rows = [];
  const filled = new Set([...real]);
  const byId = new Map((data?.exams || []).map((x) => [x.id, x]));
  let total = 0;
  // the degree's only class left that can be its Global/Intercultural one isn't filled by a score
  const giLast = (c) => !!gi?.some((u) => u.includes(c)) && !gi.some((u) => !u.includes(c) && !u.some((k) => codes.includes(k)));
  // "NO CREDIT AWARDED FOR CALCULUS AB SUBSCORE IF CALCULUS BC SCORE OF 3, 4 OR 5"
  const bc = entries.some((e) => e.id === 'AP Calculus BC' && e.s >= 3);
  for (const e of entries) {
    const x = byId.get(e.id);
    const row = { id: e.id, s: e.s, test: e.id.split(' ')[0], exam: x?.exam || e.id.replace(/^\S+ /, ''), gives: [], credits: 0 };
    rows.push(row);
    // a score in two rows: the clear one
    const hits = (x?.rows || []).filter((b) => b.low <= e.s && e.s <= b.high), r = hits.find((b) => b.gives.some((g) => !g.ask)) || hits[0];
    if (!x) { row.gives.push({ how: 'ask', why: 'Not in UVU’s table now' }); continue; }
    if (!r) { row.low = 0; continue; } // below UVU's lowest score (or not accepted): nothing
    Object.assign(row, { low: r.low, high: r.high, url: r.url, read: r.read });
    const noAB = bc && e.id === 'AP Calculus AB/AB Subscore';
    const dup = noAB || r.gives.some((g) => !g.elective && !g.ask && held.has(bare(g.code)));
    const out = r.gives.map((g) => {
      const o = { code: g.code, title: g.title, credits: g.credits, ge: g.ge };
      if (g.ask) return { ...o, how: 'ask', why: g.ask };
      if (noAB) return { ...o, how: 'none', why: 'Calculus BC already gives credit' };
      if (g.elective) return dup || held.has(bare(g.code)) && real.has(g.code) ? { ...o, how: 'have' } : { ...o, how: 'elective', key: `credit:${g.credits}:${e.id}/${g.code}` };
      if (held.has(bare(g.code))) return { ...o, how: 'have' };
      if (giLast(g.code)) return { ...o, how: 'ask', why: 'Doesn’t fill Global/Intercultural' };
      const box = inProgram(g.code) || !g.ge ? null : boxes.find((b) => !filled.has(b.id) && !/global|intercultural/i.test(b.label) && areasFor(b.label).includes(g.ge) && (languageRow(b) !== '2020' || /\b2020G?$/.test(g.code)) && boxOk(b, g.code));
      if (box) { filled.add(box.id); return { ...o, how: 'box', box: box.id, label: box.label }; }
      return { ...o, how: inProgram(g.code) ? 'class' : 'elective', key: g.code };
    });
    const cr = out.filter((o) => ['class', 'box', 'elective'].includes(o.how)).reduce((a, o) => a + o.credits, 0);
    if (cap != null && cr && total + cr > cap) {
      for (const o of out) { if (o.box) filled.delete(o.box); if (['class', 'box', 'elective'].includes(o.how)) { o.how = 'over'; o.why = cap ? `Over UVU’s ${cap}-credit limit` : 'Can’t be used in this program'; } }
    } else {
      for (const o of out) {
        if (!['class', 'box', 'elective'].includes(o.how)) continue;
        if (o.how === 'box') add.push(o.box, `${o.box}=${o.code}`); else add.push(o.key);
        if (COURSE.test(o.code) && !String(o.key || '').startsWith('credit:')) { held.add(bare(o.code)); codes.push(o.code); hours[o.code] = o.credits; }
      }
      row.credits = cr;
      total += cr;
    }
    row.gives = out;
  }
  return { rows, add, codes, hours, credits: total };
}
/**
 * The classes that can be a degree's Global/Intercultural one (code ends in G): [[codes of one requirement]].
 * UVU's pages: an exam "Does not fill Global Intercultural graduation requirement". Degrees only (null otherwise).
 */
export function giUnits(model, lim) {
  if (!lim?.uvu) return null;
  const g = (c) => /\dG$/.test(c), out = [];
  for (const u of model.units) {
    if (u.kind === 'course' && u.codes.some(g)) out.push([...u.codes]);
    else if (u.kind === 'choice' && u.options.length && u.options.every((o) => o.codes.some(g))) out.push(u.options.flatMap((o) => [...o.codes, ...(o.alts || [])]));
  }
  return out;
}
/** The real list with the outside credit laid over it (the same list when there is none). */
export const over = (real, ev) => (ev?.add.length ? new Set([...real, ...ev.add]) : real);
/** A marked list without what outside credit put there: what may be saved as the student's own classes. */
export function without(set, real, ev) {
  const own = (ev?.add || []).filter((k) => !real.has(k));
  if (!own.length) return set;
  const out = new Set([...set].filter((k) => !own.includes(k)));
  // a Gen Ed box given a class by hand stays taken with that class
  for (const k of [...out]) if (k.includes('=')) out.add(k.slice(0, k.indexOf('=')));
  return out;
}

// ---------- UVU's limits (catalog "Graduation", Policy 522 and 525) ----------
/** p = the major's entry in programs/index.json -> { uvu, last, cap, quarter } or null (graduate programs, minors). */
export function limitsFor(p) {
  if (p?.level === 'graduate') return { grad: true, cap: 0 };
  if (!p || /minor/i.test(p.name || '')) return null;
  const d = String(p.degree || '').replace(/[.\s]/g, '').toUpperCase();
  if (/certificate of proficiency/i.test(p.name)) return { quarter: true, cap: 0 };
  if (/certificate of completion/i.test(p.name)) return { quarter: true, cap: 10 };
  if (/certificate|licensure|endorsement/i.test(p.name)) return { quarter: true, cap: null };
  if (/^(BAS|BAP)$/.test(d)) return { uvu: 21, cap: 50 };
  if (/^(BA|BS)$/.test(d)) return { uvu: 30, last: 10, cap: 50 };
  if (/^B/.test(d)) return { uvu: 30, cap: 50 };
  if (/^(AA|AS|AAS|APE|ASN|SAAS)$/.test(d)) return { uvu: 15, cap: 30 };
  return null;
}
/** The limits as short lines: [{ text, bad }]. total = the plan's credits, away = credits that aren't UVU's (these
 *  scores and the audit's transfer / AP / CE marks), exams = the scores' credits. */
export function limitLines(lim, { total = 0, away = 0, exams = 0 } = {}) {
  if (!lim || lim.grad) return [];
  const out = [], mine = Math.max(0, Math.round((total - away) * 10) / 10);
  if (lim.uvu) out.push({ text: `UVU credits: ${lim.uvu} needed${lim.last ? `, ${lim.last} in your last 45` : ''}. This plan: ${mine}`, bad: mine < lim.uvu });
  else if (lim.quarter) out.push({ text: `UVU credits: 25% of the certificate. This plan: ${mine} of ${total}`, bad: mine < Math.ceil(total / 4) });
  if (lim.cap === 0) out.push({ text: 'Exam credit can’t be used in a certificate of proficiency', bad: exams > 0 });
  else if (lim.cap) out.push({ text: `Prior learning (exams): ${exams} of ${lim.cap} credits at most`, bad: exams > lim.cap });
  return out;
}

/** "3–5", "4", "50+" */
export const scoreText = (r, test) => (r.low === r.high ? `${r.low}` : r.high >= { AP: 99, IB: 99, CLEP: 80, DSST: 500 }[test] ? `${r.low}+` : `${r.low}–${r.high}`);
/** One line for what a class line did: "MATH 1210", "Elective · 2 cr", "Ask UVU". */
export function giveText(g) {
  if (g.how === 'ask') return g.code ? `${g.code}: ask UVU` : 'Ask UVU';
  if (g.how === 'have') return `${g.code}: already counted`;
  if (g.how === 'over' || g.how === 'none') return `${g.code}: ${g.why}`;
  const name = g.key?.startsWith('credit:') ? '' : `${g.code} `;
  if (g.how === 'elective') return `${name}${name ? 'as an elective' : 'Elective'} · ${g.credits} cr`;
  return `${g.code}${g.how === 'box' ? ` (${g.label})` : ''} · ${g.credits} cr`;
}
