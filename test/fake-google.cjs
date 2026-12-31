// A small stand-in for Google Sheets, so script/Code.gs can be run and tested here.
const fs = require('fs'), vm = require('vm'), path = require('path');
module.exports = function (seed) {
  const sheets = [], props = {}, dialogs = []; let answers = [];
  class Range { constructor(s, r, c, n = 1, m = 1) { if (r + n - 1 > s.max) throw new Error('coordinates outside the dimensions of the sheet'); Object.assign(this, { s, r, c, n, m }); }
    getDisplayValues() { return Array.from({ length: this.n }, (_, i) => Array.from({ length: this.m }, (_, j) => String((this.s.d[this.r - 1 + i] || [])[this.c - 1 + j] ?? ''))); }
    setValues(v) { if (v.length !== this.n || v.some(x => x.length !== this.m)) throw new Error('wrong size'); v.forEach((row, i) => row.forEach((x, j) => this.s.put(this.r - 1 + i, this.c - 1 + j, x))); return this; }
    setValue(v) { this.s.put(this.r - 1, this.c - 1, v); return this; } }
  for (const f of ['setNumberFormat', 'setFontWeight', 'setBackground', 'setFontColor', 'setWrap', 'setVerticalAlignment', 'setNote']) Range.prototype[f] = function () { return this; };
  class Sheet { constructor(n) { this.n = n; this.d = []; this.max = 60; } put(r, c, v) { if (String(v).length > 50000) throw new Error('cell too long'); while (this.d.length <= r) this.d.push([]); this.d[r][c] = v; }
    getRange(...a) { return new Range(this, ...a); } getMaxRows() { return this.max; } insertRowsAfter(a, k) { this.max += k; } getName() { return this.n; }
    getLastRow() { let i = this.d.length; while (i && !(this.d[i - 1] || []).some(x => x !== undefined && x !== '')) i--; return i; } getLastColumn() { return Math.max(0, ...this.d.map(r => r.length)); }
    setFrozenRows() {} setFrozenColumns() {} setColumnWidth() {} hideColumns(a, b) { this.hidden = [a, b]; } hideSheet() {} }
  const book = { getSheetByName: n => sheets.find(s => s.n === n) || null, insertSheet: (n) => { const s = new Sheet(n); sheets.push(s); return s; }, getSheets: () => sheets, deleteSheet: s => sheets.splice(sheets.indexOf(s), 1), setActiveSheet() {} };
  book.insertSheet('Sheet1');
  const ui = { Button: { OK: 1, YES: 2 }, ButtonSet: {}, alert: (...a) => { dialogs.push(a.filter(x => typeof x === 'string').join(' ')); return 1; }, prompt: () => ({ getSelectedButton: () => 1, getResponseText: () => answers.shift() || '' }), showModalDialog: h => dialogs.push(h.html) };
  const triggers = [], sent = []; let pushCode = 201;
  const ctx = vm.createContext({ console, UrlFetchApp: { fetch: (u, o) => { sent.push({ u, ...o }); return { getResponseCode: () => pushCode }; } }, ScriptApp: { getProjectTriggers: () => triggers, newTrigger: f => ({ timeBased() { return this; }, everyHours() { return this; }, create() { triggers.push({ getHandlerFunction: () => f }); } }) }, SEED: seed, SpreadsheetApp: { getActive: () => book, getUi: () => ui }, PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; }, setProperties: o => { Object.assign(props, o); }, deleteProperty: k => delete props[k] }) },
    Utilities: { DigestAlgorithm: { SHA_256: 1 }, computeDigest: (a, s) => [...new Int8Array(require('crypto').createHash('sha256').update(s).digest())], formatDate: (d, tz, f) => f === 'H' ? String(+new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: tz }).format(d) % 24) : new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d), getUuid: () => crypto.randomUUID(), base64EncodeWebSafe: s => (typeof s === 'string' ? Buffer.from(s) : Buffer.from(Int8Array.from(s).buffer)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_') }, LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: t => ({ t, setMimeType() { return this; } }) }, HtmlService: { createHtmlOutput: html => ({ html, setWidth() { return this; }, setHeight() { return this; } }) } });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../script/Code.gs'), 'utf8'), ctx);
  return { sent, triggers, code: c => { pushCode = c; }, ctx, props, dialogs, book, answer: a => answers.push(a), post: b => JSON.parse(ctx.doPost({ postData: { contents: typeof b === 'string' ? b : JSON.stringify(b) } }).t) };
};
