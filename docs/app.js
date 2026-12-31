(() => {
'use strict';
const C = Core, W = Wiki, $ = id => document.getElementById(id), screen = $('screen');
const HOME = 'Our additions';

/* ---------- Saved on this phone ---------- */
const load = (k, d) => { try { return JSON.parse(localStorage.getItem('wt.' + k)) ?? d; } catch (e) { return d; } };
const save = (k, v) => { try { localStorage.setItem('wt.' + k, JSON.stringify(v)); return true; } catch (e) { toast('This phone is out of storage for the app.'); return false; } };
let conn = load('conn', null), people = load('people', []), progress = load('progress', {}), aiOn = load('ai', false), pushKey = load('pushKey', ''), remind = load('remind', null);
let out = load('out', { add: [], patch: {}, ids: [] }), missed = load('missed', {});
let me = { at: 0, days: [], newDay: '', newCount: 0, settings: {}, ...load('me', {}) };
let settings = { ...C.DEFAULTS, ...me.settings };
const keepPeople = () => save('people', people.map(({ _ph, _phs, ...p }) => p));
const byId = id => people.find(p => p.id === id);

/* ---------- Small screen helpers ---------- */
function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'text') e.textContent = v; else if (k === 'class') e.className = v; else if (k.startsWith('on')) e[k] = v; else if (k in e && typeof v !== 'string') e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...kids.flat(Infinity).filter(x => x !== null && x !== undefined && x !== false && x !== ''));
  return e;
}
const btn = (text, onclick, cls, more) => el('button', { type: 'button', text, onclick, class: cls, ...more });
const link = (text, href) => el('a', { class: 'l', text, href, target: '_blank', rel: 'noopener noreferrer' });
let toastTimer; function toast(t, ms = 5000) { $('toast').textContent = t; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').textContent = ''; }, ms); }
function show(...kids) { delete screen.dataset.home; screen.replaceChildren(...kids.flat(Infinity).filter(Boolean)); window.scrollTo(0, 0); }

const TABS = { study: 'Study', people: 'People', add: 'Add', me: 'Me' };
let tab = 'study';
function go(t) { tab = t; if (t !== 'study') pauseClock(); drawTabs(); ({ study: homeScreen, people: peopleScreen, add: addScreen, me: meScreen })[t](); }
function drawTabs() { $('tabs').replaceChildren(...(conn ? Object.entries(TABS).map(([k, v]) => btn(v, () => go(k), '', { 'aria-current': k === tab ? 'page' : null })) : [])); }

/* ---------- Connecting and syncing ---------- */
const GOOGLE = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;
function readLink(s) {
  const m = String(s).match(/#connect=([\w-]+)/); if (!m) return null;
  try { const c = JSON.parse(atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))); return GOOGLE.test(c.u) && /^\w{20,}$/.test(c.k) ? c : null; } catch (e) { return null; }
}
async function connect(c) {
  if (conn && conn.u !== c.u && !confirm('Connect to a different list? Only do this with a link you made yourself.')) return;
  const before = conn; conn = c; toast('Connecting…', 60000);
  const err = await sync(true);
  if (err) { conn = before; toast(err, 9000); if (!conn) welcome(); return; }
  save('conn', conn); toast('Connected. ' + people.length + ' people in your list.'); go('study');
}
async function call(body) {
  const r = await fetch(conn.u, { method: 'POST', body: JSON.stringify({ key: conn.k, ...body }), headers: { 'Content-Type': 'text/plain;charset=utf-8' }, credentials: 'omit' });
  if (!r.ok) throw new Error('status ' + r.status);
  return r.json();
}
let syncing = null, again = false, lastSync = 0, problem = '';
// Returns '' when it worked, otherwise a message for the screen.
function sync(first) {
  if (!conn) return Promise.resolve('Not connected yet.');
  if (syncing) { again = true; return syncing; }
  syncing = doSync(first).finally(() => { syncing = null; if (problem && tab === 'study' && !run && screen.dataset.home) homeScreen(); if (again) { again = false; later(500); } });
  return syncing;
}
let laterTimer; const later = (ms = 4000) => { clearTimeout(laterTimer); laterTimer = setTimeout(() => sync(), ms); };
async function doSync(first) {
  const sent = { add: out.add.map(p => p.id), patch: JSON.stringify(out.patch), patchIds: Object.keys(out.patch), ids: [...out.ids] }, stamps = {};
  const prog = {}; sent.ids.forEach(id => { const v = id === '_me' ? me : progress[id]; if (v) { prog[id] = v; stamps[id] = v.at; } });
  let r;
  try { r = await call({ action: 'sync', add: out.add, patch: Object.entries(out.patch).map(([id, v]) => ({ id, ...v })), progress: prog, wantProgress: !!first || !lastSync }); }
  catch (e) { problem = 'Couldn’t reach your Google Sheet. Your changes are saved here and will sync later.'; return problem; }
  if (r.error) { problem = r.error === 'key' ? 'This phone’s link no longer works. In your Google Sheet, choose “Connect my phone” to get a new one.' : 'Your Google Sheet says: ' + r.error; return problem; }
  problem = ''; lastSync = Date.now(); aiOn = !!r.ai; save('ai', aiOn); pushKey = r.push || ''; save('pushKey', pushKey); keepReminder();
  // Clear what was delivered, keeping anything that changed while we waited.
  const added = out.add.filter(p => sent.add.includes(p.id));
  out.add = out.add.filter(p => !sent.add.includes(p.id));
  const was = JSON.parse(sent.patch);
  sent.patchIds.forEach(id => { if (JSON.stringify(out.patch[id]) === JSON.stringify(was[id])) delete out.patch[id]; });
  out.ids = out.ids.filter(id => !sent.ids.includes(id) || (id === '_me' ? me.at : (progress[id] || {}).at) !== stamps[id]);
  const fresh = r.people.map(p => ({ unit: HOME, ...p }));
  // Someone added here who was already in the Sheet under another ID keeps their progress.
  added.forEach(p => { if (fresh.some(x => x.id === p.id)) return; const same = fresh.find(x => x.name.toLowerCase() === p.name.toLowerCase()); if (same && progress[p.id] && !progress[same.id]) { progress[same.id] = progress[p.id]; delete progress[p.id]; touch(same.id); } });
  out.add.forEach(p => { if (!fresh.some(x => x.id === p.id)) fresh.push(p); });
  people = fresh;
  Object.entries(out.patch).forEach(([id, v]) => applyPatch(id, v));
  for (const [id, v] of Object.entries(r.progress || {})) {
    if (id === '_me') { if ((v.at || 0) > me.at) { me = { ...me, ...v, days: [...new Set([...(v.days || []), ...me.days])].sort() }; settings = { ...C.DEFAULTS, ...me.settings }; save('me', me); } }
    else if (!progress[id] || v.at > progress[id].at) progress[id] = v;
  }
  keepPeople(); save('progress', progress); save('out', out);
  if (tab === 'people' && !detail) peopleList(); if (tab === 'study' && !run && screen.dataset.home) homeScreen();
  fillGaps(); warmPhotos();
  return '';
}
const touch = id => { if (!out.ids.includes(id)) out.ids.push(id); save('out', out); };
function applyPatch(id, v) { const p = byId(id); if (!p) return; Object.assign(p, v.set || {}); for (const [k, x] of Object.entries(v.fill || {})) if (!p[k] || (k === 'unit' && p[k] === HOME)) p[k] = x; }
function change(id, v) {
  const pend = out.add.find(p => p.id === id);
  applyPatch(id, v);
  if (pend) { const p = byId(id); if (p) Object.assign(pend, { ...p, _ph: undefined, _phs: undefined }); }
  const old = out.patch[id] || {}; out.patch[id] = { set: { ...old.set, ...v.set }, fill: { ...old.fill, ...v.fill } };
  keepPeople(); save('out', out); later(1500);
}
function touchMe() { me.at = Date.now(); me.settings = settings; save('me', me); touch('_me'); }

/* ---------- Filling in new people from Wikipedia ---------- */
let asking = {}, filling = false;
const needsInfo = p => !p.wiki && !(p.who && p.know);
const wantsMore = p => /"more":1/.test(p.photos || '');
const needsPhotos = p => p.wiki && p.wiki !== '-' && (!p.photos || wantsMore(p));
async function fillGaps() {
  if (filling || !navigator.onLine) return; filling = true;
  const tried = new Set();
  try {
    for (;;) {
      const p = people.find(x => !tried.has(x.id) && !asking[x.id] && (needsInfo(x) || needsPhotos(x)) && !(missed[x.id] && Date.now() - missed[x.id] < 7 * C.DAY));
      if (!p) break; tried.add(p.id);
      try { await fillOne(p.id); } catch (e) { if (!navigator.onLine) break; }
      if (tab === 'people' && !detail) peopleList(); if (tab === 'add') addStatus();
    }
  } finally { filling = false; }
}
async function fillOne(id, chosen) {
  const p = byId(id); if (!p) return;
  let m = chosen;
  if (!m) {
    const r = await W.find(p.wiki && p.wiki !== '-' ? p.wiki : p.name);
    m = r.match;
    if (!m) { if (r.choices.length) asking[id] = r.choices; else { missed[id] = Date.now(); save('missed', missed); } return; }
  }
  delete asking[id]; delete missed[id]; save('missed', missed);
  const fill = {}, set = {}, tidy = m.title.replace(/\s*\([^)]*\)$/, ''), bare = s => s.normalize('NFD').replace(/[^a-z0-9]/gi, '').toLowerCase();
  if (tidy !== p.name && bare(tidy) === bare(p.name)) set.name = tidy;
  if (chosen) set.wiki = m.title; else fill.wiki = m.title;
  if (!(p.who && p.know)) {
    const f = await W.facts(m);
    let extra = { who: f.who, know: f.know, why: f.why, bonus: f.bonus.join('\n') }, by = 'Wikipedia (automatic)';
    if (aiOn && f.text) { try { const a = await call({ action: 'write', name: m.title, text: f.text }); if (a.ok) { extra = a.fields; by = 'Gemini AI (not checked)'; } } catch (e) {} }
    Object.assign(fill, extra, { by, type: f.type });
  }
  if (!p.unit) fill.unit = HOME;
  change(id, { set, fill });
  const had = C.photosOf(p), extra = await W.photos(m, { bad: C.badOf(p), skip: had.map(x => x.p) });
  const list = [...had, ...extra.filter(x => !had.some(y => y.p === x.p))].slice(0, 6);
  change(id, { set: { photos: JSON.stringify({ list, bad: C.badOf(p) }) } });
}
async function newPhotos(p) {
  const r = await W.find(p.wiki && p.wiki !== '-' ? p.wiki : p.name);
  if (!r.match) return toast('Couldn’t find their Wikipedia page.');
  const list = await W.photos(r.match, { bad: C.badOf(p), skip: C.photosOf(p).map(x => x.p), lead: false });
  if (!list.length) return toast('No other photos found.');
  change(p.id, { set: { photos: JSON.stringify({ list, bad: C.badOf(p) }) } });
}
function wrongPhoto(p, ph) {
  const list = C.photosOf(p).filter(x => x.p !== ph.p), bad = [...C.badOf(p), ph.p].slice(-60);
  change(p.id, { set: { photos: JSON.stringify({ list, bad }) } });
  toast('Removed. That photo won’t come back.');
}
// Saves upcoming photos on the phone so practice works offline.
let warmed = new Set();
function warmPhotos() {
  if (!navigator.onLine) return; const now = Date.now();
  people.filter(p => progress[p.id]).sort((a, b) => progress[a.id].face.due - progress[b.id].face.due).slice(0, 25).concat(people.filter(p => !progress[p.id]).slice(0, 6))
    .flatMap(p => C.photosOf(p)).filter(x => !warmed.has(x.u)).slice(0, 60).forEach((x, i) => { warmed.add(x.u); setTimeout(() => fetch(x.u, { mode: 'cors', credentials: 'omit' }).catch(() => warmed.delete(x.u)), 400 * i); });
}

/* ---------- Study ---------- */
let run = null, broken = new Set(), detail = null;
const today = () => C.dayKey(Date.now());
const newToday = () => me.newDay === today() ? me.newCount : 0;
let shownAt = 0;
function pauseClock() { if (run && shownAt) { run.used += Math.min(6e4, Date.now() - shownAt); shownAt = 0; } }
// A photo that will not load is left out for now instead of showing an empty question.
const usablePeople = () => broken.size ? people.map(p => { const ok = C.photosOf(p).filter(x => !broken.has(x.u)); return ok.length === C.photosOf(p).length ? p : { ...p, _ph: undefined, _phs: undefined, photos: { list: ok, bad: [] } }; }) : people;

function homeScreen() {
  if (run) return step();
  const now = Date.now(), started = people.filter(p => progress[p.id]);
  const due = started.reduce((n, p) => n + C.SKILLS.filter(k => C.canAsk(p, k) && progress[p.id][k].due <= now).length, 0);
  const unit = el('select', { 'aria-label': 'What to practice' }, el('option', { value: '', text: 'Everyone, mixed' }), [...new Set(people.map(p => p.unit))].map(u => el('option', { value: u, text: u })));
  const n = C.streak(me.days, now), done = me.days.includes(today());
  const left = people.length - started.length;
  show(el('h1', { text: 'Who’s that?' }), notices(),
    settings.streak && n > 0 && el('p', { class: 'm', text: `${n} day${n === 1 ? '' : 's'} of practice in a row` + (done ? '' : '. Today keeps it going.') }),
    el('div', { class: 'card' }, el('p', { class: 'ask', text: !people.length ? 'Your list is empty' : due ? `${due} question${due === 1 ? '' : 's'} ready` : left ? 'Ready for someone new?' : 'You’re all caught up' }),
      el('p', { class: 'm', text: people.length ? `About ${settings.minutes} minutes. ${left} people left to meet.` : 'Add someone to get started.' }),
      people.length ? el('label', { text: 'Practice' }, unit) : null,
      people.length ? btn(done ? 'Practice more' : 'Start', () => { run = { unit: unit.value, used: 0, answered: 0, right: 0, sinceNew: 99, met: [], extra: false, lastId: null }; step(); }, 'p') : btn('Add people', () => go('add'), 'p')));
  screen.dataset.home = '1';
}
function notices() {
  const list = [];
  const ask = Object.keys(asking).filter(byId).length;
  if (ask) list.push(el('div', { class: 'note' }, el('p', { text: ask === 1 ? 'One name could mean several people.' : ask + ' names could mean several people.' }), btn('Choose who you meant', () => go('add'))));
  if (problem) list.push(el('p', { class: 'note', role: 'alert', text: problem }));
  return list;
}

function step() {
  if ($('toast').textContent.startsWith('Connected')) $('toast').textContent = '';
  const act = C.next({ people: usablePeople().filter(x => progress[x.id] || !skipped.has(x.id)), progress, settings, now: Date.now(), unit: run.unit, lastId: run.lastId, sinceNew: run.sinceNew, newToday: newToday(), usedMs: run.used, extra: run.extra });
  if (act.kind === 'new') return meet(act.person);
  if (act.kind === 'ask') return ask(act.person, act.skill);
  finish(act);
}
const head = label => el('div', { class: 'top m s' }, el('span', { text: label }), btn('Stop', () => { pauseClock(); finish({ kind: 'stop' }); }));

function meet(p) {
  shownAt = Date.now();
  show(head('Someone new'), el('div', { class: 'card' }, el('h2', { text: p.name }), pictures(p), infoBlock(p, true), links(p),
    el('div', { class: 'row fill' }, btn('Got it, quiz me', () => {
      pauseClock(); const now = Date.now();
      progress[p.id] = C.newRecord(now); save('progress', progress); touch(p.id);
      me.newCount = newToday() + 1; me.newDay = today(); practiced();
      run.met.push(p.name); run.sinceNew = 0; run.lastId = p.id; step();
    }, 'p'), btn('Skip for today', () => { pauseClock(); skip(p); }))));
}
const skipped = new Set();
function skip(p) { skipped.add(p.id); step(); }
function practiced() { if (!me.days.includes(today())) me.days = [...me.days, today()].slice(-500); touchMe(); }

const mustLoad = (img, ph) => { img.onerror = () => { broken.add(ph.u); if (run && img.isConnected && !screen.querySelector('.rate')) { toast('That photo didn’t load, so here’s another question.', 2500); step(); } }; return img; };
const photo = (ph, cls, alt) => el('img', { class: cls, src: ph.u, alt, referrerpolicy: 'strict-origin-when-cross-origin' });

function ask(p, skill) {
  shownAt = Date.now();
  const all = usablePeople(), rec = progress[p.id], q = C.question({ person: all.find(x => x.id === p.id), skill, people: all, rec, settings });
  const card = el('div', { class: 'card' }), body = [];
  const words = { pickName: 'Who is this?', recallFace: 'Who is this?', pickFace: `Which one is ${p.name}?`, pickWho: `Someone mentions ${p.name}. Who’s that?`, pickHint: p.hint, hint: p.hint, place: `Someone mentions ${p.name}. Who’s that?`, say: `${p.name} comes up in conversation. What could you say?` };
  const isHint = q.mode === 'hint' || q.mode === 'pickHint';
  body.push(el('p', { class: 'ask', text: words[q.mode] }), isHint && el('p', { class: 'm', text: 'Who are they talking about?' }));
  if (['pickName', 'recallFace'].includes(q.mode)) body.push(zoomable(mustLoad(photo(q.photo, 'photo', 'Person to recognize'), q.photo), [q.photo], q.photo, p.name, true));
  if (q.options) {
    const grid = el('div', { class: 'opts' + (q.mode === 'pickFace' ? ' faces' : '') });
    q.options.forEach((o, i) => {
      const b = btn(o.text || '', () => {
        const ok = o.id === p.id;
        [...grid.children].forEach((x, j) => { x.disabled = true; if (q.options[j].id === p.id) x.classList.add('right'); });
        if (!ok) { b.classList.add('wrong'); mixUp(p.id, o.id); }
        answer(card, p, q, ok, ok ? null : (byId(o.id) || {}).name);
      }, '', o.photo ? { 'aria-label': 'Photo ' + (i + 1) } : {});
      if (o.photo) b.append(mustLoad(photo(o.photo, '', ''), o.photo));
      grid.append(b);
    });
    body.push(grid);
  } else {
    const b = btn('Show answer', () => { b.remove(); answer(card, p, q, null); }, 'p');
    body.push(el('div', { class: 'row fill' }, b));
  }
  card.append(...body.filter(Boolean));
  show(head(run.answered ? run.answered + ' answered' : 'Let’s go'), card);
}
function mixUp(a, b) {
  for (const [x, y] of [[a, b], [b, a]]) { const r = progress[x]; if (!r) continue; progress[x] = { ...r, at: Date.now(), mix: { ...r.mix, [y]: ((r.mix || {})[y] || 0) + 1 } }; touch(x); }
}
const gap = ms => ms < 36e5 ? Math.max(1, Math.round(ms / 6e4)) + ' min' : ms < C.DAY * 0.9 ? Math.round(ms / 36e5) + ' hr' : ms < 45 * C.DAY ? Math.round(ms / C.DAY) + ' d' : Math.round(ms / C.DAY / 30) + ' mo';

function answer(card, p, q, ok, picked) {
  const rec = progress[p.id], extra = C.bonus(p, rec, settings), out = el('div');
  if (ok !== null) out.append(el('p', { class: 'verdict ' + (ok ? 'y' : 'n'), role: 'status', text: ok ? 'Yes!' : picked ? `Not quite. You picked ${picked}.` : 'Not quite.' }));
  out.append(el('h2', { text: p.name }));
  if (q.skill === 'fact' || q.mode === 'pickFace') out.append(pictures(p, q.photo)); else if (C.photosOf(p).length > 1) out.append(pictures(p, q.photo, true));
  out.append(infoBlock(p, q.skill === 'fact' || q.level === 0));
  if (extra) out.append(el('p', { class: 'note' }, el('b', { text: 'Bonus: ' }), extra));
  out.append(links(p));
  const rate = r => {
    pauseClock(); const now = Date.now(); let v = C.grade(progress[p.id], q.skill, r, now);
    const used = q.photo && q.photo.p; if (used) { const keep = new Set(C.photosOf(p).map(x => x.p)); v.seen = Object.fromEntries(Object.entries({ ...v.seen, [used]: now }).filter(([k]) => keep.has(k))); }
    progress[p.id] = v; save('progress', progress); touch(p.id); practiced();
    run.answered++; run.sinceNew++; run.lastId = p.id; if (r > C.AGAIN) run.right++;
    if (run.answered % 10 === 0) later(200);
    step();
  };
  const row = el('div', { class: 'rate' });
  if (ok === false) row.append(btn('Continue', () => rate(C.AGAIN), 'p'));
  else {
    const set = settings.fourButtons ? [[C.AGAIN, 'Again'], [C.HARD, 'Hard'], [C.GOOD, 'Good'], [C.EASY, 'Easy']] : [[C.AGAIN, 'Not yet'], [C.GOOD, 'Got it']];
    const now = Date.now();
    set.filter(([r]) => !(ok && r === C.AGAIN)).forEach(([r, t]) => { const b = btn('', () => rate(r), r === C.GOOD ? 'p' : ''); b.append(t, el('small', { text: gap(C.grade(rec, q.skill, r, now)[q.skill].due - now) })); row.append(b); });
  }
  card.append(out, row);
  out.scrollIntoView({ block: 'nearest' });
  row.querySelector('.p').focus({ preventScroll: true });
}

function finish(act) {
  const r = run; if (r) pauseClock(); run = null; sync();
  if (!r || (!r.answered && !r.met.length)) return homeScreen();
  const n = C.streak(me.days, Date.now());
  const resume = (label, extra, cls) => btn(label, () => { run = { ...r, used: 0, extra }; step(); }, cls);
  const fresh = people.some(p => !progress[p.id] && (!r.unit || p.unit === r.unit));
  show(el('h1', { text: act.kind === 'done' ? 'All caught up' : 'That’s today’s practice' }), el('div', { class: 'card' },
    el('p', { class: 'ask', text: r.answered ? `${r.right} of ${r.answered} right` : 'Nice start' }),
    r.met.length ? el('p', { text: 'New today: ' + r.met.join(', ') }) : null,
    settings.streak && n ? el('p', { class: 'm', text: `${n} day${n === 1 ? '' : 's'} of practice in a row` }) : null,
    el('p', { class: 'm', text: 'The app will bring people back when you’re about to forget them.' }),
    el('div', { class: 'row fill' }, btn('Done', () => go('study'), 'p'), act.kind === 'time' && resume('Keep going', true), act.kind === 'done' && fresh && resume('Meet more people', 'new'))));
}

/* ---------- Looking at a photo up close ---------- */
// `hide` keeps the name and credit out of sight while a question is still open.
function zoom(list, at, name, hide) {
  const img = el('img', { alt: hide ? 'Person to recognize' : name }), cap = el('p', { class: 's' }), box = el('dialog', { class: 'zoom', 'aria-label': hide ? 'Larger photo' : 'Photos of ' + name });
  const draw = () => {
    const x = list[at], big = x.u.replace(/\/500px-/, '/960px-'); img.src = x.u;
    if (big !== x.u && navigator.onLine) { const pre = new Image(); pre.onload = () => { if (list[at] === x) img.src = big; }; pre.src = big; }
    cap.textContent = hide ? '' : [name, x.y, list.length > 1 && `${at + 1} of ${list.length}`, 'Photo: ' + x.a + ', ' + x.l].filter(Boolean).join(' · ');
  };
  const move = d => { at = (at + d + list.length) % list.length; draw(); };
  let x0 = null; img.onpointerdown = e => { x0 = e.clientX; }; img.ondragstart = () => false;
  img.onpointerup = e => { const d = x0 === null ? 0 : e.clientX - x0; x0 = null; if (list.length > 1 && Math.abs(d) > 40) move(d < 0 ? 1 : -1); };
  box.append(img, cap, el('div', { class: 'row fill' }, list.length > 1 && btn('‹', () => move(-1), '', { 'aria-label': 'Previous photo' }), btn('Close', () => box.close(), 'p'), list.length > 1 && btn('›', () => move(1), '', { 'aria-label': 'Next photo' })));
  box.onclick = e => { if (e.target === box) box.close(); }; box.onkeydown = e => { if (list.length > 1 && e.key === 'ArrowRight') move(1); if (list.length > 1 && e.key === 'ArrowLeft') move(-1); };
  box.onclose = () => box.remove(); draw(); document.body.append(box); box.showModal();
}
const zoomable = (img, list, x, name, hide) => { const b = btn('', () => zoom(list, list.indexOf(x), name, hide), 'look', { 'aria-label': hide ? 'See the photo larger' : 'See this photo of ' + name + ' larger' }); b.append(img); return b; };

/* ---------- Showing a person ---------- */
function pictures(p, first, restOnly) {
  let list = C.photosOf(p).filter(x => !broken.has(x.u));
  if (first) list = [first, ...list.filter(x => x.p !== first.p)];
  if (restOnly) list = list.slice(1);
  if (!list.length) return el('p', { class: 'm s', text: 'No free photos found yet. “See more photos” opens a search.' });
  return el('div', {}, el('div', { class: 'strip' }, list.slice(0, 3).map(x => { const i = photo(x, '', p.name), f = el('figure', {}, zoomable(i, list, x, p.name), el('span', { class: 's m', text: x.y || '' })); i.onerror = () => f.remove(); return f; })));
}
function infoBlock(p, full) {
  const rows = [['Who', p.who], ['Know this', p.know], ['Why people bring them up', full && p.why], ['Easy thing to say', p.say && '“' + p.say.replace(/^“|”$/g, '') + '”', 'say'], ['Connected to', full && p.connect], ['Memory cue', p.cue]];
  const d = el('dl', {}, rows.filter(r => r[1]).map(([t, v, c]) => [el('dt', { text: t }), el('dd', { class: c, text: v })]).flat());
  if (/wikipedia|gemini|\bAI\b/i.test(p.by || '')) d.append(el('dt', { text: 'Source' }), el('dd', { class: 's m', text: p.by }));
  return d;
}
const links = p => el('div', { class: 'row' }, link('See more photos', 'https://www.google.com/search?udm=2&q=' + encodeURIComponent(p.name)), link('Play a clip', 'https://www.youtube.com/results?search_query=' + encodeURIComponent(p.name + ' ' + (p.clip || 'interview'))));

/* ---------- People ---------- */
let filter = '', listBox;
function peopleScreen() {
  detail = null; listBox = el('div');
  const s = el('input', { type: 'search', placeholder: 'Search names', 'aria-label': 'Search names', value: filter, oninput: () => { filter = s.value; peopleList(); } });
  show(el('h1', { text: people.length + ' people' }), notices(), s, listBox); peopleList();
}
function peopleList() {
  if (!listBox) return; const f = filter.trim().toLowerCase(), groups = {};
  people.filter(p => !f || p.name.toLowerCase().includes(f) || (p.who || '').toLowerCase().includes(f)).forEach(p => (groups[p.unit] = groups[p.unit] || []).push(p));
  const mark = p => { const r = progress[p.id]; return asking[p.id] ? 'Which one?' : missed[p.id] ? 'Not found' : !r ? (needsInfo(p) ? 'Looking up…' : '') : C.solid(r.face) && C.solid(r.fact) ? 'Known' : 'Learning'; };
  listBox.replaceChildren(...Object.entries(groups).flatMap(([u, l]) => [el('h2', { text: `${u} (${l.length})` }), ...l.map(p => { const b = btn('', () => person(p.id), 'item'); b.append(el('span', { text: p.name }), el('span', { class: 's m', text: mark(p) })); return b; })]));
  if (!listBox.children.length) listBox.append(el('p', { class: 'm', text: f ? 'No one matches that.' : 'No one here yet.' }));
}
function person(id) {
  const p = byId(id); if (!p) return peopleScreen(); detail = id;
  const redo = async (b, fn) => { b.disabled = true; b.textContent = 'Working…'; try { await fn(); } catch (e) { toast('That didn’t work. Check your connection and try again.'); } if (detail === id && tab === 'people') person(id); };
  const photos = C.photosOf(p), r = progress[id];
  show(el('div', { class: 'row' }, btn('‹ Back', peopleScreen)), el('div', { class: 'card' }, el('h2', { text: p.name }),
    photos.length ? el('div', { class: 'opts faces' }, photos.map(x => el('div', {}, zoomable(photo(x, 'photo', p.name), photos, x, p.name),
      el('p', { class: 's m' }, (x.y ? x.y + '. ' : ''), el('a', { href: 'https://commons.wikimedia.org/wiki/' + encodeURIComponent(x.p.replace(/ /g, '_')), target: '_blank', rel: 'noopener noreferrer', text: 'Photo: ' + x.a + ', ' + x.l })),
      btn('Wrong photo', () => { wrongPhoto(p, x); person(id); }, 's')))) : el('p', { class: 'm', text: p.photos ? 'No free photos found.' : 'Photos will appear once they’ve been looked up.' }),
    infoBlock(p, true), p.bonus && [el('p', { class: 's m', text: 'Bonus facts' }), el('ul', {}, p.bonus.split('\n').filter(Boolean).map(t => el('li', { text: t })))],
    r && settings.scores && el('p', { class: 'm s', text: `Face: ${strength(r.face)}. Facts: ${strength(r.fact)}.` }),
    links(p), el('div', { class: 'row' }, btn('Edit', () => edit(p)), btn('New photos', e => redo(e.target, () => newPhotos(p))), btn('Not the right person?', e => redo(e.target, async () => {
      const s = await W.find(p.name + ' '); let c = s.choices || [];
      if (s.match) c = (await W.find(p.name + ' person')).choices || []; asking[id] = c.filter(x => x.title !== p.wiki); if (!asking[id].length) { delete asking[id]; toast('No one else with that name was found.'); } else go('add');
    })))));
}
const strength = c => c.st === 0 ? 'new' : C.solid(c) ? 'solid' : 'still learning';
const FIELDS = [['name', 'Name'], ['unit', 'Unit'], ['cue', 'Memory cue'], ['who', 'Who they are'], ['know', 'Know this'], ['why', 'Why people bring them up'], ['say', 'Easy thing to say'], ['connect', 'Connected to'], ['hint', 'Someone says or does… (without the name)'], ['bonus', 'Bonus facts, one per line'], ['clip', 'Clip to start with']];
function edit(p) {
  const inputs = {};
  show(el('h1', { text: 'Edit ' + p.name }), FIELDS.map(([k, t]) => { const i = inputs[k] = el(['name', 'unit', 'cue', 'clip'].includes(k) ? 'input' : 'textarea'); i.value = p[k] || ''; return el('label', { text: t }, i); }),
    el('div', { class: 'row fill' }, btn('Save', () => {
      const set = {}; for (const [k] of FIELDS) { const v = inputs[k].value.trim(); if (v !== (p[k] || '')) set[k] = v; }
      if ('name' in set && !set.name) return toast('A name is needed.');
      if ('unit' in set && !set.unit) set.unit = HOME;
      if (Object.keys(set).length) { if (['who', 'know', 'why', 'say'].some(k => k in set)) set.by = 'You'; change(p.id, { set }); toast('Saved.'); } person(p.id);
    }, 'p'), btn('Cancel', () => person(p.id))));
}

/* ---------- Adding ---------- */
let statusBox, recent = [];
function addScreen() {
  detail = null; statusBox = el('div');
  const t = el('textarea', { placeholder: 'For example: Chappell Roan', 'aria-label': 'Names', autocapitalize: 'words' });
  const units = [HOME, ...new Set(people.map(p => p.unit).filter(u => u !== HOME))], u = el('select', {}, units.map(x => el('option', { value: x, text: x })));
  show(el('h1', { text: 'Add people' }), el('p', { class: 'm', text: 'Just the name is enough. For several, use commas or new lines.' }), t,
    el('label', { text: 'Unit' }, u), el('div', { class: 'row fill' }, btn('Save', () => { const n = addNames(t.value, u.value); if (n !== null) { t.value = ''; addStatus(); } t.focus(); }, 'p')), statusBox);
  addStatus();
}
function addNames(text, unit) {
  const names = [...new Set(text.split(/[,;\n]+/).map(s => s.trim().slice(0, 100)).filter(Boolean))];
  if (!names.length) { toast('Type a name first.'); return null; }
  const have = new Set(people.map(p => p.name.toLowerCase())), fresh = names.filter(n => !have.has(n.toLowerCase()));
  fresh.forEach(name => { const p = { id: 'a' + crypto.getRandomValues(new Uint32Array(2)).join('').slice(0, 14), name, unit }; people.push(p); out.add.push({ ...p }); recent.unshift(p.id); });
  keepPeople(); save('out', out);
  toast(fresh.length ? `Added ${fresh.length === 1 ? fresh[0] : fresh.length + ' people'}.` + (names.length > fresh.length ? ' The rest were already there.' : '') : 'Already in your list.');
  if (fresh.length) { fillGaps(); later(1500); }
  return fresh.length;
}
function addStatus() {
  if (!statusBox) return;
  const picks = Object.entries(asking).filter(([id]) => byId(id)).map(([id, list]) => el('div', { class: 'note' }, el('p', {}, 'Which ', el('b', { text: byId(id).name }), '?'),
    el('div', { class: 'opts' }, list.map(c => btn(c.title + (c.desc ? ': ' + c.desc : ''), async e => {
      e.target.disabled = true; const p = byId(id), swap = !!p.wiki; 
      if (swap) { ['who', 'know', 'why', 'say', 'connect', 'hint', 'bonus', 'cue', 'clip', 'photos'].forEach(k => { p[k] = ''; }); change(id, { set: { who: '', know: '', why: '', say: '', connect: '', hint: '', bonus: '', cue: '', clip: '', photos: '', by: '', type: '' } }); }
      try { if (swap) { const f = await W.facts(c); change(id, { set: { wiki: c.title, who: f.who, know: f.know, why: f.why, bonus: f.bonus.join('\n'), type: f.type, by: 'Wikipedia (automatic)' } }); const l = await W.photos(c); change(id, { set: { photos: JSON.stringify({ list: l, bad: [] }) } }); delete asking[id]; } else await fillOne(id, c); recent = [id, ...recent.filter(x => x !== id)]; }
      catch (err) { toast('Couldn’t look that up. Check your connection.'); }
      if (tab === 'add') addStatus();
    })), btn('None of these', () => { delete asking[id]; if (!byId(id).wiki) change(id, { set: { wiki: '-' } }); addStatus(); }))));
  const done = recent.map(byId).filter(p => p && !asking[p.id]).slice(0, 12).map(p => { const b = btn('', () => { tab = 'people'; drawTabs(); person(p.id); }, 'item'); b.append(el('span', { text: p.name }), el('span', { class: 's m', text: missed[p.id] || (p.wiki === '-' && !p.who) ? 'Not found on Wikipedia. Tap to add details.' : p.who ? p.who + (p.photos ? ` · ${C.photosOf(p).length} photos` : ' · finding photos…') : navigator.onLine ? 'Looking up…' : 'Will look up when online' })); return b; });
  statusBox.replaceChildren(...picks, ...(done.length ? [el('h2', { text: 'Just added' }), ...done] : []));
}

/* ---------- Me ---------- */
function meScreen() {
  detail = null; const t = C.totals(people, progress), hard = C.trickiest(people, progress), n = C.streak(me.days, Date.now());
  const bar = (label, a, b) => [el('div', { class: 'top' }, el('span', { text: label }), el('span', { class: 'm', text: `${a} of ${b} solid` })), el('div', { class: 'bar' }, (() => { const i = el('i'); i.style.width = (b ? 100 * a / b : 0) + '%'; return i; })())];
  const num = (k, label, lo, hi) => { const i = el('input', { type: 'number', min: String(lo), max: String(hi), inputmode: 'numeric' }); i.value = settings[k]; i.onchange = () => { settings[k] = Math.max(lo, Math.min(hi, Math.round(+i.value) || C.DEFAULTS[k])); i.value = settings[k]; touchMe(); later(); }; return el('label', { text: label }, i); };
  const tick = (k, label) => { const i = el('input', { type: 'checkbox' }); i.checked = settings[k]; i.onchange = () => { settings[k] = i.checked; touchMe(); later(); if (k === 'scores' || k === 'streak') meScreen(); }; return el('label', { class: 'check' }, i, label); };
  show(el('h1', { text: 'How it’s going' }), notices(),
    el('div', { class: 'card' }, el('p', { text: `You’ve met ${t.started} of ${t.people} people.` }), settings.streak && el('p', { text: `${n} day${n === 1 ? '' : 's'} of practice in a row. One missed day won’t break it.` }), settings.scores && t.started ? [bar('Faces', t.face, t.faceOf), bar('Facts', t.fact, t.factOf)] : null),
    hard.length ? [el('h2', { text: 'Trickiest people' }), ...hard.map(x => btn(x.p.name, () => { tab = 'people'; drawTabs(); person(x.p.id); }, 'item'))] : null,
    el('h2', { text: 'Settings' }), num('minutes', 'Minutes a day', 1, 60), num('newPerDay', 'New people a day, at most', 0, 50),
    tick('streak', 'Show my streak'), tick('scores', 'Show face and fact scores'), tick('trivia', 'Bonus facts'), tick('lookAlikes', 'Look-alike practice'), tick('choices', 'Multiple choice for newer people'), tick('fourButtons', 'Four answer buttons (off: two)'),
    el('h2', { text: 'Daily reminder' }), reminderBox(),
    el('h2', { text: 'Your Google Sheet' }), el('p', { class: 'm', text: lastSync ? 'Last synced at ' + new Date(lastSync).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '.' : 'Not synced since you opened the app.' }),
    btn('Sync now', async e => { e.target.disabled = true; e.target.textContent = 'Syncing…'; const err = await sync(); toast(err || 'Up to date.'); if (tab === 'me') meScreen(); }));
}

/* ---------- Daily reminder ---------- */
const hourName = h => new Date(2020, 0, 1, h).toLocaleTimeString([], { hour: 'numeric' });
const tellSheet = (endpoint, hour, test) => call({ action: 'remind', endpoint, hour, test, tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
function reminderBox() {
  if (!('PushManager' in window) || !('Notification' in window)) return el('p', { class: 'm', text: 'This browser can’t show reminders.' });
  if (!pushKey) return el('p', { class: 'm', text: 'To use reminders, update the script in your Google Sheet and choose “Allow daily reminders” from its menu. Then tap “Sync now” below.' });
  const h = el('select', {}, Array.from({ length: 18 }, (_, i) => i + 6).map(x => el('option', { value: String(x), text: hourName(x) }))); h.value = String(remind ? remind.hour : 19);
  const on = async e => { e.target.disabled = true; const err = await remindOn(+h.value).catch(x => 'That didn’t work: ' + x.message); toast(err || 'Reminder on. A test one is on its way now.', 8000); if (tab === 'me') meScreen(); };
  h.onchange = () => { if (remind) on({ target: h }); };
  return el('div', {}, el('p', { class: 'm', text: remind ? `On, around ${hourName(remind.hour)}, only on days you haven’t practiced.` : 'A nudge on days you haven’t practiced yet.' }), el('label', { text: 'Around' }, h),
    remind ? btn('Turn off', async () => { try { await tellSheet(null); remind = null; save('remind', null); toast('Reminder off.'); } catch (x) { toast('Couldn’t reach your Google Sheet. Try again.'); } if (tab === 'me') meScreen(); }) : btn('Turn on', on, 'p'));
}
async function subscribe() {
  const reg = await navigator.serviceWorker.ready, raw = Uint8Array.from(atob(pushKey.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  let s = await reg.pushManager.getSubscription();
  if (s && s.options && s.options.applicationServerKey && String(new Uint8Array(s.options.applicationServerKey)) !== String(raw)) { await s.unsubscribe(); s = null; }
  return s || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
}
async function remindOn(hour) {
  if (await Notification.requestPermission() !== 'granted') return 'Notifications are blocked. Allow them for this app in your phone’s settings, then try again.';
  let s, r;
  // A phone can hand over an address Google has already retired (404 or 410). Drop it, ask for a new one, and try again.
  for (let i = 0; i < 4; i++) {
    s = await subscribe();
    if (i) await new Promise(ok => setTimeout(ok, 1500 * i)); // a brand-new address can take a moment to start working
    r = await tellSheet(s.endpoint, hour, true);
    if (!r.error || !/\((404|410)\)/.test(r.error)) break;
    toast('Getting a new notification address…', 30000);
    await s.unsubscribe().catch(() => {});
  }
  if (r.error) return /\((404|410)\)/.test(r.error) ? 'Google still won’t accept this phone’s notification address. Restart the phone, open the app and try again.' : r.error;
  remind = { hour, endpoint: s.endpoint }; save('remind', remind); return '';
}
// Phones sometimes replace their notification address. This tells the Sheet the new one.
async function keepReminder() {
  if (!remind || !pushKey || !('Notification' in window) || Notification.permission !== 'granted') return;
  try { const s = await subscribe(); if (s.endpoint !== remind.endpoint) { const r = await tellSheet(s.endpoint, remind.hour); if (r.ok) { remind.endpoint = s.endpoint; save('remind', remind); } } } catch (e) {}
}

function welcome() {
  drawTabs(); const i = el('input', { placeholder: 'Paste your private link', 'aria-label': 'Private link' });
  show(el('h1', { text: 'Who’s that?' }), el('div', { class: 'card' }, el('p', { class: 'ask', text: 'Connect your list' }), el('p', { text: 'In your Google Sheet, open the “Who’s that?” menu and choose “Connect my phone”. Scan the code, or paste the link here.' }), i,
    el('div', { class: 'row fill' }, btn('Connect', () => { const c = readLink(i.value); c ? connect(c) : toast('That doesn’t look like the private link from your Sheet.'); }, 'p'))));
}

/* ---------- Start ---------- */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
document.addEventListener('visibilitychange', () => { if (document.hidden) { pauseClock(); if (out.ids.length || out.add.length || Object.keys(out.patch).length) sync(); } else { shownAt = run ? Date.now() : 0; if (Date.now() - lastSync > 6e4) sync(); } });
window.addEventListener('online', () => { broken.clear(); sync(); });
function start() {
  const c = readLink(location.hash);
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  if (c) { if (!conn) welcome(); else go('study'); return connect(c); }
  if (!conn) return welcome();
  go('study'); sync();
}
window.addEventListener('hashchange', start);
start();
})();
