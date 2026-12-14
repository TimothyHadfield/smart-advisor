# Concurrent enrollment (CE): what UVU says (read 2026-12-14)

Used by `data/concurrent.json` (`scripts/build-concurrent.mjs`) and `headStart` in `js/incoming.js`.

## Sources
1. **Course Classification List 2026-2027**, https://www.uvu.edu/concurrent/docs/course.classisfication.26.27.pdf: 187 classes under "CTE Courses / 2.0 GPA Requirement" and "Academic Courses / 3.0 GPA Requirement". Read by hand into `LIST`; the script stores the PDF's sha256 and refuses to build when it changes.
2. **UVU's live CE listings** (the JSON behind https://www.uvu.edu/concurrent/course-listing/ and `/live-interactive/`): 1689 high school rows and 491 online / livestream / live-interactive rows, the same number the server says it has. Rows name teachers: never stored.
3. **UVU's class search** (`data/sections/202640.json`, `202720.json`): each listing row's CRN says which class it really is. Measured on the high school rows: 1577 the same class and credits, 63 differ (typos such as "PHSY 1010", "SLSS 101R", wrong credits), 49 CRNs not found.
4. Cross-check only: the state's CE Master List for UVU (`https://ushe.edu/wp-json/utah-ceml/v1/courses?year=2026&institution_id=9`, 185 classes). Every PDF class is in it except AET 1150, AET 1155, AUT 1115 (there 1110L), AUT 2215 and DWDD 2610. Its credits are often old (COMM 1020 as 2; UVU's catalog, listing and class search all say 3), so it isn't used for credits.

## Readings
- The PDF prints four characters of a number: "CAW 140R", "DCPR 180L", "DANC 141R", "MKTG 220G", "PHIL 205G", "SLSS 101R" are 1400R, 1800L, 1410R, 2200G, 2050G, 1010R (the listing's CRNs agree).
- Its titles are sometimes old or wrong (EGDT 1040 "Applied AC Theory", POLS 1100 "Introduction to Political Science"). The listing (43 sections), the class search, the state list and the catalog all say POLS 1100 is American National Government, so the catalog's title is used.
- `note` "On UVU's list, but no … section": on the PDF, taught nowhere this year. `note` "Not on UVU's list, but taught at …": 12 classes whose CRN proves a high school section (PHYS 2010, EXSC 1097, INFO 2500 …).
- `extra`: no program or Gen Ed list in our data names it; title and credits are from the class search. `ask`: in neither (18 classes, mostly AET and the 3116–3118 language bridge classes), or DANC 1410R (the PDF and listing say "Introduction", the catalog "Intermediate").
- Left out: rows whose CRN is plainly another class (EDEL1010 J61 is HM 3000) and typed codes nothing confirms.
- The live catalog (catalog.uvu.edu) refused connections on 2026-12-14, so classes were checked against our stored catalog data, not live.

## Rules for every class
- https://www.uvu.edu/concurrent/students_parents/course-prerequisites/ : "3.0 cumulative GPA on accredited high school transcript (Academic course)"; "2.0 cumulative GPA on accredited high school transcript (CTE courses)"; "Homeschool students without an accredited transcript may substitute at ACT composite score of 22+ for academic course, or 19+ for CTE courses."
- https://www.uvu.edu/concurrent/docs/counselor.handbook.2026.pdf : "Students can earn up to 30 semester college credit hours per year through Concurrent Enrollment." "Students will pay full-price tuition for credits exceeding the 30-credit hour limit."
- `needs` shortens the same prerequisites page ("updated 7/15/26"). The page and the handbook differ on ENGL 2010 (ENGL 1010 with "C- or better" / "C or better"); the page is used, since the PDF list says "See UVU CE website for the most current list".
