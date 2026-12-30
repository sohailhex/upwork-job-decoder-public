'use strict';
// Loads the APK's web pages in headless Chrome at phone size, with a stand-in for the Java bridge,
// and clicks through the app against the fake AI and fake GitHub servers.   node android/test/phone.js
const fs = require('fs'); const path = require('path');
const puppeteer = require('puppeteer-core');
const fakeai = require('../../test/fakeai'); const fakegh = require('../../test/fakegh'); const { brain } = require('../../test/brain');
const { PROVIDERS } = require('../../src/core/providers');

const os = require('os');
const { Store } = require('../../src/main/store');
const { SyncServer } = require('../../src/main/syncserver');
const S = require('../../src/core/sync');

const ROOT = path.resolve(__dirname, '../..');
const WWW = path.join(ROOT, 'dist/android/assets/www');
const SHOTS = path.join(ROOT, 'shots', 'android');
const ORIGIN = 'https://appassets.androidplatform.net';

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const srv = await fakeai.start(); const gh = await fakegh.start();
  const inner = brain([]);
  srv.handler = (model, body, rec) => (/DAILYKEY/.test(rec.headers['x-goog-api-key'] || '') ? fakeai.errDaily(model) : inner(model, body));
  const routes = Object.entries(srv.bases).map(([id, fake]) => [PROVIDERS[id].base.replace(/\/+$/, ''), fake]).concat([['https://api.github.com', gh.base]]);

  // the computer's side of sync, for real
  const desk = new Store({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'ujd-desk-')) });
  const code = S.newCode(); desk.setSyncCode(code);
  const syncServer = new SyncServer({ store: desk }); await syncServer.start(0, '127.0.0.1');
  routes.push(['http://192.168.1.50:47800', 'http://127.0.0.1:' + syncServer.port]);
  const old = new Date(Date.now() - 70 * 86400000).toISOString();
  const recent = new Date(Date.now() - 2 * 86400000).toISOString();
  const deskJob = (id, title, at) => ({ id, title, createdAt: at, updatedAt: at, language: 'English', jobText: title, keywords: [], stages: { keywords: 'done' }, errors: {} });
  desk.importAnalysis(deskJob('desk-recent', 'Shopify job from the computer', recent));
  desk.importAnalysis(deskJob('desk-old', 'Ancient job from the computer', old));

  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 800, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const problems = []; const hosts = new Set();
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warn') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(String(e.stack || e)));
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const url = new URL(req.url());
    if (url.origin !== ORIGIN) { problems.push('page tried to load ' + req.url()); return req.abort(); }
    const file = path.join(WWW, url.pathname);
    if (!fs.existsSync(file)) { if (url.pathname !== '/favicon.ico') console.log('MISSING', url.pathname); return req.respond({ status: url.pathname === '/favicon.ico' ? 204 : 404, body: '' }); }
    const type = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' }[path.extname(file)];
    return req.respond({ status: 200, contentType: type + '; charset=utf-8', body: fs.readFileSync(file) });
  });
  await page.exposeFunction('__http', async (id, method, url, headers, body) => {
    hosts.add(new URL(url).host);
    const route = routes.find(([real]) => url.startsWith(real));
    const lines = headers ? headers.split('\n') : [];
    const h = {}; for (let i = 0; i + 1 < lines.length; i += 2) h[lines[i]] = lines[i + 1];
    let out;
    try {
      if (!route) throw new Error('no fake server for ' + url);
      const res = await fetch(route[1] + url.slice(route[0].length), { method, headers: h, body: body || undefined });
      out = [res.status, [...res.headers].flat().join('\n'), await res.text()];
    } catch (e) { out = [0, '', e.message]; }
    await page.evaluate((a) => window.__native.http(...a), [id, ...out]).catch(() => {});
  });
  await page.evaluateOnNewDocument(() => {
    if (window !== window.top) return;
    const files = () => JSON.parse(localStorage.getItem('files') || '{}');
    const put = (f) => localStorage.setItem('files', JSON.stringify(f));
    window.__log = { copied: '', saved: null, opened: [] };
    const flip = (s) => btoa(Array.from(new TextEncoder().encode(s), (b) => String.fromCharCode(b ^ 0x5a)).join(''));
    window.Native = {
      http: (...a) => window.__http(...a), abort() {},
      read: (p) => (p in files() ? files()[p] : null),
      write: (p, d) => { const f = files(); f[p] = d; put(f); return true; },
      rename: (a, b) => { const f = files(); if (!(a in f)) return false; f[b] = f[a]; delete f[a]; put(f); return true; },
      remove: (p) => { const f = files(); const had = p in f; delete f[p]; put(f); return had; },
      exists: (p) => p in files(),
      encrypt: (s) => flip(s),
      decrypt: (s) => new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0) ^ 0x5a)),
      copy: (t) => { window.__log.copied = t; }, openUrl: (u) => window.__log.opened.push(u), theme() {},
      saveFile: (id, name, text) => { window.__log.saved = { name, text }; setTimeout(() => window.__native.saved(id, true), 50); },
    };
  });

  const results = [];
  const check = (name, ok, extra) => { results.push(!!ok); console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ' — ' + extra : '')); };
  const ev = (js) => page.evaluate(js);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const wait = (js, ms = 30000) => page.waitForFunction(js, { timeout: ms, polling: 100 });
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, n + '.png') });
  const tap = async (sel, txt = '') => {
    const h = await page.evaluateHandle((s, t) => [...document.querySelectorAll(s)].find((x) => x.textContent.includes(t)), sel, txt);
    const el = h.asElement(); if (!el) throw new Error(`nothing to tap: ${sel} "${txt}"`);
    await el.evaluate((x) => x.scrollIntoView({ block: 'center' })); await sleep(60); await el.tap(); await sleep(250);
  };
  const type = (sel, v) => page.$eval(sel, (e, val) => { e.value = val; e.dispatchEvent(new Event('input', { bubbles: true })); }, v);
  const back = () => ev('window.__native.back()');
  const overflow = () => ev(`(()=>{const v=document.getElementById('view');return Math.max(v.scrollWidth-v.clientWidth, document.documentElement.scrollWidth-innerWidth)})()`);
  const fits = async (name) => { const o = await overflow(); check(`${name} fits the phone width`, o <= 1, o > 1 ? `${o}px too wide` : ''); };

  try {
    await page.goto(ORIGIN + '/index.html'); await wait(`!!document.querySelector('.nav-item.active')`);
    await sleep(400); await shot('01-start'); await fits('start screen');

    await tap('.nav-item', 'AI keys'); await wait(`document.body.innerText.includes('Add a key')`);
    await tap('button', '+ Add a key');
    await type('input[type=password]', 'AIzaGOODKEY_GOODKEY_GOODKEY_12345');
    await tap('button', 'Save & test'); await wait(`document.body.innerText.includes('Key works')`);
    check('key saved and tested', true);
    await shot('02-keys'); await fits('settings');
    check('phone wording (no Windows encryption text)', await ev(`!/encrypted by Windows|SkillScope link|Open data folder/.test(document.body.innerText)`));

    await tap('.nav-item', 'Analyze'); await sleep(400);
    const opts = await ev(`[...document.querySelectorAll('#aiKey option')].map(o=>o.textContent)`);
    check('picker lists Auto and the tested key only', opts.length === 2 && /Auto/.test(opts[0]) && /Gemini/.test(opts[1]), opts.join(' | '));
    await page.select('#aiKey', await ev(`document.querySelectorAll('#aiKey option')[1].value`)); await sleep(300);
    check('chosen AI is remembered', await ev(`(async()=>!!(await window.api.settingsGet()).value.settings.preferredKey)()`));
    await shot('02b-picker');
    await tap('button', 'Try an example'); await tap('#goBtn');
    await wait(`document.querySelectorAll('.pstep.done').length===5`, 60000);
    check('Proposals is the open tab', await ev(`/Proposals/.test(document.querySelector('.tab.active').textContent)`));
    await tap('.tab', 'Keywords');
    await wait(`[...document.querySelectorAll('.kw button.trend')].filter(b=>!b.classList.contains('loading')).length>=3`);
    await sleep(600);
    check('all five analysis stages finish', true);
    await shot('03-results'); await fits('results');

    await tap('.kw-head', 'n8n'); await shot('04-lesson'); await fits('lesson');
    await ev(`[...document.querySelectorAll('.kw')].find(k=>k.innerText.includes('n8n')).querySelector('button.trend').click()`);
    await wait(`document.getElementById('drawer').classList.contains('open') && !!document.querySelector('#drawer .bigverdict')`);
    await sleep(800); await shot('05-trend');
    check('Back closes the trend panel', (await back()) && !(await ev(`document.getElementById('drawer').classList.contains('open')`)));

    await tap('.tab', 'Proposals');
    check('three proposals', (await ev(`document.querySelectorAll('.card.proposal').length`)) === 3);
    await shot('06-proposals'); await fits('proposals');
    await tap('.card.proposal button', 'Use this one');
    check('proposal copied to the clipboard', (await ev(`window.__log.copied.length`)) > 100);
    await tap('button', 'Study sheet'); await sleep(400);
    check('study sheet saved', await ev(`!!window.__log.saved && window.__log.saved.name.endsWith('.md') && window.__log.saved.text.length>500`));

    await tap('.tab', 'The job');
    await ev(`(()=>{const p=document.querySelector('#results .card p');p.scrollIntoView({block:'center'});const r=document.createRange();r.selectNodeContents(p);const s=getSelection();s.removeAllRanges();s.addRange(r)})()`);
    await wait(`!!document.querySelector('.selpop')`, 5000);
    await shot('07-popup'); check('selecting text asks to learn more (no mouse)', true);
    check('Back closes the question', (await back()) && !(await ev(`!!document.querySelector('.selpop')`)));
    await ev(`(()=>{const p=document.querySelector('#results .card p');const r=document.createRange();r.selectNodeContents(p);const s=getSelection();s.removeAllRanges();s.addRange(r)})()`);
    await wait(`!!document.querySelector('.selpop')`, 5000);
    await tap('#selYes');
    await wait(`!!document.querySelector('#teacher.open')?.contentDocument?.querySelector('.answer')`);
    await sleep(400); await shot('08-teacher');
    const t = () => ev(`document.querySelector('#teacher').contentDocument.body.innerText`);
    check('teacher screen explains', /In one line/i.test(await t()));
    await ev(`document.querySelector('#teacher').contentDocument.querySelectorAll('.chip')[1].click()`);
    await wait(`document.querySelector('#teacher').contentDocument.querySelectorAll('.answer').length===2`);
    check('teacher follow-up answered', true);
    check('Back closes the teacher', (await back()) && !(await ev(`document.querySelector('#teacher').classList.contains('open')`)));

    for (const [tab, name] of [['Learning', 'learn'], ['History', 'history'], ['Guide', 'guide']]) {
      await tap('.nav-item', tab); await sleep(900); await shot('09-' + name); await fits(name + ' screen');
    }
    check('Back returns to Analyze', (await back()) && /Analyze a job/.test(await ev(`document.getElementById('view').innerText`)));
    check('Back on the first screen leaves the app', (await back()) === false);

    const disk = await ev(`localStorage.getItem('files')`);
    check('key is not readable in the saved files', !disk.includes('GOODKEY_GOODKEY'));
    await page.reload(); await wait(`/AI ready/.test(document.getElementById('aiStatus')?.innerText||'')`);
    await tap('.nav-item', 'History');
    check('key and history are kept after restart', await ev(`/WordPress/.test(document.getElementById('view').innerText)`));

    await tap('.nav-item', 'AI keys'); await wait(`!!document.getElementById('syncCard')`);
    await type('#syncAddr', '192.168.1.50'); await type('#syncPair', code.toLowerCase());
    await tap('#syncGo'); await wait(`/Last sync/.test(document.getElementById('syncStatus')?.innerText||'')`);
    await ev(`document.getElementById('syncCard').scrollIntoView()`); await sleep(400); await shot('10-sync'); await fits('sync card');
    check('phone job reached the computer', desk.historyIndex().some((x) => /WordPress/i.test(x.title)), desk.historyIndex().map((x) => x.title).join(' | '));
    check('profile card and delete card: no delete-all on the phone', await ev(`!/Delete old data/.test(document.body.innerText)`));
    await tap('.nav-item', 'History'); await sleep(500); await shot('11-history-synced');
    const list = await ev(`document.getElementById('view').innerText`);
    check('recent computer job is on the phone, the old one is not', /Shopify job from the computer/.test(list) && !/Ancient job/.test(list));
    desk.deleteAnalysis('desk-recent');
    await ev('window.__native.resume()');
    await wait(`!/Shopify job/.test(document.getElementById('view').innerText)`, 20000);
    check('a job deleted on the computer disappears from the open phone', true);
  } catch (e) { check('run completed', false, e.message); await shot('zz-failure'); }

  console.log('\nHosts contacted:', [...hosts].join(', '));
  console.log('Page errors/warnings:', problems.length ? '\n' + problems.join('\n') : 'none');
  console.log(`${results.filter(Boolean).length}/${results.length} checks passed`);
  await browser.close(); srv.close(); gh.close(); syncServer.stop();
  process.exit(results.every(Boolean) && !problems.length ? 0 : 1);
})();
