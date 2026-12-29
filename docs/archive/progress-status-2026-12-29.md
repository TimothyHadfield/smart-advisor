# Rows moved out of progress.md on 2026-12-29 (full text)

## Status rows
| Area | State | Notes |
|---|---|---|
| Math placement | live 2026-12-28 | Plans assume the student starts in the program's first math class (rule: `firstMath` in planner.js, in words in `docs/class-order-plan.md`). Line + undo button in the plan's summary (`#mathLine`, `setMath`), answer saved in `settings.intro.math`; a lower math class taken, moved or locked switches it off (`needsEarlierMath`). `buildModel` opt `mathPlacement` (default off: scripts and old tests; the site passes it). Electrical / Computer / Software BS 9 → 8 semesters from a Fall start. Tests `math-placement.test.mjs` (7), `math-placement.e2e.mjs` (6) |
| Review fixes | live 2026-12-28 (dd1843b, 3ed3298, third push) | Student teaching last (`lastWait`); retake below the admission grade; a pick row waits until one of its classes can be taken; "one of each" corequisites (`coreqExpr`, ballet BFA 12 → 8); list names (`nameChoices` in post.mjs); plan-row short names; "Program not found" + picker for a bad link or vanished program (`lostMajor`). `check-order` covers pick rows and both Fall and Spring starts. Tests `plan-gates`, `choice-names`. Rules and **which plans run longer than UVU's sample, and why** → `docs/class-order-plan.md` |
| "At least N of" | live 2026-12-28 | `3 of (A \| B ...)` in `scripts/lib/readings.mjs` (`atLeast`): stored as and / or plus `n`, `of` for showing. CIVE 4810 needs 3 of 6 (Civil BS 9 semesters from Fall and Spring). "MATH 1050 or higher" is met by a higher math class the program requires (`mathRow`: Forensic Investigation 9 → 8). A new counting sentence fails `at-least.test.mjs` until it is read. Credit counts ("6 credits of upper-division biology") still aren't checked: BIOL 4550, ENVT / GEO 4820R, SPAN 4900 |
| Hypothetical grades + GPA | built 2026-11-19 | `#hgReset`, `#xGpa`, class sheet `#clsHg`; saved `settings.hgrade[major]`; UVU pluses are .4 (`GPA_SCALE`). Full row → `docs/archive/progress-status-2026-12-01.md` |
| IP grade lock fix | live 2026-11-19 (7eff87b) | `auditLock()` in classes.js locks only a grade equal to the audit's own letter (`settings.agrade[major]`). Full row → `docs/archive/progress-status-2026-12-01.md` |
| Lab grades | live 2026-11-19 (1eb80c8) | `gradeParts`/`partTag`/`setTag`: `.gr` top = class, `.lgr` bottom = lab; hgrade keyed by unit id. Test `hgrade.e2e.mjs` (4). Full row → `docs/archive/progress-status-2026-12-01.md` |
| View submitted audit | live 2026-11-19 (1eb80c8) | `js/auditfile.js`: IndexedDB `smart-advisor-files` (ArrayBuffer, device only); `#pfAudit` in `#pfDlg`. Test `auditfile.e2e.mjs` (2). Full row → same archive file |
| README + GitHub profile | live 2026-10-22 | README has flowchart, plan and schedule screenshots (d7790d4); dark-mode flowchart shot (0545f60) is used on Tim's GitHub profile README (repo TimothyHadfield/TimothyHadfield, manager's work) |

## NOT verified
- Trust slice (12-15): headless WebKit only. `reports.html` with Tim's real sign-in not tried; no report ever sent to the live database; anonymous creates can't be limited on the server (abuse could use up the Spark quota). Refresh: first one published 12-16. Left as found, for Tim: the 2025-26 Digital Cinema AAS and certificate plan one class twice (DGM 2320 and its new number DCPR 2400), and their Cinematography box reads "DCPR 2410L" with no title. Full text → `docs/archive/progress-status-2026-12-28.md`.
- Hypothetical grades (11-19): headless WebKit only (393×659 light + dark, 1280×800, made-up audit). `audit.js` gradeInfo + `rules.js` still hold the old 3.3/2.3/1.3 table (hue + min-grade order only, no GPA math; left alone). Choice (pick-N) boxes take no hypothetical grade. % ranges are the common scale, not a UVU rule.

## Round 2: details (2026-12-29)
Program files whose plan is longer than UVU's own sample plan (`node tests/check-samples.mjs --list`; 861 of 866 files have a sample):

| Start | Before | Now | By | Near-empty semester, before / now |
|---|---|---|---|---|
| Fall | 185 | 137 (current catalog 58, bachelor's 22) | +1: 119, +2: 14, +3: 3, +4: 1 | 214 / 181 |
| Spring | 230 | 167 (current catalog 71, bachelor's 42) | +1: 146, +2: 17, +3: 3, +4: 1 | 225 / 198 |

Why the rest are longer (Fall / Spring): 16-credit limit 57 / 65; a class that runs in one season 39 / 58; a prerequisite UVU's sample leaves out 20 / 19; prerequisite chain 11 / 11; several together 8 / 12; admission or Advanced Standing 2 / 2. Biggest left: 2025-26 collaborative piano chamber music certificate +4; 2025-26 aerospace technology management +3 (UVU's first "semester" is 45 credits); music technology certificate +3 Spring; Six Sigma certificate +3 Fall.

Speed on a fully loaded laptop, old vs new: Move sheet median 878 vs 1358 ms, worst 3478 vs 3457; one plan median 31 vs 407 ms, worst 2890 vs 2013.

Culinary Arts AAS and Physical Education Teacher BS have classes taken together that add up to more than 12 credits: at a 12-credit limit the set gets a semester of its own and the plan says "taken together, N credits".
