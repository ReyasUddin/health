const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const { makeEnv, hasDate } = require('./gasmock');
const OUT = path.join(ROOT, 'test', 'output', 'family');
fs.mkdirSync(OUT, {recursive: true});
const XLSX_LIB = require.resolve('xlsx/dist/xlsx.full.min.js');
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const errors = [];
const step = async (name, fn) => { try { await fn(); console.log('OK  ', name); } catch (e) { console.log('FAIL', name, '-', String(e.message).split('\n')[0]); errors.push(name); } };
const throws = (fn, re, what) => { try { fn(); } catch (e) { if (re && !re.test(e.message)) throw new Error(what + ': wrong error "' + e.message + '"'); return; } throw new Error(what + ': did not refuse'); };

function rows(E, tab) { const sh = E.sheet(tab); const lr = sh.getLastRow(); if (lr < 2) return []; const v = sh.getRange(1, 1, lr, sh.getLastColumn()).getValues(); return v.slice(1).map(r => Object.fromEntries(v[0].map((h, i) => [h, r[i]]))); }

function seed(E) {
  E.ctx.setup();
  const ctx = E.ctx;
  ctx.api_upsert({people: [{id: 'pR', name: 'Karim Example', relation: 'Self'}, {id: 'pA', name: 'Amina', relation: 'Mother'}, {id: 'pS', name: 'Selim Example', relation: 'Brother'}],
    meds: [{id: 'mR', pid: 'pR', pname: 'Karim Example', name: 'Bisopro 2.5 Plus', status: 'active'}, {id: 'mA', pid: 'pA', pname: 'Amina', name: 'Metformin', status: 'active'}],
    entries: [{id: 'eR', type: 'symptom', pid: 'pR', pname: 'Karim Example', at: '2026-11-01T09:00', name: 'Palpitations', severity: 4},
      {id: 'eA', type: 'symptom', pid: 'pA', pname: 'Amina', at: '2026-11-01T10:00', name: 'Heartburn', severity: 5},
      {id: 'dR', type: 'document', pid: 'pR', pname: 'Karim Example', at: '2026-07-10T12:00', title: 'D18 Prescription', url: 'https://notion.so/x'}]}, '');
}

(async () => {
  /* ---------------- server rules ---------------- */
  const E = makeEnv(); seed(E); const C = E.ctx;
  let code, token;
  await step('owner makes a family code', async () => {
    const res = C.api_accessSave({label: 'Ammu', pids: ['pA'], email: 'ammu@example.com'}, '');
    if (res.codes.length !== 1 || !/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(res.codes[0].code)) throw new Error(JSON.stringify(res));
    if (!/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(res.ownerCode) || res.ownerCode === res.codes[0].code) throw new Error('owner code');
    code = res.codes[0].code;
    if (JSON.stringify(E.props).indexOf(code) < 0) throw new Error('code not stored in script properties');
    if (rows(E, 'People').some(r => JSON.stringify(r).indexOf(code) >= 0)) throw new Error('code leaked into the Sheet');
  });
  E.setUser('');
  await step('without a code everything is locked', async () => {
    throws(() => C.api_getAll(''), /LOCKED/, 'getAll');
    throws(() => C.api_version(''), /LOCKED/, 'version');
    throws(() => C.api_upsert({entries: []}, ''), /LOCKED/, 'upsert');
    throws(() => C.setup(), /owner/, 'setup');
  });
  await step('wrong code refused, right code (any case, spaces) works', async () => {
    throws(() => C.api_login('ABCD-EFGH', true), /isn't right/, 'wrong');
    const r = C.api_login('  ' + code.toLowerCase().replace('-', ' ') + ' ', true);
    if (!r.token || r.label !== 'Ammu') throw new Error(JSON.stringify(r));
    token = r.token;
  });
  await step('family sees only their own person', async () => {
    const d = C.api_getAll(token);
    if (hasDate(d)) throw new Error('Date in result');
    if (d.people.map(p => p.id).join() !== 'pA') throw new Error('people ' + d.people.map(p => p.name));
    if (d.entries.some(e => e.pid !== 'pA') || !d.entries.some(e => e.id === 'eA')) throw new Error('entries');
    if (d.people[0].meds.map(m => m.id).join() !== 'mA') throw new Error('meds');
    if (d.sheetUrl || d.folderUrl || Object.keys(d.settings).length || d.review.length) throw new Error('owner info leaked');
    if (d.access.mode !== 'family' || !d.access.canEmail) throw new Error('access ' + JSON.stringify(d.access));
  });
  await step("family can't touch anyone else's rows", async () => {
    throws(() => C.api_upsert({entries: [{id: 'x1', type: 'symptom', pid: 'pR', pname: 'Karim Example', at: '2026-11-02T08:00', name: 'X'}]}, token), /own records/, 'add for other');
    throws(() => C.api_upsert({entries: [{id: 'eR', type: 'symptom', pid: 'pA', pname: 'Amina', at: '2026-11-02T08:00', name: 'stolen'}]}, token), /own records/, 'take over by id');
    throws(() => C.api_upsert({meds: [{id: 'mR', pid: 'pA', pname: 'Amina', name: 'stolen'}]}, token), /own records/, 'take over med');
    throws(() => C.api_upsert({people: [{id: 'pR', name: 'hacked'}]}, token), /own records/, 'edit other person');
    throws(() => C.api_upsert({people: [{id: 'pNew', name: 'New'}]}, token), /own records/, 'add person');
    throws(() => C.api_delete('symptom', 'eR', token), /own records/, 'delete other');
    throws(() => C.api_delete('person', 'pA', token), /owner/, 'delete person');
    if (rows(E, 'Symptoms').find(r => r['Entry ID'] === 'eR')['Symptom'] !== 'Palpitations') throw new Error('row changed');
  });
  await step('family can add, edit and delete their own rows', async () => {
    C.api_upsert({entries: [{id: 'eA2', type: 'vital', pid: 'pA', pname: 'Amina', at: '2026-11-03T08:00', bpSys: 150, bpDia: 95}],
      people: [{id: 'pA', name: 'Amina', relation: 'Mother', allergies: 'None'}]}, token);
    if (!rows(E, 'Vitals').some(r => r['Entry ID'] === 'eA2')) throw new Error('add');
    C.api_delete('vital', 'eA2', token);
    if (rows(E, 'Vitals').some(r => r['Entry ID'] === 'eA2')) throw new Error('delete');
  });
  await step("notebook: family sees and writes only their own person's notebook (Build 10)", async () => {
    E.setUser('owner@example.com');
    C.api_upsert({entries: [{id: 'nR', type: 'learn', pid: 'pR', pname: 'Karim Example', at: '2026-12-14T12:00', category: 'Overview', title: 'Owner-only topic', text: 'x'}]}, '');
    E.setUser('');
    C.api_upsert({entries: [{id: 'nA', type: 'learn', pid: 'pA', pname: 'Amina', at: '2026-12-14T12:00', category: 'Diagnosis', title: 'Reflux: what it is', text: '• acid comes back up', source: 'Learned with Claude'}]}, token);
    const r = rows(E, 'Notebook').find(x => x['Entry ID'] === 'nA');
    if (!r || r['Category'] !== 'Diagnosis' || r['Topic'] !== 'Reflux: what it is' || r['Source'] !== 'Learned with Claude') throw new Error('row ' + JSON.stringify(r));
    const d = C.api_getAll(token);
    if (!d.entries.some(e => e.id === 'nA' && e.type === 'learn' && e.title === 'Reflux: what it is')) throw new Error('own notebook missing');
    if (d.entries.some(e => e.id === 'nR')) throw new Error("someone else's notebook leaked");
    throws(() => C.api_upsert({entries: [{id: 'nX', type: 'learn', pid: 'pR', pname: 'Karim Example', at: '2026-12-14T12:00', title: 'X'}]}, token), /own records/, 'notebook for other');
    throws(() => C.api_upsert({entries: [{id: 'nR', type: 'learn', pid: 'pA', pname: 'Amina', at: '2026-12-14T12:00', title: 'stolen'}]}, token), /own records/, 'take over a notebook row');
    throws(() => C.api_delete('learn', 'nR', token), /own records/, "delete someone else's notebook row");
    C.api_delete('learn', 'nA', token);
    if (rows(E, 'Notebook').some(x => x['Entry ID'] === 'nA') || !rows(E, 'Notebook').some(x => x['Entry ID'] === 'nR')) throw new Error('delete');
  });
  await step('owner-only functions refuse a family code', async () => {
    throws(() => C.api_exportMain(token), /owner/, 'exportMain');
    throws(() => C.api_backupNow(token), /owner/, 'backup');
    throws(() => C.api_saveSettings({email: 'x@y.z'}, token), /owner/, 'settings');
    throws(() => C.api_accessList(token), /owner/, 'accessList');
    throws(() => C.api_accessSave({label: 'x', pids: ['pR']}, token), /owner/, 'accessSave');
    throws(() => C.api_notionImport(true, token), /owner/, 'notion');
    const mails = E.log.mail.length; C.runDailyReminders({}); C.runWeeklyBackup({triggerUid: 'fake'});
    if (E.log.mail.length !== mails) throw new Error('reminder ran from a family call');
  });
  let docId;
  await step('family upload: Drive file, text, picture in the cell, To sort', async () => {
    throws(() => C.api_uploadFile({pid: 'pR', name: 'x.png', mime: 'image/png', b64: PNG}, token), /own records/, 'upload for other');
    throws(() => C.api_uploadFile({pid: 'pA', name: 'big.pdf', mime: 'application/pdf', b64: Buffer.alloc(10 * 1024 * 1024 + 10).toString('base64')}, token), /10 MB/, 'size');
    throws(() => C.api_uploadFile({pid: 'pA', name: 'x.exe', mime: 'application/x-msdownload', b64: PNG}, token), /can't be uploaded/, 'exe');
    const e = C.api_uploadFile({pid: 'pA', name: 'lab.png', mime: 'image/png', b64: PNG, thumb: PNG.slice(0, 40), date: '2026-11-02'}, token);
    docId = e.id;
    if (e.status !== 'To sort' || e.by !== 'Ammu' || !/OCR TEXT/.test(e.ocr) || e.at !== '2026-11-02T' + e.at.slice(11)) throw new Error(JSON.stringify(e));
    const r = rows(E, 'Documents').find(x => x['Entry ID'] === e.id);
    if (!r['Preview'] || !r['Preview'].__cellImage) throw new Error('no picture');
    if (r['Person'] !== 'Amina' || r['File type'] !== 'image/png' || !r['File ID']) throw new Error(JSON.stringify(r));
    const f = E.log.files.find(x => x.id === r['File ID']); if (f.folder !== 'Amina') throw new Error('folder ' + f.folder);
  });
  await step('editing a document row keeps its picture', async () => {
    C.api_upsert({entries: [{id: docId, type: 'document', pid: 'pA', pname: 'Amina', at: '2026-11-02T12:00', title: 'Lab report', status: 'Sorted', ocr: 'x', fileId: rows(E, 'Documents').find(x => x['Entry ID'] === docId)['File ID']}]}, token);
    const r = rows(E, 'Documents').find(x => x['Entry ID'] === docId);
    if (r['Title'] !== 'Lab report' || !r['Preview'] || !r['Preview'].__cellImage) throw new Error(JSON.stringify(r).slice(0, 200));
    // bulk path (more than 12 updates)
    const many = []; for (let i = 0; i < 14; i++) many.push({id: 'bulk' + i, type: 'document', pid: 'pA', pname: 'Amina', at: '2026-10-01T12:00', title: 'B' + i});
    C.api_upsert({entries: many}, token); C.api_upsert({entries: many.map(x => Object.assign({}, x, {title: x.title + '!'}))}, token);
    const r2 = rows(E, 'Documents').find(x => x['Entry ID'] === docId); if (!r2['Preview'] || !r2['Preview'].__cellImage) throw new Error('picture lost on bulk update');
  });
  await step('family opens only their own files', async () => {
    throws(() => C.api_fileData('dR', token), /wasn't found/, 'other file');
    const f = C.api_fileData(docId, token); if (!f.b64 || f.mime !== 'image/png') throw new Error(JSON.stringify(f).slice(0, 100));
  });
  await step('family exports come back as downloads; email goes only to their saved address', async () => {
    const rep = {title: 'Health summary', fileBase: 'Health summary - Amina', sections: [{title: 'Medicines', head: ['A'], rows: [['B']]}]};
    const out = C.api_exportReport(rep, {pdf: true}, token); if (!out.file || out.file.mime !== 'application/pdf' || !out.file.b64) throw new Error(JSON.stringify(out));
    const out2 = C.api_exportReport(rep, {pdf: true, email: 'evil@example.com'}, token);
    if (out2.emailed !== 'ammu@example.com' || E.log.mail[E.log.mail.length - 1].to !== 'ammu@example.com') throw new Error('email to ' + out2.emailed);
    const x = C.api_exportTables('Health record - Amina', [{name: 'Symptoms', rows: [['a', 'b']]}], {xlsx: true}, token); if (!x.file || !x.file.b64) throw new Error('xlsx');
    if (E.log.files.filter(f => /Health summary - Amina|Health record - Amina/.test(f.name) && !f.trashed && f.folder === 'Exports').length) throw new Error('family export left in owner Drive');
  });
  await step('profile photos: Drive + Sheet, kept on edits, only for allowed people', async () => {
    E.setUser('owner@example.com');
    const r = C.api_setPhoto({pid: 'pR', b64: PNG, mime: 'image/png'}, '');
    if (!r.photoId || r.photoId.length < 25 || !/drive\.google\.com/.test(r.photo)) throw new Error(JSON.stringify(r));
    let pr = rows(E, 'People').find(x => x['Person ID'] === 'pR');
    if (pr['Photo'] !== r.photo || !pr['Picture'] || !pr['Picture'].__cellImage) throw new Error('row ' + JSON.stringify(pr).slice(0, 300));
    if (!E.log.files.some(f => f.name === 'Karim Example photo.png' && f.folder === 'Photos')) throw new Error('Drive file ' + JSON.stringify(E.log.files.map(f => [f.name, f.folder])));
    C.api_upsert({people: [{id: 'pR', name: 'Karim Example', relation: 'Self', notes: 'edited'}]}, '');
    pr = rows(E, 'People').find(x => x['Person ID'] === 'pR');
    if (pr['Photo'] !== r.photo || pr['Notes'] !== 'edited' || !pr['Picture'] || !pr['Picture'].__cellImage) throw new Error('photo lost on edit');
    if (C.api_getAll('').people.find(p => p.id === 'pR').photoId !== r.photoId) throw new Error('getAll photoId');
    const r2 = C.api_setPhoto({pid: 'pR', b64: PNG, mime: 'image/png'}, '');
    if (!E.log.files.find(f => f.id === r.photoId).trashed) throw new Error('old photo not trashed');
    E.setUser('');
    throws(() => C.api_setPhoto({pid: 'pR', b64: PNG, mime: 'image/png'}, token), /own records/, 'family photo for someone else');
    throws(() => C.api_setPhoto({pid: 'pR', remove: true}, token), /own records/, 'family removing someone else');
    if (Object.keys(C.api_photos([r2.photoId], token)).length) throw new Error("family got someone else's photo");
    throws(() => C.api_photos([r2.photoId], ''), /LOCKED/, 'photos without code');
    const ra = C.api_setPhoto({pid: 'pA', b64: PNG, mime: 'image/png'}, token);
    const got = C.api_photos([ra.photoId, r2.photoId], token);
    if (!/^data:image\/png;base64,/.test(got[ra.photoId] || '') || got[r2.photoId]) throw new Error('photos ' + Object.keys(got));
    if (C.api_getAll(token).people[0].photoId !== ra.photoId) throw new Error('family getAll photoId');
    throws(() => C.api_setPhoto({pid: 'pA', b64: '', mime: 'image/png'}, token), /empty/, 'empty photo');
    throws(() => C.api_setPhoto({pid: 'pA', b64: PNG, mime: 'application/pdf'}, token), /JPG or PNG/, 'pdf as photo');
    C.api_setPhoto({pid: 'pA', remove: true}, token);
    const pa = rows(E, 'People').find(x => x['Person ID'] === 'pA');
    if (pa['Photo'] !== '' || pa['Picture']) throw new Error('not removed ' + JSON.stringify(pa).slice(0, 200));
  });
  await step('a family code cannot point a document or photo at another Drive file (Build 8.2)', async () => {
    const secret = C.DriveApp.createFolder('Owner private').createFile(C.Utilities.newBlob([1, 2, 3], 'application/pdf', 'bank.pdf'));
    const sid = secret.getId();
    C.api_upsert({entries: [{id: 'dForge', type: 'document', pid: 'pA', pname: 'Amina', at: '2026-11-04T10:00', title: 'Forged', fileId: sid, mime: 'application/pdf', by: 'Owner', ocr: 'x', size: '1 KB'}]}, token);
    const r1 = rows(E, 'Documents').find(r => r['Entry ID'] === 'dForge');
    if (!r1 || r1['File ID'] || r1['Added by'] || r1['Text in file'] || r1['File type'] || r1['Size']) throw new Error('forged columns written ' + JSON.stringify(r1).slice(0, 300));
    throws(() => C.api_fileData('dForge', token), /no file in Drive/, 'forged new row');
    const up = rows(E, 'Documents').find(r => r['Added by'] === 'Ammu' && r['File ID']);
    if (!up) throw new Error('no family upload to edit');
    C.api_upsert({entries: [{id: up['Entry ID'], type: 'document', pid: 'pA', pname: 'Amina', at: '2026-11-04T10:00', title: 'Renamed', fileId: sid, ocr: 'changed', by: 'Owner'}]}, token);
    const r2 = rows(E, 'Documents').find(r => r['Entry ID'] === up['Entry ID']);
    if (r2['File ID'] !== up['File ID'] || r2['Text in file'] !== up['Text in file'] || r2['Added by'] !== 'Ammu' || r2['Title'] !== 'Renamed') throw new Error('existing row changed ' + JSON.stringify(r2).slice(0, 300));
    if (!C.api_fileData(up['Entry ID'], token).b64) throw new Error('own upload no longer opens');
    const sh = E.sheet('Documents'), head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    const rowNo = rows(E, 'Documents').findIndex(r => r['Entry ID'] === 'dForge') + 2;
    sh.getRange(rowNo, head.indexOf('File ID') + 1).setValue(sid);
    throws(() => C.api_fileData('dForge', token), /isn't in the Family Health Record folder/, 'File ID typed into the Sheet');
    E.setUser('owner@example.com');
    if (!C.api_fileData('dForge', '').b64) throw new Error('owner should still open it');
    E.setUser('');
    C.api_upsert({people: [{id: 'pA', name: 'Amina', relation: 'Mother', photo: 'https://drive.google.com/file/d/' + sid + '/view'}]}, token);
    if (rows(E, 'People').find(r => r['Person ID'] === 'pA')['Photo']) throw new Error('family set a Photo link');
    const ph = E.sheet('People'), phead = ph.getRange(1, 1, 1, ph.getLastColumn()).getValues()[0];
    const pRow = rows(E, 'People').findIndex(r => r['Person ID'] === 'pA') + 2;
    ph.getRange(pRow, phead.indexOf('Photo') + 1).setValue('https://drive.google.com/file/d/' + sid + '/view');
    if (Object.keys(C.api_photos([sid], token)).length) throw new Error('family got an outside file as a photo');
    ph.getRange(pRow, phead.indexOf('Photo') + 1).setValue('');
  });
  await step('tampered, expired, deleted or renewed codes stop working', async () => {
    const [id, exp, sig] = token.split('.');
    throws(() => C.api_getAll(id + '.' + (Number(exp) + 99999) + '.' + sig), /LOCKED/, 'tampered expiry');
    throws(() => C.api_getAll(id + '.' + (Date.now() - 1000) + '.' + sig), /LOCKED/, 'expired');
    E.setUser('owner@example.com');
    const list = C.api_accessList('');
    const res = C.api_accessSave({id: list.codes[0].id, label: 'Ammu', pids: ['pA', 'pS'], newCode: true}, '');
    E.setUser('');
    throws(() => C.api_getAll(token), /LOCKED/, 'old token after new code');
    throws(() => C.api_login(code, true), /isn't right/, 'old code');
    const t2 = C.api_login(res.codes[0].code, false).token;
    if (C.api_getAll(t2).people.length !== 2) throw new Error('second person not added');
    E.setUser('owner@example.com'); C.api_accessDelete(res.codes[0].id, ''); E.setUser('');
    throws(() => C.api_getAll(t2), /LOCKED/, 'deleted code');
  });
  await step('owner types their own code; weak or repeated codes are refused', async () => {
    E.setUser('owner@example.com');
    const bad = [['abc12', /at least 8/], ['ABCDEFGHIJ', /one letter and one number/], ['12345678', /one letter and one number/], ['aaaa1111', /too easy/],
      ['password1', /too easy/], ['Ammu@2026', /only English letters/], ['A1' + 'B'.repeat(30), /at most 24/]];
    bad.forEach(([c, re]) => throws(() => C.api_accessSave({label: 'Weak', pids: ['pS'], code: c}, ''), re, 'weak ' + c));
    const res = C.api_accessSave({label: 'Selim', pids: ['pS'], code: ' rose-7419 a '}, '');
    const sh = res.codes.find(c => c.label === 'Selim');
    if (!sh || sh.code !== 'ROSE7419A') throw new Error(JSON.stringify(res.codes));
    throws(() => C.api_accessSave({label: 'Copy', pids: ['pS'], code: 'Rose 7419A'}, ''), /already uses/, 'duplicate');
    throws(() => C.api_accessSave({label: 'Copy', pids: ['pS'], code: res.ownerCode}, ''), /already uses|one letter and one number/, 'owner code reused');
    E.setUser('');
    const t = C.api_login('rose7419a', true).token;
    if (C.api_getAll(t).people.map(p => p.id).join() !== 'pS') throw new Error('typed code opens wrong person');
    E.setUser('owner@example.com');
    C.api_accessSave({id: sh.id, label: 'Selim', pids: ['pS'], code: 'ROSE7419A', email: ''}, '');
    E.setUser('');
    if (C.api_getAll(t).people.length !== 1) throw new Error('unchanged code signed the phone out');
    E.setUser('owner@example.com');
    const r2 = C.api_accessSave({id: sh.id, label: 'Selim', pids: ['pS'], code: ''}, '');
    const sh2 = r2.codes.find(c => c.label === 'Selim');
    if (!/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(sh2.code)) throw new Error('cleared box did not make a random code ' + sh2.code);
    E.setUser('');
    throws(() => C.api_getAll(t), /LOCKED/, 'old phone after code change');
  });
  await step('family member changes their own code', async () => {
    E.setUser('owner@example.com');
    C.api_accessSave({label: 'Rafi', pids: ['pS'], code: 'green tree 7'}, '');
    const made = C.api_accessSave({label: 'Nur', pids: ['pS'], code: 'nur river 88'}, '');
    const ownerCode = made.ownerCode, other = 'Green-Tree-7';
    throws(() => C.api_changeMyCode({current: 'x', next: 'y'}, ''), /owner/, 'owner using family change');
    E.setUser('');
    const phone1 = C.api_login('NURRIVER88', true).token, phone2 = C.api_login('nur-river-88', false).token;
    throws(() => C.api_changeMyCode({current: 'NURRIVER89', next: 'blue lake 42'}, phone1), /current code isn't right/, 'wrong current');
    throws(() => C.api_changeMyCode({current: 'NURRIVER88', next: 'short1'}, phone1), /at least 8/, 'weak new');
    throws(() => C.api_changeMyCode({current: 'NURRIVER88', next: 'nur river 88'}, phone1), /same as your current/, 'same');
    throws(() => C.api_changeMyCode({current: 'NURRIVER88', next: other}, phone1), /can't be used/, 'taken by another');
    throws(() => C.api_changeMyCode({current: 'NURRIVER88', next: ownerCode}, phone1), /can't be used|one letter and one number/, 'owner code');
    throws(() => C.api_changeMyCode({current: 'NURRIVER88', next: 'blue lake 42'}, ''), /LOCKED/, 'no token');
    const r = C.api_changeMyCode({current: 'nur river 88', next: 'Blue Lake 42', remember: true}, phone1);
    if (r.code !== 'BLUELAKE42' || !r.token) throw new Error(JSON.stringify(r));
    if (Number(r.token.split('.')[1]) - Date.now() < 80 * 86400000) throw new Error('remembered phone got a short token');
    if (C.api_getAll(r.token).people.map(p => p.id).join() !== 'pS') throw new Error('new token');
    throws(() => C.api_getAll(phone1), /LOCKED/, 'old token on this phone');
    throws(() => C.api_getAll(phone2), /LOCKED/, 'other phone still open');
    throws(() => C.api_login('NURRIVER88', true), /isn't right/, 'old code');
    if (!C.api_login('bluelake42', false).token) throw new Error('new code login');
    E.setUser('owner@example.com');
    const nur = C.api_accessList('').codes.find(c => c.label === 'Nur');
    if (nur.code !== 'BLUELAKE42' || !nur.changed) throw new Error('owner list ' + JSON.stringify(nur));
    if (rows(E, 'People').some(r => JSON.stringify(r).indexOf('BLUELAKE42') >= 0)) throw new Error('code leaked into the Sheet');
    E.setUser('');
  });
  await step('AI-written doses link by exact name or name + strength only; other strengths and ties stay unlinked (Build 8.2)', async () => {
    E.setUser('owner@example.com');
    C.api_upsert({meds: [{id: 'mA2', pid: 'pA', pname: 'Amina', name: 'Metformin XR', strength: '500 mg', status: 'active'},
      {id: 'mE75', pid: 'pA', pname: 'Amina', name: 'Ecosprin', strength: '75 mg', status: 'active'}, {id: 'mE150', pid: 'pA', pname: 'Amina', name: 'Ecosprin', strength: '150 mg', status: 'active'},
      {id: 'mOld', pid: 'pA', pname: 'Amina', name: 'Napa', strength: '500 mg', status: 'stopped', start: '2025-01-01', end: '2025-01-05'},
      {id: 'mNew', pid: 'pA', pname: 'Amina', name: 'Napa', strength: '500 mg', status: 'active', start: '2026-11-01'}]}, '');
    const sh = E.sheet('Medicine log'); const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    const mk = o => head.map(h => (h in o ? o[h] : ''));
    const names = ['Metformin', 'metformin xr 500mg', 'Napa 500 mg', 'Unknown pill', 'Napa 1000 mg', 'Napa Extend', 'Ecosprin', 'Ecosprin 75', 'Napa 500'];
    sh.getRange(sh.getLastRow() + 1, 1, names.length, head.length).setValues(names.map(n => mk({'Person': 'Amina', 'Date': '2026-11-03', 'Medicine': n, 'Status': 'Taken'})));
    const d = C.api_getAll('');
    const by = n => d.entries.find(e => e.type === 'dose' && e.medName === n);
    const want = 'mA,mA2,mNew,,,,,mE75,mNew';
    const got = names.map(n => (by(n) || {}).medId || '');
    if (got.join() !== want) throw new Error('linked ' + got.join() + ' want ' + want);
    const ids = rows(E, 'Medicine log').filter(r => r['Date'] === '2026-11-03').map(r => r['Medicine ID']);
    if (ids.join() !== want) throw new Error('Sheet cells ' + ids.join());
    const g = C.guideLines_().join('\n');
    if (!/Exception, Medicine log tab/.test(g) || !/sharing Restricted/.test(g) || !/Never start a cell with/.test(g)) throw new Error('guide text');
    E.setUser('');
  });
  await step('dose names keep decimal strengths: 2.5 mg is not 25 mg, .5 mg is not 5 mg (Build 8.3)', async () => {
    E.setUser('owner@example.com');
    C.api_upsert({meds: [{id: 'mBis', pid: 'pA', pname: 'Amina', name: 'Bisoprolol', strength: '2.5 mg', status: 'active'},
      {id: 'mClo', pid: 'pA', pname: 'Amina', name: 'Clonazepam', strength: '5 mg', status: 'active'},
      {id: 'mThy', pid: 'pA', pname: 'Amina', name: 'Thyrox 50', strength: '50 mcg', status: 'active'}]}, '');
    const sh = E.sheet('Medicine log'); const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    const mk = o => head.map(h => (h in o ? o[h] : ''));
    const cases = [['Bisoprolol 25 mg', ''], ['Bisoprolol 2.5 mg', 'mBis'], ['bisoprolol 2.50mg', 'mBis'], ['Bisoprolol 2.5', 'mBis'],
      ['Bisoprolol 2', ''], ['Bisoprolol 2.5 mcg', ''], ['Clonazepam .5 mg', ''], ['Clonazepam 0.5 mg', ''], ['Clonazepam 5 mg', 'mClo'],
      ['Thyrox 50 mcg', 'mThy'], ['Thyrox 50 mg', ''], ['Napa 1,000 mg', '']];
    sh.getRange(sh.getLastRow() + 1, 1, cases.length, head.length).setValues(cases.map(c => mk({'Person': 'Amina', 'Date': '2026-11-04', 'Medicine': c[0], 'Status': 'Taken'})));
    const d = C.api_getAll('');
    const got = cases.map(c => ((d.entries.find(e => e.type === 'dose' && e.medName === c[0]) || {}).medId || ''));
    const want = cases.map(c => c[1]);
    if (got.join() !== want.join()) throw new Error('linked ' + got.join() + ' want ' + want.join());
    const ids = rows(E, 'Medicine log').filter(r => r['Date'] === '2026-11-04').map(r => r['Medicine ID']);
    if (ids.join() !== want.join()) throw new Error('Sheet cells ' + ids.join());
    if (!/2\.5 mg is not 25 mg/.test(C.guideLines_().join('\n'))) throw new Error('guide text');
    E.setUser('');
  });
  await step('20 wrong codes block guessing', async () => {
    for (let i = 0; i < 20; i++) { try { C.api_login('ZZZZ-ZZZ' + (i % 9 + 1), true); } catch (e) {} }
    throws(() => C.api_login('ZZZZ-ZZZZ', true), /Too many/, 'lockout');
  });
  E.setUser('owner@example.com');
  await step('owner deleting a person with pictures removes their rows', async () => {
    C.api_delete('person', 'pA', '');
    if (rows(E, 'Documents').some(r => r['Person ID'] === 'pA')) throw new Error('rows left');
    if (!rows(E, 'Documents').some(r => r['Entry ID'] === 'dR')) throw new Error('other rows removed');
  });

  /* ---------------- Notion import ---------------- */
  await step('Notion import copies files and pages', async () => {
    const N = makeEnv(); seed(N); const NC = N.ctx;
    N.env.__fetch = (url, o, makeBlob) => {
      const json = (code, obj) => ({getResponseCode: () => code, getContentText: () => JSON.stringify(obj), getBlob: () => makeBlob([], 'application/json', 'x')});
      if (/^https:\/\/api\.notion\.com\/v1\//.test(url)) {
        if (o.headers.Authorization !== 'Bearer secret_good') return json(401, {message: 'API token is invalid.'});
        const path = url.replace('https://api.notion.com/v1/', '');
        if (path === 'users/me') return json(200, {name: 'Health importer'});
        if (path === 'blocks/11111111222243338444555555555551') return json(200, {type: 'image', image: {type: 'file', file: {url: 'https://files.example/CamScanner.jpeg?sig=1'}, caption: []}});
        if (path === 'blocks/11111111222243338444555555555552') return json(200, {type: 'pdf', pdf: {type: 'file', file: {url: 'https://files.example/LabResult.pdf?sig=2'}, name: 'LabResult.pdf'}});
        if (path === 'blocks/deadbeef') return json(404, {message: 'Could not find block'});
        if (path === 'pages/11111111222243338444555555555553') return json(200, {properties: {title: {type: 'title', title: [{plain_text: 'Health and Fitness'}]}}});
        if (/^blocks\/11111111222243338444555555555553\/children/.test(path)) return json(200, {has_more: false, results: [
          {id: 'h1', type: 'heading_2', heading_2: {rich_text: [{plain_text: '1. Patient identification'}]}},
          {id: 't1', type: 'table', table: {has_column_header: true}, has_children: true},
          {id: 'b1', type: 'bulleted_list_item', bulleted_list_item: {rich_text: [{plain_text: 'Hypertension'}]}, has_children: true},
          {id: 'tg', type: 'toggle', toggle: {rich_text: [{plain_text: '7.1 Prescription'}]}, has_children: true},
          {id: 'im', type: 'image', image: {caption: [{plain_text: 'D01 · Prescription'}]}},
          {id: 'cd', type: 'child_database', child_database: {title: 'Exercise'}},
          {id: 'dv', type: 'divider', divider: {}}]});
        if (/^blocks\/t1\/children/.test(path)) return json(200, {has_more: false, results: [{type: 'table_row', table_row: {cells: [[{plain_text: 'Field'}], [{plain_text: 'Detail'}]]}}, {type: 'table_row', table_row: {cells: [[{plain_text: 'Blood group'}], [{plain_text: 'A-'}]]}}]});
        if (/^blocks\/b1\/children/.test(path)) return json(200, {has_more: false, results: [{id: 'b2', type: 'bulleted_list_item', bulleted_list_item: {rich_text: [{plain_text: 'BP 145/95'}]}}]});
        if (/^blocks\/tg\/children/.test(path)) return json(200, {has_more: false, results: [{id: 'p1', type: 'paragraph', paragraph: {rich_text: [{plain_text: 'Camlodin 5 mg once daily'}]}}]});
        return json(404, {message: 'unknown ' + path});
      }
      if (/^https:\/\/files\.example\//.test(url)) {
        const isPdf = /pdf/.test(url);
        return {getResponseCode: () => 200, getBlob: () => makeBlob([1, 2, 3, 4], isPdf ? 'application/pdf' : 'image/jpeg', 'x')};
      }
      return null;
    };
    const sh = N.main.insertSheet('Notion import');
    const head = ['Item ID', 'Type', 'Notion ID', 'Person ID', 'Person', 'Date', 'Title', 'Kind', 'Document entry ID', 'Status', 'Result', 'Drive link'];
    sh.getRange(1, 1, 5, head.length).setValues([head,
      ['n1', 'file', '11111111-2222-4333-8444-555555555551', 'pR', 'Karim Example', '2026-07-10', 'D18 Prescription', 'Prescription', 'dR', '', '', ''],
      ['n2', 'file', '11111111-2222-4333-8444-555555555552', 'pR', 'Karim Example', '2026-01-15', 'D12 Anti-HCV', 'Lab report', 'dNew', '', '', ''],
      ['n3', 'file', 'deadbeef', 'pR', 'Karim Example', '2026-01-15', 'Missing', '', '', '', '', ''],
      ['n4', 'page', '11111111-2222-4333-8444-555555555553', 'pR', 'Karim Example', '2026-11-03', 'Karim - patient-held record (Notion copy)', 'Other', 'dPage', '', '', '']]);
    throws(() => NC.api_notionImport(true, ''), /Notion key/, 'no key');
    throws(() => NC.api_setNotionKey('secret_bad', ''), /didn't accept/, 'bad key');
    if (NC.api_setNotionKey('secret_good', '').name !== 'Health importer') throw new Error('key');
    if (!NC.api_getAll('').settings.hasNotionKey) throw new Error('hasNotionKey');
    const r = NC.api_notionImport(true, '');
    if (r.done !== 3 || r.failed !== 1 || r.left !== 0) throw new Error(JSON.stringify(r));
    const st = sh.getRange(2, 10, 4, 3).getValues();
    if (st[0][0] !== 'Done' || st[2][0] !== 'Failed' || !/Connections/.test(st[2][1])) throw new Error(JSON.stringify(st));
    const docs = rows(N, 'Documents');
    const d1 = docs.find(x => x['Entry ID'] === 'dR');
    if (!/drive\.google\.com/.test(d1['File link']) || d1['Title'] !== 'D18 Prescription' || !/OCR TEXT/.test(d1['Text in file']) || d1['Status'] !== 'Sorted' || !d1['Preview'] || !d1['Preview'].__cellImage) throw new Error('d1 ' + JSON.stringify(d1).slice(0, 300));
    const d2 = docs.find(x => x['Entry ID'] === 'dNew');
    if (!d2 || d2['Kind'] !== 'Lab report' || d2['File type'] !== 'application/pdf' || d2['Date'] !== '2026-01-15') throw new Error('d2 ' + JSON.stringify(d2).slice(0, 300));
    const dp = docs.find(x => x['Entry ID'] === 'dPage');
    if (!dp || dp['File type'] !== 'Google Doc' || !/Blood group A-/.test(dp['Text in file']) || !/BP 145\/95/.test(dp['Text in file']) || !/Camlodin/.test(dp['Text in file'])) throw new Error('page ' + JSON.stringify(dp).slice(0, 400));
    const r2 = NC.api_notionImport(false, '');
    if (r2.done !== 0 || r2.failed !== 0) throw new Error('second run redid work ' + JSON.stringify(r2));
    const all = NC.api_getAll('');
    if (all.review.length) throw new Error('review ' + JSON.stringify(all.review));
  });

  /* ---------------- browser: family phone ---------------- */
  const B = makeEnv(); seed(B);
  const famCode = B.ctx.api_accessSave({label: 'Ammu', pids: ['pA'], email: ''}, '').codes[0].code;
  B.setUser('');
  const browser = await chromium.launch();
  const ctx = await browser.newContext({viewport: {width: 412, height: 860}, acceptDownloads: true});
  let Ecur = B;
  await ctx.exposeFunction('__gas', (fn, argsJson) => {
    const f = Ecur.ctx[fn];
    if (typeof f !== 'function' || /_$/.test(fn)) throw new Error('Script function not found: ' + fn);
    const res = f.apply(null, JSON.parse(argsJson));
    if (hasDate(res)) throw new Error('Date in ' + fn);
    return JSON.stringify(res === undefined ? null : res);
  });
  await ctx.addInitScript(() => {
    const mk = (ok, fail) => new Proxy({}, {get(_, fn) {
      if (fn === 'withSuccessHandler') return h => mk(h, fail);
      if (fn === 'withFailureHandler') return h => mk(ok, h);
      return (...args) => { window.__gas(fn, JSON.stringify(args)).then(r => ok && ok(JSON.parse(r))).catch(e => fail && fail(new Error(String(e && e.message || e).replace(/^Error: /, '')))); };
    }});
    window.google = {script: {run: mk(null, null)}};
    window.__clip = ''; navigator.clipboard.writeText = async t => { window.__clip = t; };
  });
  await ctx.route('**/*', route => { const u = route.request().url(); if (u.endsWith('xlsx.full.min.js')) return route.fulfill({body: fs.readFileSync(XLSX_LIB), contentType: 'application/javascript'}); if (u.startsWith('file://') || u.startsWith('blob:') || u.startsWith('data:')) return route.continue(); return route.abort(); });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/net::ERR|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
  const idle = async () => { await page.waitForFunction(() => !document.querySelector('.pill-text') || !/Saving/.test(document.querySelector('.pill-text').textContent), null, {timeout: 15000}); await page.waitForTimeout(200); };
  await page.goto('file://' + path.join(ROOT, '..', 'index.html'));

  await step('family phone shows the lock screen', async () => {
    await page.waitForSelector('#lock-code', {timeout: 8000});
    if (!(await page.evaluate(() => document.getElementById('data-btn').hidden))) throw new Error('menu visible while locked');
    await page.screenshot({path: OUT + '/lock.png'});
  });
  await step('wrong code shows a message, right code opens only their record', async () => {
    await page.fill('#lock-code', 'ABCD-2345'); await page.click('#lock-ok');
    await page.waitForFunction(() => /isn't right/.test(document.getElementById('lock-err').textContent), null, {timeout: 5000});
    await page.fill('#lock-code', famCode.toLowerCase()); await page.click('#lock-ok');
    await page.waitForSelector('.person-head h1', {timeout: 8000});
    const chips = await page.$$eval('.chip-person', els => els.map(e => e.textContent));
    if (chips.length !== 1 || !/Amina/.test(chips[0])) throw new Error('chips ' + chips);
    if (await page.$('[data-act=add-person]')) throw new Error('add person shown');
    if ((await page.textContent('#data-btn')).trim() !== 'Menu') throw new Error('menu label');
    if (!(await page.evaluate(() => localStorage.getItem('fhr.token')))) throw new Error('token not remembered');
  });
  await step('reload stays signed in', async () => {
    await page.reload(); await page.waitForSelector('.person-head h1', {timeout: 8000});
  });
  await step('family uploads a photo with Take photo / Choose file', async () => {
    await page.click('[data-act=add-entry][data-type=document] >> nth=0');
    const cam = await page.getAttribute('#f_file_cam', 'accept'); const any = await page.getAttribute('#f_file_any', 'accept');
    if (cam !== 'image/*' || !/application\/pdf/.test(any) || !/\.docx/.test(any)) throw new Error('accept ' + cam + ' | ' + any);
    if ((await page.getAttribute('#f_file_cam', 'capture')) !== 'environment') throw new Error('camera capture');
    fs.writeFileSync(OUT + '/photo.png', Buffer.from(PNG, 'base64'));
    await page.setInputFiles('#f_file_any', OUT + '/photo.png');
    if (!/photo\.png/.test(await page.textContent('#f_file_name'))) throw new Error('file name not shown');
    await page.click('#frm button[type=submit]');
    await page.waitForFunction(() => document.getElementById('modal-root').hidden, null, {timeout: 10000}); await idle();
    const d = rows(B, 'Documents').find(r => r['Added by'] === 'Ammu');
    if (!d || d['Person'] !== 'Amina' || d['Status'] !== 'To sort' || !d['Preview'] || !d['Preview'].__cellImage) throw new Error(JSON.stringify(d).slice(0, 300));
    await page.waitForSelector('.banner:has-text("waiting to be sorted")');
  });
  await step('family opens the uploaded file inside the app', async () => {
    await page.click('[data-act=tab][data-tab=history]');
    await page.click('[data-act=open-doc]');
    await page.waitForSelector('.doc-view img', {timeout: 8000});
    await page.screenshot({path: OUT + '/docview.png'});
    await page.click('.mf [data-close]');
  });
  await step('report downloads as a PDF on the phone', async () => {
    await page.click('[data-act=tab][data-tab=report]');
    if (await page.$('[data-act=rep-export][data-fmt=gdoc]')) throw new Error('Google Doc button shown to family');
    const [dl] = await Promise.all([page.waitForEvent('download', {timeout: 10000}), page.click('[data-act=rep-export][data-fmt=pdf]')]);
    if (!/\.pdf$/.test(dl.suggestedFilename())) throw new Error(dl.suggestedFilename());
    await page.waitForSelector('[data-act=redownload]'); await page.click('.mf [data-close]');
  });
  await step('family adds a profile photo on the phone', async () => {
    await page.click('.hero-photo');
    await page.setInputFiles('#ph-pick', path.join(ROOT, 'test', 'fixtures', 'face.jpg'));
    await page.waitForFunction(() => document.getElementById('modal-root').hidden, null, {timeout: 10000});
    await page.waitForSelector('.hero .av img');
    const pa = rows(B, 'People').find(x => x['Person ID'] === 'pA');
    if (!/drive\.google\.com/.test(pa['Photo'])) throw new Error('photo not saved');
    await page.screenshot({path: OUT + '/family-photo.png'});
  });
  await step('family changes their own code on the phone', async () => {
    await page.click('#data-btn'); await page.click('[data-act=change-code]');
    await page.fill('#f_current', 'WRONG1234'); await page.fill('#f_next', 'Mango Tree 55'); await page.fill('#f_again', 'mango tree 55');
    await page.click('#frm button[type=submit]');
    try { await page.waitForFunction(() => /isn't right/.test(document.getElementById('frm-err').textContent), null, {timeout: 5000}); }
    catch (e) { await page.screenshot({path: OUT + '/dbg-change.png'}); throw new Error('frm-err=' + await page.evaluate(() => (document.getElementById('frm-err') || {}).textContent) + ' modal=' + await page.evaluate(() => document.getElementById('modal-root').innerText.slice(0, 200))); }
    await page.fill('#f_current', famCode); await page.fill('#f_again', 'mango tree 56');
    await page.click('#frm button[type=submit]');
    await page.waitForFunction(() => /don't match/.test(document.getElementById('frm-err').textContent), null, {timeout: 5000});
    await page.fill('#f_again', 'MANGOTREE55');
    await page.screenshot({path: OUT + '/change-code.png'});
    await page.click('#frm button[type=submit]');
    await page.waitForSelector('#cf-ok', {timeout: 8000});
    const body = await page.textContent('.confirm');
    if (!/MANGOTREE55/.test(body) || await page.$('.confirm [data-close]')) throw new Error('confirm ' + body);
    await page.click('#cf-ok');
    await page.reload(); await page.waitForSelector('.person-head h1', {timeout: 8000});
    throws(() => B.ctx.api_login(famCode, true), /isn't right/, 'old code still works');
    if (!B.ctx.api_login('mangotree55', false).token) throw new Error('new code');
  });
  await step('lock this phone signs out', async () => {
    await page.click('#data-btn'); await page.click('[data-act=lock]'); await page.click('#cf-ok');
    await page.waitForSelector('#lock-code');
    if (await page.evaluate(() => localStorage.getItem('fhr.cache') || sessionStorage.getItem('fhr.cache'))) throw new Error('records kept on the phone after locking');
    if (await page.evaluate(() => localStorage.getItem('fhr.token'))) throw new Error('token kept');
  });

  /* ---------------- browser: owner panel ---------------- */
  await step('owner: family access panel makes and shares a code', async () => {
    const O = makeEnv(); seed(O); Ecur = O;
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await page.goto('file://' + path.join(ROOT, '..', 'index.html')); await page.waitForSelector('.person-head h1', {timeout: 8000});
    await page.click('#data-btn'); await page.waitForSelector('#acc-box .hint');
    await page.fill('#fam-url', 'https://script.google.com/macros/s/ABC/exec'); await page.click('[data-act=save-family-url]'); await page.waitForTimeout(300);
    await page.click('[data-act=acc-new]');
    await page.fill('#f_label', 'Ammu'); await page.check('input[name=f_pids][value=pA]'); await page.check('input[name=f_pids][value=pS]');
    await page.fill('#f_code', 'abc');
    await page.click('#frm button[type=submit]');
    await page.waitForFunction(() => /at least 8/.test(document.getElementById('frm-err').textContent), null, {timeout: 5000});
    await page.fill('#f_code', '');
    await page.click('#frm button[type=submit]');
    await page.waitForSelector('.acc-li', {timeout: 8000});
    await page.click('[data-act=acc-new]');
    await page.fill('#f_label', 'Selim'); await page.check('input[name=f_pids][value=pS]'); await page.fill('#f_code', 'river 2004 s');
    await page.click('#frm button[type=submit]');
    await page.waitForFunction(() => /RIVER2004S/.test(document.getElementById('acc-box').textContent), null, {timeout: 8000});
    await page.click('[data-act=acc-edit] >> nth=1');
    if ((await page.inputValue('#f_code')) !== 'RIVER2004S') throw new Error('edit form code ' + await page.inputValue('#f_code'));
    await page.keyboard.press('Escape');
    await page.click('#data-btn'); await page.waitForSelector('.acc-li', {timeout: 8000});
    const txt = await page.textContent('.acc-li'); if (!/Amina, Selim Example/.test(txt)) throw new Error(txt);
    await page.click('[data-act=acc-share]'); await page.waitForTimeout(100);
    const c = await page.evaluate(() => window.__clip);
    if (c.indexOf('https://reyasuddin.github.io/health/#link=' + encodeURIComponent('https://script.google.com/macros/s/ABC/exec')) < 0 || !/[A-Z2-9]{4}-[A-Z2-9]{4}/.test(c)) throw new Error(c);
    await page.screenshot({path: OUT + '/owner-panel.png', fullPage: true});
  });

  await browser.close();
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'ALL PASSED');
})();
