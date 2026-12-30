# Class order in default plans (2026-12-15)

For Claude. Brief from the manager: default graduation plans put classes in an impossible order in many programs
(example: Graphic Design AAS puts ART 1420 before ART 1400). Students who see that stop trusting the site.

## What is wrong (measured, code a539a3b, `node tests/check-order.mjs`, 866 default plans)

The planner only knows classes that have **their own requirement row**. A prerequisite that the program lists
as one option of a pick list ("Complete 9 credits from the following") counted as "outside the program, assume
it is done", so the class that needs it could be placed before the box that holds it.

| kind | files | findings | what it is |
|---|---|---|---|
| **order-class** | **7** | **7** | a class before (or with) a named class it needs |
| **order-box** | **69** | **168** | a class before (or with) the box that holds the class it needs |
| box-earlier-assumed | 117 | 236 | the box is earlier, but the plan never says which option to pick |
| box-earlier-named | 11 | 11 | the box is earlier and names the class ("X (needed for Y)") |
| other-half | 9 | 9 | the plan names A of an "A or B" row, a later class asks for B |
| other-half-needed-first | 24 | 38 | a "Needed first" box names one class and stands for several |
| outside-not-planned | 245 | 328 | a prerequisite from outside the program is nowhere in the plan |
| placement-below-1000 | 114 | 118 | only a below-1000 class is missing (placement) |
| coreq-later | 0 | 0 | a corequisite in a later semester |
| coreq-later-no-shared-season | 2 | 2 | later because the two never run in the same season |
| coreq-box | 7 | 7 | a corequisite is only an option of a box |
| coreq-not-planned | 16 | 33 | a corequisite from outside the program is nowhere in the plan |

Clear-rule findings (the bold kinds + coreq-later): **175 in 74 program files**. Before: 0 semesters over the
credit limit, 2 plans with warnings, 2 with corequisites apart.

(The manager's 12-01 counts, 132 / 220 / 229 / 102 / 52, came from the audit branch's checker over many made-up
students; these are default plans only, counted by a new checker, so the numbers differ a little. The checker
follows the site's own rule for "A or B": with B in the program, the class waits for B. Self-test:
`--mutate reverse` (every plan's semesters backwards) gives 4,849 order-class findings in 720 files.)

## The rule (plain words)

1. A class is never placed in a semester before (or in the same semester as) its prerequisite.
2. A "prerequisite or corequisite" and a corequisite are placed in the same or an earlier semester.
3. When the class a required class needs is one option of a pick list of the same program, and there is no other
   way to meet the prerequisite, the plan **names that class** in the list's place (one of the list's picks is
   that class) and puts it first. This is what UVU's own sample plan does (Graphic Design AAS: ART 1400 in
   semester 1, ART 1410 and ART 1420 in semester 2).
4. When any one of several classes would do ("MATH 1050 or MATH 1055 or MATH 1090") and they sit in a pick list
   of the program, the class waits until that box has been placed in an earlier semester. The plan does not pick
   one for the student (Tim's call, below).
5. The other half of "A or B": when a later planned class needs exactly one of the two, the plan names that one.

## Ground truth (UVU catalog 2026-2027, read 2026-12-15)

Read by a helper agent from the live catalog pages (plain page reads; WebFetch got a 503, a browser user-agent
worked). Every fact matched the site's data; the extras the catalog adds are "or higher", test scores, Advanced
Standing and grade minimums, which the planner already treats separately.

| class | catalog says | link |
|---|---|---|
| ART 1410 | Prerequisite(s): ART 1400. Pre- or Corequisite(s): ART 1120 | https://catalog.uvu.edu/search/?P=ART%201410 |
| ART 1420 | Prerequisite(s): ART 1400. Pre- or Corequisite(s): ART 1120 | https://catalog.uvu.edu/search/?P=ART%201420 |
| ART 2400 | Prerequisite(s): ART 1110, ART 1120, ART 1400, ART 1410, ART 1420, formal acceptance... | https://catalog.uvu.edu/search/?P=ART%202400 |
| ART 1790 | Prerequisite(s): ART 1750 | https://catalog.uvu.edu/search/?P=ART%201790 |
| ACC 2120 | Prerequisite(s): ACC 2110 | https://catalog.uvu.edu/search/?P=ACC%202120 |
| ACC 2250 | Prerequisite(s): ACC 2110 or (concurrent enrollment courses: ACC 1110 and ACC 1120) | https://catalog.uvu.edu/search/?P=ACC%202250 |
| MGMT 2240 | Prerequisite(s): MATH 1050, MATH 1055 or MATH 1090 ... or appropriate placement score | https://catalog.uvu.edu/search/?P=MGMT%202240 |
| ECON 2010 | Prerequisite(s): MATH 1050, MATH 1055, MATH 1090 or higher or appropriate test score | https://catalog.uvu.edu/search/?P=ECON%202010 |
| CS 2420 | Prerequisite(s): CS 1410 | https://catalog.uvu.edu/search/?P=CS%202420 |
| CS 2810 | Prerequisite(s): CS 1400 or CS 1420 | https://catalog.uvu.edu/search/?P=CS%202810 |
| CS 2370 | Prerequisite(s): CS 1410 | https://catalog.uvu.edu/search/?P=CS%202370 |
| ZOOL 2420 | Prerequisite(s): BIOL 1610 ... and CHEM 1110 or CHEM 1210. Corequisite(s): ZOOL 2425 | https://catalog.uvu.edu/search/?P=ZOOL%202420 |
| BIOL 1615 | Pre- or Corequisite(s): BIOL 1610 | https://catalog.uvu.edu/search/?P=BIOL%201615 |
| ASL 3060 | Prerequisite(s): ASL 2020G OR Department Approval; University Advanced Standing | https://catalog.uvu.edu/search/?P=ASL%203060 |
| ENGL 4490 | Prerequisite(s): (ENGL 4420, or ENGL 4440, or ENGL 4450) and ENGL 3090 ... | https://catalog.uvu.edu/search/?P=ENGL%204490 |
| COMM 3020 | Prerequisite(s): STAT 1040 OR STAT 1045; University Advanced Standing | https://catalog.uvu.edu/search/?P=COMM%203020 |
| ENGL 2010 | ACT scores or completion of ENGL 1010 or ENGL 1010H or ENGL 1005 | https://catalog.uvu.edu/search/?P=ENGL%202010 |
| MICR 2060 | Prerequisite(s): BIOL 1610 and (ENGL 1010 or ENGL 1005). Corequisite(s): MICR 2065 | https://catalog.uvu.edu/search/?P=MICR%202060 |
| SPAN 3310 | Prerequisite(s): (SPAN 3030 and SPAN 3040) or SPAN 3050 | https://catalog.uvu.edu/search/?P=SPAN%203310 |
| PHYS 2210 | Prerequisite(s): MATH 1210 or PHYS 1100. Corequisite(s): PHYS 2215 | https://catalog.uvu.edu/search/?P=PHYS%202210 |
| SCIE 2400 | Prerequisite(s): BIOL 1610 | https://catalog.uvu.edu/search/?P=SCIE%202400 |
| ENVT 3790 | (MATH 1050 or higher or PHYS 1100), (GEO 1010 or 1030 or 1040 or 1050), GEOG 3600 | https://catalog.uvu.edu/search/?P=ENVT%203790 |

Where the prerequisite sits on the program's own page:
- Graphic Design AAS (https://catalog.uvu.edu/arts/art-design/art-design-aas-graphic-design-emphasis/): ART 1410,
  ART 1420 are required rows; ART 1400 and ART 1110 are only options of "Complete 9 credits from the following
  list". UVU's sample plan: semester 1 ENGL 1010, MAT 1030, ART 1110, ART 1120, **ART 1400**; semester 2 ARTH 2710,
  ART 1130, **ART 1410, ART 1420**, ART 1750, ART 2000R; ART 2400 in semester 3.
- Computer Science BS (https://catalog.uvu.edu/engineering-technology/computer-science/computer-science-bs/):
  "Complete one of the following (6)": "CS 1400 & CS 1410" or "CS 1420 (and a CS elective)"; CS 2370, 2420, 2810
  are required rows.
- Accounting minor / certificate (https://catalog.uvu.edu/business/accounting/accounting-minor/): "Complete one
  of the following (3)": ACC 2110, or ACC 1110 & ACC 1120; ACC 2120 is a required row; sample plan ACC 2110 in
  semester 1, ACC 2120 in semester 2.
- Respiratory Therapy AAS (https://catalog.uvu.edu/health-public-service/allied-health/respiratory-therapy-aas/):
  ENGL 1010 / 1010H / 1005 sit in a Gen Ed "Complete one of the following (3)"; ENGL 2010 is a required row.

## What changes

- `js/planner.js` only (the plan; the flowchart, taps and the data are untouched). Code names: `pushPick` (a
  named pick, `kind: 'option'`), `picks` / `must`, `boxOf` + `gives` (a box counts as its classes from the next
  semester), `planReq` (the plan's strict `evalReq`; the exported one, used by taps, is unchanged), `needHalf`,
  `nameNow` / `crNow` / `altCoOk` (the "A or B" row).
- Rule 3 (forced pick): a pick list's option that a planned class cannot do without becomes a named row of the
  plan, in the list's place, with its own prerequisites, and comes first.
- Rule 4: a class whose prerequisite can only be met from a pick list waits for that box.
- Rule 5: the "A or B" row names the half a later class needs.
- A corequisite that is only an option of a pick list is NOT named (tried: a 1-credit lab named out of "choose
  any five" made Zoology BS a semester longer). It stays the student's pick (coreq-box, 7 files).
- A class with a row of its own always beats a box: "A or B" with A a row still waits for A.
- Found through `moves-all` on the way (plans with moves and locks only; no default plan changed): an "A or B"
  row that gets named B counts B's credits before it goes in (ECE 3710 3 cr -> STAT 2050 4 cr made 19 of 18),
  and B is named only once B's own "prerequisite or corequisite" classes are behind it (EXSC 3270 before
  ZOOL 2420).
- `tests/check-order.mjs` + `tests/lib/order.mjs`: the checker; `tests/class-order.test.mjs`: the guard (the
  clear kinds stay at 0, the hand-checked programs keep their order).

## After (built 2026-12-15, same checker, 866 default plans)

| kind | before (files / findings) | after |
|---|---|---|
| **order-class** | 7 / 7 | **0 / 0** |
| **order-box** | 69 / 168 | **2 / 8** |
| **coreq-later** | 0 / 0 | **0 / 0** |
| box-earlier-assumed | 117 / 236 | 116 / 229 |
| box-earlier-named | 11 / 11 | 11 / 11 |
| other-half | 9 / 9 | 6 / 6 |
| other-half-needed-first | 24 / 38 | 33 / 47 |
| outside-not-planned | 245 / 328 | 256 / 340 |
| placement-below-1000 | 114 / 118 | 114 / 118 |
| coreq-later-no-shared-season | 2 / 2 | 2 / 2 |
| coreq-box | 7 / 7 | 7 / 7 |
| coreq-not-planned | 16 / 33 | 15 / 32 |

Clear-rule findings: **175 in 74 files -> 8 in 2 files**. The 8 left are ASL Secondary Education BA (both
years): ASL 3060 / 3150R / 3530 / 3510 need ASL 2020G, which the program holds only as a Gen Ed line
("Humanities Distribution ... ASL 2020G recommended"), one unnamed row the plan places late. Allow-listed in
`tests/class-order.test.mjs`. (The two "outside" kinds went up a little: a class the plan now names brings its
own outside prerequisites into view.)

Plans: **117 of 866 changed. 15 graduate later** (13 by one semester, 2 by a year), 1 sooner, **0 new semesters
over the credit limit**, 0 more warnings, 0 more corequisites apart. Total planned credits differ in 12 (a named
pick carries its real credits: MATH 1050 is 4, the list slot was 3).

Later, and why (each is the rule at work):
- accounting-minor, accounting-undergraduate-certificate, client-accounting-and-advisory-services certificate:
  ACC 2110 is now named and comes before ACC 2120 / ACC 2250 (they were in the same semester).
- english-creative-writing-emphasis-ba / -bs (both years): ENGL 4490 waits for the "Choose 3" box that holds
  ENGL 4420 / 4440 / 4450.
- spanish-english-translation certificate (both years, a year: SPAN 4120 runs in Spring only): SPAN 4110 waits
  for the "Complete one of the following" box.
- forensic-science-as (both years): MATH 1050 and MATH 1060 are named (63 credits instead of 61).
- geographic-information-systems certificate: the "A or B" row names GEOG 4100, the half a later class needs.
- pre-engineering-as (both years): CHEM 1210 waits for the box that holds MATH 1050; ENGR 2160 ends up alone in
  a fifth semester. The weakest of the set (a student placed into MATH 1210 has MATH 1050 covered).
- 2025-2026 operations-management certificate: a class waits for its box.

**Corrected by the second pass below**: Pre-Engineering AS is back to 4 semesters, the ASL findings are gone
(clear findings 0), and the reasons given above for Operations Management, GIS and English are replaced there.

Hand-checked plans (catalog facts above; **only the first six were read against the catalog** — the English,
Spanish, Zoology and Dance entries were "the plan ran and graduation / warnings were unchanged", not a catalog
check; the second pass below read English and Spanish against the catalog, Zoology and Dance are still NOT
checked against it): Graphic Design AAS (ART 1400 Fall 2027, ART 1410 Spring 2028, ART 1420
Fall 2028, ART 2400 Spring 2029); Computer Science BS (CS 1400 -> CS 1410 -> CS 2420 / CS 2370; CS 2810 before
CS 2600); Accounting minor and certificate (ACC 2110 -> ACC 2120); Client Accounting certificate (ACC 2110 ->
ACC 2250 -> ACC 3250 -> ACC 4250); Cybersecurity BS (MATH 1050 named in semester 1, before CS 2300); Forensic
Science AS (MATH 1050 -> CHEM 1210); English Creative Writing BA (ENGL 3090 and the "Choose 3" box before
ENGL 4490); Spanish-English Translation certificate; Zoology BS and Dance Ballet BFA (unchanged graduation, no
new warnings); ASL Secondary Education BA (the known exception).

Saved plans: nothing stored is touched. A saved move or lock is applied as before. One case is new: a saved
move of a list piece ("choice:4#0") whose row is now a named class no longer finds its row and is ignored
without a word, as any unknown saved id is today.

## Second pass (2026-12-15, branch order2): the later plans against UVU's own semester maps

Every program file carries UVU's published semester map (`gradPlan`, read from the program's catalog page
2026-10-18). Each later plan was laid against it; prerequisite sentences re-read from the live catalog 12-15
(`catalog.uvu.edu/search/?P=<class>`, browser user-agent, 1 request / 1.5 s): CHEM 1210, MATH 1050, MATH 1210,
ENGR 2160, ENGL 4490, SPAN 4110, SPAN 4120, ACC 2120, ACC 2250, GEOG 4100, ASL 3060 / 3150R / 3510 / 3530,
ASL 2020G: all equal to the site's data. The Pre-Engineering AS page's map was re-read live the same day.

| plan (later than before) | UVU's map | ours | verdict |
|---|---|---|---|
| pre-engineering-as (both years) | 4 semesters; **CHEM 1210 in semester 1**, MATH 1210 in 2, no MATH 1050 anywhere | was 5 | **planner too strict, fixed**: 4 semesters again |
| accounting certificate | 2 semesters (9 / 7) | 2 (9 / 7), the same rows | forced (ACC 2110 before ACC 2120); equals UVU's map |
| client accounting certificate | 4 semesters (3 / 3 / 3 / 3) | the same | forced (ACC 2110 -> 2250 -> 3250 -> 4250); equals UVU's map |
| accounting minor | 4 semesters | 3 | forced (ACC 2110 before ACC 2120); still shorter than UVU's map |
| 2025-26 operations management certificate | 4 semesters (3 / 6 / 6 / 6) | the same, row for row | equals UVU's map: the math pick first, MGMT 2240 / 2340 ("MATH 1050, 1055 or 1090 ... or placement") after |
| spanish-english translation certificate (both years) | 3 semesters: pick / SPAN 4110 + LANG 4500 / SPAN 4120 | 3 semesters with a gap: Fall, Spring, the next Spring | forced from a Fall start: SPAN 4110 needs SPAN 3050 or 3030 + 3040, SPAN 4120 needs SPAN 4110 and ran in Spring only (3 of 3 sampled terms) |
| GIS certificate | 2 semesters, SURV 2100 or GEOG 4100 in 2 | 3 | from the three "Needed first" classes the plan adds (MAT 1010, EGDT 1400, EGDT 1600): they fill semester 1, the elective box (EGDT 1040, which SURV 2100 needs) lands in 2, SURV 2100 runs in Spring only and GEOG 4100 in Fall only. UVU's map ignores SURV 2100's own prerequisites. Goes away with Tim's call on "Needed first" |
| english creative writing BA / BS (both years) | 8 semesters: ENGL 4420/4440/4450 in 7, ENGL 4490 in 8 | was 9, ENGL 4490 alone in the 9th | **planner too strict, fixed in the third pass (below)**: 8 semesters again |
| forensic science AS (both years) | 4 semesters, 61 credits: **MATH 1080** in 2, CHEM 1210 in 3, PHYS 2010 in 4 | was 5 semesters, 63 credits: MATH 1050 + MATH 1060 named | **fixed in the third pass (below)**: MATH 1080 named, 4 semesters, 61 credits |

Fixes (js/planner.js, general rules, each with a test seen failing first):
- **A class UVU's map starts in semester 1, whose prerequisite sentence allows a placement score
  (`prereqNonCourse`), does not wait for a pick list that merely offers the lower class.** A class with a row of
  its own is still waited for. Changes 2 of 866 plans (Pre-Engineering AS, both years), both a semester sooner.
  The checker counts these as `uvu-first-semester` (2), not as a clear finding.
- **ASL 2020G**: `covered()` ("a higher class of the program already brings the lower one in") cancelled itself
  out: ASL 3050, 3060, 3510 ... each pointed at another. When nobody brought the class in and a Gen Ed box of the
  program lists it, that box is planned first and names it ("ASL 2020G (needed for ...)"), as UVU's map does
  (ASL 2020G in semester 1). No new "Needed first" box is made this way. Changes 4 plans (ASL Secondary
  Education BA and Spanish Education BA, both years), none later.

Checker after the second pass: order-class 0, **order-box 0 (was 2 / 8)**, coreq-later 0, uvu-first-semester
2 / 2, box-earlier-assumed 112 / 213, box-earlier-named 13 / 33, the rest unchanged. **Clear findings 8 -> 0.**
Against the code before the first pass: 117 of 866 plans changed, **13 graduate later** (was 15), 1 sooner, 0 over
the credit limit, 0 more warnings.

### Engineering plans against UVU's maps (default plan: Fall start, 16 credits, no summers)

Compared by script (each class named in UVU's map: its semester there and in ours) for 16 files: Electrical,
Computer, Mechanical, Civil, Software BS, Pre-Engineering AS (both years), Electrical and Computer AAS,
Engineering Design Technology AAS / AS, Mechatronics BS and both AAS, the three pre-engineering APE emphases.
No engineering plan breaks a prerequisite (0 clear findings in all 16). Every difference is one of:
- **Math placement (answered 12-27, built 12-28: see "Math placement" below).** UVU's maps start Calculus I (MATH 1210) in semester 1; ours adds the
  "Needed first" MATH 1050 / MATH 1060 box and starts Calculus in semester 2, which shifts the math - physics -
  ECE chain one semester. Electrical BS **9 semesters vs UVU's 8**, Computer BS 9 vs 8, Software BS 9 vs 8,
  Electrical and Computer AAS 5 vs 4. This was so before 12-15 (accuracy wave 2, 10-18).
- **The 16-credit limit.** UVU's Mechanical map has two 18-credit semesters, Civil three 17s, Mechatronics BS a
  19 and a 17: Mechanical BS and Civil BS **10 semesters vs 8**, Mechatronics BS 10 vs 8 (math shift + limit).
- Engineering Design Technology AAS 5 vs 4 (UVU's map has an 18), AS 4 vs 4; Mechatronics AAS (both) 5 vs 4
  (MATH 1050 is in our semester 2, UVU's 1; cause not traced); the three pre-engineering APE emphases 5 vs 5.
- Pre-Engineering AS: 4 vs 4 after the fix; MATH 1220 is in our semester 3, UVU's 4 (earlier, allowed).

## Third pass (2026-12-15, branch order3): the six plans left too long, and Mechatronics AAS

Read live 12-15 (browser user-agent, 1 request / 1.5 s): the program pages of English Creative Writing BA,
Forensic Science AS and Mechatronics AAS (their semester maps equal the stored `gradPlan`), and
`catalog.uvu.edu/search/?P=<class>` for the classes below (all equal to the site's data).

| class | catalog says (12-15) |
|---|---|
| ENGL 4490 | Prerequisite(s): ( ENGL 4420, or ENGL 4440, or ENGL 4450 ) and ENGL 3090, each with a C- or better. Senior Status. University Advanced Standing |
| ENGL 4420 | Prerequisite(s): ENGL 3420 and University Advanced Standing |
| ENGL 3420 | Prerequisite(s): ENGL 2250 or ENGL 2250H with a C- or higher, and University Advanced Standing |
| PHYS 2010 | Prerequisite(s): **MATH 1050 or higher**. Corequisite(s): PHYS 2015 |
| MATH 1080 | 5 credits. "Is an accelerated version of MATH 1050 and MATH 1060." Prerequisite(s): MAT 1010 or MAT 1015 with a B or better, or placement |
| CHEM 1210 | Prerequisite(s): MATH 1080, MATH 1050, MATH 1055 or any higher MATH course ... or appropriate placement scores |
| MECH 2700 | Prerequisite(s): MECH 1300, MECH 1305. Corequisite(s): MECH 2705 |
| AET 1050 | Prerequisite(s): MAT 1010 or Departmental Approval |

| plan | UVU's map | before | after | verdict |
|---|---|---|---|---|
| english creative writing BA / BS (both years, 4 plans) | 8 semesters | 9 | **8** | fixed (rule 1). The capstone ENGL 4490 waited for the "Choose 1" list (ENGL 4420 / 4440 / 4450), and every class of that list waits for the "Choose 3" list (ENGL 3420 / 3440 / 3450); nothing told the first list to come early, so it sat behind every free elective. No stated prerequisite is bent: ENGL 2250 -> first list -> second list -> ENGL 4490, ENGL 3090 before ENGL 4490 |
| forensic science AS (both years) | 4 semesters, 61 credits | 5, 63 credits | **4, 61 credits** | fixed (rule 2). Semester 2 MATH 1080, 3 CHEM 1210 + PHYS 2010, 4 CHEM 1220 (UVU's map has PHYS 2010 in 4: earlier is allowed) |
| mechatronics AAS, Mechatronics emphasis | 4 semesters (15 / 15 / 16 / 14), MATH 1050 in semester 1 | 5, graduating a year later (Spring 2030) | unchanged | **traced; fixed 12-28 by math placement (below)**. The "Needed first" MAT 1010 box (MATH 1050: "MAT 1010 or MAT 1015 ... or appropriate math placement score") adds 4 credits, 64 in all; semester 1 cannot reach 16, so MECH 2700 + MECH 2705 (Spring only, 3 of 3 sampled terms) miss the fourth semester and wait a year. Measured: with MAT 1010 marked done the plan is UVU's map exactly (4 semesters, 15 / 15 / 16 / 14); with a 17-credit limit also 4 |
| mechatronics AAS, Automation and Electrical emphasis | 4 semesters, AET 1050 in semester 1, EGDT 1200 in 4 | 5 (EGDT 1200 alone in the fifth) | unchanged | **traced, not fixed: the same "Needed first" MAT 1010 box** (AET 1050: "MAT 1010 or Departmental Approval"; no placement route is written). 64 credits do not fit four 16-credit semesters here (reasoned from the class sizes: the first two semesters reach 15 each). A second cause would remain without the box (measured: MAT 1010 done is still 5): EGDT 1200 ran in Fall only (3 of 3 sampled terms) while UVU's map has it in semester 4, a Spring for a Fall start, and the plan keeps EGDT 1071 (its prerequisite) at the map's semester 3 |

Fixes (js/planner.js, general rules, each with a test seen failing on the code before):
1. **A list waits too.** When no class of a pick list can start until another pick list of the program is in,
   that other list's first piece is planned a semester before this one's (until now only a class with a row of
   its own pulled a list forward). Changes 4 of 866 plans (the English ones), all a semester sooner.
   Tried first and dropped: giving every unlabelled list the semesters of UVU's map rows that name its classes.
   It fixed English too, but changed 150 plans and made 8 graduate later (Construction Management BS, Dance BS,
   Musical Theatre BFA ...).
2. **"X or higher" follows UVU's map.** When a required class's prerequisite sentence says "X or higher", X is
   only one option of a pick list, and UVU's map names another option of that list instead (a higher-numbered
   class of the same subject, in a semester before every class that needs X), the plan names UVU's option and it
   counts as X for the classes after it (`mapOption`, `standIn`). The row shows only the class itself. Changes
   2 of 866 plans (Forensic Science AS), both a semester sooner and 2 credits shorter.
   The checker reads the same sentence the same way (`higher` in `tests/lib/order.mjs`: a higher class of the
   same subject named in time meets "X or higher"); that alone moved two soft counts on unchanged plans:
   other-half-needed-first 33 / 47 -> 19 / 22, outside-not-planned 256 / 340 -> 255 / 338.

Checker after the third pass (866 default plans, against the code before it): **6 changed, 6 graduate sooner,
0 later**, clear findings 0, 0 semesters over the credit limit, 2 plans with warnings and 2 with corequisites
apart (both as before). Against the code before the first pass: **7 plans still graduate later**, each forced
or equal to UVU's map (table of the second pass). Full suite on the merged tree: see chat.md.

## Math placement (built 2026-12-28; Tim, 2026-12-27: yes)

Offered to Tim: "should it assume students start in their program's first math class? I'd say yes, which cuts
Electrical from 9 semesters to 8." His answer: "could you just do the recommended changes right now".

**The rule** (`firstMath` in js/planner.js):
1. The program's **first math class** = the lowest-numbered MAT / MATH / STAT class with a required row of its own
   (not one side of a pick list), when its own prerequisite sentence accepts a placement score.
2. **Assumed** (no "Needed first" box): only the math classes *beneath* it, its prerequisites and theirs, that the
   program doesn't hold itself.
3. **Never assumed**: a math class the program requires; a prerequisite that isn't math; a math class that isn't
   beneath the first one (Forensic Investigation BS: MATH 1050 for PHYS 2010 stays, MATH 1080 isn't built on it; since later on 12-28 PHYS 2010
   waits for MATH 1080 instead, "MATH 1050 or higher").
4. **Nothing is assumed** when the program requires no math class (both the Automation AAS and most business
   minors), or when an all-math pick list of the program offers a lower class than its first one.
5. With a minor added, the major's first math decides; the minor's own only when the major requires none.
6. **Switched off** when the student says so (`settings.intro.math = { code, start }`, their word wins both ways), or
   when a real class (audit, added, outside credit), a saved move or a lock is one of the classes beneath, or a
   MAT / MATH class numbered below the first one. Then the plan is the one from before this change. Explore taps
   don't count: they are hypothetical.

On the page: one line under "Graduate ...": "Assumes you start in MATH 1210. **I need earlier math**", and the other
way round "Includes the math before MATH 1210. **I start in MATH 1210**". Gone once the first math class is taken.
Only an answer that differs from what the site would do by itself is saved, so a later audit can still change it.

**Before / after** (866 default plans, Fall start, 16 credits, no summers): **148 changed. Semesters: 63 one fewer,
3 two fewer, 81 the same, 1 more. Graduation: 57 a semester sooner, 9 a year sooner, 1 a semester later.** Clear
findings 0, semesters over the limit 0, warnings 2 and corequisites apart 2 (as before). Soft counts:
outside-not-planned 251 / 330 -> 197 / 272, placement-below-1000 114 / 118 -> 20 / 24, other-half-needed-first
19 / 22 -> 6 / 9, new kind math-placement 152 / 211.

| plan | UVU's map | before | after | why |
|---|---|---|---|---|
| Electrical BS | 8 | 9 (2025-26: 10) | **8** | 2025-26 equals UVU's map row for row |
| Computer BS, Software BS | 8 | 9 | **8** | |
| Electrical and Computer AAS | 4 | 5 | **4** | |
| Mechatronics AAS, Mechatronics emphasis | 4 | 5 | **4** | 15 / 15 / 16 / 14, equals UVU's map |
| Mechatronics AAS, Automation emphasis | 4 | 5 | 5 | it requires no math class, and AET 1050 names no placement route; EGDT 1200 (Fall only) would hold it at 5 anyway |
| Mechanical BS | 8 | 10 | 9 | 128 credits, UVU's map has two 18-credit semesters; with an 18 limit ours is 8 |
| Civil BS | 8 | 10 | 10 | 132 -> 127 credits; the last two semesters hold only CIVE 4810, then 4820. UVU: CIVE 4810 needs "at least three of" six classes, our data asks for all six. With an 18 limit ours is 8. **Fixed later on 12-28 ("3 of" is stored now): 9 semesters from Fall and from Spring** |
| Mechatronics BS | 8 | 10 | 10 | 16-credit limit (UVU's map has a 19 and a 17) |

**Started in Spring instead** (the site's default from late December): Electrical 9 -> 9 (both graduate Spring 2031;
ECE 3450 is left alone in the ninth), Computer and Software 9 -> 8, Civil 11 -> 9, Mechanical 9 -> 9.

Read one by one (longer, or 2+ semesters / a year):
- **2025-26 Information Management BS, 8 -> 9, a semester later, 123 credits both times.** MAT 1010's 4 credits had
  been filling free-elective credits, which let three semesters reach 16. Without it, 123 credits of 3-credit classes
  fit only one 16 and then 15s (16 + 7 x 15 = 121), so one 3-credit pick spills over. UVU's map is 120: it leaves out
  the IT 1200 / 1510 / 1600 / 2600 its own list options need. Correct under the 16 limit, left as is.
- 2025-26 Electrical BS (10 -> 8) and Statistics minor, both years (4 -> 2; UVU's map 5 at a slower pace): the math
  box is gone and the classes behind it move up, prerequisites kept.
- A year sooner with one semester less: Chemistry Professional BS (both years), 2025-26 Earth Science Education BS,
  2025-26 Water / Wastewater certificate, Enterprise Risk Management certificate, Mechatronics AAS: the
  old plans skipped a semester waiting for a last class that runs in one season; the new ones reach it a year earlier.

Charts: without the math box 18 charts would have crossed more lines than their limit; each has a hand layout in
`HINTS` (js/layout.js).

## Review fixes (2026-12-28, from an independent review of the live site)

The checker had two blind spots: it looked only at named classes, and only at plans that start in Fall, while a
visitor in late fall gets a Spring start. It now runs both starts (1,732 plans) and has three more clear rules:
`list-gated`, `list-order` (pick lists) and `not-last` (student teaching). On the code before: 130 clear findings in
90 plans; now 0.

1. **Student teaching goes last.** A class whose catalog prerequisite says "all (other) professional coursework"
   (EDSC 4850, 4990 and the like) waits for everything else (`lastWait` in planOnce). Its last semester may be shared
   by classes that aren't education classes, by classes UVU's own map puts there, and by classes that go with it.
2. **A grade too low for admission is taken again.** `admissionGrades` (js/matric.js) reads the page's matriculation
   section class by class (Computer Science: C+ in the CS classes, C in MATH 1210); `minGradeFor` uses the stricter
   of that and the requirement's own. Not for a student already in the program (`isAdmitted`, `opts.admitted`).
3. **A pick list waits until one of its classes can be taken**: the admission / Advanced Standing step that option
   needs, and its prerequisites. An option that needs a class from outside the plan doesn't count while another
   option needs only the plan's own classes. (Electrical Engineering minor: the 9 elective credits came first.)

4. **Dance Ballet BFA: 12 -> 8 semesters from Fall (UVU's map: 8), 11 -> 9 from Spring, no warning.** Two causes.
   DANC 4250R's corequisites, "( 4270R or 3270R ) and ( 3210R or 4210R or ... )", were read as all seven, so every
   third-year class waited for the others; `coreqExpr` now reads such sentences ("one of each"). And the Apply step
   waited for all four semesters of DANC 2210R; a class taken every semester now counts only as often as UVU's map
   has it before the first gated class. Spring is 9 because DANC 4350 (Fall only) and 4360 (Spring only) end the chain.
   No other plan changed.

Left as designed: minors, certificates and graduate programs still assume Advanced Standing (STANDING_RULE), so
their upper-division lists may be in the first semester (37 of the review's 39 programs, Psychology minor included).

Before / after: 84 plans changed from a Spring start (10 end later, none sooner), 76 from Fall (10 later, 2 sooner).
The later ones wait for something real: Illustration BFA (electives behind admission), Physical Education Teacher
(PETE 4250 runs in Fall only), Chinese Studies / HR Management / Peace and Justice / Statistics / Electrical minors
(a list behind a class of the same minor). Tests: `tests/plan-gates.test.mjs` (7), `tests/class-order.test.mjs`.

Third push (names and links): a list was named after a class in it ("MUSC 1150", 13 credits) and so hid that the
plan's "Large Ensemble" rows belong to it. With its real name, Music Education BS is 8 semesters from either start
(was 9); 2025-26 Painting and Drawing BFA 9 to 8 from Spring. No plan got longer. `scripts/fix-choice-labels.mjs`
was the one-time repair of the stored files; `nameChoices` in `scripts/lib/post.mjs` keeps a refresh from undoing it.

## Every plan against UVU's sample plan (2026-12-29)

Tim, 2026-12-29: "do whatever you recommend." The manager's reason: a plan longer than UVU's own sample makes students
and advisors doubt the site.

**The check:** `node tests/check-samples.mjs` (`--list` every longer plan, `--only <id>`, `--order` the class pairs in
another order, `--js <old js folder>` to measure old code, `--out x.json`, `--write` the guard's numbers). It makes the
site's default plan (16 credits, no summers) from Fall and Spring for all 861 of 866 program files that have a sample,
and says why each longer one is longer by planning it again with one rule off at a time. Takes about 4 minutes.

| longer than UVU's sample | Fall before | Fall now | Spring before | Spring now |
|---|---|---|---|---|
| all 861 | 185 | **137** | 230 | **167** |
| +1 / +2 / +3 / +4 | 136 / 27 / 18 / 4 | 119 / 14 / 3 / 1 | | 146 / 17 / 3 / 1 |
| current catalog | 81 | 58 | 105 | 71 |
| bachelor's, current | 57 | 22 | 80 | 42 |
| a near-empty semester before the last | 214 | 181 | 225 | 198 |

**What was wrong (planner, each one a rule, no program names):**
1. The greedy pass filled early semesters with whatever fit, so a long chain started late. `tighten` plans a long plan
   again (up to 24 times) with the classes that ran over, and all they wait for, moved up. A try is kept only when it
   ends sooner with no new warning, split corequisite, credit check or changed lock.
2. The Apply step waited for things that aren't part of admission: the later takes of a repeated class, list pieces UVU
   itself maps after the first gated class, and 3000+ classes picked from a list (`gateSetup`, `before`).
3. A cohort block over the credit limit, or with a class not running that season, stopped the program for a year. The
   leftovers now go with the next block (`spilled`). A summer block that only runs in summer may pass 9 credits.
4. Two false "Needed first" boxes: a lab asking for the lecture's prerequisite when the lecture accepts another class
   (CHEM 1110 in Biomedical Science and OTA), and an old number for a class the program has (PSY 3110 for SOC 3110).

5. A lock or a moved class keeps the order the plan had without it (`inOrder`): the plan is also made without the
   moves and locks, and that order is used first (the plain order is the fallback), so locking a semester changes
   nothing and a move changes only what it must. With a lock there is no further looking for a shorter plan.
6. A "Needed first" class whose own prerequisite sits in a Gen Ed box goes after that box (ZOOL 1090 after Biology).
   The checker accepts a whole summer over 9 credits when UVU's own map has that block (`wholeBlock`, tests/lib/order.mjs).

With "Max credits" beside the plan (2026-12-29, 6 to 18, js/plancap.js) two more rules matter:
- Classes that must be taken together and are more than the limit (Culinary Arts AAS: 13 credits, with a 12 limit) get a
  semester of their own when nothing else fits, and the plan says "taken together, 13 credits".
- A locked semester keeps its classes when the limit is lowered afterwards.

Digital Audio 9 to 11 → 8 from Fall, 12 → 9 from Spring; Respiratory Therapy 12 → 8 and 13 → 9; Web Design (IUX) 10 → 8
and 11 → 9; Music BA/BS 8.

**What stays longer, and why (Fall / Spring plans):**
| | | reason |
|---|---|---|
| 57 | 65 | UVU's sample has semesters over 16 credits (17 to 19), or eight full ones with no slack. Civil and Mechanical (127, 128 credits), teaching majors with a 12-credit last semester. The student can raise "Max credits" |
| 39 | 58 | a class that runs in one season only (UVU's class search, 3 years). Spring starts miss Fall classes |
| 20 | 19 | UVU's sample leaves out a prerequisite the class needs |
| 11 | 11 | a chain longer than the sample: short music certificates with a 1-credit class taken four times (+4), Six Sigma |
| 8 | 12 | two or more of these |
| 2 | 2 | an admission or Advanced Standing step |

2025-26 Aerospace Technology Management is +3 because UVU's first "semester" is a 45-credit block.
**Not fixed on purpose:** nothing was shortened by breaking a prerequisite, season or admission rule; `check-order` is
still 0. **Guard:** `tests/samples.test.mjs` + `tests/fixtures/sample-lengths.json`: a plan may not get longer than the
stored number; after a real reason (UVU changed a page) run `check-samples --write` and say why in the commit.

## Prerequisite gaps (2026-12-30)

Tim picked "Smart Advisor accuracy: fix the known prerequisite gaps". Measured with `check-order` (866 files, both
starts, old code against new). The checker got two kinds: `box-any-pick` (every class the row offers will do: no gap)
and `list-offers-named`; `ORDER_JS` / `--js` runs the old code through it.

| gap | program files before | now | findings before | now |
|---|---|---|---|---|
| a list before a class may give it the wrong class (`box-earlier-assumed`) | 52 | **4** | 172 | 12 |
| an "A or B" row names the half a later class doesn't take (`other-half`) | 6 | **2** | 12 | 4 |
| a "Needed first" box names one that some class behind it doesn't take | 6 | **0** | 18 | 0 |
| a list still offers a class with its own row (`list-offers-named`) | 17 | **0** | 50 | 0 |
| a prerequisite from outside is nowhere in the plan (`outside-not-planned`) | 204 | 197 | 555 | 545 |
| a corequisite from outside / only in a list | 15 / 7 | 15 / 7 | 64 / 14 | same |

(The old "111 files" of the first gap held 68 with nothing wrong: ECON 2010 takes all three classes of the math list.)
57 of 1,732 plans changed; none ends later, none has a new warning. Also 1,242 plans of students part-way, with random
picks, or 12 credits with summers: none later. Six short plans are a credit more, because the right half is a bigger class.

**The rules (planner.js):**
1. **A list row is narrowed to the classes the later class takes** (`narrow`, in planOnce): CS 4400 takes CS 3250, 3260,
   3270 or 3370, so the row before it no longer offers CS 3380. It never picks among those. Down to one class: the class
   gets its own row (`opts.mustPick`, SPAN 3050 before SPAN 3510G). On the plan item: `open` (option ids still open) and
   `openFor` (the classes that need it). `picknames.js` names such a row "MATH 1050, 1055 or 1090" when it is two or three
   classes that fit; the class panel shows them under Options and Unlocks.
2. **"A or B" of the program names the half every later class takes** (`halvesOf`; before only a plain "needs B" counted).
   A row that follows another "A or B" goes with the half named there (`unnamed`: GEOG 3600 then GEOG 3650).
3. **A "Needed first" box names the class everything behind it takes**: ENGL 2010, not MKTG 2200G (Organizational
   Leadership minor); MATH 1060, not EGDT 1600 without EGDT 1610 (Surveying certificate).
4. **A list no longer offers, or rates "easiest", a class that has its own row** (`open`), unless it can be repeated.
5. The catalog's typo "ENG 2010" (THEA 3722, HUM 4000R) is ENGL 2010: `TYPOS` in fetch-program.mjs + the stored files.

**What is left, and why:** Pre-Engineering AS (both years): UVU's map starts MATH 1210 in semester 1 on a placement score.
2025-26 Exercise Science outdoor (2): a "Needed first" class's own prerequisite in a Gen Ed box. 2025-26 Digital Cinema BS:
DCPR 3210 against an alternative inside a track. Earth Science Education BS: UVU contradicts itself, its row is "BIOL 1010 or
BIOL 1610", ENVT 3770 takes only BIOL 1010 and SCIE 2400 only BIOL 1610.
**Outside prerequisites (still assumed done, Tim's call), by reason:** below a "Needed first" box 82 files; "before or
with" classes 61; a retired class UVU still names 27; a minor's or certificate's ENGL 1010 / 2010, ASL 1020, MAT 1010 and the
like 36; what a class picked from a list needs 15. **Corequisites:** outside labs and partners stay unplanned; a
corequisite only in a list stays unnamed (naming it made Zoology longer).

Tests: `tests/prereq-gaps.test.mjs` (8; 6 fail with `ORDER_JS=<js/ of 486a66b>`, the ENG 2010 one on the old data).

## Re-test (2026-12-30)

A tester read eight plans against UVU's pages. Counted over the 413 current programs, both starts:

| finding | before | now |
|---|---|---|
| UVU wants every Gen Ed done before admission, the plan had some after Apply | 19 of 26 programs that ask it | 0 |
| UVU's page asks for an audition, the site only said "apply" | 8 of 14 programs | 0 |
| an elective list tied to the wrong rows of UVU's map | ~58 programs (119 files, both years) | 0 |
| two classes of one language sequence in one semester | 31 programs | 0 |
| internship, capstone or senior class two semesters or more ahead of UVU's map | 93 plans | ≤ 6 |
| a list row that can hold a class of other credits than the row (counted wrong once chosen) | 279 programs | 0 |
| a class with a range of credits: plan's number in the plan, the lowest one on the Schedule | 68 programs | 0 |

**Rules (planner.js):** `beforeGened` (from UVU's admission text) puts the Gen Eds before Apply. `mapNamed`: a list takes the map
rows that name its classes. Levels of one title (I, II, III) are chained only where the catalog names no prerequisite and
UVU's map doesn't take them side by side. `onTime`: internships, capstones, practicums and senior classes come at most one semester
before UVU's map, and only when the plan would run longer. A list UVU takes a credit at a time (`onMap`) keeps the map's
semesters. `opts.sizes` / `sizeRows`: a chosen class counts its own credits; a list that asks for credits keeps its total.
A corequisite inside an "A or B" isn't turned around any more (Ballet IV waited for the Repertory Ensemble).

**Longer now (current catalog), each because the old plan broke UVU's order:** Architecture (Spring) 10 → 11, Languages minor
2 → 3 (a sequence of four), the Integrated Community Studies certificate 3 → 4 / 5, Math Education, Occupational Therapy
Assistant B.S. and Acting B.F.A. (Spring) 8 → 9, Respiratory Therapy B.S. (Fall) 8 → 9 (UVU's own map has nine). Computer Science
Education (Spring) ends one term later. Four plans are shorter. Credits, over-limit semesters, warnings: unchanged (0).

**UVU's pages that are unclear or contradict themselves:** Culinary Arts lists CA 1160 before Apply, though the class needs
acceptance; Chemistry Education's map puts Gen Eds after the semester its text wants them done by (we follow the text);
"70% of content area courses" before admission isn't modelled; Theatre Studies A.A.'s Humanities row is "filled by a level I
foreign language course" with no class named.

Tests: `plan-order.test.mjs` (7), `pick-credits.test.mjs` (4; `ALL=1` = every program), `admission.test.mjs`, `picks.e2e.mjs`.

## What does not change (Tim's calls, listed in the report)

- **Outside prerequisites that are nowhere in the plan** (outside-not-planned, coreq-not-planned,
  placement-below-1000): adding them makes plans longer. Today: direct prerequisites of required classes get a
  "Needed first" box; deeper ones (MAT 1010 before MATH 1050) and ones for list options are assumed done.
- **Which half of "any one of" to assume** when all the alternatives sit in a box: the box goes first, unnamed.
- **A "Needed first" box that stands for several classes** (MATH 1050 for "MATH 1050 + MATH 1060 or MATH 1080").
- Saved moves and locks: nothing is migrated. A saved move of a list piece whose row is now a named class no
  longer finds its row and is ignored without a word, as any unknown saved id is today.
