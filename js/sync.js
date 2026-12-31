// Account sync, the pure parts (no Firebase here, so Node tests can run them).
//
// Local state (js/app.js, localStorage 'smart-advisor:v1'):
//   { settings: {max, summers, start, grades}, done: {[program]: [keys]}, grades: {[program]: {key: grade}},
//     audit: {[program]: {catalogYear}}, plan: {programs: [major, minor...], catalogYear} }
// One Firestore doc per student, users/{uid}:
//   { taken: [keys], grades: {key: grade}, settings: {...}, program, programs, catalogYear, updatedAt }
// program = the major (programs[0]); taken/grades are kept under it locally. Older docs have no programs.
import { normEntries } from './credit.js';
import { normPicks } from './gened.js';
import { alignBoxes, normRows } from './rows.js';

// sched = schedule builder: { prefs, terms: {[term code]: {add, drop, pin, crns}} } (js/app.js)
// hypo = flowchart taps {[program]: {add, del}}, src = where actual classes came from {[program]: {key: 'audit'|'added'}}
// (js/classes.js) · when = {[class code]: "Fall 2025"}, the semester each audit class was taken (hover label)
// moves / locks = the plan's moved classes {[program]: {item id: term}} and locked semesters {[program]: {term: [item ids]}}
// credit = AP / IB / CLEP / DSST scores [{id, s}] (js/credit.js); what they give is never saved
// name = the student's own display name (Profile), labels = flowchart box labels 'code' | 'title' | 'both' (labelsHand: picked by hand)
// intro = what the student said on Home: { who, maybe: [majors being compared], school, codes, math: { code, start } } (js/start.js),
// plus picks {[program]: {plan item id: class}}, the classes chosen for plan rows still ahead (js/gened.js plannedPicks),
// and rows {[program]: {box id: requirement}}, what each saved box number stands for (js/rows.js)
// firestore.rules allows 20 keys: this list is full, so a new setting goes inside one of these
export const SETTINGS = ['max', 'summers', 'start', 'grades', 'sched', 'lastTerm', 'tracks', 'hypo', 'src', 'when', 'semColors', 'name', 'labels', 'labelsHand', 'hgrade', 'agrade', 'moves', 'locks', 'credit', 'intro'];
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const strList = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
const strMap = (v) => (isObj(v) ? Object.fromEntries(Object.entries(v).filter(([, g]) => typeof g === 'string')) : {});
function cleanSettings(s) {
  const out = {};
  if (isObj(s)) for (const k of SETTINGS) if (s[k] !== undefined) out[k] = s[k];
  return out;
}

/** The doc for one program, from local state (no updatedAt; the caller adds a server time). */
export function toDoc(state, program) {
  return {
    taken: [...(state.done?.[program] || [])],
    grades: { ...(state.grades?.[program] || {}) },
    settings: { max: 16, summers: false, start: null, grades: true, ...cleanSettings(state.settings) },
    program,
    programs: strList(state.plan?.programs).length ? strList(state.plan.programs) : [program],
    catalogYear: state.plan?.catalogYear ?? state.audit?.[program]?.catalogYear ?? null,
  };
}

/** Put an account doc into local state (in place). Missing settings / catalog year keep what's here. */
export function applyDoc(state, doc, program) {
  state.done ??= {};
  state.grades ??= {};
  // the doc's major decides where its classes go (another device may have picked a different one)
  const list = strList(doc?.programs).length ? strList(doc.programs) : typeof doc?.program === 'string' && doc.program ? [doc.program] : null;
  if (list) program = list[0];
  state.plan = { programs: list || strList(state.plan?.programs), catalogYear: state.plan?.catalogYear ?? null };
  if (!state.plan.programs.length) state.plan.programs = [program];
  if (doc?.catalogYear) state.plan.catalogYear = doc.catalogYear;
  state.done[program] = strList(doc?.taken);
  state.grades[program] = strMap(doc?.grades);
  state.settings = { max: 16, summers: false, start: null, grades: true, ...cleanSettings(state.settings), ...cleanSettings(doc?.settings) };
  // state.audit says that an audit was read (js/app.js hasAudit), here or on the device this comes from
  if (doc?.catalogYear && (state.audit?.[program] || Object.values(state.settings.src?.[program] || {}).includes('audit'))) {
    state.audit ??= {};
    state.audit[program] = { ...(state.audit[program] || {}), catalogYear: doc.catalogYear };
  }
  return state;
}

/**
 * First sign-in on a device that has guest data: keep both.
 * taken = union (another major's: only its course codes) · grades = whichever has one (both: the account's) · settings = the
 * account's if it has any, else this device's; what the student made for a plan (JOIN: schedule, moves, locks, ...) = both,
 * key by key (both: the account's) · scores (settings.credit) = both lists, one row per exam (both: the account's)
 * · catalog year / program = the account's, else this device's.
 */
const JOIN = ['sched', 'tracks', 'hypo', 'src', 'when', 'hgrade', 'agrade', 'moves', 'locks'];
export function mergeDocs(local, remote) {
  const { updatedAt, ...own } = local || {};
  if (!remote) return own;
  const l = alignBoxes(own, remote);
  const here = !remote.program || remote.program === l.program ? () => true : isCourse;
  const taken = mergeList(undefined, strList(l.taken).filter(here), remote.taken, 'remote');
  const lg = strMap(l.grades), rg = strMap(remote.grades);
  const grades = {};
  for (const k of new Set([...Object.keys(lg).filter(here), ...Object.keys(rg)])) grades[k] = rg[k] || lg[k] || '';
  const rs = cleanSettings(remote.settings);
  for (const k of Object.keys(rs).length ? JOIN : []) if (isObj(l.settings?.[k]) && isObj(rs[k])) rs[k] = mergeSetting(k, undefined, l.settings[k], rs[k], 'remote');
  if (Array.isArray(l.settings?.credit)) {
    const acct = normEntries(rs.credit), have = new Set(acct.map((e) => e.id));
    rs.credit = normEntries([...acct, ...normEntries(l.settings.credit).filter((e) => !have.has(e.id))]);
  }
  // classes chosen for plan rows (intro.picks): both, the account's for the same row
  const lp = normPicks(l.settings?.intro?.picks);
  if (isObj(rs.intro) && Object.keys(lp).length) {
    const rp = normPicks(rs.intro.picks), picks = { ...rp };
    for (const [k, m] of Object.entries(lp)) picks[k] = { ...m, ...(rp[k] || {}) };
    rs.intro = { ...rs.intro, picks };
  }
  // and which requirement each saved box number stands for (js/rows.js)
  const lr = normRows(l.settings?.intro?.rows);
  if (isObj(rs.intro) && Object.keys(lr).length) rs.intro = { ...rs.intro, rows: merge3(undefined, lr, normRows(rs.intro.rows), 'remote') };
  return {
    taken,
    grades,
    settings: Object.keys(rs).length ? { ...(l.settings || {}), ...rs } : { ...(l.settings || {}) },
    program: remote.program || l.program,
    programs: strList(remote.programs).length ? strList(remote.programs)
      : remote.program && strList(l.programs)[0] !== remote.program ? [remote.program] : strList(l.programs),
    catalogYear: remote.catalogYear || l.catalogYear || null,
  };
}

// ---------- edits made on two devices ----------
// Three copies: base = what both last agreed on, l = this device's, r = the account's. What only one side changed is
// taken from that side, key by key; when both changed the same thing, `win` ('local' | 'remote') decides. Something one
// side removed and the other changed is kept.
const same = (a, b) => sameDoc(a, b);
// a list as a map, so it merges like one: "MATH 1210" -> itself, a box's class "ph:8=DANC 1010" -> one entry per box
const PICK = /^((?:[\w-]+\/)?(?:ph|choice):\d+)=/;
const asMap = (list) => Object.fromEntries(strList(list).map((k) => [PICK.exec(k)?.[0] || k, k]));
function mergeList(b, l, r, win) {
  const B = asMap(b), L = asMap(l), R = asMap(r), out = new Set();
  for (const k of new Set([...Object.keys(R), ...Object.keys(L)])) { const v = merge3(B[k], L[k], R[k], win); if (v != null) out.add(v); }
  for (const k of out) { const box = PICK.exec(k)?.[1]; if (box) out.add(box); } // (a box's class never without the box)
  return [...out];
}
const isStrs = (v) => v == null || (Array.isArray(v) && v.every((x) => typeof x === 'string'));
// one choice, not a set of them: the schedule built (its sections fit together), the student's own schedule, the math answer
const WHOLE = new Set(['crns', 'mine', 'math']);
function merge3(b, l, r, win, key = '') {
  if (same(l, r)) return l;
  if (b !== undefined && same(l, b)) return r;
  if (b !== undefined && same(r, b)) return l;
  if (l === undefined) return r;
  if (r === undefined) return l;
  if (!WHOLE.has(key)) {
    if (isObj(l) && isObj(r)) {
      const B = isObj(b) ? b : {}, out = {};
      for (const k of new Set([...Object.keys(r), ...Object.keys(l)])) { const v = merge3(B[k], l[k], r[k], win, k); if (v !== undefined) out[k] = v; }
      return out;
    }
    if (Array.isArray(l) && Array.isArray(r) && isStrs(b) && isStrs(l) && isStrs(r)) return mergeList(b, l, r, win);
  }
  return win === 'remote' ? r : l;
}
// locked semesters {[program]: {term: [item ids]}}: merged by class, so none ends up locked in two semesters
const byItem = (l) => Object.fromEntries(Object.entries(isObj(l) ? l : {}).flatMap(([t, ids]) => strList(ids).map((id) => [id, t])));
function mergeLocks(b, l, r, win) {
  const out = {};
  for (const p of new Set([...Object.keys(r), ...Object.keys(l)])) {
    out[p] = {};
    for (const [id, t] of Object.entries(merge3(b?.[p] && byItem(b[p]), byItem(l[p]), byItem(r[p]), win))) (out[p][t] ??= []).push(id);
  }
  return out;
}
const mergeSetting = (k, b, l, r, win) => (k === 'locks' && isObj(l) && isObj(r) && !same(l, r) ? mergeLocks(isObj(b) ? b : null, l, r, win) : merge3(b, l, r, win, k));
function mergeSettings(b, l, r, win) {
  const B = cleanSettings(b), L = cleanSettings(l), R = cleanSettings(r), out = {};
  for (const k of SETTINGS) {
    // (a build that doesn't know a setting saves the account without it: missing is not "removed")
    if (!(k in L) && !(k in R)) continue;
    if (!(k in R) || !(k in L)) { out[k] = k in L ? L[k] : R[k]; continue; }
    if (k === 'credit') {
      const by = (v) => Object.fromEntries(normEntries(v).map((e) => [e.id, e]));
      out[k] = normEntries(Object.values(merge3(by(B[k]), by(L[k]), by(R[k]), win)));
    } else out[k] = mergeSetting(k, B[k], L[k], R[k], win);
  }
  return out;
}
const isCourse = (k) => !/^(ph|choice):|\//.test(k); // (a box id means nothing in another major)
/** base (null: not known), this device's doc and the account's -> one doc with both sides' changes. */
export function mergeEdits(base, local, remote, win = 'local') {
  const r = { ...remote, program: remote.program || local.program }; // (the oldest docs name none)
  // (the box numbers of the account's copy: another device may have a catalog where the same rows have other numbers)
  const b = alignBoxes(base || {}, r), l = alignBoxes(local, r);
  const program = merge3(b.program, l.program, r.program, win);
  const mine = l.program === program, theirs = r.program === program;
  let taken, grades;
  if (mine && theirs) {
    taken = mergeList(b.taken, l.taken, r.taken, win);
    grades = merge3(strMap(b.grades), strMap(l.grades), strMap(r.grades), win);
  } else {
    // two majors: the chosen one's list, and what the other side did to its course codes since
    const w = mine ? l : r, o = mine ? r : l, had = new Set(strList(b.taken)), have = strList(o.taken);
    const gone = o.program === b.program ? new Set([...had].filter((k) => isCourse(k) && !have.includes(k))) : new Set();
    taken = [...new Set([...strList(w.taken).filter((k) => !gone.has(k)), ...have.filter((k) => isCourse(k) && !had.has(k))])];
    grades = { ...strMap(w.grades) };
    const bg = strMap(b.grades);
    for (const [k, g] of Object.entries(strMap(o.grades))) if (isCourse(k) && g !== bg[k] && (!grades[k] || grades[k] === bg[k])) grades[k] = g;
  }
  const rest = (d) => strList(d.programs).slice(1);
  const others = base || (mine && theirs) ? mergeList(rest(b), rest(l), rest(r), win) : rest(mine ? l : r);
  return {
    taken,
    grades,
    settings: mergeSettings(b.settings, l.settings, r.settings, win),
    program,
    programs: [program, ...others.filter((x) => x !== program)].slice(0, 6), // (firestore.rules takes 6)
    catalogYear: l.catalogYear && r.catalogYear ? merge3(b.catalogYear ?? undefined, l.catalogYear, r.catalogYear, win) : l.catalogYear || r.catalogYear || null,
  };
}

// ---------- which writes an account copy already has in it ----------
// updatedAt = { at: server time, ids: [the last writes it was built on, newest last] }. '?' = there were earlier ones it
// can't name (an older build writes a plain time and forgets the list).
const KEEP = 30;
const UNKNOWN = '?';
export const idsOf = (remote) => (Array.isArray(remote?.updatedAt?.ids) ? remote.updatedAt.ids : remote ? [UNKNOWN] : []);
export const addId = (ids, id) => (ids.length < KEEP ? [...ids, id] : [UNKNOWN, ...ids.slice(-(KEEP - 2)), id]);

/**
 * The account's copy arrived: what this device should hold, and whether the account needs it sent.
 *   owner = { uid, dirty, base: the last account copy this device had, sent: [{ id, doc }] writes not confirmed yet }
 *     (an older build keeps only uid and dirty)
 * -> { doc: to put on this device (null: nothing changes here), owner, push }
 */
export function reconcile({ owner, uid, local, remote }) {
  const mode = decide(owner, uid);
  if (!remote) return { doc: null, owner: { ...(mode === 'merge' ? {} : owner), uid, dirty: true }, push: true };
  const { updatedAt, ...acct } = remote;
  let doc = acct, sent = [];
  if (mode === 'merge') doc = mergeDocs(local, remote);
  else if (mode === 'push') {
    const all = Array.isArray(owner.sent) ? owner.sent : [], ids = idsOf(remote);
    let i = all.findLastIndex((s) => ids.includes(s.id));
    if (i < 0) i = all.findLastIndex((s) => same(s.doc, acct));
    // a write that may or may not be in there: where both changed the same thing and this device did nothing since, the
    // account's is the later one
    const unsure = i < 0 && all.length > 0 && ids.includes(UNKNOWN) && same(local, all.at(-1).doc);
    const base = i >= 0 ? all[i].doc : owner.base;
    doc = mergeEdits(base || null, local, acct, unsure || !base ? 'remote' : 'local');
    sent = all.slice(i + 1);
  }
  const push = !same(doc, acct);
  return { doc: same(doc, local) ? null : doc, owner: { uid, dirty: push, base: acct, ...(push && sent.length ? { sent } : {}) }, push };
}

/**
 * A signed-in session starts on this device. owner = {uid, dirty} saved with the local copy (or null).
 *   'merge' : the local data is a guest's (or someone else's) -> merge it into the account
 *   'pull'  : the local data is this account's cached copy -> the account wins
 *   'push'  : this account's copy has edits the server hasn't confirmed -> merge them into it (reconcile)
 */
export function decide(owner, uid) {
  if (!owner || owner.uid !== uid) return 'merge';
  return owner.dirty ? 'push' : 'pull';
}

/** Same content (ignores updatedAt and key order). */
export function sameDoc(a, b) {
  const canon = (v) => (Array.isArray(v) ? v.map(canon) : isObj(v)
    ? Object.fromEntries(Object.keys(v).filter((k) => k !== 'updatedAt').sort().map((k) => [k, canon(v[k])])) : v ?? null);
  return JSON.stringify(canon(a)) === JSON.stringify(canon(b));
}
