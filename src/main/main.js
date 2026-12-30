'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog, safeStorage, Menu, clipboard, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { Store } = require('./store');
const { AIClient, AIState } = require('./ai');
const { GitHub } = require('./github');
const { SkillScopeLink } = require('./skillscope');
const { Api } = require('./api');
const { SyncServer, addresses } = require('./syncserver');
const S = require('../core/sync');

const TEST_USERDATA = process.env.UJD_USERDATA;
if (TEST_USERDATA) app.setPath('userData', TEST_USERDATA);
if (!app.requestSingleInstanceLock() && !process.env.UJD_E2E) app.quit();

let win = null;
let api = null;
let store = null;
let tutorWin = null;
let sync = null;

function emit(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send('evt:' + channel, payload);
}

function build() {
  store = new Store({ dir: app.getPath('userData'), safeStorage });
  const aiState = new AIState(store.get('ai-state.json', {}), (d) => store.setLater('ai-state.json', d));
  const bases = process.env.UJD_AI_BASES ? JSON.parse(process.env.UJD_AI_BASES) : {};
  const ai = new AIClient({ getKeys: () => store.fullKeys(), getSettings: () => store.settings(), state: aiState, baseOverrides: bases });
  const gcache = store.get('github-cache.json', {}) || {};
  const github = new GitHub({
    getToken: () => store.githubToken(),
    base: process.env.UJD_GH_BASE || undefined,
    cache: {
      get: (k) => gcache[k],
      set: (k, v) => {
        gcache[k] = v;
        const keys = Object.keys(gcache);
        if (keys.length > 1500) for (const old of keys.sort((a, b) => gcache[a].t - gcache[b].t).slice(0, 300)) delete gcache[old];
        store.setLater('github-cache.json', gcache, 3000);
      },
    },
    onWait: (s) => emit('github:wait', { seconds: s }),
  });
  const link = new SkillScopeLink({ manualDataDir: () => store.settings().skillscopeDir });
  api = new Api({
    store, ai, github, link, emit,
    openExternalImpl: (u) => shell.openExternal(u),
    launch: (exe) => { try { spawn(exe, [], { detached: true, stdio: 'ignore' }).unref(); } catch (_) { /* ignore */ } },
  });
  api.version = app.getVersion();
  try { store.restoreUnlisted(); } catch (_) { /* never stop the app from starting */ }
  sync = new SyncServer({ store, runningId: () => api.runningId(), onChange: () => emit('sync:changed', {}) });
  if (store.syncState().enabled) startSync();
}

const startSync = () => sync.start(store.syncState().port || S.DEFAULT_PORT);
function syncInfo() {
  const s = store.syncState();
  return { role: 'desktop', enabled: !!s.enabled, code: s.enabled ? store.syncCode() : '', addresses: s.enabled && sync.server ? addresses(sync.port) : [], error: sync.error, lastSync: s.lastSync || 0 };
}

function secureWindow(w) {
  w.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  w.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) { e.preventDefault(); if (/^https?:\/\//i.test(url)) shell.openExternal(url); } });
}

const EXTRA = {
  openTutor(arg) {
    const topic = api.tutorSet(arg);
    if (tutorWin && !tutorWin.isDestroyed()) {
      tutorWin.webContents.send('evt:tutor:new', topic);
      if (tutorWin.isMinimized()) tutorWin.restore();
      tutorWin.focus();
      return { ok: true };
    }
    tutorWin = new BrowserWindow({
      width: 780, height: 820, minWidth: 520, minHeight: 500, show: false, title: 'Teacher', autoHideMenuBar: true, backgroundColor: '#0e1117',
      icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    tutorWin.once('ready-to-show', () => tutorWin.show());
    tutorWin.on('closed', () => { tutorWin = null; });
    secureWindow(tutorWin);
    tutorWin.loadFile(path.join(__dirname, '..', 'renderer', 'tutor.html'));
    return { ok: true };
  },
  async historyExport(id) {
    const { name, markdown } = api.historyMarkdown(id);
    const r = await dialog.showSaveDialog(win, { title: 'Save study sheet', defaultPath: path.join(app.getPath('documents'), `${name}.md`), filters: [{ name: 'Markdown', extensions: ['md'] }] });
    if (r.canceled || !r.filePath) return { ok: false };
    fs.writeFileSync(r.filePath, markdown, 'utf8');
    return { ok: true, path: r.filePath };
  },
  openDataFolder() { shell.openPath(app.getPath('userData')); return { ok: true }; },
  async pickSkillscopeFolder() {
    const r = await dialog.showOpenDialog(win, { title: 'Choose your "SkillScope Data" folder', properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return { ok: false };
    api.settingsSet({ skillscopeDir: r.filePaths[0] });
    return { ok: true, info: api.skillscopeInfo() };
  },
  syncInfo,
  async syncSet({ enabled, newCode }) {
    if (newCode || (enabled && !store.syncCode())) store.setSyncCode(S.newCode());
    if (enabled === true) { store.saveSync({ enabled: true }); await startSync(); }
    if (enabled === false) { store.saveSync({ enabled: false }); sync.stop(); }
    return syncInfo();
  },
  copyText(t) { clipboard.writeText(String(t || '')); return { ok: true }; },
};

function createWindow() {
  win = new BrowserWindow({
    width: 1380, height: 880, minWidth: 1020, minHeight: 680, show: false,
    backgroundColor: '#0e1117', title: 'Upwork Job Decoder', autoHideMenuBar: true,
    icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true },
  });
  win.once('ready-to-show', () => win.show());
  secureWindow(win);
  win.on('closed', () => { if (tutorWin && !tutorWin.isDestroyed()) tutorWin.close(); });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

ipcMain.handle('api', async (_e, method, arg) => {
  try {
    if (EXTRA[method]) return { ok: true, value: await EXTRA[method](arg) };
    if (method === 'historyExport') return { ok: true, value: await EXTRA.historyExport(arg) };
    if (typeof api[method] !== 'function' || method.startsWith('_')) return { ok: false, error: 'Unknown action ' + method };
    return { ok: true, value: await api[method](arg) };
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : String(e), code: e && e.code };
  }
});

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  nativeTheme.themeSource = 'dark';
  build();
  createWindow();
  if (process.env.UJD_E2E) {
    win.webContents.once('did-finish-load', async () => {
      try { await require(process.env.UJD_E2E)({ app, win, api, store, emit }); } catch (e) { console.error('E2E FAILED', e); process.exitCode = 1; }
      app.quit();
    });
  }
});
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('before-quit', () => { try { store && store.flush(); } catch (_) { /* ignore */ } });
app.on('window-all-closed', () => app.quit());
