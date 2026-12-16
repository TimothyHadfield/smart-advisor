// The checks an unattended program refresh (scripts/refresh-programs.mjs, .github/workflows/refresh-programs.yml)
// must pass before anything reaches the site. Pure functions: tests/refresh-guard.test.mjs.

/** Does robots.txt let a robot read `path`? The rules for "User-agent: *"; the longest matching rule wins,
 *  Allow beats Disallow on a tie, no matching rule = allowed. */
export function robotsAllows(txt, path) {
  let mine = false, lastWasAgent = false;
  const rules = [];
  for (const raw of String(txt).split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase(), val = m[2].trim();
    if (key === 'user-agent') { mine = lastWasAgent ? mine || val === '*' : val === '*'; lastWasAgent = true; continue; }
    lastWasAgent = false;
    if (mine && (key === 'disallow' || key === 'allow') && val) rules.push({ allow: key === 'allow', path: val });
  }
  let best = null;
  for (const r of rules) {
    const re = new RegExp('^' + r.path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
    if (!re.test(path)) continue;
    if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
  }
  return best ? best.allow : true;
}

export const LIMITS = {
  programsGone: 5,     // programs the catalog no longer lists
  changedShare: 0.15,  // share of program files that may differ in one run
  coursesLost: 10,     // classes that had a catalog entry and now have none
  coursesDrop: 0.02,   // share of all class entries that may disappear
  sentencesDrop: 0.02, // share of the classes with a prerequisite or corequisite sentence that may lose it
};

/**
 * before / after: { year, programs: { id: 'ok' | 'warn' | 'failed' }, hashes: { id: hash of its file },
 *                   courses: { code: true (has an entry) | false }, derived: { file: hash },
 *                   sentences: how many classes have a prerequisite / corequisite sentence }
 * -> { ok, changed, reasons: [why nothing may be changed], lines: [what changed, for the note] }
 */
export function verdict(before, after, limits = LIMITS) {
  const reasons = [], lines = [];
  const ids0 = Object.keys(before.programs), ids1 = Object.keys(after.programs);
  if (before.year !== after.year) reasons.push(`UVU's catalog is now the ${after.year} edition (the site has ${before.year}). A new catalog year is set up by hand: the old year has to be kept as an archive first.`);
  if (!ids1.length) reasons.push('The catalog\'s program list came back empty.');
  const gone = ids0.filter((id) => !(id in after.programs));
  const added = ids1.filter((id) => !(id in before.programs));
  if (gone.length > limits.programsGone) reasons.push(`${gone.length} programs vanished from the catalog's list at once (${gone.slice(0, 8).join(', ')}${gone.length > 8 ? ', …' : ''}). More than ${limits.programsGone} looks like a broken read.`);
  const broke = ids1.filter((id) => after.programs[id] === 'failed' && before.programs[id] && before.programs[id] !== 'failed');
  if (broke.length) reasons.push(`${broke.length} program${broke.length === 1 ? '' : 's'} that read fine before could not be read (${broke.slice(0, 8).join(', ')}${broke.length > 8 ? ', …' : ''}).`);
  const changedIds = ids1.filter((id) => id in before.hashes && id in after.hashes && before.hashes[id] !== after.hashes[id]);
  if (changedIds.length > Math.max(5, ids0.length * limits.changedShare)) reasons.push(`${changedIds.length} of ${ids0.length} programs changed in one run. That much at once needs a person to look.`);
  const had = Object.keys(before.courses).filter((c) => before.courses[c]);
  const has = Object.keys(after.courses).filter((c) => after.courses[c]);
  const lost = had.filter((c) => c in after.courses && !after.courses[c]);
  if (lost.length > limits.coursesLost) reasons.push(`${lost.length} classes lost their catalog entry (${lost.slice(0, 8).join(', ')}${lost.length > 8 ? ', …' : ''}).`);
  if (has.length < had.length * (1 - limits.coursesDrop)) reasons.push(`Class entries fell from ${had.length} to ${has.length}.`);
  // the classes are still there but a field came back empty: what a changed page layout looks like
  if (before.sentences != null && after.sentences != null && after.sentences < before.sentences * (1 - limits.sentencesDrop)) reasons.push(`Classes with a prerequisite or corequisite sentence fell from ${before.sentences} to ${after.sentences}. That looks like a changed page layout, not a changed catalog.`);

  const derived = Object.keys(after.derived || {}).filter((f) => (before.derived || {})[f] !== after.derived[f]);
  const statusMoved = ids1.filter((id) => before.programs[id] && before.programs[id] !== after.programs[id]);
  const changed = !!(gone.length || added.length || changedIds.length || derived.length || statusMoved.length || before.year !== after.year);
  if (added.length) lines.push(`New programs: ${added.join(', ')}`);
  if (gone.length) lines.push(`No longer listed: ${gone.join(', ')}`);
  if (changedIds.length) lines.push(`Changed programs (${changedIds.length}): ${changedIds.slice(0, 40).join(', ')}${changedIds.length > 40 ? ', …' : ''}`);
  if (lost.length) lines.push(`Classes with no catalog entry now: ${lost.join(', ')}`);
  if (derived.length) lines.push(`Changed files: ${derived.join(', ')}`);
  return { ok: !reasons.length, changed, reasons, lines };
}

/**
 * A data file carries the day it was read or built (`fetched`, `generated`). When nothing else differs from the
 * stored copy, keep the stored day, so a refresh that found nothing new gives the file back byte for byte. (The
 * first full run, 2026-12-15, saw "413 of 413 programs changed": each file differed only in that one line.)
 */
export function keepDate(doc, oldText, key = 'fetched') {
  let old;
  try { old = JSON.parse(oldText); } catch { return doc; }
  if (!old || typeof old !== 'object' || old[key] === undefined || doc[key] === undefined) return doc;
  const kept = { ...doc, [key]: old[key] };
  return JSON.stringify(kept) === JSON.stringify(old) ? kept : doc;
}

/** A reminder when data/uvu-dates.json (kept by hand) is about to run out of semesters. '' = fine. */
export function datesNote(dates, today, days = 120) {
  const ends = Object.values(dates?.terms || {}).map((t) => t.end).filter(Boolean).sort();
  const last = ends[ends.length - 1];
  if (!last) return 'data/uvu-dates.json has no semester dates.';
  const left = Math.round((Date.parse(last) - Date.parse(today)) / 864e5);
  return left < days ? `data/uvu-dates.json (registration and calendar dates, kept by hand from ${dates.source || 'uvu.edu/schedule'}) ends on ${last}. Add the next semester.` : '';
}
