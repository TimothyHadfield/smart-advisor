// Hypothetical grades + GPA beside Explore (headless WebKit as an iPhone 15 and a 1280px laptop; Playwright from
// ~/.claude/tools). Made-up classes only.
//   1. serve the repo:   python -m http.server 8137 --bind 127.0.0.1
//   2. run:              node --test tests/hgrade.e2e.mjs        (APP_URL=... for another address)
// Tim, 2026-11-19: "Could you show somewhere in the flowchart section the user's current GPA, and also hypothetical GPA
// if they put in hypothetical grades in future classes (which you can if you click on that class and then select a
// specific grade (show the normal % that correlate with each grade aswell, and the GP that corelates with that letter.
// Make a button next to the "explore" where you can reset the hypothetical grades aswell."
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';

const { webkit, devices } = createRequire(join(homedir(), '.claude/tools/'))('playwright');
const APP = process.env.APP_URL || 'http://localhost:8137/';
const browser = await webkit.launch({ headless: true });
after(() => browser.close());

const KEY = 'smart-advisor:v1';
const EE = 'electrical-engineering-bs';
const SEED = {
  plan: { programs: [EE], catalogYear: null },
  done: { [EE]: ['ENGL 1010', 'MATH 1210', 'MATH 1220', 'ECE 1000'] },
  grades: { [EE]: { 'ENGL 1010': 'A', 'MATH 1210': 'B+', 'MATH 1220': 'A-', 'ECE 1000': 'IP' } },
  settings: { max: 16, summers: false, start: null, grades: true, src: { [EE]: { 'MATH 1210': 'audit' } } },
};
async function page({ laptop = false, saved = SEED } = {}) {
  const ctx = await browser.newContext(laptop ? { viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' } : { ...devices['iPhone 15'], serviceWorkers: 'block' });
  await ctx.route(/gstatic\.com\/firebasejs/, (r) => r.abort());
  await ctx.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, [KEY, JSON.stringify(saved)]);
  const p = await ctx.newPage();
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(String(e)));
  await p.goto(APP);
  await p.click('#hmGo [data-go="flow"]');
  await p.waitForSelector('#main[data-tab="flow"] .box[data-id="MATH 1210"]');
  await p.waitForTimeout(300);
  return p;
}
const stored = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), KEY);
const box = (id) => `.box[data-id="${id}"]`;
const rect = (p, sel) => p.$eval(sel, (e) => e.getBoundingClientRect().toJSON());
const num = (s) => s.match(/\d\.\d\d/g).map(Number);
async function openBox(p, id) {
  await p.$eval(box(id), (b) => b.scrollIntoView({ block: 'center', inline: 'center' }));
  await p.click(box(id));
  await p.waitForSelector('#clsDlg[open]');
}

// Tim, 2026-11-19: "I have a IP Class that apparently has a grade that is locked from audit. This shouldn't be the
// case for IP classes, because the grade isn't official yet." An older import (no settings.agrade) where the student
// typed a grade on a class the audit had in progress this term: not locked. A past class's audit grade stays locked.
test('a grade typed on a class the audit had in progress is not locked; a past audit grade is', async () => {
  const d = new Date(), m = d.getMonth();
  const now = `${m <= 3 ? 'Spring' : m <= 6 || (m === 7 && d.getDate() < 20) ? 'Summer' : 'Fall'} ${d.getFullYear()}`;
  const saved = { ...SEED,
    grades: { [EE]: { ...SEED.grades[EE], 'ECE 1000': 'A' } },
    settings: { ...SEED.settings, src: { [EE]: { 'MATH 1210': 'audit', 'ECE 1000': 'audit' } }, when: { 'ECE 1000': now, 'MATH 1210': 'Fall 2024' } } };
  const p = await page({ saved });
  await openBox(p, 'ECE 1000');
  assert.equal(await p.$('#clsGrades .cls-glock'), null, 'not locked');
  assert.ok(await p.$('#clsGrades select'));
  await openBox(p, 'MATH 1210');
  assert.ok(await p.$('#clsGrades .cls-glock'), 'past audit grade locked');
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

// Tim, 2026-11-19: "I think somehow the cite doesn't count or show lab grades, which shouldn't be the case. If a class
// has a lab in it, put the lab grade on the bottom of the class block instead of at the top of it."
test('a class with a lab: the class grade on top, the lab grade at the bottom; both count in the GPA', async () => {
  const saved = { ...SEED,
    done: { [EE]: [...SEED.done[EE], 'PHYS 2210', 'PHYS 2215'] },
    grades: { [EE]: { ...SEED.grades[EE], 'PHYS 2210': 'B', 'PHYS 2215': 'A' } } };
  const p = await page({ saved });
  assert.equal(await p.textContent(`${box('PHYS 2210')} .gr:not(.lgr)`), 'B');
  assert.equal(await p.textContent(`${box('PHYS 2210')} .lgr`), 'A');
  // GPA: ENGL 1010 A, MATH 1210 B+, MATH 1220 A-, PHYS 2210 B (4 cr), PHYS 2215 A (1 cr) -> the lab counts
  const withLab = num(await p.textContent('#xGpa'))[0];
  const noLab = { ...saved, grades: { [EE]: { ...saved.grades[EE], 'PHYS 2215': '' } } };
  const q = await page({ saved: noLab });
  assert.ok(withLab > num(await q.textContent('#xGpa'))[0], 'the lab A raises the GPA');
  assert.deepEqual(p.errors, []);
  await p.context().close(); await q.context().close();
});

for (const laptop of [false, true]) {
  test(`${laptop ? 'laptop' : 'iPhone'}: GPA beside Explore; a future class takes a hypothetical grade (letter, %, points); Reset grades`, async () => {
    const p = await page({ laptop });
    // current GPA, right next to Explore and in view without scrolling; no Reset yet
    assert.ok(await p.isVisible('#xGpa'));
    const [now] = num(await p.textContent('#xGpa'));
    assert.ok(now > 3 && now < 4, `GPA ${now}`);
    assert.equal(await p.isVisible('#hgReset'), false);
    const g = await rect(p, '#xGpa'), c = await rect(p, '#chart');
    assert.ok(g.bottom <= c.top + 1 && g.top >= 0, 'above the chart, in view');
    // a class not taken: the picker lists every letter with its usual % and UVU's points (B+ = 3.4)
    await openBox(p, 'PHYS 2210');
    assert.ok(await p.isVisible('#clsHg'));
    // (folded behind one line until tapped, 2026-12-14)
    await p.click('#clsHg .hg-h');
    // Phys 1 + its lab: one grid for the class, one for the lab (Tim, 2026-11-19)
    assert.deepEqual(await p.$$eval('#clsHg .hg-grid', (g) => g.map((x) => x.querySelectorAll('[data-hg]').length)), [12, 12]);
    assert.deepEqual(await p.$$eval('#clsHg .hg-part', (g) => g.map((x) => x.textContent.replace(/\s+/g, ' '))), ['Class PHYS 2210', 'Lab PHYS 2215']);
    await p.click('#clsHg [data-p="1"][data-hg="B"]');
    assert.equal(await p.textContent(`${box('PHYS 2210')} .lgr`), 'B', 'the lab grade at the bottom of the box');
    assert.equal(await p.textContent(`${box('PHYS 2210')} .gr:not(.lgr)`), '');
    const lb = await rect(p, `${box('PHYS 2210')} .lgr`), bx = await rect(p, box('PHYS 2210'));
    assert.ok(lb.top > bx.top + bx.height / 2, 'on the bottom edge');
    await p.click('#clsHg [data-p="1"][data-hg="B"]');
    assert.equal(await p.textContent(`${box('PHYS 2210')} .lgr`), '');
    assert.equal((await p.textContent('#clsHg [data-hg="B+"]')).replace(/\s+/g, ''), 'B+87–89%3.4');
    assert.equal((await p.textContent('#clsHg [data-hg="A"]')).replace(/\s+/g, ''), 'A93–100%4.0');
    await p.click('#clsHg [data-hg="E"]');
    assert.equal(await p.getAttribute('#clsHg [data-hg="E"]', 'aria-pressed'), 'true');
    assert.equal((await stored(p)).settings.hgrade[EE]['PHYS 2210'], 'E');
    const [n2, h2] = num(await p.textContent('#xGpa'));
    assert.equal(n2, now, 'current GPA unchanged');
    assert.ok(h2 < now, `an E lowers it (${h2} < ${now})`);
    assert.equal(await p.textContent(`${box('PHYS 2210')} .gr`), 'E', 'the box shows the tried grade');
    // tap it again: none
    await p.click('#clsHg [data-hg="E"]');
    assert.equal(await p.isVisible('#hgReset'), false);
    await p.click('#clsHg [data-hg="A"]');
    assert.ok(num(await p.textContent('#xGpa'))[1] > now, 'an A raises it');
    // a class already taken with a grade: no picker; one in progress: has one
    await openBox(p, 'MATH 1220');
    assert.equal(await p.isVisible('#clsHg'), false);
    await openBox(p, 'ECE 1000');
    assert.ok(await p.isVisible('#clsHg'));
    // in progress: the tried grade sits next to its IP on the chart (Tim, 2026-11-19)
    await p.click('#clsHg [data-hg="B"]');
    assert.equal((await p.textContent(`${box('ECE 1000')} .gr`)).replace(/\s+/g, ' '), 'IP B');
    await p.click('#clsHg [data-hg="B"]');
    assert.equal(await p.textContent(`${box('ECE 1000')} .gr`), 'IP');
    await p.keyboard.press('Escape');
    await p.waitForTimeout(300);
    // Reset grades, next to Explore: back to the current GPA only, with Undo
    assert.ok(await p.isVisible('#hgReset'));
    const [x, r] = await Promise.all([rect(p, '#exploreBtn'), rect(p, '#hgReset')]);
    assert.ok(Math.abs(x.top - r.top) < 4 && r.left > x.left, 'beside Explore');
    await p.click('#hgReset');
    assert.equal(num(await p.textContent('#xGpa')).length, 1);
    assert.equal(await p.isVisible('#hgReset'), false);
    assert.deepEqual((await stored(p)).settings.hgrade[EE], {});
    assert.equal(await p.textContent(`${box('PHYS 2210')} .gr`), '');
    await p.click('#toastUndo');
    assert.equal(num(await p.textContent('#xGpa')).length, 2);
    // Explore = nothing personal: no GPA, no Reset
    await p.click('#exploreBtn');
    assert.equal(await p.isVisible('#xGpa'), false);
    assert.equal(await p.isVisible('#hgReset'), false);
    assert.equal(await p.textContent(`${box('PHYS 2210')} .gr`), '');
    // no page scroll sideways
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    assert.deepEqual(p.errors, []);
    await p.context().close();
  });
}
