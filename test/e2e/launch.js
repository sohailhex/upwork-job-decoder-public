'use strict';
// Starts fake AI + fake GitHub servers, then runs the real app in Electron (under xvfb) and drives it.
const { spawn } = require('child_process');
const fs = require('fs'); const os = require('os'); const path = require('path');
const fakeai = require('../fakeai'); const fakegh = require('../fakegh'); const { brain } = require('../brain');

(async () => {
  const srv = await fakeai.start(); const gh = await fakegh.start();
  const calls = [];
  const inner = brain(calls);
  srv.handler = (model, body, rec) => {
    const k = rec.headers['x-goog-api-key'] || '';
    if (/BADKEY/.test(k)) return fakeai.errKey();
    if (/DAILYKEY/.test(k)) return fakeai.errDaily(model);
    return inner(model, body);
  };
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ujd-e2e-'));
  const shots = path.resolve(__dirname, '../../shots');
  const env = { ...process.env, UJD_E2E: path.resolve(__dirname, 'drive.js'), UJD_USERDATA: userData, UJD_AI_BASES: JSON.stringify(srv.bases), UJD_GH_BASE: gh.base, UJD_SHOTS: shots, UJD_FAKE_HITS: '' , ELECTRON_DISABLE_SECURITY_WARNINGS: '1' };
  const exe = path.resolve(__dirname, '../../node_modules/electron/dist/electron');
  const child = spawn('xvfb-run', ['-a', '-s', '-screen 0 1440x940x24', exe, '--no-sandbox', '--disable-gpu', path.resolve(__dirname, '../../src/main/main.js')], { env, stdio: 'inherit' });
  child.on('exit', (code) => {
    console.log('AI calls by model:', JSON.stringify(calls.reduce((a, m) => ((a[m] = (a[m] || 0) + 1), a), {})));
    console.log('GitHub requests:', gh.hits.length);
    srv.close(); gh.close(); process.exit(code || 0);
  });
})();
