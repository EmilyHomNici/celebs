const test = require('node:test'), A = require('node:assert/strict');
globalThis.FSRS = require('../docs/lib/ts-fsrs.js'); const C = require('../docs/core.js'), W = require('../docs/wiki.js');
const seeded = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
const ph = (id, n) => ({ list: Array.from({ length: n }, (_, i) => ({ u: `https://upload.wikimedia.org/${id}-${i}.jpg`, p: `File:${id} ${i}.jpg`, y: 1990 + i, a: 'x', l: 'CC' })), bad: [] });
const mk = n => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'Person ' + i, unit: 'U' + i % 4, type: i % 2 ? 'w' : 'm', who: 'Who ' + i, know: 'K', say: 'S', hint: 'Someone does ' + i, bonus: 'b1\nb2', photos: i % 7 === 6 ? undefined : ph('p' + i, 4) }));
const settings = C.DEFAULTS, T = new Date(2027, 0, 4, 19).getTime();

test('streak forgives single missed days, not two in a row', () => {
  const k = n => C.dayKey(T - n * C.DAY);
  A.equal(C.streak([], T), 0); A.equal(C.streak([k(0)], T), 1); A.equal(C.streak([k(1), k(2)], T), 2);
  A.equal(C.streak([k(0), k(2), k(3), k(5)], T), 4); A.equal(C.streak([k(0), k(3), k(4)], T), 1); A.equal(C.streak([k(3), k(4)], T), 0);
  A.equal(C.dayKey(new Date(2027, 0, 5, 1).getTime()), C.dayKey(T), 'after midnight still counts as the same evening');
});
test('right answers space out, a miss comes back soon, and the other skill is untouched', () => {
  let r = C.newRecord(T), now = T, gaps = [];
  for (let i = 0; i < 8; i++) { r = C.grade(r, 'face', C.GOOD, now); gaps.push(r.face.due - now); now = r.face.due; }
  A.ok(gaps[0] <= 15 * C.MIN); A.ok(gaps[7] > 20 * C.DAY, 'gap ' + gaps[7] / C.DAY); A.equal(r.fact.reps, 0);
  const miss = C.grade(r, 'face', C.AGAIN, now); A.ok(miss.face.due - now <= 15 * C.MIN); A.equal(miss.face.lapses, 1);
  A.deepEqual(JSON.parse(JSON.stringify(r)), r, 'survives saving');
});
test('two months of daily practice stays short and reaches everyone', () => {
  const people = mk(99), P = {}, rnd = seeded(7); let mins = [], sib = 0, unmet = [];
  for (let d = 0; d < 60; d++) {
    let now = T + d * C.DAY, used = 0, newToday = 0, since = 99, last = null;
    for (let g = 0; g < 400; g++) {
      const a = C.next({ people, progress: P, settings, now, unit: '', lastId: last, sinceNew: since, newToday, usedMs: used });
      if (a.kind === 'time' || a.kind === 'done') break;
      const cost = a.kind === 'new' ? 15000 : 9000; now += cost; used += cost;
      if (a.kind === 'new') { P[a.person.id] = C.newRecord(now); newToday++; since = 0; last = a.person.id; continue; }
      const q = C.question({ person: a.person, skill: a.skill, people, rec: P[a.person.id], settings, rnd });
      if (a.person.id === last) sib++;
      if (q.options) { A.equal(new Set(q.options.map(o => o.id)).size, q.options.length); A.equal(q.options.filter(o => o.id === a.person.id).length, 1); }
      if (a.skill === 'face') { A.ok(q.photo); P[a.person.id].seen[q.photo.p] = now; }
      P[a.person.id] = C.grade(P[a.person.id], a.skill, rnd() < 0.85 ? C.GOOD : C.AGAIN, now); since++; last = a.person.id;
    }
    A.ok(newToday <= 5); mins.push(used / 6e4); unmet.push(people.length - Object.keys(P).length);
  }
  console.log('minutes/day avg', (mins.reduce((a, b) => a + b) / 60).toFixed(1), 'max', Math.max(...mins).toFixed(1), '| unmet day 10/20/30/60:', unmet[9], unmet[19], unmet[29], unmet[59], '| same person twice running', sib, '| end', JSON.stringify(C.totals(people, P)));
  A.ok(Math.max(...mins) <= 5.3); A.equal(unmet[59], 0);
});
test('photos rotate and people you mix up are used as wrong answers', () => {
  const people = mk(30), r = C.newRecord(T), used = [];
  for (let i = 0; i < 4; i++) { const q = C.question({ person: people[0], skill: 'face', people, rec: r, settings: { ...settings, lookAlikes: false }, rnd: seeded(i + 3) }); used.push(q.photo.p); r.seen[q.photo.p] = T + i; }
  A.equal(new Set(used).size, 4);
  r.mix = { p9: 2 }; A.equal(C.others(people[0], people, r, 3, () => true, Math.random)[0].id, 'p9');
});
test('questions get harder', () => {
  const people = mk(20), rnd = seeded(5), at = c => { const r = C.newRecord(T); Object.assign(r.fact, c); return new Set(Array.from({ length: 60 }, () => C.question({ person: people[1], skill: 'fact', people, rec: r, settings, rnd }).mode)); };
  A.deepEqual([...at({})], ['pickWho']); const l1 = at({ st: 2, reps: 3, s: 3 }), l2 = at({ st: 2, reps: 5, s: 20 });
  A.ok(l1.has('pickHint') && l1.has('place') && !l1.has('say')); A.ok(l2.has('hint') && l2.has('say') && !l2.has('pickHint'));
});
test('works with one person, no photos, or only a name', () => {
  const one = [{ id: 'x', name: 'Solo', unit: 'U', who: 'W' }], P = { x: C.newRecord(T) };
  const a = C.next({ people: one, progress: P, settings, now: T, unit: '', lastId: 'x' }); A.equal(a.skill, 'fact');
  A.equal(C.question({ person: one[0], skill: 'fact', people: one, rec: P.x, settings }).mode, 'place');
  A.equal(C.next({ people: [{ id: 'y', name: 'Only name', unit: 'U' }], progress: {}, settings, now: T, unit: '' }).kind, 'done');
  A.deepEqual(C.photosOf({ photos: 'garbage' }), []); A.deepEqual(C.photosOf({ photos: '{"list":[{"u":"https://evil.example/x.jpg"}]}' }), []);
});
test('every starter photo is one the app will show', { skip: !require('fs').existsSync(__dirname + '/../content/seed.json') }, () => {
  const csp = require('fs').readFileSync(__dirname + '/../docs/index.html', 'utf8');
  for (const p of require('../content/seed.json')) { A.equal(C.photosOf(p).length, p.photos.list.length, p.name); for (const x of p.photos.list) A.ok(csp.includes('img-src') && csp.split('img-src')[1].split(';')[0].includes(new URL(x.u).origin)); }
});
test('photo vetting refuses risky files', () => {
  const pg = (title, date = '1995') => ({ title: 'File:' + title, imagerepository: 'shared', imageinfo: [{ thumburl: 'https://upload.wikimedia.org/a.jpg', mime: 'image/jpeg', width: 900, height: 900, extmetadata: { LicenseShortName: { value: 'CC BY 2.0' }, Artist: { value: '<a href="x">Jo &amp; Co</a>' }, DateTimeOriginal: { value: date } } }] });
  const p = { title: 'Bob Marley', died: 1981 }, ok = (...a) => W.vet(pg(...a), p, false);
  A.equal(ok('Bob Marley live 1980.jpg', '1980').a, 'Jo & Co'); A.equal(ok('Bob Marley 2012.jpg', '2012'), null); A.equal(ok('Bob Marley statue.jpg', '1980'), null);
  A.equal(ok('Bob Marley and Jimmy.jpg', '1980'), null); A.equal(ok('Marley.jpg', '1980'), null);
  A.equal(W.vet({ ...pg('Bob Marley.jpg', '1980'), imagerepository: 'local' }, p, false), null);
  A.equal(W.vet(pg('Timothee Chalamet 2023.jpg', '2023'), { title: 'Timothée Chalamet' }, false).y, 2023);
});
test('telling people from other pages', () => {
  for (const d of ['American actress (born 1965)', 'South Korean boy band', 'English rock band (1960–1970)', 'President of the United States from 1961 to 1963', 'American singer and songwriter (1958–2009)']) A.ok(W.usable(d), d);
  for (const d of ['Topics referred to by the same term', 'Son of a ruler or a title of nobility', '2012 film by X', 'Album by the singer X', '', undefined]) A.ok(!W.usable(d), String(d));
});
