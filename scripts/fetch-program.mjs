#!/usr/bin/env node
// Fetch one UVU catalog program (CourseLeaf) into data/programs/<id>.json.
// Usage: node scripts/fetch-program.mjs <catalog-program-url> <id> [--cache <dir>] [--delay <ms>]
// No dependencies. Polite: one request at a time with a delay between them.

import { writeFile, readFile, mkdir, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nameChoices, openLists, linkPlan, languageNotes, fillCredits, spliceCore, admissionInfo, splitPlanPairs, altCredits } from './lib/post.mjs';
import { applyReadings } from './lib/readings.mjs';
export { nameChoices, openLists, linkPlan, fillCredits, spliceCore, admissionInfo, splitPlanPairs, altCredits };

const CATALOG = 'https://catalog.uvu.edu';
// FETCH_UA: the scheduled refresh (.github/workflows/refresh-programs.yml) reads under a plain name
const UA = process.env.FETCH_UA || 'SmartAdvisor/1.0 (student project; github.com/TimothyHadfield/smart-advisor)';

// ---------- small HTML helpers ----------
export function decode(s) {
  return s
    .replace(/&#160;|&nbsp;| /g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&#x27;|&rsquo;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
}
export const text = (html) => decode(html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
// Catalog typos that name a course that does not exist (each fix is logged in the program's `typos`).
// Codes the current catalog prints wrong. A code here is only fixed for a catalog year where it has no
// course entry (ENGH 1005 was a real course in 2025-2026): see checkTypos().
// (ENG 2010: THEA 3722's and HUM 4000R's prerequisite lines; no subject ENG exists)
export const TYPOS = { 'ENGH 1005': 'ENGL 1005', 'ENG 2010': 'ENGL 2010' };
let activeTypos = { ...TYPOS };
let typoLog = null; // set while one program is parsed
const fixCode = (c) => { if (activeTypos[c]) { typoLog?.add(`${c} -> ${activeTypos[c]}`); return activeTypos[c]; } return c; };
// Turn off each typo fix whose "wrong" code is a real course in this catalog year.
export async function checkTypos(opts) {
  activeTypos = {};
  for (const [bad, good] of Object.entries(TYPOS)) {
    let real = null;
    try { real = await fetchCourse(bad, { ...opts, store: null }); } catch {}
    if (!real) activeTypos[bad] = good;
  }
  return activeTypos;
}
// Codes in free text ("ENGL1010" too). A bare number right after a code keeps its subject
// ("DCPR 1010 & 1010L"); numbers followed by "level" are not codes ("any 3000 or 4000 level course").
export const codesIn = (html) => {
  const out = [];
  let subj = null;
  for (const m of text(html).matchAll(/\b(?:([A-Z]{2,5}) ?)?(\d{4}[A-Z]{0,2})\b(?![-\s]*level)/g)) {
    if (m[1]) subj = m[1];
    else if (!subj) continue;
    out.push(fixCode(`${subj} ${m[2]}`));
  }
  return out;
};
export const stripSup = (html) => html.replace(/<sup>[\s\S]*?<\/sup>/g, ' ');
const supText = (html) => [...html.matchAll(/<sup>([\s\S]*?)<\/sup>/g)].map((m) => text(m[1])).join(' ');
// Course codes of one cell, from its course links. Returns { groups: [required set, ...or-alternative sets], cross }.
// "A & B" (an & span) => both in one set; "<div class=blockindent>or C</div>" => an alternative set.
// A link reading just "1010L" takes the subject of the link before it; "BIOL/CHEM 3620" is BIOL 3620
// with CHEM 3620 as its cross-listed alias (cross["BIOL 3620"] = "CHEM 3620").
let crossLog = {}; // every cross-listed pair seen in the current parse
export function cellCodes(html) {
  html = stripSup(html);
  const parts = html.split(/<div[^>]*class="blockindent"[^>]*>\s*or\b/i);
  const cross = {};
  let subj = null;
  const groups = parts.map((p) => {
    const links = [...p.matchAll(/<a [^>]*class="[^"]*\bcode\b[^"]*"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => text(m[1]));
    if (!links.length) return codesIn(p);
    const out = [];
    for (const t of links) {
      let m;
      if ((m = t.match(/^([A-Z]{2,5})\/([A-Z]{2,5}) ?(\d{4}[A-Z]{0,2})$/))) { subj = m[1]; out.push(`${m[1]} ${m[3]}`); cross[`${m[1]} ${m[3]}`] = crossLog[`${m[1]} ${m[3]}`] = `${m[2]} ${m[3]}`; }
      else if ((m = t.match(/^([A-Z]{2,5}) ?(\d{4}[A-Z]{0,2})$/))) { subj = m[1]; out.push(fixCode(`${m[1]} ${m[2]}`)); }
      else if ((m = t.match(/^(\d{4}[A-Z]{0,2})$/)) && subj) out.push(`${subj} ${m[1]}`);
    }
    return out;
  }).filter((g) => g.length);
  return { groups, cross };
}
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, eighteen: 18, twenty: 20 };
const num = (w) => (/^\d+(?:\.0)?$/.test(w) ? Math.round(+w) : NUM[w.toLowerCase()] ?? null);
// "Repeated 4 times", "Must be taken 2 times", "Take twice", "taken twice", "Take a total of two semesters"
export function repeatsIn(s) {
  const m = s.match(/\b(?:repeated|taken?|must be taken|take a total of)\s+(\w+)\s+(?:times|semesters)\b/i) || s.match(/\b(?:taken?|repeated)\s+(twice)\b/i);
  if (!m) return null;
  const n = /^twice$/i.test(m[1]) ? 2 : num(m[1]);
  return n && n > 1 && n < 10 ? n : null;
}

// Tab container id by its visible tab label ("Requirements", "Graduation Plan"). Some pages use other ids
// (e.g. Dance BS: Requirements = newitemtextcontainer, Graduation Plan = requirementstextcontainer).
export function tabId(html, label, fallback) {
  for (const m of html.matchAll(/aria-controls="([a-z]+textcontainer)"[^>]*>([^<]*)</g)) if (text(m[2]).toLowerCase() === label.toLowerCase()) return m[1];
  return fallback;
}
function container(html, id) {
  const i = html.indexOf(`id="${id}"`);
  if (i < 0) return '';
  // tab containers are siblings; cut at the next tab container
  const rest = html.slice(i + id.length + 5);
  const j = rest.search(/id="[a-z]+textcontainer"/);
  return html.slice(i, j < 0 ? undefined : i + id.length + 5 + j);
}
function rows(tableHtml) {
  return [...tableHtml.matchAll(/<tr([^>]*)>([\s\S]*?)<\/tr>/g)].map((m) => {
    const cls = (m[1].match(/class="([^"]*)"/) || [, ''])[1];
    const cells = [...m[2].matchAll(/<t[dh]([^>]*)>([\s\S]*?)<\/t[dh]>/g)].map((c) => ({ attrs: c[1], html: c[2] }));
    return { cls, html: m[2], cells };
  });
}
// hours column: "3" -> {lo:3}, "1-4" -> {lo:1, hi:4}
const hoursRange = (row) => {
  const c = row.cells.find((c) => /hourscol/.test(c.attrs));
  if (!c) return null;
  const m = text(c.html).match(/(\d+(?:\.\d+)?)(?:\s*-\s*(\d+(?:\.\d+)?))?/);
  return m ? { lo: +m[1], ...(m[2] ? { hi: +m[2] } : {}) } : null;
};
const hoursOf = (row) => hoursRange(row)?.lo ?? null;
// option credits written in the title cell: "Film History I (3)", "Internship (1-8)", "Practical Design (2) ((1 credit taken twice))"
const titleCredits = (t) => {
  const m = t.match(/\((\d+(?:\.\d+)?)(?:\s*-\s*(\d+(?:\.\d+)?))?(?:,[\d,\s]*)?\)(?:\s*\((?:[^()]|\([^()]*\))*\))*\s*$/);
  return m ? { lo: +m[1], ...(m[2] ? { hi: +m[2] } : {}) } : null;
};

// Free-text row kinds inside a course list
const INSTR = /^(?:complete|choose|select|take|also|pick|students (?:must|will) (?:complete|choose|select|take))\b/i;
const NOTE = /^(?:see|note|notes|please|students\b|must\b|these\b|this\b|if\b|for\b|it is|a grade|a minimum grade|minimum grade|grade|courses? (?:may|must|can|taken)|no more than one|only\b|strongly recommended|recommended|includes\b|\*|\()/i;
const RULE = /\b(?:at most|no more than|a maximum of|maximum of|at least|a minimum of|minimum of|may not|cannot|can not|not both|only one)\b[^.]*\b(?:credits?|courses?|hours?|classes?|upper[- ]division|\d{4}|level)\b/i;
const OPEN = /\b(?:any|other)\b[^.]*(?:\d{4}|courses?|electives?|approved|classes?)|\bapproved\b|\d{4}\s*\+|\d{4}[- ]level|\bor (?:above|higher)\b/i;
const TRACKISH = /\btracks?\b|\bemphas[ie]s\b|\boptions?\b|\bsets\b|\bset of\b|\bdomains?\b|\bfocus\b|\bspeciali[sz]ations?\b|\bcategor(?:y|ies)\b|\bconcentrations?\b|\bpathways?\b/i;
const TRACK_NAME = /\btrack\b|\bfocus\b|\bdomain\b|\bemphasis\b|\bspeciali[sz]ation\b|\bcategory\b|\bconcentration\b|\bpathway\b|\boption\b/i;
const SHARED_LIST = /\belectives?\b|\blist\b/i;
const PREREQ_HEAD = /^(?:program )?prerequisites?(?: courses?)?\s*:?$/i;
// "Complete the following:", "Complete all of the following", "Complete the following (X Certificate):",
// "Complete the following with a minimum C or higher:", "Complete the following 12 Credits Hours"
const ALL_FOLLOWING = /^(?:complete|take) (?:all )?(?:of )?the following(?: courses?| requirements| \d+ credits?(?: hours?)?)?(?:\s*\([^)]*\))?(?:\s*(?:with|each with)\b[^:]*)?\s*:?\s*$/i;
// free text that only advises or explains ("are advised to take", "can be used only if not used for GE")
const ADVICE = /recommend|advis|\bnote\b|prerequisite|required for|must be|to receive|certificate|only if|can be used|not used for|if not\b|in place of|substitut/i;
// A pick inside a track: "Complete 12 credits from the following", "Select one course form the following:",
// "Choose 11 Credits of Electives from the following", "Choose 2 from: A or B or C", "Complete 26 credits from any DANC course"
export function subPick(label) {
  let m = label.match(/^(?:[^:]*\)\s*-\s*)?(?:complete|choose|select|take|pick)\s+(?:a minimum of\s+|at least\s+|a total of\s+|any\s+)?([\w.]+)\s+(?:[\w-]+\s+){0,2}?(?:credits?|credit hours?|hours?|semester credits?)\b/i);
  if (m && num(m[1])) return { credits: num(m[1]) };
  m = label.match(/(?:complete|choose|select|take|pick)\s+(?:any\s+)?(\w+)\s+(?:(?:courses?|classes?)\s+)?(?:of|from|form)\b/i);
  if (m && num(m[1])) return { count: num(m[1]) };
  return null;
}
// a heading inside a track that belongs to it ("Commercial Dance Track DANC Electives" under "Commercial
// Dance Track", "Pre-Dance Therapy Electives" under "Pre-Dance Therapy Track"): not a new track
const trackStem = (s) => s.replace(/[-–—:]+/g, ' ').replace(/\b(?:track|domain|emphasis|focus|option|pathway|concentration|specialization|requirements?)\b/gi, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const inTrackHeading = (label, section) => {
  const stem = trackStem(section);
  const l = label.replace(/[-–—:]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  return stem.length >= 3 && l !== section.toLowerCase() && l.startsWith(stem) && /elective|recommend|course/i.test(l.slice(stem.length));
};
const clip = (s, n = 260) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

// Footnotes under a course list: <dl class="sc_footnotes"><dt><sup>1</sup></dt><dd>text</dd>...
export function footnotesIn(html) {
  const out = {};
  for (const dl of html.matchAll(/<dl class="sc_footnotes"[\s\S]*?<\/dl>/g))
    for (const m of dl[0].matchAll(/<dt>\s*<sup>\s*([^<]*?)\s*<\/sup>\s*<\/dt>\s*<dd>([\s\S]*?)<\/dd>/g)) out[text(m[1])] = text(m[2]);
  return out;
}
// The footnote texts a row points at (<sup>1, 2</sup>), plus a <sup> that is itself a note.
function rowNotes(html, foot) {
  const out = [];
  for (const m of html.matchAll(/<sup>([\s\S]*?)<\/sup>/g)) {
    const t = text(m[1]);
    if (!t) continue;
    const nums = t.split(/[,&\s]+|\band\b/).filter(Boolean); // "1, 2", "2 & 3"
    if (nums.every((n) => /^\d+$/.test(n))) { for (const n of nums) if (foot[n]) out.push(foot[n]); }
    else out.push(t);
  }
  return out;
}

// ---------- program requirements ----------
// One sc_courselist table -> { total, items, entry? }. `foot` maps footnote numbers to their text.
// Each item gets `src` (the catalog lines it came from), and where the page says so `minGrade` and
// `gate` ('admission' | 'advanced-standing').
export function parseTable(tbl, foot = {}) {
  const items = [];
  const entry = []; // "Prerequisites:" rows (entry requirements listed on the page, not program courses)
  let total = null, areaSum = null, area = '', areaSrc = '', group = null, pendingLabel = null, section = null;
  let joinNext = false, inPrereq = false;
  // the instruction the next rows fall under ("Complete the following with a minimum C or higher:",
  // "Must be accepted into Program to take these Courses"), and what it says about grades and gates
  let under = '', scope = {};
  // inside a track: the sub-list ("Complete 12 credits from the following") or "Strongly Recommended:" list
  // the next options belong to
  let cur = { sub: null, rec: false };
  const srcOf = (row, notes = []) => clip([areaSrc, under, row].filter(Boolean).join(' › ') + (notes.length ? ` (Note: ${notes.join(' ')})` : ''), 500);
  const marks = (notes, base = scope) => {
    const out = {};
    const g = notes.map(gradeIn).find(Boolean) || base.minGrade;
    if (g) out.minGrade = g;
    const gt = notes.map(gateOf).find(Boolean);
    if (gt) { out.gate = gt.gate; out.gateText = gt.text; } else if (base.gate) { out.gate = base.gate; out.gateText = base.gateText; }
    return out;
  };
  const flushPending = () => {
    if (!pendingLabel) return;
    items.push({ type: 'placeholder', area, label: pendingLabel.label, credits: pendingLabel.credits, ...(pendingLabel.notes ? { notes: pendingLabel.notes } : {}), ...(pendingLabel.recommended ? { recommended: pendingLabel.recommended } : {}), src: pendingLabel.src, ...pendingLabel.marks });
    pendingLabel = null;
  };
  const endGroup = () => { group = null; section = null; joinNext = false; cur = { sub: null, rec: false }; };
  const startSection = (name) => { section = name; cur = { sub: null, rec: false }; (group.sectionList ||= []).includes(name) || group.sectionList.push(name); };
  const addOption = (codes, extra = {}) => {
    const opt = codes.slice(); // "A & B" => both needed
    Object.assign(opt, extra);
    if (section) opt.section = section;
    if (section && cur.sub != null) opt.sub = cur.sub;
    if (section && cur.rec) { opt.recommended = true; opt.recMode = true; }
    group.options.push(opt);
    return opt;
  };
  for (const r of rows(tbl)) {
    if (/\bhidden\b/.test(r.cls)) continue;
    if (/listsum/.test(r.cls)) { total = total ?? hoursOf(r); continue; }
    const c0raw = r.cells[0]?.html || '';
    const c0 = stripSup(c0raw);
    const linked = /<a [^>]*class="[^"]*\bcode\b/.test(c0);
    // a course code typed as plain text, no link ("DANC 2560G")
    const plainCode = !linked && r.cells.length > 1 && /^(?:or )?[A-Z]{2,5} ?\d{4}[A-Z]{0,2}(?:\s*(?:&|and)\s*(?:[A-Z]{2,5} ?)?\d{4}[A-Z]{0,2})*$/.test(text(c0));
    // A real course row links its code(s) in the first cell (class "bubblelink code").
    // Comment text may itself link codes ("please note: ART 1110 is required ..."), so a comment span wins.
    const courseRow = (linked || plainCode) && !/class="courselistcomment/.test(c0);
    const commentM = stripSup(r.html).match(/<span class="courselistcomment[^"]*">([\s\S]*?)<\/span>/);
    const comment = commentM ? commentM[1] : (!courseRow && r.cells.length && text(c0) ? c0 : null);
    const indented = /^\s*<div[^>]*class="blockindent"/.test(c0raw) || /^\s*<span[^>]*class="[^"]*commentindent/.test(c0raw);
    const hr = hoursRange(r);
    const hrs = hr?.lo ?? null;
    const notesHere = rowNotes(r.html, foot);

    if (/areaheader/.test(r.cls)) {
      const t = text(stripSup(r.html));
      if (/^total credit hours\b/i.test(t)) { const m = t.match(/(\d+)/); if (m) total = total ?? +m[1]; continue; }
      const last = r.cells.length > 1 ? text(stripSup(r.cells[r.cells.length - 1].html)) : '';
      const ac = last.match(/^(\d+)(?:\s*-\s*\d+)?(?: Credits?| Credit Hours?)?$/i) || t.match(/(\d+)(?:\s*-\s*\d+)? Credits?\s*$/i);
      const name = text(stripSup(commentM ? commentM[1] : r.html)).replace(/\s*\d+(?:\s*-\s*\d+)?(?: Credits?| Credit Hours?)?$/i, '');
      // an indented area header inside a track list is one more track ("Option A | 21 Credits")
      if (indented && group) { startSection(name); continue; }
      // "Electives | 0 Credits" right after a track list: the shared list the tracks' "additional N credits" come from
      if (ac && +ac[1] === 0 && group && (group.sectionList || []).length) { startSection(name); continue; }
      if (ac) areaSum = (areaSum ?? 0) + +ac[1];
      flushPending(); endGroup(); inPrereq = false;
      area = name;
      areaSrc = ac ? `${name} (${ac[1]} credits)` : name;
      under = ''; scope = marks(notesHere, {});
      continue;
    }
    if (/orclass/.test(r.cls)) {
      const alt = cellCodes(c0).groups.flat();
      if (inPrereq) { entry.push(...alt.map((c) => `or ${c}`)); continue; }
      const orText = `or ${text(c0).replace(/^or\s+/i, '')} ${text(stripSup(r.cells[1]?.html || ''))}`.trim();
      const target = group && group.options.length ? group.options[group.options.length - 1] : items[items.length - 1];
      if (target) {
        // "A & B or C & D" (or "A & B or C"): the alternative replaces the whole pair, so the pair is a choice
        const pair = !group && target.type === 'course' ? pairEnding(items) : null;
        if (pair) {
          const { at, codes, item } = pair;
          items.splice(at, codes.length, {
            type: 'choice', area, label: `${codes.join(' & ')} or ${alt.join(' & ')}`, pick: { count: 1 }, credits: item.pairHours ?? null,
            options: [Object.assign(codes.slice(), { credits: item.pairHours ?? null }), Object.assign(alt.slice(), { credits: null })], pairOr: true,
            src: `${item.src} ${orText}`, ...(item.minGrade ? { minGrade: item.minGrade } : {}), ...(item.gate ? { gate: item.gate, gateText: item.gateText } : {}),
          });
          continue;
        }
        if (target.type === 'course') { target.alts.push(...alt); if (target.src) target.src = clip(`${target.src} ${orText}`, 500); }
        else if (target.type === 'choice') target.options.push(Object.assign(alt.slice(), { credits: null })); // after a pair-or choice: one more way
        else if (Array.isArray(target)) target.alts = [...(target.alts || []), ...alt];
      }
      continue;
    }
    // comment rows (free text; may mention course codes, e.g. "Any CS 3000+ course") vs. real course rows
    if (comment != null && !courseRow) {
      const label = text(comment).replace(/\(\s+/g, '(').replace(/\s+\)/g, ')');
      const sup = supText(r.html);
      if (!label) continue;
      if (/^total (?:credit )?hours?:?$/i.test(label) && hrs) { total = total ?? hrs; continue; } // a plain "Total hours | 18" row
      if (PREREQ_HEAD.test(label) && !hrs) { flushPending(); endGroup(); inPrereq = true; continue; }
      if (inPrereq) {
        // the block ends at the next plain instruction that is not part of it ("Complete the following:")
        if (indented || /\b(?:one|either)\b/i.test(label)) { if (codesIn(comment).length) entry.push(label); continue; }
        inPrereq = false;
      }
      const instr = INSTR.test(label);
      // "Education Courses: Must be completed with a grade of C or higher." after a list: the list is over, and
      // the required rows under this heading carry the grade
      if (group && !indented && !hrs && !instr && group.options.length && /\bcourses:? must be completed with a\b/i.test(label) && gradeIn(label)) { flushPending(); endGroup(); }
      // Inside a list, rows without credits are sub-headings ("CS Track", "Geography") or notes
      // ("Any other course approved by ..."). They never end the list; a non-indented course row does.
      if (group && (indented || !hrs)) {
        const inTracks = (group.sectionList || []).length > 0;
        // a plain "Complete the following:" (or a new "Complete one of the following:") at the top level
        // ends a list that has no tracks: the rows after it are a new requirement
        // (but right under a labelled credit row with no options yet, "Electives | 30" + "Choose any classes
        // from the following list or ...", it explains that row's list)
        const endsList = !indented && instr && !inTracks && group.options.length > 0;
        if (!endsList) {
          if (/^and$/i.test(label)) { joinNext = true; continue; }
          if (/^or$/i.test(label)) continue;
          (group.notes ||= []).push(section ? `${section}: ${label}` : label);
          // "Complete one of the following:" (no hours) + "MyEducator" / "Oral Proficiency Interview (OPI)":
          // passing the exam is one way through, so the list carries no credits of its own
          if (group.credits == null && indented && !codesIn(comment).length && /my ?educator|\bexam\b|\binterview\b|\bOPI\b/i.test(label)) { group.exam = label; continue; }
          // "Also complete 8 credits from the Pre-Engineering elective list", "Select an additional 11 credits of electives from the list below",
          // "Complete 20 additional advisor-approved credits"
          const extra = label.match(/\b(?:also |an additional |additional )(?:complete |select |choose |take )?(?:an additional |additional )?(\w+) (?:credits?|credit hours?|hours?)\b[^.]*\b(?:from|of)\b/i) ||
            (inTracks && section && (label.match(/^(?:complete|select|choose|take) (?:an additional |additional )(\w+) (?:credits?|credit hours?|hours?)\b/i) || label.match(/^(?:complete|select|choose|take) (\w+) additional\b[^.]*\bcredits?\b/i) ||
              label.match(/^(\w+) (?:additional )?elective (?:credits?|credit hours?|hours?)$/i))); // "3 Elective Credits"
          if (extra && num(extra[1]) && section) { (group.trackExtra ||= {})[section] = num(extra[1]); continue; }
          if (inTracks && section) {
            // inside a track: "Strongly Recommended:" courses are advice; "Complete the following courses:" goes
            // back to the track's required courses; "Complete N credits from ..." starts one of the track's own picks
            if (/^(?:strongly )?recommended\b/i.test(label)) { cur = { sub: null, rec: true }; continue; }
            const sp = !RULE.test(label) || /^(?:complete|choose|select|take|pick)\b/i.test(label) ? subPick(label) : null;
            if (ALL_FOLLOWING.test(label) && !sp) { cur = { sub: null, rec: false }; const g = gradeIn(label); if (g) (group.trackGrade ||= {})[section] = g; continue; }
            if (sp) {
              const subs = (group.subs ||= []);
              const s = { section, label: label.replace(/:$/, ''), pick: sp, ...(OPEN.test(label) ? { open: true } : {}), ...(gradeIn(label) ? { minGrade: gradeIn(label) } : {}) };
              subs.push(s);
              cur = { sub: subs.length - 1, rec: false };
              // courses named in the sentence ("from CS 2700, ECE 4850, any CS 3000 ...", "Choose 2 from: A or B or C")
              const named = codesIn(comment);
              // ("any CS 3000 or 4000 level course" names a range, not a course)
              if (named.length) for (const part of label.replace(/[()]/g, ' ').replace(/\b(?:any|other)\b[^,;]*/gi, ' ').split(/\bor\b|,/i)) for (const c of codesIn(part)) addOption([c], { credits: null, fromText: true });
              if (s.open) group.open = true;
              continue;
            }
            if (cur.sub != null && OPEN.test(label) && !codesIn(comment).length) { group.subs[cur.sub].open = true; group.open = true; continue; }
            if (!indented && !instr && inTrackHeading(label, section)) continue;
          }
          if (RULE.test(label) && !/grade/i.test(label)) { (group.rules ||= []).push(section ? `${section}: ${label}` : label); continue; }
          // free text naming whole courses: "(A and B) or C", "Choose 2 from: X or Y or Z"
          const named = codesIn(comment);
          if (named.length && !OPEN.test(label) && !ADVICE.test(label)) {
            for (const part of label.replace(/[()]/g, ' ').split(/\bor\b/i)) { const cs = codesIn(part); if (cs.length) addOption(cs, { credits: null, fromText: true }); }
            continue;
          }
          if (OPEN.test(label)) { group.open = true; continue; }
          if (!indented && !instr && !NOTE.test(label) && !RULE.test(label)) { startSection(label.replace(/:$/, '').replace(/^-+\s*|\s*-+$/g, '').trim()); continue; }
          continue;
        }
      }
      // "Elective Requirements: | 47" followed by indented notes ("15 credits any course 3000 or higher")
      if (pendingLabel && indented && !hrs) { (pendingLabel.notes ||= []).push(label); continue; }
      // a note that gates or grades the rows under it ("Must be accepted into Program to take these Courses")
      if (!hrs && !instr) {
        const gt = gateOf(label), g = gradeIn(label);
        if (!group && (gt || g) && !indented) { under = label; scope = { ...scope, ...(g ? { minGrade: g } : {}), ...(gt ? { gate: gt.gate, gateText: gt.text } : {}) }; }
        else if (!group && (/:$/.test(label) || /^matriculation courses?$/i.test(label)) && !indented) under = label; // "Distribution Courses:"
        continue; // stray note / sub-heading
      }
      section = null;
      joinNext = false;
      let m;
      // "Complete the following:" (with or without hours): every row under it is required
      if (ALL_FOLLOWING.test(label)) { endGroup(); flushPending(); under = label; scope = marks(notesHere, { minGrade: gradeIn(label), ...(gateOf(label) ? { gate: gateOf(label).gate, gateText: gateOf(label).text } : {}) }); continue; }
      const labelCr = (label.match(/\((\d+) credit/i) || [])[1];
      const groupMarks = () => { const mk = marks([label, ...notesHere]); return mk; };
      const rowSrc = srcOf(`${label}${hrs != null ? ` | ${hrs}` : ''}`, notesHere);
      if ((m = label.match(/(?:complete|choose|select|take) (?:any )?(\w+) (?:\(\d+\) )?(?:courses? |classes? )?(?:of|from)(?: the)? following/i) || label.match(/(?:complete|choose|select|take) (one|two|three) (?:domain|track|emphasis|option|set|area)/i)) && num(m[1])) {
        group = { type: 'choice', area, label: pendingLabel?.label || label, pick: { count: num(m[1]) }, credits: pendingLabel?.credits ?? hrs ?? (labelCr ? +labelCr : null), options: [], text: label, src: pendingLabel ? `${pendingLabel.src} › ${label}` : rowSrc, ...groupMarks() };
        items.push(group); pendingLabel = null; continue;
      }
      if ((m = label.match(/(?:complete|choose|select|take) (?:a minimum of |at least |a total of |any )?([\w.]+) (?:\(\d+\) )?(?:credits?|credit hours?|hours?|semester credits?)\b/i)) && num(m[1])) {
        const c = num(m[1]) ?? hrs;
        group = { type: 'choice', area, label: pendingLabel?.label || label, pick: { credits: c }, credits: hrs ?? c, options: [], text: label, soft: true, src: pendingLabel ? `${pendingLabel.src} › ${label}` : rowSrc, ...groupMarks() };
        items.push(group); pendingLabel = null; continue;
      }
      endGroup();
      flushPending();
      if (/:$/.test(label)) {
        if (hrs) pendingLabel = { label: label.replace(/:$/, ''), credits: hrs, src: rowSrc, marks: groupMarks() };
        else under = label;
        continue; // sub-header like "Distribution Courses:"
      }
      if (hrs) {
        // a labelled credit row; if indented courses follow it becomes a choice list, else it stays a placeholder
        const short = /^complete any/i.test(label) ? 'Elective' : label;
        const rec = /recommend/i.test(label + ' ' + sup) ? codesIn(comment + ' ' + sup) : [];
        group = { type: 'choice', area, label: short, pick: { credits: hrs }, credits: hrs, options: [], ...(short !== label ? { text: label } : {}), soft: true, ...(rec.length ? { recommended: rec } : {}), src: rowSrc, ...groupMarks() };
        items.push(group);
      }
      continue;
    }
    const { groups: cg, cross } = cellCodes(c0);
    if (!cg.length) continue;
    const codes = cg[0];
    if (inPrereq) { entry.push(codes.join(' & ')); continue; }
    const inCellAlts = cg.slice(1).flat();
    const xalts = codes.map((c) => cross[c]).filter(Boolean);
    const title = text(stripSup(r.cells[1]?.html || ''));
    const tc = titleCredits(title);
    const lo = hr?.lo ?? tc?.lo ?? null;
    const hi = hr?.hi ?? (hr ? null : tc?.hi) ?? null;
    const rep = repeatsIn(title);
    const recommended = /\brecommended\b/i.test(title);
    const titleGrade = gradeIn(title);
    const optMarks = marks(titleGrade ? [title, ...notesHere] : notesHere, {});
    const extra = { credits: lo, ...(hi ? { crMax: hi } : {}), ...(rep ? { repeat: rep } : {}), ...(recommended ? { recommended: true } : {}), ...optMarks, ...(notesHere.length ? { notes: notesHere } : {}) };
    if (indented && !group && pendingLabel) {
      group = { type: 'choice', area, label: pendingLabel.label, pick: { credits: pendingLabel.credits }, credits: pendingLabel.credits, options: [], soft: true, fromLabel: true, src: pendingLabel.src, ...pendingLabel.marks };
      items.push(group); pendingLabel = null;
    }
    if (group && (indented || joinNext)) {
      const last = group.options[group.options.length - 1];
      if (joinNext && last) { last.push(...codes); last.credits = last.credits != null && lo != null ? last.credits + lo : null; joinNext = false; continue; }
      const opt = addOption(codes, extra);
      if (inCellAlts.length || xalts.length) opt.alts = [...inCellAlts, ...xalts];
      continue;
    }
    flushPending();
    endGroup();
    const rowText = `${codes.join(' & ')} ${title}${lo != null ? ` | ${hr?.hi ? `${lo}-${hr.hi}` : lo}` : ''}`.trim();
    const src = srcOf(rowText, notesHere);
    const rowMarks = marks(titleGrade ? [title, ...notesHere] : notesHere);
    if (codes.length > 1) {
      // "A & B | 4": both required; the row's hours cover the pair (split by catalog credits in fillCredits)
      codes.forEach((c, k) => items.push({ type: 'course', area, code: c, alts: k === 0 ? [...inCellAlts, ...xalts] : [], credits: null, ...(k === 0 && lo != null ? { pairHours: lo, pair: codes, ...(rep ? { pairRepeat: rep } : {}) } : {}), ...(k === 0 ? { pairFirst: codes } : {}), src, ...rowMarks }));
      continue;
    }
    items.push({ type: 'course', area, code: codes[0], alts: [...inCellAlts, ...xalts], ...extra, src, ...rowMarks });
    if (!extra.recommended) delete items[items.length - 1].recommended;
    delete items[items.length - 1].notes;
  }
  flushPending();
  const out = [];
  for (const it of items) {
    if (it.type === 'course') delete it.pairFirst;
    if (it.type !== 'choice') { out.push(it); continue; }
    finishChoice(it, out);
  }
  // no "Total Credit Hours" row: fall back to the area headers ("Political Science Requirements | 120 Credits")
  return { total: total ?? areaSum, ...(total == null && areaSum != null ? { totalFrom: 'area headers' } : {}), items: out, ...(entry.length ? { entry } : {}) };
}
// The "A & B" pair that ends the item list (its first item carries pairFirst): { at, codes, item }.
function pairEnding(items) {
  for (let k = items.length - 1; k >= 0 && k >= items.length - 6; k--) {
    const it = items[k];
    if (it.type !== 'course') return null;
    if (it.pairFirst) return k + it.pairFirst.length === items.length ? { at: k, codes: it.pairFirst, item: it } : null;
  }
  return null;
}

// Clean up one choice group and push it (or what it turns into) to `out`.
function finishChoice(it, out) {
  // arrays with extra props don't survive JSON; normalise options to objects
  it.options = it.options.map((o) => ({
    codes: [...o], credits: o.credits ?? null,
    ...(o.crMax ? { crMax: o.crMax } : {}), ...(o.alts?.length ? { alts: o.alts } : {}), ...(o.section ? { section: o.section } : {}),
    ...(o.repeat ? { repeat: o.repeat } : {}), ...(o.recommended ? { recommended: true } : {}),
    ...(o.sub != null ? { sub: o.sub } : {}), ...(o.recMode ? { recMode: true } : {}), ...(o.fromText ? { fromText: true } : {}),
    ...(o.minGrade ? { minGrade: o.minGrade } : {}), ...(o.gate ? { gate: o.gate, gateText: o.gateText } : {}), ...(o.notes?.length ? { notes: o.notes } : {}),
  }));
  const sectionList = it.sectionList || [];
  const trackExtra = it.trackExtra;
  const trackGrade = it.trackGrade;
  const fromLabel = it.fromLabel;
  const subs = it.subs;
  delete it.soft; delete it.sectionList; delete it.trackExtra; delete it.fromLabel; delete it.subs; delete it.trackGrade;
  // A labelled distribution slot ("Biology Distribution | 3") listing only a recommended course
  // ("BIOL 1011 (Recommended)", "MUSC 1030 (recommended) or MUSC 1236") is still a free choice: keep it a
  // placeholder and note the advice (the "or" courses too).
  if (it.options.length && it.options.every((o) => o.recommended && !o.recMode) && (fromLabel || it.pick.credits)) {
    const { type, pick, options, ...rest } = it;
    out.push({ type: 'placeholder', ...rest, recommended: [...new Set(options.flatMap((o) => [...o.codes, ...(o.alts || [])]))] });
    return;
  }
  // "Choose one of the following Emphasis Tracks:" + sub-headings per track: the student picks a whole
  // track, not one course. The planner understands credit picks, so pick the group's credits from the
  // options and mark it; `section` on each option names its track. A shared list under the tracks
  // ("Pre-Engineering Elective List", "Electives") is not a track: its options get shared: true.
  const sections = sectionList.length ? sectionList : [...new Set(it.options.map((o) => o.section).filter(Boolean))];
  const isTrackName = (s) => TRACK_NAME.test(s) && !/^electives?$/i.test(s);
  const shared = sections.filter((s) => !isTrackName(s) && SHARED_LIST.test(s));
  const trackNames = sections.filter((s) => !shared.includes(s));
  const trackish = TRACKISH.test(it.label + ' ' + (it.text || '')) || trackNames.filter(isTrackName).length >= 2;
  if (trackish && trackNames.length >= 2) {
    it.tracks = trackNames;
    if (it.pick.count && it.credits) it.pick = { credits: it.credits, tracks: it.pick.count };
    else if (it.pick.credits && !it.pick.tracks && /\bone\b/i.test(it.label + ' ' + (it.text || ''))) it.pick = { ...it.pick, tracks: 1 };
    for (const o of it.options) if (shared.includes(o.section)) o.shared = true;
    if (trackExtra) it.trackElectives = trackExtra;
    // a track's own picks: the options marked `sub: k` are a choice inside their track, not required
    if (subs?.length) it.subs = subs.map((s) => ({ ...s, credits: s.pick.credits ?? null }));
    if (trackGrade) it.trackGrades = trackGrade;
    for (const o of it.options) {
      // "CMGT 4020 (Highly Recommended) or TECH 3400": the slot is required; the advice picks between the two
      if (o.recommended && !o.recMode && o.alts?.length) { delete o.recommended; o.prefer = o.codes[0]; }
      delete o.recMode;
    }
  } else {
    // not tracks after all: no sub-picks; "Strongly Recommended:" marks only apply inside tracks
    for (const o of it.options) { delete o.sub; if (o.recMode) { delete o.recommended; delete o.recMode; } }
  }
  // "Complete one of the following: | 19" over a 1-credit list: the count can't be met; it's a credit pick
  const maxOpt = Math.max(0, ...it.options.map((o) => o.crMax ?? o.credits ?? 0));
  if (!it.tracks && it.pick.count && it.credits && maxOpt && it.credits > it.pick.count * maxOpt) it.pick = { credits: it.credits };
  // "Complete 4 credits of the following:" with one repeatable course: take it 4 times
  if (it.pick.credits && it.options.length === 1) {
    const o = it.options[0];
    if (/\d{4}R$/.test(o.codes[o.codes.length - 1]) && o.credits && o.credits < it.pick.credits && !o.crMax) o.repeat = Math.round(it.pick.credits / o.credits);
  }
  if (it.exam) it.credits = 0; // "My Educator" exam is one of the ways through; it carries no credits
  if (!it.options.length) {
    // "Complete one of the following:" with no credits, followed by a plain row "CS 1400 or STAT 2040":
    // the or-row already holds the choice, so the empty header is dropped.
    if (it.credits == null) return;
    // "Complete 9 credits from any ART/ARTH courses" with no list: a free-choice slot
    const { type, pick, options, open, ...rest } = it;
    out.push({ type: 'placeholder', ...rest });
    return;
  }
  out.push(it);
}

// Requirements tab -> { total, items, tables, merged, extra }. Emphasis pages put the shared core in a
// second table ("Complete the requirements | 30" in the first); that row is replaced by the second table.
export function parseRequirements(html) {
  const box = container(html, tabId(html, 'Requirements', 'requirementstextcontainer'));
  const tables = [];
  const re = /<table class="sc_courselist"[\s\S]*?<\/table>/g;
  let m, last = 0;
  const found = [];
  while ((m = re.exec(box))) { found.push({ m: m[0], start: m.index, end: re.lastIndex }); }
  found.forEach((f, k) => {
    const hs = [...box.slice(last, f.start).matchAll(/<h[2-6][^>]*>([\s\S]*?)<\/h[2-6]>/g)];
    // footnotes sit right under their table (before the next one)
    const foot = footnotesIn(box.slice(f.end, found[k + 1]?.start));
    tables.push({ heading: hs.length ? text(hs[hs.length - 1][1]) : '', ...parseTable(f.m, foot) });
    last = f.end;
  });
  if (!tables.length) return { total: null, items: [], tables: 0 };
  const [main, ...subs] = tables;
  const items = main.items.slice();
  let total = main.total;
  const extra = [];
  const entry = tables.flatMap((t) => t.entry || []);
  for (const sub of subs) {
    const at = items.findIndex((it) => it.type === 'placeholder' && it.credits === sub.total &&
      /requir|\bcore\b/i.test(it.label + ' ' + (it.text || ''))); // "Complete the requirements", "Complete core requirements", "requirments"
    const subItems = sub.items.map((it) => ({ ...it, area: sub.heading && !it.area.includes(sub.heading) ? `${sub.heading}: ${it.area}`.replace(/: $/, '') : it.area, ...(it.src && sub.heading ? { src: `${sub.heading} › ${it.src}` } : {}) }));
    if (at >= 0) items.splice(at, 1, ...subItems);
    else extra.push({ heading: sub.heading, total: sub.total, items: subItems });
  }
  return { total, ...(main.totalFrom ? { totalFrom: main.totalFrom } : {}), items, tables: tables.length, ...(extra.length ? { extra } : {}), ...(entry.length ? { entry } : {}) };
}

// ---------- UVU sample graduation plan ----------
// Items: { code, alts?, credits } or { label, credits, alts?, options?, notes? }.
// "A & B | 5" in one cell keeps B in `with` (split into its own item by splitPlanPairs once course credits
// are known); "A or B" puts B in alts. Indented rows with no hours under a row ("Complete one of the
// following: | 3" then "MATH 1050", "MATH 1055") are that row's alternatives (alts + options), not items.
// A label cell that mentions a course ("Humanities (COMM 1020 recommended)", <sup>Recommend CYBR 1700</sup>)
// stays a label; the course goes to `recommended`.
export function parseGradPlan(html) {
  const box = container(html, tabId(html, 'Graduation Plan', 'graduationplantextcontainer'));
  const tbl = (box.match(/<table[^>]*class="sc_plangrid"[\s\S]*?<\/table>/) || [''])[0];
  const terms = [];
  let cur = null;
  for (const r of rows(tbl)) {
    if (/plangridterm/.test(r.cls)) { cur = { label: text(r.cells[0]?.html || ''), items: [] }; terms.push(cur); continue; }
    if (!cur || /plangridsum|plangridtotal|plangridyear/.test(r.cls)) continue;
    const c0raw = r.cells[0]?.html || '';
    const c0 = stripSup(c0raw);
    const comment = c0.match(/<span class="comment">([\s\S]*?)<\/span>/);
    const indented = /^\s*<div[^>]*class="blockindent"/.test(c0raw);
    const hrs = hoursOf(r);
    const prev = cur.items[cur.items.length - 1];
    const labelRow = comment || (/recommend/i.test(text(c0)) && !/^\s*<a /.test(c0));
    if (labelRow) {
      const label = text(comment ? comment[1] : c0).replace(/\(\s+/g, '(').replace(/\s+\)/g, ')');
      const rec = [...codesIn(comment ? comment[1] : c0), ...codesIn(supText(c0raw)).filter(() => /recommend/i.test(supText(c0raw)))];
      if (indented && hrs == null && prev) { (prev.notes ||= []).push(label); continue; }
      cur.items.push({ label, credits: hrs, ...(rec.length ? { recommended: [...new Set(rec)] } : {}) });
      continue;
    }
    const { groups } = cellCodes(c0);
    if (!groups.length) continue;
    const [req, ...alts] = groups;
    if (indented && hrs == null && prev) {
      // one alternative of the row above
      prev.alts = [...new Set([...(prev.alts || []), ...req, ...alts.flat()])];
      (prev.options ||= []).push(req);
      continue;
    }
    cur.items.push({ code: req[0], ...(req.length > 1 ? { with: req.slice(1) } : {}), ...(alts.length ? { alts: alts.flat() } : {}), credits: hrs });
  }
  return terms;
}

// ---------- prerequisite expression parsing ----------
// Returns { expr, uncertain } where expr is null | "CODE" | { and: [...] } | { or: [...] }
// Remove only the advice in a prerequisite line, never the requirements next to it:
// "( CS 3370 Recommended)", "[ ... recommended ]", a sentence that starts "Recommended:" / "It is (strongly)
// recommended" / "Also, it is highly recommended", and the one ,/;/and part that says "recommend"
// ("MKTG 3170 , ..., and University Advanced Standing; Senior Standing is recommended." keeps the MKTG courses).
export function stripRecommended(raw) {
  if (!raw || !/recommend/i.test(raw)) return raw;
  let s = raw;
  for (let k = 0; k < 3; k++) s = s.replace(/\([^()]*recommend[^()]*\)/gi, ' ').replace(/\[[^[\]]*recommend[^[\]]*\]/gi, ' ');
  const sentences = s.split(/(?<=\.)\s+/);
  const out = [];
  for (const sen of sentences) {
    if (!/recommend/i.test(sen)) { out.push(sen); continue; }
    if (/^\s*(?:also,?\s*)?(?:it is\s+)?(?:also\s+)?(?:strongly\s+|highly\s+)?recommended\b/i.test(sen)) continue;
    // split at ,/;/and outside parentheses, keeping the separators
    const parts = []; // [sep, segment]
    let depth = 0, seg = '', sep = '';
    for (let i = 0; i < sen.length; i++) {
      const ch = sen[i];
      if (ch === '(' || ch === '[') depth++;
      if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
      let m;
      if (depth === 0 && (ch === ',' || ch === ';')) { parts.push([sep, seg]); sep = ch; seg = ''; continue; }
      if (depth === 0 && (m = sen.slice(i).match(/^\s+and\s+/i)) && !/^\s+and\s*\//i.test(sen.slice(i))) { parts.push([sep, seg]); sep = ' and '; seg = ''; i += m[0].length - 1; continue; }
      seg += ch;
    }
    parts.push([sep, seg]);
    // "BIOL 1010 and CHEM 1110 recommended", "CS 3520 and CS 3380 recommended.": courses tied by "and" to the
    // advice are advice too
    const drop = parts.map(([, x]) => /recommend/i.test(x));
    for (let k = parts.length - 1; k > 0; k--) if (drop[k] && parts[k][0] === ' and ' && /^\s*[A-Z]{2,5} ?\d{4}[A-Z]{0,2}(?:\s+or\s+[A-Z]{2,5} ?\d{4}[A-Z]{0,2})*\s*$/.test(parts[k - 1][1])) drop[k - 1] = true;
    const kept = parts.filter((_, k) => !drop[k]);
    // the first kept part loses the separator that tied it to a dropped part
    out.push(kept.map(([p, x], k) => (k === 0 ? x : `${p} ${x}`)).join('').replace(/^\s*(?:,|;|and\b)\s*/i, ''));
  }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}
export function parseReqExpr(raw) {
  // drop advice ("CS 1030 recommended.", "( CS 3370 Recommended)"), keep the requirements around it
  raw = stripRecommended(raw);
  raw = raw.replace(/\bOR\b/g, 'or').replace(/\bAND\b/g, 'and');
  // "ENGL1010" -> "ENGL 1010"
  raw = raw.replace(/\b([A-Z]{2,5})(\d{4}[A-Z]{0,2})\b/g, '$1 $2');
  // "X; or Y; or Z" => top-level alternatives
  if (/;\s*or\b/i.test(raw)) {
    const parts = raw.split(/;\s*or\b/i).map(parseReqExpr);
    const exprs = parts.map((p) => p.expr).filter(Boolean);
    const flat = exprs.flatMap((e) => (e && e.or ? e.or : [e]));
    return { expr: flat.length > 1 ? { or: flat } : flat[0] ?? null, uncertain: parts.some((p) => p.uncertain), nonCourse: parts.some((p) => p.nonCourse) };
  }
  let s = ' ' + raw + ' ';
  let uncertain = false;
  s = s.replace(/\bwith (?:a |an )?(?:minimum |min\.? )?grade of [A-F][+-]?(?: or (?:higher|better))?/gi, ' ')
       .replace(/\b(?:a )?(?:minimum |min\.? )?grade of [A-F][+-]?(?: or (?:higher|better))?/gi, ' ')
       .replace(/\bor (?:higher|better|above)\b/gi, ' ');
  const tokens = [];
  const re = /\(|\)|,|;|\band\b|\bor\b|\b([A-Z]{2,5}) (\d{4}[A-Z]{0,2})\b|[^(),;]+?(?=\(|\)|,|;|\band\b|\bor\b|\b[A-Z]{2,5} \d{4}|$)/g;
  let m;
  while ((m = re.exec(s))) {
    const t = m[0];
    if (!t.trim()) continue;
    if (m[1]) tokens.push({ k: 'code', v: fixCode(`${m[1]} ${m[2]}`) });
    else if (t === '(' || t === ')') tokens.push({ k: t });
    else if (t === ',' ) tokens.push({ k: ',' });
    else if (t === ';') tokens.push({ k: 'and' });
    else if (/^and$/i.test(t)) tokens.push({ k: 'and' });
    else if (/^or$/i.test(t)) tokens.push({ k: 'or' });
    else tokens.push({ k: 'text', v: t.trim() });
  }
  let nonCourse = tokens.some((t) => t.k === 'text' && /[a-z]/i.test(t.v) && !/^(both|either|all|one|of|the|following|completion|completed?|equivalent|and|courses?)$/i.test(t.v));
  let i = 0;
  function level() {
    const terms = [], seps = [];
    while (i < tokens.length) {
      const t = tokens[i];
      if (t.k === ')') { i++; break; }
      if (t.k === '(') { i++; const sub = level(); if (sub) terms.push(sub); continue; }
      if (t.k === 'code') { terms.push(t.v); i++; continue; }
      if (t.k === 'text') { terms.push(null); i++; continue; } // non-course condition
      seps.push({ k: t.k, at: terms.length }); i++;
    }
    return combine(terms, seps);
  }
  function combine(terms, seps) {
    // drop non-course terms; if a non-course term was joined by "or", the requirement is
    // waivable (e.g. "or instructor approval"); we keep the course side for planning.
    const kinds = new Set(seps.filter((x) => x.k !== ',').map((x) => x.k));
    let out;
    if (kinds.size === 2) {
      // "A or B and C": treat "and" as the weaker binding => (A or B) and C
      if (terms.filter(Boolean).length > 1) uncertain = true;
      const groups = [[]];
      const ordered = [];
      for (let k = 0; k < terms.length; k++) { ordered.push(terms[k]); const sp = seps.find((x) => x.at === k + 1); if (sp && k < terms.length - 1) ordered.push(sp.k); }
      for (const o of ordered) { if (o === 'and' || o === ',') groups.push([]); else if (o !== 'or') groups[groups.length - 1].push(o); }
      out = mk('and', groups.map((g) => mk('or', g)));
    } else if (kinds.has('or')) out = mk('or', terms);
    else out = mk('and', terms);
    return out;
  }
  function mk(op, arr) {
    const a = arr.filter((x) => x !== null && x !== undefined);
    const flat = [];
    for (const x of a) if (x && typeof x === 'object' && x[op]) flat.push(...x[op]); else flat.push(x);
    const uniq = [...new Map(flat.map((x) => [JSON.stringify(x), x])).values()];
    if (!uniq.length) return null;
    if (uniq.length === 1) return uniq[0];
    return { [op]: uniq };
  }
  const expr = level();
  return { expr, uncertain, nonCourse };
}

// A course's own code inside its requirement: "or MUSC 1110" (an or-branch that is the course itself)
// is always met, so that whole or-group goes; a bare self-reference is dropped.
export function dropSelf(expr, self) {
  if (!expr) return null;
  if (typeof expr === 'string') return expr === self ? null : expr;
  if (expr.or) {
    if (expr.or.includes(self)) return null;
    const a = expr.or.map((x) => dropSelf(x, self)).filter(Boolean);
    return a.length === 0 ? null : a.length === 1 ? a[0] : { or: a };
  }
  const a = expr.and.map((x) => dropSelf(x, self)).filter(Boolean);
  return a.length === 0 ? null : a.length === 1 ? a[0] : { and: a };
}

// ---------- gates, grades and worded prerequisites ----------
// A letter grade named as a minimum: "minimum grade of C-", "with a B- or higher", "a C or better", 'minimum of a "C"'.
export function gradeIn(s) {
  if (!s) return null;
  const t = s.replace(/[“”"']/g, '');
  const m = t.match(/\b(?:minimum|min\.?)\s+(?:grade\s+)?(?:of\s+)?(?:an?\s+)?(?:grade\s+)?(?:of\s+)?([A-D][+-]?)(?![A-Za-z])/) ||
    t.match(/\bgrade\s+(?:of\s+)?(?:an?\s+)?([A-D][+-]?)(?![A-Za-z])\s*(?:or\s+(?:higher|better|above))?/i) ||
    t.match(/\b(?:with\s+)?(?:an?\s+)?([A-D][+-]?)(?![A-Za-z])\s+(?:grade\s+)?or\s+(?:higher|better|above)\b/);
  return m ? m[1].toUpperCase() : null;
}
// Program admission ("Acceptance into ASN/BS Nursing program", "Matriculation into Civil Engineering Program",
// "formally admitted into the BSW program") and University Advanced Standing gates.
const ADMIT_GATE = /\b(?:acceptance|accepted|admission|admitted|admittance|matriculat(?:ion|ed)|enrollment)\b[^.;]{0,30}?\b(?:in(?:to)?|to)\b[^.;]{0,120}?(?:\bprograms?\b|\binstitute\b|\bemphasis\b|\bcohort\b|\bdegree\b|\bmajor\b|\bB-?Arch\b|\bBFA\b|\bBSW\b|\bASN\b|\bBSN\b|\bMPAS\b|\bAAS\b)|\bprogram (?:acceptance|admission)\b|\bmatriculat(?:ion|ed)\b(?! (?:requirements?|exam))/i;
const STANDING_GATE = /\badvanced standing\b/i;
// words about what to finish FOR admission, never a class that needs it: "Matriculation Courses", "Required for
// Matriculation", "must complete all ... courses ... before they are formally admitted into ..."
const FOR_ADMIT = /\bmatriculation courses?\b|\b(?:required )?for (?:matriculation|admission)\b|\bcomplete\b(?:[^.;]|\.\d)*\bbefore (?:they|students?|you) (?:are|is) (?:formally )?(?:admitted|accepted|matriculated)\b[^.;]*/gi;
// the gate a prereq text names (an undergraduate course listed with a "Graduate course: Admission to ..." twin is not gated)
// The page's "Matriculation Requirements" / "Admission Requirements" section (what a student must finish
// before applying to a limited-entry program): { text, codes, minGrade? } or null.
export function matriculationSection(html) {
  // (the words may sit in a <span>, or in a paragraph of their own: Secondary Education Licensure)
  const i = html.search(/<h[2-4][^>]*>(?:\s|<[^>]+>)*(?:Program )?(?:Matriculation|Admissions?) Requirements?\b|<p[^>]*>(?:\s|<(?!\/?p\b)[^>]+>)*Matriculation Requirements?:?(?:\s|<(?!\/?p\b)[^>]+>)*<\/p>/i);
  if (i < 0) return null;
  const rest = html.slice(i);
  // (a smaller heading about the same thing doesn't end it: "Secondary Education Requirements" for the teacher programs,
  // "Dance Department Matriculation Requirements")
  let j = -1;
  for (const m of rest.slice(5).matchAll(/<h[2-4][^>]*>([\s\S]*?)<\/h[2-4]>|id="[a-z]+textcontainer"/g)) {
    if (/^(?:Secondary Education|[A-Z]\w+ Department Matriculation) Requirements?$/i.test(text(m[1] || ''))) continue;
    j = m.index; break;
  }
  const sec = rest.slice(0, j < 0 ? 20000 : j + 5).replace(/<[^>]*$/, ''); // no half tag at the cut
  const t = text(sec.replace(/<(?:br|p|li|tr|div)[^>]*>/gi, ' ')).replace(/^(?:Program )?(?:Matriculation|Admissions?) Requirements?[\s:]*/i, '');
  // "Matriculation Requirements" with only a second heading under it ("Admission Requirements"): that one's words
  if (!t) return j < 0 ? null : matriculationSection(rest.slice(j + 5));
  const g = gradeIn(t);
  return { text: t.length > 1500 ? t.slice(0, 1499).trimEnd() + '…' : t, codes: [...new Set(codesIn(sec))], ...(g ? { minGrade: g } : {}) };
}
export function gateOf(s) {
  if (!s) return null;
  const t = s.replace(/\bGraduate course:[\s\S]*$/i, '').replace(FOR_ADMIT, '');
  const adm = t.match(ADMIT_GATE);
  if (adm) return { gate: 'admission', text: sentenceAround(t, adm.index) };
  const st = t.match(STANDING_GATE);
  if (st) return { gate: 'advanced-standing', text: 'University Advanced Standing' };
  return null;
}
const sentenceAround = (t, i) => {
  const a = Math.max(t.lastIndexOf(';', i), t.lastIndexOf('.', i), t.lastIndexOf(',', i)) + 1;
  const rest = t.slice(i);
  const e = rest.search(/[;.]|,\s*(?:and\s+)?(?:University|[A-Z]{2,5} \d{4})/);
  return t.slice(a, e < 0 ? undefined : i + e).trim().replace(/^and\s+/i, '');
};
// The parts of a prerequisite written in words (no course code): "completion of a university-level statistics
// course with a minimum C or higher", "University Advanced Standing", "instructor approval".
export function wordsIn(s) {
  if (!s) return [];
  const parts = s.replace(/\bGraduate course:[\s\S]*$/i, '').split(/\s*(?:[;,]|\.\s|\.$|\band\b(?=\s+(?:University|completion|admission|acceptance|matriculation|instructor|department|declared|senior|junior)))\s*/i);
  return [...new Set(parts.map((p) => p.trim().replace(/^(?:and|or)\s+/i, '').replace(/\.$/, '').trim())
    .filter((p) => p && !/\b[A-Z]{2,5} ?\d{4}[A-Z]{0,2}\b/.test(p) && /[a-z]{3}/i.test(p) && !/^(?:both|either|all|one|each)(?: of)?(?: the following)?$/i.test(p)
      && !/^(?:each )?with (?:a )?(?:minimum )?grade/i.test(p) && !/^(?:a )?(?:minimum )?grade of [A-F]/i.test(p) && !/^or (?:higher|better)$/i.test(p)))];
}

// The hand-entered readings on one course (also used offline on stored courses: scripts/apply-readings.mjs).
export const readByHand = (code, c) => applyReadings(code, c, (f) => parseReqExpr(c[f === 'prereqs' ? 'prereqText' : 'precoreqText']).uncertain);

export function parseCourseXml(xml, self = null) {
  const html = decode((xml.match(/<!\[CDATA\[([\s\S]*?)\]\]>/) || [, ''])[1]);
  if (!html.trim()) return null;
  self ??= (xml.match(/<course code="([^"]+)"/) || [, null])[1];
  const title = text((html.match(/detail-title[^>]*>([\s\S]*?)<\/span>/) || [, ''])[1]).replace(/\.$/, '');
  const hrsT = text((html.match(/detail-hours_html[^>]*>([\s\S]*?)<\/span>/) || [, ''])[1]);
  const hm = hrsT.match(/(\d+(?:\.\d+)?)(?:\s*-\s*(\d+(?:\.\d+)?))?/);
  const extra = (html.match(/<div class="courseblockextra[^"]*">([\s\S]*?)<\/div>/) || [, ''])[1];
  const lines = extra.split(/<br\s*\/?>/i).map(text).filter(Boolean);
  const out = { title, credits: hm ? +hm[1] : null };
  if (hm && hm[2]) out.creditsMax = +hm[2];
  const notSelf = (list) => [...new Set(list)].filter((c) => c !== self);
  for (const ln of lines) {
    let m;
    if ((m = ln.match(/^Pre-? ?or Co-?requisites?(?:\(s\))?:\s*(.*)$/i))) {
      out.precoreqText = m[1];
      const p = parseReqExpr(m[1]); out.precoreqs = dropSelf(p.expr, self); if (p.uncertain) out.uncertain = true;
      // the courses that must come before or with this one, at the top level ("BIOL 1615"); the planner can
      // bundle a pair that names each other (THEA 1513 <-> THEA 1514) instead of waiting forever
      const top = out.precoreqs == null ? [] : typeof out.precoreqs === 'string' ? [out.precoreqs] : (out.precoreqs.and || []).filter((x) => typeof x === 'string');
      if (top.length) out.preco = top;
    } else if ((m = ln.match(/^Prerequisites?(?:\(s\))?:\s*(.*)$/i))) {
      // some lines carry both: "Prerequisite(s): X. Corequisite(s): Y"
      const [pre, co] = m[1].split(/\s*Co-?requisites?(?:\(s\))?:\s*/i);
      out.prereqText = pre;
      const p = parseReqExpr(pre); out.prereqs = dropSelf(p.expr, self); if (p.uncertain) out.uncertain = true; if (p.nonCourse) out.prereqNonCourse = true;
      if (co) { out.coreqText = co; out.coreqs = notSelf(codesIn(co)); }
    } else if ((m = ln.match(/^Co-?requisites?(?:\(s\))?:\s*(.*)$/i))) {
      out.coreqText = m[1]; out.coreqs = notSelf(codesIn(m[1]));
    }
  }
  // worded prerequisites, their grade minimum, and an admission / Advanced Standing gate
  if (out.prereqNonCourse) { const w = wordsIn(stripRecommended(out.prereqText)); if (w.length) out.prereqWords = w; }
  const g = gradeIn(out.prereqText);
  if (g) out.prereqMinGrade = g;
  const gate = gateOf(stripRecommended(out.prereqText)) || gateOf(stripRecommended(out.precoreqText));
  if (gate) { out.gate = gate.gate; out.gateText = gate.text; }
  // sentences read by hand (major conditions, any-of lists): scripts/lib/readings.mjs. Last, as apply-readings.mjs
  // puts them into stored data: a fresh read then gives the stored entry key for key (the grade and the gate above
  // come from the sentence's text, which a reading never changes).
  readByHand(self, out);
  return out;
}

// Every class on one subject's catalog page, as { code: the same entry parseCourseXml gives }.
export function parseSubjectPage(html) {
  const out = {};
  for (const block of html.split(/<div class="courseblock">/).slice(1)) {
    const code = text((block.match(/detail-code[^>]*>([\s\S]*?)<\/span>/) || [, ''])[1]).replace(/\.$/, '');
    if (!/^[A-Z]{2,5} \d{3,4}[A-Z]{0,3}$/.test(code) || code in out) continue;
    out[code] = parseCourseXml(`<course code="${code}"><![CDATA[${block.replace(/\]\]>/g, '')}]]></course>`, code);
  }
  return out;
}

// ---------- fetching ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let OFFLINE = false;
export const setOffline = (v) => { OFFLINE = v; };
export async function get(url, cacheDir, key, delay) {
  if (cacheDir) {
    try { return await readFile(join(cacheDir, key), 'utf8'); } catch {}
  }
  if (OFFLINE) throw new Error(`offline: ${key} not in cache`);
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
      const body = await res.text();
      if (cacheDir) { await mkdir(cacheDir, { recursive: true }); await writeFile(join(cacheDir, key), body); }
      await sleep(delay);
      return body;
    } catch (e) { last = e; await sleep(delay * (attempt + 2)); }
  }
  throw last;
}

// One course from the catalog's course API. `base` is the catalog root for a catalog year
// (archives live at /archives/<year>/ and have their own course API with that year's text).
// `store` (optional) is a shared { code: course|null } map so each course is fetched once.
// `subjects` (optional Map): read the class from its subject's catalog page instead (/courses/ece/, one request
// per subject). The unattended refresh uses this: catalog.uvu.edu/robots.txt disallows /ribbit/ (the course API)
// to robots and allows the subject pages, which print the same blocks.
export async function fetchCourse(code, { base = CATALOG, cacheDir = null, delay = 400, store = null, subjects = null } = {}) {
  if (store && code in store) return store[code];
  if (subjects) {
    const subj = code.split(' ')[0];
    if (!subjects.has(subj)) {
      let page = {};
      try { page = parseSubjectPage(await get(`${base}/courses/${subj.toLowerCase()}/`, cacheDir, `subject-${subj}.html`, delay)); }
      catch (e) { if (!/HTTP 404/.test(e.message)) throw e; } // no page for this subject: its classes have no entry
      subjects.set(subj, page);
    }
    const c = subjects.get(subj)[code] ?? null;
    if (store) store[code] = c;
    return c;
  }
  const key = `course-${code.replace(/\s/g, '_')}.xml`;
  let xml;
  try { xml = await get(`${base}/ribbit/?page=getcourse.rjs&code=${encodeURIComponent(code)}`, cacheDir, key, delay); }
  catch (e) {
    if (!OFFLINE || !cacheDir) throw e;
    // offline: a code the old parser never asked for may sit in another year's cache; else no entry
    for (const y of await readdir(dirname(cacheDir)).catch(() => [])) {
      try { xml = await readFile(join(dirname(cacheDir), y, key), 'utf8'); break; } catch {}
    }
    if (!xml) { if (store) store[code] = null; return null; }
  }
  const c = parseCourseXml(xml, code);
  if (store) store[code] = c;
  return c;
}

// Every course code a parsed program mentions (requirements + sample plan).
export function programCodes(items, gradPlan) {
  const codes = new Set();
  for (const it of items) {
    if (it.type === 'course') { codes.add(it.code); it.alts.forEach((c) => codes.add(c)); }
    if (it.type === 'choice') it.options.forEach((o) => { o.codes.forEach((c) => codes.add(c)); (o.alts || []).forEach((c) => codes.add(c)); });
  }
  for (const t of gradPlan) for (const x of t.items) {
    if (x.code) codes.add(x.code);
    (x.alts || []).forEach((c) => codes.add(c));
    (x.with || []).forEach((c) => codes.add(c));
  }
  return codes;
}

export function programName(html, fallback = '') {
  return text((html.match(/<h1[^>]*class="page-title"[^>]*>([\s\S]*?)<\/h1>/) || html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [, fallback])[1]);
}

// Parse one program page into its JSON (courses fetched through `getCourse(code)`). Shared by
// fetch-program (one page) and fetch-all (every page). Returns { prog, req, missing, typos }.
export async function buildProgram(html, { id, name, url, catalogYear = null, getCourse }) {
  const typos = (typoLog = new Set());
  crossLog = {};
  const req = parseRequirements(html);
  const gradPlan = parseGradPlan(html);
  typoLog = null;
  const coreFrom = spliceCore(req.items, gradPlan);
  const codes = programCodes(req.items, gradPlan);
  const courses = {}, missing = [];
  for (const code of [...codes].sort()) {
    const c = await getCourse(code);
    if (c) courses[code] = c; else missing.push(code);
  }
  // a cross-listed code with no entry of its own ("BIOL/CHEM 3620") borrows its twin's entry
  for (const [a, b] of Object.entries(crossLog)) {
    if (!courses[a] && courses[b]) { courses[a] = { ...courses[b], code: a, crossListed: b }; missing.splice(missing.indexOf(a), 1); }
    if (!courses[b] && courses[a]) { courses[b] = { ...courses[a], code: b, crossListed: a }; if (missing.includes(b)) missing.splice(missing.indexOf(b), 1); }
  }
  fillCredits(req.items, courses);
  splitPlanPairs(gradPlan, courses);
  altCredits(req.items, gradPlan, courses);
  nameChoices(req.items, gradPlan, courses);
  openLists(req.items, gradPlan);
  linkPlan(req.items, gradPlan);
  languageNotes(req.items);
  const adm = admissionInfo(html, req.items, courses, gradPlan, matriculationSection(html));
  const prog = {
    id, name: programName(html, name), url, ...(catalogYear ? { catalogYear } : {}), fetched: new Date().toISOString().slice(0, 10),
    totalCredits: req.total, requirements: req.items, gradPlan, courses,
    ...(missing.length ? { missingCourses: missing } : {}),
    ...(req.totalFrom ? { totalFrom: req.totalFrom } : {}),
    ...(req.extra ? { otherTables: req.extra } : {}),
    ...(req.entry ? { entryRequirements: req.entry } : {}),
    ...(coreFrom ? { coreFrom } : {}),
    ...(typos.size ? { typos: [...typos] } : {}),
    ...adm,
  };
  return { prog, req, missing, typos: [...typos] };
}

export async function fetchProgram(url, id, { cacheDir = null, delay = 400, base = CATALOG, store = null, html = null } = {}) {
  html = html ?? await get(url, cacheDir, `program-${id}.html`, delay);
  await checkTypos({ base, cacheDir, delay });
  const { prog } = await buildProgram(html, {
    id, name: id, url,
    getCourse: async (code) => {
      const fresh = !(store && code in store);
      const c = await fetchCourse(code, { base, cacheDir, delay, store });
      if (fresh) process.stderr.write('.');
      return c;
    },
  });
  return prog;
}

// ---------- CLI ----------
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
  const cacheDir = opt('--cache');
  const delay = +(opt('--delay') ?? 400);
  const [url, id] = args;
  if (!url || !id) { console.error('Usage: node scripts/fetch-program.mjs <catalog-program-url> <id> [--cache dir] [--delay ms]'); process.exit(1); }
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const prog = await fetchProgram(url, id, { cacheDir, delay });
  const out = join(root, 'data', 'programs', `${id}.json`);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, JSON.stringify(prog, null, 1) + '\n');
  const n = Object.keys(prog.courses).length;
  const unc = Object.entries(prog.courses).filter(([, c]) => c.uncertain).map(([k]) => k);
  console.log(`${prog.name}: ${prog.requirements.length} requirement rows, ${n} courses, ${prog.gradPlan.length} plan terms -> ${out}`);
  if (unc.length) console.log('Uncertain prereq logic:', unc.join(', '));
  if (prog.missingCourses) console.log('No catalog entry:', prog.missingCourses.join(', '));
}
