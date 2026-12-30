'use strict';
const fs = require('fs');
const path = require('path');
const { cleanKey, maskKey, PROVIDERS } = require('../core/providers');

function readJson(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return fallback; } }
function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file);
}

const DEFAULT_SETTINGS = { theme: 'dark', language: 'Simple English', aiMode: 'free-first', skillscopeDir: '', smartRouting: true, preferredKey: '', profile: { name: '', title: '', experience: '', portfolio: '' } };

/**
 * Everything the app saves lives in one folder (Windows: %APPDATA%\Upwork Job Decoder).
 * AI keys and the GitHub token are encrypted with Windows (DPAPI, via Electron safeStorage).
 */
class Store {
  constructor({ dir, safeStorage = null }) {
    this.dir = dir;
    this.safe = safeStorage;
    fs.mkdirSync(path.join(dir, 'history'), { recursive: true });
    this.cache = {};
    this.timers = {};
  }

  file(n) { return path.join(this.dir, n); }
  get(n, d) { if (!(n in this.cache)) this.cache[n] = readJson(this.file(n), d); return this.cache[n]; }
  set(n, v) { this.cache[n] = v; writeJson(this.file(n), v); }
  /** write soon (used for caches that change often) */
  setLater(n, v, ms = 1500) {
    this.cache[n] = v;
    clearTimeout(this.timers[n]);
    this.timers[n] = setTimeout(() => { try { writeJson(this.file(n), v); } catch (_) { /* ignore */ } }, ms);
    if (this.timers[n].unref) this.timers[n].unref();
  }
  flush() { for (const n of Object.keys(this.timers)) { clearTimeout(this.timers[n]); try { writeJson(this.file(n), this.cache[n]); } catch (_) { /* ignore */ } } this.timers = {}; }

  /* ---------- settings ---------- */
  settings() { return { ...DEFAULT_SETTINGS, ...(this.get('settings.json', {}) || {}) }; }
  saveSettings(patch) {
    const s = { ...this.settings(), ...patch };
    if (patch && patch.profile) s.profileUpdated = Date.now();
    this.set('settings.json', s);
    return s;
  }
  profileRecord() { const s = this.settings(); return { profile: s.profile, updated: s.profileUpdated || 0 }; }
  saveProfileRecord(r) { this.set('settings.json', { ...this.settings(), profile: { ...DEFAULT_SETTINGS.profile, ...(r.profile || {}) }, profileUpdated: r.updated || 0 }); }

  /* ---------- secrets ---------- */
  encrypt(text) {
    if (this.safe && this.safe.isEncryptionAvailable()) return { enc: 'safe', data: this.safe.encryptString(text).toString('base64') };
    return { enc: 'plain', data: Buffer.from(text, 'utf8').toString('base64') };
  }
  decrypt(blob) {
    if (!blob || !blob.data) return '';
    try {
      if (blob.enc === 'safe') return this.safe.decryptString(Buffer.from(blob.data, 'base64'));
      return Buffer.from(blob.data, 'base64').toString('utf8');
    } catch (_) { return ''; }
  }
  secrets() {
    const raw = readJson(this.file('secrets.json'), null);
    if (!raw) return { keys: [], githubToken: '', syncCode: '' };
    try { const s = JSON.parse(this.decrypt(raw) || '{}'); return { keys: s.keys || [], githubToken: s.githubToken || '', syncCode: s.syncCode || '' }; } catch (_) { return { keys: [], githubToken: '', syncCode: '' }; }
  }
  saveSecrets(s) { writeJson(this.file('secrets.json'), this.encrypt(JSON.stringify(s))); this._secretsCache = null; }
  encryptionKind() { return this.safe && this.safe.isEncryptionAvailable() ? 'safe' : 'plain'; }

  /** Keys with secrets, for the AI client (main process only). */
  fullKeys() { return this.secrets().keys; }
  githubToken() { return this.secrets().githubToken || ''; }

  /** Keys for the screens: never includes the secret itself. */
  publicKeys() {
    return this.secrets().keys.map((k) => ({ id: k.id, provider: k.provider, label: k.label || '', model: k.model || '', tier: k.tier, enabled: k.enabled !== false, baseUrl: k.baseUrl || '', masked: maskKey(k.key), lastTest: k.lastTest || null }));
  }

  /** Save or update a key. Returns the stored key id. An empty `key` keeps the old secret. */
  upsertKey(e) {
    const s = this.secrets();
    const prov = PROVIDERS[e.provider];
    if (!prov) throw new Error('Unknown provider.');
    const clean = cleanKey(e.key);
    const idx = e.id ? s.keys.findIndex((k) => k.id === e.id) : -1;
    const base = idx >= 0 ? s.keys[idx] : { id: 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5) };
    const next = {
      ...base, provider: e.provider, label: String(e.label || '').slice(0, 40), model: String(e.model || '').trim(),
      tier: e.tier === 'paid' ? 'paid' : 'free', enabled: e.enabled !== false, baseUrl: String(e.baseUrl || '').trim(),
      key: clean || base.key || '',
    };
    if (!next.key) throw new Error('Paste the key first.');
    // a test result only counts for exactly what was tested
    if (idx >= 0 && ['key', 'provider', 'model', 'baseUrl'].some((f) => (next[f] || '') !== (base[f] || ''))) delete next.lastTest;
    const changed = !!clean && clean !== base.key;
    if (idx >= 0) s.keys[idx] = next; else s.keys.push(next);
    this.saveSecrets(s);
    return { id: next.id, changed };
  }
  deleteKey(id) { const s = this.secrets(); s.keys = s.keys.filter((k) => k.id !== id); this.saveSecrets(s); }
  moveKey(id, dir) {
    const s = this.secrets();
    const i = s.keys.findIndex((k) => k.id === id);
    const j = i + (dir < 0 ? -1 : 1);
    if (i < 0 || j < 0 || j >= s.keys.length) return;
    [s.keys[i], s.keys[j]] = [s.keys[j], s.keys[i]];
    this.saveSecrets(s);
  }
  setKeyTest(id, result) { const s = this.secrets(); const k = s.keys.find((x) => x.id === id); if (k) { k.lastTest = { ok: !!result.ok, message: result.message, at: Date.now() }; this.saveSecrets(s); } }
  setGithubToken(t) { const s = this.secrets(); s.githubToken = String(t || '').replace(/\s+/g, ''); this.saveSecrets(s); }

  /** The pairing code for phone sync, encrypted like the keys. */
  syncCode() { return this.secrets().syncCode || ''; }
  setSyncCode(code) { const s = this.secrets(); s.syncCode = String(code || ''); this.saveSecrets(s); }
  syncState() { return this.get('sync.json', {}) || {}; }
  saveSync(patch) { const s = { ...this.syncState(), ...patch }; this.set('sync.json', s); return s; }
  /** What was deleted here and when, so sync does not bring it back. */
  deleted() { const d = this.get('deleted.json', {}) || {}; return { history: d.history || {}, learn: d.learn || {} }; }

  /* ---------- history ---------- */
  historyIndex() { return this.get('history-index.json', []) || []; }
  indexEntry(a) {
    return { id: a.id, title: a.title || 'Untitled job', createdAt: a.createdAt, updatedAt: a.updatedAt || a.createdAt, language: a.language, keywords: (a.keywords || []).slice(0, 8).map((k) => k.name), done: Object.values(a.stages || {}).every((x) => x === 'done') };
  }
  writeAnalysis(a) { writeJson(path.join(this.dir, 'history', a.id + '.json'), a); }
  saveAnalysis(a) {
    a.updatedAt = new Date().toISOString();
    this.writeAnalysis(a);
    const idx = this.historyIndex().filter((x) => x.id !== a.id);
    idx.unshift(this.indexEntry(a));
    this.set('history-index.json', idx);
    const d = this.deleted();
    if (d.history[a.id]) { delete d.history[a.id]; this.set('deleted.json', d); }
  }
  /** Bring back jobs still on disk but missing from the list (versions before 1.3.0 listed only 300). Returns how many. */
  restoreUnlisted() {
    const listed = new Set(this.historyIndex().map((x) => x.id));
    const gone = this.deleted().history;
    let files = [];
    try { files = fs.readdirSync(path.join(this.dir, 'history')); } catch (_) { return 0; }
    let n = 0;
    for (const f of files) {
      const id = f.endsWith('.json') ? f.slice(0, -5) : '';
      if (!id || listed.has(id) || gone[id]) continue;
      const a = this.loadAnalysis(id);
      if (a && a.id === id && typeof a.createdAt === 'string') { this.importAnalysis(a); n++; }
    }
    return n;
  }
  /** Store a job that came from the other device, keeping its dates. */
  importAnalysis(a) {
    if (!/^[\w-]+$/.test(a.id)) return;
    this.writeAnalysis(a);
    const idx = this.historyIndex().filter((x) => x.id !== a.id);
    const at = idx.findIndex((x) => x.createdAt < a.createdAt);
    idx.splice(at < 0 ? idx.length : at, 0, this.indexEntry(a));
    this.set('history-index.json', idx);
  }
  /** id -> dates, for comparing with the other device. */
  manifest() {
    const out = {};
    for (const x of this.historyIndex()) {
      let at = x.updatedAt;
      if (!at) { const a = this.loadAnalysis(x.id); if (!a) continue; at = a.updatedAt || a.createdAt; }
      out[x.id] = { createdAt: x.createdAt, updatedAt: at };
    }
    return out;
  }
  loadAnalysis(id) { if (!/^[\w-]+$/.test(id)) return null; return readJson(path.join(this.dir, 'history', id + '.json'), null); }
  /** Remove from this device without remembering it as deleted. */
  dropAnalysis(id) {
    if (!/^[\w-]+$/.test(id)) return;
    try { fs.unlinkSync(path.join(this.dir, 'history', id + '.json')); } catch (_) { /* ignore */ }
    this.set('history-index.json', this.historyIndex().filter((x) => x.id !== id));
  }
  deleteAnalysis(id) {
    if (!/^[\w-]+$/.test(id)) return;
    this.dropAnalysis(id);
    const d = this.deleted();
    d.history[id] = new Date().toISOString();
    this.set('deleted.json', d);
  }
  findByText(hash) { return this.historyIndex().find((x) => x.id.endsWith('-' + hash)); }

  /* ---------- learn list ---------- */
  learn() { return this.get('learn.json', {}) || {}; }
  setLearn(id, patch) {
    const l = this.learn();
    const d = this.deleted();
    if (patch === null) { delete l[id]; d.learn[id] = Date.now(); } else { l[id] = { ...(l[id] || {}), ...patch, updated: Date.now() }; delete d.learn[id]; }
    this.set('learn.json', l);
    this.set('deleted.json', d);
    return l;
  }
  replaceLearn(learn, gone) { this.set('learn.json', learn); this.set('deleted.json', { ...this.deleted(), learn: gone }); }
}

module.exports = { Store, readJson, writeJson };
