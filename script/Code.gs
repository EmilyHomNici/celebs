/**
 * "Who's that?" - connects your Google Sheet to the app on your phone.
 * Everything stays in your own Google account.
 *
 * @OnlyCurrentDoc  (asks for access to this one spreadsheet, not all of them)
 */
var APP_URL = ''; // Asked for once, the first time you choose "Connect my phone".

// Visible columns first. The last four are hidden and looked after by the app.
var COLS = [
  ['name', 'Name', 170], ['unit', 'Unit', 130], ['cue', 'Memory cue', 200], ['who', 'Who they are', 260],
  ['know', 'Know this', 260], ['why', 'Why people bring them up', 300], ['say', 'Easy thing to say', 260],
  ['connect', 'Connected to', 260], ['hint', 'Someone says or does...', 260], ['bonus', 'Bonus facts (one per line)', 320],
  ['clip', 'Clip to start with', 160], ['by', 'Written by', 150],
  ['id', 'ID (do not edit)', 100], ['type', 'Type', 60], ['wiki', 'Wikipedia page', 120], ['photos', 'Photos', 100]
];
var FIRST_HIDDEN = 13;
var MAX_TEXT = 2000;

function onOpen() {
  SpreadsheetApp.getUi().createMenu("Who's that?")
    .addItem('1. Set up this sheet', 'setUp')
    .addItem('2. Connect my phone', 'connectPhone')
    .addItem('3. Allow daily reminders', 'allowReminders')
    .addSeparator()
    .addItem('Replace the phone link (locks out old links)', 'newKey')
    .addItem('AI snippets: turn on or off (Gemini)', 'geminiSwitch')
    .addToUi();
}

/* ---------- Setup ---------- */

function setUp() {
  var ss = SpreadsheetApp.getActive(), people = ss.getSheetByName('People');
  if (!people) {
    people = ss.insertSheet('People', 0);
    people.getRange(1, 1, people.getMaxRows(), COLS.length).setNumberFormat('@');
    people.getRange(1, 1, 1, COLS.length).setValues([COLS.map(function (c) { return c[1]; })])
      .setFontWeight('bold').setBackground('#5b36d6').setFontColor('#ffffff');
    people.setFrozenRows(1);
    people.setFrozenColumns(1);
    COLS.forEach(function (c, i) { people.setColumnWidth(i + 1, c[2]); });
    var seed = typeof SEED === 'undefined' ? [] : SEED;
    if (seed.length) room_(people, seed.length + 1);
    if (seed.length) people.getRange(2, 1, seed.length, COLS.length).setValues(seed.map(toRow_)).setWrap(true).setVerticalAlignment('top');
    people.getRange(1, FIRST_HIDDEN, 1, COLS.length - FIRST_HIDDEN + 1).setNote('The app looks after this column. Please leave it alone.');
    people.hideColumns(FIRST_HIDDEN, COLS.length - FIRST_HIDDEN + 1);
  }
  progressSheet_();
  key_();
  ['Sheet1'].forEach(function (n) {
    var s = ss.getSheetByName(n);
    if (s && s.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(s);
  });
  ss.setActiveSheet(people);
  SpreadsheetApp.getUi().alert('Your list is ready, with ' + Math.max(0, people.getLastRow() - 1) + ' people.\n\nNext: Deploy > New deployment, as described in the guide.');
}

function progressSheet_() {
  var ss = SpreadsheetApp.getActive(), s = ss.getSheetByName('Progress');
  if (!s) {
    s = ss.insertSheet('Progress');
    s.getRange(1, 1, s.getMaxRows(), 3).setNumberFormat('@');
    s.getRange(1, 1, 1, 3).setValues([['ID', 'Progress backup (please leave alone)', 'Saved']]);
    s.hideSheet();
  }
  return s;
}

function key_() {
  var p = PropertiesService.getScriptProperties(), k = p.getProperty('KEY');
  if (!k) { k = makeKey_(); p.setProperty('KEY', k); }
  return k;
}
function makeKey_() { return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); }

function newKey() {
  var ui = SpreadsheetApp.getUi();
  if (ui.alert('Replace the phone link?', 'Phones connected with the old link will stop syncing until you connect them again. Your progress is safe.', ui.ButtonSet.OK_CANCEL) !== ui.Button.OK) return;
  PropertiesService.getScriptProperties().setProperty('KEY', makeKey_());
  connectPhone();
}

function connectPhone() {
  var ui = SpreadsheetApp.getUi(), props = PropertiesService.getScriptProperties(), url = props.getProperty('URL'), app = APP_URL || props.getProperty('APP');
  if (!app) {
    var where = ui.prompt('Connect my phone (1 of 2)', 'Paste the address of your app. It looks like https://your-name.github.io/celebs/', ui.ButtonSet.OK_CANCEL);
    if (where.getSelectedButton() !== ui.Button.OK) return;
    app = where.getResponseText().trim().replace(/\/?$/, '/');
    if (!/^https:\/\/[\w-]+\.github\.io\/([\w.-]+\/)?$/.test(app)) { ui.alert('That does not look right. The address should look like https://your-name.github.io/celebs/'); return; }
    props.setProperty('APP', app);
  }
  var ask = ui.prompt('Connect my phone', 'Paste the "Web app URL" from Deploy > Manage deployments. It ends in /exec.' + (url ? '\n\nLeave this empty to keep using the saved one.' : ''), ui.ButtonSet.OK_CANCEL);
  if (ask.getSelectedButton() !== ui.Button.OK) return;
  var typed = ask.getResponseText().trim();
  if (typed) url = typed;
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url || '')) {
    ui.alert('That does not look right. The address should start with https://script.google.com/macros/s/ and end with /exec.');
    return;
  }
  props.setProperty('URL', url);
  var link = app + '#connect=' + Utilities.base64EncodeWebSafe(JSON.stringify({ u: url, k: key_() })).replace(/=+$/, '');
  var html = '<style>body{font:15px sans-serif;text-align:center}svg{width:260px;height:260px}textarea{width:95%;height:60px}</style>' +
    '<p>Point your phone camera at this code, then open the link in <b>Chrome</b>.</p><div id="q">Loading the code...</div>' +
    '<p>Keep this private: anyone with it can open your list.</p>' +
    '<script src="' + app + 'lib/qrcode.js"></script><script>' +
    'var link=' + JSON.stringify(link) + ';try{var q=qrcode(0,"M");q.addData(link);q.make();document.getElementById("q").innerHTML=q.createSvgTag({scalable:true,margin:16})}' +
    'catch(e){document.getElementById("q").innerHTML="<p>The code could not load. Copy this link to your phone instead:</p><textarea readonly></textarea>";document.querySelector("textarea").value=link}</script>';
  ui.showModalDialog(HtmlService.createHtmlOutput(html).setWidth(420).setHeight(440), 'Connect my phone');
}

/* ---------- Talking to the app ---------- */

function doGet() { return ContentService.createTextOutput("Who's that? is running. Open the app on your phone."); }

function doPost(e) {
  var out;
  try {
    var req = JSON.parse(e.postData.contents);
    if (typeof req.key !== 'string' || req.key !== key_()) out = { error: 'key' };
    else if (req.action === 'sync') out = sync_(req);
    else if (req.action === 'remind') out = remind_(req);
    else if (req.action === 'write') out = writeSnippets_(req);
    else out = { error: 'unknown' };
  } catch (err) {
    out = { error: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function clean_(v) {
  if (v && typeof v === 'object') v = JSON.stringify(v);
  // A leading "=" would be treated as a formula.
  return String(v === undefined || v === null ? '' : v).replace(/^[=\s]+/, '');
}
function toRow_(p) { return COLS.map(function (c) { return clean_(p[c[0]]); }); }

/** Finds each column by its heading, so moving columns around in the sheet is fine. */
function columns_(sheet) {
  var heads = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0].map(function (h) { return h.trim().toLowerCase(); });
  var at = {};
  COLS.forEach(function (c) {
    at[c[0]] = heads.indexOf(c[1].toLowerCase());
    if (at[c[0]] < 0) throw new Error('The "' + c[1] + '" heading is missing from the People tab. Please put it back.');
  });
  return at;
}

function sync_(req) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var sheet = SpreadsheetApp.getActive().getSheetByName('People');
    if (!sheet) throw new Error('The People tab is missing. Run "Set up this sheet" from the menu.');
    var at = columns_(sheet), width = sheet.getLastColumn(), rows = [];
    var n = sheet.getLastRow() - 1;
    if (n > 0) rows = sheet.getRange(2, 1, n, width).getDisplayValues();

    // Give every named row its own lasting ID. A copied row gets a new one.
    var byId = {}, byName = {};
    rows.forEach(function (r, i) {
      var name = r[at.name].trim();
      if (!name) return;
      var id = r[at.id].trim();
      if (!id || byId[id] !== undefined) {
        id = Utilities.getUuid().slice(0, 13);
        put_(sheet, i, at.id, id); r[at.id] = id;
      }
      byId[id] = i;
      if (byName[name.toLowerCase()] === undefined) byName[name.toLowerCase()] = i;
    });

    // People added on the phone. Safe to repeat: known IDs and names are skipped.
    var add = [];
    (req.add || []).forEach(function (p) {
      var name = clean_(p.name).trim();
      if (!name || !p.id || byId[p.id] !== undefined || byName[name.toLowerCase()] !== undefined) return;
      var r = []; for (var c = 0; c < width; c++) r.push('');
      COLS.forEach(function (c) { r[at[c[0]]] = limit_(c[0], p[c[0]]); });
      byId[p.id] = rows.length + add.length; byName[name.toLowerCase()] = byId[p.id];
      add.push(r);
    });
    if (add.length) {
      room_(sheet, rows.length + add.length + 1);
      sheet.getRange(rows.length + 2, 1, add.length, width).setNumberFormat('@').setValues(add).setWrap(true).setVerticalAlignment('top');
      rows = rows.concat(add);
    }

    // "set" is an edit made on the phone. "fill" only goes into empty cells, so it never overwrites what you typed.
    (req.patch || []).forEach(function (p) {
      var i = byId[p.id];
      if (i === undefined) return;
      [['set', true], ['fill', false]].forEach(function (kind) {
        var vals = p[kind[0]] || {};
        Object.keys(vals).forEach(function (k) {
          if (at[k] === undefined || k === 'id' || (k === 'name' && !clean_(vals[k]).trim())) return;
          if (!kind[1] && rows[i][at[k]].trim()) return;
          var v = limit_(k, vals[k]);
          if (rows[i][at[k]] === v) return;
          put_(sheet, i, at[k], v); rows[i][at[k]] = v;
        });
      });
    });

    var progress = saveProgress_(req.progress || {}, !!req.wantProgress);
    var people = rows.filter(function (r) { return r[at.name].trim(); }).map(function (r) {
      var o = {};
      COLS.forEach(function (c) { var v = r[at[c[0]]].trim(); if (v) o[c[0]] = v; });
      return o;
    });
    return { ok: true, people: people, progress: progress, push: PropertiesService.getScriptProperties().getProperty('PUSH_PUBLIC') || '', ai: !!PropertiesService.getScriptProperties().getProperty('GEMINI_KEY') };
  } finally {
    lock.releaseLock();
  }
}

function room_(sheet, need) { var have = sheet.getMaxRows(); if (need > have) sheet.insertRowsAfter(have, need - have + 50); }
function put_(sheet, i, col, v) { sheet.getRange(i + 2, col + 1).setNumberFormat('@').setValue(v); }
function limit_(k, v) { v = clean_(v); return k === 'photos' ? (v.length > 45000 ? '' : v) : v.slice(0, MAX_TEXT); }

/** Keeps the newest version of each record, going by the time it was changed. */
function saveProgress_(changes, want) {
  var s = progressSheet_(), n = s.getLastRow() - 1, ids = Object.keys(changes);
  if (!ids.length && !want) return null;
  var rows = n > 0 ? s.getRange(2, 1, n, 3).getDisplayValues() : [], at = {}, dirty = false;
  rows.forEach(function (r, i) { at[r[0]] = i; });
  ids.forEach(function (id) {
    var v = changes[id], text = JSON.stringify(v), stamp = Number(v && v.at) || 0;
    if (text.length > 45000) return;
    var row = [clean_(id), text, String(stamp)];
    if (at[id] === undefined) { at[id] = rows.length; rows.push(row); dirty = true; }
    else if (stamp >= Number(rows[at[id]][2])) { rows[at[id]] = row; dirty = true; }
  });
  if (dirty) room_(s, rows.length + 1);
  if (dirty) s.getRange(2, 1, rows.length, 3).setNumberFormat('@').setValues(rows);
  if (!want) return null;
  var out = {};
  rows.forEach(function (r) { try { out[r[0]] = JSON.parse(r[1]); } catch (e) {} });
  return out;
}

/* ---------- Daily reminders ---------- */

/** Run once from the menu. Creates this list's own signing key and an hourly check. */
function allowReminders() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('PUSH_PRIVATE')) {
    var d = random_(), q = times_(d, G_);
    props.setProperties({ PUSH_PRIVATE: hex_(d), PUSH_PUBLIC: b64_([4].concat(bytes_(hex_(q[0])), bytes_(hex_(q[1])))) });
  }
  if (!ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'checkReminder'; })) {
    ScriptApp.newTrigger('checkReminder').timeBased().everyHours(1).create();
  }
  SpreadsheetApp.getUi().alert('Reminders are allowed.\n\nNext: update the deployment as described in the steps, then open the app on your phone and go to Me > Daily reminder.');
}

function remind_(req) {
  var props = PropertiesService.getScriptProperties();
  if (!req.endpoint) { props.deleteProperty('REMIND'); return { ok: true }; }
  if (!/^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[\w.-]+\.notify\.windows\.com|[\w.-]*push\.apple\.com)\//.test(req.endpoint)) return { error: 'This browser is not supported for reminders.' };
  var hour = Math.max(4, Math.min(23, Math.round(Number(req.hour)) || 0));
  props.setProperty('REMIND', JSON.stringify({ endpoint: String(req.endpoint).slice(0, 1500), hour: hour, tz: String(req.tz || 'Etc/UTC').slice(0, 60) }));
  if (!req.test) return { ok: true };
  var code = push_(req.endpoint);
  return code >= 200 && code < 300 ? { ok: true } : { error: 'The test reminder was refused (' + code + ').' };
}

/** Runs every hour. Sends one reminder, at or soon after the chosen hour, only if there was no practice that day. */
function checkReminder() {
  var props = PropertiesService.getScriptProperties(), r = JSON.parse(props.getProperty('REMIND') || 'null');
  if (!r) return;
  var now = new Date(), hour = Number(Utilities.formatDate(now, r.tz, 'H'));
  var day = Utilities.formatDate(new Date(now.getTime() - 3 * 36e5), r.tz, 'yyyy-MM-dd'); // the app's day ends at 3 am
  if (hour < r.hour || hour > r.hour + 2 || props.getProperty('REMINDED') === day || practiced_(day)) return;
  var code = push_(r.endpoint);
  if (code >= 200 && code < 300) props.setProperty('REMINDED', day);
  if (code === 404 || code === 410) props.deleteProperty('REMIND'); // the app was removed, or notifications were blocked
}
function practiced_(day) {
  var s = progressSheet_(), n = s.getLastRow() - 1;
  if (n < 1) return false;
  return s.getRange(2, 1, n, 2).getDisplayValues().some(function (r) {
    if (r[0] !== '_me') return false;
    try { return (JSON.parse(r[1]).days || []).indexOf(day) >= 0; } catch (e) { return false; }
  });
}

/** Sends an empty "wake up" to the phone. No personal data is in it: the words are stored in the app. */
function push_(endpoint) {
  var props = PropertiesService.getScriptProperties(), d = props.getProperty('PUSH_PRIVATE');
  if (!d) return 0;
  var body = text64_(JSON.stringify({ typ: 'JWT', alg: 'ES256' })) + '.' + text64_(JSON.stringify({
    aud: endpoint.match(/^https:\/\/[^\/]+/)[0], exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: APP_URL || props.getProperty('APP') || 'https://github.com' }));
  return UrlFetchApp.fetch(endpoint, { method: 'post', muteHttpExceptions: true,
    headers: { TTL: '10800', Urgency: 'high', Authorization: 'vapid t=' + body + '.' + sign_(body, BigInt('0x' + d)) + ', k=' + props.getProperty('PUSH_PUBLIC') } }).getResponseCode();
}

// Standard ES256 (P-256) signing. Google Apps Script has no built-in for it.
var P_ = BigInt('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff'), N_ = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
var G_ = [BigInt('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'), BigInt('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5')];
var ZERO_ = BigInt(0), ONE_ = BigInt(1), TWO_ = BigInt(2), THREE_ = BigInt(3);
function mod_(a, m) { var r = a % m; return r < ZERO_ ? r + m : r; }
function inv_(a, m) { var r0 = m, r1 = mod_(a, m), t0 = ZERO_, t1 = ONE_, q, x; while (r1 > ZERO_) { q = r0 / r1; x = r0 - q * r1; r0 = r1; r1 = x; x = t0 - q * t1; t0 = t1; t1 = x; } return mod_(t0, m); }
function plus_(a, b) {
  if (!a) return b; if (!b) return a;
  if (a[0] === b[0] && mod_(a[1] + b[1], P_) === ZERO_) return null;
  var l = a[0] === b[0] ? mod_((THREE_ * a[0] * a[0] - THREE_) * inv_(TWO_ * a[1], P_), P_) : mod_((b[1] - a[1]) * inv_(b[0] - a[0], P_), P_);
  var x = mod_(l * l - a[0] - b[0], P_);
  return [x, mod_(l * (a[0] - x) - a[1], P_)];
}
function times_(k, p) { var r = null; while (k > ZERO_) { if (k % TWO_ === ONE_) r = plus_(r, p); p = plus_(p, p); k = k / TWO_; } return r; }
function hex_(n) { return ('0'.repeat(64) + n.toString(16)).slice(-64); }
function bytes_(h) { return h.match(/../g).map(function (x) { return parseInt(x, 16); }); }
function signed_(b) { return b.map(function (x) { return x > 127 ? x - 256 : x; }); }
function b64_(b) { return Utilities.base64EncodeWebSafe(signed_(b)).replace(/=+$/, ''); }
function text64_(s) { return Utilities.base64EncodeWebSafe(s).replace(/=+$/, ''); }
function sha_(s) { return BigInt('0x' + Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s).map(function (x) { return ('0' + (x & 255).toString(16)).slice(-2); }).join('')); }
function random_() { return mod_(sha_([1, 2, 3, 4].map(function () { return Utilities.getUuid(); }).join('')), N_ - ONE_) + ONE_; }
function sign_(text, d) {
  for (;;) {
    var k = random_(), r = mod_(times_(k, G_)[0], N_), s = mod_(inv_(k, N_) * (sha_(text) + r * d), N_);
    if (r !== ZERO_ && s !== ZERO_) return b64_(bytes_(hex_(r) + hex_(s)));
  }
}

/* ---------- Optional AI snippets (off until you add a key) ---------- */

function geminiSwitch() {
  var ui = SpreadsheetApp.getUi(), props = PropertiesService.getScriptProperties();
  if (props.getProperty('GEMINI_KEY')) {
    if (ui.alert('AI snippets are ON. Turn them off?', ui.ButtonSet.YES_NO) === ui.Button.YES) props.deleteProperty('GEMINI_KEY');
    return;
  }
  var ask = ui.prompt('Turn on AI snippets', 'Paste a Gemini API key from aistudio.google.com/apikey. Only names and Wikipedia text are sent.', ui.ButtonSet.OK_CANCEL);
  var key = ask.getResponseText().trim();
  if (ask.getSelectedButton() === ui.Button.OK && key) { props.setProperty('GEMINI_KEY', key); ui.alert('AI snippets are on for new people.'); }
}

function writeSnippets_(req) {
  var props = PropertiesService.getScriptProperties(), key = props.getProperty('GEMINI_KEY');
  if (!key) return { error: 'off' };
  var fields = ['cue', 'who', 'know', 'why', 'say', 'connect', 'hint', 'bonus', 'clip'], shape = {};
  fields.forEach(function (f) { shape[f] = { type: 'STRING' }; });
  var prompt = 'Write flashcard snippets to help someone recognize a famous person and talk about them casually. ' +
    'Use plain, friendly English and only facts from the article text or that are very widely known. One short sentence per field, no pronouns when unsure.\n' +
    'cue: how they look or sound, a few words. who: who they are. know: the one to three works or events to know. ' +
    'why: why people bring them up. say: one natural line to say in conversation. connect: one or two related people and how they are related. ' +
    'hint: a sentence starting with "Someone" describing a situation that refers to them WITHOUT their name. ' +
    'bonus: two fun facts separated by a newline. clip: best known clip or song, a few words.\n\n' +
    'Person: ' + clean_(req.name).slice(0, 100) + '\nArticle text: ' + clean_(req.text).slice(0, 6000);
  var res = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + (props.getProperty('GEMINI_MODEL') || 'gemini-flash-latest') + ':generateContent', {
    method: 'post', contentType: 'application/json', headers: { 'x-goog-api-key': key }, muteHttpExceptions: true,
    payload: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', responseSchema: { type: 'OBJECT', properties: shape, required: fields } } })
  });
  if (res.getResponseCode() !== 200) return { error: 'Gemini answered ' + res.getResponseCode() };
  var parts = JSON.parse(res.getContentText()).candidates[0].content.parts;
  var got = JSON.parse(parts.map(function (p) { return p.text || ''; }).join('')), out = {};
  fields.forEach(function (f) { out[f] = clean_(got[f]).slice(0, 600); });
  return { ok: true, fields: out };
}
