const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.resolve(__dirname, '..');
const { makeEnv, hasDate } = require('./gasmock');
const OUT = path.join(ROOT, 'test', 'output', 'owner');
fs.mkdirSync(OUT, {recursive: true});
const XLSX_LIB = require.resolve('xlsx/dist/xlsx.full.min.js');

const E = makeEnv();
const errors = [];
let PAGE = null;
const step = async (name, fn) => { try { await fn(); console.log('OK  ', name); } catch (e) { console.log('FAIL', name, '-', String(e.message).split('\n')[0]); errors.push(name + ': ' + String(e.message).split('\n')[0]); if (PAGE) { try { console.log('   modal:', (await PAGE.evaluate(() => document.querySelector('#modal-root').innerText)).slice(0, 300).replace(/\n/g, ' | ')); await PAGE.screenshot({path: OUT + '/fail.png'}); } catch (x) {} } } };
const rows = tab => { const sh = E.sheet(tab); const lr = sh.getLastRow(); if (lr < 2) return []; const v = sh.getRange(1, 1, lr, sh.getLastColumn()).getValues(); const head = v[0]; return v.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, r[i]]))); };
const callCount = {};

(async () => {
  await step('setup() creates tabs and guide', async () => {
    E.ctx.setup();
    const names = E.main.getSheets().map(s => s.getName());
    const want = ['AI guide', 'People', 'Medicines', 'Symptoms', 'Vitals', 'Exercise', 'Medicine log', 'Doctor visits', 'Lab tests', 'Conditions', 'Vaccinations', 'History', 'Documents', 'Notes', 'Notebook'];
    want.forEach(w => { if (names.indexOf(w) < 0) throw new Error('missing tab ' + w); });
    if (names.indexOf('Sheet1') >= 0) throw new Error('Sheet1 not removed');
    if (names[0] !== 'AI guide') throw new Error('guide not first: ' + names[0]);
  });

  const browser = await chromium.launch();
  const ctx = await browser.newContext({viewport: {width: 1280, height: 900}});
  await ctx.exposeFunction('__gas', (fn, argsJson) => {
    callCount[fn] = (callCount[fn] || 0) + 1;
    const f = E.ctx[fn];
    if (typeof f !== 'function' || /_$/.test(fn)) throw new Error('Script function not found: ' + fn);
    const res = f.apply(null, JSON.parse(argsJson));
    if (hasDate(res)) throw new Error('Return value of ' + fn + ' contains a Date (google.script.run cannot return it)');
    return JSON.stringify(res === undefined ? null : res);
  });
  await ctx.addInitScript(() => {
    const mk = (ok, fail) => new Proxy({}, {get(_, fn) {
      if (fn === 'withSuccessHandler') return h => mk(h, fail);
      if (fn === 'withFailureHandler') return h => mk(ok, h);
      return (...args) => { window.__gas(fn, JSON.stringify(args)).then(r => ok && ok(JSON.parse(r))).catch(e => fail && fail(new Error(String(e && e.message || e).replace(/^Error: /, '')))); };
    }});
    window.google = {script: {run: mk(null, null)}};
    window.__clip = '';
    navigator.clipboard.writeText = async t => { window.__clip = t; };
  });
  await ctx.route('**/*', route => {
    const u = route.request().url();
    if (u.endsWith('xlsx.full.min.js')) return route.fulfill({body: fs.readFileSync(XLSX_LIB), contentType: 'application/javascript'});
    if (u.startsWith('file://')) return route.continue();
    return route.abort();
  });
  const page = await ctx.newPage(); PAGE = page;
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/net::ERR|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
  const idle = async () => { await page.waitForFunction(() => !document.querySelector('.pill-text') || !/Saving/.test(document.querySelector('.pill-text').textContent), null, {timeout: 15000}); await page.waitForTimeout(150); };

  await page.goto('file://' + path.join(ROOT, '..', 'index.html'));
  await page.waitForSelector('.welcome');

  await step('demo writes to the Sheet', async () => {
    await page.click('[data-act=demo]'); await page.waitForSelector('.person-head h1'); await idle();
    if (rows('People').length !== 1) throw new Error('people rows ' + rows('People').length);
    if (rows('Medicines').length !== 4) throw new Error('med rows ' + rows('Medicines').length);
    const s = rows('Symptoms'); if (s.length !== 12) throw new Error('symptom rows ' + s.length);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s[0]['Date']) || !/^\d{2}:\d{2}$/.test(s[0]['Time'])) throw new Error('date/time format ' + s[0]['Date'] + ' ' + s[0]['Time']);
    if (rows('Conditions').length !== 2 || rows('History').length !== 2) throw new Error('history tabs');
  });
  await page.screenshot({path: OUT + '/overview.png', fullPage: true});

  await step('reload reads everything back from the Sheet', async () => {
    const before = await page.evaluate(() => document.querySelectorAll('.list .li').length);
    await page.reload(); await page.waitForSelector('.person-head h1'); await idle();
    const after = await page.evaluate(() => document.querySelectorAll('.list .li').length);
    if (before !== after) throw new Error(`items before ${before} after ${after}`);
  });

  await step('AI rows typed straight into the Sheet appear in the app', async () => {
    const sh = E.sheet('Symptoms');
    const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    const mk = o => head.map(h => (h in o ? o[h] : ''));
    const vmDate = vm.runInContext('new Date(2026, 10, 2, 0, 0)', E.ctx);
    const r1 = mk({'Person': 'Example Patient', 'Date': vmDate, 'Time': '9:30 PM', 'Symptom': 'Dizziness', 'Severity (0-10)': '6', 'Notes': 'written by ChatGPT'});
    const r2 = mk({'Person': 'Ghost', 'Date': '2026-11-02', 'Time': '10:00', 'Symptom': 'Cough', 'Severity (0-10)': 4});
    const r3 = mk({'Person': 'Example Patient', 'Date': '', 'Symptom': 'No date row'});
    const start = sh.getLastRow() + 1;
    sh.getRange(start, 1, 3, head.length).setValues([r1, r2, r3]);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForFunction(() => /Dizziness/.test(document.body.textContent), null, {timeout: 8000});
    const banner = await page.textContent('.banner.warn');
    if (!/2 rows/.test(banner)) throw new Error('review banner: ' + banner);
    const fixed = rows('Symptoms').find(r => r['Symptom'] === 'Dizziness');
    if (!fixed['Entry ID'] || !fixed['Person ID']) throw new Error('IDs not filled in');
  });
  await step('timeline shows the AI row at 21:30', async () => {
    await page.click('[data-act=tab][data-tab=timeline]');
    await page.fill('#tl-q', 'dizziness'); await page.waitForTimeout(100);
    const t = await page.textContent('#tl-list'); if (!/9:30 PM/.test(t)) throw new Error(t.slice(0, 120));
  });

  await step('form add, edit, delete go to the Sheet', async () => {
    await page.click('[data-act=add-entry][data-type=symptom] >> nth=0');
    await page.fill('#f_name', 'Back pain'); await page.fill('#f_severity', '8');
    await page.click('#frm button[type=submit]'); await idle();
    let r = rows('Symptoms').find(x => x['Symptom'] === 'Back pain'); if (!r || r['Severity (0-10)'] !== 8) throw new Error('not added ' + JSON.stringify(r));
    await page.fill('#tl-q', 'back pain'); await page.waitForTimeout(100);
    await page.click('#tl-list .ti'); await page.fill('#f_severity', '3'); await page.click('#frm button[type=submit]'); await idle();
    r = rows('Symptoms').find(x => x['Symptom'] === 'Back pain'); if (r['Severity (0-10)'] !== 3) throw new Error('not updated');
    await page.click('#tl-list .ti'); await page.click('#frm-danger'); await page.click('#cf-ok'); await idle();
    if (rows('Symptoms').some(x => x['Symptom'] === 'Back pain')) throw new Error('not deleted');
  });

  await step('medicines add / stop', async () => {
    await page.click('[data-act=tab][data-tab=meds]');
    await page.click('[data-act=add-med]');
    await page.fill('#f_name', 'Losartan'); await page.fill('#f_strength', '50 mg'); await page.fill('#f_pattern_morning', '1');
    await page.click('#frm button[type=submit]'); await idle();
    const r = rows('Medicines').find(x => x['Medicine'] === 'Losartan'); if (!r || r['Morning'] !== 1) throw new Error('med not saved ' + JSON.stringify(r) + ' err=' + await page.evaluate(() => (document.querySelector('#frm-err')||{}).textContent) + ' modal=' + await page.evaluate(() => document.querySelector('#modal-root').innerHTML.slice(0,300)));
    await page.click('.med:has-text("Losartan") [data-act=stop-med]'); await idle();
    if (rows('Medicines').find(x => x['Medicine'] === 'Losartan')['Status'] !== 'stopped') throw new Error('not stopped');
  });

  await step('history tab: condition + document upload', async () => {
    await page.click('[data-act=tab][data-tab=history]');
    await page.click('[data-act=add-entry][data-type=condition]');
    await page.fill('#f_name', 'Asthma'); await page.click('#frm button[type=submit]'); await idle();
    if (!rows('Conditions').some(x => x['Condition'] === 'Asthma' && x['Status'] === 'Active')) throw new Error('condition');
    await page.click('[data-act=add-entry][data-type=document]');
    await page.fill('#f_title', 'Prescription Nov');
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    fs.writeFileSync(OUT + '/rx.png', png);
    await page.setInputFiles('#f_file_any', OUT + '/rx.png');
    await page.click('#frm button[type=submit]');
    await page.waitForFunction(() => document.getElementById('modal-root').hidden, null, {timeout: 8000}); await idle();
    const d = rows('Documents').find(x => x['Title'] === 'Prescription Nov'); if (!d || !/drive\.google\.com/.test(d['File link'])) throw new Error('doc link ' + JSON.stringify(d));
    if (!E.log.uploads.some(u => u.name === 'rx.png')) throw new Error('upload not called');
    if (d['Status'] !== 'To sort' || !/OCR TEXT of rx\.png/.test(d['Text in file']) || d['Added by'] !== 'Owner') throw new Error('upload row ' + JSON.stringify(d));
    if (!d['Preview'] || !d['Preview'].__cellImage || !/^data:image\/jpeg;base64,/.test(d['Preview'].url)) throw new Error('no preview picture ' + JSON.stringify(d['Preview']));
    await page.waitForSelector('.badge.todo');
  });
  await page.screenshot({path: OUT + '/history.png', fullPage: true});

  await step('notebook: example notes grouped by section, lists and headings shown', async () => {
    await page.click('.chip-person >> nth=0');
    await page.click('[data-act=tab][data-tab=notebook]'); await page.waitForSelector('.nb-sec');
    const secs = await page.$$eval('.nb-sec', els => els.map(e => e.dataset.cat));
    if (secs.join(',') !== 'Diagnosis,Questions') throw new Error('sections ' + secs);
    if (rows('Notebook').length !== 2) throw new Error('demo notebook rows ' + rows('Notebook').length);
    const html = await page.innerHTML('.nb-sec[data-cat=Diagnosis] .nb-body');
    if (!/<ul><li>Medicines taken every day/.test(html) || !/<h4>What helps<\/h4>/.test(html)) throw new Error('formatting ' + html.slice(0, 300));
  });
  await step('notebook: add from the app, saved to the Notebook tab in its section', async () => {
    await page.click('.nb-top [data-act=nb-add]');
    await page.selectOption('#f_category', 'Tests');
    await page.fill('#f_title', 'HbA1c: what the number means');
    await page.fill('#f_text', 'Average sugar over about 3 months.\n\n- Below 7%: usual target\n- 7.6%: still above target');
    await page.fill('#f_source', 'Learned with Claude');
    await page.click('#frm button[type=submit]'); await idle();
    const r = rows('Notebook').find(x => x['Topic'] === 'HbA1c: what the number means');
    if (!r || r['Category'] !== 'Tests' || r['Source'] !== 'Learned with Claude' || !/^Average sugar/.test(r['Details']) || !/^\d{4}-\d{2}-\d{2}$/.test(r['Date']) || r['Person'] !== 'Example Patient') throw new Error('row ' + JSON.stringify(r));
    await page.waitForSelector('.nb-sec[data-cat=Tests] .nb-item[open]');
  });
  await step('notebook: rows an AI writes into the Sheet show up in the right sections', async () => {
    const sh = E.sheet('Notebook'); const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    const mk = o => head.map(h => (h in o ? o[h] : ''));
    sh.getRange(sh.getLastRow() + 1, 1, 2, head.length).setValues([
      mk({'Person': 'Example Patient', 'Date': '2026-12-14', 'Category': 'Diagnoses', 'Topic': 'High blood pressure: why it matters', 'Details': 'What it is:\n• Pressure in the arteries stays high\n• Raises the risk of stroke\n\n**Target:** below 130/80 if the doctor agrees', 'Source': 'Learned with Claude'}),
      mk({'Person': 'Example Patient', 'Date': '2026-12-14', 'Category': 'Red flags', 'Topic': 'Go to hospital at once if', 'Details': '1. Chest pain\n2. Weakness on one side of the body', 'Source': 'Learned with Claude'})]);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForFunction(() => /Go to hospital at once/.test(document.body.textContent), null, {timeout: 8000});
    const secs = await page.$$eval('.nb-sec', els => els.map(e => e.dataset.cat));
    if (secs.join(',') !== 'Diagnosis,Tests,Warning signs,Questions') throw new Error('sections ' + secs);
    await page.click('.nb-item:has-text("High blood pressure: why it matters") summary');
    const html = await page.innerHTML('.nb-item:has-text("High blood pressure: why it matters") .nb-body');
    if (!/<b>Target:<\/b>/.test(html) || !/<li>Raises the risk of stroke<\/li>/.test(html) || !/<h4>What it is<\/h4>/.test(html)) throw new Error('AI note formatting ' + html.slice(0, 300));
    const ol = await page.innerHTML('.nb-item:has-text("Go to hospital at once") .nb-body');
    if (!/<ol><li>Chest pain<\/li><li>Weakness/.test(ol)) throw new Error('numbered list ' + ol.slice(0, 200));
    if (!rows('Notebook').every(x => x['Entry ID'] && x['Person ID'])) throw new Error('IDs not filled in');
    await page.click('[data-act=tab][data-tab=timeline]'); await page.fill('#tl-q', 'stroke'); await page.waitForTimeout(100);
    if (!/No entries match/.test(await page.textContent('#tl-list'))) throw new Error('notebook shown in the timeline');
    await page.fill('#tl-q', ''); await page.click('[data-act=tab][data-tab=notebook]');
  });
  await page.screenshot({path: OUT + '/notebook.png', fullPage: true});
  await step('notebook: search, section filter, open all', async () => {
    await page.fill('#nb-q', 'stroke'); await page.waitForTimeout(100);
    let t = await page.textContent('#nb-list');
    if (!/High blood pressure/.test(t) || /HbA1c: what/.test(t)) throw new Error('search ' + t.slice(0, 200));
    if (!(await page.$('.nb-t mark.hl')) && !/stroke/i.test(await page.textContent('.nb-item[open]'))) throw new Error('match not opened');
    await page.fill('#nb-q', ''); await page.waitForTimeout(100);
    await page.click('[data-act=nb-cat][data-cat=Questions]');
    if ((await page.$$('.nb-sec')).length !== 1) throw new Error('section filter');
    await page.click('[data-act=nb-cat][data-cat=all]');
    await page.click('[data-act=nb-all][data-open="1"]');
    if (await page.$$eval('.nb-item:not([open])', els => els.length)) throw new Error('not all open');
    await page.click('[data-act=nb-all][data-open="0"]');
    if (await page.$$eval('.nb-item[open]', els => els.length)) throw new Error('not all closed');
  });
  await page.setViewportSize({width: 390, height: 844}); await page.click('[data-act=nb-all][data-open="1"]').catch(() => {}); await page.waitForTimeout(150);
  await page.screenshot({path: OUT + '/notebook-mobile.png', fullPage: true});
  await page.click('[data-act=nb-all][data-open="0"]').catch(() => {}); await page.setViewportSize({width: 1280, height: 900});
  await step('notebook: edit and delete go to the Sheet', async () => {
    await page.click('.nb-item:has-text("HbA1c: what the number means") summary');
    await page.click('.nb-item:has-text("HbA1c: what the number means") [data-act=edit-entry]');
    if ((await page.inputValue('#f_category')) !== 'Tests') throw new Error('category not kept in the form');
    await page.fill('#f_title', 'HbA1c: what the result means'); await page.click('#frm button[type=submit]'); await idle();
    if (!rows('Notebook').some(x => x['Topic'] === 'HbA1c: what the result means')) throw new Error('not updated');
    const n = rows('Notebook').length;
    await page.click('.nb-item:has-text("HbA1c: what the result means") [data-act=edit-entry]');
    await page.click('#frm-danger'); await page.click('#cf-ok'); await idle();
    if (rows('Notebook').length !== n - 1 || rows('Notebook').some(x => /^HbA1c: what/.test(x['Topic']))) throw new Error('not deleted');
  });
  await step('notebook: PDF export, copy, questions into the doctor report', async () => {
    await page.click('[data-act=nb-export][data-fmt=pdf]'); await page.waitForSelector('.file-li', {timeout: 8000}); await page.click('.mf [data-close]');
    const doc = E.log.docs.find(d => d.items.some(i => i.p === 'Example Patient: health notebook'));
    if (!doc) throw new Error('no notebook doc');
    const ps = doc.items.map(i => i.p || '');
    if (ps.indexOf('Diagnoses & conditions') < 0 || ps.indexOf('High blood pressure: why it matters') < 0 || ps.indexOf('• Raises the risk of stroke') < 0 || ps.some(x => /\*\*/.test(x))) throw new Error('doc content ' + ps.join(' | ').slice(0, 500));
    if (ps.some(x => /Allergies/i.test(x))) throw new Error('allergy line in the notebook');
    if (ps.indexOf('Warning signs') > ps.indexOf('Questions for the doctor')) throw new Error('section order');
    await page.click('[data-act=nb-copy]');
    const clip = await page.evaluate(() => window.__clip);
    if (!/^EXAMPLE PATIENT: HEALTH NOTEBOOK/.test(clip) || !/WARNING SIGNS/.test(clip) || !/Source: Learned with Claude/.test(clip)) throw new Error('copy ' + clip.slice(0, 200));
    await page.click('[data-act=tab][data-tab=report]'); await page.waitForSelector('#rep-preview .r-head');
    await page.click('[data-act=rep-nbq]');
    const v = await page.inputValue('#rep-reason'); if (!/• Is the HbA1c target 7%\?: Ask at the next visit/.test(v)) throw new Error('reason ' + v);
    await page.click('[data-act=rep-nbq]');
    if ((await page.inputValue('#rep-reason')) !== v) throw new Error('questions added twice');
    await page.check('#rep-inc-notebook');
    if (!/Notebook \(family notes for understanding\)/.test(await page.textContent('#rep-preview'))) throw new Error('notebook not in the report preview');
    await page.uncheck('#rep-inc-notebook'); await page.fill('#rep-reason', '');
  });
  await step('notebook waits for the server update when Code.gs is older', async () => {
    vm.runInContext("BUILD = '9'", E.ctx);
    await page.reload(); await page.waitForSelector('.person-head h1'); await idle();
    await page.click('[data-act=tab][data-tab=notebook]');
    const t = await page.textContent('.tab-body'); if (!/update the server/.test(t)) throw new Error(t.slice(0, 200));
    if (await page.$('[data-act=nb-add]')) throw new Error('add button shown for an old server');
    if (!/server Build 9: update Code\.gs/.test(await page.textContent('.foot'))) throw new Error('footer hint');
    vm.runInContext("BUILD = '10'", E.ctx);
    await page.reload(); await page.waitForSelector('.person-head h1'); await idle();
    await page.click('[data-act=tab][data-tab=notebook]'); await page.waitForSelector('.nb-sec');
  });

  await step('add a person, then a profile photo', async () => {
    await page.click('[data-act=add-person]');
    await page.fill('#f_name', 'Ammu'); await page.selectOption('#f_relation', 'Mother');
    await page.click('#frm button[type=submit]'); await idle();
    const p = rows('People').find(x => x['Name'] === 'Ammu'); if (!p || p['Relation'] !== 'Mother') throw new Error('Ammu ' + JSON.stringify(p));
    await page.click('[data-act=add-entry][data-type=symptom] >> nth=0');
    await page.fill('#f_name', 'Fever'); await page.fill('#f_severity', '6'); await page.click('#frm button[type=submit]'); await idle();
    await page.click('[data-act=add-entry][data-type=vital] >> nth=0');
    await page.fill('#f_temp', '101'); await page.click('#frm button[type=submit]'); await idle();
    if (!rows('Vitals').some(x => x['Person'] === 'Ammu' && x['Temperature'] === 101)) throw new Error('vital');
    await page.click('.hero-photo');
    await page.waitForSelector('#ph-pick', {state: 'attached'});
    if ((await page.getAttribute('#ph-cam', 'accept')) !== 'image/*' || (await page.getAttribute('#ph-cam', 'capture')) === null) throw new Error('camera input');
    await page.setInputFiles('#ph-pick', path.join(ROOT, 'test', 'fixtures', 'face.jpg'));
    await page.waitForFunction(() => document.getElementById('modal-root').hidden, null, {timeout: 10000});
    const row = rows('People').find(x => x['Name'] === 'Ammu');
    if (!/drive\.google\.com/.test(row['Photo']) || !row['Picture'] || !row['Picture'].__cellImage) throw new Error('photo row ' + JSON.stringify(row).slice(0, 300));
    if (!E.log.files.some(f => /Ammu photo\.jpg/.test(f.name))) throw new Error('no Drive file');
    await page.waitForSelector('.hero .av img'); await page.waitForSelector('.chip-person[aria-pressed=true] .av img');
    await page.click('[data-act=edit-profile] >> nth=0'); await page.fill('#f_notes', 'Prefers morning visits'); await page.click('#frm button[type=submit]'); await idle();
    const row2 = rows('People').find(x => x['Name'] === 'Ammu');
    if (row2['Photo'] !== row['Photo'] || row2['Notes'] !== 'Prefers morning visits') throw new Error('photo lost after edit');
    await page.evaluate(() => { for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (/^fhr\.ph\./.test(k)) localStorage.removeItem(k); } });
    await page.reload(); await page.waitForSelector('.person-head h1');
    await page.click('.chip-person:has-text("Ammu")');
    await page.waitForSelector('.hero .av img', {timeout: 8000});
    if (!callCount.api_photos) throw new Error('photo not fetched after reload');
    await page.screenshot({path: OUT + '/photo.png'});
  });

  await step('notebook: a new person starts with an empty notebook that explains how to fill it', async () => {
    await page.click('.chip-person:has-text("Ammu")'); await page.click('[data-act=tab][data-tab=notebook]');
    const t = await page.textContent('.tab-body');
    if (!/No notes yet/.test(t) || !/Put this in Ammu's notebook/.test(t) || !/Warning signs/.test(t)) throw new Error(t.slice(0, 300));
    await page.setViewportSize({width: 390, height: 844}); await page.waitForTimeout(100);
    await page.screenshot({path: OUT + '/notebook-empty.png', fullPage: true});
    await page.setViewportSize({width: 1280, height: 900});
  });
  await step("today's medicines: Take marks the right time of day", async () => {
    await page.click('.chip-person >> nth=0'); await page.click('[data-act=tab][data-tab=overview]');
    const btn = await page.$('.slot:has(.slot-h:text-is("Night")) [data-act=taken][data-slot=night]');
    if (!btn) throw new Error('no night Take button');
    const name = await page.evaluate(b => b.closest('.dose-row').querySelector('.li-title').firstChild.textContent.trim(), btn);
    await btn.click(); await idle();
    const log = rows('Medicine log').filter(x => /Night dose/.test(x['Notes']));
    if (!log.length || log[log.length - 1]['Status'] !== 'Taken') throw new Error('dose row ' + JSON.stringify(log));
    const nightRow = await page.$(`.slot:has(.slot-h:text-is("Night")) .dose-row.done:has-text("${name}")`);
    if (!nightRow) throw new Error('night row not marked taken');
    if (/doses taken/.test(await page.textContent('.ch-sub')) === false) throw new Error('progress text');
  });

  await step('trends tab renders charts', async () => {
    await page.click('.chip-person >> nth=0');
    await page.click('[data-act=tab][data-tab=trends]');
    const n = await page.$$eval('svg.chart', s => s.length); if (n < 4) throw new Error('charts ' + n);
  });
  await page.screenshot({path: OUT + '/trends.png', fullPage: true});

  await step('report exports: PDF, Doc, Word, email, Excel, Sheet', async () => {
    await page.click('[data-act=tab][data-tab=report]'); await page.waitForSelector('#rep-preview .r-head');
    await page.fill('#rep-reason', 'অ্যালার্জি? Headaches worse at night.');
    await page.screenshot({path: OUT + '/report.png', fullPage: true});
    for (const fmt of ['pdf', 'gdoc', 'docx']) {
      await page.click(`[data-act=rep-export][data-fmt=${fmt}]`); await page.waitForSelector('.file-li', {timeout: 8000});
      if (fmt === 'pdf') await page.screenshot({path: OUT + '/export-modal.png'});
      await page.click('.mf [data-close]');
    }
    await page.click('[data-act=rep-email]'); await page.fill('#f_email', 'doctor@example.com'); await page.click('#frm button[type=submit]');
    await page.waitForSelector('.file-li', {timeout: 8000}); await page.click('.mf [data-close]');
    if (!E.log.mail.some(m => m.to === 'doctor@example.com' && m.attachments && m.attachments.length)) throw new Error('email not sent');
    for (const fmt of ['xlsx', 'gsheet']) { await page.click(`[data-act=rep-tables][data-fmt=${fmt}]`); await page.waitForSelector('.file-li', {timeout: 8000}); await page.click('.mf [data-close]'); }
    const doc = E.log.docs.find(d => d.items.some(i => i.p === 'Health summary'));
    if (!doc) throw new Error('no doc built');
    const texts = doc.items.map(i => i.p || '').join('\n');
    if (!/ALLERGIES: Penicillin/.test(texts) || !/অ্যালার্জি/.test(texts)) throw new Error('doc content missing allergy/bengali');
    if (!doc.items.some(i => i.table && i.table[0][0] === 'Medicine')) throw new Error('no medicine table');
  });

  await step('details: emergency card + person Excel', async () => {
    await page.click('[data-act=tab][data-tab=profile]');
    await page.click('[data-act=emergency-card]'); await page.waitForSelector('.file-li', {timeout: 8000}); await page.click('.mf [data-close]');
    const card = E.log.docs.find(d => d.items.some(i => i.p === 'Emergency medical card')); if (!card) throw new Error('no card');
    await page.click('[data-act=person-xlsx]'); await page.waitForSelector('.file-li', {timeout: 8000}); await page.click('.mf [data-close]');
  });

  await step('sheet panel: main Excel, backup, settings + reminders', async () => {
    await page.click('[data-act=open-data]');
    await page.screenshot({path: OUT + '/data-modal.png'});
    await page.click('[data-act=main-xlsx]'); await page.waitForSelector('.file-li', {timeout: 8000}); await page.click('.mf [data-close]');
    await page.click('[data-act=open-data]'); await page.click('[data-act=backup-now]'); await page.waitForSelector('.file-li', {timeout: 8000}); await page.click('.mf [data-close]');
    await page.click('[data-act=open-data]'); await page.check('#set-backup'); await page.check('#set-reminders'); await page.click('[data-act=save-settings]'); await page.waitForTimeout(300);
    const fns = E.log.triggers.map(t => t.fn).sort().join(','); if (fns !== 'runDailyReminders,runWeeklyBackup') throw new Error('triggers ' + fns);
    await page.click('[data-act=save-settings]'); await page.waitForTimeout(200);
    if (E.log.triggers.length !== 2) throw new Error('duplicate triggers ' + E.log.triggers.length);
    // follow-up tomorrow → reminder email
    const tomorrow = new Date(Date.now() + 86400000); const iso = tomorrow.toISOString().slice(0, 10);
    const vsh = E.sheet('Doctor visits'); const head = vsh.getRange(1, 1, 1, vsh.getLastColumn()).getValues()[0];
    vsh.getRange(vsh.getLastRow() + 1, 1, 1, head.length).setValues([head.map(h => ({'Person': 'Ammu', 'Date': '2026-11-01', 'Doctor': 'Dr. Karim', 'Follow-up date': iso}[h] || ''))]);
    const before = E.log.mail.length; E.ctx.runDailyReminders();
    if (E.log.mail.length !== before + 1 || !/Dr\. Karim/.test(E.log.mail[E.log.mail.length - 1].body)) throw new Error('reminder email');
    E.ctx.runWeeklyBackup();
    await page.keyboard.press('Escape');
  });

  await step('import Claude app backup (.json) and Excel', async () => {
    const json = path.join(ROOT, 'test', 'fixtures', 'Family-health-record-backup_2026-11-03.json');
    const xlsx = path.join(ROOT, 'test', 'fixtures', 'Family-health-record_2026-11-03.xlsx');
    const nBefore = rows('People').length, eBefore = rows('Symptoms').length + rows('Vitals').length;
    await page.click('[data-act=open-data]'); await page.setInputFiles('#in-json', json); await page.waitForSelector('#imp-ok'); await page.click('#imp-ok'); await idle();
    if (rows('People').length !== nBefore) throw new Error('same-name people were duplicated');
    if (rows('Symptoms').length + rows('Vitals').length <= eBefore) throw new Error('no entries imported');
    const sBefore = rows('Symptoms').length;
    await page.click('[data-act=open-data]'); await page.setInputFiles('#in-xlsx', xlsx); await page.waitForSelector('#imp-ok');
    const msg = await page.textContent('.confirm p'); console.log('      xlsx import says:', msg.trim());
    await page.click('#imp-ok'); await idle();
    if (rows('Symptoms').length !== sBefore) throw new Error('Excel re-import duplicated rows ' + sBefore + ' -> ' + rows('Symptoms').length);
  });

  await step('delete a person removes all their rows', async () => {
    const pid = rows('People').find(x => x['Name'] === 'Ammu')['Person ID'];
    await page.click('.chip-person:has-text("Ammu")'); await page.click('[data-act=tab][data-tab=profile]');
    await page.click('[data-act=del-profile]'); await page.click('#cf-ok'); await idle();
    for (const t of ['People', 'Symptoms', 'Vitals', 'Doctor visits']) if (rows(t).some(r => r['Person ID'] === pid || r['Person'] === 'Ammu')) throw new Error('left in ' + t);
  });

  await page.setViewportSize({width: 390, height: 844});
  await page.click('.chip-person >> nth=0'); await page.click('[data-act=tab][data-tab=overview]'); await page.waitForTimeout(150);
  await page.screenshot({path: OUT + '/mobile.png'});

  console.log('server calls:', JSON.stringify(callCount));
  console.log('ERRORS:', errors.length ? '\n' + errors.join('\n') : 'none');
  fs.writeFileSync(OUT + '/guide.txt', E.ctx.guideLines_().join('\n'));
  await browser.close();
})();
