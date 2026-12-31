// Starting out (pure: js/startui.js + Node tests). Tim, 2026-12-14: "if you're new you could say like "I'm a ___
// (transfer student, high schooler, current student, etc.)", and you can say "I know my major" and whatnot and it
// will have specific things for you like which credits will transfer, which AP or CE classes to take or regular
// classes to pay attention to, you can maybe pick a variety of different potential majors you're interested in if
// you're not sure".
import { transferOf } from './incoming.js';
import { unlocksOf } from './clsinfo.js';
import { normPicks } from './gened.js';
import { normRows } from './rows.js';

// who: key -> [button on Home, tab in the sheet, what Home offers once a major is picked]
export const WHO = {
  hs: ['High schooler', 'High school', 'AP and CE classes that count'],
  new: ['New student', 'New', 'Classes to watch first'],
  transfer: ['Transfer student', 'Transfer', 'See what transfers'],
  current: ['Current student', 'Current', 'Upload your audit'],
};
export const MAX_MAYBE = 5; // majors compared at once

// settings.intro = { who, maybe: [program ids], school, codes, math } (math = { code, start }: does the student start in
// that math class? only when they said so, js/planner.js needsEarlierMath) (one synced key: firestore.rules allows 20 settings)
// picks = the classes chosen for plan rows still ahead (js/gened.js plannedPicks), only when there are any
export function normIntro(v) {
  const o = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const picks = normPicks(o.picks), rows = normRows(o.rows); // (rows: what each saved box number stands for)
  return {
    who: WHO[o.who] ? o.who : null,
    maybe: [...new Set((Array.isArray(o.maybe) ? o.maybe : []).filter((x) => typeof x === 'string'))].slice(0, MAX_MAYBE),
    school: typeof o.school === 'string' ? o.school : '',
    codes: typeof o.codes === 'string' ? o.codes.slice(0, 2000) : '',
    ...(typeof o.math?.code === 'string' && typeof o.math.start === 'boolean' ? { math: { code: o.math.code, start: o.math.start } } : {}),
    ...(Object.keys(picks).length ? { picks } : {}),
    ...(Object.keys(rows).length ? { rows } : {}),
  };
}

// ---------- Not sure: several majors side by side ----------
const lvl = (c) => +(/(\d)\d{3}/.exec(c)?.[1] || 9);
const single = (o) => !o.recommended && o.codes.length === 1;
/**
 * Classes that count in more than one of these majors, the ones in the most majors first (then lower level first).
 * majors = [{ id, model }] -> [{ code, title, credits, need: [ids that require it], pick: [ids where it is one of a list] }]
 * A class only "needed first" for another class isn't listed: it wouldn't count in that major by itself.
 */
export function sharedClasses(majors) {
  const rows = new Map();
  const put = (code, title, credits, id, how) => {
    const r = rows.get(code) || { code, title, credits, need: [], pick: [] };
    if (!r.need.includes(id) && !r.pick.includes(id)) r[how].push(id);
    rows.set(code, r);
  };
  for (const { id, model } of majors) {
    for (const u of model.units) if (u.kind === 'course' && !u.outside) put(u.codes[0], u.title, u.credits, id, 'need');
    for (const u of model.units) if (u.kind === 'choice') for (const o of u.options) if (single(o)) put(o.codes[0], o.title, o.credits, id, 'pick');
  }
  const n = (r) => r.need.length + r.pick.length;
  return [...rows.values()].filter((r) => n(r) > 1)
    .sort((a, b) => n(b) - n(a) || b.need.length - a.need.length || lvl(a.code) - lvl(b.code) || a.code.localeCompare(b.code, 'en', { numeric: true }));
}

// ---------- New student: the early classes that matter most ----------
/**
 * The first year's classes other classes wait for. plan = makePlan's result, courses = the program's course data.
 * -> [{ code, title, term, opens: how many later classes of the program need it, directly or down the line }]
 */
export function watchFirst(plan, courses, { semesters = 2, min = 2, max = 6 } = {}) {
  const direct = new Map(), next = (c) => { if (!direct.has(c)) direct.set(c, unlocksOf(c, courses)); return direct.get(c); };
  const planned = new Set((plan?.semesters || []).flatMap((s) => s.items.map((i) => i.code)).filter(Boolean));
  const opens = (code) => {
    const seen = new Set([code]), todo = [code];
    while (todo.length) for (const k of next(todo.pop())) if (planned.has(k) && !seen.has(k)) { seen.add(k); todo.push(k); }
    return seen.size - 1;
  };
  return (plan?.semesters || []).slice(0, semesters).flatMap((s) => s.items.filter((i) => i.code).map((i) => ({ code: i.code, title: i.title || '', term: s.term, opens: opens(i.code) })))
    .filter((x) => x.opens >= min).sort((a, b) => b.opens - a.opens).slice(0, max);
}

// ---------- Transfer: typed or pasted classes ----------
// a class in free text ("MATH 1050 College Algebra A", "C S 142, ENGL-1010"); a word before the subject can come along
const CLASS = /[A-Za-z][A-Za-z&]*(?:[ ][A-Za-z&]+){0,2}[\s-]*\d{3,4}[A-Za-z]{0,2}\b/g;
/** text + one school's file -> [{ typed, ...transferOf }], in order, each class once */
export function transferRows(text, data) {
  const out = [], seen = new Set();
  for (const m of String(text || '').match(CLASS) || []) {
    if (/^(?:fall|spring|summer|winter|autumn)[\s-]*\d{4}$/i.test(m)) continue; // "Fall 2024" in a pasted transcript
    const raw = m.replace(/[\s-]+/g, ' ').trim(), w = raw.split(' ');
    // "Fall MATH 1050": drop words from the front until UVU's guide knows it
    const tries = w.length > 2 || !/\d/.test(w[0]) ? w.slice(0, -1).map((_, i) => w.slice(i).join(' ')) : [raw];
    let hit = null;
    for (const t of tries.length ? tries : [raw]) { const r = transferOf(t, data); if (r.found) { hit = r; break; } }
    const typed = (hit?.code || (tries.at(-1) || raw)).toUpperCase();
    if (seen.has(typed)) continue;
    seen.add(typed);
    out.push({ typed, ...(hit || transferOf(typed, data)) });
  }
  return out;
}
/** the UVU classes a transfer row surely gives (nothing the guide leaves open, no plain electives) */
export const sureCodes = (row) => row.gives.filter((g) => g.how === 'all' && !g.elective).flatMap((g) => g.codes.filter((c) => !/ \d900$/.test(c)));

// which AP exam gives a UVU class, with the lowest score that does: Map(code -> { exam, low })
export function apCodes(exams) {
  const out = new Map();
  for (const x of exams?.exams || []) if (x.test === 'AP') for (const r of x.rows) for (const g of r.gives) {
    if (g.code && !g.ask && !(out.get(g.code)?.low <= r.low)) out.set(g.code, { exam: x.exam, low: r.low });
  }
  return out;
}
