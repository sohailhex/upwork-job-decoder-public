'use strict';
// The phone's side of sync: compare with the computer, send what is new, fetch what is new,
// then drop jobs older than 30 days that the computer already has.
const S = require('../core/sync');

class SyncClient {
  constructor({ store, fetchImpl, runningId = () => null, onChange = () => {}, timeoutMs = 60000 }) {
    Object.assign(this, { store, fetchImpl, runningId, onChange, timeoutMs });
    this.busy = null;
    this.keyFor = null;
    this.seq = 0;
  }

  paired() { return !!(this.store.syncState().address && this.store.syncCode()); }

  async pair({ address, code }) {
    const addr = S.parseAddress(address);
    if (!addr) throw new Error('Type the address shown on the computer, for example 192.168.1.5:47800');
    const c = S.normCode(code) || (code ? '' : S.normCode(this.store.syncCode()));
    if (!c) throw new Error('The pairing code has 16 letters and numbers. Check it on the computer.');
    // a different code means a different main copy: forget what the old one had
    if (c !== S.normCode(this.store.syncCode())) this.store.saveSync({ onDesktop: {}, lastSync: 0 });
    this.store.setSyncCode(c);
    this.store.saveSync({ address: addr, lastError: '' });
  }
  unpair() { this.store.setSyncCode(''); this.store.saveSync({ address: '', onDesktop: {}, lastSync: 0, lastError: '' }); }

  async send(message) {
    const code = this.store.syncCode();
    if (!this.keyFor || this.keyFor.code !== code) this.keyFor = { code, key: await S.deriveKey(code) };
    const key = this.keyFor.key;
    const nonce = `${Date.now()}-${++this.seq}`;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), this.timeoutMs);
    let res; let text;
    try {
      res = await this.fetchImpl(`http://${this.store.syncState().address}/sync`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: await S.seal(key, { ...message, nonce }, 'request'), signal: ctl.signal });
      text = await res.text();
    } catch (_) {
      throw new Error('The computer did not answer. Open the app on the computer, turn on phone sync, and use the same Wi-Fi.');
    } finally { clearTimeout(timer); }
    if (res.status === 401) throw new Error('The pairing code does not match. Type the code shown on the computer now.');
    if (!res.ok) throw new Error('The computer could not sync (error ' + res.status + ').');
    const reply = await S.open(key, text, 'reply');
    if (reply.nonce !== nonce) throw new Error('The computer sent an unexpected answer. Try again.');
    return reply;
  }

  /** Remove jobs older than 30 days, but only ones the computer is known to hold. */
  prune(now = Date.now()) {
    const onDesktop = { ...(this.store.syncState().onDesktop || {}) };
    const old = S.cutoff(now);
    let removed = 0;
    for (const [id, m] of Object.entries(this.store.manifest())) {
      if (m.createdAt >= old || id === this.runningId() || !onDesktop[id] || m.updatedAt > onDesktop[id]) continue;
      this.store.dropAnalysis(id);
      delete onDesktop[id];
      removed++;
    }
    if (removed) this.store.saveSync({ onDesktop });
    return removed;
  }

  run() {
    if (!this.busy) this.busy = this._run().finally(() => { this.busy = null; });
    return this.busy;
  }

  async _run() {
    if (!this.paired()) return { ok: false, message: 'Not paired with a computer yet.' };
    const store = this.store;
    try {
      const running = this.runningId();
      const mine = store.manifest();
      const items = {};
      for (const [id, m] of Object.entries(mine)) if (id !== running) items[id] = m.updatedAt;
      const gone = store.deleted();
      const check = await this.send({ op: 'check', items, since: S.cutoff(), hidden: Object.keys(gone.history), learn: store.learn(), learnGone: gone.learn, profile: store.profileRecord() });

      const onDesktop = { ...(store.syncState().onDesktop || {}) };
      const want = new Set(check.want);
      let changed = 0;
      for (const id of check.deleted) { store.dropAnalysis(id); delete onDesktop[id]; delete items[id]; changed++; }
      for (const [id, at] of Object.entries(items)) if (!want.has(id)) onDesktop[id] = at;

      let sent = 0;
      for (const batch of S.batches(check.want.map((id) => store.loadAnalysis(id)).filter(Boolean))) {
        const r = await this.send({ op: 'push', items: batch });
        for (const id of r.stored) onDesktop[id] = items[id];
        sent += r.stored.length;
      }

      let received = 0;
      let ids = check.offer.slice();
      while (ids.length) {
        const r = await this.send({ op: 'pull', ids: ids.slice(0, 50) });
        if (!r.items.length) break;
        for (const a of r.items) {
          if (!S.validItem(a) || store.deleted().history[a.id] || a.id === this.runningId()) continue;
          store.importAnalysis(a);
          onDesktop[a.id] = a.updatedAt || a.createdAt;
          received++;
        }
        const got = new Set(r.items.map((a) => a.id));
        ids = ids.filter((id) => !got.has(id));
      }

      // merge again: something may have been marked here while we were talking
      const now = store.deleted();
      const learn = S.mergeLearn(check.learn, check.learnGone, store.learn(), now.learn);
      if (JSON.stringify(learn.learn) !== JSON.stringify(store.learn())) changed++;
      store.replaceLearn(learn.learn, learn.gone);
      const before = store.profileRecord();
      const profile = S.mergeProfile(check.profile, before);
      if (JSON.stringify(profile.profile) !== JSON.stringify(before.profile)) { store.saveProfileRecord(profile); changed++; }

      store.saveSync({ onDesktop, lastSync: Date.now(), lastError: '' });
      const removed = this.prune();
      if (changed || received || removed) this.onChange();
      return { ok: true, sent, received, removed };
    } catch (e) {
      store.saveSync({ lastError: e.message });
      this.prune();
      return { ok: false, message: e.message };
    }
  }
}

module.exports = { SyncClient };
