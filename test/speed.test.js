'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { AIClient, AIState } = require('../src/main/ai');
const { Analyzer } = require('../src/main/analyzer');
const { Store } = require('../src/main/store');

const G = { id: 'g1', provider: 'gemini', label: 'G', key: 'AIzaFAKEKEYFAKEKEY1234567890', tier: 'free', enabled: true };
const Q = { id: 'q1', provider: 'groq', label: 'Q', key: 'gsk_FAKEKEYFAKEKEY1234567890', tier: 'free', enabled: true };
const ok = (url) => ({ ok: true, status: 200, headers: new Map(), text: async () => (/generateContent/.test(url) ? JSON.stringify({ candidates: [{ content: { parts: [{ text: 'gem' }] }, finishReason: 'STOP' }] }) : JSON.stringify({ choices: [{ message: { content: 'groq' }, finish_reason: 'stop' }] })) });
const hang = (init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
const offline = async () => { throw new Error('no list'); };
function client(keys, settings, answer) {
  const asked = [];
  const ai = new AIClient({
    getKeys: () => keys, getSettings: () => settings, state: new AIState({}, () => {}), timeoutMs: 40, sleep: async () => {},
    fetchImpl: async (url, init) => { if (!init.method || init.method === 'GET') return offline(); asked.push(/googleapis/.test(url) ? 'gemini' : 'groq'); return answer(url, init); },
  });
  return { ai, asked };
}

test('a slow Gemini is left after one timeout and the next AI answers, with a message', async () => {
  const { ai, asked } = client([G, Q], {}, (url, init) => (/googleapis/.test(url) ? hang(init) : ok(url)));
  const said = [];
  const r = await ai.generate({ prompt: 'x', json: false, onStatus: (m) => said.push(m) });
  assert.equal(r.text, 'groq');
  assert.deepEqual(asked, ['gemini', 'groq']);
  assert.ok(said.some((m) => /did not answer in/.test(m)), said.join(' | '));
});

test('timeouts are reported as a slow AI, not as "no internet"', async () => {
  const { ai, asked } = client([G], {}, (_u, init) => hang(init));
  await assert.rejects(() => ai.generate({ prompt: 'x' }), (e) => e.code === 'all_failed' && /too slow/.test(e.message) && !/internet/.test(e.message));
  assert.equal(asked.length, 2, 'a lone key gets two models, then stops');
});

test('the picked key goes first, even against the Free/Paid mode', async () => {
  const paid = { ...Q, tier: 'paid' };
  for (const smartRouting of [true, false]) {
    const { ai, asked } = client([G, paid], { preferredKey: 'q1', aiMode: 'free-only', smartRouting }, (url) => ok(url));
    await ai.generate({ prompt: 'x', json: false, task: 'write' });
    assert.deepEqual(asked, ['groq']);
  }
});

test('if the picked key fails, another answers and says so', async () => {
  const { ai } = client([G, Q], { preferredKey: 'g1' }, (url, init) => (/googleapis/.test(url) ? hang(init) : ok(url)));
  const said = [];
  const r = await ai.generate({ prompt: 'x', json: false, onStatus: (m) => said.push(m) });
  assert.equal(r.text, 'groq');
  assert.ok(said.some((m) => /chosen AI could not answer/.test(m)));
});

test('changing a key forgets its old test result', () => {
  const store = new Store({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'ujd-')) });
  const { id } = store.upsertKey(G);
  store.setKeyTest(id, { ok: true, message: 'ok' });
  store.upsertKey({ ...G, id, key: '', label: 'renamed' });
  assert.ok(store.publicKeys()[0].lastTest, 'a new name keeps the result');
  store.upsertKey({ ...G, id, key: 'AIzaANOTHERKEYANOTHERKEY12345' });
  assert.equal(store.publicKeys()[0].lastTest, null);
});

test('proposals are the first thing the AI is asked for', async () => {
  const tasks = [];
  const analyzer = new Analyzer({ history: { save() {} }, emit() {}, ai: { generate: async (o) => { tasks.push(o.task); return { text: '{}', provider: 'x', model: 'm' }; } } });
  await analyzer.run({ jobText: 'Need a WordPress developer to build a theme from our Figma design.' });
  assert.equal(tasks[0], 'write');
});
