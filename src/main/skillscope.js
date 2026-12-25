'use strict';
// The link to SkillScope ("GitHub Trending skills for Upwork"). Read-only: this app never changes
// SkillScope's files. If SkillScope is installed and has a data folder, its saved trend history is
// used, so both apps show the same numbers. Otherwise the history bundled with this app is used.
const fs = require('fs');
const path = require('path');
const { analyzeMonthly } = require('../core/sstrend');
const { ssIdFor, SS_NAMES } = require('../core/ssmap');
const seed = require('../data/skillscope-seed.json');

function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; } }

class SkillScopeLink {
  /** @param {{env?:object, appData?:string, localAppData?:string, manualDataDir?:()=>string, now?:()=>Date}} o */
  constructor(o = {}) {
    const env = o.env || process.env;
    this.appData = o.appData || env.APPDATA || '';
    this.localAppData = o.localAppData || env.LOCALAPPDATA || '';
    this.manualDataDir = o.manualDataDir || (() => '');
    this.now = o.now || (() => new Date());
    this._cache = null;
  }

  locate() {
    const exeCandidates = [path.join(this.localAppData, 'Programs', 'SkillScope', 'SkillScope.exe'), path.join(this.localAppData, 'SkillScope', 'SkillScope.exe')].filter((p) => this.localAppData);
    const exe = exeCandidates.find((p) => fs.existsSync(p)) || '';
    let dataDir = '';
    const manual = this.manualDataDir();
    if (manual && fs.existsSync(manual)) dataDir = manual;
    if (!dataDir && this.appData) {
      const cfg = readJson(path.join(this.appData, 'SkillScope', 'config.json'));
      if (cfg && cfg.dataDir && fs.existsSync(cfg.dataDir)) dataDir = cfg.dataDir;
    }
    const gh = dataDir ? path.join(dataDir, 'Trend history', 'GitHub new repos per month.json') : '';
    return { installed: !!exe, exe, dataDir, hasLiveData: !!(gh && fs.existsSync(gh)) };
  }

  load() {
    const loc = this.locate();
    const gh = loc.hasLiveData ? readJson(path.join(loc.dataDir, 'Trend history', 'GitHub new repos per month.json')) : null;
    const hiring = loc.dataDir ? readJson(path.join(loc.dataDir, 'Trend history', 'Job market - HN who is hiring per month.json')) : null;
    const upwork = loc.dataDir ? readJson(path.join(loc.dataDir, 'Upwork data', 'Upwork captures.json')) : null;
    const live = gh && gh.months && Object.keys(gh.months).length ? gh : null;
    // merge: live data wins, bundled history fills months/skills that SkillScope has not collected yet
    const months = {};
    for (const [id, s] of Object.entries(seed.months)) months[id] = { ...s };
    const all = { ...seed.all };
    if (live) {
      for (const [id, s] of Object.entries(live.months)) months[id] = { ...(months[id] || {}), ...s };
      Object.assign(all, live.all || {});
    }
    return { loc, months, all, updated: live ? (live.updated || live.seeded || null) : seed.generated, source: live ? 'SkillScope data folder' : 'history bundled with this app', hiring, upwork };
  }

  info() {
    const d = this.load();
    return { installed: d.loc.installed, exe: d.loc.exe, dataDir: d.loc.dataDir, source: d.source, updated: d.updated, skills: Object.keys(d.months).length };
  }

  /** Trend for one of this app's keyword ids, or null when SkillScope does not track it. */
  trendFor(keywordId) {
    const ssId = ssIdFor(keywordId);
    if (!ssId) return null;
    const d = this.load();
    const series = d.months[ssId];
    if (!series) return null;
    const now = this.now();
    const github = analyzeMonthly(series, { baseline: d.all, now });
    let hiring = null;
    if (d.hiring && d.hiring.skills && d.hiring.skills[ssId]) hiring = analyzeMonthly(d.hiring.skills[ssId], { baseline: d.hiring.totals, now });
    let upwork = null;
    const snaps = d.upwork && Array.isArray(d.upwork.snapshots) ? d.upwork.snapshots.filter((s) => s.skillId === ssId && s.total != null).sort((a, b) => String(a.date).localeCompare(String(b.date))) : [];
    if (snaps.length) upwork = { latest: snaps[snaps.length - 1].total, date: snaps[snaps.length - 1].date, captures: snaps.length };
    const dir = github.direction;
    const verdict = dir === 'rising' ? (github.change3 >= 40 ? 'hot' : 'rising') : dir === 'falling' ? 'falling' : dir === 'stable' ? 'stable' : 'niche';
    const monthly = github.complete.map((k, i) => ({ label: k, count: github.raw[i], share: d.all[k] ? Math.round((github.raw[i] / d.all[k]) * 1e8) / 100 : null }));
    return { ssId, ssName: SS_NAMES[ssId] || ssId, source: d.source, updated: d.updated, verdict, changePct: Math.round(github.change3 == null ? 0 : github.change3), change12: github.change12, volume: github.volume || 0, monthly, spikes: github.spikes, hiring: hiring && hiring.enoughData ? { direction: hiring.direction, change3: hiring.change3 } : null, upwork };
  }
}

module.exports = { SkillScopeLink };
