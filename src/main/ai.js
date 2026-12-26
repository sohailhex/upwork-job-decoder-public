'use strict';
const { PROVIDERS, cleanKey, rankGeminiModels, geminiThinkingConfig, rankOpenAICompat, rankAnthropic } = require('../core/providers');
const routing = require('../core/routing');
const { classifyHttp, classifyNetworkError, nextPacificMidnight, formatLocalTime } = require('../core/aierr');

const MIN = 60 * 1000;
const HOUR = 60 * MIN;

class AIError extends Error {
  constructor(code, message, extra) {
    super(message);
    this.name = 'AIError';
    this.code = code;
    Object.assign(this, extra || {});
  }
}

/** Small persistent memory about which key+model combinations are used up / retired / busy. */
class AIState {
  constructor(data, save) {
    this.d = Object.assign({ exhausted: {}, unavailable: {}, noThinking: {}, noJsonMode: {}, models: {} }, data || {});
    this.save = save || (() => {});
    this.busy = {};       // memory only (5 min)
    this.badKeys = {};    // memory only
  }
  _clean(map, now) { for (const k of Object.keys(map)) if (map[k] <= now) delete map[k]; }
  until(kind, key, now = Date.now()) {
    const map = kind === 'busy' ? this.busy : this.d[kind];
    const v = map[key];
    if (v && v > now) return v;
    if (v) delete map[key];
    return 0;
  }
  mark(kind, key, until) {
    const map = kind === 'busy' ? this.busy : this.d[kind];
    map[key] = until;
    if (kind !== 'busy') this.save(this.d);
  }
  flag(kind, key, val = true) { this.d[kind][key] = val; this.save(this.d); }
  clearKey(keyId) {
    for (const kind of ['exhausted', 'unavailable']) for (const k of Object.keys(this.d[kind])) if (k.startsWith(keyId + '|')) delete this.d[kind][k];
    for (const k of Object.keys(this.busy)) if (k.startsWith(keyId + '|')) delete this.busy[k];
    delete this.badKeys[keyId];
    delete this.d.models[keyId];
    this.save(this.d);
  }
}

class AIClient {
  /**
   * @param {object} o
   * @param {()=>object[]} o.getKeys   returns full key entries (with secrets)
   * @param {()=>object} o.getSettings
   * @param {AIState} o.state
   * @param {Function} [o.fetchImpl]
   * @param {Function} [o.sleep]
   * @param {Function} [o.now]
   * @param {object} [o.baseOverrides] provider id -> base URL (tests)
   */
  constructor(o) {
    this.getKeys = o.getKeys;
    this.getSettings = o.getSettings || (() => ({}));
    this.state = o.state;
    this.fetch = o.fetchImpl || ((...a) => fetch(...a));
    this.sleep = o.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.now = o.now || (() => Date.now());
    this.baseOverrides = o.baseOverrides || {};
    this.timeoutMs = o.timeoutMs || 0; // 0 = decide by the size of the answer
  }

  /* ---------------------------------------------------------------- plumbing */

  base(key) {
    if (key.provider === 'custom') return String(key.baseUrl || '').replace(/\/+$/, '');
    if (key.provider === 'cloudflare' && !this.baseOverrides.cloudflare) return PROVIDERS.cloudflare.base.replace('{account}', encodeURIComponent(String(key.baseUrl || '').trim()));
    return (this.baseOverrides[key.provider] || PROVIDERS[key.provider].base).replace(/\/+$/, '');
  }

  orderedKeys(only) {
    const mode = (this.getSettings().aiMode) || 'free-first';
    let keys = (this.getKeys() || []).filter((k) => k.enabled !== false && cleanKey(k.key));
    // the key picked next to the Analyze button goes first, whatever the mode says
    const chosen = !only && keys.find((k) => k.id === this.getSettings().preferredKey);
    if (only) keys = keys.filter((k) => k.id === only);
    if (mode === 'free-only') keys = keys.filter((k) => k.tier !== 'paid');
    if (mode === 'paid-only') keys = keys.filter((k) => k.tier === 'paid');
    const rank = (k) => (mode === 'paid-first' ? (k.tier === 'paid' ? 0 : 1) : (k.tier === 'paid' ? 1 : 0));
    const sorted = keys.map((k, i) => ({ k, i })).sort((a, b) => rank(a.k) - rank(b.k) || a.i - b.i).map((x) => x.k);
    return chosen ? [chosen, ...sorted.filter((k) => k.id !== chosen.id)] : sorted;
  }

  async http(url, init, signal, timeoutMs) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), this.timeoutMs || timeoutMs || 60000);
    const onAbort = () => ctl.abort();
    if (signal) {
      if (signal.aborted) ctl.abort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    try {
      const res = await this.fetch(url, { ...init, signal: ctl.signal });
      const text = await res.text();
      return { ok: res.ok, status: res.status, headers: res.headers, text };
    } catch (e) {
      if (signal && signal.aborted) throw new AIError('cancelled', 'Cancelled.');
      return { ok: false, status: 0, headers: null, text: '', netError: classifyNetworkError(e) };
    } finally {
      clearTimeout(t);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  }

  /* ---------------------------------------------------------------- model discovery */

  async modelsFor(key, signal) {
    const prov = PROVIDERS[key.provider];
    const cached = this.state.d.models[key.id];
    const now = this.now();
    if (cached && now - cached.t < 6 * HOUR && cached.list.length) return cached.list;
    let list = [];
    try {
      list = await this.discover(key, signal);
    } catch (e) {
      if (e.code === 'cancelled') throw e;
    }
    if (!list.length) list = prov.fallbackModels.slice();
    if (list.length) { this.state.d.models[key.id] = { t: now, list }; this.state.save(this.state.d); }
    return list;
  }

  async discover(key, signal) {
    const k = cleanKey(key.key);
    const base = this.base(key);
    if (key.provider === 'gemini') {
      const names = [];
      let pageToken = '';
      for (let page = 0; page < 3; page++) {
        const url = `${base}/v1beta/models?pageSize=1000${pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''}`;
        const r = await this.http(url, { method: 'GET', headers: { 'x-goog-api-key': k } }, signal);
        if (!r.ok) return names.length ? rankGeminiModels(names) : [];
        const j = JSON.parse(r.text || '{}');
        names.push(...(j.models || []));
        pageToken = j.nextPageToken || '';
        if (!pageToken) break;
      }
      return rankGeminiModels(names);
    }
    if (key.provider === 'anthropic') {
      const r = await this.http(`${base}/v1/models?limit=100`, { method: 'GET', headers: { 'x-api-key': k, 'anthropic-version': '2023-06-01' } }, signal);
      if (!r.ok) return [];
      return rankAnthropic((JSON.parse(r.text || '{}').data || []));
    }
    if (key.provider === 'custom') return key.model ? [key.model] : [];
    if (key.provider === 'cloudflare' || key.provider === 'cohere') return []; // no OpenAI-style model list: use the built-in names
    const r = await this.http(`${base}/models`, { method: 'GET', headers: { Authorization: `Bearer ${k}` } }, signal);
    if (!r.ok) return [];
    const j = JSON.parse(r.text || '{}');
    return rankOpenAICompat(key.provider, j.data || j.models || []);
  }

  async candidateModels(key, signal) {
    const auto = await this.modelsFor(key, signal);
    const wanted = String(key.model || '').trim();
    if (!wanted) return auto;
    return [wanted, ...auto.filter((m) => m !== wanted)];
  }

  /* ---------------------------------------------------------------- request builders */

  build(key, model, o, flags) {
    const k = cleanKey(key.key);
    const base = this.base(key);
    const maxTokens = flags.maxTokens;
    if (key.provider === 'gemini') {
      const gc = { temperature: o.temperature, maxOutputTokens: maxTokens };
      if (o.json) gc.responseMimeType = 'application/json';
      const th = this.state.d.noThinking[model] ? null : geminiThinkingConfig(model);
      if (th && !flags.noThinking) gc.thinkingConfig = th;
      const body = { contents: [{ role: 'user', parts: [{ text: o.prompt }] }], generationConfig: gc };
      if (o.system) body.systemInstruction = { parts: [{ text: o.system }] };
      return {
        url: `${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        init: { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': k }, body: JSON.stringify(body) },
      };
    }
    if (key.provider === 'anthropic') {
      const body = { model, max_tokens: maxTokens, temperature: Math.min(1, o.temperature), messages: [{ role: 'user', content: o.prompt }] };
      if (o.system) body.system = o.system;
      return { url: `${base}/v1/messages`, init: { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': k, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(body) } };
    }
    const messages = [];
    if (o.system) messages.push({ role: 'system', content: o.system });
    messages.push({ role: 'user', content: o.prompt });
    const body = { model, messages };
    if (!/^(o\d|gpt-5)/.test(model)) body.temperature = o.temperature; // GPT-5 / o-series reject custom temperature
    let outTokens = maxTokens;
    // Groq's free plan counts prompt + requested answer against 8,000 tokens a minute
    if (key.provider === 'groq' && key.tier !== 'paid') {
      const promptTokens = Math.ceil(((o.system || '').length + o.prompt.length) / 3.5);
      outTokens = Math.min(maxTokens, Math.max(1024, 7600 - promptTokens));
    }
    if (key.provider === 'openai') body.max_completion_tokens = outTokens; else body.max_tokens = outTokens;
    if (key.provider === 'groq' && /gpt-oss/.test(model) && !flags.noThinking && !this.state.d.noThinking[model]) body.reasoning_effort = 'low';
    if (o.json && !this.state.d.noJsonMode[key.provider + '|' + model] && !flags.noJsonMode) body.response_format = { type: 'json_object' };
    const headers = { 'content-type': 'application/json', Authorization: `Bearer ${k}` };
    if (key.provider === 'openrouter') { headers['HTTP-Referer'] = 'https://localhost/upwork-job-decoder'; headers['X-Title'] = 'Upwork Job Decoder'; }
    return { url: `${base}/chat/completions`, init: { method: 'POST', headers, body: JSON.stringify(body) } };
  }

  parse(key, text) {
    let j;
    try { j = JSON.parse(text); } catch (_) { return { text: '', finish: 'BAD_JSON', blocked: false }; }
    if (key.provider === 'gemini') {
      const c = (j.candidates || [])[0];
      const parts = (c && c.content && c.content.parts) || [];
      const out = parts.filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join('');
      const finish = (c && c.finishReason) || (j.promptFeedback && j.promptFeedback.blockReason ? 'BLOCKED' : 'UNKNOWN');
      const blocked = !!(j.promptFeedback && j.promptFeedback.blockReason) || /SAFETY|BLOCK|PROHIBITED|RECITATION/.test(finish);
      return { text: out, finish, blocked, usage: j.usageMetadata };
    }
    if (key.provider === 'anthropic') {
      const out = (j.content || []).filter((p) => p.type === 'text').map((p) => p.text).join('');
      return { text: out, finish: j.stop_reason === 'max_tokens' ? 'MAX_TOKENS' : (j.stop_reason || 'STOP'), blocked: j.stop_reason === 'refusal', usage: j.usage };
    }
    const ch = (j.choices || [])[0] || {};
    let content = ch.message && ch.message.content;
    if (Array.isArray(content)) content = content.map((p) => (typeof p === 'string' ? p : p.text || '')).join('');
    return { text: typeof content === 'string' ? content : '', finish: ch.finish_reason === 'length' ? 'MAX_TOKENS' : (ch.finish_reason || 'STOP'), blocked: ch.finish_reason === 'content_filter', usage: j.usage };
  }

  /* ---------------------------------------------------------------- one model, with retries */

  /**
   * Try one key+model until it answers or we must give up on it.
   * Throws {kind, message, ...} (plain object) when the model should be skipped.
   */
  async attempt(key, model, o, status, signal) {
    const sk = `${key.id}|${model}`;
    const flags = { maxTokens: o.maxTokens, noThinking: false, noJsonMode: false };
    let boosted = false;
    let emptyRetries = 0;
    let waits = 0;
    let serverRetries = 0;
    let netRetries = 0;
    const label = `${PROVIDERS[key.provider].label}${key.label ? ' · ' + key.label : ''} · ${model}`;

    for (let n = 0; n < 8; n++) {
      if (signal && signal.aborted) throw new AIError('cancelled', 'Cancelled.');
      const { url, init } = this.build(key, model, o, flags);
      status(`Asking ${label}…`);
      const limit = o.quick ? 30000 : Math.min(100000, Math.max(45000, flags.maxTokens * 10));
      const r = await this.http(url, init, signal, limit);

      if (r.ok) {
        const p = this.parse(key, r.text);
        if (p.text && p.text.trim()) {
          if (p.finish === 'MAX_TOKENS' && !boosted && o.json) {
            // answer was cut off: ask again with more room (keeps what is cheap, fixes what is not)
            boosted = true;
            flags.maxTokens = Math.min(flags.maxTokens * 3, key.provider === 'gemini' ? 65000 : 32000);
            status('Reply was cut off — asking again with more room…');
            continue;
          }
          return { text: p.text, finish: p.finish, usage: p.usage, provider: key.provider, model, keyId: key.id, keyLabel: key.label || PROVIDERS[key.provider].label };
        }
        // empty answer
        if (p.finish === 'MAX_TOKENS' && !boosted) {
          boosted = true;
          flags.maxTokens = Math.min(flags.maxTokens * 3, key.provider === 'gemini' ? 65000 : 32000);
          flags.noThinking = false;
          status('Model used all its room on thinking — asking again with more room…');
          continue;
        }
        if (p.blocked) throw { kind: 'blocked', message: `${label} refused to answer (${p.finish}).` };
        if (emptyRetries < 1) { emptyRetries++; status('Empty reply — trying once more…'); await this.sleep(800); continue; }
        throw { kind: 'empty', message: `${label} returned an empty reply.` };
      }

      const c = r.netError || classifyHttp(r.status, r.text, r.headers, { provider: key.provider });

      switch (c.kind) {
        case 'invalid_key':
        case 'payment':
        case 'region':
          throw { kind: c.kind, message: c.message, keyLevel: true };
        case 'not_found':
          this.state.mark('unavailable', sk, this.now() + 24 * HOUR);
          throw { kind: 'not_found', message: `${model} is not available for this key (retired or not included).` };
        case 'quota_daily': {
          const until = nextPacificMidnight(this.now());
          this.state.mark('exhausted', sk, until);
          throw { kind: 'quota_daily', message: `${model}: free daily limit used up (resets ${formatLocalTime(until)}).`, until };
        }
        case 'rate_minute': {
          const wait = Math.min(Math.max(c.retryAfterMs || 20000, 1500) + 800, 75000);
          if (waits < 2 && wait <= 75000 && !o.quick) {
            waits++;
            status(`Per-minute limit on ${model} — waiting ${Math.ceil(wait / 1000)}s…`);
            await this.sleep(wait);
            continue;
          }
          this.state.mark('busy', sk, this.now() + 2 * MIN);
          throw { kind: 'rate_minute', message: `${model}: per-minute limit reached.` };
        }
        case 'overloaded':
        case 'server': {
          if (serverRetries < (o.quick ? 0 : 2)) {
            const wait = [1500, 4000][serverRetries];
            serverRetries++;
            status(`${model} is busy (${r.status}) — retrying in ${wait / 1000}s…`);
            await this.sleep(wait);
            continue;
          }
          this.state.mark('busy', sk, this.now() + 5 * MIN);
          throw { kind: 'overloaded', message: `${model} is busy right now (${r.status}).` };
        }
        case 'network': {
          if (r.netError && r.netError.timeout) {
            // slow is not the same as offline: leave this model and move on at once
            this.state.mark('busy', sk, this.now() + 5 * MIN);
            throw { kind: 'timeout', message: `${label} did not answer in ${Math.round((this.timeoutMs || limit) / 1000)}s.` };
          }
          if (netRetries < (o.quick ? 0 : 1)) { netRetries++; status('Connection problem — retrying…'); await this.sleep(1500); continue; }
          throw { kind: 'network', message: c.message, keyLevel: true, networkDown: true };
        }
        case 'bad_thinking':
          if (!flags.noThinking) { flags.noThinking = true; this.state.flag('noThinking', model); continue; }
          throw { kind: 'bad_request', message: c.message };
        case 'bad_json_mode':
          if (!flags.noJsonMode) { flags.noJsonMode = true; this.state.flag('noJsonMode', key.provider + '|' + model); continue; }
          throw { kind: 'bad_request', message: c.message };
        default:
          // Gemini may reject an unknown thinking field with a plain 400 INVALID_ARGUMENT
          if (c.status === 400 && key.provider === 'gemini' && !flags.noThinking && /invalid|unknown|argument|field/i.test(c.message) && geminiThinkingConfig(model)) {
            flags.noThinking = true; this.state.flag('noThinking', model); continue;
          }
          if (c.status === 400 && o.json && key.provider !== 'gemini' && key.provider !== 'anthropic' && !flags.noJsonMode) {
            flags.noJsonMode = true; continue;
          }
          throw { kind: 'bad_request', message: c.message || `HTTP ${c.status}` };
      }
    }
    throw { kind: 'gave_up', message: `${label} did not give a usable answer.` };
  }

  /* ---------------------------------------------------------------- public: generate */

  /**
   * @param {{system?:string,prompt:string,json?:boolean,maxTokens?:number,temperature?:number,onStatus?:Function,signal?:AbortSignal,quick?:boolean,onlyKey?:string}} o
   */
  async generate(o) {
    const opts = { system: o.system || '', prompt: o.prompt, json: o.json !== false, maxTokens: o.maxTokens || 8192, temperature: o.temperature == null ? 0.4 : o.temperature, quick: !!o.quick };
    const status = o.onStatus || (() => {});
    const keys = o._forceKeys || this.orderedKeys(o.onlyKey);
    if (!keys.length) {
      throw new AIError('no_keys', this.getKeys().length
        ? 'No AI key matches your "Free / Paid" mode. Open Settings → AI keys and change the mode or add a key.'
        : 'No AI key saved yet. Open Settings → AI keys, paste a free Gemini key from aistudio.google.com/apikey, and click Test.');
    }
    const problems = [];
    let sawQuota = null;
    let networkDown = false;
    const tagOf = (key) => `${PROVIDERS[key.provider].label}${key.label ? ' (' + key.label + ')' : ''}`;
    const smart = !!o.task && this.getSettings().smartRouting !== false;
    const mode = this.getSettings().aiMode || 'free-first';
    const tierRank = (k) => (mode === 'paid-first' ? (k.tier === 'paid' ? 0 : 1) : (k.tier === 'paid' ? 1 : 0));
    const dead = new Set();
    const slow = new Map();
    const chosen = o._forceKeys || o.onlyKey ? '' : this.getSettings().preferredKey;
    const picked = keys.find((k) => k.id === chosen);
    const chosenRank = (k) => (picked && k.id === picked.id ? 0 : 1);
    const tried = new Map();

    // Build the queue of (key, model) pairs. Smart routing: order by how well the model suits this task,
    // still respecting the Free/Paid mode. Otherwise: the user's key order.
    const queueFor = async (list) => {
      const queue = [];
      for (const key of list) {
        if (this.state.badKeys[key.id]) { problems.push(`${tagOf(key)}: ${this.state.badKeys[key.id]}`); continue; }
        let models;
        try { models = await this.candidateModels(key, o.signal); } catch (e) { if (e.code === 'cancelled') throw e; models = PROVIDERS[key.provider].fallbackModels; }
        if (!models.length) { problems.push(`${tagOf(key)}: no model name set (custom keys need one).`); continue; }
        tried.set(key.id, 0);
        models.forEach((model, m) => queue.push({ key, model, m, k: keys.indexOf(key), pinned: String(key.model || '').trim() === model }));
      }
      if (smart) {
        const s = (x) => (x.pinned ? -1 : routing.score(o.task, x.key.provider, x.model, o.language));
        queue.sort((a, b) => chosenRank(a.key) - chosenRank(b.key) || tierRank(a.key) - tierRank(b.key) || s(a) - s(b) || a.k - b.k || a.m - b.m);
      }
      return queue;
    };

    // Without smart routing keys are prepared one at a time, so backups are only contacted when needed.
    const groups = smart ? [keys] : keys.map((k) => [k]);
    for (const group of groups) {
      for (const { key, model } of await queueFor(group)) {
        if (dead.has(key.id)) continue;
        const sk = `${key.id}|${model}`;
        const now = this.now();
        if (this.state.until('exhausted', sk, now)) { sawQuota = Math.max(sawQuota || 0, this.state.until('exhausted', sk, now)); continue; }
        if (this.state.until('unavailable', sk, now)) continue;
        if (this.state.until('busy', sk, now) && !o.quick) continue;
        if (o.quick && tried.get(key.id) >= 3) continue;
        tried.set(key.id, tried.get(key.id) + 1);
        try {
          const res = await this.attempt(key, model, opts, status, o.signal);
          if (picked && res.keyId !== picked.id) status(`Your chosen AI could not answer, so ${res.keyLabel} answered instead.`);
          return res;
        } catch (e) {
          if (e instanceof AIError && e.code === 'cancelled') throw e;
          if (!e || !e.kind) throw e;
          if (e.kind === 'quota_daily') sawQuota = Math.max(sawQuota || 0, e.until || 0);
          if (e.keyLevel) {
            if (e.networkDown) networkDown = true;
            if (e.kind === 'invalid_key' || e.kind === 'payment' || e.kind === 'region') this.state.badKeys[key.id] = this.explainKeyProblem(key, e);
            problems.push(`${tagOf(key)}: ${e.kind === 'network' ? e.message : this.explainKeyProblem(key, e)}`);
            dead.add(key.id);
            if (networkDown) break;
            continue;
          }
          if (e.kind === 'timeout') {
            // one slow answer is enough when another key is waiting; a lone key gets a second model
            const n = (slow.get(key.id) || 0) + 1;
            slow.set(key.id, n);
            if (keys.length > 1 || n >= 2) dead.add(key.id);
          }
          status(`${e.message} Trying the next ${dead.has(key.id) ? 'AI' : 'model'}…`);
          problems.push(`${tagOf(key)}: ${e.message}`);
        }
      }
      if (networkDown) break; // no point trying other providers if we are offline
    }
    for (const key of keys) if (!networkDown && !dead.has(key.id) && tried.get(key.id) === 0) problems.push(`${tagOf(key)}: every model is used up for today or busy.`);

    let msg;
    if (networkDown) msg = 'Cannot reach the AI service. Check your internet connection, VPN or firewall, then try again.';
    else if (sawQuota && problems.every((p) => /daily|used up|busy|per-minute/.test(p))) msg = `Your free AI limit is used up for today (it resets ${formatLocalTime(sawQuota)}). Add a second free key (Groq or another Gemini key from a different Google project) in Settings → AI keys, or use a paid key.`;
    else if (slow.size) msg = 'The AI is too slow right now and did not answer. Click Retry, pick another AI next to the Analyze button, or add a Groq key (it is very fast).';
    else msg = 'No AI key could answer.';
    throw new AIError(sawQuota ? 'quota' : networkDown ? 'network' : 'all_failed', msg, { problems, resetAt: sawQuota || null });
  }

  explainKeyProblem(key, e) {
    const prov = PROVIDERS[key.provider];
    if (e.kind === 'payment') return `${prov.label} says there is no credit left on this key.`;
    if (e.kind === 'region') return `${prov.label} is not available in your region with this key (try a VPN or another provider).`;
    return `${prov.label} rejected this key (${String(e.message || '').slice(0, 140)}). Create a fresh key${prov.keyUrl ? ' at ' + prov.keyUrl : ''} and paste it again without spaces.`;
  }

  /* ---------------------------------------------------------------- public: test one key */

  async testKey(key) {
    const t0 = this.now();
    const k = { ...key, key: cleanKey(key.key) };
    if (!k.key) return { ok: false, kind: 'empty', message: 'Paste a key first.' };
    if (k.provider === 'custom' && !k.baseUrl) return { ok: false, kind: 'empty', message: 'Custom keys need a Base URL (for example https://api.example.com/v1).' };
    if (k.provider === 'cloudflare' && !/^[a-f0-9]{32}$/i.test(String(k.baseUrl || '').trim())) return { ok: false, kind: 'empty', message: 'Cloudflare also needs your Account ID (32 letters and numbers, shown on the Workers AI page).' };
    if (k.key.length < 12) return { ok: false, kind: 'invalid_key', message: 'That key looks too short. Copy the whole key.' };
    this.state.clearKey(k.id);
    const messages = [];
    try {
      const res = await this.generate({
        onlyKey: k.id, quick: true, json: false, maxTokens: 64, temperature: 0,
        prompt: 'Reply with exactly: OK', onStatus: (m) => messages.push(m),
        _forceKeys: [k],
      });
      return { ok: true, kind: 'ok', model: res.model, ms: this.now() - t0, message: `Key works ✓  (model ${res.model}, ${((this.now() - t0) / 1000).toFixed(1)}s)` };
    } catch (e) {
      const probs = (e.problems || []).join(' | ');
      const prov = PROVIDERS[k.provider];
      if (e.code === 'quota') {
        return { ok: true, limited: true, kind: 'quota_daily', message: `Your key is valid ✓ — but its free daily limit is used up. It resets ${formatLocalTime(e.resetAt || nextPacificMidnight(this.now()))} (your time). The app will use your next key meanwhile.` };
      }
      if (e.code === 'network') return { ok: false, kind: 'network', message: e.message };
      if (/rejected this key|no credit|not available in your region/.test(probs)) {
        const m = (e.problems || []).find((p) => /rejected|credit|region/.test(p)) || probs;
        return { ok: false, kind: 'invalid_key', message: m.replace(/^[^:]+: /, '') };
      }
      if (/busy|per-minute|overloaded/.test(probs)) {
        return { ok: true, limited: true, kind: 'busy', message: `Your key is valid ✓ — but ${prov.label} is busy right now. This is temporary; the app retries and switches models automatically during analysis.` };
      }
      return { ok: false, kind: 'failed', message: probs || e.message || 'The test failed.' };
    }
  }
}

module.exports = { AIClient, AIState, AIError };
