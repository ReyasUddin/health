// Minimal in-memory stand-ins for the Google Apps Script services used by Code.gs.
// Unknown methods throw, so typos in Code.gs surface as errors.
const vm = require('vm');
const fs = require('fs');

function strict(name, obj) {
  return new Proxy(obj, {get(t, p) {
    if (p in t) return t[p];
    if (typeof p === 'symbol' || p === 'then' || p === 'toJSON' || p === 'inspect') return undefined;
    throw new Error(`Mock: ${name}.${String(p)} is not implemented (does it exist in Apps Script?)`);
  }});
}

function makeEnv() {
  const log = {mail: [], triggers: [], files: [], docs: [], fetches: [], uploads: []};
  let clock = 1700000000000;
  const lastUpdated = {};
  let idn = 0;
  const nid = p => p + (++idn);
  const sheetsById = {};

  function makeSheet(ss, name) {
    const sh = {name, data: [], fmt: {}, maxRows: 1000, frozen: 0};
    const touch = () => { lastUpdated[ss.id] = ++clock; };
    const cell = (r, c) => (sh.data[r - 1] && sh.data[r - 1][c - 1] !== undefined) ? sh.data[r - 1][c - 1] : '';
    const setCell = (r, c, v) => {
      if (r > sh.maxRows) throw new Error(`Mock: row ${r} is outside the sheet (${sh.maxRows} rows)`);
      while (sh.data.length < r) sh.data.push([]);
      const row = sh.data[r - 1];
      while (row.length < c) row.push('');
      if (typeof v === 'string' && v.charAt(0) === "'") v = v.slice(1);
      else if (typeof v === 'string' && /^=/.test(v)) throw new Error('Mock: a formula was written: ' + v);
      row[c - 1] = v;
    };
    const range = (r, c, nr, nc) => strict('Range', {
      getValues() { const out = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) row.push(cell(r + i, c + j)); out.push(row); } return out; },
      setValues(v) { if (v.length !== nr || v.some(x => x.length !== nc)) throw new Error(`Mock: setValues size ${v.length}x${v[0] && v[0].length} vs range ${nr}x${nc}`); v.forEach((row, i) => row.forEach((x, j) => { if (Object.prototype.toString.call(x) === '[object Date]' || typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean') setCell(r + i, c + j, x); else throw new Error('Mock: bad cell value ' + x); })); touch(); return this; },
      setValue(x) { setCell(r, c, x); touch(); return this; },
      getValue() { return cell(r, c); },
      setNumberFormat(f) { return this; },
      setNumberFormats(f) { if (f.length !== nr || f.some(x => x.length !== nc)) throw new Error('Mock: setNumberFormats size mismatch'); return this; },
      setFontWeight() { return this; }, setBackground() { return this; }, setWrap() { return this; },
      setVerticalAlignment() { return this; }, setFontSize() { return this; },
      clearContent() { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (sh.data[r + i - 1]) setCell(r + i, c + j, ''); touch(); return this; }
    });
    const api = strict('Sheet', {
      _sh: sh,
      getName: () => sh.name, setName(n) { sh.name = n; return api; },
      getLastRow() { for (let i = sh.data.length; i > 0; i--) if ((sh.data[i - 1] || []).some(v => v !== '' && v !== null)) return i; return 0; },
      getLastColumn() { let m = 0; sh.data.forEach(r => { for (let j = r.length; j > 0; j--) if (r[j - 1] !== '' && r[j - 1] !== null) { m = Math.max(m, j); break; } }); return m; },
      getMaxRows: () => sh.maxRows,
      getRange(r, c, nr, nc) { if (!(r >= 1 && c >= 1)) throw new Error('Mock: bad range start ' + r + ',' + c); nr = nr || 1; nc = nc || 1; if (r + nr - 1 > sh.maxRows) throw new Error('Mock: range outside the sheet'); return range(r, c, nr, nc); },
      insertRowsAfter(after, n) { sh.maxRows += n; return api; },
      deleteRow(r) { sh.data.splice(r - 1, 1); sh.maxRows--; touch(); return api; },
      setFrozenRows(n) { sh.frozen = n; return api; },
      autoResizeColumns() { return api; }, setColumnWidth() { return api; }, setRowHeight() { return api; },
      clear() { sh.data = []; touch(); return api; }
    });
    return api;
  }

  function makeSpreadsheet(title) {
    const ss = {id: nid('ss'), title, sheets: []};
    const api = strict('Spreadsheet', {
      _ss: ss,
      getId: () => ss.id, getUrl: () => 'https://docs.google.com/spreadsheets/d/' + ss.id + '/edit',
      getName: () => ss.title,
      getSheets: () => ss.sheets.slice(),
      getSheetByName: n => ss.sheets.find(s => s.getName() === n) || null,
      insertSheet(name, index) { const s = makeSheet(ss, typeof name === 'string' ? name : 'Sheet' + (ss.sheets.length + 1)); if (typeof index === 'number') ss.sheets.splice(index, 0, s); else ss.sheets.push(s); return s; },
      deleteSheet(s) { ss.sheets = ss.sheets.filter(x => x !== s); },
      getSpreadsheetTimeZone: () => 'Asia/Dhaka'
    });
    ss.sheets.push(makeSheet(ss, 'Sheet1'));
    sheetsById[ss.id] = api;
    lastUpdated[ss.id] = ++clock;
    return api;
  }

  const main = makeSpreadsheet('Family Health Record');
  const props = {};
  const folders = {};
  function makeBlob(bytes, mime, name) {
    const b = strict('Blob', {_bytes: bytes, _mime: mime, _name: name, setName(n) { b._name = n; return b; }, getName: () => b._name, getContentType: () => mime,
      getBytes: () => Array.from(bytes), getDataAsString: () => Buffer.from(bytes.map(x => x & 255)).toString('utf8')});
    return b;
  }
  function makeFile(name, mime, bytes) {
    const f = {id: '1Fmock' + String(++idn).padStart(27, '0'), name, mime, trashed: false, created: new Date(++clock), bytes: bytes || [1, 2, 3], text: ''};
    const api = strict('File', {
      getId: () => f.id, getName: () => f.name, getUrl: () => 'https://drive.google.com/file/d/' + f.id + '/view',
      getLastUpdated: () => new Date(lastUpdated[f.id] || f.created.getTime()),
      getAs(m) { return makeBlob([37, 80, 68, 70], m, f.name + '.pdf'); },
      getBlob: () => makeBlob(f.bytes, f.mime, f.name),
      getMimeType: () => f.mime,
      getThumbnail: () => (/pdf/.test(f.mime) ? makeBlob([137, 80, 78, 71], 'image/png', 'thumb.png') : null),
      getParents() { const fo = Object.values(folders).find(x => x._fo.files.some(y => y._f === f)); let used = false; return {hasNext: () => !!fo && !used, next: () => { used = true; return fo; }}; },
      moveTo(folder) { f.folder = folder.getName(); return api; },
      setTrashed(t) { f.trashed = t; return api; },
      getDateCreated: () => f.created, _f: f
    });
    f.api = api;
    log.files.push(f);
    return api;
  }
  function makeFolder(name) {
    const fo = {id: nid('folder'), name, files: [], subs: [], trashed: false};
    const api = strict('Folder', {
      getId: () => fo.id, getName: () => fo.name, getUrl: () => 'https://drive.google.com/drive/folders/' + fo.id,
      isTrashed: () => fo.trashed,
      createFolder(n) { const s = makeFolder(n); fo.subs.push(s); return s; },
      createFile(blob) { const f = makeFile(blob.getName(), blob._mime, blob._bytes); f._f.folder = fo.name; fo.files.push(f); return f; }, _fo: fo,
      getFoldersByName(n) { const list = fo.subs.filter(s => s.getName() === n); let i = 0; return {hasNext: () => i < list.length, next: () => list[i++]}; },
      getFiles() { const list = fo.files.slice(); let i = 0; return {hasNext: () => i < list.length, next: () => list[i++]}; },
      getParents() { const p = Object.values(folders).find(x => x._fo.subs.includes(api)); let used = false; return {hasNext: () => !!p && !used, next: () => { used = true; return p; }}; }
    });
    folders[fo.id] = api;
    return api;
  }
  const attrs = {FONT_SIZE: 'FONT_SIZE', BOLD: 'BOLD', ITALIC: 'ITALIC', FOREGROUND_COLOR: 'FOREGROUND_COLOR', FONT_FAMILY: 'FONT_FAMILY'};
  function checkAttrs(a) { Object.keys(a).forEach(k => { if (!attrs[k]) throw new Error('Mock: unknown attribute ' + k); }); }
  function makePara(text, rec) {
    const p = strict('Paragraph', {
      setText(t) { rec.text = t; return p; }, setAttributes(a) { checkAttrs(a); return p; }, setHeading(h) { if (!h) throw new Error('Mock: heading'); return p; },
      setSpacingBefore() { return p; }, setSpacingAfter() { return p; }
    });
    return p;
  }
  function makeDoc(name) {
    const doc = {id: nid('doc'), name, items: [], closed: false, footer: null};
    const body = strict('Body', {
      getText: () => doc.ocr != null ? doc.ocr : doc.items.map(x => x.p != null ? x.p : x.li != null ? x.li : x.table ? x.table.map(r => r.join(' ')).join(' ') : '').join('\n'),
      appendListItem(t) { if (typeof t !== 'string') throw new Error('Mock: appendListItem needs a string'); doc.items.push({li: t}); const li = strict('ListItem', {setGlyphType(g) { if (!g) throw new Error('Mock: glyph'); return li; }, setNestingLevel(n) { if (n < 0 || n > 8) throw new Error('Mock: nesting'); return li; }, setAttributes(a) { checkAttrs(a); return li; }}); return li; },
      appendHorizontalRule() { doc.items.push({hr: 1}); return {}; },
      setPageWidth() { return body; }, setPageHeight() { return body; }, setMarginTop() { return body; }, setMarginBottom() { return body; }, setMarginLeft() { return body; }, setMarginRight() { return body; },
      getParagraphs() { if (!doc.items.length) doc.items.push({p: ''}); const rec = doc.items[0]; return [makePara('', {set text(t) { rec.p = t; }})]; },
      appendParagraph(t) { if (typeof t !== 'string') throw new Error('Mock: appendParagraph needs a string'); const rec = {p: t}; doc.items.push(rec); return makePara(t, {set text(x) { rec.p = x; }}); },
      appendTable(cells) {
        if (!Array.isArray(cells) || !cells.length) throw new Error('Mock: appendTable needs rows');
        const w = cells[0].length;
        cells.forEach(r => { if (r.length !== w) throw new Error('Mock: table rows differ in length'); r.forEach(c => { if (typeof c !== 'string') throw new Error('Mock: table cell not a string'); }); });
        doc.items.push({table: cells});
        const mkCell = (txt) => { const c = strict('TableCell', {setBackgroundColor() { return c; }, getText: () => txt, editAsText() { const t = strict('Text', {setBold() { return t; }, setForegroundColor() { return t; }}); return t; }}); return c; };
        const t = strict('Table', {setAttributes(a) { checkAttrs(a); return t; }, setBorderColor() { return t; }, setBorderWidth() { return t; }, getNumRows: () => cells.length,
          getRow(i) { const r = strict('TableRow', {getNumCells: () => cells[i].length, getCell: j => mkCell(cells[i][j])}); return r; }});
        return t;
      }
    });
    const api = strict('Document', {
      getId: () => doc.id, getUrl: () => 'https://docs.google.com/document/d/' + doc.id + '/edit',
      getBody: () => { if (doc.closed && !doc.reopened) throw new Error('Mock: document is closed'); return body; },
      saveAndClose() { doc.closed = true; },
      getFooter: () => null,
      addFooter() { const f = strict('FooterSection', {appendParagraph(t) { doc.footer = t; return makePara(t, {}); }}); return f; }
    });
    log.docs.push(doc);
    const file = makeFile(name, 'application/vnd.google-apps.document'); file._f.id = doc.id;
    docsById[doc.id] = {doc, api};
    return api;
  }
  const docsById = {};
  let activeUser = 'owner@example.com';
  const cache = {};
  const fileIndex = () => { const m = {}; log.files.forEach(f => { m[f.id] = f; }); return m; };

  const env = {
    Logger: {log() {}},
    console,
    SpreadsheetApp: strict('SpreadsheetApp', {
      newCellImage() { const img = {}; const b = strict('CellImageBuilder', {setSourceUrl(u) { if (!/^data:image|^https:/.test(u)) throw new Error('Mock: bad image url'); img.url = u; return b; }, setAltTextTitle(t) { img.alt = t; return b; }, build() { if (!img.url) throw new Error('Mock: no url'); return Object.assign({__cellImage: true}, img); }}); return b; },
      getActiveSpreadsheet: () => main, getActive: () => main,
      openById: id => sheetsById[id], create: t => { const s = makeSpreadsheet(t); makeFile(t, 'gsheet')._f.id = s.getId(); return s; }, flush() {}
    }),
    DriveApp: strict('DriveApp', {
      getFileById(id) {
        const f = fileIndex()[id];
        if (f) return f.api;
        if (sheetsById[id]) return strict('File', {getId: () => id, getName: () => 'sheet', getUrl: () => '', getLastUpdated: () => new Date(lastUpdated[id]), getAs: m => makeBlob([1], m, 'x'), moveTo() { return this; }, setTrashed() { return this; }, getDateCreated: () => new Date(1)});
        throw new Error('Mock: no file ' + id);
      },
      createFolder: n => makeFolder(n),
      getFolderById: id => { if (!folders[id]) throw new Error('no folder'); return folders[id]; }
    }),
    DocumentApp: strict('DocumentApp', {create: n => makeDoc(n), openById(id) { const d = docsById[id]; if (!d) throw new Error('Mock: no doc ' + id); d.doc.reopened = true; return d.api; }, Attribute: attrs,
      ParagraphHeading: {TITLE: 'TITLE', HEADING1: 'H1', HEADING2: 'H2', HEADING3: 'H3'}, GlyphType: {BULLET: 'BULLET', NUMBER: 'NUMBER'}}),
    MimeType: {PDF: 'application/pdf', GOOGLE_DOCS: 'application/vnd.google-apps.document', GOOGLE_SHEETS: 'application/vnd.google-apps.spreadsheet'},
    Drive: {Files: {create(meta, blob, opts) {
      if (!meta || !meta.mimeType || !blob) throw new Error('Mock: Drive.Files.create args');
      log.ocr = (log.ocr || 0) + 1;
      const d = makeDoc(meta.name); d.saveAndClose(); docsById[d.getId()].doc.ocr = 'OCR TEXT of ' + blob.getName() + ': Haemoglobin 13.4 g/dL';
      return {id: d.getId()};
    }}},
    CacheService: strict('CacheService', {getScriptCache: () => strict('Cache', {get: k => (k in cache ? cache[k] : null), put(k, v) { cache[k] = String(v); }, remove(k) { delete cache[k]; }})}),
    UrlFetchApp: strict('UrlFetchApp', {fetch(url, o) {
      log.fetches.push(url);
      if (env.__fetch) { const r = env.__fetch(url, o, makeBlob); if (r) return r; }
      if (!o || !o.headers || !/^Bearer /.test(o.headers.Authorization)) throw new Error('Mock: fetch without auth ' + url);
      return {getBlob: () => makeBlob([9], 'application/octet-stream', 'export'), getResponseCode: () => 200};
    }}),
    ScriptApp: strict('ScriptApp', {
      getOAuthToken: () => 'token',
      getProjectTriggers: () => log.triggers.map(t => strict('Trigger', {getHandlerFunction: () => t.fn, getUniqueId: () => t.uid, _t: t})),
      deleteTrigger(tr) { log.triggers = log.triggers.filter(t => t !== tr._t); },
      newTrigger(fn) { const t = {fn}; const b = {timeBased: () => b, everyDays(n) { t.every = n; return b; }, atHour(h) { t.hour = h; return b; }, onWeekDay(d) { t.day = d; return b; }, create() { t.uid = 'trig' + (++idn); log.triggers.push(t); return t; }}; return b; },
      WeekDay: {SUNDAY: 'SUNDAY'}
    }),
    MailApp: strict('MailApp', {sendEmail(o) { if (!o.to || !o.subject) throw new Error('Mock: email needs to and subject'); log.mail.push(o); }}),
    PropertiesService: strict('PropertiesService', {getScriptProperties: () => strict('Properties', {getProperty: k => (k in props ? props[k] : null), setProperty(k, v) { props[k] = String(v); return this; }, deleteProperty(k) { delete props[k]; return this; }})}),
    LockService: strict('LockService', {getScriptLock: () => strict('Lock', {waitLock() {}, tryLock() { return true; }, releaseLock() {}})}),
    ContentService: strict('ContentService', {MimeType: {JSON: 'JSON', TEXT: 'TEXT'}, createTextOutput(t) { if (typeof t !== 'string') throw new Error('Mock: createTextOutput needs a string'); const o = strict('TextOutput', {_text: t, _mime: '', setMimeType(m) { o._mime = m; return o; }, getContent: () => t}); return o; }}),
    Utilities: strict('Utilities', {
      formatDate(d, tz, f) {
        const parts = {}; new Intl.DateTimeFormat('en-GB', {timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false}).formatToParts(d).forEach(p => { parts[p.type] = p.value; });
        const hh = parts.hour === '24' ? '00' : parts.hour;
        return f.replace('yyyy', parts.year).replace('MM', parts.month).replace('dd', parts.day).replace('HH', hh).replace('mm', parts.minute);
      },
      base64Decode: s => Array.from(Buffer.from(s, 'base64')),
      newBlob: (bytes, mime, name) => { log.uploads.push({name, mime, size: bytes.length}); return makeBlob(bytes, mime, name); },
      getUuid: () => require('crypto').randomUUID(),
      base64Encode: b => Buffer.from(b.map(x => x & 255)).toString('base64'),
      base64EncodeWebSafe: b => Buffer.from(b.map(x => x & 255)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      computeHmacSha256Signature: (v, k) => Array.from(require('crypto').createHmac('sha256', k).update(v).digest()).map(x => x > 127 ? x - 256 : x),
      computeDigest: (alg, v) => Array.from(require('crypto').createHash('sha256').update(String(v)).digest()).map(x => x > 127 ? x - 256 : x),
      DigestAlgorithm: {SHA_256: 'SHA_256'},
      sleep() {}
    }),
    Session: strict('Session', {getEffectiveUser: () => ({getEmail: () => 'owner@example.com'}), getActiveUser: () => ({getEmail: () => activeUser}), getScriptTimeZone: () => 'Asia/Dhaka'}),
    HtmlService: {}
  };
  const ctx = vm.createContext(env);
  vm.runInContext(fs.readFileSync(require('path').resolve(__dirname, '..', '..', 'server', 'Code.gs'), 'utf8'), ctx, {filename: 'Code.gs'});
  return {ctx, log, main, props, sheet: n => main.getSheetByName(n), setUser(u) { activeUser = u; }, docsById, env};
}

function hasDate(v) {
  if (v instanceof Date || Object.prototype.toString.call(v) === '[object Date]') return true;
  if (Array.isArray(v)) return v.some(hasDate);
  if (v && typeof v === 'object') return Object.values(v).some(hasDate);
  return false;
}

module.exports = {makeEnv, hasDate};
