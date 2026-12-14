// A UVU catalog description -> one very short summary (at most 95 characters, a finished phrase ending with
// a period), or '' when no honest short one comes out. Pure. It only ever DROPS words from the catalog's own
// sentence (lead verb, side clauses, items of a list): it never adds a fact. The one exception is STOCK: classes
// whose text only says what kind of class it is (internship, independent study) get a fixed line that says that.
export const MAX = 95;
const MIN = 18;

// sentences that say nothing about the subject
const BOILER = [
  /^(?:may|can|must) be\b/i, /^may (?:also )?(?:include|require|involve|deliver|count|apply|not)\b/i, /\bfees?\b/i, /canvas course mats?/i, /^\W*(?:pre|co)-?requisites?\b/i,
  /^(?:for|designed for|intended for|recommended for|required (?:for|of)|open to|restricted to|limited to|enrollment)\b/i,
  /^(?:successful )?completers?\b/i, /^upon (?:successful )?completion\b/i, /^students?\b/i, /^(?:requires?|allows?|encourages?|assists?|expects?)\b/i,
  /\b(?:grad(?:ed|ing)|credit\/no credit|pass\/fail|repeated|repeatable|cross-?listed|delivered (?:online|hybrid)|credits? (?:toward|hours?)|hours? per week|lab access|software)\s*(?:$|basis|credit|toward|per|for a|applies|required|online|hybrid|with)/i,
  /\bgraduation\b/i, /^(?:is|are|was|will|this|it|these|also|meets?|fulfills?|satisf\w+|counts?|taught|offered|delivered|includes? (?:lectures?|labs?|demonstrations?|field|hands|student|weekly|readings?|class|group|guest|written|projects?))\b/i,
  /^(?:topics|content|subjects?|themes?) (?:will )?(?:vary|varies|change|differ)/i, /^varies\b/i, /\b(?:last|final) (?:semester|year)\b/i, /^(?:lab|lecture|class|course|credit|note|completion|see|same|students'|equivalent|formerly|not|a grade|grade)\b/i,
  /^(?:uses?|utilizes|employs|emphasizes hands|prepares|enables|helps|encompasses lectures)\b/i, /\b(?:textbook|syllabus|instructor|department|semester|advisor|prerequisite)/i,
];
// the catalog's lead verbs, dropped so the subject comes first ("Studies the federal taxation of" -> "Federal taxation of")
const VERB = /^(?:(?:briefly|further|critically|also|primarily|systematically|broadly) )?(?:introduc|explor|examin|stud(?:ies|y)|survey|teach|cover|present|investigat|provid|discuss|analyz|focus|emphasiz|address|offer|review|describ|explain|consider|stress|overview|outlin|deal|concentrat|includ|highlight|detail|look|delv|trac|cultivat|continu|combin|encompass|acquaint|familiariz|give|expos|expand|build|inquir|treat)(?:es|s|e)?\b(?!-)/i;
const LEADS = [
  /^in[- ]depth,? (?:look at |at )?/i,
  /^(?:and|or) (?:\w+s) /i,
  /^(?:the )?(?:(?:[\w-]+ ){0,4})?(?:students?|majors|individuals|learners|non-majors) (?:to|in|with|for)\s+/i, /^(?:on|upon|in|into|at|with|to|of|about|for)\s+(?!(?:which|what|how)\b)/i,
  /^(?:an? |the )?(?:(?:brief|broad|basic|general|in-depth|comprehensive|introductory|detailed|extensive|advanced|updated|thorough|concise|practical|foundational|critical|short|overall|further|theoretical|systematic|solid|working|full|deep|deeper|strong|better|clear|sound|rigorous|hands-on|preliminary|applied) (?:and \w+ )?)*(?:overview|introduction|survey|study|examination|understanding|exploration|foundation|knowledge|analysis|discussion|review|treatment|background|synthesis|investigation|coverage|instruction|training|look|grounding|experience|opportunit(?:y|ies)) (?:and \w+ )?(?:of|to|in|on|at|into|for)\s+/i,
  /^(?:the )?(?:(?:basic|major|fundamental|key|main|general|core|essential|foundational|various|important|central|underlying|current|different) (?:and \w+ )?)*(?:study|concepts?|topics?|principles?|fundamentals?|basics?|aspects?|elements?|foundations?|areas?|issues?) (?:and (?:\w+ )?(?:concepts?|principles?|issues?|fundamentals?|methods?|applications?|practices?|techniques?) )?(?:of|in|for|related to|relating to|relevant to|pertaining to|involved in|such as|on)\s+/i,
  /^(?:a |the )?(?:(?:wide |broad |full )?(?:range|variety|number|array|series|selection) of|exposure to|(?:hands-on |practical |laboratory |clinical |field )*(?:experience|practice|training|instruction) (?:for|in|with|on|of)|(?:necessary|needed|required|proper|appropriate|key|essential|specific|fundamental|basic) (?:knowledge and )?(?:skills?|knowledge) (?:and \w+ )?(?:of|in|for|about|to (?=\w+ing))|(?:necessary|needed|proper|appropriate|various|relevant|selected)(?= \w+)|(?:terms?|topics?|subjects?|areas?|concepts?|issues?) (?:such as|like|including|of)) /i,
  /^(?:the|an?) /i,
];
// what is left opens with a command ("Become certified ...") or still talks about the course itself
const NOT_A_SUBJECT = /^(?:access to|valuable|importance of|need for|field of|role and value|new tools|essential knowledge|influencing|applying (?:academic|gained|instruction)|topics?,? (?:that|including)|complex challenges|necessary|value and|nature of leadership|outlet|limited formal|key content|supervision|knowledge and skills?|specifics of|different types of|dynamic|critical skills|information (?:they|regarding)|characters and|attainment|enough exposure|content (?:necessary|needed)|governmental|achievement|guidance|weekly|diverse,|depth|fulfillment|completion|support|credit|meaningful|presentations?|participating|helping|preparing|working|bringing|getting|becoming|being|gaining|participants?|intermediate level some|job shadow|primarily|mainly|diagnoses|chronologically|become|develop|collect|create|apply|gain|learn|acquire|understand|demonstrate|identify|analyze|evaluate|work|participate|perform|prepare|use|make|explore|obtain|practice (?!of)|write|read|complete|conduct|think|communicate|recognize|explain|describe|discuss|build|improve|integrate|engage|solve|select|implement|assess|be|have|do|continue|enhance|interpret|critically|participation|preparation for|transition|chosen|selected|skills? (?:learned|taught|needed|necessary|required)|skills?$|those|him|her|one|opportunit|hands|areas|terms|real-world|time|practical|successful|help|further|advanced work|ways)\b/i;
const META = /\b(?:assignments?|learned in|taught in|these areas|this|these|such|course|class(?!room|ic|if|e)|semester|lectures?|credits?|the following|selected topics?|above|previous(?:ly)?|prior|other|among others|as needed|topics? of current|emphasis|discussed in|lesser degree|capstone experience|rotating|rapid growth|importance to society|instructional content|applicable to the)\b|\b[A-Z]{2,5} \d{4}|: ?|\w\/ | \/|\betc\b|\band while\b|\bthe opportunity\b|\bpresentation with\b|\bby (?:delving|examin|explor|study|look|provid|us)|\bto prepare\b|\bupper-division\b|\bin addition to\b|\btopics including\b|\bcareers in\b|\bprogram-level\b|\bthrough writing\b|\bmajors?\b(?! (?:theor|figure|idea|issue|movement|develop|work|event|theme|group|type|style|school|period|\w+))|\bthe (?:field|framework|work|subject|area|discipline|material|opportunities|apparatus\w*)$/i;
// a phrase cut short may end on an -ing word only when that word is a subject ("painting"), not a dangling verb
const NOUN_ING = /(?:paint|draw|writ|read|program|engineer|market|account|model|train|plan|manufactur|nurs|counsel|teach|learn|test|process|budget|light|edit|record|advertis|audit|forecast|pric|fund-?rais|network|comput|sing|danc|act|direct|build|weld|cook|bak|draft|render|sampl|schedul|produc|hear|ag|well-?be|parent|hous|bank|lend|financ|engrav|print|cast|sculpt|photograph|animat|story-?tell|speak|listen|think|problem-solv|solv|decision-mak|mak|imag|sequenc|clon|field|map|gam|monitor|report|research|shap|glaz|fir|buy|sell|shop|brand|merchandis|purchas|negotiat|lead|coach|climb|fish|hik|camp|swim|ski|ventilat|heat|cool|condition|plumb|wir|cabl|land|fly|sew|cod|debug|hack|script|data min|min|engineer|meet|interview|mentor|ethic|screen|stag|block|tim|phras|tun|improvis|compos|arrang|mix|master)ing$/i;
const LONE_ING = /(?:analyz|categoriz|assess|evaluat|develop|creat|apply|implement|identify|interpret|understand|explor|examin|perform|us|includ|involv|describ)ing$/i;
// a side clause: everything from here on can go and the phrase before it still stands
const CUTS = [
  /\s*[;:–—]\s.*$/, /\s+--?\s.*$/,
  /,? (?:including|such as|with (?:an? )?(?:\w+ )?(?:emphasis|focus|attention)|emphasizing|focusing|especially|particularly|ranging|and (?:how|their|its|provides?|includes?|introduces?|explores?|examines?|teaches|discusses|applies|develops|uses|the ways?))\b.*$/i,
  /, (?:and )?(?:as|from|with|while|where|which|who|using|through|both|in|for|to|by|beginning|covering|providing|leading|based|i\.e|e\.g|also|not|but)\b.*$/i,
  / (?:as (?:well as|it|they|an?|applied|the)|so that|in order to|because|whereby|wherein|while|when|where|which|who|whose|that|using|through|utilizing|based|used|needed|necessary|required|found|within|via|during|throughout|toward|towards|across|among|between|from|by|considering|involving|relating|related|pertaining|regarding|according|associated|employed|encountered|involved|common|essential|relevant|specific|unique|applicable|available|important)\b.*$/i,
  / (?:to|for|in|on|with|at|under|into|about)\b.*$/i,
];
const CUT_STOPS = / (?:from|between|among|across|by|based|used|related|relating|pertaining|common|essential|relevant|specific|unique|required|necessary|to|for|in|on|with|at|under|into|about|that|which|as)$/i;
// a phrase may not end on one of these
const BAD_END = /(?:^|\s)(?:a|an|the|and|or|of|to|in|on|for|with|by|as|at|from|into|its|their|his|her|that|which|who|is|are|be|not|both|between|such|other|more|most|very|various|how|what|why|this|these|those|than|including|also|well|using|through|basic|current|new|e\.g|i\.e|etc|vs|one|each|any|all|major|effective|specific|different|advanced|whole|own|certain|appropriate|found|directly|available|learned|use|focus|hybrid|single case|case|fashion|manner|way|order|impact|perspective|emphasis|conjunction|along|accompanied|produced|aligning|given|associated|practiced|performed|often|only|able|related|based|necessary|needed|typically|particular)$/i;
// the last word of a listed item says whether the item can stand alone ("social" in "social and cultural issues" can not)
const ADJ = /(?:(?<!(?:materi|profession|individu|anim|miner|journ|festiv|ritu|manu|chemic|crimin|met|capit|go|hospit|propos|arriv|disapprov|portray|apprais|sign|potenti|principl))al|(?<!(?:mus|log|top|mathemat|stat|graph|fabr|traff|rhetor|ceram|log|clin|arithmet|epidem|mechan|eth|aesthet|polit|econom|phys|electron|robot|genet|athlet|acoust|opt|linguist|dynam|kinemat|civ|metr|com|log|mag|mos|pandem|synthet|kinet|tact|republ|publ))ic|[^aeiou]ive|ous|ful|less|ary|ible|able|ern|ese|ean|ican|ent(?<!ment|student|event|content|patient|client|talent|current|agent|component|investment|accident|parent|movement|environment|assessment|management|development|treatment|element))$/i;

// a second verb ("..., and provides", " and applies"): the sentence turns to something else there
const VERB2 = 'provid|introduc|explor|examin|teach|discuss|appl(?=ies)|develop|use|incorporat|stud(?=ies)|cover|present|analyz|emphasiz|includ|prepar|help|evaluat|create|investigat|require|demonstrat|explain|describ|identif(?=ies)|integrat|build|focus|address|offer|encourag|enabl|survey|assess|compar|review|consider|train|give|allow|equip|utiliz|reinforc|promot|foster|enhanc|strengthen|expand|familiariz|lead|make|show|relat|seek|serve|trac|touch|extend|interpret|stress|illustrat|engag|provoke|challeng|instruct|acquaint|deliver|employ|involv|highlight|outlin|look|delv|culminat|conclud|begin|place|put|take|bring|accompan(?=ies)|deepen|increas|learn|execut|contrast|perform|conduct|maintain|complet|result|reflect|deal|seeks';
const SECOND = new RegExp(`,? (?:and|while|then|but)(?: also| then| further| \\w+ly)? (?:(?:${VERB2})(?:ies|es|s)|is|are|has)\\b.*$`, 'i');
// other lead verbs, kept as "Applying ...", "Developing ..."
const GERUND = { applies: 'Applying', develops: 'Developing', solves: 'Solving', analyzes: 'Analyzing', assesses: 'Assessing', evaluates: 'Evaluating', designs: 'Designing', compares: 'Comparing', creates: 'Creating', builds: 'Building', identifies: 'Identifying', integrates: 'Integrating', demonstrates: 'Demonstrating', practices: 'Practicing', interprets: 'Interpreting', manages: 'Managing', plans: 'Planning', implements: 'Implementing', improves: 'Improving', strengthens: 'Strengthening', conducts: 'Conducting', defines: 'Defining', performs: 'Performing', enhances: 'Enhancing', reviews: 'Reviewing', refines: 'Refining', trains: 'Training', optimizes: 'Optimizing', produces: 'Producing', sharpens: 'Sharpening', promotes: 'Promoting', researches: 'Researching', synthesizes: 'Synthesizing' };

const cap = (s) => s.replace(/^["'“(]?[a-z]/, (c) => c.toUpperCase());
const bare = (s) => s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !/^(?:the|and|for|with|introduction|advanced|basic|fundamentals|principles|topics|study|studies|course|its|their|concepts|overview|field|theory|practice)$/.test(w)).map((w) => w.slice(0, 6));

export function sentences(desc) {
  return String(desc || '').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').replace(/\.{2,}|…/g, '.')
    .replace(/(^|[.] )(?:major |specific |general |other |key )?(?:topics|areas|subjects|content)(?: covered| studied| of study)?(?: may| will)? (?:also )?includes? /gi, '$1Includes ')
    .replace(/\b(including|such as|include|includes|like):/gi, '$1')
    .replace(/\b(U\.S|e\.g|i\.e|etc|vs|Dr|Mr|Ms|St|No|Inc|Jr|Sr|Ph\.D|D\.C|approx)\.(?=\s*\S)/g, (m) => m.replace(/\./g, '\u0001'))
    .split(/(?<=[a-z0-9)"'%A-Z\]][.!?]"?)\s+(?=["'A-Z($])|(?<=[a-z]{4}\.)\s+(?=[a-z]{4})/).map((s) => s.replace(/\u0001/g, '.').trim()).filter(Boolean);
}
export const isBoiler = (s) => BOILER.some((r) => r.test(s));

// drop "Studies ", "an overview of ", "the " from the front; '' when the sentence does not open with a catalog verb
function subject(sentence) {
  let s = sentence.replace(/[.!?]+"?$/, '').replace(/\s*\([^()]*\)/g, '').replace(/ ,/g, ',').trim();
  s = s.replace(SECOND, '');
  s = s.replace(/\bstudents'\s+/gi, '');
  if (/^\w+ (?:at|with|on|upon|in|into|to|from)\b/.test(s) && GERUND[s.split(' ')[0].toLowerCase()]) return null;
  // "Compares and contrasts X", "Introduces, develops, and applies X": the pair goes, X stays
  const pair = /^(?:\w+[^s\W]s,? )+and \w+[^s\W]s (?=(?:the|an?|various|basic|different|major|key|current|advanced|fundamental|principles|concepts|methods|\w+(?:al|ic|ive|ed|ing)) )/i.exec(s);
  const g = pair ? null : GERUND[s.split(' ')[0].toLowerCase()];
  if (g && !/^\w+(?:, \w+)*,? and \w+s /.test(s)) return { s: `${g} ${s.split(' ').slice(1).join(' ')}`, cost: 2.5 };
  const m = pair || VERB.exec(s);
  if (!m) return null;
  s = s.slice(m[0].length).trim();
  if (/^,/.test(s)) s = s.replace(/^,(?: ?\w+,)*(?: ?and)? ?\w+\s+/, ''); // "Examines, compares, and evaluates X"
  for (let again = true, n = 0; again && n < 5; n++) {
    again = false;
    for (const r of LEADS) { const t = s.replace(r, ''); if (t !== s && t.length > 8) { s = t; again = true; } }
  }
  return { s, cost: 0 };
}

// a list "a, b, c, and d" -> its shorter forms "a, b, and c", "a and b" (only between items that stand alone)
function shorterLists(s) {
  const inc = /^(.*?,? (?:including|such as)) (.*)$/.exec(s); // "X, including a, b, c": only the tail is the list
  if (inc) return /,/.test(inc[1].replace(/,? (?:including|such as)$/, '')) ? [] : shorterLists(inc[2]).map((l) => `${inc[1]} ${l}`);
  const parts = s.split(/, (?:and |or |& )?/);
  if (parts.length < 3 || (!/, (?:and|or|&) |, [^,]+ and [^,]+$/.test(s) && !parts.every((x) => x.split(' ').length <= 5))) return [];
  const solid = (x) => /^[\w'-]/.test(x) && !/^(?:in|on|of|to|for|with|by|from|as|at|how|that|which|through|during|between|not|its|their|other)\b/i.test(x)
    && !ADJ.test(x) && !BAD_END.test(x) && !LONE_ING.test(x) && (!/ (?:and|or) /.test(x) || x.split(' ').length === 3) && x.split(' ').length <= 6;
  if (!solid(parts[0]) && !(parts[0].split(' ').length <= 10 && / (?:of|in|for) /.test(parts[0]) && !/ (?:and|or) /.test(parts[0]) && !ADJ.test(parts[0]) && !BAD_END.test(parts[0]))) return [];
  const keep = [parts[0], ...parts.slice(1).filter(solid)];
  const out = [];
  // "graphs and trees" may stand inside the list, not as its last item
  for (let k = Math.min(keep.length, parts.length - 1); k >= 2; k--) if (!/ (?:and|or) /.test(keep[k - 1]) && (k > 2 || !/ (?:and|or) /.test(keep[0]))) out.push(k === 2 ? `${keep[0]} and ${keep[1]}` : `${keep.slice(0, k - 1).join(', ')}, and ${keep[k - 1]}`);
  return out;
}

function balanced(s) {
  return (s.match(/\(/g) || []).length === (s.match(/\)/g) || []).length && (s.match(/["“”]/g) || []).length % 2 === 0;
}
const ok = (s) => /^["'(]?[\w]/.test(s) && !/ and (?:providing|including|using)\b/i.test(s) && !NOT_A_SUBJECT.test(s) && !META.test(s) && !LONE_ING.test(s) && s.length + 1 <= MAX && s.length + 1 >= MIN && !BAD_END.test(s) && !ADJ.test(s.split(/[ ,]/).pop()) && balanced(s)
  && !/^(?:and|or|of|to|by|students?|it|its|their|they|these|this|those|that|which|as|but|is|are|if|such|each|both|other|most|more|between|from)\b/i.test(s)
  && !/\b(?:students?|this course|the course|learners?|instructors?)\b/i.test(s) && !/[,;:/&-]$/.test(s) && s.split(' ').length >= 3
  && !(/\bboth\b/.test(s) && !/ and /.test(s)) && !(/\bbetween\b/.test(s) && !/ and /.test(s)) && !(/\bfrom\b/.test(s) && /\bfrom\b(?!.*\b(?:to|through|until)\b).*\b(?:century|\d{3,4})\b/.test(s));

function candidates(s) {
  const out = [];
  const push = (t, cost) => { t = t.replace(/[\s,;:]+$/, '').trim(); if (ok(t)) out.push({ t, cost }); };
  push(s, 0);
  const rel = / (?:that|which|who|whom|whose|where|when|how|is|are|used) /i; // never cut inside a side clause
  for (const l of shorterLists(s)) push(l, 1);
  let cur = [s];
  CUTS.forEach((r, i) => {
    const next = [];
    for (const c of cur) {
      // cut at the last place the clause starts, then further left
      let t = c;
      for (let n = 0; n < 4; n++) {
        const words = new RegExp(r.source.replace('.*$', ''), r.flags.includes('i') ? 'gi' : 'g');
        const hits = [...t.matchAll(words)];
        if (!hits.length) break;
        const at = hits.at(-1).index;
        t = t.slice(0, at);
        // "a, b, c in d" must not lose the end of its list
        const broken = /,/.test(t) && !/, (?:and|or) | and [^,]+$/.test(t);
        const inside = (/ed$/i.test(t) && !/(?:need|speed|feed|seed|weed|breed|bed|red|applied|advanced)$/i.test(t)) || rel.test(t) || (/ing$/i.test(t) && !NOUN_ING.test(t)) || / \w+(?:ed|s) (?:in|for) (?:use|conjunction)$/.test(t);
        if (!broken && !inside && !CUT_STOPS.test(t)) { push(t, 2 + i); for (const l of shorterLists(t)) push(l, 3 + i); }
        next.push(t);
      }
    }
    cur = [...cur, ...next].slice(0, 12);
  });
  return out;
}

const STOCK = [
  [/intern|co-?op|practicum|field experience|fieldwork/i, /on-the-job|work experience|school to work|workplace|work as employees|paid experience|applied experience|field experience|internship|practicum|employment|on-site/i, 'Real work experience in the field.'],
  [/independent|directed|individual/i, /independent|directed|individual/i, 'A project or reading you do mostly on your own with a professor.'],
  [/thesis|dissertation/i, /thesis|dissertation|research/i, 'Research and writing for your thesis.'],
  [/^(?!.*\b(?:methods?|design|writing)\b).*(?:research|project)/i, /research|independent projects?/i, 'A research project guided by a professor.'],
  [/exam|preparation|certification/i, /\bexam(?:ination)?\b/i, 'Getting ready for a professional exam.'],
  [/topics?\b|seminar|issues|themes/i, /\bvar(?:y|ies)\b|\b(?:special|selected|chosen|rotating|changing|different) (?:topics?|themes?|subjects?|issues)|topics? (?:selected|chosen|determined|announced)/i, 'A chosen topic that can change each time the class is offered.'],
];
const VAGUE = /\b(?:aspects?|topics?|concepts?|skills?|materials?|issues?|principles|techniques|methods|information|knowledge|practices|various|opportunit\w+|experience|students?|ability|understanding|processes|strategies|approaches|framework|application|development|aspects|tools|fundamentals|foundations|problems|theory|practice|effective|trends|overall|comprehensive|research|factors|roles?)\b/gi;
// every candidate with its score, best first
export function rank(desc, title = '') {
  const tw = new Set(bare(title));
  const best = [];
  sentences(desc).forEach((raw, i) => {
    if (isBoiler(raw)) return;
    const sub = subject(raw);
    if (!sub) return;
    for (const { t, cost } of candidates(sub.s)) {
      const w = bare(t);
      const fresh = w.filter((x) => !tw.has(x)).length;
      if (fresh < 1) continue; // only says the title again
      const score = (fresh < 2 ? 1 : Math.min(fresh, 7) * 2) - i * 1.5 - cost * 0.8 - sub.cost - (t.match(VAGUE) || []).length * 1.2 + Math.min(t.length, 70) / 25;
      best.push({ t, score });
    }
  });
  best.sort((a, b) => b.score - a.score);
  return best;
}
export function condense(desc, title = '') {
  const best = rank(desc, title);
  if (best.length && best[0].score > 6.5) return `${cap(best[0].t)}.`;
  return STOCK.find(([name, says]) => name.test(title) && says.test(desc))?.[2] || '';
}
