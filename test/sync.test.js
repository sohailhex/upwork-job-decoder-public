'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const S = require('../src/core/sync');
const { Store } = require('../src/main/store');
const { SyncServer } = require('../src/main/syncserver');
const { SyncClient } = require('../src/main/syncclient');

const DAY = 86400000;
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
const tmp = () => new Store({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'ujd-sync-')) });
const job = (id, days, extra = {}) => ({ id, title: 'Job ' + id, createdAt: ago(days), updatedAt: ago(days), language: 'English', jobText: 'text', keywords: [], stages: { keywords: 'done' }, ...extra });
const ids = (s) => s.historyIndex().map((x) => x.id).sort();

async function pair(t, { code = S.newCode() } = {}) {
  const desk = tmp(); const phone = tmp();
  desk.setSyncCode(code);
  const server = new SyncServer({ store: desk });
  assert.ok(await server.start(0, '127.0.0.1'), server.error);
  t.after(() => server.stop());
  phone.setSyncCode(code);
  phone.saveSync({ address: `127.0.0.1:${server.port}` });
  const client = new SyncClient({ store: phone, fetchImpl: fetch });
  const run = async () => { const r = await client.run(); assert.ok(r.ok, r.message); return r; };
  return { desk, phone, server, client, run };
}

test('pairing code and address are checked', () => {
  const c = S.newCode();
  assert.match(c, /^[0-9A-Z]{4}(-[0-9A-Z]{4}){3}$/);
  assert.strictEqual(S.normCode(c.toLowerCase().replace(/-/g, ' ')), c.replace(/-/g, ''));
  assert.strictEqual(S.normCode('abc'), '');
  assert.strictEqual(S.parseAddress(' 192.168.1.5 '), '192.168.1.5:47800');
  assert.strictEqual(S.parseAddress('10.0.0.2:5000'), '10.0.0.2:5000');
  for (const bad of ['8.8.8.8', 'example.com', '192.168.1.999', '127.0.0.1', '']) assert.strictEqual(S.parseAddress(bad), '', bad);
});

test('both sides end up with the recent jobs; the phone drops old ones only after the computer has them', async (t) => {
  const { desk, phone, run } = await pair(t);
  desk.importAnalysis(job('d-new', 2));
  desk.importAnalysis(job('d-old', 90));
  phone.importAnalysis(job('p-new', 1));
  phone.importAnalysis(job('p-old', 45));
  const r = await run();
  assert.deepStrictEqual(ids(desk), ['d-new', 'd-old', 'p-new', 'p-old']);
  assert.deepStrictEqual(ids(phone), ['d-new', 'p-new']);
  assert.deepStrictEqual([r.sent, r.received, r.removed], [2, 1, 1]);
  assert.strictEqual(phone.loadAnalysis('p-old'), null);
  const again = await run();
  assert.deepStrictEqual([again.sent, again.received, again.removed], [0, 0, 0]);
});

test('the newest edit of a job wins in both directions', async (t) => {
  const { desk, phone, run } = await pair(t);
  desk.importAnalysis(job('a', 3)); await run();
  const onPhone = phone.loadAnalysis('a'); onPhone.title = 'edited on phone'; phone.saveAnalysis(onPhone);
  await run();
  assert.strictEqual(desk.loadAnalysis('a').title, 'edited on phone');
  await new Promise((r) => setTimeout(r, 5));
  const onDesk = desk.loadAnalysis('a'); onDesk.title = 'edited on computer'; desk.saveAnalysis(onDesk);
  await run();
  assert.strictEqual(phone.loadAnalysis('a').title, 'edited on computer');
});

test('deleting on the computer removes it from the phone; deleting on the phone keeps the computer copy', async (t) => {
  const { desk, phone, run } = await pair(t);
  desk.importAnalysis(job('one', 1)); desk.importAnalysis(job('two', 2)); await run();
  desk.deleteAnalysis('one');
  phone.deleteAnalysis('two');
  await run(); await run();
  assert.deepStrictEqual(ids(phone), []);
  assert.deepStrictEqual(ids(desk), ['two']);
});

test('learning marks and profile follow the latest change', async (t) => {
  const { desk, phone, run } = await pair(t);
  desk.saveSettings({ profile: { name: 'Desk' } });
  phone.setLearn('react', { status: 'learning', name: 'React' });
  await run();
  assert.strictEqual(desk.learn().react.status, 'learning');
  assert.strictEqual(phone.settings().profile.name, 'Desk');
  await new Promise((r) => setTimeout(r, 5));
  desk.setLearn('react', null);
  phone.saveSettings({ profile: { name: 'Phone' } });
  await run();
  assert.deepStrictEqual(phone.learn(), {});
  assert.deepStrictEqual(desk.learn(), {});
  assert.strictEqual(desk.settings().profile.name, 'Phone');
});

test('many large jobs travel in several messages', async (t) => {
  const { desk, phone, run } = await pair(t);
  for (let i = 0; i < 12; i++) { desk.importAnalysis(job('d' + i, 1, { jobText: 'x'.repeat(400000) })); phone.importAnalysis(job('p' + i, 1, { jobText: 'y'.repeat(400000) })); }
  const r = await run();
  assert.deepStrictEqual([r.sent, r.received], [12, 12]);
  assert.strictEqual(desk.historyIndex().length, 24);
  assert.strictEqual(phone.historyIndex().length, 24);
});

test('a wrong code is refused and nothing is removed', async (t) => {
  const { desk, phone, client } = await pair(t);
  desk.importAnalysis(job('secret', 1));
  phone.importAnalysis(job('old', 100));
  phone.setSyncCode(S.newCode());
  const r = await client.run();
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /pairing code/);
  assert.deepStrictEqual(ids(phone), ['old']);
  assert.deepStrictEqual(ids(desk), ['secret']);
});

test('nothing readable travels, and keys never travel', async (t) => {
  const { desk, phone } = await pair(t);
  phone.upsertKey({ provider: 'gemini', key: 'PHONE-AI-KEY-123456' });
  desk.upsertKey({ provider: 'gemini', key: 'DESK-AI-KEY-123456' });
  desk.importAnalysis(job('vis', 1, { title: 'Visible Title' }));
  const wire = [];
  const spy = async (url, init) => { const res = await fetch(url, init); const text = await res.text(); wire.push(init.body, text); return { ok: res.ok, status: res.status, text: async () => text }; };
  const c = new SyncClient({ store: phone, fetchImpl: spy });
  assert.ok((await c.run()).ok);
  assert.ok(!/Visible Title|AI-KEY/.test(wire.join('')));
  assert.strictEqual(phone.fullKeys().length, 1);
  assert.strictEqual(desk.fullKeys()[0].key, 'DESK-AI-KEY-123456');
});

test('the computer keeps more than 300 jobs, and can delete the old ones by hand', () => {
  const desk = tmp();
  for (let i = 0; i < 320; i++) desk.importAnalysis(job('j' + i, i < 300 ? 5 : 200));
  assert.strictEqual(desk.historyIndex().length, 320);
  const { Api } = require('../src/main/api');
  const api = new Api({ store: desk, ai: {} });
  assert.deepStrictEqual(api.historyCleanup({ days: 90 }), { removed: 20, left: 300 });
  assert.strictEqual(Object.keys(desk.deleted().history).length, 20);
  assert.deepStrictEqual(api.historyCleanup({ days: 0 }), { removed: 300, left: 0 });
});

test('jobs dropped from the list by the old 300 limit come back, deleted ones do not', () => {
  const desk = tmp();
  desk.importAnalysis(job('listed', 1));
  desk.writeAnalysis(job('hidden', 200));
  desk.importAnalysis(job('removed', 3)); desk.deleteAnalysis('removed');
  assert.strictEqual(desk.restoreUnlisted(), 1);
  assert.deepStrictEqual(ids(desk), ['hidden', 'listed']);
  assert.strictEqual(desk.restoreUnlisted(), 0);
});
