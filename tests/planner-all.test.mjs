// Run: node --test tests/planner-all.test.mjs
// Plans EVERY program in both catalog years (empty start, 16-credit cap) and checks each plan:
//   - no semester over the cap (unless it holds one single item bigger than the cap)
//   - no prerequisite placed before its prereqs (pre-or-co may share the semester; coreqs MUST share it)
//   - every required unit placed (each course once; choices / Gen Ed / electives get their credits)
//   - semesters <= ceil(credits / 12) + 2 (programs whose data is at fault go in ALLOW, with the reason)
// PLAN_REPORT=1 prints the semester-count distribution and the worst plans.
// Plans use the same extra data as the site: out-of-program prereqs (prereq-courses.json, "Needed first"
// boxes), Gen Ed lists and course seasons (seasons.json, a preference).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makePlan } from '../js/planner.js';
import { allPrograms, checkPlan, START, CAP } from './lib/plans.mjs';

// Programs allowed over the semester bound because the catalog data itself forces it: id -> reason.
const ALLOW = {
  'military-science-minor': 'MILS 1200 -> 1210 -> 2200 -> 2210 -> 3200 -> 3210: a six-course chain, one per semester',
  'client-accounting-and-advisory-services-undergraduate-certificate': 'ACC 2110 -> ACC 2250 -> ACC 3250 -> ACC 4250: a four-course chain, one per semester',
  // admission cohorts that follow the catalog's own part-time sample plan (6-7 terms for 30 credits)
  'education-higher-leadership-med': 'cohort runs the catalog sample plan: 6 terms for 30 credits',
  'mathematics-education-ms': 'cohort runs the catalog sample plan: 7 terms for 30 credits',
  'collaborative-piano-chamber-music-certificate-proficiency':'MUSC 3730R (accompanying ensemble) is required 6 times, one enrollment per semester',
  // seasons (UVU class schedules): a chain of classes each run in one semester only, so the plan waits
  'applied-artificial-intelligence-ms': 'CS 6470 runs in Fall only; TECH 6750 (Spring) comes first in the cohort',
  'education-applied-behavioral-analysis-med': 'EDAB cohort classes run in fixed semesters (6030/6100 Fall, 6040/6050 Spring, 6070/6220 Fall)',
  'school-counseling-med': 'EDCO classes run in fixed semesters (6080/6100/6050/6060 Fall, 6030/6070/6710 Spring)',
  'dance-ballet-emphasis-bfa': 'DANC 3630 (Fall) -> 4350 (Fall only) -> 4360 (Spring only), then the DANC 3270R coreq block',
  // seasons as a rule (2026-10-22): Summer-only classes get their Summer, chains wait for their season
  'marketing-graduate-certificate': 'MKTG 6600 -> 6620 -> 6640 (Summer only) -> 6660: a four-course chain, one per term',
  'marriage-family-therapy-ma': 'MFT 6220/6500, 6400 run in Summer only; MFT 6900R-6940R practicum one per term',
  'master-social-work-advanced-standing-msw': 'SW 6490 -> SW 6491 both run in Summer only (two Summers)',
};

const results = [];
for (const f of allPrograms()) {
  test(`plan: ${f.key}`, () => {
    const model = f.model();
    const plan = makePlan(model, new Set(), { start: START, maxCredits: CAP });
    const total = plan.creditsLeft;
    const bound = Math.ceil(total / 12) + 2;
    const n = plan.semesters.length;
    const maxSem = Math.max(0, ...plan.semesters.map((s) => s.credits));
    const probs = checkPlan(model, plan);
    results.push({ key: f.key, n, total, bound, maxSem, probs: probs.length, warnings: plan.warnings.length });
    assert.deepEqual(probs, [], f.key);
    if (n > bound && !ALLOW[f.id]) assert.fail(`${f.key}: ${n} semesters for ${total} credits (bound ${bound})`);
  });
}

test('report', { skip: !process.env.PLAN_REPORT }, () => {
  const dist = {};
  for (const r of results) dist[r.n] = (dist[r.n] || 0) + 1;
  console.log('programs', results.length, 'semester-count distribution', JSON.stringify(dist));
  console.log('over bound', results.filter((r) => r.n > r.bound).length, 'with problems', results.filter((r) => r.probs).length, 'over cap', results.filter((r) => r.maxSem > CAP).length);
  const worst = results.slice().sort((a, b) => (b.n - b.bound) - (a.n - a.bound) || b.n - a.n).slice(0, 10);
  for (const r of worst) console.log(`  ${r.key}: ${r.n} sem, ${r.total} cr (bound ${r.bound}), max ${r.maxSem}/sem, ${r.probs} problems, ${r.warnings} warnings`);
});
