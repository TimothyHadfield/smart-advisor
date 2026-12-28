// Hand-entered readings of prerequisite sentences the parser cannot read.
//
// The parser (parseReqExpr in scripts/fetch-program.mjs) reads a sentence without knowing the student's major, so
// "If a computer engineering major, also ECE 2700" became a class everybody needs, and lists such as "POLS 1100,
// HIST 1700, HIST 2700, or CJ 1010" became "all of them".
// Each reading names the course, the field and the EXACT catalog sentence it was made from. It is used only when the
// fetched sentence is that sentence: a changed sentence goes back to the parser's reading, and
// tests/readings.test.mjs fails until a person has read the new one.
//
//   read     what everyone needs (also: minors, certificates, every major the sentence doesn't name)
//   byMajor  majors whose need differs. Their case REPLACES `read`; js/planner.js forMajor picks it by the
//            program's name (a name starts with one of `majors`, the longest match wins)
// Rule: a requirement that really applies must never disappear. A sentence that can be read two ways is not here
// (LEFT below lists those on purpose).

// "at least n of" these classes, as "and" / "or" so that every reader of the data understands it: of any (size - n + 1)
// of them, one must be taken (3 of 6: every group of four holds one). n and of are for showing it ("3 of ...").
export function atLeast(n, of) {
  const groups = (k, from) => (k === 0 ? [[]] : from.flatMap((c, i) => groups(k - 1, from.slice(i + 1)).map((r) => [c, ...r])));
  return { and: groups(of.length - n + 1, of).map((or) => ({ or })), n, of };
}
// 'A & (B | C)' -> { and: ['A', { or: ['B', 'C'] }] }, '3 of (A | B | C | D)' -> atLeast, '' -> null
export function expr(s) {
  const t = s.match(/[()&|]|\b\d of\b|[A-Z]{2,5} \d{4}[A-Z]{0,2}/g) || [];
  let i = 0;
  const item = () => {
    if (/^\d of$/.test(t[i])) return atLeast(+t[i++][0], item().or);
    if (t[i] !== '(') return t[i++];
    i++; const e = list(); i++; return e;
  };
  const list = () => {
    const out = [item()];
    let op = null;
    while (t[i] === '&' || t[i] === '|') {
      if (op && op !== t[i]) throw new Error(`mixed & and | without parentheses: ${s}`);
      op = t[i++]; out.push(item());
    }
    return out.length === 1 ? out[0] : op === '&' ? { and: out } : { or: out };
  };
  return t.length ? list() : null;
}

// The same requirement with every "or" holding single classes: (A & B) | C -> (A | C) & (B | C). The planner counts a
// class outside the program as met, so a pair the program doesn't have ("IM 2600 and IM 2800") would meet the "or"
// by itself and free the class of the pair the program does have. One class an alternative, it can't.
export function flat(e) {
  if (!e || typeof e === 'string') return e;
  const clauses = (x) => (typeof x === 'string' ? [[x]] : x.and ? x.and.flatMap(clauses)
    : x.or.map(clauses).reduce((a, b) => a.flatMap((p) => b.map((q) => [...new Set([...p, ...q])]))));
  if (!e.or ? !e.and.some((x) => x.or?.some((y) => y.and)) : !e.or.some((x) => x.and)) return e;
  const all = clauses(e);
  // a clause that holds another one whole says nothing new
  const kept = all.filter((c, i) => !all.some((d, j) => j !== i && d.every((k) => c.includes(k)) && (d.length < c.length || j < i)));
  const out = kept.map((c) => (c.length === 1 ? c[0] : { or: c }));
  return out.length === 1 ? out[0] : { and: out };
}
// a reading as it is stored
export const stored = (s) => flat(expr(s));

// the majors as their program names start
const CS = ['Computer Science'], SE = ['Software Engineering'], CE = ['Computer Engineering'];
const DGM = ['Animation and Game Development', 'Digital Audio', 'Digital Cinema Production', 'Digital Communication Technology', 'Web Design and Development'];
const EXSC = ['Exercise Science'];
const PETE = ['Physical Education'];
const REC = ['Outdoor Recreation Management', 'Exercise Science and Outdoor Recreation - Outdoor Recreation Management'];
const when = (majors, read) => ({ majors, read });

const ZOOL = 'ZOOL 2320 & ZOOL 2325';
const M = '(MATH 1050 | MATH 1055)';
const MS = '(STAT 1040 | STAT 1045 | MATH 1050 | MATH 1055)';
// "EXSC Majors: ... PETE Majors: ... REC Majors: ...": one clause per major. The EXSC clause (the strictest) is also
// what everyone else keeps. It is named for EXSC too, so an EXSC + PETE double major needs both.
const threeWay = (exsc, pete, rec) => ({ read: exsc, byMajor: [when(EXSC, exsc), ...(pete ? [when(PETE, pete)] : []), ...(rec ? [when(REC, rec)] : [])] });

// A first part with no label ("ZOOL 2320 ... PETE Majors: ... REC Majors: ...") is everyone's: the labeled parts come
// on top of it.
const onTop = (all, pete, rec) => ({ read: all, byMajor: [when(PETE, `${all} & ${pete}`), when(REC, `${all} & ${rec}`)] });

const EX3700 = 'EXSC Majors: ZOOL 2320 (or 2320H), ZOOL 2325 (or 2320L), and EXSC 2700G all with a C- or higher and ( MATH 1050 or MATH 1055 ). PETE Majors: PETE 2700 and ZOOL 1090 with a C- or higher and ( MATH 1050 or MATH 1055 ). All: University Advanced Standing';
const ART_AAS = 'ART 1110 , ART 1120 , ART 1400 , ART 1410 , ART 1420 , formal acceptance to Associate of Applied Science in Graphic Design (AAS) Program by portfolio review, or department approval.';
const MECH_PAIRS = 'AET 2250 and AET 2255 , or MECH 2550 and MECH 2555 , University Advanced Standing. It is also recommended that students in the AET program take AET 2270 and AET 2275';
const FORENSIC = 'ZOOL 1090 , or ZOOL 2320 and ZOOL 2325 , Accepted into BS Forensic Science Program, University Advanced Standing';
const NSS = 'University Advanced Standing; POLS 1100 , HIST 1700 , HIST 2700 , or CJ 1010';

export const READINGS = [
  // ----- major conditions -----
  { course: 'CS 3060', field: 'prereqs',
    text: 'CS 2370 , CS 2420 , and University Advanced Standing. If a computer science or software engineering major, also CS 2810 and matriculation to computer science or software engineering. If a computer engineering major, also ECE 2700 and ECE 3730',
    read: 'CS 2370 & CS 2420', byMajor: [when([...CS, ...SE], 'CS 2370 & CS 2420 & CS 2810'), when(CE, 'CS 2370 & CS 2420 & ECE 2700 & ECE 3730')] },
  { course: 'ART 1410', field: 'prereqs', text: 'ART 1400 . For DGM majors: DGM 1110 , DWDD 1400 .',
    read: 'ART 1400', byMajor: [when(DGM, 'ART 1400 & DGM 1110 & DWDD 1400')] },
  { course: 'ART 1420', field: 'prereqs', text: 'ART 1400 . For DGM majors: DGM 1110 and DWDD 1410 .',
    read: 'ART 1400', byMajor: [when(DGM, 'ART 1400 & DGM 1110 & DWDD 1410')] },
  { course: 'ART 1420', field: 'prereqs', text: 'ART 1400 . For DGM majors: DGM 1110 and DWDD 1430 .',
    read: 'ART 1400', byMajor: [when(DGM, 'ART 1400 & DGM 1110 & DWDD 1430')] },
  { course: 'EXSC 2500', field: 'prereqs',
    text: 'EXSC Majors: ZOOL 2320 (or 2320H), ZOOL 2325 (or 2320L), all with a C- or higher and ( MATH 1050 or MATH 1055 ). PETE and REC Majors: ZOOL 1090 .',
    ...threeWay(`${ZOOL} & ${M}`, 'ZOOL 1090', 'ZOOL 1090') },
  { course: 'EXSC 2500', field: 'precoreqs',
    text: 'ZOOL 2420 (or 2420H), ZOOL 2425 (or 2420L), EXSC 2700G all with a C- or higher and ( MATH 1050 or MATH 1055 ). PETE Majors: PETE 2700 with a C- or higher and ( MATH 1050 or MATH 1055 ). REC Majors: REC 2200 .',
    ...onTop(`ZOOL 2420 & ZOOL 2425 & EXSC 2700G & ${M}`, 'PETE 2700', 'REC 2200') },
  { course: 'EXSC 3500', field: 'prereqs',
    text: 'ZOOL 2320 (or 2320H), ZOOL 2325 (or 2320L), all with a C- or higher and MATH 1050 or MATH 1055 . PETE Majors: ZOOL 1090 and PETE 2700 both with a C- or higher and MATH 1050 or MATH 1055 . REC Majors: ZOOL 1090 and REC 2200 both with a C- or higher and STAT 1040 or STAT 1045 or MATH 1050 or MATH 1055 . All: University Advanced Standing',
    ...onTop(`${ZOOL} & ${M}`, 'ZOOL 1090 & PETE 2700', `ZOOL 1090 & REC 2200 & ${MS}`) },
  { course: 'EXSC 3550', field: 'prereqs',
    text: 'EXSC Majors: ZOOL 2320 (or 2320H), ZOOL 2325 (or 2320L), all with a C- or higher and ( MATH 1050 or MATH 1055 ). PETE Majors: ZOOL 1090 and PETE 2700 both with a C- or higher and ( MATH 1050 or MATH 1055 ). REC Majors: ZOOL 1090 and REC 2200 both with a C- or higher and ( STAT 1040 or STAT 1045 or MATH 1050 or MATH 1055 ). All: University Advanced Standing',
    ...threeWay(`${ZOOL} & ${M}`, `ZOOL 1090 & PETE 2700 & ${M}`, `ZOOL 1090 & REC 2200 & ${MS}`) },
  { course: ['EXSC 3700', 'ZOOL 3700'], field: 'prereqs', text: EX3700,
    ...threeWay(`${ZOOL} & EXSC 2700G & ${M}`, `PETE 2700 & ZOOL 1090 & ${M}`) },
  { course: 'EXSC 3730', field: 'prereqs',
    text: 'EXSC Majors: ZOOL 2320 (or 2320H), ZOOL 2325 (or 2320L), and all with a C- or higher and ( MATH 1050 or MATH 1055 ). PETE Majors: ZOOL 1090 and Pre or Co-requisite PETE 2700 both with a C- or higher and ( MATH 1050 or MATH 1055 ). REC Majors: ZOOL 1090 and Pre or Co-requisite REC 2200 both with a C- or higher and ( STAT 1040 or STAT 1045 or MATH 1050 or MATH 1055 ). All: University Advanced Standing',
    ...threeWay(`${ZOOL} & ${M}`, `ZOOL 1090 & PETE 2700 & ${M}`, `ZOOL 1090 & REC 2200 & ${MS}`) },
  { course: 'EXSC 4300', field: 'prereqs',
    text: 'EXSC Majors: ZOOL 2320 (or 2320H), ZOOL 2420 (or 2420H), and Pre or Co-requisite EXSC 2700G all with a C- or higher and ( MATH 1050 or MATH 1055 ). REC Majors: ZOOL 1090 and Pre or Co-requisite REC 2200 both with a C- or higher and ( STAT 1040 or STAT 1045 or MATH 1050 or MATH 1055 ). All: University Advanced Standing.',
    ...threeWay(`ZOOL 2320 & ZOOL 2420 & EXSC 2700G & ${M}`, null, `ZOOL 1090 & REC 2200 & ${MS}`) },
  { course: 'CS 4720R', field: 'prereqs',
    text: 'University Advanced Standing, CS 2420 if a Computer Science, Software Engineering, Computational Data Science or BAS Software Development major.',
    read: '', byMajor: [when([...CS, ...SE, 'Computational Data Science', 'Software Development'], 'CS 2420')] },
  { course: 'PSY 3200', field: 'prereqs',
    text: '( PSY 1010 or PSY 1100 ) with grade C- or higher or (Community Health major HLTH 2800 or HLTH 3260 ) with grade C- or higher, and ( ENGL 2010 or PSY 2020 with a grade of C- or higher), and University Advanced Standing',
    read: '(PSY 1010 | PSY 1100) & (ENGL 2010 | PSY 2020)',
    byMajor: [when(['Community Health'], '(PSY 1010 | PSY 1100 | HLTH 2800 | HLTH 3260) & (ENGL 2010 | PSY 2020)')] },
  { course: 'SW 6830', field: 'prereqs', text: 'SW 6820 or admission into the Advanced Standing MSW Program',
    read: 'SW 6820', byMajor: [when(['Master of Social Work Advanced Standing'], '')] },
  { course: 'SW 6950', field: 'prereqs', text: 'SW 6400 or admission into the Advanced Standing MSW Program',
    read: 'SW 6400', byMajor: [when(['Master of Social Work Advanced Standing'], '')] },

  // ----- any-of lists and paired alternatives read as "all" -----
  { course: 'AIST 3580G', field: 'prereqs',
    text: 'ENGL 2010 , University Advanced Standing, and one of the following: POLS 1000 , POLS 1100 , HIST 1700 , HIST 1740 , HIST 2700 , HIST 2710',
    read: 'ENGL 2010 & (POLS 1000 | POLS 1100 | HIST 1700 | HIST 1740 | HIST 2700 | HIST 2710)' },
  { course: 'NSS 3010R', field: 'prereqs', text: 'University Advanced Standing; POLS 1100 , HIST 1700 , or HIST 2700 , or CJ 1010',
    read: 'POLS 1100 | HIST 1700 | HIST 2700 | CJ 1010' },
  { course: ['NSS 4600', 'NSS 4750R'], field: 'prereqs', text: NSS, read: 'POLS 1100 | HIST 1700 | HIST 2700 | CJ 1010' },
  { course: 'BOT 4650', field: 'prereqs', text: '[ BOT 1800 , BOT 2050 , BOT 2100 , or BOT 2400 ] and University Advanced Standing; BOT 1800 recommended',
    read: 'BOT 1800 | BOT 2050 | BOT 2100 | BOT 2400' },
  { course: 'INFO 3430', field: 'prereqs',
    text: '[ INFO 2410 and ( INFO 2420 or CYBR 2700 )] or [ IM 2600 and IM 2800 ] each with a grade of C- or higher within the past seven years] and ( MKTG 2200G or ENGL 2100 ) and University Advanced Standing',
    read: '((INFO 2410 & (INFO 2420 | CYBR 2700)) | (IM 2600 & IM 2800)) & (MKTG 2200G | ENGL 2100)' },
  { course: ['MECH 3500', 'MECH 3505'], field: 'prereqs', text: MECH_PAIRS, read: '(AET 2250 & AET 2255) | (MECH 2550 & MECH 2555)' },
  { course: ['MECH 2300', 'MECH 2305'], field: 'precoreqs', text: 'MECH 2200 and MECH 2205 or AET 2110 and AET 2115',
    read: '(MECH 2200 & MECH 2205) | (AET 2110 & AET 2115)' },
  { course: ['FSCI 3600', 'ZOOL 3600'], field: 'prereqs', text: FORENSIC, read: 'ZOOL 1090 | (ZOOL 2320 & ZOOL 2325)' },
  { course: 'GEOG 3100', field: 'prereqs',
    text: '( MAT 1030 , MAT 1035 , STAT 1040 , STAT 1045 , MATH 1050 , MATH 1055 , or higher) and ( GEO 1010 or GEOG 1000 or GEOG 1300 or equivalent); and University Advanced Standing',
    read: '(MAT 1030 | MAT 1035 | STAT 1040 | STAT 1045 | MATH 1050 | MATH 1055) & (GEO 1010 | GEOG 1000 | GEOG 1300)' },
  { course: 'MAT 2030', field: 'prereqs',
    text: 'One of the following (within department time limits): MAT 1030 or higher, STAT 1040 or higher, MATH 1050 or higher with a grade of C– or higher.',
    read: 'MAT 1030 | STAT 1040 | MATH 1050' },
  { course: 'INFO 2100', field: 'prereqs', text: '( ENGL 1010 , ENGH 1005 , or higher) and ( MAT 1030 or higher)', read: '(ENGL 1010 | ENGH 1005) & MAT 1030' },
  { course: 'MICR 4500', field: 'prereqs', text: 'BIOL 3400 , or BIOL 3550 or MICR 3450 or MICR 2060 and University Advanced Standing.',
    read: 'BIOL 3400 | BIOL 3550 | MICR 3450 | MICR 2060' },
  { course: 'STAT 4400', field: 'prereqs',
    text: '[( STAT 2040 or STAT 2050 ) and MATH 2270 ] or STAT 3000 , both with a grade of C or higher, and University Advanced Standing',
    read: '((STAT 2040 | STAT 2050) & MATH 2270) | STAT 3000' },
  { course: 'PSY 3430', field: 'prereqs',
    text: 'PSY 2710 (with C- grade or higher) or ZOOL 2320 and ZOOL 2420 (with C- grade or higher in both courses) and ENGL 2010 (with a C- or higher) or PSY 2020 (with a C- or higher), and University Advanced Standing',
    read: '(PSY 2710 | (ZOOL 2320 & ZOOL 2420)) & (ENGL 2010 | PSY 2020)' },
  { course: 'PSY 3450', field: 'prereqs',
    text: 'PSY 2710 (with C- grade or higher) or ZOOL 2320 and ZOOL 2420 (with C- or higher in both courses) and ENGL 2010 (with a C- or higher) or PSY 2020 (with a C- or higher), and University Advanced Standing.',
    read: '(PSY 2710 | (ZOOL 2320 & ZOOL 2420)) & (ENGL 2010 | PSY 2020)' },
  { course: 'SURV 3210', field: 'prereqs',
    text: 'EGDT 1400 , SURV 1220 , MATH 1060 , or ( EGDT 1600 and 1610 ), or appropriate math placement score, and University Advanced Standing, Completed and Approved Matriculation into any Surveying and Mapping degree program.',
    read: 'EGDT 1400 & SURV 1220 & (MATH 1060 | (EGDT 1600 & EGDT 1610))' },
  { course: 'ASL 3710', field: 'prereqs', text: 'ASL 3050 and ( ASL 3510 or 3520 or 3530 ) and University Advanced Standing',
    read: 'ASL 3050 & (ASL 3510 | ASL 3520 | ASL 3530)' },

  // ----- a count ("at least three of") read as "all" -----
  { course: 'CIVE 4810', field: 'prereqs',
    text: 'University Advanced Standing, Formal Acceptance into Civil Engineering Program, and at least three of the following courses: CIVE 3010 , CIVE 3130 , CIVE 3210 , CIVE 3320 , CIVE 3410 , and CIVE 3610 , or Program Approval.',
    read: '3 of (CIVE 3010 | CIVE 3130 | CIVE 3210 | CIVE 3320 | CIVE 3410 | CIVE 3610)' },
  // (three 1-credit enrollments, at least one of them 2840R: only 2840R is a must. The one program with it takes 2840R three times)
  { course: 'THEA 4840R', field: 'prereqs',
    text: 'Theatre Major in BFA Theatre Arts; complete a total of 3 credits out of THEA 1840R and THEA 2840R (one of which must be 2840R), or receive department approval; Successful Completion of Sophomore Review; University Advanced Standing',
    read: 'THEA 2840R' },

  // ----- "all" read as any-of, or a class lost (too loose) -----
  { course: ['ART 2400', 'ART 2430'], field: 'prereqs', text: ART_AAS, read: 'ART 1110 & ART 1120 & ART 1400 & ART 1410 & ART 1420' },
  { course: 'ART 2440', field: 'prereqs',
    text: 'ART 1110 or ART 1210 , ART 1120 , ART 1400 , declared Entertainment Design (AAS), or formal acceptance to Associate of Applied Science in Graphic Design (AAS) Program by portfolio review, or department approval',
    read: '(ART 1110 | ART 1210) & ART 1120 & ART 1400' },
  { course: 'ART 3670R', field: 'prereqs', text: '( ART 1110 or ART 1020 ), ART 2680 , University Advanced Standing, or department approval',
    read: '(ART 1110 | ART 1020) & ART 2680' },
  { course: ['ART 3680R', 'ART 4680R'], field: 'prereqs', text: '( ART 1110 or ART 1020 ), ART 2680 , University Advanced Standing, or departmental approval',
    read: '(ART 1110 | ART 1020) & ART 2680' },
  { course: ['EDEC 2700', 'EDEC 2720'], field: 'prereqs',
    text: 'ACT (or equivalent) composite score of 21+, or ( ENGL 1010 or ENGL 1005 or higher) with a minimum grade of C-, EDEC 2600 with a B- or higher',
    read: '(ENGL 1010 | ENGL 1005) & EDEC 2600' },
  { course: ['EDEC 2700', 'EDEC 2720'], field: 'prereqs',
    text: 'ACT (or equivalent) composite score of 21+, or ( ENGL 1010 or ENGH 1005 or higher) with a minimum grade of C-, EDEC 2600 with a B- or higher',
    read: '(ENGL 1010 | ENGH 1005) & EDEC 2600' },
  { course: 'SURV 2240', field: 'prereqs', text: 'EGDT 1400 , EGDT 1610 or MATH 1060 or equivalent.', read: 'EGDT 1400 & (EGDT 1610 | MATH 1060)' },
  { course: 'SURV 2310', field: 'prereqs',
    text: 'EGDT 1400 , MATH 1060 or EGDT 1600 and 1610 or appropriate math placement score, Completed and Approved Matriculation into any Surveying and Mapping degree program.',
    read: 'EGDT 1400 & (MATH 1060 | (EGDT 1600 & EGDT 1610))' },
  { course: 'SURV 3230', field: 'prereqs',
    text: 'SURV 2100 , EGDT 1040 , MATH 1060 or EGDT 1600 and 1610 , or appropriate math placement score, University Advanced Standing, Completed and Approved Matriculation into any Surveying and Mapping degree program.',
    read: 'SURV 2100 & EGDT 1040 & (MATH 1060 | (EGDT 1600 & EGDT 1610))' },
  { course: 'SURV 3250', field: 'prereqs',
    text: 'SURV 1030 , 2100 , MATH 1060 or EGDT 1600 and 1610 or appropriate math placement score, and University Advanced Standing, Completed and Approved Matriculation into any Surveying and Mapping degree program.',
    read: 'SURV 1030 & SURV 2100 & (MATH 1060 | (EGDT 1600 & EGDT 1610))' },
  { course: 'EGDT 2600', field: 'prereqs', text: 'MATH 1050 or MATH 1055 or ( EGDT 1600 and 1610 )', read: 'MATH 1050 | MATH 1055 | (EGDT 1600 & EGDT 1610)' },
  { course: 'CMGT 3030', field: 'prereqs', text: '( CMGT 2035 or IM 2010 ), MAT 1010 or higher (excluding MAT 1020 ) or EGDT 1600 , and University Advanced Standing',
    read: '(CMGT 2035 | IM 2010) & (MAT 1010 | EGDT 1600)' },
].flatMap((r) => [r.course].flat().map((course) => ({ ...r, course })));

const TEXT = { prereqs: 'prereqText', precoreqs: 'precoreqText' };
const byKey = new Map(READINGS.map((r) => [`${r.course}|${r.field}|${r.text}`, r]));
export const readingFor = (code, field, c) => (c?.[TEXT[field]] ? byKey.get(`${code}|${field}|${c[TEXT[field]]}`) : undefined);

// The courses of a "prerequisite or concurrent" reading that must come before or with the class (its top level).
const topLevel = (e) => (e == null ? [] : typeof e === 'string' ? [e] : (e.and || []).filter((x) => typeof x === 'string'));

// Put the hand-entered readings into a parsed course (changed in place). `uncertainOf(field)`: did the parser find
// that field's sentence uncertain? A field with a reading no longer is. Returns true when a reading was used.
export function applyReadings(code, c, uncertainOf) {
  const used = new Set(), cases = [];
  for (const field of Object.keys(TEXT)) {
    const r = readingFor(code, field, c);
    if (!r) continue;
    used.add(field);
    c[field] = stored(r.read);
    if (field === 'precoreqs') { const top = topLevel(c.precoreqs); if (top.length) c.preco = top; else delete c.preco; }
    for (const m of r.byMajor || []) cases.push({ field, majors: m.majors, read: stored(m.read) });
  }
  if (!used.size) return false;
  if (cases.length) c.byMajor = cases; else delete c.byMajor;
  if (Object.keys(TEXT).some((f) => !used.has(f) && c[TEXT[f]] && uncertainOf(f))) c.uncertain = true; else delete c.uncertain;
  return true;
}

// Sentences with a condition or a list left exactly as the parser reads them: they can be read two ways, or the
// condition only changes an admission gate. code -> why. tests/readings.test.mjs fails for a conditional sentence
// that is neither read above nor listed here.
const GATE = 'the condition only changes admission, not a class', APPROVAL = 'approval instead of the class, for other majors';
export const LEFT = {
  'CS 3240': GATE, 'CS 3250': GATE, 'CS 3270': GATE, 'CS 3380': GATE, 'CS 3660': GATE, 'CS 3680': GATE,
  'CMGT 3050': APPROVAL, 'CMGT 3160': APPROVAL, 'CMGT 4010': APPROVAL, 'CMGT 4020': APPROVAL, 'CMGT 4050G': APPROVAL,
  'CJ 1340': 'advice only', 'BIOL 1610H': 'advice for two majors; the class stays for everyone',
  'ARTH 3080': 'B-ARCH students may get approval instead', 'ARTH 3100': 'B-ARCH students may get approval instead',
  'THEA 3231': 'unclear',
  'AVSC 2090': 'unclear', 'AVSC 2250': 'unclear', 'EXSC 3750': 'unclear "pre or co" list',
  'HLTH 3750': 'alternatives lost; stays strict', 'IS 3000R': 'alternatives lost; stays strict', 'BIOL 4700': 'CHEM/BIOL 3600 is one class',
  'DMT 1510': 'AUT 1260 "or any MAT or MATH course": a subject, not a list; stays strict', 'DMT 1510L': 'same as DMT 1510',
  'DMT 2310': 'same as DMT 1510', 'DMT 2310L': 'same as DMT 1510',
  'SW 6950': '2025-26 only: what "or admission" replaces is unclear (the 2026-27 sentence is read)',
  'DANC 2670': 'audition instead of the class', 'MUSC 3600R': 'depends on admission', 'DANC 4240R': '"and/or"',
  'ANTH 3000': '"any foreign language 2010 course" is not a list', 'LANG 3000': 'unclear',
  'CHEM 1010': 'placement scores named as courses', 'CHEM 1210': 'placement scores named as courses',
  'EXSC 4500': 'a bare "3705"', 'EDSC 4250': 'unclear corequisites',
};
