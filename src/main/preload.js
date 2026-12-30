'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// The screens can only call these named actions and listen to these events.
const METHODS = [
  'settingsGet', 'settingsSet', 'keysList', 'keysSave', 'keysDelete', 'keysMove', 'keysTest', 'githubTokenSave', 'githubTokenTest',
  'analyzeStart', 'analyzeRetry', 'analyzeCancel', 'historyList', 'historyGet', 'historyDelete', 'historyExport',
  'learnList', 'learnSet', 'trendQuick', 'trendDetail', 'trendDetailCancel', 'repoOpen', 'repoFile', 'repoExplain',
  'skillscopeInfo', 'skillscopeOpen', 'openExternal', 'openDataFolder', 'pickSkillscopeFolder', 'copyText',
  'proposalsWrite', 'proposalSave', 'openTutor', 'tutorInit', 'tutorAsk',
  'historyCleanup', 'learnClear', 'syncInfo', 'syncSet',
];
const EVENTS = ['analyze:update', 'analyze:done', 'analyze:error', 'analyze:cancelled', 'trend:update', 'detail:update', 'github:wait', 'tutor:new', 'sync:changed'];

const api = {};
for (const m of METHODS) api[m] = (arg) => ipcRenderer.invoke('api', m, arg);
api.on = (ev, cb) => {
  if (!EVENTS.includes(ev)) return () => {};
  const h = (_e, payload) => cb(payload);
  ipcRenderer.on('evt:' + ev, h);
  return () => ipcRenderer.removeListener('evt:' + ev, h);
};
contextBridge.exposeInMainWorld('api', api);
