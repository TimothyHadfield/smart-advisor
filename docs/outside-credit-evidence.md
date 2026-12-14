# Outside credit: what UVU says (read 2026-12-01)

Used by `js/credit.js`, `data/outside-credit.json` and the limits in the Outside credit sheet. Everything here was read live on 2026-12-01.

## The exam tables
- Pages: https://www.uvu.edu/transfer/credit/ap-scores.html, `ib-scores.html`, `clep-scores.html`, `dsst-scores.html` (same folder). `scripts/build-outside-credit.mjs` reads them weekly; each row keeps its page and the date.
- https://www.uvu.edu/transfer/credit/ : "The credit awarded for standardized tests is determined by the Utah System of Higher Education (USHE). A course or test cannot be counted for credit if it has already been awarded though AP, CLEP, or other forms of credit by examination, or if it has been awarded through UVU coursework." So a class counts once.
- Transfer FAQ: "UVU only awards credit based on official transcripts and score reports"; "even if a course transfers as a 'G' course, it will rarely meet the GI requirement". So outside credit never fills a Global/Intercultural box.
- AP page: "NO CREDIT AWARDED FOR CALCULUS AB SUBSCORE IF CALCULUS BC SCORE OF 3, 4 OR 5".
- Policy 522 5.3.3: "Grades shall be awarded as 'CR' and shall not be calculated in the student's GPA." 5.3.4: "Duplicate credit for tests and coursework shall not be applied."

### Lines that count for nothing ("ask UVU"), and why
- One class OR the other: AP Biology 4–5, AP Music Theory 5.
- Credits differ from the catalog: AP Calculus AB 3 (MATH 1050 for 3, the catalog says 4), IB Visual Arts SL (ART 1010 for 6).
- No credits in the table: the IB math rows, IB French B SL (FREN 1010), DSST Math for Liberal Arts.
- The code isn't in today's catalog: ARTH 2720, LANG 1010–2020G (Italian), THEA 1230, HIST 1510, PYS 1010, SOC 1010 (the catalog has SOC 1010G), MAT 1060, ACC 1150, HLTH 2600; SS / QL / PYS 1900 (no such subject).
- Listed twice with different credit: IB Geography SL. Titled "Elective" but given a class: IB Chemistry SL.
- CLEP languages 59+: the table gives 1020 and 2010 but not 1010.

- A higher score on an unclear row counts nothing even when the lower score's row is clear (AP Biology 4–5, AP Music Theory 5, CLEP French/German/Spanish 59+): UVU gives those scores their own row, so the lower row isn't assumed. Two rows for the same score: the clear one counts.
- "Does not fill Global Intercultural graduation requirement": the catalog shows G/I only as a class the program requires (its code ends in G). A score never fills a degree's only one ("Doesn't fill Global/Intercultural"; box, plan, Classes and % stay open).

## UVU credits (residency)
- https://catalog.uvu.edu/graduation/ : "Academic certificates require 25% of earned credit hours (rounded up)"; "Associate's degrees require 15 credit hours"; BAP and BAS "require 21 credit hours"; "Bachelor's of Arts (BA) and Bachelor's of Science (BS) degrees require 30 credit hours (10 credits of those 30 shall have been completed within the last 45 credit hours earned for the degree)". "These credits can be earned at a UVU campus or site, through any delivery method, and through high school concurrent enrollment."
- Policy 522 (https://policy.uvu.edu/getDisplayFile/671a70c395d0b9024b195d9f) 4.2.3: BA/BS and professional bachelor's 30, BAP/BAS 21, associate 15, certificates 25%. 3.32: UVU credits are "Credits completed at UVU. Does not include transfer credit, credit for prior learning, and remedial credit."
- The 10-of-the-last-45 rule is stated for the BA and BS only. Programs can ask for more (Electrical Engineering B.S. 32, Software Development B.A.S. 31), so the sheet says so.

## Prior-learning cap
- https://www.uvu.edu/cpl/faq.html and Policy 525 4.6.6 (https://policy.uvu.edu/getDisplayFile/5ef4dfa9bc6e2b201de3cfe3): "No more than 10 required credits toward a certificate of completion, 30 required credits toward an associate degree or 50 credits toward a bachelor's degree may be awarded through credit for prior learning. Credit for prior learning is not eligible for use in a certificate of proficiency."
- Do exams count toward it? https://www.uvu.edu/cpl/ lists standardized exams as a kind of prior-learning credit, and Policy 525 3.5 says "Credit for prior learning is typically categorized as military credit, training credit, credit by exam or portfolio credit". Policy 522 treats exams in a section of their own (5.3). The site takes the careful reading: exams count toward the cap, and what goes over it counts for nothing.

## Registration day
UVU's semester pages only say "by credit hours earned". No page read says whether AP or transfer credit counts, so the registration line uses the audit's classes alone.

## Transfer Guide (found, not built)
**Built 2026-12-14: see `docs/transfer-evidence.md`, which corrects this section** (paging works with `offset`; MATH 1050's two answers do carry an "OR").
Base https://userve.uvu.edu/BannerExtensibility/internalPb/virtualDomains.sztrnart_single_courses (and `_multiple_courses`, `_schools`), query `max=5000&hold_sbgi=<school code>&pfilter=`. SLCC 004290 is 2.1 MB raw: subject, number, title, term, UVU subject/number/title, attributes, connector. "ZZZ 0000 NOT ACCEPTABLE" = no credit; one class can have several terms. Codes: Why not yet (measured 2026-12-01 on SLCC): the answer stops at exactly 5000 rows (so it's cut off; paging not worked out), there are no credit hours or lowest grade, and core classes have two answers with the same date and no connector (MATH 1050 gives MATH 1055 and MATH 1050; MATH 1030 and 1040 too), so the safe version would say "ask UVU" for the classes most people bring. Other codes: BYU 004266, BYU-Idaho 000926, U of U 004274, USU 004276, Weber 004282, Snow 004273, SUU 004271, Utah Tech 004272, Westminster 004284, Ensign 004270.

## Not used
Cheap-credit hints: UVU's pages give no per-exam prices or pass rates to state as fact, so nothing was built.
