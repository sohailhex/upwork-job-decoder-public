'use strict';
// The computer's side of sync: a small server on the home network that only answers a paired phone.
const http = require('http');
const os = require('os');
const S = require('../core/sync');

const MAX_BODY = 8 * 1024 * 1024;

/** Answer one (already decrypted) request from the phone. */
function answer(store, req, runningId) {
  const mine = store.manifest();
  if (req.op === 'check') {
    const theirs = req.items || {};
    const gone = store.deleted().history;
    const hidden = new Set(req.hidden || []);
    const deleted = []; const want = []; const offer = [];
    for (const [id, at] of Object.entries(theirs)) {
      if (gone[id]) deleted.push(id);
      else if (!mine[id] || at > mine[id].updatedAt) want.push(id);
    }
    for (const [id, m] of Object.entries(mine)) {
      if (id === runningId || hidden.has(id)) continue;
      if (theirs[id] ? m.updatedAt > theirs[id] : m.createdAt >= String(req.since || '')) offer.push(id);
    }
    const learn = S.mergeLearn(store.learn(), store.deleted().learn, req.learn, req.learnGone);
    const learnChanged = JSON.stringify(learn.learn) !== JSON.stringify(store.learn());
    store.replaceLearn(learn.learn, learn.gone);
    const before = store.profileRecord();
    const profile = S.mergeProfile(before, req.profile);
    if (profile !== before) store.saveProfileRecord(profile);
    return { deleted, want, offer, learn: learn.learn, learnGone: learn.gone, profile, changed: learnChanged || profile !== before };
  }
  if (req.op === 'push') {
    const gone = store.deleted().history;
    const stored = [];
    for (const a of req.items || []) {
      if (!S.validItem(a) || gone[a.id] || a.id === runningId) continue;
      if (!mine[a.id] || String(a.updatedAt || a.createdAt) > mine[a.id].updatedAt) store.importAnalysis(a);
      stored.push(a.id);
    }
    return { stored, changed: stored.length > 0 };
  }
  if (req.op === 'pull') {
    const items = (req.ids || []).filter((id) => mine[id]).map((id) => store.loadAnalysis(id)).filter(Boolean);
    return { items: S.batches(items)[0] || [] };
  }
  throw new Error('Unknown request.');
}

/** This computer's addresses on the home network. */
function addresses(port) {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const i of list || []) {
      if ((i.family === 'IPv4' || i.family === 4) && !i.internal && S.isHomeAddress(i.address)) out.push({ address: `${i.address}:${port}`, name });
    }
  }
  // real Wi-Fi / cable adapters first, virtual ones (VirtualBox, WSL, VPN) last
  const virtual = (n) => /virtual|vmware|vethernet|wsl|docker|vpn|tap|loopback/i.test(n);
  return out.sort((a, b) => virtual(a.name) - virtual(b.name)).map((x) => x.address);
}

class SyncServer {
  constructor({ store, runningId = () => null, onChange = () => {} }) {
    Object.assign(this, { store, runningId, onChange });
    this.server = null;
    this.port = 0;
    this.error = '';
    this.keys = new Map();
  }

  key() {
    const code = S.normCode(this.store.syncCode());
    if (!this.keys.has(code)) { this.keys.clear(); this.keys.set(code, S.deriveKey(code)); }
    return this.keys.get(code);
  }

  async handle(body) {
    const key = await this.key();
    let req;
    try { req = await S.open(key, body, 'request'); } catch (_) { return { status: 401, body: 'wrong pairing code' }; }
    const res = answer(this.store, req, this.runningId());
    this.store.saveSync({ lastSync: Date.now() });
    if (res.changed) this.onChange();
    return { status: 200, body: await S.seal(key, { ...res, nonce: req.nonce }, 'reply') };
  }

  start(port = S.DEFAULT_PORT, host = '0.0.0.0') {
    this.stop();
    this.error = '';
    return new Promise((resolve) => {
      const server = http.createServer((req, res) => {
        const reply = (status, body) => { res.writeHead(status, { 'content-type': 'text/plain', connection: 'close' }); res.end(body); };
        const from = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
        if (!(S.isHomeAddress(from) || from === '127.0.0.1' || from === '::1')) return reply(403, 'home network only');
        if (req.method !== 'POST' || req.url !== '/sync') return reply(404, 'not found');
        const chunks = []; let size = 0;
        req.on('data', (c) => { size += c.length; if (size > MAX_BODY) req.destroy(); else chunks.push(c); });
        req.on('end', () => this.handle(Buffer.concat(chunks).toString('utf8')).then((r) => reply(r.status, r.body), () => reply(500, 'sync failed')));
      });
      server.once('error', (e) => { this.error = e.code === 'EADDRINUSE' ? `Port ${port} is already used by another program.` : e.message; resolve(false); });
      server.listen(port, host, () => { this.server = server; this.port = server.address().port; resolve(true); });
    });
  }

  stop() { if (this.server) this.server.close(); this.server = null; }
}

module.exports = { SyncServer, answer, addresses };
