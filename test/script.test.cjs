const test = require('node:test'), A = require('node:assert/strict'), fake = require('./fake-google.cjs');
const seed = Array.from({ length: 99 }, (_, i) => ({ id: 's' + i, name: 'Name ' + i, unit: 'U', who: 'w', photos: { list: [], bad: [] } }));
const start = () => { const g = fake(seed); g.ctx.setUp(); const key = g.props.KEY; return { ...g, sync: b => g.post({ key, action: 'sync', ...b }), people: g.book.getSheetByName('People') }; };
const row = (g, name) => g.people.d.find(r => r[0] === name);
test('setup builds the list once and removes the blank tab', () => { const g = start(); A.equal(g.people.getLastRow(), 100); g.ctx.setUp(); A.equal(g.people.getLastRow(), 100); A.equal(g.book.getSheetByName('Sheet1'), null); A.deepEqual(g.people.hidden, [13, 4]); });
test('the wrong key, a missing key or junk gets nothing', () => { const g = start(); for (const k of ['x', undefined, null, {}, 0]) A.deepEqual(g.post({ key: k, action: 'sync' }), { error: 'key' }); A.ok(g.post('junk').error); A.ok(!JSON.stringify(g.post('junk')).includes(g.props.KEY)); });
test('typing only a name in the sheet gets a lasting ID; renaming and sorting keep it', () => {
  const g = start(); g.people.d.push(['Typed By Hand']); const id = g.sync({}).people.at(-1).id; A.ok(id);
  row(g, 'Typed By Hand')[0] = 'Renamed'; const body = g.people.d.splice(1).reverse(); g.people.d.push(...body);
  A.equal(g.sync({}).people.find(p => p.name === 'Renamed').id, id); A.equal(g.sync({}).people.find(p => p.name === 'Name 5').id, 's5');
});
test('a copied row gets its own ID, blank rows are ignored', () => { const g = start(); g.people.d.push([...row(g, 'Name 1')]); g.people.d.push([]); g.people.d.push(['After gap']); const r = g.sync({}).people; A.equal(r.length, 101); A.equal(new Set(r.map(p => p.id)).size, 101); });
test('adding twice makes one row; many adds make room', () => { const g = start(), add = [{ id: 'a1', name: 'New' }]; g.sync({ add }); A.equal(g.sync({ add }).people.length, 100); g.sync({ add: [{ id: 'zz', name: 'nEw' }] }); A.equal(g.sync({}).people.length, 100); A.equal(g.sync({ add: Array.from({ length: 300 }, (_, i) => ({ id: 'm' + i, name: 'M' + i })) }).people.length, 400); });
test('automatic info never overwrites typing; phone edits do', () => { const g = start(); g.sync({ patch: [{ id: 's1', fill: { who: 'auto', know: 'auto' } }, { id: 's2', set: { who: 'mine' } }, { id: 'nope', set: { who: 'x' } }] }); A.equal(row(g, 'Name 1')[3], 'w'); A.equal(row(g, 'Name 1')[4], 'auto'); A.equal(row(g, 'Name 2')[3], 'mine'); });
test('phone cannot change IDs, blank a name or plant a formula', () => { const g = start(); g.sync({ patch: [{ id: 's1', set: { id: 'hack', name: ' ', cue: '=IMPORTXML("x")', bogus: 1 } }] }); const r = row(g, 'Name 1'); A.equal(r[12], 's1'); A.equal(r[2], 'IMPORTXML("x")'); });
test('columns can be moved and extra ones added', () => { const g = start(); g.people.d.forEach((r, i) => r.unshift(i ? 'my note' : 'Notes')); const r = g.sync({ add: [{ id: 'q', name: 'Q', who: 'W' }] }); A.equal(r.people[0].name, 'Name 0'); A.equal(r.people.at(-1).who, 'W'); g.people.d[0][1] = 'Oops'; A.match(g.sync({}).error, /"Name" heading is missing/); });
test('progress keeps the newest version', () => { const g = start(); g.sync({ progress: { s1: { at: 5, v: 'a' } } }); g.sync({ progress: { s1: { at: 3, v: 'old' }, s2: { at: 1 } } }); const p = g.sync({ wantProgress: true }).progress; A.equal(p.s1.v, 'a'); A.ok(p.s2); });
test('the phone link carries the address and key', () => { const g = start(); g.answer('https://evil.example/'); g.ctx.connectPhone(); A.match(g.dialogs.at(-1), /does not look right/); g.answer('https://me.github.io/whos-that'); g.answer('https://example.com'); g.ctx.connectPhone(); A.match(g.dialogs.at(-1), /does not look right/); A.equal(g.props.APP, 'https://me.github.io/whos-that/'); const u = 'https://script.google.com/macros/s/AKfy-c_b/exec'; g.answer(u); g.ctx.connectPhone(); const c = JSON.parse(Buffer.from(g.dialogs.at(-1).match(/#connect=([\w-]+)/)[1], 'base64url')); A.deepEqual(c, { u, k: g.props.KEY }); const old = g.props.KEY; g.ctx.newKey(); A.equal(g.post({ key: old, action: 'sync' }).error, 'key'); });
test('AI is off without a key', () => { const g = start(); A.equal(g.post({ key: g.props.KEY, action: 'write', name: 'x' }).error, 'off'); A.equal(g.sync({}).ai, false); });

test('reminders: signed correctly, sent once, only when there was no practice', () => {
  const g = start(), E = 'https://fcm.googleapis.com/fcm/send/abc', tz = 'America/New_York', ask = b => g.post({ key: g.props.KEY, action: 'remind', tz, ...b });
  A.equal(g.sync({}).push, ''); g.ctx.allowReminders(); g.ctx.allowReminders(); A.equal(g.triggers.length, 1); const pub = g.sync({}).push; A.equal(Buffer.from(pub, 'base64url').length, 65);
  A.ok(ask({ endpoint: 'https://evil.example/x', hour: 9 }).error); A.equal(g.sent.length, 0);
  const now = Number(g.ctx.Utilities.formatDate(new Date(), tz, 'H')); A.deepEqual(ask({ endpoint: E, hour: 9, test: true }), { ok: true });
  const [, t, k] = g.sent[0].headers.Authorization.match(/^vapid t=(.+), k=(.+)$/), [h, b, s] = t.split('.'), raw = Buffer.from(k, 'base64url'); A.equal(k, pub);
  const key = require('crypto').createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') } });
  A.ok(require('crypto').verify('sha256', Buffer.from(h + '.' + b), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')), 'signature'); A.equal(JSON.parse(Buffer.from(b, 'base64url')).aud, 'https://fcm.googleapis.com');
  const set = hour => { g.props.REMIND = JSON.stringify({ endpoint: E, hour, tz }); g.sent.length = 0; };
  set(now + 1); g.ctx.checkReminder(); A.equal(g.sent.length, 0, 'too early'); set(now); g.ctx.checkReminder(); g.ctx.checkReminder(); A.equal(g.sent.length, 1, 'once');
  delete g.props.REMINDED; const day = g.ctx.Utilities.formatDate(new Date(Date.now() - 3 * 36e5), tz, 'd'); g.sync({ progress: { _me: { at: 9, days: [day] } } }); set(now); g.ctx.checkReminder(); A.equal(g.sent.length, 0, 'already practiced');
  g.sync({ progress: { _me: { at: 10, days: [] } } }); g.code(410); g.ctx.checkReminder(); A.equal(g.props.REMIND, undefined); ask({ endpoint: null }); A.equal(g.props.REMIND, undefined);
});
