'use strict';
const crypto = require('crypto');
const P = require('../core/prompts');
const Pr = require('../core/proposals');
const { extractJSON } = require('../core/json');
const { detectSkills, mergeKeywords } = require('../core/detect');

const LESSON_BATCH = 5;

function hash(s) { return crypto.createHash('sha1').update(s).digest('hex').slice(0, 12); }

class Analyzer {
  /**
   * @param {{ai:object, history:{save:Function,find:Function}, emit:Function}} o
   */
  constructor(o) {
    this.ai = o.ai;
    this.history = o.history;
    this.emit = o.emit || (() => {});
    this.getProfile = o.getProfile || (() => ({}));
    this.current = null; // the analysis being written right now
  }

  /** Three proposals. One rewrite if the length is clearly wrong. */
  async writeProposals(a, onStatus, signal) {
    const profile = this.getProfile();
    const brief = a.overview && a.overview.plain_summary;
    const ask = (extra) => this.askJSON({ system: Pr.system(), prompt: Pr.prompt({ jobText: a.jobText, profile, rules: Pr.detectRules(a.jobText), brief }) + extra, maxTokens: 4500, task: 'write', temperature: 0.8 }, onStatus, signal);
    let r = await ask('');
    let result = Pr.normalise(r.value, a.jobText);
    if (Pr.badLength(result)) {
      const second = await ask('\n\nYour last try had a missing proposal or a wrong length. Return all three, each within its word range.');
      const next = Pr.normalise(second.value, a.jobText);
      if (next.variants.length >= result.variants.length) { r = second; result = next; }
    }
    if (!result.variants.length) throw new Error('The AI did not return any proposal. Click Retry.');
    result.createdAt = new Date().toISOString();
    result.model = r.meta.model;
    a.proposals = result;
    return r.meta;
  }

  /** Ask the AI and parse JSON. One re-ask if the reply is not valid JSON. */
  async askJSON({ system, prompt, maxTokens, task, language, temperature }, onStatus, signal) {
    let lastErr = '';
    for (let attempt = 0; attempt < 2; attempt++) {
      const p = attempt === 0 ? prompt : `${prompt}\n\nIMPORTANT: your previous reply was not valid JSON (${lastErr}). Reply again with ONE complete, valid JSON object only.`;
      const res = await this.ai.generate({ system, prompt: p, json: true, maxTokens, task, language, temperature, onStatus, signal });
      const parsed = extractJSON(res.text);
      if (parsed.ok) {
        return { value: parsed.value, meta: { provider: res.provider, model: res.model, keyLabel: res.keyLabel, truncated: parsed.truncated } };
      }
      lastErr = parsed.error || 'invalid';
    }
    const e = new Error('The AI answered, but not in a form the app can read. Click Retry — a different model will often fix it.');
    e.code = 'bad_json';
    throw e;
  }

  /**
   * Run (or continue) a full analysis. Emits `update` events with the whole analysis object.
   * @returns {Promise<object>} the analysis
   */
  async run({ jobText, language = 'Simple English', signal, existing }) {
    const text = String(jobText || '').replace(/\r/g, '').trim();
    const a = existing || {
      id: `${Date.now().toString(36)}-${hash(text + language)}`,
      createdAt: new Date().toISOString(), language, jobText: text,
      title: '', jobType: '', keywords: [], overview: null, plan: null, aiApproach: null,
      stages: { proposals: 'pending', keywords: 'pending', brief: 'pending', lessons: 'pending', ai: 'pending' }, errors: {}, models: [], version: 1,
    };
    this.current = a;
    const push = (message) => { this.emit('update', { analysis: a, message }); };
    const save = () => this.history.save(a);
    const note = (meta) => { if (meta && meta.model) { const tag = `${meta.keyLabel || meta.provider} · ${meta.model}`; if (!a.models.includes(tag)) a.models.push(tag); } };

    // ---- Stage 0: offline scan (instant, free)
    const hits = detectSkills(text);
    if (!a.keywords.length) {
      a.keywords = mergeKeywords([], hits);
      a.title = a.title || guessTitle(text);
      push('Scanned the post for known tools…');
    }

    const system = P.SYSTEM(language);
    const run = async (stage, fn) => {
      if (signal && signal.aborted) throw cancelled();
      if (a.stages[stage] === 'done') return;
      a.stages[stage] = 'running';
      delete a.errors[stage];
      push();
      try {
        await fn();
        a.stages[stage] = 'done';
      } catch (e) {
        if (e.code === 'cancelled') { a.stages[stage] = 'pending'; save(); throw e; }
        a.stages[stage] = 'error';
        a.errors[stage] = { message: e.message, problems: e.problems || [], code: e.code || 'error' };
        if (FATAL.has(e.code)) { save(); push(); throw Object.assign(new Error('stop'), { code: 'fatal_stop' }); }
      }
      save();
      push();
    };
    const status = (m) => push(m);

    try {
    // ---- Stage 1: proposals first, because the job is often urgent
    await run('proposals', async () => { note(await this.writeProposals(a, status, signal)); });

    // ---- Stage 2: keywords
    await run('keywords', async () => {
      const r = await this.askJSON({ system, prompt: P.keywordsPrompt(text, hits), maxTokens: 4096, task: 'extract', language }, status, signal);
      note(r.meta);
      const n = P.normKeywords(r.value);
      if (!n.keywords.length) throw new Error('The AI found no keywords. Click Retry.');
      const aiList = n.keywords;
      const old = new Map(a.keywords.map((k) => [k.id, k]));
      a.keywords = mergeKeywords(aiList, hits).map((k) => Object.assign({}, old.get(k.id) || {}, k));
      if (n.jobTitle) a.title = n.jobTitle;
      if (n.jobType) a.jobType = n.jobType;
    });
    // keywords stage failed: keep going with the offline keywords so the user still gets lessons if the AI recovers
    const ctx = () => (a.jobType || a.title || '').slice(0, 200);

    // ---- Stage 3: overview + plan
    await run('brief', async () => {
      const r = await this.askJSON({ system, prompt: P.briefPrompt(text, a.keywords), maxTokens: 9000, task: 'reason', language }, status, signal);
      note(r.meta);
      a.overview = P.normOverview(r.value.overview || r.value);
      a.plan = P.normPlan(r.value.plan || r.value);
      if (!a.overview.plain_summary && !a.plan.phases.length) throw new Error('The AI returned an empty job explanation. Click Retry.');
    });

    // ---- Stage 4: lessons (batches)
    await run('lessons', async () => {
      const todo = a.keywords.filter((k) => !k.lesson || k.lesson.offline);
      let failed = 0;
      let lastErr = null;
      for (let i = 0; i < todo.length; i += LESSON_BATCH) {
        if (signal && signal.aborted) throw cancelled();
        const batch = todo.slice(i, i + LESSON_BATCH);
        try {
          const r = await this.askJSON({ system, prompt: P.lessonsPrompt(text, batch, ctx()), maxTokens: 9000, task: 'lesson', language }, status, signal);
          note(r.meta);
          const lessons = P.normLessons(r.value);
          for (const k of batch) {
            const l = lessons.find((x) => same(x.name, k.name)) || lessons[batch.indexOf(k)];
            if (l && l.name) { k.lesson = l; delete k.lessonError; } else { failed++; k.lessonError = 'The AI skipped this keyword.'; }
          }
        } catch (e) {
          if (e.code === 'cancelled') throw e;
          lastErr = e;
          for (const k of batch) { failed++; k.lessonError = e.message; }
          if (e.code === 'quota' || e.code === 'no_keys' || e.code === 'network') { throw e; }
        }
        save(); push();
      }
      if (failed && failed === todo.length && lastErr) throw lastErr;
      if (failed) { const e = new Error(`${failed} of ${todo.length} lessons are missing. Click Retry to fetch them.`); e.code = 'partial'; throw e; }
    });

    // ---- Stage 5: how AI helps
    await run('ai', async () => {
      const r = await this.askJSON({ system, prompt: P.aiApproachPrompt(text, a.keywords, { plan: a.plan }), maxTokens: 7000, task: 'reason', language }, status, signal);
      note(r.meta);
      a.aiApproach = P.normAI(r.value.ai || r.value);
      if (!a.aiApproach.summary && !a.aiApproach.can_do.length) throw new Error('The AI returned an empty answer. Click Retry.');
    });

    } catch (e) {
      if (e.code !== 'fatal_stop') throw e;
    }
    for (const k of a.keywords) if (!k.lesson && (k.what || k.why)) k.lesson = offlineLesson({ ...k, what: k.what || k.why });
    a.updatedAt = new Date().toISOString();
    save();
    this.emit('done', { analysis: a });
    return a;
  }
}

const FATAL = new Set(['quota', 'no_keys', 'network']);
function offlineLesson(k) {
  return { offline: true, name: k.name, what_is_it: k.what, analogy: '', role_in_job: k.why || '', how_to_build: [], tiny_example: { title: '', language: 'text', code: '', explanation: '' }, difficulty: 'beginner', time_to_learn: '', learn_next: [], common_mistakes: [] };
}

function cancelled() { const e = new Error('Cancelled.'); e.code = 'cancelled'; return e; }
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9+#.]+/g, '');
function same(a, b) { return norm(a) === norm(b) || norm(a).includes(norm(b)) || norm(b).includes(norm(a)); }

function guessTitle(text) {
  const first = String(text).split(/\n/).map((s) => s.trim()).find((s) => s.length > 6) || 'Untitled job';
  return first.length > 90 ? first.slice(0, 87) + '…' : first;
}

module.exports = { Analyzer, hash };
