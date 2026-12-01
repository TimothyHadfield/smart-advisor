# Smart Advisor — progress (handoff for Claude)

## START HERE
_Last updated 2026-12-01 (Tim's four 10-22 picks + outside credit built; rows in Status). Details of D27+ in Decisions; full texts in `docs/archive/progress-decisions-2026-10-23.md`._ For Claude only; Tim doesn't read this. Catch-up authorizes nothing: only "Authorized next steps" below is approved work._
1. Read this file.
2. Read `direction.md` (Tim's intent; overrules everything).
3. Skim the last entries of `chat.md`. Previous long version of this file: `docs/archive/progress-2026-10-15.md`. Data endpoints: `docs/research.md`. Phase plan: `docs/phase1-plan.md`.
4. Accuracy work: `docs/accuracy-plan.md` (decisions D-A1..A11, wave 2 list), new data fields: `docs/data-format.md`.

## Goal right now
Public UVU advisor for any student: prereq flowchart + auto semester plan for all 541 majors/minors/certs, Wolverine Track audit import, Google accounts, section schedule builder with RMP ratings, Gen Ed class lists. All live; now polishing from Tim's field reports. Manager's queue puts Smart Advisor polish **before UVU spring 2027 registration** (Tim uses it himself; the date itself isn't checked).

## Status
| Area | State | Notes |
|---|---|---|
| Flowchart | live | `js/layout.js` layered (crossing reduction, elbows, separate tracks, labs folded, Gen Ed row below, semester colors, tap locks + cascade, grades red→green + Grades switch). Lines: D30/D31. Full row → archive c. Measure: `node scripts/chart-stats.mjs`; guard `tests/chart-crossings.test.mjs` |
| Auto plan | live | `js/planner.js` `makePlan`; 866/866 program files pass `tests/planner-all.test.mjs` (≤cap, prereq order, all placed). Splits placeholders, bundles pre-or-co pairs, ignores self-prereqs, honors alts/tracks/repeats/crMax. First semester always future: `earliestStart` (after today's term; after audit's latest course-row term) |
| Plan list | live | 2 cols `minmax(0,1fr)`; requirement rows show short labels (D27), hover title shows the full wording |
| Short names | live 2026-10-23 (short) | `data/short-titles.json` (2613 box titles: 1114 hand, 1499 rule, 633 already short; 805 requirement labels, 173 hand) from `scripts/build-short-titles.mjs`; `js/shortnames.js` (pure). Tests `tests/short-titles.test.mjs` (11), `tests/short-titles.e2e.mjs` (4) |
| Audit import | live | gear → Import audit (paste or PDF via pdf.js 3.11.174 lazy). `js/audit.js` parseAudit → taken/IP/grades/header (majors, minors, catalog year)/`lastTerm`; auto-picks programs + year. Re-import fills grades for already-taken rows |
| All programs data | live | 541 programs (413 current 2026-27 + 2025-26 archive) in `data/programs/`, `data/2025-2026/programs/`; parser `scripts/fetch-program.mjs` + `scripts/lib/post.mjs`. Credit totals match page 413/413 and 450/452 |
| Picker | live | Home major ▾ / Profile Programs → search, Majors/Minors/Certificates, catalog year, major + minors combined (`js/programs.js`) |
| Gen Ed lists | live (ed8767a) | `data/gened.json` (+2025-26) from catalog.uvu.edu/general-education/; `js/gened.js` matcher 2,718/2,901 boxes; ≡ button on box → searchable sheet; pick saved as `ph:7=DANC 1010` in `done` |
| Google sign-in | live | Firebase `smart-advisor-th` (Spark, $0); `js/account.js` + `js/sync.js`; popup sign-in; owner-only field-checked rules |
| Sections + schedule | live | Banner 9 data `data/sections/{202640,202720}.json` (weekly Action `refresh-data.yml`); Schedule tab (`js/schedule.js`); saved in `settings.sched`. Terms: D32. Full row → archive c |
| RMP | live | `data/rmp.json` keyed by section `instr`; overall rating + link only |
| Auto-update | live (a010c3b) | `js/fresh.js`: phones pick up new builds without a hard refresh (one reload per build, never while typing); Settings opens without a focus ring |
| Accuracy wave 1 | live 2026-10-17 | per-requirement `src`/`minGrade`/`gate`, tracks, admission phases, Advanced Standing step, class sheet. Full row → archive file (checkpoint section) |
| My schedule | built 2026-10-17 | the student's real classes: audit IP prefill, paste/upload myUVU registration page (`js/mysched.js`, `js/mineui.js`), saved `settings.sched.terms[term].mine`. Full row → archive |
| Classes + Explore/Actual | live 2026-10-17 | `js/classes.js`; `done[major]` = actual, `settings.hypo[major]` = Explore taps (D24 sandbox, D29 Explore button); Plan \| Classes panel with GPA, groups, grades. Tests `classes.*`, `hypo.e2e.mjs`. Full row → archive |
| Accuracy wave 2 rules | built 2026-10-18 | `js/rules.js`, "Needed first" outside prereqs (`data/prereq-courses.json`), minGrade retakes, electives cover, 120/40 checks. Tests `wave2.test.mjs` (13). Full row → archive |
| Flowchart hover | built 2026-10-18 (sa-hover) | Hover/hold a box: prereq lines blue, needed-by amber, others faded; label above the box. `js/hover.js`; laptop previews in the right panel (`peekClass`, `peekMatric`). Full row → archive c |
| Advisor links | built 2026-10-19 (sa-advisors) | `data/advisors.json` (541 programs, `scripts/build-advisors.mjs --check`): "Schedule with an advisor" after "Requires admission", in the Apply row, on the class sheet's Needs row; "your advisor" link. Tests `advisors.test.mjs` (5), `advisors.e2e.mjs` (3). Full detail: same archive file |
| UVU flowcharts | built 2026-10-22 | `data/uvu-flowcharts.json` (33 programs, `scripts/build-uvu-flowcharts.mjs --check`); link under the flowchart legend (`#uvuChart`, `officialChart`). Full row → `docs/archive/progress-status-2026-12-01.md` |
| Source links | built 2026-10-22 | `js/sources.js` `sourceLink()` + `DATA_SOURCES`; every outside fact links ↗ with "checked" date. `tests/sources.test.mjs` forbids UVU/RMP URLs typed elsewhere. Full row → archive |
| Seasons rule | built 2026-10-22 | `data/seasons.json` (`scripts/build-seasons.mjs`, weekly); a class waits for a season it runs in; 0 off-season placements over 866 files. Plan `docs/seasons-plan.md`; tests `seasons.test.mjs` (22). Full row → archive |
| UVU student-knowledge file | committed 2026-10-23 (9e26efe) | `docs/uvu-student-knowledge.md` (research only, not on the site). Full row → `docs/archive/progress-status-2026-12-01b.md` |
| Outside credit | live 2026-12-01 | Profile menu → Outside credit (`#crDlg`): AP/IB/CLEP/DSST scores → UVU classes + limits. `js/credit.js` (pure), `data/outside-credit.json` from `scripts/build-outside-credit.mjs` (weekly; odd or failed read keeps the old file). Saved only as `settings.credit=[{id,s}]`; worked out at read time and laid over the real classes (`realSet()`), never in `done`. Unclear row = "ask UVU", counts nothing. Not in the registration line, the application sheet or the audit import. Quotes and unclear rows: `docs/outside-credit-evidence.md`. Tests `credit.test.mjs`, `credit.e2e.mjs`, `credit-sync.e2e.mjs` (emulators). A score never fills a degree's only G/I class; file not loaded = an amber line in the plan. No cheap-credit hints (thin) |
| Requirement groups | live 2026-10-22 (groups) | `js/groups.js` (pure): boxes with no prereq lines go in labelled frames under their section ("Also required", "Pick 3 · name"); `placeGroups` packs them. Tests `groups.test.mjs` (5), `groups.e2e.mjs` (4). Full row → `docs/archive/progress-status-2026-12-01.md` |
| Home + sections | live 2026-10-23 (restructure, D29) | Home (`#homePanel`, `renderHome`; helpers `js/home.js`: programProgress, gradMonth, capName, displayName, catalogShort). Sections open from Home, header `#back` + `#ttl`. e2e tests use `#hmGo [data-go="flow"]`, `goTab(p, tab)`, `openGear(p)`. Full row → archive c |
| Matriculation line + sheet | live 2026-10-22 (matric, a394013) | `js/matric.js` (pure): `matricSides` = boxes with an admission gate (class, folded lab, or every option of a pick-one box) plus everything downstream → right of the dotted line; layout ignores it (`sepPlan`, `split.pts`, `split.strays`); label → `#matDlg`. Tests `matric.test.mjs`, `matric.e2e.mjs`. Full row → `docs/archive/progress-status-2026-12-01.md` |
| Site icon | live 2026-10-17 | `icon.svg` (tab) + `apple-touch-icon.png` 180px (iPhone home screen): white graduation cap with a gold tassel on UVU green |
| Fill my application | live 2026-10-23 (apply, D35) | Matriculation sheet → "Fill my application" → `#appDlg`. `js/application.js` (pure), `data/applications.json` from `scripts/build-applications.mjs` (manual; `--terms` = term dates only). Tests `application.test.mjs` (8), `application.e2e.mjs` (3) |
| Hypothetical grades + GPA | built 2026-11-19 | `#hgReset`, `#xGpa`, class sheet `#clsHg`; saved `settings.hgrade[major]`; UVU pluses are .4 (`GPA_SCALE`). Full row → `docs/archive/progress-status-2026-12-01.md` |
| Move a class / lock a semester | live 2026-12-01 | Class sheet Status row → Move ▾ (`#moveDlg`); padlock on plan headings. `settings.moves/locks[major]`; `makePlan` opts `moves`, `locks`; a pin that can't hold is said in `plan.unmet`. Full row → archive c. Tests `moves-all.test.mjs` (866 files), `moves.e2e.mjs` (4) |
| Difficulty balance | live 2026-12-01 | "Heavy" on a plan heading (2+ hard classes) → `#loadDlg` (why each counts, Move). `js/difficulty.js`, `data/difficulty.json` from `scripts/build-difficulty.mjs` (weekly), `spread` in planner.js. Full row → archive c |
| Registration + calendar | live 2026-12-01 | Schedule list's first line: UVU's day "With N credits" + every earlier day, never one personal day as fact (`js/calendar.js`; `data/uvu-dates.json`, read by hand from uvu.edu/schedule; **add each new semester there**, a term without dates = link only, no file). Calendar button → `.ics`. Tests `calendar.test.mjs`, `calendar.e2e.mjs`. Full row → archive c |
| Close to a minor | live 2026-12-01 | Chip in the plan's summary → `#minDlg`: minors ≤ 4 classes away (taken + planned). `js/minors.js`, `data/minors.json` (+ 2025-26) from `scripts/build-minors.mjs` (**run after program data changes**; a test fails otherwise). Tests `minors.test.mjs`, `minors.e2e.mjs`. Full row → archive c |
| IP grade lock fix | live 2026-11-19 (7eff87b) | `auditLock()` in classes.js locks only a grade equal to the audit's own letter (`settings.agrade[major]`). Full row → `docs/archive/progress-status-2026-12-01.md` |
| Lab grades | live 2026-11-19 (1eb80c8) | `gradeParts`/`partTag`/`setTag`: `.gr` top = class, `.lgr` bottom = lab; hgrade keyed by unit id. Test `hgrade.e2e.mjs` (4). Full row → `docs/archive/progress-status-2026-12-01.md` |
| View submitted audit | live 2026-11-19 (1eb80c8) | `js/auditfile.js`: IndexedDB `smart-advisor-files` (ArrayBuffer, device only); `#pfAudit` in `#pfDlg`. Test `auditfile.e2e.mjs` (2). Full row → same archive file |
| README + GitHub profile | live 2026-10-22 | README has flowchart, plan and schedule screenshots (d7790d4); dark-mode flowchart shot (0545f60) is used on Tim's GitHub profile README (repo TimothyHadfield/TimothyHadfield, manager's work) |

## Authorized next steps
- 2026-10-15 · Phase 1 + all majors + accounts + flowchart/import/grades/Gen Ed labels — all built.
- **2026-10-17 · Full analysis + build, authorized in full (Tim, verbatim):** "Go ahead and do a full analysis on smart advisor and implement any features, improvements ..." → built (`docs/accuracy-plan.md`). Accuracy of requirements matters most. Full words → archive c (`docs/archive/progress-status-2026-12-01c.md`).
- **2026-10-17 · Standing go (Tim, to the manager):** "any fixes or improvements you feel confident about go ahead and do, pretty much always. You don't have to ask me." Still his: new looks, wording, new features, money, deleting real data.
- 2026-10-22 · Tim picked (built 2026-12-01, see Status; four separate pushes): difficulty balance, close to a minor, move / lock, registration + calendar.
- 2026-10-22 · Tim picked outside-credit features: exam calculator, UVU-credit limits (both built 12-01), cheap-credit hints (skipped: thin), **transfer classes: not built yet** (full text + endpoints → `docs/archive/progress-status-2026-12-01b.md`; real query parameter is `hold_sbgi`, see `docs/outside-credit-evidence.md`).

## Standing instructions (Tim's words / interview answers)
- Public site for any UVU student, **with accounts (Google sign-in)**.
- Schedules: "Keep hunting, fall back to paste".
- First slice: "EE flowchart + plan, then all majors".
- Look: "UVU green, clean and compact". Completed classes: "Tap classes on the flowchart".
- Flowchart: "minimize how much the lines turn cornours and bend ... make the lines seperated from each other enough where you'll never be confused which line goes where".
- "don't allow the user to select a class that still needs prerequisites filled."
- "label gen eds in their own section" · grades red→green + "a switch somewhere in the screen that says turn off grades".
- "remember to deploy many sub-agents to help you with all the work of building the majors/minors".
- "if the program fills in classes that the user is currently taking, the first semester ... is a future semester, not a current one."
- **Every fact from an outside source links to it** (Tim, 2026-10-22: "could you also have automatic links to everything you are reffering to or getting your informatoin from? This includes anything UVU, as well as Rate my professor, and anything we develope later in the cite."). New features: build links with `sourceLink()` in `js/sources.js`, register new `data/` files in `DATA_SOURCES`; `tests/sources.test.mjs` enforces it.
- (2026-10-22) "I really like the flowchart you found for specific majors at UVU. Could you add those to the cite for that specific major?"
- (2026-10-22) "could you also add a dotted line in the flowchart that seperates the classes that need matriculation from the classes that don't? Also allow the matriculation label to be clicked on and have it tell you everything it knows about matriculatoin?"
- (2026-10-22) "could we also add a setting to colorize semesters or not?" → "Colors" switch on the flowchart legend row (default on).
- **Readable text** (Tim, 2026-10-22: "some of the words and names of the classes are hard to see because the text/background is too similar and the text is too small. Could you improve that?"): any new text ≥ 4.5:1 contrast in light AND dark (use `--muted`, `--warn`, `--bad`, `--brand` for white-on-green fills), ≥ 12px on phone, no opacity-faded words. Check with the audit script (chat.md 10-22 entry).
- (2026-10-22) "Maybe just putting classes in large boxes with a title that says "Pick 3...."" → requirement groups (full → archive c).
- (2026-10-22) "right now some flowchart lines are dotted and some are solid. what's the difference?" → legend "┄ Any one".
- (2026-10-22) "a bunch of the classes in certain majors and what not are sometimes only offered specific semesters (fall or spring)" → "could you also fix the cite so it only allows classes that are offered those semesters to be taken in the stated semesters?"
- **Hypothetical shows nothing personal** (Tim, 2026-10-22: "in the hypothetical if you select a class you're currently taking it says IP instead of just regularly selecting it in green. if it's hypothetical, none of your personal info should be shown, because the user is just testing things out."). New personal displays must check `sandbox()` in app.js (grades via `viewGrades()`); `tests/hypo.e2e.mjs` enforces it.
- **Home first** (Tim, 2026-10-22: full → archive c): new summary facts go on Home (only data the site has; unknown = hidden). e2e tests wrap `p.goto` to reach the flowchart.
- (2026-10-22) "could we also work on our flowchart and lines connections even more? I would really like it to be as maximally simple and clean as possible. Any turns and crossovers should be minimized as much as possible." (10-15: lines should "overlap as little as possible")
- (2026-10-22) "we made the matriculation dotted line, but we also move the classes around for it. I was meaning that we would keep the flowchart identical to how it is and we would bend the dotted line to fit around the classes."
- **Short class names** (Tim, 2026-10-22: "IF you can shorten something while people still understanding, simplify it."; full → archive c). Requirement rows too; full wording in the sheet. No box name or plan row may end in "…"; `tests/short-titles.test.mjs` + `tests/short-titles.e2e.mjs` enforce it.
- **Restructure** (Tim, 2026-10-23: "the home page shouldn't have any top bar and all the info should be in a list, like an ordinary cite ... (no links to UVU or anything in homepage) ... keep it simple"; full → archive c). Sections open from Home with a back arrow; Explore above the flowchart. Replaces "Home first" above where they differ.
- **Settings next to what they change** (Tim, 2026-10-23: "I also want settings to be located right next to the places that they're relevant."; full → archive c). New settings go beside their screen; only site-wide ones in the gear (`tests/flowbar.e2e.mjs` lists each place).
- **Fixes reported in plain words** (Tim, 2026-10-23: "are you still working? I don't think any of my recent requests are actually changed to the cite." → nothing counts as done until it's live; tell him which requests are live and which are still in progress).
- (2026-10-23) iPhone feedback came back: "the iphone layout and functioning is fine, It's obviously harder to see because it's smaller, but it works."
- (2026-10-23) "could you make it so the class info on the right also is shown when a user is hovering over the class, not only when they click on it?" → built (Flowchart hover row).
- (2026-10-24) "do the same class overview thing on the right side but also with matriculation when you hover over it." → built (Flowchart hover row).
- (2026-10-23) "If their transcript says they got a grade in a class they've taken, make sure it keeps that grade locked for that class so the user can't change it at all."
- (2026-10-23, UVU research) "This should be specifically about UVU and not just genaric college studying advice ... Don't study info about specific classes or professors yet, but I will want to explore that later ... It's better to overcollect now than undercollect."
## Traps / rules that bite
- **Rerun `node scripts/build-short-titles.mjs` after every data refresh** (fetch-all, build-prereq-courses, new catalog year). A new title or requirement wording that has no fitting short name makes it exit 1 and lists it → add a hand name to `scripts/short-titles-hand.json`. `tests/short-titles.test.mjs` fails when `data/short-titles.json` is stale.
- Never use `isolation: "worktree"` (it lands in the `Code Projects` root repo = Estimator_Quiz, under `.claude`). `git worktree remove` often "Permission denied" (OneDrive) → weekly sweep handles it.
- Tim's real audit: `.claude/test/wolverine-track-audit.pdf` + `audit.txt` (gitignored; name, student ID, advisor email). Never commit, copy or screenshot it. Fixtures anonymized. Repro scripts use a fake audit (scratchpad `fakeaudit.txt`).
- Catalog year matters: Tim is on 2025-2026 (EE 125 cr, ECE 4950). His audit → lastTerm Fall 2026 → plan starts Spring 2027; 4 semesters left (5 with ESM minor).
- Regenerate program data offline: `node scripts/fetch-all.mjs --year current|2025-2026 --cache <scratchpad>/cache --offline` (cache ROOT, not the year dir). It rewrites every data file with LF line endings → commit only files whose `git diff -w` changed, then `git checkout -- data/`.
- Raw catalog page cache lives in the session scratchpad (`.../99882441-.../scratchpad/cache/`); a new session may not have it → would need a polite re-fetch (fetch-all without --offline, ≥400 ms delay).
- Old CourseLeaf class search only has terms ≤202520; current sections come from public Banner 9 `https://userve.uvu.edu/StudentRegistrationSsb/ssb/` (cookie session, no CORS → Node prefetch).
- RMP GraphQL (Basic dGVzdDp0ZXN0, school U2Nob29sLTE4NDU4) has no CORS → build-time only. Instructor names "Last, First M." need last name + dept matching.
- Firebase: `firebase deploy --only auth` turned the project into Identity Platform (still no billing). Never call identityPlatform:initializeAuth (needs billing). Admin API token: scratch `gtoken.mjs`; serviceusage enable needs `-d '{}'`.
- Rules test is `tests/rules.emulator.mjs` (not in plain suite; needs Java 21 + emulator).
- Gates, grade minimums, seasons and out-of-program prereqs are in the plan now. `buildModel(program, { extraCourses, gened, seasons })`: without the extra data (old tests, scripts) plans fall back to the old "assumed met" behavior. `planner-all` passes the extra data like the site does.
- Re-run `node scripts/build-prereq-courses.mjs` after any program data refresh. Seasons refresh themselves: the weekly `refresh-data.yml` runs `node scripts/build-seasons.mjs` (by hand: same command; options and Banner errors → archive c).
- Banner repeats the previous search unless `classSearch/resetDataForm` is POSTed before each new one (measured 10-22).
- **Sentences with major conditions / any-of lists are read by hand** (12-01): `scripts/lib/readings.mjs` (used by `parseCourseXml`; `LEFT` = unclear on purpose); `forMajor` in planner.js picks by program name. After editing: `apply-readings.mjs`, then the usual rebuilds. A part that names no major applies to everyone (`onTop`). `check-dropped.mjs` must list 0 uncovered. Evidence: `docs/prereq-readings-evidence.txt`.
- **Crossing limits never go up**: a chart that would break one gets a hand layout in `HINTS` (layout.js, keyed by the cluster's arrows).
- Builder worktrees now come from this repo: `git -C "<repo>" worktree add C:/Users/timha/AppData/Local/Temp/claude/wt/sa-<name> -b <branch>` (never under a `.claude` folder).
- Guard blocks shell writes to .md files → Edit/Write only.
- Settings that sync are listed in `js/sync.js` `SETTINGS`; a new setting must be added there, and a cleared value must be saved as `null` (a deleted key never reaches other devices).
- The `Code Projects` root has stale copies of this project under `.claude/worktrees/sa/`: exclude `\worktrees\` when globbing, never edit them (PowerShell only if touched).
- Work goes to Tim through the manager (root `CLAUDE.md`): report in this file, keep this project's PORTFOLIO.md row current, cross-project notes go to the root progress.md Inbox.
- **Prereqs always from the current catalog** (D28): a 2025-26 student's program keeps its requirements, but `js/curprereqs.js` swaps in today's prereq fields at load. Any new script/test that builds old-year models must use `forCatalogYear` too (planner-all, build-short-titles do). Guard: `node scripts/check-prereqs.mjs` (exit 1 on any mismatch) + `tests/curprereqs.test.mjs`.
- Main checkout has `core.autocrlf=true`: fixtures arrive with CRLF there but LF in fresh worktrees → test regexes on fixture text need `\r?\n` (application.test failed on main only, fixed 251fdde).
- Pages live-check hook sometimes reports an older commit "NOT live" when a newer build already includes it → ignore.

## Decisions
- D1–D19 (2026-10-15 … 10-22: stack, Firebase, layout, look, schedule, terms, Gen Ed, sweep, wave 1/2, my schedule, classes, hover, advisors, UVU flowcharts, matriculation line, source links) → `docs/archive/progress-decisions-2026-10-23.md`. Still in force unless replaced below.
- D20–D26 (semester colors switch, seasons as a rule, contrast/sizes, requirement groups, Hypothetical sandbox (now Explore), Home v1, lines choices) → same archive file.
- D27 · 2026-10-23 · Short names on boxes: `data/short-titles.json` (rules + hand names, must fit 85 px in 2 lines, unique per program); full title for screen readers and the class sheet. Details → archive file.
- D28 · 2026-10-23 · Prereqs from the current catalog (builder `prereqs`; Tim: "4900 literally says on wolverine track that 4730 is a prereq ... Make sure this mistake isn't happening anywhere else."): catalog year = which requirements; prerequisites = today's catalog, applied at load time (`buildFor` in app.js, `js/curprereqs.js`); title + credits stay from the old year. Full details in `docs/archive/progress-decisions-2026-10-23.md`.
- D29 · 2026-10-23 · Restructure: Home list → full-screen sections with a back arrow; Explore button above the chart (taps count only there); outside Explore a tap opens class details (laptop = right panel); settings beside their screen, gear = site-wide only; Profile name auto-capitalized. Full text → archive file.
- D30 · 2026-10-23 · One line per arrow: no bundles or trunks, own exit/entry point per arrow, one jog, lanes ≥ 8 px. Details → archive files.
- D31 · 2026-10-23 · Flowchart pass 3: points ≥ 10 px apart, polish swaps, `unstack`, 92 px boxes, Labels default Title. Full detail → archive c.
- D32 · 2026-10-23 · Schedule: blocks = short title + full time in bright numbers (too short → one title line, then time only); one list block per class; term bar Past / Current / Future (phone = one strip); plan headings open Schedule on that term. Full text → archive file.
- D33 · 2026-10-23 · Polish: bigger Home with brand line + Flowchart/Schedule boxes; profile circle menu; Plan behind Chart \| Plan (phone); clicked box stays outlined with its prereq lines; class panel rows in `js/clsinfo.js`; glossary popovers (`data/glossary.json`); audit grades locked. Full text → archive file.
- D34 · 2026-10-23 · iPhone pass: phone flowchart opens at whole width (EE ≈ 0.41×), pinch 0.4–2.5× + two-finger pan (`js/touch.js`); details = bottom sheet under 900 px; touch areas ≥ 40 px; inputs 16 px. Full text → archive c.
- D35 · 2026-10-23 · Fill my application: built from the audit, local only. **No auto-fill:** UVU's form is an Adobe Sign agreement created by UVU's own PHP; never call it. Full text → archive c.

## NOT verified
- Schedule (D32): headless WebKit only (393×659 + 1440×900, light + dark, synthetic audit). Real iPhone strip swipe not seen ("10:30–11:45" fits a 50-minute phone block in WebKit since D34); a past term's class outside the program needs `courses.json` (1 MB) for its title.
- Real iPhone (all checks headless WebKit), real Google popup sign-in, dark mode.
- Linked lecture/lab sections in schedule (none in live data); Copy CRNs on iPhone.
- Gen Ed pick key sync between devices (code-read only).
- Choice `rules` (e.g. "at least 6 ENVT credits") parsed but not enforced by planner.
- Still-wrong data: 2025-26 bioinformatics-bs 118/120, collision-repair-technology-aas 67/64; ~28 small programs lost a plan-order link; missing catalog entries COMM 2010, ENVT 3300.
- Older open items (seasons, wave 2, Advanced Standing numbers, gate regex, nursing ASN, classes/CE, hover dates, advisor links, my-schedule parser, UVU flowcharts, source links) → `docs/archive/progress-decisions-2026-10-23.md` (still open).
- Requirement groups: real iPhone tap/pinch on frames not seen (headless WebKit); a gated class that sits loose goes in a group, not right of the matriculation line; ~100 group titles have no name (catalog gives none).
- Matriculation line (10-22 details → archive, still open): off to the right on a phone at full size; 142 of 203 charts need a dotted outline; GPA/deadline read by regex, not hand-checked.

- Home (D25), Hypothetical sandbox (D24) → `docs/archive/progress-decisions-2026-10-23.md` (still open).

- Outside credit (12-01): headless WebKit + Node only, made-up scores. Two readings are ours: exams count toward UVU's prior-learning cap (its pages disagree), and a "CR" class satisfies a "C or better" prerequisite. "10 of your last 45" is stated, not computed. Transfer credit the audit lists under UVU's own code isn't separable beyond its TR/AP/CE marks. Signed-in sync ran on the emulator only (`credit-sync.e2e.mjs`, claude-test). An older open build erases the scores from the account until a device that has them opens the new build (`heal` in account.js). First sign-in on a guest's device keeps both lists (same exam: the account's). `accounts.e2e.mjs` was stale from 0421cb4 (10-17, first visit has no program) to 12-01; 2/2 again on the emulator, each check seen failing on a break (merge, sign-out, delete). G/I = the degree's G-coded class; a program that states G/I some other way isn't seen.
- Short names (D27): real iPhone SF Pro widths not seen; rule-made names spot-checked. Full text → `docs/archive/progress-status-2026-12-01b.md`.

- Prereqs from the current catalog (D28): headless WebKit + Node only; real iPhone load time of the extra ~1 MB `courses.json` for 2025-26 students not measured. A current-catalog course renamed/renumbered since 2025-26 isn't matched (old code not in courses.json → old prereqs kept).

- Restructure (D29), Flowchart pass 3 (D31: top-align not done, top-left of EE mostly empty) → archive file (still open).
- iPhone pass (D34): headless only; at 0.41× the EE box text is small (Tim hasn't seen that trade-off). Full text → `docs/archive/progress-status-2026-12-01.md`.

- Polish (D33): headless WebKit only (393×659 + 1440×900, light + dark). Not seen: signed-in profile menu (needs auth emulator, test skipped), real iPhone tap on glossary terms, planner's Advanced Standing rule vs this catalog wording (planner untouched). People who edited an audit grade before the lock keep that value until they re-import.

- Hypothetical grades (11-19): headless WebKit only (393×659 light + dark, 1280×800, made-up audit). `audit.js` gradeInfo + `rules.js` still hold the old 3.3/2.3/1.3 table (hue + min-grade order only, no GPA math; left alone). Choice (pick-N) boxes take no hypothetical grade. % ranges are the common scale, not a UVU rule.
- Submitted audit (11-19): not on a real iPhone. Safari opening a blob: PDF in a new tab from a home-screen web app untested. Audits imported before 1eb80c8 have no stored file (link hidden until the next import). Placement in the account menu + "device only" were my choices (Tim's call to change).
- Four 12-01 features: headless WebKit only (iPhone 15 + 1280/1440 laptop, made-up classes). Not seen: `.ics` opened in real iPhone or Google Calendar, the Home Screen share sheet; "earned credits" counts the classes the app knows, so credits UVU has that the audit import missed could put the student in a later band than UVU's. Finals aren't in the calendar file. Heavy thresholds and "4 classes" for a close minor are ours, not Tim's.

- Fill my application (D35): headless only; clipboard, print, other forms' fields, the deadline → `docs/archive/progress-status-2026-12-01b.md`.

## Rejected / parked
- ~~Paste-only Wolverine Track~~ · 2026-10-15 · tapping first, then built paste + PDF import.
- ~~Store RMP reviews~~ · 2026-10-15 · overall rating + link only.
- ~~Schedule "+ Add class" from Gen Ed lists~~ · 2026-10-15 · parked (needs a new filter in that dialog).
- ~~Automatic Wolverine Track connection (UVU SSO/API or a 'Send to Smart Advisor' bookmarklet)~~ · 2026-10-22 · Tim: "let's wait until the cite get's quite good and then talk to the school about connections and permissions and whatnot." A draft email to UVU IT/registrar exists in the 2026-10-22 manager chat.

## Map
- Project: `C:\Users\timha\OneDrive\Desktop\my-website\Code Projects\Smart Advisor` · repo github.com/TimothyHadfield/smart-advisor (public) · push → GitHub Pages redeploy.
- Live: https://timothyhadfield.github.io/smart-advisor/ (`?p=<program-id>` opens a program).
- `index.html`, `css/app.css`, `js/app.js` (UI/state) · `js/planner.js` (model, plan, terms, `earliestStart`/`planStart`) · `js/layout.js` (chart) · `js/audit.js` · `js/pdftext.js` · `js/programs.js` (picker) · `js/schedule.js` · `js/mysched.js` + `js/mineui.js` (my schedule) · `js/gened.js` · `js/sources.js` (every outside link + data source registry) · `js/account.js` + `js/sync.js` · `firestore.rules`, `firebase.json`, `.firebaserc`.
- Newer pure modules: `js/rules.js` (wave 2), `js/phases.js` (admission phases), `js/classes.js`, `js/hover.js`, `js/groups.js`, `js/matric.js`, `js/home.js`, `js/shortnames.js`, `js/curprereqs.js`, `js/clsinfo.js`, `js/glossary.js`, `js/application.js`, `js/uistate.js`; UI helpers `js/touch.js` (pinch/pan), `js/fresh.js` (auto-update).
- Local flags (localhost only): `?emu` = Firebase emulators, `?data=tests/fixtures` = read another data folder.
- Scripts: `scripts/fetch-program.mjs`, `scripts/lib/post.mjs`, `scripts/fetch-all.mjs`, `scripts/fetch-sections.mjs`, `scripts/fetch-rmp.mjs`, `scripts/fetch-gened.mjs`, `scripts/lib/{banner,names}.mjs`; builders `build-advisors`, `build-applications`, `build-prereq-courses`, `build-seasons`, `build-short-titles`, `build-uvu-flowcharts`; checks `chart-stats`, `check-prereqs`; weekly `.github/workflows/refresh-data.yml`.
- Tests: `node --test tests/*.test.mjs` · the one skipped test needs `.claude/test/audit.txt` (real audit) · Chrome (`channel: 'chrome'`) is needed for the touch tests in `iphone.e2e.mjs` (fresh can time out under load; passes alone) · (`PLAN_REPORT=1` prints the plan sweep). UI e2e: serve the repo (other agents share 8137/8141: pick an odd port) and `APP_URL=http://127.0.0.1:<port>/ node --test --test-concurrency=1 <every tests/*.e2e.mjs but accounts>`. Rules: `firebase emulators:exec --only firestore --project smart-advisor-th "node tests/rules.emulator.mjs"` · 2026-10-15: 5/5. e2e: `python -m http.server 8137` + emulators + `node tests/accounts.e2e.mjs`.
- Headless repro: `node ~/.claude/tools/phone-view.mjs "<url>?p=<id>" [--desktop] --out shot.png`; Playwright scripts in scratchpad (`gradesrepro2.mjs`, `longedges.mjs`, `spans.mjs`, `cmpstats.mjs`).
