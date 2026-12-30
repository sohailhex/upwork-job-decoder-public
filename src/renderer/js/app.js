'use strict';
// Navigation, theme and the status pill.
(function () {
  const { h, call, toast } = window.UJD;
  const view = () => document.getElementById('view');
  let current = 'analyze';

  const NAV = [['analyze', '\uD83D\uDD0D', 'Analyze'], ['history', '\uD83D\uDDC2', 'History'], ['learn', '\uD83C\uDF93', 'My learning list'], ['settings', '\uD83D\uDD11', 'AI keys & settings'], ['guide', '\u2753', 'Guide']];
  const counts = { history: 0, learn: 0 };

  function drawNav() {
    const nav = document.getElementById('nav'); nav.textContent = '';
    for (const [id, ico, label] of NAV) nav.append(h('button', { class: 'nav-item' + (current === id ? ' active' : ''), onclick: () => go(id) }, h('span', { class: 'ico' }, ico), label, counts[id] ? h('span', { class: 'badge' }, counts[id]) : null));
  }

  function go(id) {
    current = id; drawNav();
    const v = view(); v.scrollTop = 0;
    if (id === 'analyze') UJD.analyze.mount(v);
    else if (id === 'history') UJD.pages.history(v);
    else if (id === 'learn') UJD.pages.learn(v);
    else if (id === 'settings') UJD.settings.render(v);
    else UJD.pages.guide(v);
  }

  async function refreshBadges() {
    try { const hs = await call('historyList'); counts.history = hs.length; const l = await call('learnList'); counts.learn = l.filter((x) => x.status === 'learning').length; drawNav(); } catch (_) { /* ignore */ }
  }

  async function refreshStatus() {
    const el = document.getElementById('aiStatus');
    try {
      const { keys } = await call('keysList');
      const on = keys.filter((k) => k.enabled);
      el.className = 'pill-status ' + (on.length ? 'ok' : 'warn');
      const free = on.filter((k) => k.tier !== 'paid').length; const paid = on.length - free;
      el.textContent = on.length ? `\u25CF AI ready \u00B7 ${free} free, ${paid} paid` : '\u25CB No AI key \u2014 click to add';
      el.onclick = () => go('settings');
    } catch (_) { /* ignore */ }
  }

  async function init() {
    try { const s = await call('settingsGet'); document.documentElement.dataset.theme = s.settings.theme || 'dark'; UJD.analyze.state.language = s.settings.language || 'Simple English'; } catch (_) { /* ignore */ }
    document.getElementById('ssBtn').addEventListener('click', async () => {
      try { const r = await call('skillscopeOpen'); toast(r.ok ? 'Opening SkillScope\u2026' : r.message, r.ok ? 'ok' : 'warn', 6000); } catch (e) { toast(e.message, 'err'); }
    });
    UJD.nav = go; UJD.refreshBadges = refreshBadges; UJD.refreshStatus = refreshStatus;
    go('analyze'); refreshStatus(); refreshBadges();
    // the other device changed something: show it, without wiping anything being typed
    window.api.on('sync:changed', () => { refreshBadges(); if (current === 'history' || current === 'learn') go(current); });
  }
  window.addEventListener('DOMContentLoaded', init);
})();
