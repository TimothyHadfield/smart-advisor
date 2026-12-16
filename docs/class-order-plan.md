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

Hand-checked plans (catalog facts above): Graphic Design AAS (ART 1400 Fall 2027, ART 1410 Spring 2028, ART 1420
Fall 2028, ART 2400 Spring 2029); Computer Science BS (CS 1400 -> CS 1410 -> CS 2420 / CS 2370; CS 2810 before
CS 2600); Accounting minor and certificate (ACC 2110 -> ACC 2120); Client Accounting certificate (ACC 2110 ->
ACC 2250 -> ACC 3250 -> ACC 4250); Cybersecurity BS (MATH 1050 named in semester 1, before CS 2300); Forensic
Science AS (MATH 1050 -> CHEM 1210); English Creative Writing BA (ENGL 3090 and the "Choose 3" box before
ENGL 4490); Spanish-English Translation certificate; Zoology BS and Dance Ballet BFA (unchanged graduation, no
new warnings); ASL Secondary Education BA (the known exception).

Saved plans: nothing stored is touched. A saved move or lock is applied as before. One case is new: a saved
move of a list piece ("choice:4#0") whose row is now a named class no longer finds its row and is ignored
without a word, as any unknown saved id is today.

## What does not change (Tim's calls, listed in the report)

- **Outside prerequisites that are nowhere in the plan** (outside-not-planned, coreq-not-planned,
  placement-below-1000): adding them makes plans longer. Today: direct prerequisites of required classes get a
  "Needed first" box; deeper ones (MAT 1010 before MATH 1050) and ones for list options are assumed done.
- **Which half of "any one of" to assume** when all the alternatives sit in a box: the box goes first, unnamed.
- **A "Needed first" box that stands for several classes** (MATH 1050 for "MATH 1050 + MATH 1060 or MATH 1080").
- Saved moves and locks: nothing is migrated. A saved move of a list piece whose row is now a named class no
  longer finds its row and is ignored without a word, as any unknown saved id is today.
