// A tap counts even when the page changes under the finger.
//
// A browser makes a click only when press and release land on the same thing. A file or the account's answer that
// arrives in between redraws the screen: what was pressed moves away or is replaced, and the tap is lost. So a redraw
// that doesn't come from the student waits here until the finger is up: released() before a loaded file is handed on
// (js/app.js getJSON), whenReleased(fn) for the account's answers. Nothing pressed: both go on at once.

const HOLD_MS = 3000;  // a finger resting on the page holds a redraw this long at most
const CLICK_MS = 400;  // the click follows its release within this (none: a drag, or a release somewhere else)

// on(type, listener): where the events come from; early = what index.html saw before this file ran
export function pressGate(on, { early = null, hold = HOLD_MS, gap = CLICK_MS } = {}) {
  let down = false, timer = 0;
  const queue = [];
  const flush = () => {
    timer = 0; down = false;
    for (const fn of queue.splice(0)) try { fn(); } catch (e) { queueMicrotask(() => { throw e; }); }
  };
  const flushIn = (ms) => { clearTimeout(timer); timer = setTimeout(flush, ms); };
  const press = () => { down = true; flushIn(hold); };
  on('pointerdown', (e) => { if (e.isPrimary !== false && !e.button) press(); });
  on('pointerup', (e) => { if (down && e.isPrimary !== false) flushIn(gap); });
  on('pointercancel', (e) => { if (down && e.isPrimary !== false) flushIn(0); });
  // (heard before the button's own listener: what the tap itself draws isn't held, what waited comes after it)
  on('click', () => { if (down) { down = false; flushIn(0); } });
  if (early?.down) press();
  const whenReleased = (fn) => { if (down || queue.length) queue.push(fn); else fn(); };
  return { whenReleased, released: () => new Promise((go) => { whenReleased(go); }) };
}

const page = typeof window === 'undefined' ? null : window;
export const { whenReleased, released } = pressGate((type, fn) => page?.addEventListener(type, fn, true), { early: page?.saEarly });

// the button tapped before the site's code had started (index.html notes it), once: js/app.js answers it
export function earlyTap() {
  const s = page?.saEarly, b = s?.tap;
  if (!s) return null;
  s.off();
  s.tap = null;
  return b?.isConnected && b.getClientRects().length ? b : null;
}
