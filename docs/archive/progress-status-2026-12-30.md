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

Not verified, 12-15: "Class order: Zoology, Dance not read against the catalog." (read 12-30, `docs/catalog-compare.md`)
