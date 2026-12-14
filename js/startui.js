// "Starting out" (Home's first questions, the sheet behind them) and "Compare majors". Logic: js/start.js, js/incoming.js.
// Tim's words are at the top of js/start.js.
import { WHO, MAX_MAYBE, normIntro, sharedClasses, watchFirst, transferRows, sureCodes, apCodes } from './start.js';
import { headStart } from './incoming.js';
import { filterPrograms, shortName } from './programs.js';
import { difficultyOf } from './panel.js';
import { sourceLink, sourceLine, TRANSFER_GUIDE } from './sources.js';

// "Calculus AB/AB Subscore" -> "Calculus AB"
const examName = (x) => String(x || '').replace(/\/AB Subscore$/, '');

/**
 * ctx: { $, esc, DATA, state, save, openDlg, getJSON, toast, catalog, entry, loadCatalog, buildFor, choose (id), model (), plan (), program (),
 *        diff (), has (code), addClass (code, status, grade), spot (code) -> where it counts, openCredit, openPlan, renderHome }
 */
export function initStart(ctx) {
  const { $, esc, state, DATA } = ctx;
  const intro = () => normIntro(state.settings.intro);
  const set = (d) => { state.settings.intro = { ...intro(), ...d }; ctx.save(); };
  let kind = 'ap';   // high school: 'ap' | 'ce'
  let gen = 0;       // a slow file never draws over a newer view

  // ---------- Home ----------
  const firstHTML = (signedIn) => {
    const me = intro();
    const who = Object.entries(WHO).map(([k, [name]]) => `<button type="button" data-who="${k}" aria-pressed="${me.who === k}"${me.who === k ? ' class="on"' : ''}>${name}</button>`).join('');
    return `<div class="hm-first"><p class="hm-q" id="hmQ1">I’m a</p><div class="st-who" role="group" aria-labelledby="hmQ1">${who}</div>`
      + (me.who === 'current' ? '<button type="button" class="ok hm-pick st-up" data-st="import">Upload my audit</button><p class="hm-q">or pick my major</p>' : '<p class="hm-q">My major</p>')
      + `<div class="st-maj"><button type="button" class="${me.who === 'current' ? 'ghost' : 'ok'} hm-pick" data-pick>I know it</button>`
      + `<button type="button" class="ghost hm-pick" data-st="compare">Not sure${me.maybe.length > 1 ? ` (${me.maybe.length})` : ''}</button></div>`
      + (signedIn ? '' : '<p class="hm-or">or <button type="button" data-signin-btn>Sign in</button></p>') + '</div>';
  };
  // the line under a chosen major: what this kind of student does next ('' when nothing was picked, or it's done)
  const nextHTML = (hasAudit) => {
    const w = intro().who;
    return !w || (w === 'current' && hasAudit) ? '' : `<div class="hm-next"><button type="button" data-st="${w === 'current' ? 'import' : 'sheet'}">${WHO[w][2]} ›</button></div>`;
  };

  // ---------- the sheet ----------
  const head = (t) => `<li class="cl-h">${esc(t)}</li>`;
  const row = (main, sub, right = '') => `<li class="st-row"><span><b>${main}</b>${sub ? `<small>${sub}</small>` : ''}</span>${right}</li>`;
  const none = (t) => `<li class="none">${esc(t)}</li>`;
  const pickFirst = '<li class="st-go"><button type="button" class="ok" data-pick>Pick my major</button><button type="button" class="ghost" data-st="compare">Not sure</button></li>';
  async function draw() {
    const g = ++gen, w = intro().who || 'new', prog = ctx.program();
    for (const b of $('stWho').children) b.classList.toggle('on', b.dataset.who === w);
    $('stSub').textContent = prog ? shortName(prog.name) : '';
    $('stKind').hidden = w !== 'hs' || !prog;
    for (const b of $('stKind').children) b.classList.toggle('on', b.dataset.k === kind);
    $('stIn').hidden = w !== 'transfer';
    $('stAct').hidden = true;
    const put = (html, src = '') => { if (g !== gen) return false; $('stList').innerHTML = html; $('stSrc').innerHTML = src; return true; };
    if (w === 'current') { put('<li class="st-go"><button type="button" class="ok" data-st="import">Upload my audit</button></li>' + none('Or tap the classes you’ve taken on the flowchart.')); return; }
    if (w === 'transfer') { await drawTransfer(put); return; }
    if (!prog) { put(pickFirst); return; }
    if (w === 'new') { drawNew(put); return; }
    put(none('Loading…'));
    const [gened, exams, concurrent, courses] = await Promise.all(['gened', 'outside-credit', 'concurrent', 'prereq-courses'].map((f) => ctx.getJSON(`${DATA}/${f}.json`)));
    if (g !== gen) return;
    if (!exams || !concurrent) { put(none('Couldn’t load UVU’s lists')); return; }
    const h = headStart({ program: prog, gened, exams, concurrent, courses, entry: ctx.entry(prog.id) });
    const HEADS = { class: 'In your major', first: 'Needed before a class in it', box: 'Fills a requirement' };
    const list = (rows, one) => Object.entries(HEADS).map(([k, t]) => { const x = rows.filter((r) => r.counts === k); return x.length ? head(t) + x.map(one).join('') : ''; }).join('');
    if (kind === 'ap') {
      const html = list(h.ap, (x) => row(esc(examName(x.exam)), esc(`${x.gives.join(' + ')}${x.counts === 'class' ? '' : ` · ${x.for}`}${x.askAbove ? ` · ${x.askAbove}+: ask UVU` : ''}`), `<em>${x.low}${x.high > x.low && !x.askAbove ? '+' : ''}</em>`));
      if (!put(html || none('No AP exam gives a class this major names.'), `The number is the score you need. ${sourceLine([sourceLink('url', { url: exams.exams.find((x) => x.test === 'AP' && x.rows[0])?.rows[0].url || exams.source, label: 'UVU’s AP table', date: exams.read })])}`)) return;
      act('Add my scores', () => { $('stDlg').close(); ctx.openCredit(); });
    } else {
      const open = h.ce.filter((x) => x.schools || x.online);
      const html = list(open, (x) => row(`${esc(x.code)} <i>${esc(x.title)}</i>`, (x.counts === 'class' ? '' : esc(x.for)) + (x.needs ? `<details><summary>What you need first</summary>${esc(x.needs)}</details>` : ''),
        `<em>${x.online ? 'Online' : `${x.schools} school${x.schools === 1 ? '' : 's'}`}</em>`));
      put(html || none('No CE class is on this major’s lists.'), `${(concurrent.rules || []).slice(0, 1).map((r) => esc(r.text)).join('')}. ${sourceLine([sourceLink('url', { url: concurrent.source, label: 'UVU’s CE list', date: concurrent.read })])}`);
    }
  }
  function act(text, fn) { const b = $('stAct'); b.hidden = false; b.textContent = text; b.onclick = fn; }

  function drawNew(put) {
    const plan = ctx.plan(), courses = ctx.model().program.courses, first = plan?.semesters?.[0];
    const dif = (c) => { const d = difficultyOf([c], ctx.diff()); return d ? `<em class="lv${d.level}">${d.word}</em>` : ''; };
    const early = watchFirst(plan, courses);
    put((early.length ? head('Don’t put these off') + early.map((x) => row(`${esc(x.code)} <i>${esc(x.title)}</i>`, `${x.opens} later classes wait for it · ${esc(x.term)}`, dif(x.code))).join('') : '')
      + (first ? head(first.term) + first.items.map((i) => row(i.code ? `${esc(i.code)} <i>${esc(i.title || '')}</i>` : esc(i.label || i.title || ''), '', i.code ? dif(i.code) : '')).join('') : none('All done')));
    act('Open the plan', () => { $('stDlg').close(); ctx.openPlan(); });
  }

  async function drawTransfer(put) {
    const g = gen, me = intro();
    const index = await ctx.getJSON(`${DATA}/transfer/index.json`);
    if (g !== gen) return;
    if (!index) { put(none('Couldn’t load UVU’s Transfer Guide')); return; }
    if ($('stSchool').options.length < 2) $('stSchool').innerHTML = `<option value="">Pick your school</option>${index.schools.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}`;
    $('stSchool').value = index.schools.some((s) => s.id === me.school) ? me.school : '';
    if (document.activeElement !== $('stCodes')) $('stCodes').value = me.codes;
    const guide = sourceLine([sourceLink('url', { url: TRANSFER_GUIDE, label: 'UVU’s Transfer Guide', date: index.read })]);
    const s = index.schools.find((x) => x.id === $('stSchool').value);
    $('stCodes').disabled = !s;
    if (!s) { put('', `Other schools: ${guide}`); return; }
    const data = await ctx.getJSON(`${DATA}/transfer/${s.file}`);
    if (g !== gen) return;
    if (!data) { put(none('Couldn’t load UVU’s Transfer Guide')); return; }
    const rows = transferRows(me.codes, data), m = ctx.model();
    const says = (r) => {
      if (!r.found) return ['Not in UVU’s guide yet: ask UVU', 'ask'];
      if (r.none) return ['UVU doesn’t take it', 'no'];
      const sure = sureCodes(r);
      if (sure.length) {
        const at = m ? [...new Set(sure.map(ctx.spot))] : [];
        return [[sure.join(' + '), ...(at.length ? [at.join(', ')] : [])].join(' · '), at.length && at.every((x) => x === 'Elective') ? 'el' : 'yes'];
      }
      const any = r.gives.find((x) => x.how === 'any' && !x.elective);
      if (any) return [`${any.codes.join(' or ')}: ask UVU which`, 'ask'];
      if (r.gives.length) return [`Elective credit${r.ge.length ? ', and it counts for Gen Ed' : ''}`, 'el'];
      return [r.ask || 'Ask UVU', 'ask'];
    };
    const MARK = { yes: 'Counts', el: 'Elective', ask: 'Ask', no: 'No' };
    const add = [...new Set(rows.flatMap(sureCodes))].filter((c) => !ctx.has(c));
    const html = rows.map((r) => { const [t, k] = says(r); const tog = r.with?.length ? ` · with ${r.with[0].need.filter((c) => c !== r.code).join(' + ')}: ${r.with[0].codes.join(' + ')}` : '';
      return row(`${esc(r.typed)} <i>${esc(r.title || '')}</i>`, esc(t + tog), `<em class="t-${k}">${MARK[k]}</em>`); }).join('');
    put(html, `UVU decides from your official transcript. ${guide}`);
    if (m && add.length) act(`Add ${add.length} to my classes`, () => { for (const c of add) ctx.addClass(c, 'taken', 'TR'); $('stDlg').close(); ctx.toast(`${add.length} class${add.length === 1 ? '' : 'es'} added`); });
  }

  function openSheet() { if (!intro().who) set({ who: 'new' }); draw(); ctx.openDlg($('stDlg')); }

  // ---------- Compare majors ----------
  const cmp = { step: 'find' };
  async function drawCompare() {
    const g = ++gen, me = intro(), find = cmp.step === 'find';
    $('cmpFind').hidden = !find; $('cmpBack').hidden = find; $('cmpGo').textContent = find ? 'Compare' : 'Done';
    $('cmpGo').disabled = find && me.maybe.length < 2;
    $('cmpSub').textContent = find ? `Pick 2 to ${MAX_MAYBE} you might like` : '';
    $('cmpSrc').innerHTML = '';
    if (find) {
      $('cmpChosen').innerHTML = me.maybe.map((id) => `<li><span>${esc(shortName(ctx.entry(id)?.name || id))}</span><button type="button" class="x" data-x="${esc(id)}" aria-label="Remove">×</button></li>`).join('');
      const rows = filterPrograms(ctx.catalog.list, $('cmpQ').value, 'major', { year: ctx.catalog.info.current }), full = me.maybe.length >= MAX_MAYBE;
      $('cmpList').innerHTML = rows.map((p) => { const on = me.maybe.includes(p.id); return `<li><button type="button" data-id="${esc(p.id)}" aria-pressed="${on}"${on ? ' class="on"' : full ? ' disabled' : ''}>${esc(p.name)}</button></li>`; }).join('') || none('No match');
      return;
    }
    $('cmpList').innerHTML = none('Loading…');
    const [built, exams, concurrent] = await Promise.all([Promise.all(me.maybe.map((id) => ctx.buildFor([id], null))), ctx.getJSON(`${DATA}/outside-credit.json`), ctx.getJSON(`${DATA}/concurrent.json`)]);
    if (g !== gen) return;
    const majors = me.maybe.map((id, i) => ({ id, model: built[i]?.model })).filter((x) => x.model);
    const rows = sharedClasses(majors), n = majors.length;
    const ap = me.who === 'hs' ? apCodes(exams) : new Map(), ce = new Set(me.who === 'hs' ? (concurrent?.courses || []).filter((c) => c.schools || c.online).map((c) => c.code) : []);
    const sub = (r) => [n > 2 && r.need.length + r.pick.length < n ? [...r.need, ...r.pick].map((id) => shortName(ctx.entry(id)?.name || id, 24).replace(/,.*$/, '')).join(', ') : '', r.need.length ? '' : 'one way to fill a requirement',
      ap.has(r.code) ? `AP ${examName(ap.get(r.code).exam)} ${ap.get(r.code).low}+` : '', ce.has(r.code) ? 'CE' : ''].filter(Boolean).join(' · ');
    const part = (t, l) => (l.length ? head(t) + l.slice(0, 14).map((r) => row(`${esc(r.code)} <i>${esc(r.title)}</i>`, esc(sub(r)))).join('') : '');
    const all = rows.filter((r) => r.need.length + r.pick.length === n), some = rows.filter((r) => r.need.length + r.pick.length < n);
    $('cmpList').innerHTML = head('My majors') + majors.map(({ id, model }) => `<li><button type="button" data-choose="${esc(id)}"><span>${esc(model.program.name)}</span><em>Choose</em></button></li>`).join('')
      + (part(n === 2 ? 'Counts in both' : `Counts in all ${n}`, all) + part(`Counts in 2${n > 3 ? ' or more' : ''}`, some) || none('These majors share no classes besides Gen Ed.'));
    $('cmpList').scrollTop = 0;
    $('cmpSub').textContent = 'Safe to take while you decide';
    $('cmpSrc').innerHTML = sourceLine(majors.map(({ model }) => ({ ...sourceLink('program', { program: model.program, tab: 'requirements' }), text: shortName(model.program.name, 24).replace(/,.*$/, '') })));
  }
  async function openCompare() {
    if ($('stDlg').open) $('stDlg').close();
    await ctx.loadCatalog();
    cmp.step = intro().maybe.length > 1 ? 'result' : 'find';
    $('cmpQ').value = '';
    drawCompare();
    ctx.openDlg($('cmpDlg'));
  }

  // ---------- wiring ----------
  $('hmFacts').addEventListener('click', (e) => {
    const b = e.target.closest('[data-who]');
    if (!b) return;
    set({ who: intro().who === b.dataset.who ? null : b.dataset.who });
    ctx.renderHome();
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-st]');
    if (!b) return;
    if (b.dataset.st === 'sheet') { if ($('pfDlg').open) $('pfDlg').close(); openSheet(); }
    if (b.dataset.st === 'compare') openCompare();
    if (b.dataset.st === 'import') { if ($('stDlg').open) $('stDlg').close(); $('importBtn').click(); }
  });
  $('stWho').addEventListener('click', (e) => { const b = e.target.closest('[data-who]'); if (b) { set({ who: b.dataset.who }); $('stList').scrollTop = 0; draw(); ctx.renderHome(); } });
  $('stKind').addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (b) { kind = b.dataset.k; $('stList').scrollTop = 0; draw(); } });
  $('stSchool').addEventListener('change', (e) => { set({ school: e.target.value }); draw(); });
  $('stCodes').addEventListener('input', (e) => { set({ codes: e.target.value }); draw(); });
  $('stDlg').addEventListener('click', (e) => { if (e.target === $('stDlg') || e.target.closest('[data-pick]')) $('stDlg').close(); });
  $('cmpQ').addEventListener('input', () => { drawCompare(); $('cmpList').scrollTop = 0; });
  $('cmpList').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.choose) { $('cmpDlg').close(); ctx.choose(b.dataset.choose); return; }
    const id = b.dataset.id, me = intro();
    set({ maybe: me.maybe.includes(id) ? me.maybe.filter((x) => x !== id) : [...me.maybe, id] });
    drawCompare(); ctx.renderHome();
  });
  $('cmpChosen').addEventListener('click', (e) => { const b = e.target.closest('[data-x]'); if (b) { set({ maybe: intro().maybe.filter((x) => x !== b.dataset.x) }); drawCompare(); ctx.renderHome(); } });
  $('cmpBack').addEventListener('click', () => { cmp.step = 'find'; drawCompare(); });
  $('cmpGo').addEventListener('click', () => { if (cmp.step === 'find') { cmp.step = 'result'; drawCompare(); } else $('cmpDlg').close(); });
  $('cmpDlg').addEventListener('click', (e) => { if (e.target === $('cmpDlg')) $('cmpDlg').close(); });

  return { firstHTML, nextHTML };
}
