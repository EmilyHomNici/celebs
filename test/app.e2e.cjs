// Runs the real app at phone size, against the real sheet script (on a stand-in for Google) and a stand-in for Wikipedia.
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), A = require('node:assert/strict'), fake = require('./fake-google.cjs');
const web = path.join(__dirname, '../docs'), shots = process.argv[2], types = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', webmanifest: 'application/manifest+json' };
const seed = JSON.parse(fs.readFileSync(path.join(__dirname, '../content/seed.json')));
seed.forEach(s => { s.wiki ||= s.name; if (s.name === 'Dolly Parton' || s.photos.list.length < 4) delete s.photos.more, s.photos.list = [1990, 2000, 2010, 2020].map(y => ({ u: `https://thumb.wikimedia.org/x/${s.id}-${y}.jpg`, p: `File:${s.name} ${y}.jpg`, y, a: 'A Person', l: 'CC BY 4.0' })); });
const png = fs.readFileSync(path.join(web, 'icons/icon-192.png')), U = 'https://script.google.com/macros/s/TESTID/exec';
const pages = { 'Chappell Roan': ['American singer (born 1998)', 'Q1'], 'Jordan Peele': ['American filmmaker (born 1979)', 'Q2'], 'Chris Evans (actor)': ['American actor (born 1981)', 'Q3'], 'Chris Evans (presenter)': ['English broadcaster and TV host (born 1966)', 'Q4'] };
const page = t => ({ title: t, description: pages[t][0], pageprops: { wikibase_item: pages[t][1] }, pageimage: t.replace(/ /g, '_') + '.jpg' });
const img = t => ({ title: 'File:' + t, imagerepository: 'shared', imageinfo: [{ thumburl: 'https://thumb.wikimedia.org/x/' + encodeURIComponent(t) + '?utm_source=x', mime: 'image/jpeg', width: 800, height: 900, extmetadata: { LicenseShortName: { value: 'CC BY 4.0' }, Artist: { value: 'A Person' }, DateTimeOriginal: { value: (t.match(/\d{4}/) || ['2020'])[0] } } }] });
function wiki(u) { const q = u.searchParams;
  if (q.get('generator') === 'search' && u.hostname.startsWith('en')) return { query: { pages: !/Chris/.test(q.get('gsrsearch')) ? [] : ['Chris Evans (actor)', 'Chris Evans (presenter)'].map((t, i) => ({ ...page(t), index: i })) } };
  if (q.get('generator') === 'search') { const w = q.get('gsrsearch'), t = Object.keys(pages).find(k => w.includes('=' + pages[k][1] + ' ') || w.includes('"' + k.replace(/ \(.*/, '') + '"')); return { query: { pages: [2015, 2019, 2024].map((y, i) => ({ ...img(`${t.replace(/ \(.*/, '')} ${y}.jpg`), index: i })) } }; }
  const t = q.get('titles'); if (t.startsWith('File:')) return { query: { pages: [img(t.slice(5))] } };
  if (q.get('prop') === 'extracts') return { query: { pages: [{ extract: `${t} is a very famous person who was born somewhere. She is best known for a hit song that everybody sings. She is regarded as one of the most interesting stars. She also likes long walks in the park.` }] } };
  if (t === 'Chris Evans') return { query: { pages: [{ title: t, description: 'Topics referred to by the same term', pageprops: { disambiguation: '' } }] } };
  return { query: { pages: [pages[t] ? page(t) : { title: t, missing: true }] } }; }
(async () => {
  const g = fake(seed); g.ctx.setUp(); const key = g.props.KEY, sheet = g.book.getSheetByName('People');
  const srv = http.createServer((q, r) => { let f = decodeURIComponent(q.url.split('?')[0]).replace(/^\/app/, ''); if (f === '/' || !f) f = '/index.html'; f = path.join(web, f); fs.existsSync(f) ? (r.setHeader('content-type', types[f.split('.').pop()] || 'text/plain'), r.end(fs.readFileSync(f))) : (r.statusCode = 404, r.end()); }).listen(0);
  const base = `http://localhost:${srv.address().port}/app/`, b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  let down = false, imgs = 0; const cors = { 'access-control-allow-origin': '*' }, bad = [];
  await ctx.route(/wikipedia\.org|commons\.wikimedia/, r => down ? r.abort() : r.fulfill({ json: wiki(new URL(r.request().url())), headers: cors }));
  await ctx.route(/(upload|thumb)\.wikimedia/, r => { if (down) return r.abort(); imgs++; r.fulfill({ body: png, contentType: 'image/png', headers: cors }); });
  await ctx.route(/script\.google/, r => down ? r.abort() : r.fulfill({ json: g.post(r.request().postData()), headers: cors }));
  await ctx.grantPermissions(['notifications']); await ctx.addInitScript(() => { let cur = null, n = 0; PushManager.prototype.getSubscription = async () => cur; PushManager.prototype.subscribe = async () => (cur = { endpoint: 'https://fcm.googleapis.com/fcm/send/test' + ++n, unsubscribe: async () => { cur = null; return true; } }); });
  const p = await ctx.newPage(); p.setDefaultTimeout(6000); p.on('pageerror', e => bad.push('ERROR ' + e.message)); p.on('console', m => { if (/Content Security|TypeError/.test(m.text())) bad.push(m.text()); });
  const tap = n => p.getByRole('button', { name: n, exact: true }).click(), text = () => p.locator('main').innerText(), shot = async n => shots && p.screenshot({ path: path.join(shots, n + '.png') }), ok = m => console.log('ok  ', m);
  const until = async (f, what) => { for (let i = 0; i < 80; i++) { if (await f()) return; await p.waitForTimeout(100); } throw new Error('never happened: ' + what); };

  await p.goto(base); A.match(await text(), /Connect your list/);
  await p.getByPlaceholder('Paste your private link').fill('https://x.y/#connect=junk'); await tap('Connect'); A.match(await p.locator('#toast').innerText(), /doesn’t look like/);
  await p.goto(base + '#connect=' + Buffer.from(JSON.stringify({ u: U, k: key })).toString('base64url'));
  await p.getByRole('button', { name: 'Start' }).waitFor(); A.equal(new URL(p.url()).hash, ''); A.match(await text(), /99 people left/); ok('private link connects, and the key is wiped from the address bar'); await shot('1-home');

  await tap('Start'); await shot('2-meet'); const modes = {}; let answers = 0, wrong = 0, shotModes = new Set();
  for (let i = 0; i < 70; i++) {
    const t = await text(); if (/today’s practice|All caught up/.test(t)) break;
    if (await p.getByRole('button', { name: 'Got it, quiz me' }).count()) { await tap('Got it, quiz me'); continue; }
    const ask = await p.locator('.ask').innerText(), kind = /^Which one/.test(ask) ? 'faces' : /^Who is this/.test(ask) ? 'who is this' : /^Someone mentions/.test(ask) ? 'mentions' : 'other'; modes[kind] = (modes[kind] || 0) + 1;
    if (!shotModes.has(kind)) { shotModes.add(kind); await shot('3-ask-' + kind.replace(/ /g, '-')); }
    const o = p.locator('.opts button'); if (await o.count()) await o.nth(i % await o.count()).click(); else await tap('Show answer');
    if (answers === 1) await shot('4-answer');
    answers++; if (await p.getByRole('button', { name: 'Continue' }).count()) { wrong++; await tap('Continue'); } else await p.locator('.rate .p').click();
  }
  A.ok(answers > 10); ok(`answered ${answers} questions (${wrong} wrong): ${JSON.stringify(modes)}`);
  if (await p.getByRole('button', { name: 'Stop' }).count()) await tap('Stop'); await shot('5-finish'); await tap('Done');
  await until(() => (g.book.getSheetByName('Progress') || { d: [] }).d.length >= 6, 'progress backed up'); ok('progress is backed up to the sheet');

  const topUp = sheet.d.find(r => r[0] === 'Bob Ross'); topUp[14] = 'Chappell Roan'; topUp[15] = JSON.stringify({ list: [], bad: [], more: 1 });
  sheet.d.push(['Jordan Peele']); const r1 = sheet.d.findIndex(r => r[0] === 'Dolly Parton'); sheet.d[r1][2] = 'Edited in the sheet'; await p.reload();
  await until(() => sheet.d.at(-1)[3] === 'American filmmaker' && /2024/.test(sheet.d.at(-1)[15] || ''), 'hand-typed name filled in'); A.equal(JSON.parse(sheet.d.at(-1)[15]).list.length, 4); await until(() => JSON.parse(topUp[15]).list.length >= 3 && !JSON.parse(topUp[15]).more, 'photos topped up'); ok('a name typed in the sheet gets facts and photos by itself');
  await tap('People'); await p.getByPlaceholder('Search names').fill('dolly'); await p.getByRole('button', { name: /Dolly Parton/ }).click(); A.match(await text(), /Edited in the sheet/); ok('sheet edits show up'); await shot('6-person');
  const before = JSON.parse(sheet.d[r1][15]).list.length; if (before) { await p.getByRole('button', { name: 'Wrong photo' }).first().click(); await until(() => JSON.parse(sheet.d[r1][15]).bad.length === 1, 'wrong photo saved'); A.equal(JSON.parse(sheet.d[r1][15]).list.length, before - 1); ok('“Wrong photo” removes it for good'); }
  await p.getByRole('button', { name: /See this photo of Dolly/ }).first().click(); await p.locator('dialog.zoom img').waitFor(); await p.waitForTimeout(300); await shot('9-zoom'); const c1 = await p.locator('dialog p').innerText(); A.match(c1, /1 of \d/); await p.getByRole('button', { name: 'Next photo' }).click(); A.match(await p.locator('dialog p').innerText(), /2 of/); await p.getByRole('button', { name: 'Close' }).click(); await until(async () => await p.locator('dialog').count() === 0, 'photo closes'); ok('photos open larger and can be flipped through');
  await tap('Me'); A.match(await text(), /update the script/); g.ctx.allowReminders(); await tap('Sync now'); g.code(410); await p.getByRole('button', { name: 'Turn on', exact: true }).click(); await until(() => g.sent.length === 2, 'retried'); g.code(201); await p.getByRole('button', { name: 'Turn off', exact: true }).waitFor(); A.equal(g.sent.length, 3); A.equal(new Set(g.sent.map(x => x.u)).size, 3); A.equal(JSON.parse(g.props.REMIND).endpoint, g.sent[2].u); A.equal(JSON.parse(g.props.REMIND).hour, 19); await shot('10-remind');
  await p.getByLabel('Around').selectOption('8'); await until(() => JSON.parse(g.props.REMIND).hour === 8, 'new time saved'); const sw = ctx.serviceWorkers()[0]; const note = await sw.evaluate(async () => { let got; self.registration.showNotification = async (title, o) => { got = { title, ...o }; }; const waits = [], e = new PushEvent('push'); e.waitUntil = x => waits.push(x); self.dispatchEvent(e); await Promise.all(waits); return got; }); A.match(note.body, /five minutes/);
  await tap('Turn off'); await until(() => !g.props.REMIND, 'turned off'); ok('reminder turns on, changes time, answers a push and turns off');
  await tap('People'); await p.getByRole('button', { name: /Dolly Parton/ }).click();
  await tap('Edit'); await p.getByLabel('Easy thing to say').fill('Working 9 to 5!'); await tap('Save'); await until(() => sheet.d[r1][6] === 'Working 9 to 5!', 'edit saved'); ok('phone edits reach the sheet');

  await tap('Add'); await p.getByLabel('Names').fill('Chappell Roan, Chris Evans\nDolly parton, Zzyzx Nobody'); await tap('Save');
  await p.getByRole('button', { name: /Chris Evans \(actor\)/ }).waitFor(); await until(async () => /Not found on Wikipedia/.test(await text()) && /American singer/.test(await text()), 'lookups finish'); await shot('7-add');
  await p.getByRole('button', { name: /Chris Evans \(actor\)/ }).click(); await until(() => sheet.d.some(r => r[0] === 'Chris Evans' && r[14] === 'Chris Evans (actor)' && r[15]), 'choice saved'); A.equal(sheet.d.filter(r => /^dolly parton$/i.test(r[0])).length, 1); ok('quick add: several names, “which one?”, not found, and no duplicates');

  await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(400); down = true; await ctx.setOffline(true); await p.reload(); await p.getByRole('button', { name: /Start|Practice more/ }).waitFor();
  await tap('Add'); await p.getByLabel('Names').fill('Offline Person'); await tap('Save'); await tap('Study'); await p.getByRole('button', { name: /Start|Practice more/ }).click(); await p.waitForTimeout(500); A.ok(await p.locator('.card .ask, .card h2').count(), 'shows a card offline: ' + await text()); ok('opens and works offline');
  down = false; await ctx.setOffline(false); await until(() => sheet.d.some(r => r[0] === 'Offline Person'), 'offline add delivered'); ok('offline additions sync when back online');

  const p2ctx = await b.newContext(); await p2ctx.route(/script\.google/, r => r.fulfill({ json: g.post(r.request().postData()), headers: cors })); await p2ctx.route(/wikipedia|wikimedia/, r => r.abort()); const p2 = await p2ctx.newPage(); p2.setDefaultTimeout(6000); p2.on('pageerror', e => bad.push('P2 ' + e.message)); await p2.goto(base + '#connect=' + Buffer.from(JSON.stringify({ u: U, k: key })).toString('base64url')); await p2.getByRole('button', { name: 'Me', exact: true }).click().catch(async e => { throw new Error('p2 shows: ' + await p2.locator('body').innerText() + bad.join()); }); await p2.getByText(/met [1-9]\d* of/).waitFor(); ok('a new phone restores progress');
  g.props.KEY = 'x'.repeat(40); await p.reload(); await p.getByText(/link no longer works/).waitFor(); ok('a replaced link is refused, with a clear message');
  await tap('Me'); await shot('8-me'); A.doesNotMatch(await text(), /object|undefined|null/); A.match(await text(), /Faces\s+\d+ of 5 solid/); A.ok(imgs > 10, 'photos were loaded: ' + imgs); A.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false); A.deepEqual(bad, []); ok('no errors, nothing wider than the screen');
  await b.close(); srv.close(); process.exit(0);
})().catch(e => { console.error('FAILED', e.message, (e.stack || '').split('\n').find(l => l.includes('e2e.cjs:'))); process.exit(1); });
