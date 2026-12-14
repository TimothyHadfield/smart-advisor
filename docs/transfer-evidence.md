# Transfer classes: UVU's Transfer Guide (read 2026-12-14)

Used by `data/transfer/` (`scripts/build-transfer.mjs`) and `transferOf` in `js/incoming.js`.

## What UVU says about it
https://www.uvu.edu/transfer/credit/guide.html :
- "These courses have already been evaluated by UVU. If a course isn't listed, that is an indication that it simply hasn't been received and evaluated yet, not that the course isn't accepted by UVU."
- "UVU Equivalent Courses are subject to change without prior notice. Transfer credits will be awarded based on the equivalent in effect at the time UVU receives and evaluates the official transcript."
- "Credit will be awarded for courses completed with D- grades or higher." "For Multiple Transfer Courses, all courses at the transfer institution must be completed with a D- or higher to receive the equivalency listed."
- FAQ: "Transfer courses only fulfill the Global Intercultural (GI) requirement if they have been specifically approved with the GI attribute."

## Reading all of it
Endpoint: `https://userve.uvu.edu/BannerExtensibility/internalPb/virtualDomains.sztrnart_single_courses` (and `_multiple_courses`), query `max`, `offset`, `hold_sbgi=<school>`, `pfilter=` (must be present, may be empty). One answer stops at 5000 rows, but `offset` works, and the header `x-hedtech-totalcount` gives the real total (SLCC 6270). A read is accepted only when every page gives the same total, the rows add up to it, `ROW_NUMBER` runs 1..total, no single-class row comes twice (so none was skipped between pages), and every row names the school asked for.

## What the rows mean (measured over all ten schools)
- Each class has rows for one semester only (the guide sends the newest); the script still keeps the newest if that changes.
- A class with two or more UVU classes always has a connector on every row but the last: "OR" = one of them (SLCC MATH 1050: MATH 1055 or MATH 1050), "AND" = all. (The 12-01 note that there was none was wrong.) Three classes mix the two (BYU CELL 220, BYU-Idaho BIO 460, USU STAT 3000): no way to tell what goes together, so "ask".
- "NOT ACCEPTABLE" = none. "Being Evaluated", "More Info Needed", "SEE SHATATR COMMENTS", "CHALLENGE/EXPERIENTIAL", "ELIGIBLE FOR EL 1900", "NOT APPLICABLE" = UVU hasn't decided = "ask", even though they carry an elective's number (EL 1910, EL 3910).
- Titles with "Elective" / "Distribution" = elective credit; beware "Electric", "Electronic".
- `UVU_ATTRIBUTES` = the Gen Ed area UVU says the class fills (QL, HH, GI …). "WE - Writing Enriched" is left out.
- Multiple-class rows whose parts start in different semesters (Snow D8, SUU B6, U of U V4, Utah Tech B3 and B5) are marked "ask".
- No credit hours and no per-class lowest grade in the data. A few UVU codes are old ones today's catalog doesn't have.
- Plain electives and classes not accepted are stored without titles, to keep files near 200 KB.
