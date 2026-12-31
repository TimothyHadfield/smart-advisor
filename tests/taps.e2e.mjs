// A tap counts even when the page changes under the finger (js/press.js): a file or the account's answer arrives between
// press and release, or the tap comes before the site's code has started. Headless WebKit, made-up classes.
//   serve the repo, then: APP_URL=... node --test tests/taps.e2e.mjs
//   (the account's answer: "a tap while another device's edit arrives" in account-sync.e2e.mjs)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';

const { webkit, devices } = createRequire(join(homedir(), '.claude/tools/'))('playwright');
const APP = process.env.APP_URL || 'http://localhost:8137/';
const browser = await webkit.launch({ headless: true });
after(() => browser.close());
const KEY = 'smart-advisor:v1', EE = 'electrical-engineering-bs';
const SAVED = { plan: { programs: [EE], catalogYear: null }, done: { [EE]: ['ENGL 1010', 'MATH 1210'] }, grades: { [EE]: { 'ENGL 1010': 'A', 'MATH 1210': 'B+' } }, settings: { max: 16, grades: true } };
const FLOW = '#hmGo [data-go="flow"]';

// hold = a file kept back until let() is called
async function open(view, hold) {
  const ctx = await browser.newContext({ ...view, serviceWorkers: 'block' });
  await ctx.route(/gstatic\.com\/firebasejs/, (r) => r.abort());
  let let_;
  const free = new Promise((r) => { let_ = r; });
  await ctx.route(hold, async (r) => { await free; await r.continue(); });
  await ctx.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [KEY, JSON.stringify(SAVED)]);
  const p = await ctx.newPage();
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(String(e)));
  return { p, let: let_ };
}
async function press(p, sel) {
  const b = await p.locator(sel).first().boundingBox();
  await p.mouse.move(b.x + b.width / 2, b.y + b.height / 4);
  await p.mouse.down();
}
const onFlow = (p) => p.waitForSelector(`#main[data-tab="flow"] .box[data-id="MATH 1210"]`, { timeout: 5000 }).then(() => true, () => false);

for (const [name, view] of [['phone', devices['iPhone 15']], ['laptop', { viewport: { width: 1280, height: 800 } }]]) {
  test(`${name}: the plan arrives between press and release on Home: the tap opens what was pressed`, async () => {
    const h = await open(view, /data\/programs\/electrical-engineering-bs\.json/), { p } = h;
    await p.goto(APP);
    const rowTop = async () => (await p.locator('#hmGo').boundingBox()).y; // (the row: a pressed button itself shrinks a little)
    const at = await rowTop();
    await press(p, FLOW);
    h.let();
    await p.waitForTimeout(1200); // (long enough for the plan to be drawn)
    assert.equal(await rowTop(), at, 'nothing moves under the finger');
    await p.mouse.up();
    assert.ok(await onFlow(p), 'the flowchart opened');
    await p.click('#back');
    await p.waitForSelector('#hmFacts #hmGrad'); // and Home was drawn once the finger was up
    assert.deepEqual(p.errors, []);
    await p.context().close();
  });

  test(`${name}: a finger that stays down doesn't stop the page for good`, async () => {
    const h = await open(view, /data\/programs\/electrical-engineering-bs\.json/), { p } = h;
    await p.goto(APP);
    await press(p, FLOW);
    h.let();
    await p.waitForSelector('#hmFacts #hmGrad', { timeout: 6000 });
    await p.context().close();
  });

  test(`${name}: a tap before the site's code has started is answered when it starts`, async () => {
    const h = await open(view, /js\/app\.js/), { p } = h;
    await p.goto(APP, { waitUntil: 'commit' });
    await p.waitForSelector(FLOW);
    await p.click(FLOW);
    await p.waitForTimeout(300);
    h.let();
    assert.ok(await onFlow(p), 'the flowchart opened');
    await p.click('#back');
    await p.waitForSelector('#main[data-tab="home"]'); // (once: it doesn't open again)
    await p.waitForTimeout(500);
    assert.equal(await p.getAttribute('#main', 'data-tab'), 'home');
    assert.deepEqual(p.errors, []);
    await p.context().close();
  });
}
