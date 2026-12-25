'use strict';
// The few "fs" calls the app uses, on top of Android's private storage.
const N = () => window.Native;
const missing = (p) => Object.assign(new Error('Not found: ' + p), { code: 'ENOENT' });
module.exports = {
  readFileSync(p) { const s = N().read(p); if (s == null) throw missing(p); return s; },
  writeFileSync(p, data) { if (!N().write(p, String(data))) throw new Error('Could not save on this phone (is storage full?)'); },
  renameSync(a, b) { if (!N().rename(a, b)) throw new Error('Could not save on this phone.'); },
  unlinkSync(p) { if (!N().remove(p)) throw missing(p); },
  existsSync(p) { return !!N().exists(p); },
  mkdirSync() {},
};
