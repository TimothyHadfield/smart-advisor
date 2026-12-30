# Our programs against UVU's own pages (2026-12-30)

All **413 of 413** current-year (2026-27) programs were compared with their catalog.uvu.edu pages. The older year (2025-26) could not be: its pages live under `/archives/`, which robots.txt closes, and no old copy exists. Its files got the same corrections where they had the same shape.

## How
1. **Pages**: fetched 2026-12-30, one at a time, 1.5 s apart, generic user agent, 0 errors. `node scripts/fetch-all.mjs --year current --pages-only --delay 1500 --cache <dir>`.
2. **UVU changed vs we read it wrong**: every cached page went through our own parser again and was compared with the stored file (stored 10-18 and 12-16). **412 of 413 came out the same**, so UVU changed nothing that matters since; the one difference was a stale label of ours.
3. **A second reader**: `node scripts/compare-catalog.mjs --cache <dir>` reads the table rows without using the parser and checks total credits, every class, each area's credits, required vs pick-from-a-list, "or" classes, list credits and counts, the sample plan's classes, admission text, minimum grades, and words of the page that are nowhere in our file.
4. Every line it printed was read by hand against the page.

Result: 337 programs with no line at first; **346 after the fixes**. The other 67 have lines that are harmless or are listed under "Known, not fixed".

## Mistakes of ours, fixed (parser + data, tests T1–T8 in tests/parser.test.mjs)
| Program | UVU's page | We had |
|---|---|---|
| exercise-science-as | 12 cr "Any 1000-level course or higher" | a list of only CHEM 1210 + 1215 |
| hospitality-management-bs (both years) | 34 cr of 1000-level or higher courses, 6 suggested | a list of the 6 (24 cr at most) |
| financial-planning-and-wealth-management-bs, 2025-26 personal-financial-planning-bs | 17 cr of any course 1000 or higher, some suggested | a list of the suggested ones |
| environmental-studies-bs (both years) | 30 (31) cr "Choose any classes", some suggested | a list of the suggested ones |
| history-social-studies-education-bs (both years) | Social Studies Composite: all of its classes **and any ECON class** (2025-26: also two SOC/ANTH and one PSY) | "pick 18" from a 15-credit list, ECON nowhere |
| software-engineering-bs | 15 cr: any CS 3000+ class, or CS 2550 | a list of only CS 2550 |
| languages-minor (both years) | six credits above 3050 in the language, or LANG 3000 | only LANG 3000 |
| dance-education-bs (both years) | the ten EDSC/EDSP classes need a C or higher | no minimum grade |
| aviation-management-bs | admission: 25 aviation credits at C+ or higher, GPA 2.5 | no admission text |
| art-design-bfa-painting-drawing-emphasis (both years) | sample plan says "Art Core Elective" | "ART 4840" |
| 8 theatre / humanities programs and minors (both years) | "ENG 2010" as a prerequisite (UVU's typo for ENGL 2010) | a class that doesn't exist |

A free slot now counts any class the student has taken that nothing else uses; the suggested classes are in the box's catalog text ("Recommended: ...").

## Known, not fixed
- **Rules we don't check**: civil-engineering-bs at most two Technical electives and six credits at 4000 level; geography-minor "at most one of"; surveying-technology-aas EGDT 1600+1610 **or** MATH 1050+1060 as whole pairs; music-education-bs three tracks stored as one list; marketing-bs nine upper-division hours until matriculated; respiratory-therapy-bs all lower RESP before upper RESP.
- **Alternatives not shown**: forensic-science MATH 1080 can also be MATH 1050 + 1060; music-education keyboard exam or MUSC 1150/1160/2150/2160; music-minor MUSC 1105 after a low diagnostic score.
- **Things with no credits, not shown**: portfolio reviews (art and design, entertainment design), six semesters of Concert Attendance (music-ba, music-bs), the OPI score (spanish-education-ba).

## Odd on UVU's side
- Political Science pages write the 120 total on the first area line.
- Both pre-engineering emphases say 44 core credits but leave the core off the page; it is rebuilt from their sample plan (35 and 32). Two mechatronics AAS emphases: 48 on the page, 45 rebuilt.
- Typos: "ENG 2010", "ENGH 1005", "Core Requiremenrts".

## The lines the script still prints
Cross-listed codes (HIST 3800 / GEOG 3800, CHEM 3620, MICR 4100), classes typed as plain text (Dance), a class named only in a recommendation, "Choose from Distribution List" labels, and lists the script pairs wrongly (ENGL 4490, SLSS). Compare a new run with this page before believing a line.
