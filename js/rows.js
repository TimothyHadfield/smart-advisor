// Box ids that follow their requirement (no DOM; js/app.js, js/sync.js and Node tests).
//
// A Gen Ed box or elective list is saved by its row number in the program ("ph:16", "choice:43", a minor's "<minor id>/ph:3"),
// and the same requirement has another number in another catalog year, or after UVU adds a row. So the requirement each saved
// number stood for is saved next to it: settings.intro.rows = { [major]: { [box id]: "area|label|n" } } (n: the n-th row of
// that name). When the program is loaded, a box whose number now belongs to another requirement moves to its own row.
// A box whose requirement isn't in the program any more is kept under a number no program has (PARK): not counted, never
// deleted, and back in its place if the requirement comes back.
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const PARK = 9000;
const BOX = /^((?:[\w.-]+\/)?(?:ph|choice):\d+)(?=$|[#=/])/;
/** "ph:8", "ph:8#0", "ph:8=DANC 1010", "choice:3/CS 3380" -> the box id; a course code -> null */
export const boxOf = (key) => BOX.exec(String(key))?.[1] || null;
const progOf = (id) => id.replace(/(ph|choice):\d+$/, '');

/** The rows of a program (js/programs.js combinePrograms): { box id: "area|label|n" }. Ids as js/planner.js buildModel makes them. */
export function boxRows(program) {
  const out = {}, seen = {};
  (program?.requirements || []).forEach((r, i) => {
    if (r.type !== 'placeholder' && r.type !== 'choice') return;
    const id = r.id ?? `${r.type === 'choice' ? 'choice' : 'ph'}:${i}`;
    const text = `${norm(r.area).slice(0, 12).trim()}|${norm(r.label).slice(0, 80).trim()}`, k = progOf(id) + text;
    out[id] = `${text}|${(seen[k] = (seen[k] ?? -1) + 1)}`;
  });
  return out;
}

/** Saved labels without anything broken. */
export function normRows(v) {
  const out = {};
  for (const [prog, m] of Object.entries(isObj(v) ? v : {})) {
    const rows = Object.entries(isObj(m) ? m : {}).filter(([id, t]) => boxOf(id) === id && typeof t === 'string' && t.length < 120).slice(0, 300);
    if (rows.length) out[prog] = Object.fromEntries(rows);
  }
  return out;
}

// every place a box id is saved for one major, with f applied to it: { done, grades, settings } (only the parts that exist)
function rename(s, major, f) {
  const list = (v) => (Array.isArray(v) ? [...new Set(v.map(f))] : v);
  const keys = (o) => (isObj(o) ? Object.fromEntries(Object.entries(o).map(([k, v]) => [f(k), v])) : o);
  const of = (o, g) => (isObj(o) && o[major] !== undefined ? { ...o, [major]: g(o[major]) } : o);
  const set = { ...(s.settings || {}) };
  for (const k of ['src', 'hgrade', 'agrade', 'moves', 'tracks']) if (set[k]) set[k] = of(set[k], keys);
  if (set.hypo) set.hypo = of(set.hypo, (h) => (isObj(h) ? { ...h, add: list(h.add), del: list(h.del) } : h));
  if (set.locks) set.locks = of(set.locks, (l) => (isObj(l) ? Object.fromEntries(Object.entries(l).map(([t, ids]) => [t, list(ids)])) : l));
  if (isObj(set.intro)) set.intro = { ...set.intro, ...(set.intro.picks ? { picks: of(set.intro.picks, keys) } : {}), ...(set.intro.rows ? { rows: of(set.intro.rows, keys) } : {}) };
  return { done: of(s.done, list), grades: of(s.grades, keys), settings: set };
}
const renameBy = (map) => (k) => { const id = boxOf(k), to = id && map[id]; return to ? to + k.slice(id.length) : k; };
const labelsOf = (s, major) => normRows(s.settings?.intro?.rows)[major] || {};
/** The box ids in use for a major (taken, graded, tried, moved, locked, picked). */
export function usedBoxes(s, major) {
  const ids = new Set(), { rows, ...intro } = s.settings?.intro || {};
  rename({ ...s, settings: { ...(s.settings || {}), intro } }, major, (k) => { const id = boxOf(k); if (id) ids.add(id); return k; });
  return ids;
}

const words = (t) => new Set(t.split(' ').filter(Boolean));
function alike(a, b) { // the same requirement, reworded
  const A = words(a), B = words(b), both = [...A].filter((w) => B.has(w)).length;
  return both > 0 && both / (A.size + B.size - both) >= 0.6;
}
/**
 * labels { id: text } saved, rows { id: text } now -> { id: new id } for the ones that change.
 * exact: only rows with the same text count (rows is a list of some rows, not a whole program).
 */
export function movedBoxes(labels, rows, exact = false) {
  const at = {}, byLabel = {}, taken = new Set(), out = {}, left = [];
  for (const [id, t] of Object.entries(rows)) { at[progOf(id) + t] = id; (byLabel[progOf(id) + t.split('|')[1]] ??= []).push(id); }
  for (const [id, t] of Object.entries(labels)) {
    const to = at[progOf(id) + t];
    if (to && !taken.has(to)) { taken.add(to); out[id] = to; } else left.push(id);
  }
  for (const id of left) {
    const [area, label, n] = labels[id].split('|'), only = byLabel[progOf(id) + label];
    if (!exact && n === '0' && only?.length === 1 && !taken.has(only[0])) { out[id] = only[0]; taken.add(only[0]); continue; } // (its section was renamed)
    if (!rows[id]) continue; // no such row: it counts for nothing where it is
    const [a, l] = rows[id].split('|');
    if (!exact && !taken.has(id) && a === area && alike(l, label)) { taken.add(id); continue; }
    let k = +/\d+$/.exec(id)[0] % PARK + PARK;
    const free = (x) => !rows[x] && !labels[x] && !Object.values(out).includes(x);
    while (!free(id.replace(/\d+$/, k))) k++;
    out[id] = id.replace(/\d+$/, k);
  }
  for (const id of Object.keys(out)) if (out[id] === id) delete out[id];
  return out;
}

/** The program was loaded: put every box on its requirement's row (in place). rows = boxRows(program). -> did anything move */
export function followRows(state, major, rows) {
  const used = usedBoxes(state, major), all = labelsOf(state, major);
  const labels = Object.fromEntries(Object.entries(all).filter(([id]) => used.has(id)));
  const map = movedBoxes(labels, rows);
  const now = Object.fromEntries(Object.entries(labels).map(([id, t]) => [map[id] || id, rows[map[id] || id] || t]));
  if (JSON.stringify(now) === JSON.stringify(all)) return false;
  Object.assign(state, rename(state, major, renameBy(map)));
  state.settings.intro = { ...state.settings.intro, rows: { ...state.settings.intro.rows, [major]: now } };
  return Object.keys(map).length > 0;
}

/** Remember which requirement each box in use stands for (in place). -> was a label added */
export function stampRows(state, major, rows) {
  const used = usedBoxes(state, major), all = labelsOf(state, major), now = {};
  let added = false;
  for (const id of used) { if (all[id]) now[id] = all[id]; else if (rows[id]) { now[id] = rows[id]; added = true; } }
  if (added || Object.keys(all).length !== Object.keys(now).length) {
    state.settings ??= {};
    const intro = isObj(state.settings.intro) ? state.settings.intro : {};
    state.settings.intro = { ...intro, rows: { ...(isObj(intro.rows) ? intro.rows : {}), [major]: now } };
  }
  return added;
}

/** An account doc (js/sync.js) with its box numbers changed to the ones another copy uses for the same requirements. */
export function alignBoxes(doc, ref) {
  const theirs = normRows(ref?.settings?.intro?.rows);
  let s = null;
  for (const [major, labels] of Object.entries(normRows(doc?.settings?.intro?.rows))) {
    const map = theirs[major] ? movedBoxes(labels, theirs[major], true) : {};
    if (!Object.keys(map).length) continue;
    s ??= { done: { [doc.program]: doc.taken }, grades: { [doc.program]: doc.grades }, settings: doc.settings };
    s = rename(s, major, renameBy(map));
  }
  return s ? { ...doc, taken: s.done[doc.program], grades: s.grades[doc.program], settings: s.settings } : doc;
}
