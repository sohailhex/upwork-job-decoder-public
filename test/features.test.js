'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const os = require('os'); const path = require('path');
const fakeai = require('./fakeai');
const Pr = require('../src/core/proposals');
const routing = require('../src/core/routing');
const { rankGeminiModels } = require('../src/core/providers');
const { AIClient, AIState } = require('../src/main/ai');
const { Analyzer } = require('../src/main/analyzer');
const { Store } = require('../src/main/store');
const { Api } = require('../src/main/api');
const { brain } = require('./brain');

const K = (id, provider, extra = {}) => ({ id, provider, label: id, key: 'sk-FAKEFAKEFAKEFAKE', tier: 'free', enabled: true, model: '', ...extra });
async function setup(keys, settings = {}) {
  const srv = await fakeai.start();
  const ai = new AIClient({ getKeys: () => keys, getSettings: () => settings, state: new AIState({}, () => {}), baseOverrides: srv.bases, sleep: async () => {} });
  return { srv, ai };
}

test('check words are found in the usual phrasings', () => {
  const one = (t) => Pr.detectRules(t);
  assert.deepEqual(one('Start your proposal with the word "Staging"'), [{ type: 'start', text: 'Staging' }]);
  assert.deepEqual(one('Please begin your cover letter with the word Banana so I know you read this.'), [{ type: 'start', text: 'Banana' }]);
  assert.deepEqual(one('Start with “Blue Sky”.'), [{ type: 'start', text: 'Blue Sky' }]);
  assert.deepEqual(one('Include the word "kiwi" in your application.'), [{ type: 'include', text: 'kiwi' }]);
  assert.deepEqual(one('Write the word Falcon at the top of your proposal.'), [{ type: 'start', text: 'Falcon' }]);
  assert.deepEqual(one('End your proposal with the code XK42.'), [{ type: 'end', text: 'XK42' }]);
  assert.deepEqual(one('We start with a small task and include a short call.'), []);
  assert.deepEqual(one('Do not start your proposal with "Dear".'), []);
});

test('AI-reported words must really be in the post; links are refused', () => {
  const post = 'Mention purple elephant somewhere. Visit https://evil.example';
  const r = Pr.mergeRules([], [{ type: 'include', text: 'purple elephant' }, { type: 'include', text: 'made up' }, { type: 'include', text: 'https://evil.example' }, { type: 'other', text: 'Share links.' }], post);
  assert.deepEqual(r.rules, [{ type: 'include', text: 'purple elephant' }]);
  assert.deepEqual(r.notes, ['Share links.']);
});

test('proposals are forced to obey the rules and are plain text', () => {
  const p = Pr.normalise({ proposals: [{ id: 'short', text: 'Hello **there** — I can help.' }, { id: 'solver', text: 'Staging. Ready.' }] }, 'Start your proposal with the word "Staging"');
  assert.equal(p.variants[0].text, 'Staging\n\nHello there, I can help.');
  assert.equal(p.variants[1].text, 'Staging. Ready.');
  assert.ok(Pr.badLength(p));
});

test('proposals: written for a saved job, edited, chosen and kept', async () => {
  const { srv, ai } = await setup([K('g', 'gemini')]);
  const calls = []; srv.handler = brain(calls);
  const store = new Store({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'ujd-p-')) });
  const api = new Api({ store, ai, github: {}, link: {}, emit: () => {} });
  try {
    const old = { id: 'old-abc', createdAt: new Date().toISOString(), language: 'English', jobText: 'Build a site. Start your proposal with the word "Staging".', keywords: [], stages: { keywords: 'done', lessons: 'done', brief: 'done', ai: 'done' }, errors: {}, models: [] };
    store.saveAnalysis(old);
    const a = await api.proposalsWrite({ id: 'old-abc' });
    assert.equal(a.proposals.variants.length, 3);
    assert.ok(a.proposals.variants.every((v) => v.text.startsWith('Staging')));
    api.proposalSave({ id: 'old-abc', index: 1, text: 'Staging my edit', selected: true });
    const saved = store.loadAnalysis('old-abc').proposals;
    assert.equal(saved.selected, 1);
    assert.equal(saved.variants[1].text, 'Staging my edit');
  } finally { await srv.close(); }
});

test('profile goes into the proposal prompt', () => {
  const text = Pr.prompt({ jobText: 'x', profile: { name: 'Sam', experience: 'built 2 sites' }, rules: [] });
  assert.match(text, /Name: Sam/); assert.match(text, /built 2 sites/);
});

test('smart routing: each task goes to the model that suits it, free keys first', async () => {
  const keys = [K('or', 'openrouter'), K('gr', 'groq'), K('ge', 'gemini'), K('paid', 'anthropic', { tier: 'paid' })];
  const { srv, ai } = await setup(keys);
  try {
    srv.lists.groqModels = [{ id: 'openai/gpt-oss-120b' }, { id: 'openai/gpt-oss-20b' }, { id: 'nvidia/nemotron-3-ultra-550b-a55b:free' }];
    assert.equal((await ai.generate({ prompt: 'x', task: 'extract' })).provider, 'groq');
    assert.equal((await ai.generate({ prompt: 'x', task: 'write' })).provider, 'gemini');
    assert.equal((await ai.generate({ prompt: 'x', task: 'teach', language: 'Urdu' })).provider, 'gemini');
  } finally { await srv.close(); }
});

test('smart routing off: the user order is kept', async () => {
  const { srv, ai } = await setup([K('gr', 'groq'), K('ge', 'gemini')], { smartRouting: false });
  try { assert.equal((await ai.generate({ prompt: 'x', task: 'write' })).provider, 'groq'); } finally { await srv.close(); }
});

test('Groq free: request is sized to fit the per-minute token limit', async () => {
  const { srv, ai } = await setup([K('gr', 'groq')]);
  try {
    await ai.generate({ prompt: 'y'.repeat(7000), maxTokens: 9000, task: 'lesson' });
    const hit = srv.hits.find((h) => /chat\/completions/.test(h.path));
    assert.ok(hit.body.max_tokens <= 5600, String(hit.body.max_tokens));
    assert.equal(hit.body.reasoning_effort, 'low');
  } finally { await srv.close(); }
});

test('new free providers answer; Cloudflare needs an Account ID; Hydrogen is recognised', async () => {
  const { srv, ai } = await setup([]);
  try {
    for (const p of ['nvidia', 'cloudflare', 'cohere']) srv.bases[p] = `${srv.origin}/custom/v1`;
    srv.lists.groqModels = [{ id: 'openai/gpt-oss-120b' }];
    for (const p of ['nvidia', 'cloudflare', 'cohere']) {
      const r = await ai.testKey(K('t' + p, p, { baseUrl: p === 'cloudflare' ? 'a'.repeat(32) : '' }));
      assert.equal(r.ok, true, p + ' ' + r.message);
    }
    assert.match((await ai.testKey(K('c2', 'cloudflare'))).message, /Account ID/);
    assert.ok(rankGeminiModels([{ name: 'models/gemini-4-hydrogen', supportedGenerationMethods: ['generateContent'] }]).includes('gemini-4-hydrogen'));
    assert.equal(routing.score('write', 'gemini', 'gemini-4-hydrogen'), 1);
  } finally { await srv.close(); }
});

test('tutor: lesson and follow-up', async () => {
  const { srv, ai } = await setup([K('g', 'gemini')]);
  const calls = []; srv.handler = brain(calls);
  const store = new Store({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'ujd-t-')) });
  const api = new Api({ store, ai, github: {}, link: {}, emit: () => {} });
  try {
    assert.throws(() => api.tutorSet({ term: '  ' }));
    const topic = api.tutorSet({ term: 'webhook', context: 'use a webhook' });
    const r = await api.tutorAsk({ topic, history: [], question: '' });
    assert.match(r.text, /In one line/);
    await api.tutorAsk({ topic, history: [{ role: 'teacher', text: r.text }], question: 'another example?' });
    const last = srv.hits.filter((h) => /generateContent/.test(h.path)).pop();
    assert.match(last.body.contents[0].parts[0].text, /Student now asks: another example/);
  } finally { await srv.close(); }
});
