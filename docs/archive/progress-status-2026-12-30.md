# Moved out of progress.md on 2026-12-30 (unchanged text)

Standing instructions (both built, see the Flowchart hover row):
- (2026-10-23) "could you make it so the class info on the right also is shown when a user is hovering over the class, not only when they click on it?" → built (Flowchart hover row).
- (2026-10-24) "do the same class overview thing on the right side but also with matriculation when you hover over it." → built (Flowchart hover row).

Status row, trust slice (live 2026-12-15):
- **Report a mistake**: `#clsReport`, `#matReport`, `#sumReport`, `#setReport` → `#rptDlg` → Firestore `reports` (anyone creates, only the owner reads; rules deployed). `js/report.js`, `js/reportui.js`; Tim reads at `reports.html`. **Privacy**: `privacy.html`, `js/privacy.js` (`STORED`); a new storage key, account field or outside host fails `privacy.test.mjs` until the page says so. **Program refresh**: `.github/workflows/refresh-programs.yml` (3rd of the month) → `scripts/refresh-programs.mjs` + `scripts/lib/refresh-guard.mjs`; commits only when changed and tests pass, else leaves the issue "Program refresh needs a look". Full row: `docs/archive/progress-status-2026-12-15.md`

Other rows:
- Site icon, live 2026-10-17: `icon.svg` (tab) + `apple-touch-icon.png` 180px (iPhone home screen): white graduation cap with a gold tassel on UVU green.
- UVU student-knowledge file, committed 2026-10-23 (9e26efe): `docs/uvu-student-knowledge.md` (research only, not on the site). Full row → `docs/archive/progress-status-2026-12-01b.md`.
- Outside credit is laid over the real classes at read time (`realSet()`).
- Credit counts in prerequisites still aren't checked: BIOL 4550, ENVT / GEO 4820R, SPAN 4900.
- Matriculation: an admission gate = class, folded lab, or every option of a pick-one box; `sepPlan`, `split.pts`, `split.strays`.

Authorized steps that are built:
- 2026-10-15 · Phase 1 + all majors + accounts + flowchart/import/grades/Gen Ed labels.
- 2026-10-22 · Tim picked (built 2026-12-01; four separate pushes): difficulty balance, close to a minor, move / lock, registration + calendar.
- 2026-12-28 / 29 · Round 2 (Tim's words in `chat.md` 12-29).

Status rows, moved with the re-test fixes:
- | New-user fixes | live 2026-12-30 | **Planned picks:** a class chosen for a later semester's Gen Ed or list row stays a plan (`settings.intro.picks[major][rowId] = code`, synced), never `done`; "taken" is its own action. **Schedule** lists the semester's rows not chosen yet, with an honest total. **Admission:** `gateOf` no longer reads "finish these before admission" as "needs admission", so the Apply row is in the plan; `beforeAll` = UVU wants all pre-program classes first; `admissionLine` (uistate.js) says "apply before these classes" when the plan has no Apply row. `scripts/regate.mjs --check` rereads stored admission rules offline. Tests `picks.*`, `admission.test.mjs`, `parser` T9–T10 |
- | Max credits | live 2026-12-29 (6c23dfc) | `#setMax` beside the plan (gone from the gear), 6 to 18, usual 16, graduates 17, a saved 19 to 21 still counts; `js/plancap.js`, saved in `settings.max`. A set taken together over the limit gets its own semester and says so; a locked semester keeps its classes over a lowered limit. Tests `plan-cap.test.mjs` (`CAP_ALL=1` = every program at every limit; default one sixth), `plan-cap.e2e.mjs` (6) |
- | Design pass | live 2026-12-14 (bd774d3) | Class panel: pills (`#clsMeta`), summary (`#clsSum`), Difficulty, Needs, Unlocks, Professors; the rest behind More (`#clsMore`, `#clsRaw`). `js/panel.js` (pure: `difficultyOf`, `easiest`, `groupWords`). In e2e tests the panel's Done is `#clsDlg .row button.ok` (the first `.ok` is the hidden `#clsPick`). Tests `polish.e2e.mjs`. Full row: `docs/archive/progress-status-2026-12-15.md` |
- | Starting out | live 2026-12-14 (bd774d3) | Home with no major: "I'm a" + "I know it / Not sure" → one line on Home + sheet `#stDlg` (high school, new, transfer from 10 Utah schools, not sure = `#cmpDlg`). `js/start.js` + `js/incoming.js` (pure), `js/startui.js`; saved in `settings.intro`; data `data/concurrent.json`, `data/transfer/` (weekly). Tests `start.*`, `incoming.test.mjs`. Full row → `docs/archive/progress-status-2026-12-15.md` |

Not verified, moved with the re-test fixes:
- Round 2 (12-29): headless WebKit + Node only, no real iPhone; speed only measured on a loaded laptop (Move sheet median 1.4 s, was 0.9). Known gap: plan rows follow the Labels switch only at the next redraw (older than round 2).
- Class order (12-15; tables in `docs/class-order-plan.md`): clear findings 0; default plans only. **Waiting for Tim**: prerequisites from outside the program that are nowhere in the plan stay assumed done (197 files, reasons in the same file); a narrowed list doesn't choose for the student; those rows now read "MATH 1050, 1055 or 1090" and show Options / Unlocks in the class panel. Not done: a move losing to a lock silently, the move box's later graduation (2 programs), minors' "needed first" lists.
- Trust slice (12-15): headless WebKit only. `reports.html` with Tim's real sign-in not tried; no report ever sent to the live database; anonymous creates can't be limited on the server. Left as found, for Tim: the 2025-26 Digital Cinema AAS and certificate plan one class twice (DGM 2320 = DCPR 2400).

- Schedule (D32): headless WebKit only (393×659 + 1440×900, light + dark, synthetic audit). Real iPhone strip swipe not seen ("10:30–11:45" fits a 50-minute phone block in WebKit since D34); a past term's class outside the program needs `courses.json` (1 MB) for its title.
- Matriculation line (10-22 details → archive, still open): off to the right on a phone at full size; 142 of 203 charts need a dotted outline; GPA/deadline read by regex, not hand-checked.

Not verified, 12-15: "Class order: Zoology, Dance not read against the catalog." (read 12-30, `docs/catalog-compare.md`)
