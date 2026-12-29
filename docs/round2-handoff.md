# Round 2 handoff (paused 2026-12-29)

Three separate pushes, in this order: (1) every plan against UVU's sample plan, (2) credits a semester up to 18, (3) names for vague rows. **Nothing of the three is pushed or live.** Local main was `ce87f02` when the work started; fetch first.

Worktrees under `C:/Users/timha/AppData/Local/Temp/claude/wt/`, all work committed there on local branches:

| Piece | Worktree | Branch | State |
|---|---|---|---|
| 1 | `smart-advisor-samples` | `samples` | code done; last tests to rerun |
| 2 | `smart-advisor-credits` | `samples-credits` | code written, tests never run |
| 3 | `smart-advisor-names` | `samples-names` | names and wiring written, browser never run |

`samples-credits` and `samples-names` both branch from `e1252c3`, the first commit of piece 1, without its later fixes.

## Numbers (measured 2026-12-29 with `node tests/check-samples.mjs --list`)
861 of 866 program files have a sample plan. Longer than UVU's own sample:

| Start | Before | Now | By | Near-empty semester, before / now |
|---|---|---|---|---|
| Fall | 185 | **137** (current catalog 58, bachelor's 22) | +1: 119, +2: 14, +3: 3, +4: 1 | 214 / 181 |
| Spring | 230 | **167** (current catalog 71, bachelor's 42) | +1: 146, +2: 17, +3: 3, +4: 1 | 225 / 198 |

Why the rest are longer (Fall / Spring): 16-credit limit 57 / 65; a class that runs in one season 39 / 58; a prerequisite UVU's sample leaves out 20 / 19; prerequisite chain 11 / 11; several together 8 / 12; admission or Advanced Standing 2 / 2.
Biggest left: 2025-26 collaborative piano chamber music certificate +4; 2025-26 aerospace technology management +3 (UVU's first "semester" is 45 credits); music technology certificate +3 Spring; Six Sigma certificate +3 Fall.

## Piece 1: `samples`
Done: `tests/check-samples.mjs`, `tests/samples.test.mjs` with `tests/fixtures/sample-lengths.json` (the guard), planner `tighten`. The first full unit run on `e1252c3` had 38 failures of 3764; their fixes are in the WIP commit:
- `js/planner.js`: `inOrder` (a lock or move keeps the order the plan had without it); `pairTakes` no longer changes the flowchart's prerequisites; new, a "Needed first" class whose own prerequisite is in a Gen Ed box goes after that box (ZOOL 1090 after Biology).
- `js/layout.js`: a layout hint that brings Biomedical Science back to 0 crossings.
- Tests: `wholeBlock` in `tests/lib/order.mjs` accepts a summer over 9 credits when UVU's own map has that whole block; `scripts/check-dropped.mjs` counts pairs and twins.

Tests now: moves-all 867 of 867 pass, but it started before the ZOOL 1090 change; chart-crossings 4 of 4 pass, also before that change; dropped and samples passed before both last changes. balance-all + class-order was **stopped before giving a result**. Browser suites passed on `e1252c3` only: moves, balance, minors, ui, seasons, math-placement, matric, short-titles, groups, semcolors, home (1 skipped), hypo, start, credit, application, flowbar.

Left:
1. Full unit suite (about 18 min, write TAP to a file): must be 0 failures. `node tests/check-order.mjs`: 0 clear findings.
2. The lengths above were measured after the ZOOL 1090 change and are the same as before; if they change, `node tests/check-samples.mjs --write` and update `docs/class-order-plan.md`. Add the `inOrder` and whole-summer rules there.
3. Time the Move sheet: plans with moves or locks now also build the plan without them (slower by reasoning, not timed; the slowest was 1.8 s under load before that).
4. Rerun the moves, balance, minors, ui and short-titles browser suites. Look at Digital Audio and Web Design at 393 px and laptop.
5. Fetch, push `HEAD:main`, check that live `js/planner.js` contains `inOrder`.

## Piece 2: `samples-credits`
Written: `js/plancap.js` (6 to 18, usual 16, a saved 19 to 21 still counts, graduates 17), "Max credits" beside the plan in `js/app.js` with UVU's limit linked through `js/sources.js`, the old gear setting removed, saved in the existing `settings.max`. UVU's page: 20 credits for undergraduates and 17 for graduates without approval.

Sweep of every program, Fall and Spring, caps 12, 13, 14, 15, 17 and 18, on the code before the piece 1 fixes: no class lost at any cap. Order findings: 4 at cap 12, 1 at cap 15 Spring (ZOOL 1090, fixed in piece 1 for that program), none at the others. The semesters over the limit are the whole summer blocks of the physician assistant and respiratory therapy programs.

Left:
1. Rebase on `samples`.
2. `tests/plan-cap.test.mjs`: the all-programs test calls `app.findings`, which does not exist. Use `checkOrder(m, plan, app.ctx(f.key))` with `CLEAR`, and `planFacts(plan, cap, m).overCap`. See it fail on the old code.
3. Cap 12: Culinary Arts AAS and Physical Education Teacher BS, both years, need classes taken together that are more than 12 credits, so the planner forces a class in with a warning, for Culinary out of order. Idea, not built: when nothing fits in `planOnce`, place the whole take-together set alone and say how many credits it is.
4. Never run: `plan-cap.e2e.mjs`, the edited flowbar and accounts suites, home, hypo, iphone, polish, math-placement, moves, minors, credit; the emulator suites (accounts, credit-sync, privacy, report, rules); screenshots; full unit suite. Then push and live check.

## Piece 3: `samples-names`
Written: `js/picknames.js` (the rules), hand names in `scripts/short-titles-hand.json` under `picks`, built into `data/short-titles.json` by `scripts/build-short-titles.mjs`, wired into `js/app.js` (chart box, plan row, Move, class sheet, Schedule, notes) and `js/fresh.js`.

Vague rows in the default Fall plans: 2151 of 8558 before. 78 after, and 38 more saying "1 of N classes"; some hand names were then shortened to fit, and the totals were not measured again.

`tests/pick-names.test.mjs`: **5 pass, 2 fail.**
- "no row says only the section name" lists three "1 of N classes" rows, which are allowed: `isVague` matches that wording, so the test must skip names starting "1 of ".
- "a name never promises more" flags "CS 4000-level class" in Computer Science BS: its pattern reads that as a class code. Exclude "-level".

Left:
1. Fix those two checks and see the test fail on the old code. Run `tests/short-titles.test.mjs`.
2. Rebase on piece 2 (both change `js/app.js` and `js/fresh.js`).
3. Browser: Business Management AS at 393 px and laptop; a tap on a named row shows its options; no name cut off; a one-class row follows Labels. short-titles, groups, moves, ui suites, then the full unit suite, push, live check.
4. Known gap: when the planner names one pick of a list in its own row, the list's other rows still count that class.

## After all three
- `progress.md` is at its 40 KB cap: move old rows to `docs/archive/`, then add these pieces and `tests/check-samples.mjs`. Short entry in `chat.md`. Fold this file in.
- Fast-forward local main, remove the three worktrees and branches.
- Report choices that can be redirected: "Max credits" beside the plan and gone from the gear, the 6 to 18 range, graduates 17, the "UVU limit: 20 credits" link, the new row names.

Limits given for this work: three separate pushes in this order; if a piece turns out to need a redesign, stop that piece and say so; crossing limits never go up; wait for 3 GB of free memory before browser suites (it was 0.7 GB at the pause, with another session's browsers open).
