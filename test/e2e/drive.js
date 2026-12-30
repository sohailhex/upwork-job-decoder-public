'use strict';
// Runs inside Electron's main process: clicks through the real UI and saves screenshots.
const fs = require('fs'); const path = require('path');
const { BrowserWindow } = require('electron');
module.exports = async ({ win, api }) => {
  const wc = win.webContents; const shots = process.env.UJD_SHOTS;
  const logs = []; const results = [];
  wc.on('console-message', (_e, level, msg, line, src) => { if (level >= 2) logs.push(`[${level}] ${msg} (${path.basename(src)}:${line})`); });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const ev = (js) => wc.executeJavaScript(js, true);
  const shot = async (name) => { const img = await wc.capturePage(); fs.writeFileSync(path.join(shots, name + '.png'), img.toPNG()); };
  const waitFor = async (js, label, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(js).catch(() => false)) return true; await sleep(150); } throw new Error('Timeout waiting for: ' + label); };
  const check = (name, ok, extra) => { results.push([name, !!ok]); console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ' — ' + extra : '')); };
  // click first element of selector whose text contains txt
  const click = (sel, txt) => ev(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>x.textContent.includes(${JSON.stringify(txt || '')}));if(!e)return false;e.click();return true})()`);
  const setVal = (sel, v) => ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return false;e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
  const text = (sel) => ev(`(document.querySelector(${JSON.stringify(sel)})||{}).innerText||''`);

  await sleep(800);
  await shot('01-analyze-empty');
  check('app shell rendered', await ev(`!!document.querySelector('.nav-item.active')`));
  check('no key => status says no key', /No AI key/.test(await text('#aiStatus')));

  // ---- Settings: add a BAD key, test it
  await click('.nav-item', 'AI keys'); await sleep(300);
  await click('button', '+ Add a key'); await sleep(200);
  await shot('00-settings-new');
  await setVal('input[type=password]', 'AIzaBADKEY_BADKEY_BADKEY_123456');
  await click('button', 'Test without saving');
  await waitFor(`!!document.querySelector('.keycard .notice.err, .keycard .notice.ok, .keycard .notice.warn')`, 'bad key result');
  const badRes = await ev(`document.querySelector('.keycard .notice').innerText`);
  check('bad key test shows an error', /not valid|problem/i.test(badRes), badRes.replace(/\n/g, ' | '));
  await shot('02-settings-bad-key');

  // ---- add a DAILY-limit key (valid but exhausted) then a GOOD key
  await setVal('input[type=password]', 'AIzaDAILYKEY_DAILYKEY_1234567');
  await click('button', 'Test without saving');
  await sleep(300);
  await waitFor(`/limit|valid/i.test(document.querySelector('.keycard .notice')?.innerText||'')`, 'daily result');
  const dRes = await ev(`document.querySelector('.keycard .notice').innerText`);
  check('exhausted key reported as valid-but-limited', /valid/i.test(dRes) && /limit/i.test(dRes), dRes.replace(/\n/g, ' | '));

  await setVal('input[type=password]', 'AIzaGOODKEY_GOODKEY_GOODKEY_12345');
  await setVal('input[placeholder^="Optional name"]', 'Gemini main');
  await click('button', 'Save & test');
  await waitFor(`/Key works/.test(document.body.innerText)`, 'good key works');
  await shot('03-settings-good-key');
  check('good key saved and works', true);
  check('status pill shows ready', /AI ready/.test(await text('#aiStatus')), await text('#aiStatus'));

  // ---- Analyze
  await click('.nav-item', 'Analyze'); await sleep(300);
  await click('button', 'Try an example'); await sleep(200);
  check('example job pasted', (await ev(`document.getElementById('jobText').value.length`)) > 200);
  await click('#goBtn', '');
  await waitFor(`!!document.querySelector('#results .tab')`, 'tabs', 20000);
  await click('.tab', 'Keywords');
  await waitFor(`!!document.querySelector('.kw')`, 'keywords appear', 15000);
  await shot('04-analyze-running');
  await waitFor(`document.querySelectorAll('.pstep.done').length===5`, 'all 5 stages done', 30000);
  await sleep(500);
  const kwNames = await ev(`[...document.querySelectorAll('.kw-name')].map(e=>e.childNodes[0].textContent.trim())`);
  check('keywords extracted incl. n8n and RAG', kwNames.some((n) => /n8n/i.test(n)) && kwNames.some((n) => /RAG/i.test(n)), kwNames.join(', '));
  // trend icons
  await waitFor(`[...document.querySelectorAll('.kw button.trend')].filter(b=>!b.classList.contains('loading')).length>=3`, 'trend icons filled', 30000).catch(() => {});
  const trendTxt = await ev(`[...document.querySelectorAll('.kw button.trend')].map(b=>b.innerText.trim())`);
  check('every keyword has a trend icon', trendTxt.length === kwNames.length && trendTxt.every(Boolean), trendTxt.join(' | '));
  await click('.kw-head', 'n8n'); await sleep(300);
  check('lesson opens', /explained simply|kitchen/i.test(await text('.kw.open')));
  await shot('05-lesson-open');

  // ---- trend drawer
  await ev(`[...document.querySelectorAll('.kw')].find(k=>k.innerText.includes('n8n')).querySelector('button.trend').click()`);
  await waitFor(`document.getElementById('drawer').classList.contains('open')`, 'drawer opens');
  await sleep(1200);
  await shot('06-drawer-overview');
  check('drawer shows verdict', /Hot|Rising|Stable|Falling|Small/.test(await text('#drawer .bigverdict')));
  await click('#drawer .tab', 'Top projects');
  await waitFor(`!!document.querySelector('#drawer .repo')`, 'repo list');
  await shot('07-drawer-top-projects');
  await click('#drawer .repo', '');
  await waitFor(`/This is a demo|demo project|Demo/.test(document.getElementById('drawer').innerText)`, 'repo README');
  await sleep(300);
  await shot('08-repo-viewer');
  await click('#exBtn', '');
  await waitFor(`/In plain words/.test(document.getElementById('drawer').innerText)`, 'explain done');
  await shot('09-repo-explained');
  check('repo explained in plain words', true);
  await click('#drawer .tab', 'Files'); await sleep(300);
  await click('#drawer .file', 'src/index.js');
  await waitFor(`/console.log/.test(document.getElementById('drawer').innerText)`, 'file text');
  await shot('10-repo-file');
  check('file opened inside app', true);
  await ev(`document.querySelector('#drawer .xbtn').click()`); await sleep(400);

  // ---- other tabs
  await click('.tab', 'The job'); await sleep(200); await shot('11-tab-job');
  check('job tab shows client demands', /Custom theme/.test(await text('#results')));
  await click('.tab', 'How to complete'); await sleep(200); await shot('12-tab-plan');
  check('plan tab', /Set up local WP/.test(await text('#results')));
  await click('.tab', 'How AI helps'); await sleep(200); await shot('13-tab-ai');
  check('AI tab', /Theme scaffold/.test(await text('#results')));

  // ---- proposals
  await click('.tab', 'Proposals'); await sleep(300); await shot('20-proposals');
  check('three proposals shown', (await ev(`document.querySelectorAll('.card.proposal').length`)) === 3);
  await click('.card.proposal button', 'Edit'); await sleep(200);
  await ev(`(()=>{const t=document.querySelector('.prop-edit');t.value='Staging\\n\\nMy own edited proposal.'})()`);
  await click('.card.proposal button', 'Save changes'); await sleep(300);
  check('edit saved', /My own edited proposal/.test(await text('.card.proposal')));
  await click('.card.proposal button', 'Use this one'); await sleep(400);
  check('choice marked', /your choice/i.test(await text('.card.proposal.chosen')));
  await shot('21-proposal-chosen');

  // ---- select text -> popup -> teacher window
  await click('.tab', 'The job'); await sleep(300);
  await ev(`(()=>{const p=document.querySelector('#results .card p');const r=document.createRange();r.selectNodeContents(p);const s=getSelection();s.removeAllRanges();s.addRange(r);const b=p.getBoundingClientRect();p.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,clientX:b.left+80,clientY:b.bottom}))})()`);
  await waitFor(`!!document.querySelector('.selpop')`, 'popup');
  check('popup asks to learn more', /Want to know more about this/.test(await text('.selpop')));
  await shot('22-popup');
  await click('#selYes', '');
  const t0 = Date.now(); let tw = null;
  while (!tw && Date.now() - t0 < 10000) { tw = BrowserWindow.getAllWindows().find((w) => w !== win); await sleep(200); }
  check('teacher opens in a new window', !!tw);
  tw.webContents.on('console-message', (_e, level, msg) => { if (level >= 2) logs.push('[tutor] ' + msg); });
  const tev = (js) => tw.webContents.executeJavaScript(js, true);
  const t1 = Date.now(); while (Date.now() - t1 < 15000 && !(await tev(`!!document.querySelector('.answer')`).catch(() => false))) await sleep(200);
  check('teacher explains', /In one line/i.test(await tev(`document.getElementById('tChat').innerText`)));
  check('HTML example survives in the lesson', /<form action/.test(await tev(`document.getElementById('tChat').innerText`)));
  await tev(`[...document.querySelectorAll('.chip')][1].click()`); await sleep(1500);
  check('follow-up answered', (await tev(`document.querySelectorAll('.answer').length`)) === 2);
  await tev(`document.getElementById('tChat').scrollTop=0`); await sleep(500);
  fs.writeFileSync(path.join(shots, '23-teacher.png'), (await tw.webContents.capturePage()).toPNG());
  tw.close();
  await ev(`getSelection().removeAllRanges()`);

  // ---- mark learning, history, learn list, guide
  await click('.tab', 'Keywords'); await sleep(200);
  await click('.kw-head', 'n8n'); await sleep(200);
  await click('.kw-body .seg button', 'Learning'); await sleep(300);
  await click('.nav-item', 'My learning list'); await sleep(1500); await shot('14-learn-list');
  check('learn list has the keywords', (await ev(`document.querySelectorAll('.tbl tbody tr').length`)) >= 4);
  await click('.nav-item', 'History'); await sleep(500); await shot('15-history');
  check('history has the job', /WordPress/.test(await text('#view')));
  await click('.item', 'WordPress'); await sleep(700);
  check('history opens without AI (cached)', (await ev(`document.querySelectorAll('.pstep.done').length`)) === 5);
  await click('.nav-item', 'Guide'); await sleep(300); await shot('16-guide');
  await ev(`document.documentElement.dataset.theme='light'`); await click('.nav-item', 'AI keys'); await sleep(500); await shot('17-settings-light');
  await ev(`document.documentElement.dataset.theme='dark'`);

  // ---- the saved key is encrypted-at-rest and never returned
  const keysOut = JSON.stringify(await api.keysList());
  check('key never returned to the screen', !/GOODKEY_GOODKEY/.test(keysOut), keysOut.slice(0, 160));
  const raw = fs.readdirSync(process.env.UJD_USERDATA).map((f) => { try { return fs.readFileSync(path.join(process.env.UJD_USERDATA, f), 'utf8'); } catch (_) { return ''; } }).join('');
  check('key not in plain text on disk', !/GOODKEY_GOODKEY/.test(raw));

  // ---- free limit used up: clear message, retry button, nothing crashes
  const good = (await api.keysList()).keys[0];
  await api.keysDelete(good.id);
  await api.keysSave({ provider: 'gemini', tier: 'free', key: 'AIzaDAILYKEY_DAILYKEY_1234567', label: 'Exhausted' });
  await click('.nav-item', 'Analyze'); await sleep(300);
  await setVal('#jobText', 'We need a React and Node.js developer to build a dashboard with Stripe payments and PostgreSQL. Must know Docker and AWS deployment. Fixed price $1500.');
  await click('#goBtn', '');
  await waitFor(`!!document.querySelector('#results .notice.err')`, 'quota error banner', 30000);
  await sleep(500); await shot('18-quota-used-up');
  const qt = await text('#results .notice.err');
  check('daily limit explained in plain words', /used up|limit/i.test(qt), qt.replace(/\n/g, ' | ').slice(0, 200));
  await click('.tab', 'Keywords'); await sleep(200);
  check('offline keyword cards still shown', (await ev(`document.querySelectorAll('.kw').length`)) >= 4);
  check('retry / open-keys buttons offered', /Open AI keys|Retry/.test(qt));

  // ---- no key at all: offline scan only
  const ex = (await api.keysList()).keys; for (const k of ex) await api.keysDelete(k.id);
  await setVal('#jobText', 'Looking for a Python developer to build a web scraper with Selenium and BeautifulSoup that saves data to Google Sheets. Hourly rate $25.');
  await click('#goBtn', '');
  await waitFor(`!!document.querySelector('#results .tab')`, 'tabs', 20000);
  await click('.tab', 'Keywords');
  await waitFor(`!!document.querySelector('.kw')`, 'offline keywords', 20000);
  await sleep(1500); await shot('19-no-key-offline');
  const off = await ev(`[...document.querySelectorAll('.kw-name')].map(e=>e.childNodes[0].textContent.trim())`);
  check('no key: tools still detected offline', off.some((n) => /python/i.test(n)) && off.some((n) => /selenium/i.test(n)), off.join(', '));

  // ---- phone sync from the computer's side, with a phone simulated on this machine
  await click('.nav-item', 'AI keys'); await waitFor(`!!document.getElementById('syncOn')`, 'sync card');
  await ev(`document.getElementById('syncOn').click()`);
  await waitFor(`!!document.getElementById('syncCode')`, 'pairing code');
  await ev(`document.getElementById('syncCard').scrollIntoView()`); await sleep(400); await shot('20-sync');
  const code = await text('#syncCode');
  check('pairing code shown', /^\w{4}(-\w{4}){3}$/.test(code), code);
  const root = path.resolve(__dirname, '../..');
  const { Store } = require(path.join(root, 'src/main/store'));
  const { SyncClient } = require(path.join(root, 'src/main/syncclient'));
  const phone = new Store({ dir: fs.mkdtempSync(path.join(require('os').tmpdir(), 'ujd-phone-')) });
  phone.setSyncCode(code); phone.saveSync({ address: '127.0.0.1:47800' });
  const before = (await api.historyList()).length;
  const r = await new SyncClient({ store: phone, fetchImpl: fetch }).run();
  check('a phone can sync with the running app', r.ok && r.received === before && before > 0, JSON.stringify(r));
  await ev(`window.confirm=()=>true; document.getElementById('cleanAge').value='0'; document.getElementById('cleanGo').scrollIntoView(); document.getElementById('cleanGo').click()`);
  await sleep(600); await shot('21-delete-old');
  check('manual delete empties the history', (await api.historyList()).length === 0);
  await new SyncClient({ store: phone, fetchImpl: fetch }).run();
  check('and the phone follows', phone.historyIndex().length === 0);

  console.log('\nConsole errors/warnings from the page:', logs.length ? '\n' + logs.join('\n') : 'none');
  const bad = results.filter((r) => !r[1]);
  console.log(`\nE2E: ${results.length - bad.length}/${results.length} checks passed`);
  if (bad.length || logs.some((l) => /Refused|Uncaught|TypeError|ReferenceError/.test(l))) process.exitCode = 1;
};
