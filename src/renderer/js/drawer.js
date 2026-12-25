'use strict';
// The side panel that opens when you click a trend icon: GitHub trend, best projects to learn from,
// and an in-app project viewer (README, files, plain-language explanation).
(function () {
  const { h, call, toast, copy, ext, extLink, markdown, codeBlock, fmtNum, ago, TONE, trendBadge, fillBadge } = window.UJD;
  const root = () => document.getElementById('drawer');
  const back = () => document.getElementById('drawerBack');

  const S = { kw: null, tab: 'overview', data: {}, repo: null, trendOf: () => null, token: 0 };

  function open() { root().classList.add('open'); back().classList.add('open'); root().setAttribute('aria-hidden', 'false'); }
  function close() { root().classList.remove('open'); back().classList.remove('open'); root().setAttribute('aria-hidden', 'true'); call('trendDetailCancel').catch(() => {}); S.kw = null; S.repo = null; }
  back().addEventListener('click', close);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && root().classList.contains('open')) close(); });

  function openTrend(kw, trendOf) {
    S.kw = kw; S.tab = 'overview'; S.data = {}; S.repo = null; S.trendOf = trendOf || (() => null);
    render(); open();
    call('trendDetail', { id: kw.id, name: kw.name, query: kw.query || kw.name }).catch((e) => toast(e.message, 'err'));
  }

  window.api.on('detail:update', ({ id, part, data }) => {
    if (!S.kw || S.kw.id !== id) return;
    S.data[part] = data;
    if (!S.repo) renderBody();
  });
  window.api.on('github:wait', ({ seconds }) => { const el = document.getElementById('ghwait'); if (el) el.textContent = seconds > 1 ? `(GitHub allows 10 searches a minute without a token — waiting ${seconds}s)` : ''; });

  /* ---------------------------------------------------------------- frame */
  function render() {
    const el = root(); el.textContent = '';
    const kw = S.kw;
    const t = currentTrend();
    const badge = h('button', { class: 'trend', type: 'button' }); fillBadge(badge, t);
    el.append(
      h('div', { class: 'dr-head' }, h('div', { class: 'grow' }, h('h2', null, kw.name), h('div', { class: 'muted small' }, kw.category || 'Skill')), badge, h('button', { class: 'xbtn', onclick: close, title: 'Close (Esc)' }, '\u00D7')),
      h('div', { id: 'drBody', class: 'dr-body' }));
    renderBody();
  }

  function currentTrend() {
    const ss = S.data.skillscope && S.data.skillscope.trend;
    if (ss) return { verdict: ss.verdict, changePct: ss.changePct, source: 'skillscope', spark: ss.monthly.slice(-6).map((m) => m.share) };
    return S.trendOf(S.kw.id);
  }

  function renderBody() {
    const body = document.getElementById('drBody');
    if (!body || S.repo) return;
    const keepScroll = body.scrollTop;
    body.textContent = '';
    const tabs = [['overview', 'Overview'], ['top', 'Top projects'], ['hot', 'New & hot'], ['learn', 'Learn from']];
    body.append(h('div', { class: 'tabs', style: { top: '-16px', paddingTop: '16px' } }, tabs.map(([k, l]) => h('button', { class: 'tab' + (S.tab === k ? ' active' : ''), onclick: () => { S.tab = k; renderBody(); } }, l))));
    if (S.tab === 'overview') body.append(overview());
    else body.append(repoList(S.tab));
    body.scrollTop = keepScroll;
  }

  /* ---------------------------------------------------------------- overview */
  const ADVICE = {
    hot: 'Booming. A lot more new projects than before, so client demand is probably growing fast. A strong skill to learn now.',
    rising: 'Growing steadily. Good time to learn it: more people are building with it every month.',
    stable: 'Steady. Not exploding, not fading: a safe, reliable skill that keeps being used.',
    falling: 'Fewer new projects than before. It is still used in existing systems, so jobs exist, but do not put all your learning time here.',
    niche: 'Few projects, so the skill is new or very specialised. Check the Learn tab before you invest time.',
    unknown: 'Not enough data yet.',
  };

  function overview() {
    const wrap = h('div');
    const ss = S.data.skillscope && S.data.skillscope.trend;
    const link = S.data.skillscope && S.data.skillscope.link;
    const t = currentTrend();
    if (!S.data.skillscope && !t) { wrap.append(h('p', { class: 'muted' }, h('span', { class: 'spinner' }), ' Loading trend…')); return wrap; }
    const verdict = t ? t.verdict : 'unknown';
    const [arrow, label, tone] = TONE[verdict] || TONE.unknown;
    const pct = t && verdict !== 'niche' && verdict !== 'unknown' ? `${t.changePct > 0 ? '+' : ''}${t.changePct}%` : '';
    wrap.append(h('div', { class: 'bigverdict ' + tone },
      h('div', { class: 'v' }, arrow + ' ' + label), h('div', { class: 'grow' },
        pct ? h('div', null, h('b', null, pct), ' new GitHub projects as a share of all new projects, last 3 months vs the months before') : null,
        h('div', { class: 'muted small' }, ADVICE[verdict]))));

    // 12-month chart
    const mon = S.data.monthly;
    let bars = null; let unit = ''; let src = '';
    if (ss) { bars = ss.monthly.slice(-12).map((m) => ({ label: m.label, count: m.count, share: m.share })); unit = 'per million new GitHub projects'; src = `Numbers from SkillScope (${link && link.source ? link.source : 'your data'}${ss.updated ? ', updated ' + String(ss.updated).slice(0, 10) : ''}) \u2014 the same as your Skill Radar for "${ss.ssName}".`; }
    else if (mon && mon.months) { bars = mon.months.map((m) => ({ label: m.label, count: m.count, share: m.share, partial: m.partial })); unit = 'per 10,000 new GitHub projects'; src = 'Live GitHub search: new projects per month that mention this skill.'; }
    wrap.append(h('h3', null, 'Last 12 months'));
    if (bars) {
      const max = Math.max(...bars.map((b) => b.share || 0), 1);
      wrap.append(h('div', { class: 'bars' }, bars.map((b) => h('div', { class: 'bar' + (b.partial ? ' partial' : '') + (b.share == null ? ' empty' : ''), title: `${b.label}: ${b.count == null ? '—' : fmtNum(b.count)} new projects (${b.share == null ? '—' : b.share} ${unit})${b.partial ? ' \u2014 month not finished' : ''}` },
        h('i', { style: { height: Math.max(3, ((b.share || 0) / max) * 100) + '%' } }), h('span', null, b.label.slice(5))))));
      if (!ss && mon && mon.partial) wrap.append(h('div', { class: 'muted small' }, h('span', { class: 'spinner' }), ' Loading months\u2026 ', h('span', { id: 'ghwait' })));
      wrap.append(h('div', { class: 'muted small', style: { marginTop: '6px' } }, src, ' Bars show share, so GitHub\u2019s own growth does not fool you.'));
    } else if (mon && mon.error) {
      wrap.append(h('div', { class: 'notice warn' }, h('b', { class: 't' }, 'Could not load the 12-month chart'), mon.error));
    } else {
      wrap.append(h('div', { class: 'muted' }, h('span', { class: 'spinner' }), ' Loading months from GitHub (about a minute the first time, then saved)\u2026 ', h('span', { id: 'ghwait' })));
    }

    // extra SkillScope signals
    if (ss) {
      const items = [];
      if (ss.hiring) items.push(['Job market (Hacker News hiring)', `${ss.hiring.direction}${ss.hiring.change3 != null ? ' (' + (ss.hiring.change3 > 0 ? '+' : '') + ss.hiring.change3 + '% in 3 months)' : ''}`]);
      if (ss.upwork) items.push(['Your Upwork capture', `${ss.upwork.latest} jobs on ${ss.upwork.date} (${ss.upwork.captures} capture${ss.upwork.captures === 1 ? '' : 's'})`]);
      if (ss.spikes && ss.spikes.length) items.push(['Note', `Unusual spike in ${ss.spikes.join(', ')} (probably bot or spam repositories) \u2014 it was dampened.`]);
      if (items.length) wrap.append(h('h3', null, 'More signals from SkillScope'), h('dl', { class: 'kv' }, items.map(([k, v]) => [h('dt', null, k), h('dd', null, v)])));
    }

    // actions
    const q = encodeURIComponent(S.kw.query || S.kw.name);
    wrap.append(h('h3', null, 'Go deeper'), h('div', { class: 'row' },
      h('button', { class: 'btn', onclick: () => call('skillscopeOpen').then((r) => { if (!r.ok) toast(r.message, 'warn', 6000); else toast('Opening SkillScope\u2026', 'ok'); }).catch((e) => toast(e.message, 'err')) }, '\uD83D\uDCC8 Open SkillScope'),
      h('button', { class: 'btn', onclick: () => ext(`https://github.com/search?q=${q}&type=repositories&s=stars&o=desc`) }, 'GitHub search \u2197'),
      h('button', { class: 'btn', onclick: () => ext(`https://www.upwork.com/nx/search/jobs/?q=${encodeURIComponent(S.kw.name)}&sort=recency`) }, 'Upwork jobs \u2197'),
      h('button', { class: 'btn', onclick: () => ext(`https://www.youtube.com/results?search_query=${encodeURIComponent(S.kw.name + ' tutorial for beginners')}`) }, 'YouTube tutorials \u2197')));
    if (link && !link.installed) wrap.append(h('p', { class: 'muted small', style: { marginTop: '8px' } }, 'SkillScope was not found on this computer, so numbers come from the history bundled with this app or live GitHub.'));
    return wrap;
  }

  /* ---------------------------------------------------------------- repo lists */
  const TITLES = { top: 'Most-starred projects of all time', hot: 'New projects (last 90 days) gaining stars fast', learn: 'Tutorials, courses, examples and awesome-lists' };

  function repoList(kind) {
    const wrap = h('div');
    const d = S.data[kind];
    wrap.append(h('p', { class: 'muted small' }, TITLES[kind], d && d.total != null ? ` \u2014 ${fmtNum(d.total)} matches on GitHub` : ''));
    if (!d) { wrap.append(h('div', { class: 'muted' }, h('span', { class: 'spinner' }), ' Searching GitHub\u2026 ', h('span', { id: 'ghwait' }))); return wrap; }
    if (d.error) { wrap.append(h('div', { class: 'notice warn' }, h('b', { class: 't' }, 'GitHub did not answer'), d.error)); return wrap; }
    if (!d.items.length) { wrap.append(h('div', { class: 'muted' }, 'No projects found for this search.')); return wrap; }
    for (const r of d.items) wrap.append(repoRow(r));
    return wrap;
  }

  function repoRow(r) {
    return h('button', { class: 'repo', onclick: () => openRepo(r) },
      h('div', { class: 'nm' }, r.full_name), h('div', { class: 'ds' }, r.description || 'No description'),
      h('div', { class: 'st' }, h('span', null, '\u2605 ' + fmtNum(r.stars)), r.language ? h('span', null, '\u25CF ' + r.language) : null, h('span', null, 'updated ' + ago(r.updated)), r.license ? h('span', null, r.license) : null));
  }

  /* ---------------------------------------------------------------- project viewer */
  async function openRepo(r) {
    const my = ++S.token;
    S.repo = { r, info: null, tab: 'readme', file: null, explain: null };
    drawRepo();
    try {
      const info = await call('repoOpen', { fullName: r.full_name });
      if (my !== S.token) return;
      S.repo.info = info; S.repo.r = { ...r, ...info.repo };
    } catch (e) { S.repo.error = e.message; }
    drawRepo();
  }

  function drawRepo() {
    const body = document.getElementById('drBody'); if (!body) return;
    const R = S.repo; if (!R) return;
    body.textContent = '';
    const r = R.r;
    body.append(
      h('div', { class: 'row', style: { marginBottom: '10px' } }, h('button', { class: 'btn', onclick: () => { S.repo = null; S.token++; renderBody(); } }, '\u2190 Back'), h('div', { class: 'spacer' }), h('button', { class: 'btn', onclick: () => ext(r.url || `https://github.com/${r.full_name}`) }, 'Open on GitHub \u2197')),
      h('h2', { style: { fontSize: '18px' } }, r.full_name),
      h('p', { class: 'muted' }, r.description || ''),
      h('div', { class: 'chips', style: { marginBottom: '12px' } }, h('span', { class: 'chip' }, '\u2605 ' + fmtNum(r.stars || 0)), r.language ? h('span', { class: 'chip' }, r.language) : null, r.license ? h('span', { class: 'chip' }, r.license) : null, r.updated ? h('span', { class: 'chip' }, 'updated ' + ago(r.updated)) : null));
    if (R.error) { body.append(h('div', { class: 'notice err' }, h('b', { class: 't' }, 'Could not open this project'), R.error)); return; }
    if (!R.info) { body.append(h('div', { class: 'muted' }, h('span', { class: 'spinner' }), ' Loading the project\u2026')); return; }

    // plain-language explanation
    const ex = h('div', { id: 'exBox' });
    body.append(ex); drawExplain(ex);

    body.append(h('div', { class: 'tabs', style: { top: '-16px', paddingTop: '16px' } }, [['readme', 'README'], ['files', `Files (${R.info.files.filter((f) => f.label !== 'Skip').length})`]].map(([k, l]) => h('button', { class: 'tab' + (R.tab === k ? ' active' : ''), onclick: () => { R.tab = k; R.file = null; drawRepo(); } }, l))));
    if (R.tab === 'readme') body.append(R.info.readme ? markdown(R.info.readme) : h('p', { class: 'muted' }, 'This project has no README.'));
    else body.append(filesView());
  }

  function drawExplain(box) {
    const R = S.repo; box.textContent = '';
    if (!R.explain) {
      box.append(h('div', { class: 'card', style: { marginBottom: '14px' } }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('b', null, 'New to this project?'), h('div', { class: 'muted small' }, 'Get a plain-language explanation: what it is for, how it works, and which files to read first.')), h('button', { class: 'btn primary', id: 'exBtn', onclick: async (e) => {
        const b = e.currentTarget; b.disabled = true; b.textContent = 'Asking AI\u2026';
        try { const res = await call('repoExplain', { fullName: R.r.full_name }); R.explain = res.explanation; drawExplain(box); } catch (err) { b.disabled = false; b.textContent = 'Explain simply (AI)'; toast(err.message, 'err', 7000); }
      } }, 'Explain simply (AI)'))));
      return;
    }
    const x = R.explain;
    box.append(h('div', { class: 'card', style: { marginBottom: '14px' } },
      h('h2', null, 'In plain words ', h('span', { class: 'pill acc' }, x.level)),
      h('p', null, x.purpose), x.who_for ? h('p', { class: 'muted' }, 'Good for: ' + x.who_for) : null,
      x.how_it_works.length ? [h('h3', null, 'How it works'), h('ol', { class: 'tight' }, x.how_it_works.map((s) => h('li', null, s)))] : null,
      x.read_in_order.length ? [h('h3', null, 'Read these files in this order'), h('ol', { class: 'tight' }, x.read_in_order.map((f) => h('li', null, h('a', { href: '#', class: 'ext', onclick: (e) => { e.preventDefault(); R.tab = 'files'; openFile(f.file); } }, f.file), ' \u2014 ' + f.why)))] : null,
      x.skills_you_learn.length ? [h('h3', null, 'Skills you will learn'), h('div', { class: 'chips' }, x.skills_you_learn.map((s) => h('span', { class: 'chip' }, s)))] : null,
      x.try_first ? [h('h3', null, 'Try first'), h('p', null, x.try_first)] : null));
  }

  function filesView() {
    const R = S.repo;
    const wrap = h('div');
    if (R.file) {
      wrap.append(h('div', { class: 'row', style: { marginBottom: '8px' } }, h('button', { class: 'btn', onclick: () => { R.file = null; drawRepo(); } }, '\u2190 All files'), h('b', { style: { fontFamily: 'Consolas, monospace', fontSize: '12.5px' } }, R.file.path)));
      if (R.file.loading) wrap.append(h('div', { class: 'muted' }, h('span', { class: 'spinner' }), ' Loading file\u2026'));
      else if (R.file.error) wrap.append(h('div', { class: 'notice err' }, R.file.error));
      else wrap.append(codeBlock(R.file.text, R.file.path.split('.').pop()));
      return wrap;
    }
    const files = R.info.files.filter((f) => R.showAll || f.label !== 'Skip');
    wrap.append(h('div', { class: 'row', style: { marginBottom: '8px' } }, h('span', { class: 'muted small grow' }, 'Sorted so the best files to read come first.'), h('button', { class: 'mini', onclick: () => { R.showAll = !R.showAll; drawRepo(); } }, R.showAll ? 'Hide skipped files' : 'Show skipped files')));
    wrap.append(h('div', { class: 'files' }, files.map((f) => h('button', { class: 'file', onclick: () => openFile(f.path) }, f.path, h('span', { class: 'lb' }, f.label)))));
    return wrap;
  }

  async function openFile(path) {
    const R = S.repo; if (!R) return;
    R.tab = 'files'; R.file = { path, loading: true }; drawRepo();
    try { const f = await call('repoFile', { fullName: R.r.full_name, path }); if (R.file && R.file.path === path) R.file = { path, text: f.text }; } catch (e) { R.file = { path, error: e.message }; }
    drawRepo();
  }

  window.UJD.drawer = { openTrend, openRepo: (r) => { S.kw = S.kw || { id: 'x', name: r.full_name }; open(); openRepo(r); }, close };
})();
