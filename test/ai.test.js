'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fake = require('./fakeai');
const { AIClient, AIState } = require('../src/main/ai');
const { rankGeminiModels, geminiThinkingConfig, cleanKey, rankOpenAICompat } = require('../src/core/providers');
const { classifyHttp, parseDuration, nextPacificMidnight } = require('../src/core/aierr');

const GKEY = (o = {}) => ({ id: 'g1', provider: 'gemini', label: 'Gemini 1', key: 'AIzaFAKEKEYFAKEKEY1234567890', model: '', tier: 'free', enabled: true, ...o });

async function setup(keys, settings = {}) {
  const srv = await fake.start();
  const sleeps = [];
  const state = new AIState({}, () => {});
  const ai = new AIClient({
    getKeys: () => keys, getSettings: () => settings, state,
    baseOverrides: srv.bases, sleep: async (ms) => { sleeps.push(ms); },
  });
  return { srv, ai, sleeps, state };
}
const genHits = (srv) => srv.hits.filter((h) => /generateContent|chat\/completions|messages/.test(h.path));

/* ---------------------------------------------------------------- pure logic */

test('rankGeminiModels: flash first, stable before preview, no tts/image/gemma/embedding', () => {
  const names = rankGeminiModels(fake.start && require('./fakeai').start ? [] : []);
  assert.deepEqual(names, []);
  const list = [
    'gemini-2.5-flash', 'gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-pro-preview',
    'gemini-3-flash-preview', 'gemini-3.8-flash-image', 'gemini-3.1-flash-tts', 'gemma-3-27b-it', 'gemini-flash-latest', 'gemini-live-3.0-flash',
  ].map((n) => ({ name: 'models/' + n, supportedGenerationMethods: ['generateContent'] }));
  const r = rankGeminiModels(list);
  assert.equal(r[0], 'gemini-3.8-flash');
  assert.equal(r[1], 'gemini-flash-latest');
  assert.ok(r.indexOf('gemini-3.6-flash') < r.indexOf('gemini-3-flash-preview'));
  assert.ok(r.indexOf('gemini-3-flash-preview') < r.indexOf('gemini-3.5-flash-lite'));
  assert.ok(r.indexOf('gemini-3.5-flash-lite') < r.indexOf('gemini-3.1-pro-preview'));
  for (const bad of ['gemini-3.8-flash-image', 'gemini-3.1-flash-tts', 'gemma-3-27b-it', 'gemini-live-3.0-flash']) assert.ok(!r.includes(bad), bad);
});

test('thinking config by model family', () => {
  assert.deepEqual(geminiThinkingConfig('gemini-3.8-flash'), { thinkingLevel: 'low' });
  assert.deepEqual(geminiThinkingConfig('gemini-2.5-flash'), { thinkingBudget: 0 });
  assert.deepEqual(geminiThinkingConfig('gemini-2.5-pro'), { thinkingBudget: 128 });
  assert.equal(geminiThinkingConfig('gemini-1.5-flash'), null);
});

test('cleanKey removes quotes, spaces, newlines and prefixes', () => {
  assert.equal(cleanKey('  "AIzaABC DEF\n"  '), 'AIzaABCDEF');
  assert.equal(cleanKey('GEMINI_API_KEY=AIzaXYZ'.replace('GEMINI_', '')), 'AIzaXYZ');
  assert.equal(cleanKey('Bearer sk-abc'), 'sk-abc');
  assert.equal(cleanKey('\u200BAIza123\u200B'), 'AIza123');
});

test('classifyHttp understands Gemini daily vs per-minute 429, bad key, 404, 503', () => {
  const j = (r) => classifyHttp(r.status, JSON.stringify(r.body), null);
  assert.equal(j(fake.errDaily('gemini-3.8-flash')).kind, 'quota_daily');
  const m = j(fake.errMinute('gemini-3.8-flash', '31s'));
  assert.equal(m.kind, 'rate_minute');
  assert.equal(m.retryAfterMs, 31000);
  assert.equal(j(fake.errKey()).kind, 'invalid_key');
  assert.equal(j(fake.err404('gemini-2.0-flash')).kind, 'not_found');
  assert.equal(j(fake.err503()).kind, 'overloaded');
  assert.equal(j(fake.errThinking()).kind, 'bad_thinking');
  assert.equal(classifyHttp(429, JSON.stringify({ error: { message: 'Rate limit reached on tokens per day (TPD): Limit 100000', type: 'tokens', code: 'rate_limit_exceeded' } })).kind, 'quota_daily');
  assert.equal(classifyHttp(429, JSON.stringify({ error: { message: 'Rate limit reached for requests per minute. Please try again in 2.5s.' } })).retryAfterMs, 2500);
  assert.equal(classifyHttp(429, JSON.stringify({ error: { message: 'You exceeded your current quota', code: 'insufficient_quota' } })).kind, 'payment');
  assert.equal(classifyHttp(401, '{"error":{"message":"Incorrect API key provided"}}').kind, 'invalid_key');
  assert.equal(classifyHttp(0, '').kind, 'network');
});

test('parseDuration + Pacific midnight', () => {
  assert.equal(parseDuration('31s'), 31000);
  assert.equal(parseDuration('1m30.5s'), 90500);
  assert.equal(parseDuration('350ms'), 350);
  assert.equal(parseDuration('7'), 7000);
  const now = Date.UTC(2026, 11, 18, 3, 0, 0); // 19:00 Dec 17 in LA (UTC-8)
  assert.equal(nextPacificMidnight(now), Date.UTC(2026, 11, 18, 8, 0, 0));
});

test('rankOpenAICompat picks sensible defaults and drops audio models', () => {
  assert.equal(rankOpenAICompat('groq', ['whisper-large-v3', 'openai/gpt-oss-20b', 'openai/gpt-oss-120b'])[0], 'openai/gpt-oss-120b');
  assert.ok(!rankOpenAICompat('groq', ['whisper-large-v3', 'llama-3.1-8b-instant']).includes('whisper-large-v3'));
  const o = rankOpenAICompat('openai', ['gpt-4o', 'gpt-4.1-mini', 'gpt-5-mini', 'gpt-5', 'text-embedding-3-small', 'gpt-4o-mini']);
  assert.equal(o[0], 'gpt-5-mini');
  const r = rankOpenAICompat('openrouter', ['anthropic/claude-x', 'meta-llama/llama-3.3-70b-instruct:free', 'openai/gpt-oss-120b:free']);
  assert.deepEqual(r, ['openai/gpt-oss-120b:free', 'meta-llama/llama-3.3-70b-instruct:free']);
});

/* ---------------------------------------------------------------- generate() against the fake Gemini */

test('happy path: discovers models, uses best flash, key goes in header (never in the URL)', async () => {
  const { srv, ai } = await setup([GKEY()]);
  try {
    srv.script['gemini:gemini-3.8-flash'] = [fake.gemOk('{"hello":"world"}')];
    const r = await ai.generate({ prompt: 'hi' });
    assert.equal(r.model, 'gemini-3.8-flash');
    assert.equal(r.text, '{"hello":"world"}');
    const h = genHits(srv)[0];
    assert.ok(!h.url.includes('AIza'), 'key must not be in URL');
    assert.equal(h.headers['x-goog-api-key'], 'AIzaFAKEKEYFAKEKEY1234567890');
    assert.deepEqual(h.body.generationConfig.thinkingConfig, { thinkingLevel: 'low' });
    assert.equal(h.body.generationConfig.responseMimeType, 'application/json');
    assert.ok(h.body.generationConfig.maxOutputTokens >= 8192);
  } finally { await srv.close(); }
});

test('retired model (404) is skipped and remembered', async () => {
  const { srv, ai, state } = await setup([GKEY()]);
  try {
    srv.script['gemini:gemini-3.8-flash'] = [fake.err404('gemini-3.8-flash')];
    srv.script['gemini:gemini-flash-latest'] = [fake.gemOk('{"a":1}')];
    const r = await ai.generate({ prompt: 'x' });
    assert.equal(r.model, 'gemini-flash-latest');
    assert.ok(state.until('unavailable', 'g1|gemini-3.8-flash'));
    srv.hits.length = 0;
    await ai.generate({ prompt: 'again' });
    assert.ok(!genHits(srv).some((h) => h.model === 'gemini-3.8-flash'), 'retired model must not be asked again');
  } finally { await srv.close(); }
});

test('free DAILY limit: moves to next model at once, no waiting, remembered for next call', async () => {
  const { srv, ai, sleeps, state } = await setup([GKEY()]);
  try {
    srv.script['gemini:gemini-3.8-flash'] = [fake.errDaily('gemini-3.8-flash')];
    srv.script['gemini:gemini-flash-latest'] = [fake.gemOk('{"b":2}')];
    const r = await ai.generate({ prompt: 'x' });
    assert.equal(r.model, 'gemini-flash-latest');
    assert.equal(sleeps.length, 0, 'daily limit must not wait');
    assert.ok(state.until('exhausted', 'g1|gemini-3.8-flash') > Date.now());
    srv.hits.length = 0;
    await ai.generate({ prompt: 'again' });
    assert.ok(!genHits(srv).some((h) => h.model === 'gemini-3.8-flash'), 'used-up model must not be asked again');
  } finally { await srv.close(); }
});

test('per-MINUTE limit: waits the time Google asks, then retries the same model', async () => {
  const { srv, ai, sleeps } = await setup([GKEY()]);
  try {
    srv.script['gemini:gemini-3.8-flash'] = [fake.errMinute('gemini-3.8-flash', '7s'), fake.gemOk('{"c":3}')];
    const r = await ai.generate({ prompt: 'x' });
    assert.equal(r.model, 'gemini-3.8-flash');
    assert.equal(sleeps.length, 1);
    assert.ok(sleeps[0] >= 7000 && sleeps[0] < 12000, `waited ${sleeps[0]}`);
  } finally { await srv.close(); }
});

test('503 overloaded: retries with backoff, then succeeds', async () => {
  const { srv, ai, sleeps } = await setup([GKEY()]);
  try {
    srv.script['gemini:gemini-3.8-flash'] = [fake.err503(), fake.err503(), fake.gemOk('{"d":4}')];
    const r = await ai.generate({ prompt: 'x' });
    assert.equal(r.model, 'gemini-3.8-flash');
    assert.deepEqual(sleeps, [1500, 4000]);
  } finally { await srv.close(); }
});

test('503 on a model for good: switches to another model and skips the busy one afterwards', async () => {
  const { srv, ai } = await setup([GKEY()]);
  try {
    srv.script['gemini:gemini-3.8-flash'] = [fake.err503()];
    srv.script['gemini:gemini-flash-latest'] = [fake.gemOk('{"e":5}')];
    const r = await ai.generate({ prompt: 'x' });
    assert.equal(r.model, 'gemini-flash-latest');
    srv.hits.length = 0;
    await ai.generate({ prompt: 'again' });
    assert.ok(!genHits(srv).some((h) => h.model === 'gemini-3.8-flash'));
  } finally { await srv.close(); }
});

test('empty reply that stopped at MAX_TOKENS is retried with 3x room', async () => {
  const { srv, ai } = await setup([GKEY()]);
  try {
    srv.script['gemini:gemini-3.8-flash'] = [fake.gemEmpty('MAX_TOKENS'), fake.gemOk('{"f":6}')];
    const r = await ai.generate({ prompt: 'x', maxTokens: 4000 });
    assert.equal(r.text, '{"f":6}');
    const hs = genHits(srv).filter((h) => h.model === 'gemini-3.8-flash');
    assert.equal(hs.length, 2);
    assert.equal(hs[0].body.generationConfig.maxOutputTokens, 4000);
    assert.equal(hs[1].body.generationConfig.maxOutputTokens, 12000);
  } finally { await srv.close(); }
});

test('cut-off JSON (finish=MAX_TOKENS with text) is re-asked with more room', async () => {
  const { srv, ai } = await setup([GKEY()]);
  try {
    srv.script['gemini:gemini-3.8-flash'] = [fake.gemOk('{"items":[1,2', 'MAX_TOKENS'), fake.gemOk('{"items":[1,2,3]}')];
    const r = await ai.generate({ prompt: 'x', maxTokens: 2000 });
    assert.equal(r.text, '{"items":[1,2,3]}');
  } finally { await srv.close(); }
});

test('model rejects the thinking option: retried without it and remembered', async () => {
  const { srv, ai, state } = await setup([GKEY()]);
  try {
    srv.script['gemini:gemini-3.8-flash'] = [fake.errThinking(), fake.gemOk('{"g":7}')];
    const r = await ai.generate({ prompt: 'x' });
    assert.equal(r.model, 'gemini-3.8-flash');
    const hs = genHits(srv).filter((h) => h.model === 'gemini-3.8-flash');
    assert.ok(hs[0].body.generationConfig.thinkingConfig);
    assert.ok(!hs[1].body.generationConfig.thinkingConfig);
    assert.equal(state.d.noThinking['gemini-3.8-flash'], true);
  } finally { await srv.close(); }
});

test('bad Gemini key: skipped, next key (Groq) answers; bad key is not retried', async () => {
  const keys = [GKEY(), { id: 'q1', provider: 'groq', label: 'Groq', key: 'gsk_fakefakefakefake', tier: 'free', enabled: true }];
  const { srv, ai } = await setup(keys);
  try {
    srv.script['gemini:*'] = [fake.errKey()];
    srv.script['gemini:list'] = [fake.errKey()];
    srv.script['oa:groq'] = [fake.oaOk('{"from":"groq"}')];
    const r = await ai.generate({ prompt: 'x' });
    assert.equal(r.provider, 'groq');
    assert.equal(r.model, 'openai/gpt-oss-120b');
    srv.hits.length = 0;
    await ai.generate({ prompt: 'again' });
    assert.equal(genHits(srv).filter((h) => /generateContent/.test(h.path)).length, 0, 'invalid key must not be asked again');
  } finally { await srv.close(); }
});

test('every Gemini model used up -> message says when it resets and what to do', async () => {
  const { srv, ai } = await setup([GKEY()]);
  try {
    srv.script['gemini:*'] = [fake.errDaily('x')];
    await assert.rejects(() => ai.generate({ prompt: 'x' }), (e) => {
      assert.equal(e.code, 'quota');
      assert.match(e.message, /used up for today/);
      assert.match(e.message, /second free key|paid key/);
      assert.ok(e.resetAt > Date.now());
      return true;
    });
  } finally { await srv.close(); }
});

test('Free/Paid modes order the keys', async () => {
  const keys = [
    { id: 'p1', provider: 'openai', label: 'Paid', key: 'sk-fakefakefakefake', tier: 'paid', enabled: true },
    GKEY(),
  ];
  const a = await setup(keys, { aiMode: 'free-first' });
  assert.deepEqual(a.ai.orderedKeys().map((k) => k.id), ['g1', 'p1']);
  await a.srv.close();
  const b = await setup(keys, { aiMode: 'paid-first' });
  assert.deepEqual(b.ai.orderedKeys().map((k) => k.id), ['p1', 'g1']);
  await b.srv.close();
  const c = await setup(keys, { aiMode: 'free-only' });
  assert.deepEqual(c.ai.orderedKeys().map((k) => k.id), ['g1']);
  await c.srv.close();
  const d = await setup(keys, { aiMode: 'paid-only' });
  assert.deepEqual(d.ai.orderedKeys().map((k) => k.id), ['p1']);
  await d.srv.close();
});

test('OpenAI-compatible: JSON mode refused -> retried without it; paid OpenAI picks newest mini model', async () => {
  const keys = [{ id: 'o1', provider: 'openai', label: '', key: 'sk-fakefakefakefake', tier: 'paid', enabled: true }];
  const { srv, ai } = await setup(keys);
  try {
    srv.lists.groqModels = [{ id: 'gpt-4o' }, { id: 'gpt-5-mini' }, { id: 'gpt-4.1-mini' }, { id: 'text-embedding-3-small' }];
    srv.script['oa:openai'] = [fake.oaErr(400, "Invalid parameter: 'response_format' of type 'json_object' is not supported with this model."), fake.oaOk('{"ok":1}')];
    const r = await ai.generate({ prompt: 'x' });
    assert.equal(r.model, 'gpt-5-mini');
    const hs = genHits(srv);
    assert.ok(hs[0].body.response_format);
    assert.ok(!hs[1].body.response_format);
    assert.equal(hs[0].body.max_completion_tokens >= 8192, true);
  } finally { await srv.close(); }
});

test('Anthropic (paid) key works through the same pipeline', async () => {
  const keys = [{ id: 'a1', provider: 'anthropic', label: '', key: 'sk-ant-fakefakefake', tier: 'paid', enabled: true }];
  const { srv, ai } = await setup(keys);
  try {
    const r = await ai.generate({ prompt: 'x', system: 'be brief' });
    assert.equal(r.model, 'claude-haiku-5-5');
    const h = genHits(srv)[0];
    assert.equal(h.headers['x-api-key'], 'sk-ant-fakefakefake');
    assert.equal(h.body.system, 'be brief');
  } finally { await srv.close(); }
});

test('no key saved -> clear instruction, not a crash', async () => {
  const { srv, ai } = await setup([]);
  try {
    await assert.rejects(() => ai.generate({ prompt: 'x' }), (e) => e.code === 'no_keys' && /Settings/.test(e.message));
  } finally { await srv.close(); }
});

test('network down -> says so plainly', async () => {
  const keys = [GKEY()];
  const state = new AIState({}, () => {});
  const ai = new AIClient({ getKeys: () => keys, state, baseOverrides: { gemini: 'http://127.0.0.1:1' }, sleep: async () => {} });
  await assert.rejects(() => ai.generate({ prompt: 'x' }), (e) => e.code === 'network' && /internet/.test(e.message));
});

test('user can cancel', async () => {
  const { srv, ai } = await setup([GKEY()]);
  try {
    const ctl = new AbortController();
    ctl.abort();
    await assert.rejects(() => ai.generate({ prompt: 'x', signal: ctl.signal }), (e) => e.code === 'cancelled');
  } finally { await srv.close(); }
});

/* ---------------------------------------------------------------- Test button */

test('Test button: valid key', async () => {
  const { srv, ai } = await setup([]);
  try {
    srv.script['gemini:gemini-3.8-flash'] = [fake.gemOk('OK')];
    const r = await ai.testKey(GKEY());
    assert.equal(r.ok, true);
    assert.match(r.message, /works/);
  } finally { await srv.close(); }
});

test('Test button: key with quotes/newline pasted is cleaned and works', async () => {
  const { srv, ai } = await setup([]);
  try {
    srv.script['gemini:gemini-3.8-flash'] = [fake.gemOk('OK')];
    const r = await ai.testKey(GKEY({ key: '  "AIzaFAKEKEYFAKEKEY1234567890"\n' }));
    assert.equal(r.ok, true);
    assert.equal(genHits(srv)[0].headers['x-goog-api-key'], 'AIzaFAKEKEYFAKEKEY1234567890');
  } finally { await srv.close(); }
});

test('Test button: invalid key says so, with the fix', async () => {
  const { srv, ai } = await setup([]);
  try {
    srv.script['gemini:*'] = [fake.errKey()];
    srv.script['gemini:list'] = [fake.errKey()];
    const r = await ai.testKey(GKEY());
    assert.equal(r.ok, false);
    assert.match(r.message, /rejected this key/);
    assert.match(r.message, /aistudio\.google\.com\/apikey/);
  } finally { await srv.close(); }
});

test('Test button: daily limit used up -> key is VALID, says when it resets', async () => {
  const { srv, ai } = await setup([]);
  try {
    srv.script['gemini:*'] = [fake.errDaily('m')];
    const r = await ai.testKey(GKEY());
    assert.equal(r.ok, true);
    assert.equal(r.limited, true);
    assert.match(r.message, /valid/);
    assert.match(r.message, /resets/);
  } finally { await srv.close(); }
});

test('Test button: provider busy (503) -> key is VALID, provider busy', async () => {
  const { srv, ai } = await setup([]);
  try {
    srv.script['gemini:*'] = [fake.err503()];
    const r = await ai.testKey(GKEY());
    assert.equal(r.ok, true);
    assert.equal(r.kind, 'busy');
    assert.match(r.message, /busy/);
  } finally { await srv.close(); }
});

test('Test button: one retired model first is not a failure (falls through to a working one)', async () => {
  const { srv, ai } = await setup([]);
  try {
    srv.script['gemini:gemini-3.8-flash'] = [fake.err404('gemini-3.8-flash')];
    srv.script['gemini:gemini-flash-latest'] = [fake.gemOk('OK')];
    const r = await ai.testKey(GKEY());
    assert.equal(r.ok, true);
    assert.equal(r.model, 'gemini-flash-latest');
  } finally { await srv.close(); }
});

test('Test button: too-short / empty keys are caught before any request', async () => {
  const { srv, ai } = await setup([]);
  try {
    assert.equal((await ai.testKey(GKEY({ key: '' }))).ok, false);
    assert.equal((await ai.testKey(GKEY({ key: 'abc' }))).ok, false);
    assert.equal(srv.hits.length, 0);
  } finally { await srv.close(); }
});
