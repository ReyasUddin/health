// The installed app (GitHub Pages) talking to Code.gs through doPost: connect, medicine history and types,
// offline saving, the copy kept on the phone, family codes and the server's date safety.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const REPO = path.resolve(ROOT, '..');
const { makeEnv, hasDate } = require('./gasmock');
const OUT = path.join(ROOT, 'test', 'output', 'github');
fs.mkdirSync(OUT, {recursive: true});

const APP = 'https://reyasuddin.github.io/health/';
const EXEC = 'https://script.google.com/macros/s/TESTDEPLOYMENT/exec';
const errors = [];
let PAGE = null;
const step = async (name, fn) => { try { await fn(); console.log('OK  ', name); } catch (e) { console.log('FAIL', name, '-', String(e.message).split('\n')[0]); errors.push(name); if (PAGE) { try { console.log('   status:', await PAGE.evaluate(() => document.querySelector('#status').textContent + ' | queue ' + (localStorage.getItem('fhr.queue') || sessionStorage.getItem('fhr.queue') || '-').slice(0, 300) + ' | modal ' + document.querySelector('#modal-root').innerText.slice(0, 200).replace(/\n/g, ' '))); await PAGE.screenshot({path: OUT + '/fail-' + errors.length + '.png'}); } catch (x) {} } } };
const rows = (E, tab) => { const sh = E.sheet(tab); const lr = sh.getLastRow(); if (lr < 2) return []; const v = sh.getRange(1, 1, lr, sh.getLastColumn()).getValues(); return v.slice(1).map(r => Object.fromEntries(v[0].map((h, i) => [h, r[i]]))); };
const iso = d => d.toISOString().slice(0, 10);
const daysAgo = n => { const d = new Date(Date.now() + 6 * 3600000); d.setUTCDate(d.getUTCDate() - n); return iso(d); };

function seed(E) {
  E.ctx.setup();
  E.ctx.api_upsert({people: [{id: 'pK', name: 'Karim Example', relation: 'Self'}, {id: 'pA', name: 'Amina Example', relation: 'Mother'}],
    meds: [
      {id: 'mCal', pid: 'pK', pname: 'Karim Example', name: 'Calcium D', form: 'Capsule', morning: 1, noon: 0, night: 1, start: daysAgo(20), prescribedBy: 'Dr. Example (Dermatology)', status: 'active'},
      {id: 'mCet', pid: 'pK', pname: 'Karim Example', name: 'Cetirizine', strength: '10 mg', schedule: 'At night when itchy', prescribedBy: 'OTC', status: 'active'},
      {id: 'mOld', pid: 'pK', pname: 'Karim Example', name: 'Omeprazole', strength: '20 mg', morning: 1, noon: 0, night: 1, start: daysAgo(120), end: daysAgo(90), prescribedBy: 'Prof. Dr. Example', status: 'stopped'},
      {id: 'mUndated', pid: 'pK', pname: 'Karim Example', name: 'Amoxicillin 500 mg', schedule: '5 tablets in total', prescribedBy: 'Self', status: 'stopped'},
      {id: 'mMom', pid: 'pA', pname: 'Amina Example', name: 'Metformin', strength: '500 mg', morning: 1, noon: 0, night: 1, start: daysAgo(300), status: 'active', type: 'Prescribed'}],
    entries: [
      {id: 'd1', type: 'dose', pid: 'pK', pname: 'Karim Example', at: daysAgo(3) + 'T08:00', medId: 'mCal', medName: 'Calcium D', status: 'Taken', notes: 'Morning dose'},
      {id: 'd2', type: 'dose', pid: 'pK', pname: 'Karim Example', at: daysAgo(3) + 'T21:00', medId: 'mCal', medName: 'Calcium D', status: 'Taken', notes: 'Night dose'},
      {id: 'd3', type: 'dose', pid: 'pK', pname: 'Karim Example', at: daysAgo(2) + 'T21:00', medId: 'mCal', medName: 'Calcium D', status: 'Skipped', notes: 'Night dose'},
      {id: 'd4', type: 'dose', pid: 'pK', pname: 'Karim Example', at: daysAgo(1) + 'T23:30', medId: 'mCet', medName: 'Cetirizine 10 mg', status: 'Taken'},
      {id: 'd5', type: 'dose', pid: 'pK', pname: 'Karim Example', at: daysAgo(100) + 'T09:00', medId: 'mOld', medName: 'Omeprazole 20 mg', status: 'Taken'},
      {id: 'd6', type: 'dose', pid: 'pK', pname: 'Karim Example', at: daysAgo(5) + 'T10:00', medId: '', medName: 'Paracetamol', status: 'Taken'},
      {id: 's1', type: 'symptom', pid: 'pA', pname: 'Amina Example', at: daysAgo(1) + 'T10:00', name: 'Heartburn', severity: 5}]}, '');
  return E.ctx.api_accessList('').ownerCode;
}

(async () => {
  /* ---------------- server: the request door ---------------- */
  const E = makeEnv(); const ownerCode = seed(E); const C = E.ctx;
  const post = o => JSON.parse(C.doPost({postData: {contents: typeof o === 'string' ? o : JSON.stringify(o)}}).getContent());
  await step('doPost answers only the app functions, and needs a code', async () => {
    const p = post({fn: 'api_ping'}); if (!p.ok || p.r.build !== '10') throw new Error(JSON.stringify(p));
    for (const fn of ['setup', 'readAll_', 'auth_', 'constructor', 'toString', '__proto__', 'runWeeklyBackup', 'doGet', 'eval']) { const r = post({fn}); if (r.ok || !/Unknown request/.test(r.e)) throw new Error(fn + ' ' + JSON.stringify(r)); }
    if (!/could not be read/.test(post('{not json').e)) throw new Error('bad json');
    if (!/LOCKED/.test(post({fn: 'api_getAll'}).e)) throw new Error('no token');
    const L = post({fn: 'api_login', a: [ownerCode, true]}); if (!L.ok || !L.r.owner) throw new Error(JSON.stringify(L));
    const d = post({fn: 'api_getAll', t: L.r.token}); if (!d.ok || d.r.access.mode !== 'owner' || d.r.people.length !== 2) throw new Error('owner getAll');
    E.setUser('owner@example.com');
    const f = post({fn: 'api_getAll', t: ''}); if (f.ok) throw new Error('a request from the web must never count as the owner without a code');
  });
  await step('Medicines tab gets a Type column; the AI guide explains it', async () => {
    const head = E.sheet('Medicines').getRange(1, 1, 1, E.sheet('Medicines').getLastColumn()).getValues()[0];
    if (head[head.length - 1] !== 'Type') throw new Error(head.join('|'));
    const guide = E.sheet('AI guide').getRange(1, 1, 60, 1).getValues().map(r => r[0]).join('\n');
    if (!/Type \(Medicines\): Prescribed, OTC, Other/.test(guide) || !/OTC when it was bought without a prescription/.test(guide)) throw new Error('guide');
    const d = C.api_getAll('');
    const k = d.people.find(p => p.id === 'pK');
    if (k.meds.find(m => m.id === 'mMom') || d.people.find(p => p.id === 'pA').meds[0].type !== 'Prescribed') throw new Error('type read');
  });
  await step('long upload text is trimmed for the phone, kept whole in the Sheet', async () => {
    const big = 'x'.repeat(5000);
    C.api_upsert({entries: [{id: 'docBig', type: 'document', pid: 'pK', pname: 'Karim Example', at: daysAgo(1) + 'T12:00', title: 'Long', ocr: big, status: 'To sort'}]}, '');
    const d = C.api_getAll('');
    const e = d.entries.find(x => x.id === 'docBig');
    if (e.ocr.length !== 300 || e.ocrLen !== 5000) throw new Error('trim ' + e.ocr.length);
    C.api_upsert({entries: [Object.assign({}, e, {title: 'Long (edited)'})]}, '');
    if (rows(E, 'Documents').find(r => r['Entry ID'] === 'docBig')['Text in file'].length !== 5000) throw new Error('the full text was cut in the Sheet');
  });
  await step('dates Sheets stored as real dates stay YYYY-MM-DD when many rows are rewritten', async () => {
    const sh = E.sheet('Medicines'), head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0], col = head.indexOf('Started') + 1;
    sh.getRange(2, col).setValue(new Date(Date.UTC(2026, 6, 10, 0, 0)));
    const d = C.api_getAll('');
    const meds = [].concat(...d.people.map(p => p.meds.map(m => Object.assign({}, m, {pid: p.id, pname: p.name}))));
    const many = []; for (let i = 0; i < 14; i++) many.push({id: 'bulk' + i, pid: 'pA', pname: 'Amina Example', name: 'Bulk ' + i, status: 'stopped'});
    C.api_upsert({meds: meds.concat(many)}, '');
    const v = sh.getRange(2, col).getValue();
    if (typeof v !== 'string' || !/^2026-07-10$/.test(v)) throw new Error('Started became ' + v);
    C.api_upsert({}, '');
    many.forEach(m => C.api_delete('med', m.id, ''));
  });

  /* ---------------- the installed app ---------------- */
  const browser = await chromium.launch();
  const ctx = await browser.newContext({viewport: {width: 412, height: 915}, deviceScaleFactor: 2, serviceWorkers: 'block'});
  let offline = false, Ecur = E, calls = {};
  await ctx.addInitScript(() => { window.__clip = ''; try { navigator.clipboard.writeText = async t => { window.__clip = t; }; } catch (e) {} });
  await ctx.route('**/*', async route => {
    const req = route.request(), u = req.url();
    if (u.startsWith(APP)) {
      const name = u.slice(APP.length).split(/[?#]/)[0] || 'index.html';
      const file = path.join(REPO, name);
      if (!fs.existsSync(file)) return route.fulfill({status: 404, body: 'not found'});
      const type = /\.html$/.test(file) ? 'text/html' : /\.png$/.test(file) ? 'image/png' : /\.js$/.test(file) ? 'application/javascript' : 'application/manifest+json';
      return route.fulfill({body: fs.readFileSync(file), contentType: type});
    }
    if (u.startsWith('https://script.google.com/macros/s/')) {
      if (offline) return route.abort('internetdisconnected');
      if (u !== EXEC) return route.fulfill({status: 200, contentType: 'text/html', body: '<html><body>Sign in - Google Accounts accounts.google.com ServiceLogin</body></html>'});
      const body = req.postData() || '';
      const fn = (JSON.parse(body || '{}').fn) || '?'; calls[fn] = (calls[fn] || 0) + 1;
      const out = Ecur.ctx.doPost({postData: {contents: body}}).getContent();
      return route.fulfill({status: 200, contentType: 'application/json', headers: {'access-control-allow-origin': '*'}, body: out});
    }
    return route.abort();
  });
  const page = await ctx.newPage(); PAGE = page;
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/net::ERR|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
  const idle = async () => { await page.waitForFunction(() => { const t = document.querySelector('.pill-text'); return !t || !/Saving|Updating|Connecting/.test(t.textContent); }, null, {timeout: 15000}); await page.waitForTimeout(150); };
  const tab = async t => { await page.click(`.tabs [data-tab=${t}]`); await page.waitForTimeout(120); };

  await step('first visit with the shared link asks only for the code', async () => {
    await page.goto(APP + '#link=' + encodeURIComponent(EXEC));
    await page.waitForSelector('#lock-code');
    if (await page.inputValue('#lock-link') !== EXEC) throw new Error('link not filled in');
    if (/link=/.test(page.url())) throw new Error('link left in the address bar');
    await page.fill('#lock-code', 'WRONG-CODE1'); await page.click('#lock-ok');
    await page.waitForFunction(() => /isn't right/.test(document.getElementById('lock-err').textContent));
    await page.fill('#lock-code', ownerCode.toLowerCase()); await page.click('#lock-ok');
    await page.waitForSelector('.person-head h1', {timeout: 10000}); await idle();
    if (!/Saved/.test(await page.textContent('#status'))) throw new Error('status ' + await page.textContent('#status'));
    const conf = await page.evaluate(() => JSON.parse(localStorage.getItem('fhr.api')));
    if (conf.url !== EXEC) throw new Error('link not kept');
    if (!(await page.evaluate(() => localStorage.getItem('fhr.cache')))) throw new Error('no copy kept on the phone');
    await page.screenshot({path: OUT + '/01-overview.png', fullPage: true});
  });

  await step('a wrong link says what to fix', async () => {
    const p2 = await ctx.newPage();
    await p2.goto(APP + '#link=' + encodeURIComponent('https://script.google.com/macros/s/OTHER/exec'));
    await p2.waitForSelector('#lock-code'); await p2.fill('#lock-code', ownerCode); await p2.click('#lock-ok');
    await p2.waitForFunction(() => /Who has access: Anyone/.test(document.getElementById('lock-err').textContent));
    await p2.fill('#lock-link', 'https://example.com/x'); await p2.click('#lock-ok');
    await p2.waitForFunction(() => /ends in exec/.test(document.getElementById('lock-err').textContent));
    await p2.close();
  });

  await step('Medicines: types, counts and filters', async () => {
    await page.click('[data-act=select-person][data-pid=pK]'); await tab('meds');
    const chips = await page.$$eval('[data-act=med-filter]', b => b.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
    if (chips.join('|') !== 'All 4|Prescribed 2|OTC 2|Other 0') throw new Error(chips.join('|'));
    const cur = await page.$$eval('.med .li-title', b => b.map(x => x.textContent.trim()));
    if (cur.length !== 2) throw new Error('current ' + cur);
    const nov = await page.textContent('.med:has-text("Calcium D")');
    if (!/Prescribed/.test(nov) || !/Taken 2 times in all · 1 skipped/.test(nov)) throw new Error(nov.replace(/\s+/g, ' '));
    await page.click('[data-act=med-filter][data-f=OTC]');
    const hist = await page.$$eval('.mh-row .li-title', b => b.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
    if (hist.length !== 2 || !/Cetirizine/.test(hist[0]) || !/Amoxicillin/.test(hist[1])) throw new Error(hist.join(' / '));
    await page.click('[data-act=med-filter][data-f=all]');
    const all = await page.$$eval('.mh-row', b => b.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
    if (all.length !== 5 || !all.some(t => /Paracetamol.*Not on the list/.test(t))) throw new Error(all.join(' / '));
    if (!all.some(t => /Omeprazole.*1\s*taken/.test(t))) throw new Error('old course count');
    await page.screenshot({path: OUT + '/02-medicines.png', fullPage: true});
  });

  await step('Medicine history: doses by date, and every dose of one medicine', async () => {
    await page.click('[data-act=med-view][data-v=doses]');
    const sum = await page.textContent('.mh-sum');
    if (!/^4 doses taken, 1 skipped, 3 medicines in the last 30 days/.test(sum.trim())) throw new Error(sum);
    const t = await page.$$eval('.tbl tbody tr', r => r.map(x => Array.from(x.cells).map(c => c.textContent.trim()).join(' | ')));
    if (!/^Calcium D ?Prescribed \| 2 \| 1 \| /.test(t[0])) throw new Error(t.join(' / '));
    await page.click('[data-act=med-period][data-r=all]');
    if (!/^5 doses taken/.test((await page.textContent('.mh-sum')).trim())) throw new Error('all time');
    await page.screenshot({path: OUT + '/03-doses-by-date.png', fullPage: true});
    await page.click('[data-act=med-view][data-v=meds]');
    await page.click('.mh-row[data-mid=mCal]');
    await page.waitForSelector('#modal-root .stat');
    const m = await page.textContent('#modal-root');
    if (!/Every dose logged\s*3/.test(m) || !/Planned by the pattern/.test(m)) throw new Error(m.replace(/\s+/g, ' ').slice(0, 300));
    await page.screenshot({path: OUT + '/04-medicine-detail.png'});
    await page.click('#modal-root [data-act=log-dose]');
    await page.waitForSelector('#f_medId');
    if (await page.inputValue('#f_medId') !== 'mCal') throw new Error('log a dose did not pick the medicine');
    await page.click('#frm button[type=submit]'); await idle();
    if (rows(E, 'Medicine log').filter(r => r['Medicine ID'] === 'mCal').length !== 4) throw new Error('dose not saved');
  });

  await step('Taken now twice in a row asks before counting it twice', async () => {
    const before = rows(E, 'Medicine log').filter(r => r['Medicine ID'] === 'mCet').length;
    await page.click('.med:has-text("Cetirizine") [data-act=taken]'); await idle();
    await page.click('.med:has-text("Cetirizine") [data-act=taken]'); await page.waitForTimeout(200);
    const toast = await page.textContent('#toast');
    if (!/already logged/.test(toast)) throw new Error(toast);
    await idle();
    if (rows(E, 'Medicine log').filter(r => r['Medicine ID'] === 'mCet').length !== before + 1) throw new Error('double tap counted twice');
  });

  await step('editing a stopped medicine keeps it stopped and saves its Type', async () => {
    await page.click('.mh-row[data-mid=mUndated]'); await page.click('#modal-root [data-act=edit-med]');
    await page.waitForSelector('#f_name');
    if (await page.$eval('input[name=f_type][value=OTC]', x => x.checked) !== true) throw new Error('type not prefilled from "Prescribed by: Self"');
    if (await page.$eval('input[name=f_status][value=Stopped]', x => x.checked) !== true) throw new Error('status');
    await page.fill('#f_notes', 'Taken during a cough.'); await page.click('#frm button[type=submit]'); await idle();
    const r = rows(E, 'Medicines').find(x => x['Medicine ID'] === 'mUndated');
    if (r['Status'] !== 'stopped' || r['Type'] !== 'OTC' || r['Until'] !== '' || r['Prescribed by'] !== '') throw new Error(JSON.stringify(r));
  });

  await step('Stop, then Restart adds a new course and keeps the old one', async () => {
    await page.click('.med:has-text("Calcium D") [data-act=stop-med]'); await idle();
    let r = rows(E, 'Medicines').find(x => x['Medicine ID'] === 'mCal');
    if (r['Status'] !== 'stopped' || !r['Until']) throw new Error('stop ' + JSON.stringify(r));
    await page.click('.mh-row[data-mid=mCal]'); await page.click('#modal-root [data-act=restart-med]'); await idle();
    const all = rows(E, 'Medicines').filter(x => x['Medicine'] === 'Calcium D');
    if (all.length !== 2 || all.filter(x => x['Status'] === 'active').length !== 1 || all.find(x => x['Status'] === 'active')['Type'] !== 'Prescribed') throw new Error(JSON.stringify(all));
  });

  await step('the doctor report shows each medicine\'s type', async () => {
    await tab('report'); await page.click('[data-act=rep-range][data-range=all]');
    const t = await page.textContent('#rep-preview');
    if (!/Medicine\s*Type/.test(t) || !/Cetirizine 10 mg\s*OTC/.test(t) || !/\[OTC, no prescription\]/.test(t)) throw new Error(t.slice(0, 400));
    if (!/Amoxicillin 500 mg/.test(t)) throw new Error('undated stopped medicine missing from Everything');
    await page.click('[data-act=rep-range][data-range="30"]');
    if (/Amoxicillin 500 mg/.test(await page.textContent('#rep-preview'))) throw new Error('undated stopped medicine shown in a 30-day report');
  });

  await step('without internet: changes wait on the phone and are sent later', async () => {
    await tab('overview');
    offline = true;
    await page.click('.quick [data-type=symptom]'); await page.fill('#f_name', 'Dizziness'); await page.click('#frm button[type=submit]');
    await page.waitForFunction(() => /Offline · 1 waiting/.test(document.querySelector('#status').textContent), null, {timeout: 10000});
    if (rows(E, 'Symptoms').some(r => r['Symptom'] === 'Dizziness')) throw new Error('saved while offline?');
    await page.reload();
    await page.waitForSelector('.person-head h1', {timeout: 5000});
    if (!/Dizziness/.test(await page.textContent('#app'))) throw new Error('waiting change not shown after reopening');
    await page.waitForFunction(() => /Offline/.test(document.querySelector('#status').textContent), null, {timeout: 10000});
    await page.screenshot({path: OUT + '/05-offline.png'});
    offline = false;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForFunction(() => /Saved/.test(document.querySelector('#status').textContent), null, {timeout: 15000});
    if (rows(E, 'Symptoms').filter(r => r['Symptom'] === 'Dizziness').length !== 1) throw new Error('not saved once');
  });

  await step('a change that keeps failing can be retried or discarded', async () => {
    const realGet = E.ctx.api_upsert;
    E.ctx.api_upsert = () => { throw new Error('Sheet is busy (test)'); };
    await page.click('.quick [data-type=note]'); await page.fill('#f_text', 'Test note'); await page.click('#frm button[type=submit]');
    await page.waitForFunction(() => /Not saved/.test(document.querySelector('#status').textContent), null, {timeout: 10000});
    E.ctx.api_upsert = realGet;
    await page.click('[data-act=retry-save]'); await page.click('[data-act=retry-now]');
    await page.waitForFunction(() => /Saved/.test(document.querySelector('#status').textContent), null, {timeout: 10000});
    if (!rows(E, 'Notes').some(r => r['Note'] === 'Test note')) throw new Error('retry');
  });

  await step('rows an AI adds to the Sheet appear after a refresh', async () => {
    const sh = E.sheet('Medicine log'); const lr = sh.getLastRow();
    sh.getRange(lr + 1, 1, 1, 9).setValues([['', '', 'Karim Example', daysAgo(0), '07:15', '', 'Cetirizine 10 mg', 'Taken', 'From ChatGPT']]);
    await page.click('#data-btn'); await page.click('#modal-root [data-act=reload]'); await idle();
    await tab('meds'); await page.click('[data-act=med-view][data-v=doses]');
    if (!/From ChatGPT/.test(await page.textContent('.dose-days'))) throw new Error('AI dose missing');
    await page.click('[data-act=med-view][data-v=meds]');
  });

  await step('owner shares a family code as one link', async () => {
    await page.click('#data-btn'); await page.waitForSelector('#acc-box .hint');
    if (await page.inputValue('#fam-url') !== EXEC) throw new Error('server link not prefilled');
    await page.click('[data-act=acc-new]');
    await page.fill('#f_label', 'Ammu'); await page.check('input[name=f_pids][value=pA]'); await page.fill('#f_code', 'mango tree 77');
    await page.click('#frm button[type=submit]'); await page.waitForSelector('.acc-li', {timeout: 8000});
    await page.click('[data-act=acc-share]'); await page.waitForTimeout(150);
    const c = await page.evaluate(() => window.__clip);
    if (c.indexOf(APP + '#link=' + encodeURIComponent(EXEC)) < 0 || !/MANGOTREE77/.test(c)) throw new Error(c);
    await page.keyboard.press('Escape');
  });

  await step('locking the phone removes the records from it', async () => {
    await page.click('#data-btn'); await page.click('#modal-root [data-act=lock]'); await page.click('#cf-ok');
    await page.waitForSelector('#lock-code');
    const left = await page.evaluate(() => ['fhr.token', 'fhr.cache', 'fhr.queue'].filter(k => localStorage.getItem(k) || sessionStorage.getItem(k)));
    if (left.length) throw new Error('left on the phone: ' + left.join(', '));
    if (await page.$('#lock-link')) throw new Error('link should be remembered');
  });

  await step('family code: only their own person, no owner panels', async () => {
    await page.fill('#lock-code', 'Mango Tree 77'); await page.uncheck('#lock-remember'); await page.click('#lock-ok');
    await page.waitForSelector('.person-head h1', {timeout: 10000}); await idle();
    const names = await page.$$eval('.chip-person .cp-name', b => b.map(x => x.textContent));
    if (names.join() !== 'Amina Example') throw new Error(names.join());
    if (await page.evaluate(() => localStorage.getItem('fhr.cache') || localStorage.getItem('fhr.token'))) throw new Error('"Remember this phone" was off, but data went into lasting storage');
    await tab('meds');
    if (!/Metformin/.test(await page.textContent('.med-list'))) throw new Error('family meds');
    await page.click('#data-btn');
    const menu = await page.textContent('#modal-root');
    if (/Family access|Server link/.test(menu) || !/Lock this phone/.test(menu)) throw new Error(menu.slice(0, 200));
    await page.screenshot({path: OUT + '/06-family.png', fullPage: true});
    await page.click('#modal-root [data-act=lock]'); await page.click('#cf-ok'); await page.waitForSelector('#lock-code');
  });

  await step('dark mode and a wide screen render without errors', async () => {
    await page.fill('#lock-code', ownerCode); await page.click('#lock-ok'); await page.waitForSelector('.person-head h1'); await idle();
    await page.emulateMedia({colorScheme: 'dark'}); await page.setViewportSize({width: 1280, height: 900});
    await page.click('[data-act=select-person][data-pid=pK]'); await tab('meds');
    await page.screenshot({path: OUT + '/07-desktop-dark.png', fullPage: true});
    await page.emulateMedia({colorScheme: 'light'});
  });

  await browser.close();
  console.log('server calls:', JSON.stringify(calls));
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'ALL PASSED');
  process.exit(errors.length ? 1 : 0);
})();
