'use strict';
// Every action the screens can ask for. Kept free of Electron so it can be tested in plain Node.
const { PROVIDERS, cleanKey } = require('../core/providers');
const { Analyzer, hash } = require('./analyzer');
const P = require('../core/prompts');
const Tutor = require('../core/tutor');
const { wordCount } = require('../core/proposals');
const { extractJSON } = require('../core/json');
const { toMarkdown } = require('../core/export');
const T = require('../core/trend');

class Api {
  /**
   * @param {{store:object, ai:object, github:object, link:object, emit:Function, openExternal?:Function, openPath?:Function, launch?:Function}} d
   */
  constructor(d) {
    Object.assign(this, d);
    this.emit = d.emit || (() => {});
    this.analyzer = new Analyzer({ ai: d.ai, history: { save: (a) => d.store.saveAnalysis(a) }, emit: (ev, p) => this.emit('analyze:' + ev, p), getProfile: () => d.store.settings().profile });
    this.analysisCtl = null;
    this.trendCtl = null;
    this.detailCtl = null;
    this.running = null;
  }

  /* ---------------------------------------------------------------- settings & keys */
  settingsGet() { return { settings: this.store.settings(), encryption: this.store.encryptionKind(), providers: Object.values(PROVIDERS).map((p) => ({ id: p.id, label: p.label, tierHint: p.tierHint, keyUrl: p.keyUrl, help: p.help })), version: this.version || '' }; }
  settingsSet(patch) { return this.store.saveSettings(patch || {}); }

  keysList() { return { keys: this.store.publicKeys(), githubToken: !!this.store.githubToken() }; }
  keysSave(entry) {
    const r = this.store.upsertKey(entry);
    if (r.changed || !entry.id) this.ai.state.clearKey(r.id);
    return { id: r.id, keys: this.store.publicKeys() };
  }
  keysDelete(id) { this.store.deleteKey(id); this.ai.state.clearKey(id); return { keys: this.store.publicKeys() }; }
  keysMove({ id, dir }) { this.store.moveKey(id, dir); return { keys: this.store.publicKeys() }; }

  /** Test a saved key (by id) or an unsaved one typed into the form. */
  async keysTest(entry) {
    let key;
    if (entry.id && !cleanKey(entry.key)) {
      key = this.store.fullKeys().find((k) => k.id === entry.id);
      if (!key) return { ok: false, message: 'Key not found. Save it first.' };
      key = { ...key, provider: entry.provider || key.provider, model: entry.model != null ? entry.model : key.model, baseUrl: entry.baseUrl != null ? entry.baseUrl : key.baseUrl };
    } else {
      key = { id: entry.id || 'draft', provider: entry.provider, label: entry.label, key: entry.key, model: entry.model || '', baseUrl: entry.baseUrl || '', tier: entry.tier, enabled: true };
    }
    const res = await this.ai.testKey(key);
    if (entry.id) this.store.setKeyTest(entry.id, res);
    return res;
  }
  githubTokenSave(t) { this.store.setGithubToken(t); return { has: !!this.store.githubToken() }; }
  githubTokenTest(t) {
    if (t && String(t).trim()) this.store.setGithubToken(t);
    return this.github.testToken();
  }

  /* ---------------------------------------------------------------- analysis */
  analyzeStart({ text, language, force }) {
    const t = String(text || '').trim();
    if (t.length < 30) throw new Error('Paste the full job description first (at least a few sentences).');
    if (this.running) throw new Error('An analysis is already running. Wait for it or press Stop.');
    const lang = language || this.store.settings().language;
    const h = hash(t + lang);
    if (!force) {
      const prev = this.store.findByText(h);
      const a = prev && this.store.loadAnalysis(prev.id);
      if (a && Object.values(a.stages).every((s) => s === 'done')) { this.emit('analyze:done', { analysis: a, cached: true }); return { id: a.id, cached: true }; }
    }
    const existing = !force && this.store.findByText(h) ? this.store.loadAnalysis(this.store.findByText(h).id) : null;
    return this._run({ jobText: t, language: lang, existing });
  }
  analyzeRetry({ id }) {
    if (this.running) throw new Error('An analysis is already running.');
    const a = this.store.loadAnalysis(id);
    if (!a) throw new Error('That analysis was not found.');
    for (const s of Object.keys(a.stages)) if (a.stages[s] === 'error' || a.stages[s] === 'running') a.stages[s] = 'pending';
    return this._run({ jobText: a.jobText, language: a.language, existing: a });
  }
  _run({ jobText, language, existing }) {
    this.analysisCtl = new AbortController();
    const ctl = this.analysisCtl;
    const id = existing ? existing.id : null;
    this.running = this.analyzer.run({ jobText, language, signal: ctl.signal, existing }).then((a) => a, (e) => {
      if (e.code === 'cancelled') this.emit('analyze:cancelled', {});
      else this.emit('analyze:error', { message: e.message });
    }).finally(() => { this.running = null; });
    return { id, started: true };
  }
  /* ---------------------------------------------------------------- proposals */
  /** Write (or rewrite) only the proposals of a saved analysis. */
  async proposalsWrite({ id }) {
    if (this.running) throw new Error('Wait for the current analysis to finish (or press Stop) first.');
    const a = this.store.loadAnalysis(id);
    if (!a) throw new Error('That analysis was not found.');
    const job = this.analyzer.writeProposals(a).then(() => {
      a.stages.proposals = 'done';
      delete a.errors.proposals;
      this.store.saveAnalysis(a);
      return a;
    });
    this.running = job.catch(() => {}).finally(() => { this.running = null; });
    return job;
  }
  /** Keep the user's edits and which proposal they chose. */
  proposalSave({ id, index, text, selected }) {
    const live = this.running && this.analyzer.current && this.analyzer.current.id === id ? this.analyzer.current : null;
    const a = live || this.store.loadAnalysis(id);
    const v = a && a.proposals && a.proposals.variants[index];
    if (!v) throw new Error('That proposal was not found.');
    if (typeof text === 'string') { v.text = text.slice(0, 5000); v.words = wordCount(v.text); }
    if (selected) a.proposals.selected = index;
    this.store.saveAnalysis(a);
    return a.proposals;
  }

  /* ---------------------------------------------------------------- tutor */
  tutorSet(p) {
    const term = String((p && p.term) || '').trim().slice(0, 600);
    if (!term) throw new Error('Select some text first.');
    this.tutorTopic = { term, context: String(p.context || '').slice(0, 3000), jobTitle: String(p.jobTitle || '').slice(0, 120), language: p.language || this.store.settings().language };
    return this.tutorTopic;
  }
  tutorInit() { return { topic: this.tutorTopic || null, theme: this.store.settings().theme }; }
  async tutorAsk({ topic, history, question }) {
    const t = topic || this.tutorTopic;
    if (!t || !t.term) throw new Error('Select some text first.');
    const res = await this.ai.generate({ system: Tutor.system(t.language), prompt: Tutor.prompt({ ...t, history, question }), json: false, maxTokens: 4000, task: 'teach', language: t.language });
    return { text: res.text, model: `${res.keyLabel} · ${res.model}` };
  }

  analyzeCancel() { if (this.analysisCtl) this.analysisCtl.abort(); return { ok: true }; }
  isRunning() { return !!this.running; }
  async whenIdle() { if (this.running) await this.running; }

  /* ---------------------------------------------------------------- history & learn list */
  historyList() { return this.store.historyIndex(); }
  historyGet(id) { return this.store.loadAnalysis(id); }
  historyDelete(id) { this.store.deleteAnalysis(id); return this.store.historyIndex(); }
  /** Delete saved jobs older than `days` (0 = all of them). Returns how many were removed. */
  historyCleanup({ days }) {
    const n = Number(days);
    if (!Number.isFinite(n) || n < 0) throw new Error('Choose what to delete.');
    const before = new Date(Date.now() - n * 86400000).toISOString();
    const running = this.running && this.analyzer.current ? this.analyzer.current.id : null;
    const ids = this.store.historyIndex().filter((x) => x.id !== running && (n === 0 || x.createdAt < before)).map((x) => x.id);
    for (const id of ids) this.store.deleteAnalysis(id);
    return { removed: ids.length, left: this.store.historyIndex().length };
  }
  learnClear() { for (const id of Object.keys(this.store.learn())) this.store.setLearn(id, null); return { ok: true }; }
  /** The job being written right now, which sync must leave alone. */
  runningId() { return this.running && this.analyzer.current ? this.analyzer.current.id : null; }
  historyMarkdown(id) { const a = this.store.loadAnalysis(id); if (!a) throw new Error('Not found.'); return { name: (a.title || 'job').replace(/[^\w .-]+/g, '').trim().slice(0, 60) || 'job', markdown: toMarkdown(a) }; }

  learnList() {
    const learn = this.store.learn();
    const agg = new Map();
    for (const h of this.store.historyIndex()) {
      const a = this.store.loadAnalysis(h.id);
      if (!a) continue;
      for (const k of a.keywords || []) {
        const e = agg.get(k.id) || { id: k.id, name: k.name, category: k.category, query: k.query, jobs: 0, last: a.createdAt, what: (k.lesson && k.lesson.what_is_it) || k.what || '' };
        e.jobs++;
        if (a.createdAt > e.last) e.last = a.createdAt;
        agg.set(k.id, e);
      }
    }
    for (const [id, v] of Object.entries(learn)) if (!agg.has(id) && v.name) agg.set(id, { id, name: v.name, category: v.category || 'Other', query: v.query || v.name, jobs: 0, last: '', what: '' });
    return [...agg.values()].map((e) => ({ ...e, status: (learn[e.id] && learn[e.id].status) || 'new' })).sort((a, b) => b.jobs - a.jobs || a.name.localeCompare(b.name));
  }
  learnSet({ id, status, name, category, query }) {
    this.store.setLearn(id, status === 'none' ? null : { status, name, category, query });
    return this.learnList();
  }

  /* ---------------------------------------------------------------- trends */
  /** Resolve one keyword's trend: SkillScope's numbers when it tracks the skill, otherwise live GitHub. */
  async trendOne(kw, { signal, priority = 6 } = {}) {
    const ss = this.link.trendFor(kw.id);
    if (ss) return { id: kw.id, source: 'skillscope', verdict: ss.verdict, changePct: ss.changePct, volume: ss.volume, ssName: ss.ssName, spark: ss.monthly.slice(-6).map((m) => m.share) };
    const q = kw.query || kw.name;
    const r = await this.github.quickTrend(q, { signal, priority });
    return { id: kw.id, source: 'github', verdict: r.verdict, changePct: r.changePct, volume: r.volume, spark: r.windows.slice().reverse().map((w) => (w.total ? (w.count / w.total) * 1e4 : null)) };
  }

  trendQuick({ keywords }) {
    if (this.trendCtl) this.trendCtl.abort();
    const ctl = (this.trendCtl = new AbortController());
    const list = (keywords || []).slice(0, 20);
    // Instant ones first (no network), then live ones in order of importance
    (async () => {
      const instant = list.filter((k) => this.link.trendFor(k.id));
      const live = list.filter((k) => !this.link.trendFor(k.id));
      for (const k of instant) this.emit('trend:update', await this.trendOne(k));
      for (const k of live) {
        if (ctl.signal.aborted) return;
        try { this.emit('trend:update', await this.trendOne(k, { signal: ctl.signal })); } catch (e) {
          if (e.code === 'cancelled') return;
          this.emit('trend:update', { id: k.id, error: e.message, code: e.code });
          if (e.code === 'network') return;
        }
      }
    })();
    return { started: true, count: list.length };
  }

  /** Full detail panel data, streamed in pieces. */
  trendDetail({ id, name, query }) {
    if (this.detailCtl) this.detailCtl.abort();
    const ctl = (this.detailCtl = new AbortController());
    const send = (part, data) => { if (!ctl.signal.aborted) this.emit('detail:update', { id, part, data }); };
    const q = query || name;
    (async () => {
      const ss = this.link.trendFor(id);
      send('skillscope', { link: this.link.info(), trend: ss });
      for (const kind of ['top', 'hot', 'learn']) {
        try { send(kind, await this.github.repos(q, kind, { signal: ctl.signal, priority: 2 })); } catch (e) { if (e.code === 'cancelled') return; send(kind, { error: e.message, code: e.code }); if (e.code === 'network') return; }
      }
      try {
        const months = await this.github.monthly(q, { signal: ctl.signal, priority: 4, onMonth: (m) => send('monthly', { months: m, partial: true }) });
        send('monthly', { months, partial: false });
      } catch (e) { if (e.code === 'cancelled') return; send('monthly', { error: e.message, code: e.code }); }
    })();
    return { started: true };
  }
  trendDetailCancel() { if (this.detailCtl) this.detailCtl.abort(); return { ok: true }; }

  /* ---------------------------------------------------------------- GitHub project viewer */
  async repoOpen({ fullName }) { return this.github.repoInfo(fullName); }
  async repoFile({ fullName, path }) { return { path, text: await this.github.file(fullName, path) }; }
  async repoExplain({ fullName, language }) {
    const lang = language || this.store.settings().language;
    const cacheKey = `${fullName}|${lang}`;
    const saved = this.store.get('explain.json', {}) || {};
    if (saved[cacheKey]) return { explanation: saved[cacheKey], cached: true };
    const info = await this.github.repoInfo(fullName);
    const pr = P.explainRepoPrompt(info.repo, info.readme, info.files.filter((f) => f.label !== 'Skip').map((f) => f.path), lang);
    let last = '';
    for (let i = 0; i < 2; i++) {
      const res = await this.ai.generate({ system: pr.system, prompt: i ? pr.prompt + `\n\nYour previous reply was not valid JSON (${last}). Reply with ONE valid JSON object only.` : pr.prompt, json: true, maxTokens: 4096, task: 'teach', language: lang });
      const parsed = extractJSON(res.text);
      if (parsed.ok) {
        const ex = P.normRepoExplain(parsed.value);
        saved[cacheKey] = ex;
        this.store.set('explain.json', saved);
        return { explanation: ex, cached: false, model: res.model };
      }
      last = parsed.error;
    }
    throw new Error('The AI answered in a form the app could not read. Try again.');
  }

  /* ---------------------------------------------------------------- misc */
  skillscopeInfo() { return this.link.info(); }
  skillscopeOpen() {
    const info = this.link.info();
    if (!info.installed) return { ok: false, message: 'SkillScope was not found on this computer (looked in %LOCALAPPDATA%\\Programs\\SkillScope).' };
    if (this.launch) this.launch(info.exe);
    return { ok: true };
  }
  openExternal(url) {
    if (!/^https?:\/\//i.test(String(url || ''))) return { ok: false };
    if (this.openExternalImpl) this.openExternalImpl(url);
    return { ok: true };
  }
}

module.exports = { Api };
