// Credits a semester, the student's choice (Tim, 2026-12-29: "let students choose their credits per semester, up to
// 18"). Saved in settings.max, which the site always had: no new account field. Pure: js/app.js and Node tests.
import { UVU_LOAD } from './sources.js';

export const CAP = { least: 6, usual: 16, most: 18 };
// the site offered up to 21 until 2026-12-29: a number saved then still counts and stays on the list
const OLD_MOST = 21;

// the limit a plan is made with
export function capOf(saved, graduate = false) {
  const n = Number.isInteger(saved) && saved >= CAP.least && saved <= OLD_MOST ? saved : CAP.usual;
  return graduate ? Math.min(n, UVU_LOAD.graduate) : n;
}
// the numbers the plan's "Max credits" offers
export function capChoices(saved, graduate = false) {
  const most = graduate ? UVU_LOAD.graduate : CAP.most, now = capOf(saved, graduate);
  const list = Array.from({ length: most - CAP.least + 1 }, (_, i) => CAP.least + i);
  return now > most ? [...list, now] : list;
}
