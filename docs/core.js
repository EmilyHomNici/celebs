// Learning rules: what to ask next, how to ask it, and when to ask again. No screen or network code here.
(function (root) {
  const F = root.FSRS || require('./lib/ts-fsrs.js');
  const DAY = 864e5, MIN = 6e4;
  const DEFAULTS = { newPerDay: 5, minutes: 5, streak: true, scores: true, trivia: true, fourButtons: true, lookAlikes: true, choices: true };
  const AGAIN = 1, HARD = 2, GOOD = 3, EASY = 4, SKILLS = ['face', 'fact'];
  const engine = F.fsrs(F.generatorParameters({ request_retention: 0.9, maximum_interval: 365, enable_fuzz: true }));

  const photosOf = p => { if (!p.photos) return []; if (p._ph && p._phs === p.photos) return p._ph; let v; try { v = typeof p.photos === 'string' ? JSON.parse(p.photos) : p.photos; } catch (e) { v = {}; } p._phs = p.photos; return (p._ph = (v && v.list || []).filter(x => x && /^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(x.u))); };
  const badOf = p => { try { return (typeof p.photos === 'string' ? JSON.parse(p.photos) : p.photos || {}).bad || []; } catch (e) { return []; } };
  const canAsk = (p, skill) => skill === 'face' ? photosOf(p).length > 0 : !!(p.who || p.know || p.hint);

  // A "day" ends at 3 in the morning, so a late session still counts for that evening.
  const dayKey = t => { const d = new Date(t - 3 * 36e5); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const dayBefore = k => { const [y, m, d] = k.split('-').map(Number), x = new Date(y, m - 1, d - 1, 12); return dayKey(x.getTime()); };

  // One missed day in a row is forgiven. Two end the streak. Only days with practice are counted.
  function streak(days, now) {
    const set = new Set(days); let k = dayKey(now), n = 0, missed = 0;
    if (!set.has(k)) k = dayBefore(k);
    while (missed < 2) { if (set.has(k)) { n++; missed = 0; } else missed++; k = dayBefore(k); }
    return n;
  }

  const newRecord = now => ({ at: now, since: now, face: pack(F.createEmptyCard(new Date(now))), fact: pack(F.createEmptyCard(new Date(now))), seen: {}, mix: {} });
  function pack(c) { return { due: +new Date(c.due), s: +c.stability.toFixed(4), d: +c.difficulty.toFixed(4), st: c.state, reps: c.reps, lapses: c.lapses, step: c.learning_steps || 0, sch: c.scheduled_days || 0, last: c.last_review ? +new Date(c.last_review) : 0 }; }
  function unpack(c) { return { due: new Date(c.due), stability: c.s, difficulty: c.d, state: c.st, reps: c.reps, lapses: c.lapses, learning_steps: c.step, scheduled_days: c.sch, elapsed_days: 0, last_review: c.last ? new Date(c.last) : undefined }; }

  function grade(rec, skill, rating, now) {
    return { ...rec, at: now, [skill]: pack(engine.next(unpack(rec[skill]), new Date(now), rating).card) };
  }
  const recall = (c, now) => c.st === 0 || !c.last ? 0 : engine.get_retrievability(unpack(c), new Date(now), false);
  const level = c => c.st === 2 && c.s >= 7 ? 2 : c.st === 2 && c.reps >= 2 ? 1 : 0;
  const solid = c => c.st === 2 && c.s >= 7;

  // Picks the next thing to do: {kind:'ask', person, skill}, {kind:'new', person}, {kind:'time'} or {kind:'done'}.
  function next({ people, progress, settings, now, unit, lastId, answered = 0, sinceNew = 99, newToday = 0, usedMs = 0, extra = false }) {
    const pool = people.filter(p => !unit || p.unit === unit), cards = [];
    for (const p of pool) { const r = progress[p.id]; if (r) for (const k of SKILLS) if (r[k] && canAsk(p, k)) cards.push({ person: p, skill: k, c: r[k] }); }
    const due = cards.filter(x => x.c.due <= now);
    if (!extra && usedMs >= settings.minutes * MIN) return { kind: 'time', due: due.length };
    const fresh = pool.filter(p => !progress[p.id] && (canAsk(p, 'face') || canAsk(p, 'fact')));
    const roomForNew = extra === 'new' || (newToday < settings.newPerDay && due.filter(x => x.c.st === 2).length < settings.minutes * 6);
    const pick = list => {
      // Learning steps first, then whatever is closest to being forgotten. That is also what favors the weaker skill.
      const ranked = list.map(x => ({ ...x, r: x.c.st === 1 || x.c.st === 3 ? -1 : recall(x.c, now) })).sort((a, b) => a.r - b.r || a.c.due - b.c.due);
      return ranked.find(x => x.person.id !== lastId) || ranked[0];
    };
    const other = due.some(x => x.person.id !== lastId);
    if (fresh.length && roomForNew && (!other || sinceNew >= 4)) return { kind: 'new', person: chooseNew(fresh, progress, people) };
    if (due.length) { const x = pick(due); return { kind: 'ask', person: x.person, skill: x.skill }; }
    const soon = cards.filter(x => (x.c.st === 1 || x.c.st === 3) && x.c.due <= now + 20 * MIN).sort((a, b) => a.c.due - b.c.due);
    if (soon.length) { const x = soon.find(y => y.person.id !== lastId) || soon[0]; return { kind: 'ask', person: x.person, skill: x.skill }; }
    return { kind: 'done', fresh: fresh.length };
  }

  // Mixes units: takes the next person, in list order, from the unit with the smallest share started.
  function chooseNew(fresh, progress, people) {
    const total = {}, begun = {};
    people.forEach(p => { total[p.unit] = (total[p.unit] || 0) + 1; if (progress[p.id]) begun[p.unit] = (begun[p.unit] || 0) + 1; });
    const share = u => (begun[u] || 0) / total[u];
    return fresh.reduce((a, b) => share(b.unit) < share(a.unit) ? b : a);
  }

  const shuffle = (a, rnd) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  // Wrong answers worth choosing between: people you have mixed up before, then similar people.
  function others(person, people, rec, n, ok, rnd) {
    const mix = rec && rec.mix || {};
    const list = shuffle(people.filter(p => p.id !== person.id && ok(p)), rnd);
    const rank = p => (mix[p.id] ? 100 + mix[p.id] : 0) + (p.type === person.type ? 10 : 0) + (p.unit === person.unit ? 4 : 0);
    return list.sort((a, b) => rank(b) - rank(a)).slice(0, n);
  }
  function pickPhoto(person, rec) {
    const seen = rec && rec.seen || {};
    return photosOf(person).reduce((a, b) => (seen[b.p] || 0) < (seen[a.p] || 0) ? b : a);
  }

  // Builds the question itself. Gets harder with practice: choosing, then remembering, then situations and unfamiliar photos.
  function question({ person, skill, people, rec, settings, rnd = Math.random }) {
    const c = rec[skill], lv = level(c), q = { person, skill, level: lv };
    const mixed = Object.keys(rec.mix || {}).length > 0;
    const known = p => !!p.name;
    if (skill === 'face') {
      q.photo = pickPhoto(person, rec);
      q.unseen = !(rec.seen || {})[q.photo.p];
      const faces = others(person, people, rec, 3, p => photosOf(p).length > 0, rnd);
      if (settings.lookAlikes && faces.length >= 1 && lv < 2 && rnd() < (mixed ? 0.6 : 0.3)) {
        return { ...q, mode: 'pickFace', options: shuffle([{ id: person.id, photo: q.photo }, ...faces.map(p => ({ id: p.id, photo: photosOf(p)[Math.floor(rnd() * photosOf(p).length)] }))], rnd) };
      }
      const names = others(person, people, rec, 3, known, rnd);
      if (settings.choices && lv === 0 && names.length) return { ...q, mode: 'pickName', options: shuffle([person, ...names], rnd).map(p => ({ id: p.id, text: p.name })) };
      return { ...q, mode: 'recallFace' };
    }
    const whos = others(person, people, rec, 3, p => p.who && p.who !== person.who, rnd);
    if (settings.choices && lv === 0 && person.who && whos.length) return { ...q, mode: 'pickWho', options: shuffle([person, ...whos], rnd).map(p => ({ id: p.id, text: p.who })) };
    const modes = [];
    if (person.hint) modes.push('hint', 'hint');
    if (person.who || person.know) modes.push('place');
    if (lv === 2 && person.say) modes.push('say');
    const mode = modes[Math.floor(rnd() * modes.length)] || 'place';
    if (mode === 'hint' && settings.choices && lv < 2) return { ...q, mode: 'pickHint', options: shuffle([person, ...others(person, people, rec, 3, known, rnd)], rnd).map(p => ({ id: p.id, text: p.name })) };
    return { ...q, mode };
  }

  // One bonus fact at a time, once the basics are in place.
  function bonus(person, rec, settings) {
    const list = (person.bonus || '').split('\n').map(s => s.trim()).filter(Boolean);
    if (!settings.trivia || !list.length || !rec || !(rec.fact.st === 2 && rec.fact.s >= 3)) return '';
    return list[rec.fact.reps % list.length];
  }

  function totals(people, progress) {
    const t = { people: people.length, started: 0, face: 0, fact: 0, faceOf: 0, factOf: 0 };
    for (const p of people) { const r = progress[p.id]; if (!r) continue; t.started++; for (const k of SKILLS) if (canAsk(p, k)) { t[k + 'Of']++; if (solid(r[k])) t[k]++; } }
    return t;
  }
  const trickiest = (people, progress, n = 6) => people.filter(p => progress[p.id]).map(p => ({ p, n: progress[p.id].face.lapses + progress[p.id].fact.lapses + Object.values(progress[p.id].mix || {}).reduce((a, b) => a + b, 0) })).filter(x => x.n > 0).sort((a, b) => b.n - a.n).slice(0, n);

  const Core = { DEFAULTS, AGAIN, HARD, GOOD, EASY, SKILLS, DAY, MIN, photosOf, badOf, canAsk, dayKey, streak, newRecord, grade, level, solid, next, question, bonus, totals, trickiest, others, engine, unpack };
  root.Core = Core;
  if (typeof module !== 'undefined') module.exports = Core;
})(typeof self !== 'undefined' ? self : globalThis);
