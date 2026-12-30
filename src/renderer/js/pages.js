'use strict';
// History, Learn list and Guide screens.
(function () {
  const { h, call, toast, fmtDate, empty, ext } = window.UJD;

  /* ---------------------------------------------------------------- History */
  async function history(view) {
    view.textContent = '';
    view.append(h('div', { class: 'page-head' }, h('h1', null, 'History'), h('span', { class: 'sub' }, 'Every job you analysed is saved here \u2014 opening one costs no AI.')));
    const box = h('div', { class: 'list' });
    view.append(box);
    let items = [];
    try { items = await call('historyList'); } catch (e) { toast(e.message, 'err'); }
    draw();
    function draw() {
      box.textContent = '';
      if (!items.length) { box.append(empty('\uD83D\uDDC2', 'Nothing here yet', 'Analyse your first job and it will appear here.', h('button', { class: 'btn primary', onclick: () => UJD.nav('analyze') }, 'Analyze a job'))); return; }
      for (const it of items) {
        box.append(h('div', { class: 'item', onclick: async () => { try { const a = await call('historyGet', it.id); if (!a) throw new Error('This entry could not be read.'); UJD.analyze.openAnalysis(a); } catch (e) { toast(e.message, 'err'); } } },
          h('div', { class: 'grow' }, h('div', { class: 'title' }, it.title), h('div', { class: 'meta' }, fmtDate(it.createdAt) + ' \u00B7 ' + it.language), h('div', { class: 'chips', style: { marginTop: '6px' } }, (it.keywords || []).map((k) => h('span', { class: 'chip' }, k)))),
          it.done ? null : h('span', { class: 'pill warn' }, 'unfinished'),
          h('button', { class: 'mini', title: 'Delete', onclick: async (e) => { e.stopPropagation(); if (!confirm('Delete this analysis from your history?')) return; try { items = await call('historyDelete', it.id); draw(); UJD.refreshBadges(); } catch (er) { toast(er.message, 'err'); } } }, '\uD83D\uDDD1')));
      }
    }
  }

  /* ---------------------------------------------------------------- Learn list */
  async function learn(view) {
    view.textContent = '';
    view.append(h('div', { class: 'page-head' }, h('h1', null, 'My learning list'), h('span', { class: 'sub' }, 'Every skill from your analysed jobs. Mark what you are studying.')));
    const box = h('div');
    view.append(box);
    let rows = [];
    let filter = 'all';
    try { rows = await call('learnList'); } catch (e) { toast(e.message, 'err'); }
    draw();
    function draw() {
      box.textContent = '';
      if (!rows.length) { box.append(empty('\uD83C\uDF93', 'No skills yet', 'When you analyse a job, every keyword is added here so you can track what you have learned.', h('button', { class: 'btn primary', onclick: () => UJD.nav('analyze') }, 'Analyze a job'))); return; }
      const counts = { all: rows.length, new: 0, learning: 0, learned: 0 };
      rows.forEach((r) => counts[r.status]++);
      box.append(h('div', { class: 'seg', style: { marginBottom: '14px' } }, [['all', 'All'], ['new', 'Not started'], ['learning', 'Learning'], ['learned', 'Learned']].map(([k, l]) => h('button', { class: filter === k ? 'on' : '', onclick: () => { filter = k; draw(); } }, `${l} (${counts[k]})`))));
      const shown = rows.filter((r) => filter === 'all' || r.status === filter);
      const tbl = h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Skill', 'Category', 'Seen in', 'Trend', 'Status'].map((t) => h('th', null, t)))));
      const body = h('tbody');
      for (const r of shown) {
        const trendCell = h('td');
        trendCell.append(UJD.trendBadge({ id: r.id, name: r.name, query: r.query }, UJD.trendOf ? UJD.trendOf(r.id) : null, (kw) => UJD.openTrend(kw)));
        body.append(h('tr', null,
          h('td', null, h('b', null, r.name), r.what ? h('div', { class: 'muted small' }, r.what.slice(0, 120) + (r.what.length > 120 ? '\u2026' : '')) : null),
          h('td', null, h('span', { class: 'pill' }, r.category || 'Other')),
          h('td', null, r.jobs ? r.jobs + ' job' + (r.jobs === 1 ? '' : 's') : '\u2014'),
          trendCell,
          h('td', null, h('div', { class: 'seg' }, [['new', 'New'], ['learning', 'Learning'], ['learned', 'Learned']].map(([s, l]) => h('button', { class: r.status === s ? 'on' : '', onclick: async () => { try { rows = await call('learnSet', { id: r.id, status: s === 'new' ? 'none' : s, name: r.name, category: r.category, query: r.query }); draw(); UJD.refreshBadges(); } catch (e) { toast(e.message, 'err'); } } }, l))))));
      }
      tbl.append(body); box.append(h('div', { class: 'card', style: { padding: 0, overflow: 'hidden' } }, tbl));
      // ask for trends of rows that have none yet
      const missing = shown.filter((r) => !(UJD.trendOf && UJD.trendOf(r.id)));
      if (missing.length) call('trendQuick', { keywords: missing.map((r) => ({ id: r.id, name: r.name, query: r.query })) }).catch(() => {});
    }
  }

  /* ---------------------------------------------------------------- Guide */
  function guide(view) {
    view.textContent = '';
    const sec = (title, ...kids) => h('div', { class: 'card' }, h('h2', null, title), ...kids);
    view.append(h('div', { class: 'page-head' }, h('h1', null, 'Guide')),
      sec('\u26A1 Quick start', h('ol', { class: 'tight' },
        h('li', null, 'Open ', h('b', null, 'AI keys'), ' and add a free Gemini key (button "Get a free key"). Press ', h('b', null, 'Test'), '.'),
        h('li', null, 'Open ', h('b', null, 'Analyze'), ', paste a job post, press ', h('b', null, 'Analyze'), '.'),
        h('li', null, 'Click a keyword to read its lesson. Click its small trend icon for the GitHub trend and the best projects to learn from.'),
        h('li', null, 'Mark skills as Learning / Learned in ', h('b', null, 'My learning list'), '.'))),
      sec('\u270D Proposals',
        h('p', null, 'First fill in ', h('b', null, 'AI keys & settings \u2192 My profile'), '. Every analysis writes three proposals first. Pick a tested key under \u201CAI to use\u201D, or leave it on Auto. Check words the client asks for are added and shown in bold. Edit, replace anything in [brackets], and press ', h('b', null, 'Use this one'), ' to copy it.')),
      sec('\uD83C\uDF93 Learn from any text',
        h('p', null, 'Select a word or sentence in the job post or the results. Answer ', h('b', null, 'Yes'), ' and a teacher window explains it with examples. You can keep asking questions there.')),
      sec('\uD83D\uDD11 Free and paid AI keys',
        h('p', null, 'Add as many keys as you like. Choose how they are used in AI keys \u2192 Mode:'),
        h('ul', { class: 'tight' }, h('li', null, h('b', null, 'Free first'), ' (default): free keys first; a paid key only if every free key is used up.'), h('li', null, h('b', null, 'Paid first'), ': best quality, costs money.'), h('li', null, h('b', null, 'Free only / Paid only'), '.')),
        h('p', null, h('b', null, 'Gemini tips: '), 'leave Model empty (the app asks Google which models your key can use). Free limits are per Google project, not per key, so a second Gemini key only helps if it comes from a different project. When the daily limit is used up the app switches to your next key (for example Groq) instead of waiting.')),
      sec('\uD83D\uDCC8 Trend icons',
        h('p', null, 'Every keyword has a small icon: ', h('b', null, '\u2197 Hot'), ', ', h('b', null, '\u2197 Rising'), ', ', h('b', null, '\u2192 Stable'), ', ', h('b', null, '\u2198 Falling'), ' or ', h('b', null, '\u00B7 Small'), '. It compares how many NEW GitHub projects mention the skill in the last 3 months against the months before, as a share of all new projects, so GitHub\u2019s own growth does not fool you.'),
        h('p', null, 'If SkillScope is installed, its saved numbers are used instantly. Otherwise the app asks GitHub live (10 searches a minute without a token; add a free token in AI keys to go faster).')),
      sec('\uD83D\uDD04 Computer and phone',
        h('p', null, 'The computer keeps the main copy. Turn on ', h('b', null, 'Phone sync'), ' in its settings and type the address and code into the phone. Use the same Wi-Fi with the computer app open. The phone keeps the last 30 days; the computer keeps everything until you delete it.')),
      sec('\uD83D\uDD12 Privacy',
        h('p', null, 'Keys are encrypted by Windows and never shown again. Only the job text you analyse is sent to the AI provider you chose. Everything else stays on this computer, and on your own phone if you turn on sync.'),
        h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => call('openDataFolder') }, 'Open data folder'))),
      sec('\u2753 Troubleshooting',
        h('ul', { class: 'tight' },
          h('li', null, h('b', null, '"Key is not valid"'), ' \u2013 copy it again from Google AI Studio; spaces and quotes are removed automatically.'),
          h('li', null, h('b', null, '"Free limit used up"'), ' \u2013 wait until the time shown, or add a Groq/OpenRouter key.'),
          h('li', null, h('b', null, '"Model busy"'), ' \u2013 the app retries and switches model by itself.'),
          h('li', null, h('b', null, 'Trend shows "No data"'), ' \u2013 GitHub rate limit; wait a minute or add a GitHub token.'))));
  }

  window.UJD.pages = { history, learn, guide };
})();
