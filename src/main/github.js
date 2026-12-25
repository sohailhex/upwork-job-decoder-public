'use strict';
const T = require('../core/trend');
const { labelTree } = require('../core/repofiles');

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

/** GitHub client: rate-limit aware queue (search is only 10/min without a token), disk cache. */
class GitHub {
  /**
   * @param {{getToken?:Function, fetchImpl?:Function, now?:Function, sleep?:Function, cache?:{get:Function,set:Function}, base?:string, onWait?:Function}} o
   */
  constructor(o = {}) {
    this.getToken = o.getToken || (() => '');
    this.fetch = o.fetchImpl || ((...a) => fetch(...a));
    this.now = o.now || (() => Date.now());
    this.sleep = o.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.cache = o.cache || { get: () => undefined, set: () => {} };
    this.base = (o.base || 'https://api.github.com').replace(/\/+$/, '');
    this.onWait = o.onWait || (() => {});
    this.searchLimit = 10;        // updated from response headers
    this.stamps = [];             // timestamps of recent search calls
    this.queue = [];
    this.running = false;
    this.blockedUntil = 0;
  }

  headers(raw) {
    const h = { Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'UpworkJobDecoder' };
    const t = String(this.getToken() || '').trim();
    if (t) h.Authorization = `Bearer ${t}`;
    return h;
  }

  /** Serialise search calls; higher priority (lower number) first. */
  schedule(fn, priority = 5, signal) {
    return new Promise((resolve, reject) => {
      this.queue.push({ fn, priority, resolve, reject, signal, seq: this.queue.length });
      this.queue.sort((a, b) => a.priority - b.priority || a.seq - b.seq);
      this.pump();
    });
  }

  async pump() {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length) {
        const job = this.queue.shift();
        if (job.signal && job.signal.aborted) { job.reject(Object.assign(new Error('Cancelled'), { code: 'cancelled' })); continue; }
        // sliding window: at most (limit - 1) searches per 60 s
        let waited = false;
        for (;;) {
          const now = this.now();
          this.stamps = this.stamps.filter((t) => now - t < 60000);
          const wait = Math.max(this.blockedUntil - now, this.stamps.length >= Math.max(1, this.searchLimit - 1) ? 60000 - (now - this.stamps[0]) + 200 : 0);
          if (wait <= 0) { if (waited) this.onWait(0); break; }
          waited = true;
          this.onWait(Math.ceil(wait / 1000));
          await this.sleep(Math.min(wait, 5000));
          if (job.signal && job.signal.aborted) break;
        }
        if (job.signal && job.signal.aborted) { job.reject(Object.assign(new Error('Cancelled'), { code: 'cancelled' })); continue; }
        this.stamps.push(this.now());
        try { job.resolve(await job.fn()); } catch (e) { job.reject(e); }
      }
    } finally { this.running = false; }
  }

  async call(path, { raw = false, priority = 5, signal, search = false } = {}) {
    const doFetch = async () => {
      let res;
      try { res = await this.fetch(this.base + path, { headers: this.headers(raw), signal }); } catch (e) {
        if (signal && signal.aborted) throw Object.assign(new Error('Cancelled'), { code: 'cancelled' });
        const n = new Error('Cannot reach GitHub. Check your internet connection.'); n.code = 'network'; throw n;
      }
      const lim = Number(res.headers.get('x-ratelimit-limit'));
      if (search && lim > 0) this.searchLimit = lim;
      if (res.status === 403 || res.status === 429) {
        const text = await res.text();
        const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000;
        const retry = Number(res.headers.get('retry-after')) * 1000;
        const remaining = res.headers.get('x-ratelimit-remaining');
        if (remaining === '0' || /rate limit|abuse|secondary/i.test(text)) {
          const until = retry ? this.now() + retry : reset > this.now() ? reset + 500 : this.now() + 60000;
          this.blockedUntil = Math.min(until, this.now() + 5 * 60000);
          const e = new Error('GitHub rate limit reached. Add a free GitHub token in Settings for 3x more speed.');
          e.code = 'rate_limit';
          throw e;
        }
        const e = new Error(`GitHub refused the request (${res.status}).`); e.code = 'denied'; throw e;
      }
      if (res.status === 404) { const e = new Error('Not found on GitHub.'); e.code = 'not_found'; throw e; }
      if (res.status === 422) { const e = new Error('GitHub could not understand that search.'); e.code = 'bad_query'; throw e; }
      if (!res.ok) { const e = new Error(`GitHub error ${res.status}.`); e.code = 'github_error'; throw e; }
      return raw ? await res.text() : await res.json();
    };
    if (search) {
      // each attempt goes through the queue again so waiting is honoured
      let lastErr;
      for (let attempt = 0; attempt < 3; attempt++) {
        try { return await this.schedule(doFetch, priority, signal); } catch (e) { lastErr = e; if (e.code !== 'rate_limit') throw e; }
      }
      throw lastErr;
    }
    return doFetch();
  }

  async cached(key, ttl, producer) {
    const hit = this.cache.get(key);
    if (hit && this.now() - hit.t < ttl) return hit.v;
    const v = await producer();
    this.cache.set(key, { t: this.now(), v });
    return v;
  }

  static term(q) {
    const t = String(q || '').trim();
    if (!t) return '';
    return /\s/.test(t) ? `"${t}"` : t;
  }

  async count(term, from, to, { priority = 5, signal } = {}) {
    const q = `${term ? GitHub.term(term) + ' in:name,description,topics ' : ''}created:${from}..${to}`;
    const ttl = to < T.ymd(this.now() - 3 * DAY) ? 30 * DAY : 20 * HOUR;
    const key = `count|${q}`;
    return this.cached(key, ttl, async () => {
      const j = await this.call(`/search/repositories?q=${encodeURIComponent(q)}&per_page=1`, { priority, signal, search: true });
      return j.total_count;
    });
  }

  /** Three recent windows -> trend verdict. Quick: 6 searches the first time (3 shared across all keywords). */
  async quickTrend(term, { priority = 5, signal } = {}) {
    const wins = T.recentWindows(this.now());
    const out = [];
    for (const w of wins) {
      const total = await this.count('', w.from, w.to, { priority: priority - 1, signal });
      const count = await this.count(term, w.from, w.to, { priority, signal });
      out.push({ ...w, count, total });
    }
    const tr = T.trendFromWindows(out);
    return { term, windows: out, ...tr, at: this.now() };
  }

  /** Twelve months for the detail chart; calls onMonth as each arrives. */
  async monthly(term, { priority = 3, signal, onMonth } = {}) {
    const months = T.lastMonths(this.now());
    const out = [];
    for (const m of months) {
      const total = await this.count('', m.from, m.to, { priority: priority - 1, signal });
      const count = await this.count(term, m.from, m.to, { priority, signal });
      const row = { ...m, count, total };
      out.push(row);
      if (onMonth) onMonth(T.monthlyShares(out));
    }
    return T.monthlyShares(out);
  }

  mapRepo(r) {
    return {
      full_name: r.full_name, name: r.name, owner: r.owner && r.owner.login, description: r.description || '', stars: r.stargazers_count || 0,
      forks: r.forks_count || 0, language: r.language || '', updated: r.pushed_at || r.updated_at, created: r.created_at, topics: (r.topics || []).slice(0, 6),
      url: r.html_url, license: r.license && r.license.spdx_id && r.license.spdx_id !== 'NOASSERTION' ? r.license.spdx_id : '', default_branch: r.default_branch || 'main',
    };
  }

  /** kind: top (all time), hot (created in last 90 days), learn (tutorials / awesome lists / starters) */
  async repos(term, kind, { priority = 2, signal } = {}) {
    const t = GitHub.term(term);
    let q;
    if (kind === 'hot') q = `${t} in:name,description,topics created:>=${T.ymd(this.now() - 90 * DAY)}`;
    else if (kind === 'learn') q = `${t} in:name,description,topics (tutorial OR course OR learn OR examples OR starter OR awesome)`;
    else q = `${t} in:name,description,topics`;
    const key = `repos|${kind}|${q}`;
    return this.cached(key, 6 * HOUR, async () => {
      const j = await this.call(`/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=8`, { priority, signal, search: true });
      return { total: j.total_count, items: (j.items || []).map((r) => this.mapRepo(r)) };
    });
  }

  async repoInfo(fullName, { signal } = {}) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(fullName)) throw Object.assign(new Error('That is not a valid repository name.'), { code: 'bad_query' });
    return this.cached(`repo|${fullName}`, 3 * HOUR, async () => {
      const meta = await this.call(`/repos/${fullName}`, { signal });
      let readme = '';
      try { readme = await this.call(`/repos/${fullName}/readme`, { raw: true, signal }); } catch (e) { if (e.code !== 'not_found') throw e; }
      let files = [];
      try {
        const tree = await this.call(`/repos/${fullName}/git/trees/${encodeURIComponent(meta.default_branch)}?recursive=1`, { signal });
        files = labelTree((tree.tree || []).filter((x) => x.type === 'blob').map((x) => x.path)).slice(0, 400);
        files.forEach((f, i) => { const o = (tree.tree || []).find((x) => x.path === f.path); f.size = o && o.size; });
      } catch (e) { if (e.code !== 'not_found') throw e; }
      return { repo: this.mapRepo(meta), readme: String(readme).slice(0, 60000), files };
    });
  }

  async file(fullName, path, { signal } = {}) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(fullName)) throw Object.assign(new Error('Invalid repository.'), { code: 'bad_query' });
    const enc = path.split('/').map(encodeURIComponent).join('/');
    return this.cached(`file|${fullName}|${path}`, 3 * HOUR, async () => {
      const text = await this.call(`/repos/${fullName}/contents/${enc}`, { raw: true, signal });
      return String(text).slice(0, 120000);
    });
  }

  async testToken() {
    try {
      const res = await this.fetch(this.base + '/rate_limit', { headers: this.headers(false) });
      if (res.status === 401) return { ok: false, message: 'GitHub rejected this token. Create a new one (no special permissions needed for reading).' };
      const j = await res.json();
      const s = (j.resources && j.resources.search) || {};
      return { ok: true, message: `Token works ✓  Search limit: ${s.limit} per minute.`, limit: s.limit };
    } catch (e) { return { ok: false, message: 'Cannot reach GitHub. Check your internet connection.' }; }
  }
}

module.exports = { GitHub };
