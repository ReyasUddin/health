/**
 * Family Health Record: Google Apps Script server (Build 10, 15 Dec 2026).
 *
 * The app lives on GitHub Pages (https://reyasuddin.github.io/health/) and is installed on phones from there.
 * This file is the small server inside your Google Sheet: it reads and saves rows, keeps files in Drive and makes exports.
 * It contains no health data, no link and no code.
 *
 * Install or update:
 *   1. In your Google Sheet: Extensions > Apps Script.
 *   2. Replace everything in Code.gs with this file and save. (Optional: replace the HTML file "Index" with the app's
 *      index.html too, so your old script.google.com link keeps showing the same app.)
 *   3. Services (+) > Drive API > Add, if it isn't listed yet (it lets the app read the text in photos and PDFs).
 *   4. Choose "setup" in the toolbar and press Run. Allow the permissions. The log shows your owner code.
 *   5. Deploy > Manage deployments > the deployment whose access is "Anyone" > pencil > Version: New version > Deploy.
 *      None yet? Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone. Deploy.
 *   6. On the phone: open the app link, paste that deployment's link (it ends in /exec) and type your owner code.
 *
 * The Google Sheet is the database. The app reads it when it opens and checks for changes every 30 seconds,
 * so rows added by ChatGPT, Claude, Gemini or by hand show up in the app.
 * The owner sees everything. A family code only ever receives and changes its own people's rows.
 */

var APP = 'Family Health Record';
var BUILD = '10';
var APP_URL = 'https://reyasuddin.github.io/health/';
var GUIDE_TAB = 'AI guide';
var NOTION_TAB = 'Notion import';
var TABS_VERSION = '10';
var MAX_UPLOAD = 10 * 1024 * 1024;
var MED_TYPES = ['Prescribed', 'OTC', 'Other'];

// [header, key, kind]  kinds: id, text, date, time (stored as plain text), str, num, bool
var BASE = [['Entry ID', 'id', 'id'], ['Person ID', 'pid', 'id'], ['Person', 'pname', 'str'], ['Date', 'date', 'date'], ['Time', 'time', 'time']];
var PEOPLE = {tab: 'People', kind: 'person', cols: [
  ['Person ID', 'id', 'id'], ['Name', 'name', 'str'], ['Relation', 'relation', 'str'], ['Sex', 'sex', 'str'],
  ['Date of birth', 'dob', 'date'], ['Blood group', 'blood', 'text'], ['Height', 'height', 'text'], ['Phone', 'phone', 'text'],
  ['Allergies', 'allergies', 'str'], ['Long-term conditions', 'conditions', 'str'], ['Emergency contact', 'emergency', 'text'],
  ['Regular doctor', 'doctor', 'str'], ['Notes', 'notes', 'str'], ['Color', 'color', 'text'], ['Example', 'demo', 'bool'],
  ['Photo', 'photo', 'text', 'keep']], extra: ['Picture']};
var MEDS = {tab: 'Medicines', kind: 'med', cols: [
  ['Medicine ID', 'id', 'id'], ['Person ID', 'pid', 'id'], ['Person', 'pname', 'str'], ['Medicine', 'name', 'str'],
  ['Strength', 'strength', 'text'], ['Form', 'form', 'str'], ['Morning', 'morning', 'num'], ['Noon', 'noon', 'num'], ['Night', 'night', 'num'],
  ['Other schedule', 'schedule', 'str'], ['Food', 'meal', 'str'], ['Started', 'start', 'date'], ['Until', 'end', 'date'],
  ['For', 'purpose', 'str'], ['Prescribed by', 'prescribedBy', 'str'], ['Status', 'status', 'str'], ['Notes', 'notes', 'str'],
  ['Type', 'type', 'str']]};
var ENTRY_TABS = [
  {tab: 'Symptoms', type: 'symptom', fields: [['Symptom', 'name', 'str'], ['Severity (0-10)', 'severity', 'num'], ['Duration', 'duration', 'str'], ['Body area', 'area', 'str'], ['Trigger', 'trigger', 'str'], ['Resolved', 'resolved', 'bool'], ['Notes', 'notes', 'str']]},
  {tab: 'Vitals', type: 'vital', fields: [['BP systolic', 'bpSys', 'num'], ['BP diastolic', 'bpDia', 'num'], ['Pulse', 'pulse', 'num'], ['SpO2 %', 'spo2', 'num'], ['Blood sugar', 'sugar', 'num'], ['Sugar unit', 'sugarUnit', 'str'], ['Sugar measured', 'sugarWhen', 'str'], ['Temperature', 'temp', 'num'], ['Temp unit', 'tempUnit', 'str'], ['Weight kg', 'weight', 'num'], ['Notes', 'notes', 'str']]},
  {tab: 'Exercise', type: 'exercise', fields: [['Activity', 'activity', 'str'], ['Minutes', 'minutes', 'num'], ['Effort', 'intensity', 'str'], ['Steps', 'steps', 'num'], ['Notes', 'notes', 'str']]},
  {tab: 'Medicine log', type: 'dose', fields: [['Medicine ID', 'medId', 'id'], ['Medicine', 'medName', 'str'], ['Status', 'status', 'str'], ['Notes', 'notes', 'str']]},
  {tab: 'Doctor visits', type: 'visit', fields: [['Doctor', 'doctor', 'str'], ['Specialty', 'specialty', 'str'], ['Hospital or chamber', 'facility', 'str'], ['Reason', 'reason', 'str'], ['What the doctor said', 'diagnosis', 'str'], ['Advice and prescription', 'advice', 'str'], ['Follow-up date', 'followUp', 'date'], ['Notes', 'notes', 'str']]},
  {tab: 'Lab tests', type: 'lab', fields: [['Test', 'test', 'str'], ['Result', 'result', 'text'], ['Unit', 'unit', 'text'], ['Normal range', 'refRange', 'text'], ['Flag', 'flag', 'str'], ['Lab', 'lab', 'str'], ['Notes', 'notes', 'str']]},
  {tab: 'Conditions', type: 'condition', fields: [['Condition', 'name', 'str'], ['Status', 'status', 'str'], ['Diagnosed by', 'diagnosedBy', 'str'], ['Notes', 'notes', 'str']]},
  {tab: 'Vaccinations', type: 'vaccine', fields: [['Vaccine', 'vaccine', 'str'], ['Dose', 'dose', 'text'], ['Where', 'where', 'str'], ['Notes', 'notes', 'str']]},
  {tab: 'History', type: 'history', fields: [['Kind', 'category', 'str'], ['Description', 'description', 'str'], ['Where', 'where', 'str'], ['Notes', 'notes', 'str']]},
  {tab: 'Documents', type: 'document', fields: [['Title', 'title', 'str'], ['Kind', 'category', 'str'], ['File link', 'url', 'text'], ['Notes', 'notes', 'str'],
    ['Status', 'status', 'str'], ['Text in file', 'ocr', 'str', 'keep'], ['File ID', 'fileId', 'text', 'keep'], ['File type', 'mime', 'str', 'keep'], ['Size', 'size', 'str', 'keep'], ['Added by', 'by', 'str', 'keep']],
    extra: ['Preview']},
  {tab: 'Notes', type: 'note', fields: [['Title', 'title', 'str'], ['Note', 'text', 'str']]},
  // Build 10: one notebook per person, sorted by Category. What the family has learned about that person's health.
  {tab: 'Notebook', type: 'learn', fields: [['Category', 'category', 'str'], ['Topic', 'title', 'str'], ['Details', 'text', 'str'], ['Source', 'source', 'str']], wide: ['Details']}
];
var NOTEBOOK_CATS = ['Overview', 'Diagnosis', 'Problems', 'Tests', 'Medicines', 'Daily care', 'Warning signs', 'Questions', 'Other'];
ENTRY_TABS.forEach(function (t) { t.kind = 'entry'; t.cols = BASE.concat(t.fields); });
var DOCS = ENTRY_TABS.filter(function (t) { return t.type === 'document'; })[0];
var ALL_TABS = [PEOPLE, MEDS].concat(ENTRY_TABS);
var TEXT_KINDS = {id: 1, text: 1, date: 1, time: 1};
var ALIAS = {ammu: 'Mother', amma: 'Mother', ma: 'Mother', maa: 'Mother', mom: 'Mother', mum: 'Mother', mother: 'Mother',
  abbu: 'Father', abba: 'Father', baba: 'Father', dad: 'Father', father: 'Father', bhaiya: 'Brother', bhai: 'Brother', brother: 'Brother',
  apu: 'Sister', bon: 'Sister', sister: 'Sister', wife: 'Spouse', husband: 'Spouse', me: 'Self', i: 'Self', myself: 'Self', self: 'Self'};

/* ---------------- entry points ---------------- */

/** Opening the web app link in a browser shows the same app (when the HTML file "Index" is there) or a short note. */
function doGet() {
  var out;
  try { out = HtmlService.createHtmlOutputFromFile('Index'); }
  catch (e) {
    out = HtmlService.createHtmlOutput('<p style="font:16px sans-serif;margin:24px">This is the server of ' + APP + '. Open the app at <a href="' +
      appUrl_() + '" target="_top">' + appUrl_() + '</a> and paste this page\'s link there.</p>');
  }
  return out.setTitle(APP).addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/* ---------------- the installed app (GitHub Pages) calls the server here ---------------- */

var REMOTE_ = false;

/** Function name -> [function, number of arguments before the access token]. Nothing else can be called from outside. */
function remoteFns_() {
  return {api_ping: [api_ping, 0], api_login: [api_login, 2], api_changeMyCode: [api_changeMyCode, 1], api_getAll: [api_getAll, 0],
    api_version: [api_version, 0], api_upsert: [api_upsert, 1], api_delete: [api_delete, 2], api_exportReport: [api_exportReport, 2],
    api_exportTables: [api_exportTables, 3], api_exportMain: [api_exportMain, 0], api_backupNow: [api_backupNow, 0],
    api_uploadFile: [api_uploadFile, 1], api_fileData: [api_fileData, 1], api_setPhoto: [api_setPhoto, 1], api_photos: [api_photos, 1],
    api_saveSettings: [api_saveSettings, 1], api_accessList: [api_accessList, 0], api_accessSave: [api_accessSave, 1],
    api_accessDelete: [api_accessDelete, 1], api_setNotionKey: [api_setNotionKey, 1], api_notionImport: [api_notionImport, 1]};
}
var NO_TOKEN_ = {api_ping: 1, api_login: 1};

/** The app sends {fn, a: [arguments], t: token} as plain text (a "simple" request, which Apps Script answers from any website). */
function doPost(e) {
  REMOTE_ = true;
  var out;
  try {
    var req;
    try { req = JSON.parse((e && e.postData && e.postData.contents) || '{}') || {}; } catch (x) { throw new Error('The request could not be read.'); }
    var fns = remoteFns_(), fn = String(req.fn || ''), def = Object.prototype.hasOwnProperty.call(fns, fn) ? fns[fn] : null;
    if (!def) throw new Error('Unknown request: ' + fn.slice(0, 40));
    var args = Array.isArray(req.a) ? req.a.slice(0, def[1]) : [];
    while (args.length < def[1]) args.push(null);
    if (!NO_TOKEN_[fn]) args.push(String(req.t || ''));
    var r = def[0].apply(null, args);
    out = {ok: true, r: r === undefined ? null : r};
  } catch (err) {
    out = {ok: false, e: String((err && err.message) || err)};
  } finally {
    REMOTE_ = false;
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/** Lets the app check a link before asking for a code. Says nothing about the records. */
function api_ping() {
  return {app: APP, build: BUILD};
}

/** Run once from the Apps Script editor (and again after each update). Creates the tabs, the AI guide and the Drive folder. */
function setup() {
  if (!isOwner_()) throw new Error('Only the owner can run setup, from the Apps Script editor.');
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Open Apps Script from your Google Sheet (Extensions > Apps Script), then run setup again.');
  PropertiesService.getScriptProperties().setProperty('SS_ID', ss.getId());
  ensureTabs_(ss, true);
  folder_('root');
  var text = typeof Drive !== 'undefined' && Drive.Files ? 'on' : 'OFF (add the Drive API under Services to read text in photos and PDFs)';
  Logger.log('Done (Build ' + BUILD + '). Reading text from uploads: ' + text + '.');
  Logger.log('Your owner code: ' + ownerEntry_(accessList_()).code + '  (type it in the app on your phone; keep it private)');
  Logger.log('Now: Deploy > Manage deployments > the "Anyone" deployment > pencil > Version: New version > Deploy.');
  Logger.log('Then open ' + appUrl_() + ' on your phone, paste that deployment\'s /exec link and type the owner code.');
}

function appUrl_() {
  var s = {};
  try { s = JSON.parse(PropertiesService.getScriptProperties().getProperty('SETTINGS') || '{}'); } catch (e) {}
  return /^https:\/\/\S+$/.test(String(s.appUrl || '')) ? s.appUrl : APP_URL;
}

/* ---------------- app API (called with google.script.run). The last argument is always the access token. ---------------- */

function api_login(code, remember) {
  var cache = CacheService.getScriptCache(), fails = Number(cache.get('LOGIN_FAILS') || 0);
  if (fails >= 20) throw new Error('Too many wrong codes were tried. Wait 15 minutes, then try again.');
  var c = normCode_(code), list = accessList_();
  var a = c.length >= 8 ? list.filter(function (x) { return normCode_(x.code) === c; })[0] : null;
  if (!a) {
    cache.put('LOGIN_FAILS', String(fails + 1), 900);
    Utilities.sleep(600);
    throw new Error("That code isn't right. Check it and try again.");
  }
  var lock = LockService.getScriptLock();
  if (lock.tryLock(5000)) {
    try {
      var fresh = accessList_(), b = fresh.filter(function (x) { return x.id === a.id; })[0];
      if (b) { b.lastUsed = new Date().toISOString(); saveAccess_(fresh); }
    } finally { lock.releaseLock(); }
  }
  return {token: token_(a.id, remember), label: a.label, owner: !!a.owner};
}

/** A family member changes their own code. o: {current, next, remember}. Other phones using the old code are signed out; this one stays signed in. */
function api_changeMyCode(o, token) {
  var who = auth_(token);
  if (who.owner) throw new Error('You are the owner. Change family codes in Sheet & backup > Family access.');
  o = o || {};
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var cache = CacheService.getScriptCache(), fails = Number(cache.get('LOGIN_FAILS') || 0);
    if (fails >= 20) throw new Error('Too many wrong tries. Wait 15 minutes, then try again.');
    var refuse = function (msg) { cache.put('LOGIN_FAILS', String(fails + 1), 900); Utilities.sleep(600); throw new Error(msg); };
    var list = accessList_(), a = list.filter(function (x) { return x.id === who.id && !x.owner; })[0];
    if (!a) throw new Error('LOCKED: Enter your access code to open these records.');
    if (normCode_(o.current) !== normCode_(a.code)) refuse("Your current code isn't right.");
    var ch = chosenCode_(o.next, list, a.id);
    if (ch.code === normCode_(a.code)) throw new Error('The new code is the same as your current one.');
    if (ch.taken) refuse("That code can't be used. Choose a different one.");
    a.id = 'c' + newId_(); a.code = ch.code; a.changed = new Date().toISOString(); a.lastUsed = a.changed;
    saveAccess_(list);
    return {token: token_(a.id, !!o.remember), label: a.label, code: a.code};
  } finally {
    lock.releaseLock();
  }
}

function api_getAll(token) {
  var who = auth_(token);
  var d = readAll_();
  // The words read from uploads can be long; the app only shows the start. The full text stays in the Sheet for AIs.
  d.entries.forEach(function (e) { if (e.type === 'document' && e.ocr && e.ocr.length > 300) { e.ocrLen = e.ocr.length; e.ocr = e.ocr.slice(0, 300); } });
  d.build = BUILD;
  if (who.owner) { d.access = {mode: 'owner'}; return d; }
  var ok = {}; who.pids.forEach(function (p) { ok[p] = 1; });
  return {people: d.people.filter(function (p) { return ok[p.id]; }), entries: d.entries.filter(function (e) { return ok[e.pid]; }),
    review: [], version: d.version, sheetUrl: '', folderUrl: '', settings: {}, tz: d.tz, build: BUILD,
    access: {mode: 'family', label: who.label, canEmail: !!who.email}};
}

function api_version(token) {
  auth_(token);
  return {version: version_(getSS_())};
}

/** payload: {people: [...], meds: [...], entries: [...]}. Each item is matched by its id; new ids are added. */
function api_upsert(payload, token) {
  var who = auth_(token);
  payload = payload || {};
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var ss = getSS_();
    ensureTabs_(ss, false);
    if (!who.owner) checkWrite_(ss, who, payload);
    var trust = who.owner ? 'owner' : 'family';
    if (payload.people && payload.people.length) upsertRows_(ss, PEOPLE, payload.people, trust);
    if (payload.meds && payload.meds.length) upsertRows_(ss, MEDS, payload.meds, trust);
    var byType = entriesByType_(payload.entries);
    ENTRY_TABS.forEach(function (t) { if (byType[t.type]) upsertRows_(ss, t, byType[t.type], trust); });
    SpreadsheetApp.flush();
    return {ok: true};
  } finally {
    lock.releaseLock();
  }
}

/** kind: "person" (also removes all their rows), "med", or an entry type such as "symptom". */
function api_delete(kind, id, token) {
  var who = auth_(token);
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var ss = getSS_();
    if (kind === 'person') {
      if (!who.owner) throw new Error('Only the owner can delete a person.');
      [MEDS].concat(ENTRY_TABS).forEach(function (t) { removeWhere_(ss, t, function (o) { return o.pid === id; }); });
      removeWhere_(ss, PEOPLE, function (o) { return o.id === id; });
    } else {
      var t = kind === 'med' ? MEDS : ENTRY_TABS.filter(function (x) { return x.type === kind; })[0];
      if (!t) throw new Error('Unknown kind: ' + kind);
      if (!who.owner) {
        var owner = rowOwners_(ss, t)[id];
        if (owner != null && !allows_(who, owner)) throw new Error('This code can only change its own records.');
      }
      removeWhere_(ss, t, function (o) { return o.id === id; });
    }
    SpreadsheetApp.flush();
    return {ok: true};
  } finally {
    lock.releaseLock();
  }
}

/** Makes a Google Doc report, then PDF / Word / email as asked. rep is built by the app. */
function api_exportReport(rep, opts, token) {
  var who = auth_(token);
  opts = opts || {};
  rep = rep || {};
  var base = rep.fileBase || 'Health summary';
  if (!who.owner) return familyReport_(who, rep, opts, base);
  var folder = folder_('Exports');
  var doc = DocumentApp.create(rep.fileBase || rep.title || APP);
  var docId = doc.getId(), docUrl = doc.getUrl();
  buildReportDoc_(doc, rep);
  doc.saveAndClose();
  var file = DriveApp.getFileById(docId);
  file.moveTo(folder);
  var out = {}, pdfBlob = null, dl = null;
  if (opts.pdf || opts.email) {
    pdfBlob = file.getAs(MimeType.PDF).setName(base + '.pdf');
    if (opts.pdf) { out.pdf = links_(folder.createFile(pdfBlob)); dl = {name: base + '.pdf', mime: 'application/pdf', blob: pdfBlob}; }
  }
  if (opts.docx) {
    var dx = docxBlob_(docId, base);
    out.docx = links_(folder.createFile(dx));
    if (!dl) dl = {name: base + '.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', blob: dx};
  }
  if (opts.download && dl) out.file = {name: dl.name, mime: dl.mime, b64: Utilities.base64Encode(dl.blob.getBytes())};
  if (opts.email) {
    MailApp.sendEmail({to: opts.email, subject: rep.emailSubject || rep.title, body: rep.emailBody || '', name: APP, attachments: [pdfBlob]});
    out.emailed = opts.email;
  }
  if (opts.gdoc) out.gdoc = {name: base, url: docUrl};
  else file.setTrashed(true);
  out.folderUrl = folder.getUrl();
  return out;
}

/** tabs: [{name, rows: [[...]], header: true}] -> new Google Sheet and/or .xlsx in Drive (family: the .xlsx comes back as a download). */
function api_exportTables(title, tabs, opts, token) {
  var who = auth_(token);
  opts = opts || {};
  var ss2 = SpreadsheetApp.create(title);
  var first = ss2.getSheets()[0];
  (tabs || []).forEach(function (t, i) {
    var sh = i === 0 ? first : ss2.insertSheet();
    sh.setName(t.name);
    var rows = t.rows || [];
    if (!rows.length) return;
    var w = 1; rows.forEach(function (r) { if (r.length > w) w = r.length; });
    var vals = rows.map(function (r) { var a = r.map(cellOut_); while (a.length < w) a.push(''); return a; });
    sh.getRange(1, 1, vals.length, w).setValues(vals);
    if (t.header !== false) { sh.getRange(1, 1, 1, w).setFontWeight('bold').setBackground('#E1F2EE'); sh.setFrozenRows(1); }
    else sh.setColumnWidth(1, 700);
  });
  SpreadsheetApp.flush();
  var file = DriveApp.getFileById(ss2.getId());
  if (!who.owner) {
    file.moveTo(folder_('Temp'));
    try {
      var b = xlsxBlob_(ss2.getId(), title);
      return {file: {name: title + '.xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', b64: Utilities.base64Encode(b.getBytes())}};
    } finally { file.setTrashed(true); }
  }
  var folder = folder_('Exports');
  file.moveTo(folder);
  var out = {};
  if (opts.xlsx) {
    var xb = xlsxBlob_(ss2.getId(), title);
    out.xlsx = links_(folder.createFile(xb));
    if (opts.download) out.file = {name: title + '.xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', b64: Utilities.base64Encode(xb.getBytes())};
  }
  if (opts.gsheet) out.gsheet = {name: title, url: ss2.getUrl()};
  else file.setTrashed(true);
  out.folderUrl = folder.getUrl();
  return out;
}

/** The whole Google Sheet as an Excel file in the Exports folder. */
function api_exportMain(token) {
  ownerOnly_(token);
  var ss = getSS_(), tz = ss.getSpreadsheetTimeZone();
  var name = APP + ' ' + Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var folder = folder_('Exports');
  return {xlsx: links_(folder.createFile(xlsxBlob_(ss.getId(), name))), folderUrl: folder.getUrl()};
}

function api_backupNow(token) {
  ownerOnly_(token);
  var f = backup_();
  return {xlsx: links_(f), folderUrl: folder_('Backups').getUrl()};
}

/**
 * o: {pid, name, mime, b64, thumb, title, category, notes, date}. Saves the file in Drive > Family Health Record > Documents > person,
 * reads its text (photos and PDFs too, when the Drive API is on), adds a Documents row with Status "To sort" and a small picture in the Preview cell.
 */
function api_uploadFile(o, token) {
  var who = auth_(token);
  o = o || {};
  var ss = getSS_();
  var person = findPerson_(ss, o.pid, o.pname);
  if (!person) throw new Error('Choose whose record this file belongs to.');
  if (!allows_(who, person.id)) throw new Error('This code can only add files to its own records.');
  var bytes = Utilities.base64Decode(String(o.b64 || ''));
  if (!bytes.length) throw new Error('The file is empty.');
  if (bytes.length > MAX_UPLOAD) throw new Error('The file is larger than 10 MB.');
  var mime = String(o.mime || 'application/octet-stream').toLowerCase();
  var name = cleanName_(o.name || 'file');
  if (/x-msdownload|x-sh|javascript|html|x-msi|java-archive/.test(mime) || /\.(exe|bat|cmd|sh|js|html?|msi|apk|jar)$/i.test(name)) throw new Error("This kind of file can't be uploaded.");
  var file = subfolder_(folder_('Documents'), person.name).createFile(Utilities.newBlob(bytes, mime, name));
  var text = extractText_(file, mime, name);
  var tz = ss.getSpreadsheetTimeZone(), now = new Date();
  var e = {id: newId_(), type: 'document', pid: person.id, pname: person.name,
    date: /^\d{4}-\d{2}-\d{2}$/.test(String(o.date || '')) ? o.date : Utilities.formatDate(now, tz, 'yyyy-MM-dd'),
    time: /^\d{2}:\d{2}$/.test(String(o.time || '')) ? o.time : Utilities.formatDate(now, tz, 'HH:mm'),
    title: String(o.title || '').trim() || name.replace(/\.[^.]+$/, ''), category: String(o.category || '').trim() || 'Other',
    url: file.getUrl(), notes: [String(o.notes || '').trim(), text.note, text.docUrl ? 'Full text: ' + text.docUrl : ''].filter(String).join(' '),
    status: 'To sort', ocr: text.text, fileId: file.getId(), mime: mime, size: fmtSize_(bytes.length), by: who.owner ? 'Owner' : who.label};
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    upsertRows_(ss, DOCS, [e]);
    SpreadsheetApp.flush();
    var pic = o.thumb ? 'data:image/jpeg;base64,' + o.thumb : previewData_(file, mime);
    if (pic && setPreview_(ss, e.id, pic, e.title)) PropertiesService.getScriptProperties().setProperty('PV_' + file.getId(), '1');
  } finally {
    lock.releaseLock();
  }
  return docEntry_(e);
}

/** A document's file, for people who can't open Drive links (family codes). */
function api_fileData(entryId, token) {
  var who = auth_(token);
  var ss = getSS_(), row = docRow_(ss, entryId);
  if (!row || !allows_(who, row.pid)) throw new Error("That document wasn't found.");
  if (!row.fileId) throw new Error('This document has no file in Drive.');
  var f = DriveApp.getFileById(row.fileId);
  if (!who.owner && !inAppFolder_(f)) throw new Error("This document's file isn't in the Family Health Record folder, so it can't be opened here. Ask the owner.");
  var b = f.getBlob(), bytes = b.getBytes();
  if (bytes.length > MAX_UPLOAD + 2 * 1024 * 1024) throw new Error('This file is too large to open here.');
  var name = f.getName();
  if (b.getContentType() === 'application/pdf' && !/\.pdf$/i.test(name)) name += '.pdf';
  return {name: name, mime: b.getContentType(), b64: Utilities.base64Encode(bytes)};
}

/* ---- profile photos ---- */

/** o: {pid, b64, mime} sets a person's photo; {pid, remove: true} takes it off. The owner, or a code that opens that person.
 *  The photo is kept in Drive (Family Health Record > Photos), linked in the People tab's Photo column, and shown in the Picture cell. */
function api_setPhoto(o, token) {
  var who = auth_(token);
  o = o || {};
  var pid = String(o.pid || '');
  if (!allows_(who, pid)) throw new Error('You can only change photos in your own records.');
  var bytes = null, mime = '';
  if (!o.remove) {
    mime = String(o.mime || '').toLowerCase();
    if (!/^image\/(jpeg|png|webp)$/.test(mime)) throw new Error('Use a JPG or PNG photo.');
    bytes = Utilities.base64Decode(String(o.b64 || ''));
    if (!bytes.length) throw new Error('The photo was empty. Try again.');
    if (bytes.length > 2 * 1024 * 1024) throw new Error('That photo is too large. Try another one.');
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var ss = getSS_();
    ensureTabs_(ss, false);
    var X = readTab_(ss, PEOPLE), r = -1;
    for (var i = 0; i < X.rows.length; i++) if (String(X.rows[i][X.idx.id] || '').trim() === pid) { r = i; break; }
    if (r < 0) throw new Error('This person is still being saved. Try the photo again in a moment.');
    var linkCol = X.head.indexOf('Photo'), picCol = X.head.indexOf('Picture');
    var oldId = driveId_(linkCol >= 0 ? X.rows[r][linkCol] : '');
    if (oldId) {
      try { var old = DriveApp.getFileById(oldId); if (old.getParents().hasNext() && old.getParents().next().getId() === folder_('Photos').getId()) old.setTrashed(true); } catch (e) {}
      CacheService.getScriptCache().remove('PH_' + oldId);
    }
    if (o.remove) {
      if (linkCol >= 0) X.sh.getRange(r + 2, linkCol + 1).setValue('');
      if (picCol >= 0) X.sh.getRange(r + 2, picCol + 1).clearContent();
      return {pid: pid, photo: '', photoId: ''};
    }
    var name = cleanName_(String(X.rows[r][X.idx.name] || 'Person')) + ' photo.' + (mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg');
    var file = folder_('Photos').createFile(Utilities.newBlob(bytes, mime, name));
    var dataUrl = 'data:' + mime + ';base64,' + Utilities.base64Encode(bytes);
    if (linkCol >= 0) X.sh.getRange(r + 2, linkCol + 1).setNumberFormat('@').setValue(file.getUrl());
    if (picCol >= 0) {
      try {
        X.sh.getRange(r + 2, picCol + 1).setValue(SpreadsheetApp.newCellImage().setSourceUrl(dataUrl).setAltTextTitle(String(X.rows[r][X.idx.name] || 'Photo').slice(0, 100)).build());
        X.sh.setRowHeight(r + 2, 56);
      } catch (e) {}
    }
    if (dataUrl.length < 95000) CacheService.getScriptCache().put('PH_' + file.getId(), dataUrl, 21600);
    return {pid: pid, photo: file.getUrl(), photoId: file.getId()};
  } finally {
    lock.releaseLock();
  }
}

/** ids: photo file IDs the app is missing. Returns {id: dataUrl} for the photos of people the caller may see. */
function api_photos(ids, token) {
  var who = auth_(token);
  var want = {}, out = {};
  (ids || []).slice(0, 40).forEach(function (id) { want[String(id)] = 1; });
  var ss = getSS_(), X = readTab_(ss, PEOPLE), col = X.head.indexOf('Photo');
  if (col < 0) return out;
  var ok = {};
  X.rows.forEach(function (row) {
    var pid = String(row[X.idx.id] || '').trim(), id = driveId_(row[col]);
    if (id && want[id] && allows_(who, pid)) ok[id] = 1;
  });
  var cache = CacheService.getScriptCache();
  Object.keys(ok).forEach(function (id) {
    var hit = cache.get('PH_' + id);
    if (hit) { out[id] = hit; return; }
    try {
      var f = DriveApp.getFileById(id);
      if (!who.owner && !inAppFolder_(f)) return;
      var b = f.getBlob(), bytes = b.getBytes(), mime = b.getContentType() || 'image/jpeg';
      if (!/^image\//.test(mime)) return;
      if (bytes.length > 400000) { var t = f.getThumbnail(); if (t) { bytes = t.getBytes(); mime = t.getContentType() || 'image/png'; } }
      var d = 'data:' + mime + ';base64,' + Utilities.base64Encode(bytes);
      out[id] = d;
      if (d.length < 95000) cache.put('PH_' + id, d, 21600);
    } catch (e) {}
  });
  return out;
}

/** True when a Drive file sits inside this app's own Drive folder (Family Health Record and its subfolders). */
function inAppFolder_(file) {
  var rootId = folder_('root').getId(), queue = [], seen = {};
  try { var it = file.getParents(); while (it.hasNext()) queue.push({f: it.next(), d: 1}); } catch (e) { return false; }
  while (queue.length) {
    var x = queue.shift(), id = x.f.getId();
    if (id === rootId) return true;
    if (seen[id] || x.d >= 5) continue;
    seen[id] = 1;
    try { var p = x.f.getParents(); while (p.hasNext()) queue.push({f: p.next(), d: x.d + 1}); } catch (e) {}
  }
  return false;
}

/** The Drive file ID inside a Drive link (or a bare ID). */
function driveId_(v) {
  var m = String(v || '').match(/[-\w]{25,}/);
  return m ? m[0] : '';
}

function api_saveSettings(s, token) {
  ownerOnly_(token);
  var next = getSettings_();
  delete next.hasNotionKey;
  ['backup', 'reminders', 'email', 'familyUrl', 'appUrl'].forEach(function (k) { if (s && k in s) next[k] = s[k]; });
  if (next.familyUrl && !/^https:\/\/script\.google(usercontent)?\.com\/\S+$/.test(next.familyUrl)) throw new Error('The server link must be a script.google.com link that ends in /exec.');
  if (next.appUrl && !/^https:\/\/\S+$/.test(next.appUrl)) throw new Error('The app link must start with https://');
  PropertiesService.getScriptProperties().setProperty('SETTINGS', JSON.stringify(next));
  syncTriggers_(next);
  return getSettings_();
}

/* ---- family access codes (owner only) ---- */

function api_accessList(token) {
  ownerOnly_(token);
  var list = accessList_(), own = ownerEntry_(list);
  return {ownerCode: own.code, familyUrl: getSettings_().familyUrl || '',
    codes: list.filter(function (x) { return !x.owner; }).map(function (x) {
      return {id: x.id, label: x.label, code: x.code, pids: x.pids || [], email: x.email || '', created: x.created || '', lastUsed: x.lastUsed || '', changed: x.changed || ''};
    })};
}

/** item: {id?, label, pids, email, code?, newCode?}. code: one the owner typed; empty makes a random one.
 *  Any change of code also signs out every phone using the old one. */
function api_accessSave(item, token) {
  ownerOnly_(token);
  item = item || {};
  var label = String(item.label || '').trim().slice(0, 60);
  if (!label) throw new Error('Give the code a name, for example "Ammu".');
  var pids = (item.pids || []).map(String).filter(String);
  if (!pids.length) throw new Error('Choose at least one person this code can open.');
  var email = String(item.email || '').trim();
  if (email && !/^\S+@\S+\.\S+$/.test(email)) throw new Error('Check the email address.');
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var list = accessList_();
    var a = item.id ? list.filter(function (x) { return x.id === item.id && !x.owner; })[0] : null;
    var isNew = !a;
    if (isNew) { a = {created: new Date().toISOString()}; list.push(a); }
    var want = String(item.code == null ? '' : item.code).trim();
    if (want && (isNew || normCode_(want) !== normCode_(a.code))) {
      var ch = chosenCode_(want, list, a.id);
      if (ch.taken) throw new Error('Another code already uses that. Choose a different one.');
      a.id = 'c' + newId_(); a.code = ch.code; a.changed = '';
    } else if (isNew || item.newCode || !want) {
      a.id = 'c' + newId_(); a.code = uniqueCode_(list); a.changed = '';
    }
    a.label = label; a.pids = pids; a.email = email;
    saveAccess_(list);
  } finally {
    lock.releaseLock();
  }
  return api_accessList(token);
}

function api_accessDelete(id, token) {
  ownerOnly_(token);
  saveAccess_(accessList_().filter(function (x) { return x.owner || x.id !== id; }));
  return api_accessList(token);
}

/* ---- Notion import (owner only) ---- */

function api_setNotionKey(key, token) {
  ownerOnly_(token);
  key = String(key || '').trim();
  var props = PropertiesService.getScriptProperties();
  if (!key) { props.deleteProperty('NOTION_TOKEN'); return {ok: true, removed: true}; }
  props.setProperty('NOTION_TOKEN', key);
  try {
    var me = notion_('users/me');
    return {ok: true, name: (me && me.name) || 'Notion'};
  } catch (e) {
    props.deleteProperty('NOTION_TOKEN');
    throw new Error("Notion didn't accept that key: " + (e.message || e));
  }
}

/** Copies the items listed on the "Notion import" tab into Drive. Call again while "left" is above 0. */
function api_notionImport(retryFailed, token) {
  ownerOnly_(token);
  if (!PropertiesService.getScriptProperties().getProperty('NOTION_TOKEN')) throw new Error('Add your Notion key first (Sheet & backup > Bring from Notion).');
  return notionImport_(!!retryFailed, Date.now() + 240000);
}

/* ---------------- scheduled jobs (installed from the app's settings) ---------------- */

function runDailyReminders(e) {
  if (!calledByTrigger_(e)) return;
  var s = getSettings_();
  if (!s.reminders || !s.email) return;
  var data = readAll_(), tz = data.tz;
  var today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var soon = addDays_(today, 2), soonMed = addDays_(today, 3);
  var names = {}; data.people.forEach(function (p) { names[p.id] = p.name; });
  var lines = [];
  data.entries.forEach(function (x) {
    if (x.type === 'visit' && x.followUp && x.followUp >= today && x.followUp <= soon)
      lines.push('- Follow-up for ' + names[x.pid] + ' on ' + x.followUp + (x.doctor ? ' with ' + x.doctor : '') + (x.facility ? ' at ' + x.facility : ''));
  });
  data.people.forEach(function (p) {
    p.meds.forEach(function (m) {
      if (m.status !== 'stopped' && m.end && m.end >= today && m.end <= soonMed)
        lines.push('- ' + p.name + "'s " + m.name + (m.strength ? ' ' + m.strength : '') + ' is set to end on ' + m.end + '. Refill it or check with the doctor.');
    });
  });
  var toSort = data.entries.filter(function (x) { return x.type === 'document' && x.status === 'To sort'; }).length;
  if (toSort) lines.push('- ' + toSort + ' uploaded document' + (toSort === 1 ? ' is' : 's are') + ' waiting to be sorted. Ask your AI to "sort the new uploads".');
  if (!lines.length) return;
  MailApp.sendEmail({to: s.email, subject: 'Health reminders for ' + today, name: APP,
    body: 'From your Family Health Record:\n\n' + lines.join('\n') + '\n\nOpen the app for details.'});
}

function runWeeklyBackup(e) {
  if (!calledByTrigger_(e)) return;
  backup_();
}

/* ---------------- reading the whole Sheet ---------------- */

function readAll_() {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var ss = getSS_();
    ensureTabs_(ss, false);
    var tz = ss.getSpreadsheetTimeZone();
    var fixes = [], review = [], seen = {};
    var people = [], byId = {}, byName = {};

    var P = readTab_(ss, PEOPLE);
    P.rows.forEach(function (row, i) {
      if (isBlank_(row)) return;
      var r = i + 2, o = rowToObj_(row, PEOPLE, P.idx, tz);
      if (!o.name) { review.push({tab: PEOPLE.tab, row: r, reason: 'The Name cell is empty'}); return; }
      if (!o.id || byId[o.id]) { o.id = newId_(); fixes.push([P.sh, r, P.idx.id + 1, o.id]); }
      o.photoId = driveId_(o.photo);
      o.meds = [];
      people.push(o); byId[o.id] = o; byName[o.name.trim().toLowerCase()] = o;
    });

    function resolve(o, r, X) {
      var p = o.pid && byId[o.pid];
      if (!p && o.pname) p = byName[String(o.pname).trim().toLowerCase()] || aliasMatch_(o.pname, people);
      if (!p) return null;
      if (o.pid !== p.id && X.idx.pid >= 0) { fixes.push([X.sh, r, X.idx.pid + 1, p.id]); o.pid = p.id; }
      if (o.pname !== p.name && X.idx.pname >= 0) { fixes.push([X.sh, r, X.idx.pname + 1, p.name]); }
      o.pid = p.id;
      return p;
    }
    function unknownPerson(o) { return o.pname ? 'The person "' + o.pname + '" is not on the People tab' : 'The Person cell is empty'; }

    var M = readTab_(ss, MEDS);
    M.rows.forEach(function (row, i) {
      if (isBlank_(row)) return;
      var r = i + 2, o = rowToObj_(row, MEDS, M.idx, tz);
      if (!o.name) { review.push({tab: MEDS.tab, row: r, reason: 'The Medicine cell is empty'}); return; }
      var p = resolve(o, r, M);
      if (!p) { review.push({tab: MEDS.tab, row: r, reason: unknownPerson(o)}); return; }
      if (!o.id || seen[o.id]) { o.id = newId_(); fixes.push([M.sh, r, M.idx.id + 1, o.id]); }
      seen[o.id] = 1;
      o.status = /stop/i.test(o.status || '') ? 'stopped' : 'active';
      o.type = normType_(o.type);
      delete o.pname;
      p.meds.push(o);
    });

    var entries = [];
    ENTRY_TABS.forEach(function (t) {
      var X = readTab_(ss, t);
      X.rows.forEach(function (row, i) {
        if (isBlank_(row)) return;
        var r = i + 2, o = rowToObj_(row, t, X.idx, tz);
        if (!o.date) { review.push({tab: t.tab, row: r, reason: 'The Date is empty or not written as YYYY-MM-DD'}); return; }
        var p = resolve(o, r, X);
        if (!p) { review.push({tab: t.tab, row: r, reason: unknownPerson(o)}); return; }
        if (!o.id || seen[o.id]) { o.id = newId_(); fixes.push([X.sh, r, X.idx.id + 1, o.id]); }
        seen[o.id] = 1;
        if (t.type === 'dose' && !o.medId && o.medName) {
          var mm = matchMed_(p, o.medName, o.date);
          if (mm) { o.medId = mm.id; if (X.idx.medId >= 0) fixes.push([X.sh, r, X.idx.medId + 1, mm.id]); }
        }
        o.type = t.type;
        o.at = o.date + 'T' + (o.time || '12:00');
        delete o.date; delete o.time; delete o.pname;
        entries.push(o);
      });
    });

    fixes.forEach(function (f) { if (f[2] > 0) f[0].getRange(f[1], f[2]).setNumberFormat('@').setValue(f[3]); });
    if (fixes.length) SpreadsheetApp.flush();
    return {people: people, entries: entries, review: review, version: version_(ss), sheetUrl: ss.getUrl(),
      folderUrl: folder_('root').getUrl(), settings: getSettings_(), tz: tz};
  } finally {
    lock.releaseLock();
  }
}

/* ---------------- helpers ---------------- */

function getSS_() {
  var ss = null;
  try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) {}
  if (!ss) {
    var id = PropertiesService.getScriptProperties().getProperty('SS_ID');
    if (id) ss = SpreadsheetApp.openById(id);
  }
  if (!ss) throw new Error('Run "setup" once from the Apps Script editor (open it from your Google Sheet: Extensions > Apps Script).');
  return ss;
}

function ensureTabs_(ss, force) {
  var props = PropertiesService.getScriptProperties();
  var names = ss.getSheets().map(function (s) { return s.getName(); });
  var allThere = ALL_TABS.every(function (t) { return names.indexOf(t.tab) >= 0; }) && names.indexOf(GUIDE_TAB) >= 0;
  if (!force && allThere && props.getProperty('TABS_V') === TABS_VERSION) return;
  ALL_TABS.forEach(function (t) {
    var sh = ss.getSheetByName(t.tab);
    var isNew = !sh;
    if (!sh) sh = ss.insertSheet(t.tab);
    var want = t.cols.map(function (c) { return c[0]; }).concat(t.extra || []);
    var lastCol = sh.getLastColumn();
    var have = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (v) { return String(v).trim(); }) : [];
    if (!have.filter(String).length) sh.getRange(1, 1, 1, want.length).setValues([want]);
    else {
      var missing = want.filter(function (h) { return have.indexOf(h) < 0; });
      if (missing.length) sh.getRange(1, lastCol + 1, 1, missing.length).setValues([missing]);
    }
    var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (v) { return String(v).trim(); });
    sh.getRange(1, 1, 1, head.length).setFontWeight('bold').setBackground('#E1F2EE');
    sh.setFrozenRows(1);
    t.cols.forEach(function (c) {
      if (!TEXT_KINDS[c[2]]) return;
      var ci = head.indexOf(c[0]);
      if (ci >= 0) sh.getRange(2, ci + 1, Math.max(1, sh.getMaxRows() - 1), 1).setNumberFormat('@');
    });
    if (isNew) sh.autoResizeColumns(1, head.length);
    (t.extra || []).forEach(function (h) { var pc = head.indexOf(h); if (pc >= 0) sh.setColumnWidth(pc + 1, h === 'Picture' ? 70 : 110); });
    (t.wide || []).forEach(function (h) {
      var wc = head.indexOf(h);
      if (wc >= 0) { sh.setColumnWidth(wc + 1, 520); sh.getRange(2, wc + 1, Math.max(1, sh.getMaxRows() - 1), 1).setWrap(true).setVerticalAlignment('top'); }
    });
  });
  writeGuide_(ss);
  var s1 = ss.getSheetByName('Sheet1');
  if (s1 && s1.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(s1);
  props.setProperty('TABS_V', TABS_VERSION);
}

function guideLines_() {
  var L = [
    'Family Health Record: how to add records (for you and for AI assistants such as ChatGPT, Claude and Gemini)',
    'This Google Sheet is the database for the Family Health Record app (Build ' + BUILD + '). The app reads it each time it opens and checks for changes every 30 seconds.',
    '',
    'RULES',
    '1. Add one row per event at the bottom of the right tab. Do not rename tabs, change the header row, or delete rows unless the user asks.',
    '2. Person: write the exact name from the People tab. A new person goes on the People tab first.',
    '3. Leave Entry ID, Medicine ID and Person ID empty on new rows. The app fills them in.',
    '   Exception, Medicine log tab: its Medicine ID links the dose to a medicine. Copy it from that medicine\'s row on the Medicines tab. If it is left empty, the app links the dose only when the Medicine exactly matches one medicine on the Medicines tab by name, or by name + strength (e.g. "Napa 500 mg"). A different strength never matches (2.5 mg is not 25 mg); unclear doses stay unlinked.',
    '4. Date: YYYY-MM-DD (e.g. 2026-11-03). Time: 24-hour HH:MM (e.g. 21:30). Use the user\'s local time.',
    '5. Number columns hold numbers only, without units: Severity (0-10), BP systolic, BP diastolic, Pulse, SpO2 %, Blood sugar, Temperature, Weight kg, Minutes, Steps, Morning, Noon, Night.',
    '6. Leave a cell empty when the value is not known. Never guess numbers.',
    '7. Write symptom names and notes in English. Keep medicine brand names (e.g. Napa) as the user wrote them.',
    '8. Never start a cell with = + - or @ (the Sheet reads it as a formula). Write Positive (+) instead of +, and Nil instead of -. For lists inside a cell, start each line with • (not -).',
    '9. Medicine log: start Notes with Morning dose, Noon dose or Night dose when the time of day is known; the app ticks that slot in Today\'s medicines. One row per dose actually taken (or skipped): never add a row for a dose that was only planned.',
    '10. Medicines Type: Prescribed when a doctor wrote it, OTC when it was bought without a prescription, Other for anything else (given in hospital, herbal, someone else\'s prescription). Leave it empty if you do not know. Put only the doctor\'s name in Prescribed by, never OTC or Self.',
    '11. Check for an existing row before adding (same person, date and test, visit or medicine) so nothing is added twice. Read the tab first.',
    '12. Privacy: never write national ID, passport, visa, refugee or case numbers, bank numbers, home addresses or passwords in this Sheet. Do not add phone numbers unless the user asks.',
    '13. Keep this Sheet\'s sharing Restricted. AI assistants reach it through the owner\'s connected Google account, never through an "anyone with the link" setting.',
    '14. Fuller instructions with examples: docs/AI-PROMPT.md in the app\'s GitHub repository (github.com/ReyasUddin/health). It replaces COMPLETE-AI-PROMPT.md, AI-INSTRUCTIONS.md and CHATGPT-START-HERE.md.',
    '',
    'ALLOWED VALUES',
    'Sugar unit: mmol/L or mg/dL.  Sugar measured: Fasting, 2 h after meal, Random.  Temp unit: °F or °C.',
    'Effort (Exercise): Light, Moderate, Vigorous.  Status (Medicine log): Taken, Taken late, Skipped.',
    'Flag (Lab tests): Normal, High, Low.  Status (Medicines): active or stopped.  Type (Medicines): Prescribed, OTC, Other.  Food (Medicines): Before meal, After meal, With meal, Any time.',
    'Morning / Noon / Night (Medicines): the dose counts from a prescription pattern, e.g. 1+0+1 means Morning 1, Noon 0, Night 1.',
    'Status (Conditions): Active, Long-term, Resolved.  Kind (History): Surgery, Hospital stay, Injury, Family history, Other.',
    'Resolved (Symptoms): write Yes on a new row with Severity 0 when a symptom has gone away.',
    'Severity words: mild = 3, moderate = 5, bad = 6, severe = 7, very bad = 8, unbearable = 9.',
    'Relatives: Ammu/Amma/Ma = Mother, Abbu/Abba/Baba = Father, Bhaiya/Bhai = Brother, Apu = Sister, "I"/"me" = the person whose Relation is Self.',
    '',
    'UPLOADS WAITING TO BE SORTED',
    'Photos, screenshots, PDFs and other files uploaded in the app go on the Documents tab with Status "To sort". "Text in file" holds the words read from the file; the File link opens the original; Preview shows a small picture.',
    'To sort one: read "Text in file" (open the File link if the text is unclear, e.g. handwriting). Add the right rows on the other tabs (Lab tests, Doctor visits, Medicines, Conditions...) for the same person, dated as on the document.',
    'Then on the Documents row fill Title and Kind (Prescription, Lab report, Scan or X-ray, Discharge summary, Other), add a short summary in Notes, and set Status to Sorted. Never delete the Documents row or its file.',
    'Do not write in the Preview, File ID, File type, Size or Added by columns, or in the Photo and Picture columns of the People tab (the app sets those when someone adds a profile photo).',
    '',
    'NOTEBOOK (one notebook per person: what the family has learned about that person\'s health, sorted by topic)',
    'Add or change Notebook rows only when the user asks to put something in a person\'s notebook, and only with the wording the user agreed to. One row per topic.',
    'Category, one of: ' + NOTEBOOK_CATS.join(', ') + '. Overview = the big picture. Diagnosis = what each diagnosis or condition means. Problems = current problems and symptoms. Tests = what tests and results show. Medicines = what each medicine or treatment is for. Daily care = food, activity and care at home. Warning signs = when to get help urgently. Questions = questions for the doctor.',
    'Topic: a short heading, e.g. "High blood pressure: what it is" or "HbA1c 7.6%: what it means". Details: plain English; start list lines with •, leave an empty line between paragraphs; split very long topics into several rows. Source: where it came from, e.g. "Learned with Claude", "Dr. Rahman, 3 Nov 2026", "Lab report 3 Nov 2026". Date: the day it was written; Time may stay empty.',
    'To update a topic, change its row (same Person and Topic) instead of adding a second one. Never delete Notebook rows unless the user asks.',
    'The Notebook is for understanding. Results, medicines, visits and diagnoses still go on their own tabs (Lab tests, Medicines, Doctor visits, Conditions) so the doctor report has them.',
    '',
    'TABS'
  ];
  ALL_TABS.forEach(function (t) {
    L.push(t.tab + ': ' + t.cols.map(function (c) { return c[0]; }).concat(t.extra || []).join(' | '));
  });
  return L;
}

function writeGuide_(ss) {
  var sh = ss.getSheetByName(GUIDE_TAB);
  if (!sh) sh = ss.insertSheet(GUIDE_TAB, 0);
  var lines = guideLines_();
  sh.clear();
  sh.getRange(1, 1, lines.length, 1).setValues(lines.map(function (l) { return [l]; })).setWrap(true).setVerticalAlignment('top');
  sh.setColumnWidth(1, 900);
  sh.getRange(1, 1).setFontSize(13).setFontWeight('bold');
}

function readTab_(ss, t) {
  var sh = ss.getSheetByName(t.tab);
  if (!sh) { ensureTabs_(ss, true); sh = ss.getSheetByName(t.tab); }
  var lr = sh.getLastRow(), lc = Math.max(1, sh.getLastColumn());
  var vals = lr ? sh.getRange(1, 1, lr, lc).getValues() : [[]];
  var head = (vals[0] || []).map(function (v) { return String(v).trim(); });
  var idx = {};
  t.cols.forEach(function (c) { idx[c[1]] = head.indexOf(c[0]); });
  return {sh: sh, head: head, idx: idx, rows: vals.slice(1)};
}

function rowToObj_(row, t, idx, tz) {
  var o = {};
  t.cols.forEach(function (c) { var i = idx[c[1]]; o[c[1]] = fromCell_(i >= 0 ? row[i] : '', c[2], tz); });
  return o;
}

function isBlank_(row) {
  for (var i = 0; i < row.length; i++) if (row[i] !== '' && row[i] !== null) return false;
  return true;
}

function fromCell_(v, kind, tz) {
  if (v === '' || v === null || v === undefined) return kind === 'num' ? null : kind === 'bool' ? false : '';
  if (kind === 'num') { if (typeof v === 'number') return v; var n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : null; }
  if (kind === 'bool') return v === true || /^(yes|y|true|1|resolved)$/i.test(String(v).trim());
  if (kind === 'date') return toDate_(v, tz);
  if (kind === 'time') return toTime_(v, tz);
  if (isDate_(v)) return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  return String(v).trim();
}

var MONTHS = {jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12};
function toDate_(v, tz) {
  if (isDate_(v)) return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  if (typeof v === 'number') return Utilities.formatDate(new Date(Math.round((v - 25569) * 86400000)), 'UTC', 'yyyy-MM-dd');
  var s = String(v).trim(), m;
  if ((m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/))) return m[1] + '-' + pad_(m[2]) + '-' + pad_(m[3]);
  if ((m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})$/))) return (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + pad_(m[2]) + '-' + pad_(m[1]);
  if ((m = s.match(/^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(\d{4})$/)) && MONTHS[m[2].toLowerCase()]) return m[3] + '-' + pad_(MONTHS[m[2].toLowerCase()]) + '-' + pad_(m[1]);
  if ((m = s.match(/^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/)) && MONTHS[m[1].toLowerCase()]) return m[3] + '-' + pad_(MONTHS[m[1].toLowerCase()]) + '-' + pad_(m[2]);
  return '';
}

function toTime_(v, tz) {
  if (isDate_(v)) return Utilities.formatDate(v, tz, 'HH:mm');
  if (typeof v === 'number') { var mins = Math.round((v % 1) * 1440); return pad_(Math.floor(mins / 60) % 24) + ':' + pad_(mins % 60); }
  var m = String(v).trim().match(/^(\d{1,2})(?:[:.](\d{2}))?(?::\d{2})?\s*([AaPp]\.?\s?[Mm]\.?)?$/);
  if (!m) return '';
  var h = +m[1];
  if (m[3]) { var pm = /p/i.test(m[3]); if (h === 12) h = 0; if (pm) h += 12; }
  if (h > 23) return '';
  return pad_(h) + ':' + (m[2] || '00');
}

function toCell_(v, kind) {
  if (v === null || v === undefined) return '';
  if (kind === 'num') { if (v === '') return ''; var n = Number(v); return isFinite(n) ? n : ''; }
  if (kind === 'bool') return v ? 'Yes' : '';
  var s = String(v);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function cellOut_(c) {
  if (c === null || c === undefined) return '';
  if (typeof c === 'number' || typeof c === 'boolean') return c;
  var s = String(c);
  return (/^[=+\-@]/.test(s) || /^0\d/.test(s)) ? "'" + s : s;
}

/** Column runs to write, leaving out picture columns (Preview) so cell images are never overwritten. */
function writeSegs_(t, X) {
  var skip = {};
  (t.extra || []).forEach(function (h) { var i = X.head.indexOf(h); if (i >= 0) skip[i] = 1; });
  var segs = [], start = -1;
  for (var c = 0; c <= X.head.length; c++) {
    var ok = c < X.head.length && !skip[c];
    if (ok && start < 0) start = c;
    if (!ok && start >= 0) { segs.push([start, c - start]); start = -1; }
  }
  return segs;
}

/** trust: omitted for the server's own writes (uploads, Notion import). 'owner' or 'family' for rows sent by the app.
 *  Columns marked 'keep' (People > Photo; Documents > File ID, File type, Size, Added by, Text in file) are set by the server only:
 *  rows from the app never change them, and family rows can never set them, so a code can't point a document at another Drive file. */
function upsertRows_(ss, t, objs, trust) {
  var X = readTab_(ss, t), sh = X.sh, width = X.head.length;
  var fmts = X.head.map(function (h) {
    for (var i = 0; i < t.cols.length; i++) if (t.cols[i][0] === h) return TEXT_KINDS[t.cols[i][2]] ? '@' : 'General';
    return 'General';
  });
  var segs = writeSegs_(t, X), plain = plainRow_(ss, t, X);
  var full = function (r) { var a = r.slice(0, width); while (a.length < width) a.push(''); return plain(a); };
  var put = function (row1, rows) {
    segs.forEach(function (s) {
      var rg = sh.getRange(row1, s[0] + 1, rows.length, s[1]);
      rg.setNumberFormats(rows.map(function () { return fmts.slice(s[0], s[0] + s[1]); }));
      rg.setValues(rows.map(function (r) { return full(r).slice(s[0], s[0] + s[1]); }));
    });
  };
  var pos = {};
  X.rows.forEach(function (r, i) { var id = String(r[X.idx.id] || '').trim(); if (id && pos[id] == null) pos[id] = i; });
  function toRow(o, base) {
    var row = base ? base.slice() : fmts.map(function () { return ''; });
    while (row.length < width) row.push('');
    t.cols.forEach(function (c) {
      var i = X.idx[c[1]];
      if (i < 0) return;
      if (c[3] === 'keep' && trust && (base || trust === 'family')) return;
      row[i] = toCell_(o[c[1]], c[2]);
    });
    return row;
  }
  var appends = [], appendPos = {}, updated = [];
  objs.forEach(function (o) {
    if (!o.id) o.id = newId_();
    var i = pos[o.id];
    if (i != null) { X.rows[i] = toRow(o, X.rows[i]); updated.push(i); }
    else if (appendPos[o.id] != null) appends[appendPos[o.id]] = toRow(o);
    else { appendPos[o.id] = appends.length; appends.push(toRow(o)); }
  });
  if (updated.length > 12) put(2, X.rows);
  else updated.forEach(function (i) { put(i + 2, [X.rows[i]]); });
  if (appends.length) {
    var start = sh.getLastRow() + 1, need = start + appends.length - 1;
    if (need > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), need - sh.getMaxRows() + 20);
    put(start, appends);
  }
}

function removeWhere_(ss, t, test) {
  var X = readTab_(ss, t), n = X.rows.length;
  if (!n) return 0;
  var info = function (row) { return {id: String(row[X.idx.id] || '').trim(), pid: X.idx.pid >= 0 ? String(row[X.idx.pid] || '').trim() : ''}; };
  var keep = X.rows.filter(function (row) { return !test(info(row)); });
  var removed = n - keep.length;
  if (!removed) return 0;
  var pictures = (t.extra || []).some(function (h) { return X.head.indexOf(h) >= 0; });
  if (removed <= 3 || pictures) {
    for (var i = n - 1; i >= 0; i--) if (test(info(X.rows[i]))) X.sh.deleteRow(i + 2);
  } else {
    var plain = plainRow_(ss, t, X);
    X.sh.getRange(2, 1, n, X.head.length).clearContent();
    if (keep.length) X.sh.getRange(2, 1, keep.length, X.head.length).setValues(keep.map(function (r) { return plain(r.slice(0, X.head.length)); }));
  }
  return removed;
}

/** Returns a function that makes a row read from the Sheet safe to write back: a date or time that Sheets stored as a
 *  real date, in a column the app keeps as text, goes back as text (2026-11-03, 21:30), never as "Tue Nov 03 2026 …". */
function plainRow_(ss, t, X) {
  var tz = ss.getSpreadsheetTimeZone(), kinds = X.head.map(function (h) {
    for (var i = 0; i < t.cols.length; i++) if (t.cols[i][0] === h) return t.cols[i][2];
    return '';
  });
  return function (row) {
    return row.map(function (v, i) {
      if (Object.prototype.toString.call(v) !== '[object Date]' || !TEXT_KINDS[kinds[i]]) return v;
      return Utilities.formatDate(v, tz, kinds[i] === 'time' ? 'HH:mm' : 'yyyy-MM-dd');
    });
  };
}

/** The medicine (on this person's Medicines rows) a Medicine log name refers to, for doses written without a Medicine ID.
 *  Matches only the exact name, or the exact name + strength ("Napa 500" also matches "Napa 500 mg").
 *  Names are compared as words and numbers, so 2.5 mg is never 25 mg, .5 mg is 0.5 mg and 2.50 mg is 2.5 mg.
 *  A different strength, unit or longer brand name never matches, and a tie between different medicines links nothing. */
function matchMed_(p, name, date) {
  var n = medTokens_(name).join(' ');
  if (!n) return null;
  var hits = [];
  p.meds.forEach(function (m) {
    var aT = medTokens_(m.name), sT = medTokens_(m.strength);
    if (!aT.length) return;
    if (sT.length && /^[0-9.]+$/.test(sT[0]) && aT[aT.length - 1] === sT[0]) sT = sT.slice(1);
    var a = aT.join(' '), b = aT.concat(sT).join(' ');
    var level = 0;
    if (n === b && b !== a) level = 3;
    else if (n === a) level = 2;
    else if (b !== a && b.indexOf(n + ' ') === 0 && n.split(' ').length > aT.length && /^[a-z]+( [a-z]+)*$/.test(b.slice(n.length + 1))) level = 3;
    if (!level) return;
    var onDate = (!m.start || !date || m.start <= date) && (!m.end || !date || m.end >= date);
    hits.push({m: m, s: level * 4 + (onDate ? 2 : 0) + (m.status !== 'stopped' ? 1 : 0)});
  });
  if (!hits.length) return null;
  hits.sort(function (x, y) { return y.s - x.s; });
  if (hits.length > 1 && hits[1].s === hits[0].s) return null;
  return hits[0].m;
}

/** A medicine name as lower-case words and numbers: "Bisoprolol 2.50mg" -> ['bisoprolol', '2.5', 'mg'], "1,000" -> '1000', ".5" -> '0.5'. */
function medTokens_(s) {
  var t = String(s || '').toLowerCase().replace(/(\d),(\d{3})(?!\d)/g, '$1$2');
  var out = [], re = /\d*\.\d+|\d+|[a-z]+/g, x;
  while ((x = re.exec(t))) out.push(/^[a-z]+$/.test(x[0]) ? x[0] : String(parseFloat(x[0])));
  return out;
}

function aliasMatch_(name, people) {
  var n = String(name || '').trim().toLowerCase(), rel = ALIAS[n];
  if (rel) { var p = people.filter(function (x) { return x.relation === rel; })[0]; if (p) return p; }
  return people.filter(function (x) { return x.relation && String(x.relation).toLowerCase() === n; })[0] || null;
}

function version_(ss) {
  try { return DriveApp.getFileById(ss.getId()).getLastUpdated().getTime(); } catch (e) { return 0; }
}

function folder_(name) {
  var props = PropertiesService.getScriptProperties(), key = 'FOLDER_' + name;
  var id = props.getProperty(key);
  if (id) { try { var f0 = DriveApp.getFolderById(id); if (!f0.isTrashed()) return f0; } catch (e) {} }
  var f = name === 'root' ? DriveApp.createFolder(APP) : folder_('root').createFolder(name);
  props.setProperty(key, f.getId());
  return f;
}

function subfolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function links_(file) {
  return {name: file.getName(), url: file.getUrl(), download: 'https://drive.google.com/uc?export=download&id=' + file.getId()};
}

function xlsxBlob_(id, name) {
  return UrlFetchApp.fetch('https://docs.google.com/spreadsheets/d/' + id + '/export?format=xlsx',
    {headers: {Authorization: 'Bearer ' + ScriptApp.getOAuthToken()}}).getBlob().setName(name + '.xlsx');
}

function backup_() {
  var ss = getSS_(), tz = ss.getSpreadsheetTimeZone(), folder = folder_('Backups');
  var f = folder.createFile(xlsxBlob_(ss.getId(), APP + ' backup ' + Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH.mm')));
  var files = [], it = folder.getFiles();
  while (it.hasNext()) files.push(it.next());
  files.sort(function (a, b) { return b.getDateCreated().getTime() - a.getDateCreated().getTime(); });
  files.slice(12).forEach(function (x) { x.setTrashed(true); });
  return f;
}

/** Medicines > Type: Prescribed (a doctor wrote it), OTC (bought without a prescription) or Other. Empty stays empty. */
function normType_(v) {
  var s = String(v == null ? '' : v).trim();
  if (!s) return '';
  if (/^(otc|over[\s-]*the[\s-]*counter|self|no prescription|without prescription|pharmacy)/i.test(s)) return 'OTC';
  if (/^(prescri|rx\b|doctor)/i.test(s)) return 'Prescribed';
  return 'Other';
}

function getSettings_() {
  var s = {};
  try { s = JSON.parse(PropertiesService.getScriptProperties().getProperty('SETTINGS') || '{}'); } catch (e) {}
  if (!s.appUrl) s.appUrl = APP_URL;
  if (!s.email) { try { s.email = Session.getEffectiveUser().getEmail(); } catch (e) {} }
  s.hasNotionKey = !!PropertiesService.getScriptProperties().getProperty('NOTION_TOKEN');
  return s;
}

function syncTriggers_(s) {
  var want = {runDailyReminders: !!s.reminders, runWeeklyBackup: !!s.backup}, have = {};
  ScriptApp.getProjectTriggers().forEach(function (tr) {
    var fn = tr.getHandlerFunction();
    if (!(fn in want)) return;
    if (!want[fn] || have[fn]) ScriptApp.deleteTrigger(tr); else have[fn] = true;
  });
  if (want.runDailyReminders && !have.runDailyReminders) ScriptApp.newTrigger('runDailyReminders').timeBased().everyDays(1).atHour(8).create();
  if (want.runWeeklyBackup && !have.runWeeklyBackup) ScriptApp.newTrigger('runWeeklyBackup').timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(3).create();
}

function attrs_(o) {
  var A = DocumentApp.Attribute, a = {};
  if (o.size) a[A.FONT_SIZE] = o.size;
  if (o.bold != null) a[A.BOLD] = o.bold;
  if (o.italic != null) a[A.ITALIC] = o.italic;
  if (o.color) a[A.FOREGROUND_COLOR] = o.color;
  if (o.font) a[A.FONT_FAMILY] = o.font;
  return a;
}

function para_(body, text, style) {
  var st = {size: 10, bold: false, italic: false, color: '#1E2826', font: 'Arial'};
  for (var k in (style || {})) st[k] = style[k];
  var p = body.appendParagraph(String(text == null ? '' : text));
  p.setAttributes(attrs_(st));
  p.setSpacingBefore(st.before != null ? st.before : 0);
  p.setSpacingAfter(st.after != null ? st.after : 4);
  return p;
}

function table_(body, rows, opt) {
  var cells = rows.map(function (r) { return r.map(function (c) { return String(c == null ? '' : c); }); });
  var w = 1; cells.forEach(function (r) { if (r.length > w) w = r.length; });
  cells.forEach(function (r) { while (r.length < w) r.push(''); });
  var t = body.appendTable(cells);
  t.setAttributes(attrs_({size: opt.size || 8.5, font: 'Arial', color: '#1E2826', bold: false}));
  t.setBorderColor(opt.border || '#D6E0DD');
  t.setBorderWidth(opt.borderWidth != null ? opt.borderWidth : 0.5);
  if (opt.header) {
    var hr = t.getRow(0);
    for (var c = 0; c < hr.getNumCells(); c++) {
      var cell = hr.getCell(c);
      cell.setBackgroundColor('#E1F2EE');
      if (cell.getText()) cell.editAsText().setBold(true);
    }
  }
  if (opt.labelCols) {
    for (var r = 0; r < t.getNumRows(); r++) {
      opt.labelCols.forEach(function (ci) {
        if (ci < t.getRow(r).getNumCells()) { var lc = t.getRow(r).getCell(ci); if (lc.getText()) lc.editAsText().setForegroundColor('#5A6B68'); }
      });
    }
  }
  return t;
}

function buildReportDoc_(doc, rep) {
  var body = doc.getBody();
  body.setPageWidth(595.28).setPageHeight(841.89);
  body.setMarginTop(40).setMarginBottom(40).setMarginLeft(42).setMarginRight(42);
  var first = body.getParagraphs()[0];
  first.setText(rep.title || 'Health summary');
  first.setAttributes(attrs_({size: 20, bold: true, color: '#14211F', font: 'Arial'}));
  first.setSpacingAfter(2);
  if (rep.subtitle) para_(body, rep.subtitle, {size: 10, color: '#5A6B68', after: 2});
  (rep.meta || []).forEach(function (m) { para_(body, m, {size: 9, color: '#3D4E4B', after: 0}); });
  para_(body, '', {size: 4, after: 2});
  if (rep.patientRows && rep.patientRows.length) table_(body, rep.patientRows, {size: 9.5, borderWidth: 0, labelCols: [0, 2]});
  if (rep.allergies) para_(body, 'ALLERGIES: ' + rep.allergies, {size: 10.5, bold: true, color: '#9A2A1F', before: 8, after: 4});
  else if (rep.showAllergyLine !== false) para_(body, 'Allergies: none recorded', {size: 9.5, color: '#3D4E4B', before: 8, after: 4});
  (rep.sections || []).forEach(function (s) {
    para_(body, s.title, {size: 13, bold: true, color: '#0B5E53', before: 12, after: 4});
    if (s.text != null) { String(s.text).split('\n').forEach(function (line) { para_(body, line, {size: 10, after: 2}); }); return; }
    if (s.summary) para_(body, s.summary, {size: 9.5, after: 4});
    if (s.items) {
      if (!s.items.length) { para_(body, s.empty || 'Nothing recorded.', {size: 9.5, italic: true, color: '#5A6B68'}); return; }
      s.items.forEach(function (it) {
        para_(body, it.h || '', {size: 11, bold: true, color: '#14211F', before: 6, after: 2});
        String(it.text || '').split('\n').forEach(function (line) { para_(body, line, {size: 10, after: 2}); });
        if (it.meta) para_(body, it.meta, {size: 8.5, italic: true, color: '#5A6B68', after: 6});
      });
      return;
    }
    if (s.rows && s.rows.length) table_(body, [s.head].concat(s.rows), {header: true, size: 8.5});
    else para_(body, s.empty || 'Nothing recorded.', {size: 9.5, italic: true, color: '#5A6B68'});
  });
  if (rep.footer) {
    var f = doc.getFooter() || doc.addFooter();
    var fp = f.appendParagraph(rep.footer);
    fp.setAttributes(attrs_({size: 7.5, color: '#6B7B78', font: 'Arial', bold: false, italic: false}));
  }
}

function newId_() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function isDate_(v) { return Object.prototype.toString.call(v) === '[object Date]'; }

function pad_(n) { n = String(n); return n.length < 2 ? '0' + n : n; }

function addDays_(s, n) {
  var p = s.split('-').map(Number);
  return Utilities.formatDate(new Date(Date.UTC(p[0], p[1] - 1, p[2] + n, 12)), 'UTC', 'yyyy-MM-dd');
}

/* ---------------- access: the owner sees everything; a family code sees only its own people ---------------- */

function isOwner_() {
  if (REMOTE_) return false;   // requests from the installed app always prove who they are with a code
  try {
    var a = Session.getActiveUser().getEmail(), e = Session.getEffectiveUser().getEmail();
    return !!a && !!e && String(a).toLowerCase() === String(e).toLowerCase();
  } catch (x) { return false; }
}

function accessList_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('ACCESS') || '[]'); } catch (e) { return []; }
}

function saveAccess_(list) {
  PropertiesService.getScriptProperties().setProperty('ACCESS', JSON.stringify(list));
}

function ownerEntry_(list) {
  var o = list.filter(function (x) { return x.owner; })[0];
  if (!o) {
    o = {id: 'o' + newId_(), label: 'Owner', owner: true, code: uniqueCode_(list), pids: [], created: new Date().toISOString()};
    list.push(o);
    saveAccess_(list);
  }
  return o;
}

function secret_() {
  var props = PropertiesService.getScriptProperties(), s = props.getProperty('ACCESS_SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('ACCESS_SECRET', s); }
  return s;
}

function sign_(s) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(s, secret_())).replace(/=+$/, '');
}

function normCode_(c) { return String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }

function token_(id, remember) {
  var body = id + '.' + (Date.now() + (remember ? 90 : 1) * 86400000);
  return body + '.' + sign_(body);
}

/** Checks a code someone typed: 8 to 24 letters and numbers (spaces and dashes are ignored), with at least one letter, one number
 *  and 4 different characters. Returns {code, taken}; taken means another code (not selfId) already uses it. */
function chosenCode_(raw, list, selfId) {
  raw = String(raw == null ? '' : raw).trim();
  if (/[^A-Za-z0-9 \-]/.test(raw)) throw new Error('Use only English letters and numbers in the code (spaces and dashes are fine).');
  var c = normCode_(raw);
  if (c.length < 8) throw new Error('The code needs at least 8 letters and numbers.');
  if (c.length > 24) throw new Error('The code can have at most 24 letters and numbers.');
  if (!/[A-Z]/.test(c) || !/[0-9]/.test(c)) throw new Error('Use at least one letter and one number in the code.');
  var seen = {};
  c.split('').forEach(function (ch) { seen[ch] = 1; });
  if (Object.keys(seen).length < 4 || /PASSWORD|QWERTY|12345678|ABCD1234|1234ABCD|ABCDEFGH|MANGO4821/.test(c)) {
    throw new Error('That code is too easy to guess. Mix a word and a number only you would think of.');
  }
  var taken = (list || []).some(function (x) { return x.id !== selfId && normCode_(x.code) === c; });
  return {code: c, taken: taken};
}

function uniqueCode_(list) {
  var abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', taken = {};
  (list || []).forEach(function (x) { taken[normCode_(x.code)] = 1; });
  for (var tries = 0; tries < 20; tries++) {
    var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Math.random() + Date.now());
    var s = '';
    for (var i = 0; i < 8; i++) s += abc.charAt(bytes[i] & 31);
    if (!taken[s]) return s.slice(0, 4) + '-' + s.slice(4);
  }
  throw new Error('Could not make a new code. Try again.');
}

/** Returns {owner: true} or {owner: false, pids: [...], label, email}. Throws "LOCKED" when the caller needs a code. */
function auth_(token) {
  if (isOwner_()) return {owner: true, label: 'Owner'};
  var p = String(token || '').split('.');
  if (p.length === 3 && Number(p[1]) > Date.now() && sign_(p[0] + '.' + p[1]) === p[2]) {
    var a = accessList_().filter(function (x) { return x.id === p[0]; })[0];
    if (a) return a.owner ? {owner: true, label: a.label} : {owner: false, id: a.id, label: a.label, pids: a.pids || [], email: a.email || ''};
  }
  throw new Error('LOCKED: Enter your access code to open these records.');
}

function ownerOnly_(token) {
  var who = auth_(token);
  if (!who.owner) throw new Error('Only the owner can do this.');
  return who;
}

function allows_(who, pid) { return !!who.owner || (!!pid && (who.pids || []).indexOf(String(pid)) >= 0); }

function calledByTrigger_(e) {
  if (isOwner_()) return true;
  var uid = e && e.triggerUid;
  if (!uid) return false;
  return ScriptApp.getProjectTriggers().some(function (t) { return String(t.getUniqueId()) === String(uid); });
}

/** id -> person id, for every row of a tab. */
function rowOwners_(ss, t) {
  var X = readTab_(ss, t), m = {};
  X.rows.forEach(function (r) {
    var id = String(r[X.idx.id] || '').trim();
    if (id) m[id] = X.idx.pid >= 0 ? String(r[X.idx.pid] || '').trim() : '';
  });
  return m;
}

function entriesByType_(entries) {
  var byType = {};
  (entries || []).forEach(function (e) {
    var o = {}; for (var k in e) o[k] = e[k];
    o.date = String(e.at || '').slice(0, 10); o.time = String(e.at || '').slice(11, 16);
    (byType[e.type] = byType[e.type] || []).push(o);
  });
  return byType;
}

/** A family code may only add or change rows of its own people, and may not take over someone else's row by id. */
function checkWrite_(ss, who, payload) {
  var deny = function () { throw new Error('This code can only change its own records.'); };
  (payload.people || []).forEach(function (p) { if (!allows_(who, p.id)) deny(); });
  var check = function (t, items) {
    if (!items || !items.length) return;
    var owners = rowOwners_(ss, t);
    items.forEach(function (o) {
      if (!allows_(who, o.pid)) deny();
      if (o.id && owners[o.id] != null && !allows_(who, owners[o.id])) deny();
    });
  };
  check(MEDS, payload.meds);
  var byType = entriesByType_(payload.entries);
  (payload.entries || []).forEach(function (e) { if (!ENTRY_TABS.some(function (t) { return t.type === e.type; })) deny(); });
  ENTRY_TABS.forEach(function (t) { check(t, byType[t.type]); });
}

function familyReport_(who, rep, opts, base) {
  var doc = DocumentApp.create(base);
  var docId = doc.getId();
  buildReportDoc_(doc, rep);
  doc.saveAndClose();
  var file = DriveApp.getFileById(docId);
  file.moveTo(folder_('Temp'));
  try {
    if (opts.docx) {
      var d = docxBlob_(docId, base);
      return {file: {name: base + '.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', b64: Utilities.base64Encode(d.getBytes())}};
    }
    var pdf = file.getAs(MimeType.PDF).setName(base + '.pdf');
    var out = {file: {name: base + '.pdf', mime: 'application/pdf', b64: Utilities.base64Encode(pdf.getBytes())}};
    if (opts.email) {
      if (!who.email) throw new Error('No email address is saved for this code. Ask the owner to add one.');
      MailApp.sendEmail({to: who.email, subject: rep.emailSubject || rep.title || base, body: rep.emailBody || '', name: APP, attachments: [pdf]});
      out.emailed = who.email;
    }
    return out;
  } finally {
    file.setTrashed(true);
  }
}

function docxBlob_(docId, base) {
  return UrlFetchApp.fetch('https://docs.google.com/document/d/' + docId + '/export?format=docx',
    {headers: {Authorization: 'Bearer ' + ScriptApp.getOAuthToken()}}).getBlob().setName(base + '.docx');
}

/* ---------------- uploads: files, text, pictures in cells ---------------- */

function findPerson_(ss, pid, pname) {
  var P = readTab_(ss, PEOPLE), tz = ss.getSpreadsheetTimeZone(), hit = null;
  P.rows.forEach(function (row) {
    if (hit || isBlank_(row)) return;
    var o = rowToObj_(row, PEOPLE, P.idx, tz);
    if ((pid && o.id === pid) || (!pid && pname && o.name.trim().toLowerCase() === String(pname).trim().toLowerCase())) hit = o;
  });
  return hit;
}

function docRow_(ss, id) {
  var X = readTab_(ss, DOCS), tz = ss.getSpreadsheetTimeZone(), out = null;
  X.rows.forEach(function (row, i) {
    if (out || String(row[X.idx.id] || '').trim() !== String(id)) return;
    out = rowToObj_(row, DOCS, X.idx, tz);
    out.row = i + 2;
  });
  return out;
}

function docEntry_(e) {
  var o = {};
  for (var k in e) if (k !== 'date' && k !== 'time' && k !== 'pname') o[k] = e[k];
  o.type = 'document';
  o.at = e.date + 'T' + (e.time || '12:00');
  return o;
}

function cleanName_(n) {
  n = String(n || 'file').replace(/[\\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  return (n || 'file').slice(0, 120);
}

function fmtSize_(n) {
  if (n >= 1024 * 1024) return (Math.round(n / 104857.6) / 10) + ' MB';
  return Math.max(1, Math.round(n / 1024)) + ' KB';
}

/** Reads the words in a file so any AI reading the Sheet can sort it. Photos and PDFs use Google's text recognition (needs the Drive API service). */
function extractText_(file, mime, name) {
  var out = {text: '', note: '', docUrl: ''};
  try {
    if (/^text\/|csv|json/.test(mime)) {
      out.text = file.getBlob().getDataAsString();
    } else {
      var target = /sheet|excel|spreadsheet/.test(mime) ? MimeType.GOOGLE_SHEETS
        : (/^image\/|pdf|word|document|rtf|opendocument\.text/.test(mime) ? MimeType.GOOGLE_DOCS : '');
      if (!target) return out;
      if (typeof Drive === 'undefined' || !Drive.Files) { out.note = '(Text reading is off: add the Drive API under Services in Apps Script.)'; return out; }
      var tmp = folder_('Temp'), blob = file.getBlob(), id;
      if (Drive.Files.create) id = Drive.Files.create({name: 'Text of ' + name, mimeType: target, parents: [tmp.getId()]}, blob, {fields: 'id'}).id;
      else id = Drive.Files.insert({title: 'Text of ' + name, mimeType: target, parents: [{id: tmp.getId()}]}, blob, {convert: true, ocr: /^image\/|pdf/.test(mime)}).id;
      out.text = target === MimeType.GOOGLE_SHEETS ? sheetText_(id) : DocumentApp.openById(id).getBody().getText();
      var copy = DriveApp.getFileById(id);
      if (out.text.length > 40000) {
        var parents = file.getParents();
        copy.moveTo(parents.hasNext() ? parents.next() : tmp);
        out.docUrl = copy.getUrl();
      } else copy.setTrashed(true);
    }
  } catch (e) {
    out.note = "(The text couldn't be read automatically.)";
  }
  out.text = String(out.text || '').replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (out.text.length > 40000) out.text = out.text.slice(0, 40000) + '\n... (the rest is in the full-text document linked in Notes)';
  return out;
}

function sheetText_(id) {
  return SpreadsheetApp.openById(id).getSheets().map(function (sh) {
    var lr = sh.getLastRow(), lc = sh.getLastColumn();
    if (!lr || !lc) return '';
    return sh.getName() + '\n' + sh.getRange(1, 1, lr, lc).getValues().map(function (r) { return r.join('\t'); }).join('\n');
  }).join('\n\n');
}

/** A small picture for the Preview cell: Drive's own thumbnail, or the photo itself when it is small. */
function previewData_(file, mime) {
  try {
    var t = file.getThumbnail();
    if (t && t.getBytes().length) return 'data:' + (t.getContentType() || 'image/png') + ';base64,' + Utilities.base64Encode(t.getBytes());
  } catch (e) {}
  try {
    if (/^image\/(jpeg|png|gif|webp)/.test(mime)) {
      var b = file.getBlob().getBytes();
      if (b.length <= 1200000) return 'data:' + mime + ';base64,' + Utilities.base64Encode(b);
    }
  } catch (e) {}
  return '';
}

function setPreview_(ss, entryId, dataUrl, alt) {
  var X = readTab_(ss, DOCS), col = X.head.indexOf('Preview');
  if (col < 0) return false;
  for (var i = 0; i < X.rows.length; i++) {
    if (String(X.rows[i][X.idx.id] || '').trim() !== String(entryId)) continue;
    try {
      var img = SpreadsheetApp.newCellImage().setSourceUrl(dataUrl).setAltTextTitle(String(alt || 'Preview').slice(0, 100)).build();
      X.sh.getRange(i + 2, col + 1).setValue(img);
      X.sh.setRowHeight(i + 2, 84);
      return true;
    } catch (e) { return false; }
  }
  return false;
}

/** Fills empty Preview cells for files that got their Drive thumbnail later (PDFs mostly). */
function fillPreviews_(ss, deadline) {
  var props = PropertiesService.getScriptProperties();
  var X = readTab_(ss, DOCS), n = 0;
  X.rows.forEach(function (row) {
    if (Date.now() > deadline) return;
    var fid = String(row[X.idx.fileId] || '').trim(), id = String(row[X.idx.id] || '').trim();
    if (!fid || !id || props.getProperty('PV_' + fid)) return;
    try {
      var f = DriveApp.getFileById(fid), pic = previewData_(f, String(row[X.idx.mime] || f.getMimeType()));
      if (pic && setPreview_(ss, id, pic, String(row[X.idx.title] || ''))) { props.setProperty('PV_' + fid, '1'); n++; }
    } catch (e) {}
  });
  return n;
}

/* ---------------- Notion import: files become Drive files linked from Documents, pages become Google Docs ---------------- */

function notion_(path) {
  var key = PropertiesService.getScriptProperties().getProperty('NOTION_TOKEN');
  if (!key) throw new Error('Add your Notion key first (Sheet & backup > Bring from Notion).');
  for (var attempt = 0; attempt < 4; attempt++) {
    var r = UrlFetchApp.fetch('https://api.notion.com/v1/' + path, {muteHttpExceptions: true,
      headers: {Authorization: 'Bearer ' + key, 'Notion-Version': '2022-06-28'}});
    var code = r.getResponseCode();
    if (code === 429 || code >= 500) { Utilities.sleep(1200 * (attempt + 1)); continue; }
    var j = {}; try { j = JSON.parse(r.getContentText() || '{}'); } catch (e) {}
    if (code !== 200) {
      if (code === 404) throw new Error('Notion can\'t see this page. In Notion, open the page > ••• > Connections > add your connection.');
      throw new Error('Notion said: ' + (j.message || ('error ' + code)));
    }
    return j;
  }
  throw new Error('Notion is busy. Try again in a minute.');
}

function notionChildren_(id) {
  var out = [], cursor = null;
  do {
    var j = notion_('blocks/' + id + '/children?page_size=100' + (cursor ? '&start_cursor=' + encodeURIComponent(cursor) : ''));
    out = out.concat(j.results || []);
    cursor = j.has_more ? j.next_cursor : null;
  } while (cursor);
  return out;
}

function richText_(arr) { return (arr || []).map(function (t) { return t.plain_text || ''; }).join(''); }

function notionImport_(retryFailed, deadline) {
  var ss = getSS_(), sh = ss.getSheetByName(NOTION_TAB);
  if (!sh || sh.getLastRow() < 2) return {done: 0, failed: 0, left: 0, errors: [], note: 'The "Notion import" tab is empty.'};
  ensureTabs_(ss, false);
  var vals = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
  var head = vals[0].map(function (v) { return String(v).trim(); });
  var c = function (h) { return head.indexOf(h); };
  var col = {type: c('Type'), nid: c('Notion ID'), pid: c('Person ID'), pname: c('Person'), date: c('Date'), title: c('Title'), kind: c('Kind'),
    entry: c('Document entry ID'), status: c('Status'), result: c('Result'), link: c('Drive link')};
  if (col.nid < 0 || col.status < 0) throw new Error('The "Notion import" tab is missing its Notion ID or Status column.');
  var tz = ss.getSpreadsheetTimeZone();
  var done = 0, failed = 0, errors = [], left = 0;
  for (var r = 1; r < vals.length; r++) {
    var row = vals[r], status = String(row[col.status] || '');
    if (!String(row[col.nid] || '').trim() || /^done/i.test(status)) continue;
    if (/^failed/i.test(status) && !retryFailed) continue;
    if (Date.now() > deadline) { left++; continue; }
    var item = {type: String(row[col.type] || 'file').toLowerCase(), nid: String(row[col.nid]).trim(), pid: String(row[col.pid] || '').trim(),
      pname: String(row[col.pname] || '').trim(), date: toDate_(row[col.date], tz) || Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd'),
      title: String(row[col.title] || '').trim(), kind: String(row[col.kind] || '').trim(), entry: String(row[col.entry] || '').trim()};
    try {
      var res = item.type === 'page' ? importPage_(ss, item) : importFile_(ss, item);
      sh.getRange(r + 1, col.status + 1).setValue('Done');
      if (col.result >= 0) sh.getRange(r + 1, col.result + 1).setValue(res.note || '');
      if (col.link >= 0) sh.getRange(r + 1, col.link + 1).setValue(res.url || '');
      done++;
    } catch (e) {
      var msg = String((e && e.message) || e).slice(0, 300);
      sh.getRange(r + 1, col.status + 1).setValue('Failed');
      if (col.result >= 0) sh.getRange(r + 1, col.result + 1).setValue(msg);
      errors.push((item.title || item.nid) + ': ' + msg);
      failed++;
    }
  }
  if (Date.now() < deadline) fillPreviews_(ss, deadline);
  SpreadsheetApp.flush();
  return {done: done, failed: failed, left: left, errors: errors.slice(0, 5)};
}

function importFile_(ss, item) {
  var b = notion_('blocks/' + item.nid.replace(/-/g, ''));
  var d = b[b.type] || {};
  var src = d.type === 'external' ? d.external : d.file;
  if (!src || !src.url) throw new Error('This Notion block has no file (' + b.type + ').');
  var resp = UrlFetchApp.fetch(src.url, {muteHttpExceptions: true});
  if (resp.getResponseCode() !== 200) throw new Error('The download failed (' + resp.getResponseCode() + ').');
  var blob = resp.getBlob();
  var bytes = blob.getBytes();
  if (bytes.length > 50 * 1024 * 1024) throw new Error('The file is larger than 50 MB.');
  var name = cleanName_(d.name || decodeURIComponent(String(src.url).split('?')[0].split('/').pop() || '') || item.title || 'file');
  var mime = String(blob.getContentType() || 'application/octet-stream').toLowerCase();
  if (mime === 'application/octet-stream' || mime === 'binary/octet-stream') mime = mimeFromName_(name);
  var person = findPerson_(ss, item.pid, item.pname);
  var file = subfolder_(folder_('Documents'), person ? person.name : 'Unsorted').createFile(Utilities.newBlob(bytes, mime, name));
  var text = extractText_(file, mime, name);
  var prev = item.entry ? docRow_(ss, item.entry) : null;
  var e = prev ? prev : {id: item.entry || newId_(), date: item.date, time: '12:00', title: item.title || name.replace(/\.[^.]+$/, ''), category: item.kind || 'Other', notes: ''};
  delete e.row;
  e.type = 'document';
  e.pid = person ? person.id : (e.pid || item.pid);
  e.pname = person ? person.name : (e.pname || item.pname);
  e.url = file.getUrl();
  e.fileId = file.getId();
  e.mime = mime;
  e.size = fmtSize_(bytes.length);
  e.ocr = text.text || e.ocr || '';
  e.status = e.status || 'Sorted';
  e.by = 'Notion import';
  e.notes = String(e.notes || '').replace(/^Original photo \/ PDF is in Notion:\s*/, 'Copied from Notion: ') + (text.docUrl ? ' Full text: ' + text.docUrl : '');
  if (!/Copied from Notion/.test(e.notes)) e.notes = (e.notes ? e.notes + ' ' : '') + 'Copied from Notion.';
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    upsertRows_(ss, DOCS, [e]);
    SpreadsheetApp.flush();
    var pic = previewData_(file, mime);
    if (pic && setPreview_(ss, e.id, pic, e.title)) PropertiesService.getScriptProperties().setProperty('PV_' + file.getId(), '1');
  } finally { lock.releaseLock(); }
  return {url: file.getUrl(), note: name + (text.text ? ', text read' : '')};
}

function mimeFromName_(n) {
  var ext = String(n).split('.').pop().toLowerCase();
  return {jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', pdf: 'application/pdf',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc: 'application/msword',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls: 'application/vnd.ms-excel', txt: 'text/plain', csv: 'text/csv'}[ext] || 'application/octet-stream';
}

function importPage_(ss, item) {
  var pageId = item.nid.replace(/-/g, '');
  var page = notion_('pages/' + pageId);
  var title = item.title;
  if (!title && page.properties) {
    for (var k in page.properties) if (page.properties[k].type === 'title') title = richText_(page.properties[k].title);
  }
  title = title || 'Notion page';
  var person = findPerson_(ss, item.pid, item.pname);
  var doc = DocumentApp.create(title);
  var body = doc.getBody();
  body.getParagraphs()[0].setText(title).setHeading(DocumentApp.ParagraphHeading.TITLE);
  body.appendParagraph('Copied from Notion on ' + Utilities.formatDate(new Date(), ss.getSpreadsheetTimeZone(), 'yyyy-MM-dd') + '.').setAttributes(attrs_({italic: true}));
  appendNotionBlocks_(body, pageId, 0, {count: 0});
  var text = body.getText();
  doc.saveAndClose();
  var file = DriveApp.getFileById(doc.getId());
  file.moveTo(subfolder_(folder_('Notion pages'), person ? person.name : 'Other'));
  var prev = item.entry ? docRow_(ss, item.entry) : null;
  var e = prev ? prev : {id: item.entry || newId_(), date: item.date, time: '12:00', title: title, category: item.kind || 'Other', notes: ''};
  delete e.row;
  e.type = 'document';
  e.pid = person ? person.id : (e.pid || item.pid);
  e.pname = person ? person.name : (e.pname || item.pname);
  e.url = file.getUrl();
  e.fileId = file.getId();
  e.mime = 'Google Doc';
  e.size = '';
  e.ocr = text.length > 40000 ? text.slice(0, 40000) + '\n... (open the Google Doc for the rest)' : text;
  e.status = e.status || 'Sorted';
  e.by = 'Notion import';
  if (!/Google Doc copy of the Notion page/.test(e.notes || '')) e.notes = ((e.notes || '') + ' Google Doc copy of the Notion page.').trim();
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try { upsertRows_(ss, DOCS, [e]); SpreadsheetApp.flush(); } finally { lock.releaseLock(); }
  return {url: file.getUrl(), note: 'Google Doc made'};
}

/** Writes Notion blocks into a Google Doc: headings, paragraphs, lists, tables, toggles, callouts; files become links. */
function appendNotionBlocks_(body, id, depth, state) {
  var H = DocumentApp.ParagraphHeading;
  notionChildren_(id).forEach(function (b) {
    if (++state.count > 3000) return;
    var t = b.type, d = b[t] || {}, txt = richText_(d.rich_text), recurse = b.has_children;
    switch (t) {
      case 'heading_1': body.appendParagraph(txt).setHeading(H.HEADING1); break;
      case 'heading_2': body.appendParagraph(txt).setHeading(H.HEADING2); break;
      case 'heading_3': body.appendParagraph(txt).setHeading(H.HEADING3); break;
      case 'paragraph': if (txt) body.appendParagraph(txt); break;
      case 'bulleted_list_item':
      case 'to_do':
        body.appendListItem((t === 'to_do' ? (d.checked ? '[x] ' : '[ ] ') : '') + txt).setGlyphType(DocumentApp.GlyphType.BULLET).setNestingLevel(Math.min(depth, 8));
        break;
      case 'numbered_list_item': body.appendListItem(txt).setGlyphType(DocumentApp.GlyphType.NUMBER).setNestingLevel(Math.min(depth, 8)); break;
      case 'toggle': body.appendParagraph(txt).setAttributes(attrs_({bold: true})); break;
      case 'quote': case 'callout': body.appendParagraph((d.icon && d.icon.emoji ? d.icon.emoji + ' ' : '') + txt).setAttributes(attrs_({italic: t === 'quote'})); break;
      case 'code': body.appendParagraph(txt).setAttributes(attrs_({font: 'Courier New'})); break;
      case 'divider': body.appendHorizontalRule(); break;
      case 'table': {
        recurse = false;
        var rows = notionChildren_(b.id).filter(function (r) { return r.type === 'table_row'; }).map(function (r) { return r.table_row.cells.map(richText_); });
        if (rows.length) {
          var w = 1; rows.forEach(function (r) { if (r.length > w) w = r.length; });
          rows.forEach(function (r) { while (r.length < w) r.push(''); });
          var tb = body.appendTable(rows);
          if (d.has_column_header && tb.getNumRows()) { var hr = tb.getRow(0); for (var ci = 0; ci < hr.getNumCells(); ci++) { var hc = hr.getCell(ci); if (hc.getText()) hc.editAsText().setBold(true); } }
        }
        break;
      }
      case 'image': case 'pdf': case 'file': case 'video': case 'audio': {
        var cap = richText_(d.caption) || d.name || '';
        body.appendParagraph('[' + (t === 'image' ? 'Picture' : 'File') + (cap ? ': ' + cap : '') + ' - copy is in Drive > Family Health Record > Documents]').setAttributes(attrs_({italic: true}));
        break;
      }
      case 'child_page': recurse = false; body.appendParagraph('Sub-page: ' + (d.title || '')).setAttributes(attrs_({italic: true})); break;
      case 'child_database': recurse = false; body.appendParagraph('Database: ' + (d.title || '(untitled)') + ' (not copied)').setAttributes(attrs_({italic: true})); break;
      case 'bookmark': case 'embed': case 'link_preview': if (d.url) body.appendParagraph(d.url); break;
      case 'equation': if (d.expression) body.appendParagraph(d.expression); break;
      case 'table_of_contents': case 'breadcrumb': case 'column_list': case 'column': case 'synced_block': break;
      default: if (txt) body.appendParagraph(txt);
    }
    if (recurse) appendNotionBlocks_(body, b.id, t === 'column_list' || t === 'column' || t === 'synced_block' ? depth : depth + 1, state);
  });
}
