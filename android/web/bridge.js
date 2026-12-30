'use strict';
// Android's replacement for main.js + preload.js: the same app logic, running inside the page.
const { Buffer } = require('buffer');
const { Store } = require('../../src/main/store');
const { AIClient, AIState } = require('../../src/main/ai');
const { GitHub } = require('../../src/main/github');
const { SkillScopeLink } = require('../../src/main/skillscope');
const { Api } = require('../../src/main/api');
const { version } = require('../../package.json');
const { SyncClient } = require('../../src/main/syncclient');

const N = window.Native;

/* ---------- web requests go through Android ---------- */
const waiting = new Map();
let seq = 0;
function nativeFetch(url, init = {}) {
  return new Promise((resolve, reject) => {
    const signal = init.signal;
    const abortError = () => Object.assign(new Error('The request was aborted.'), { name: 'AbortError' });
    if (signal && signal.aborted) { reject(abortError()); return; }
    const id = 'r' + ++seq;
    const onAbort = () => { waiting.delete(id); N.abort(id); reject(abortError()); };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    waiting.set(id, (status, headerLines, body) => {
      if (signal) signal.removeEventListener('abort', onAbort);
      if (!status) { reject(new TypeError('fetch failed: ' + body)); return; }
      const lines = headerLines.split('\n');
      const headers = new Map();
      for (let i = 0; i + 1 < lines.length; i += 2) headers.set(lines[i].toLowerCase(), lines[i + 1]);
      resolve({
        ok: status >= 200 && status < 300, status,
        headers: { get: (k) => (headers.has(k.toLowerCase()) ? headers.get(k.toLowerCase()) : null) },
        text: async () => body,
        json: async () => JSON.parse(body),
      });
    });
    const head = Object.entries(init.headers || {}).flatMap(([k, v]) => [k, String(v).replace(/[\r\n]+/g, ' ')]).join('\n');
    N.http(id, init.method || 'GET', String(url), head, init.body == null ? '' : String(init.body));
  });
}

/* ---------- keys are encrypted by the Android Keystore ---------- */
const safeStorage = {
  isEncryptionAvailable: () => true,
  encryptString(text) {
    const sealed = N.encrypt(text);
    if (!sealed) throw new Error('This phone could not encrypt the key, so it was not saved.');
    return Buffer.from(sealed, 'base64');
  },
  decryptString: (buf) => N.decrypt(buf.toString('base64')),
};

/* ---------- events (copied and delivered later, as between two processes) ---------- */
const copy = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const listeners = {};
function emit(channel, payload) {
  if (channel === 'analyze:done') autoSync(3000);
  const data = copy(payload);
  setTimeout(() => { for (const cb of listeners[channel] || []) { try { cb(data); } catch (e) { console.error(e); } } }, 0);
}

/* ---------- the app itself ---------- */
const store = new Store({ dir: 'data', safeStorage });
const aiState = new AIState(store.get('ai-state.json', {}), (d) => store.setLater('ai-state.json', d));
const ai = new AIClient({ getKeys: () => store.fullKeys(), getSettings: () => store.settings(), state: aiState, fetchImpl: nativeFetch });
const gcache = store.get('github-cache.json', {}) || {};
const github = new GitHub({
  getToken: () => store.githubToken(),
  fetchImpl: nativeFetch,
  cache: {
    get: (k) => gcache[k],
    set: (k, v) => {
      gcache[k] = v;
      const keys = Object.keys(gcache);
      if (keys.length > 400) for (const old of keys.sort((a, b) => gcache[a].t - gcache[b].t).slice(0, 100)) delete gcache[old];
      store.setLater('github-cache.json', gcache, 3000);
    },
  },
  onWait: (s) => emit('github:wait', { seconds: s }),
});
const link = new SkillScopeLink({ env: {}, manualDataDir: () => '' });
const core = new Api({ store, ai, github, link, emit, openExternalImpl: (u) => N.openUrl(u) });
core.version = version + ' (Android)';

/* ---------- sync with the computer ---------- */
const sync = new SyncClient({ store, fetchImpl: nativeFetch, runningId: () => core.runningId(), onChange: () => emit('sync:changed', {}) });
function syncInfo() {
  const s = store.syncState();
  return { role: 'phone', paired: sync.paired(), address: s.address || '', lastSync: s.lastSync || 0, lastError: s.lastError || '' };
}
let soon = null;
function autoSync(ms = 1500) {
  clearTimeout(soon);
  soon = setTimeout(() => { if (sync.paired()) sync.run().catch(() => {}); else sync.prune(); }, ms);
}
autoSync();
setInterval(() => autoSync(0), 3 * 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) autoSync(); });

/* ---------- teacher screen ---------- */
let teacher = null;
function openTutor(arg) {
  const topic = core.tutorSet(arg);
  if (document.activeElement) document.activeElement.blur();
  window.getSelection().removeAllRanges();
  if (!teacher) {
    teacher = document.createElement('iframe');
    teacher.id = 'teacher';
    teacher.title = 'Teacher';
    teacher.src = 'tutor.html';
    document.body.append(teacher);
  } else emit('tutor:new', topic);
  teacher.classList.add('open');
  return { ok: true };
}
const closeTutor = () => { if (teacher) teacher.classList.remove('open'); };

const saving = new Map();
const EXTRA = {
  openTutor,
  historyExport(id) {
    const { name, markdown } = core.historyMarkdown(id);
    return new Promise((resolve) => {
      const rid = 's' + ++seq;
      saving.set(rid, (ok) => resolve(ok ? { ok: true, path: name + '.md' } : { ok: false }));
      N.saveFile(rid, name + '.md', markdown);
    });
  },
  openDataFolder: () => ({ ok: false }),
  pickSkillscopeFolder: () => ({ ok: false }),
  skillscopeOpen: () => ({ ok: false, message: 'SkillScope is a Windows app. This phone uses the built-in trend history and live GitHub.' }),
  copyText(t) { N.copy(String(t || '')); return { ok: true }; },
  syncInfo,
  async syncSet({ address, code, unpair }) {
    if (unpair) { sync.unpair(); return syncInfo(); }
    await sync.pair({ address, code });
    const result = await sync.run();
    return { ...syncInfo(), result };
  },
};

const METHODS = [
  'settingsGet', 'settingsSet', 'keysList', 'keysSave', 'keysDelete', 'keysMove', 'keysTest', 'githubTokenSave', 'githubTokenTest',
  'analyzeStart', 'analyzeRetry', 'analyzeCancel', 'historyList', 'historyGet', 'historyDelete', 'historyExport',
  'learnList', 'learnSet', 'trendQuick', 'trendDetail', 'trendDetailCancel', 'repoOpen', 'repoFile', 'repoExplain',
  'skillscopeInfo', 'skillscopeOpen', 'openExternal', 'openDataFolder', 'pickSkillscopeFolder', 'copyText',
  'proposalsWrite', 'proposalSave', 'openTutor', 'tutorInit', 'tutorAsk',
  'historyCleanup', 'learnClear', 'syncInfo', 'syncSet',
];
const api = {};
for (const m of METHODS) {
  api[m] = async (arg) => {
    try {
      const a = copy(arg);
      const value = await (EXTRA[m] ? EXTRA[m](a) : core[m](a));
      if (m === 'settingsSet' && a && a.theme) N.theme(a.theme);
      // pass changes on to the computer shortly after they are made
      if (['proposalSave', 'proposalsWrite', 'learnSet', 'settingsSet', 'historyDelete'].includes(m)) autoSync(8000);
      return { ok: true, value: copy(value) };
    } catch (e) {
      return { ok: false, error: e && e.message ? e.message : String(e), code: e && e.code };
    }
  };
}
api.on = (ev, cb) => {
  (listeners[ev] = listeners[ev] || new Set()).add(cb);
  return () => listeners[ev].delete(cb);
};
window.api = api;
N.theme(store.settings().theme);

/* ---------- called by Android ---------- */
window.__native = {
  http(id, status, headers, body) { const cb = waiting.get(id); if (cb) { waiting.delete(id); cb(status, headers, body); } },
  saved(id, ok) { const cb = saving.get(id); if (cb) { saving.delete(id); cb(ok); } },
  pause() { store.flush(); },
  resume() { autoSync(); },
  closeTutor,
  /** The phone's Back button. Returns false when there is nothing left to close. */
  back() {
    const pop = document.querySelector('.selpop');
    if (teacher && teacher.classList.contains('open')) { closeTutor(); return true; }
    if (pop) { window.UJD.select.hide(); window.getSelection().removeAllRanges(); return true; }
    const drawer = document.getElementById('drawer');
    if (drawer && drawer.classList.contains('open')) { drawer.querySelector('.xbtn').click(); return true; }
    const nav = document.querySelectorAll('#nav .nav-item');
    if (nav.length && !nav[0].classList.contains('active')) { nav[0].click(); return true; }
    return false;
  },
};
