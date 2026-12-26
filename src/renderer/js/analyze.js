'use strict';
// The main screen: paste a job post, press Analyze, read the lessons.
(function () {
  const { h, call, toast, copy, ext, trendBadge, fillBadge, codeBlock, empty } = window.UJD;

  const EXAMPLE = `Looking for an experienced developer to build a custom WordPress theme for our marketing agency website (based on our Figma design).

We also want an AI automation built with n8n: when a new lead fills in the contact form, the workflow should use an LLM to summarise and score the lead, save it in Airtable and send us a Slack message.

Phase 2: a support chatbot for the site that answers questions from our PDF documents using RAG (vector database such as Pinecone or Supabase). Experience with REST APIs and webhooks is required.

Budget: $600 fixed price. Deadline: 3 weeks. Please share similar work you have done.`;

  const STAGES = [['proposals', 'Write proposals'], ['keywords', 'Find keywords'], ['brief', 'Explain job & plan'], ['lessons', 'Teach me each one'], ['ai', 'How AI helps']];
  const A = { analysis: null, running: false, msg: '', tab: 'proposals', open: new Set(), trends: {}, sig: '', text: '', language: 'Simple English', learn: {}, mounted: false, raf: 0, hasKeys: true, ghwait: '' };

  /* ---------------------------------------------------------------- events */
  window.api.on('analyze:update', ({ analysis, message }) => {
    announce(analysis, message);
    A.analysis = analysis; if (message && message !== A.msg) { A.msg = message; A.since = Date.now(); } A.running = true;
    if (A.editing != null) return; // do not redraw while the user is typing in a proposal
    scheduleRender(); requestTrends();
  });
  window.api.on('analyze:done', ({ analysis, cached }) => {
    announce(analysis);
    A.analysis = analysis; A.running = false; A.msg = ''; requestTrends(); scheduleRender();
    const errs = Object.keys(analysis.errors || {});
    if (cached) toast('Loaded from your history (no AI used).', 'ok');
    else if (!errs.length) toast('Analysis complete.', 'ok');
    else toast('Finished with problems \u2014 see the red notes. You can retry them.', 'warn', 6000);
  });
  window.api.on('analyze:error', ({ message }) => { A.running = false; A.msg = ''; toast(message, 'err', 8000); scheduleRender(); });
  window.api.on('analyze:cancelled', () => { A.running = false; A.msg = ''; toast('Stopped. What was finished is saved in History.', 'warn'); scheduleRender(); });
  window.api.on('trend:update', (t) => {
    if (!t || !t.id) return;
    A.trends[t.id] = t;
    if (A.ghwait) { A.ghwait = ''; const el = document.getElementById('ghnote'); if (el) el.textContent = ''; }
    document.querySelectorAll(`button.trend[data-trend="${CSS.escape(t.id)}"]`).forEach((b) => fillBadge(b, t));
    if (UJD.onTrend) UJD.onTrend(t);
  });
  window.api.on('github:wait', ({ seconds }) => { A.ghwait = seconds > 1 ? `GitHub trend lookups are paced (10 searches a minute without a token). Waiting ${seconds}s\u2026` : ''; const el = document.getElementById('ghnote'); if (el) el.textContent = A.ghwait; });

  /* Tell the user at once when something is ready, slow or broken, whichever tab is open. */
  let told = new Set();
  function announce(a, message) {
    const once = (key, text, kind, ms) => { if (!told.has(key)) { told.add(key); toast(text, kind, ms); } };
    if (message && /did not answer|Trying the next|answered instead|per-minute limit|is busy/.test(message)) once(a.id + message, message, 'warn', 6000);
    if (!A.running) return; // an opened or cached job needs no messages
    if (a.stages.proposals === 'done') once(a.id + ':ready', 'Your proposals are ready. The lessons are still being written.', 'ok', 5000);
    for (const [k, label] of STAGES) {
      if (a.stages[k] === 'error') once(a.id + ':' + k, `${label} failed: ${(a.errors[k] || {}).message || 'unknown problem'}`, 'err', 9000);
    }
  }
  const working = () => `${A.msg || 'Working\u2026'}${A.since && Date.now() - A.since >= 3000 ? ` (${Math.round((Date.now() - A.since) / 1000)}s)` : ''}`;
  setInterval(() => { if (A.running) document.querySelectorAll('.livemsg').forEach((el) => { el.textContent = working(); }); }, 1000);

  function scheduleRender() { if (A.raf) return; A.raf = requestAnimationFrame(() => { A.raf = 0; renderResults(); updateButtons(); }); }

  function requestTrends() {
    const a = A.analysis; if (!a || !a.keywords.length) return;
    const sig = a.keywords.map((k) => k.id + ':' + (k.query || '')).join('|');
    if (sig === A.sig) return;
    A.sig = sig;
    call('trendQuick', { keywords: a.keywords.map((k) => ({ id: k.id, name: k.name, query: k.query })) }).catch(() => {});
  }

  const openTrend = (kw) => UJD.drawer.openTrend(kw, (id) => A.trends[id]);

  /* ---------------------------------------------------------------- mount */
  function mount(view) {
    view.textContent = '';
    const lang = h('select', { id: 'lang', onchange: (e) => { A.language = e.target.value; } }, ['Simple English', 'English', 'Roman Urdu', 'Urdu'].map((l) => h('option', { value: l, selected: l === A.language }, l)));
    const ta = h('textarea', { id: 'jobText', placeholder: 'Paste the whole Upwork job post here (title, description, skills, budget)\u2026', oninput: (e) => { A.text = e.target.value; counter(); } });
    ta.value = A.text;
    const left = h('div', { class: 'paste' }, h('div', { class: 'card' },
      h('h2', null, '\uD83D\uDCCB Job post'),
      ta,
      h('div', { class: 'row', style: { marginTop: '6px' } }, h('span', { class: 'count grow', id: 'count' }), h('button', { class: 'mini', onclick: () => { A.text = EXAMPLE; ta.value = EXAMPLE; counter(); } }, 'Try an example'), h('button', { class: 'mini', onclick: () => { A.text = ''; ta.value = ''; counter(); } }, 'Clear')),
      h('label', { class: 'f' }, 'Explain in'), lang,
      h('label', { class: 'f' }, 'AI to use'),
      h('select', { id: 'aiKey', onchange: async (e) => { try { await call('settingsSet', { preferredKey: e.target.value }); } catch (err) { toast(err.message, 'err'); } } }, h('option', { value: '' }, 'Auto \u2014 the app picks the best')),
      h('div', { class: 'muted small', id: 'aiKeyNote', style: { marginTop: '4px' } }),
      h('div', { class: 'row', style: { marginTop: '14px' } },
        h('button', { class: 'btn primary big grow', id: 'goBtn', onclick: () => start(false) }, '\uD83D\uDD0D Analyze'),
        h('button', { class: 'btn big danger', id: 'stopBtn', style: { display: 'none' }, onclick: () => call('analyzeCancel') }, '\u25A0 Stop')),
      h('div', { class: 'muted small', id: 'keyhint', style: { marginTop: '10px' } })));
    const right = h('div', { id: 'results' });
    view.append(h('div', { class: 'page-head' }, h('h1', null, 'Analyze a job'), h('span', { class: 'sub' }, 'Paste a post \u2192 learn every tool and term \u2192 know what to do')), h('div', { class: 'analyze' }, left, right));
    A.mounted = true;
    counter(); renderResults(); updateButtons(); keyHint();
    call('learnList').then((l) => { A.learn = Object.fromEntries(l.map((x) => [x.id, x.status])); renderResults(); }).catch(() => {});
  }

  function counter() { const c = document.getElementById('count'); if (c) { const n = A.text.trim().length; c.textContent = n ? `${n.toLocaleString()} characters` : 'Nothing pasted yet'; } }
  async function keyHint() {
    try { const k = await call('keysList'); A.hasKeys = k.keys.length > 0; await fillKeys(k.keys); } catch (_) { /* ignore */ }
    const el = document.getElementById('keyhint'); if (!el) return;
    el.textContent = '';
    if (!A.hasKeys) el.append(h('div', { class: 'notice warn' }, h('b', { class: 't' }, 'No AI key yet'), 'You will see the detected keywords and trends, but lessons need an AI key. ', h('a', { href: '#', class: 'ext', onclick: (e) => { e.preventDefault(); UJD.nav('settings'); } }, 'Add a free Gemini key (2 minutes)')));
    else el.textContent = 'Tip: the same job is never analysed twice \u2014 it is loaded from History for free.';
  }
  /** Only keys that are saved, switched on and passed their test can be picked. */
  async function fillKeys(keys) {
    const sel = document.getElementById('aiKey'); if (!sel) return;
    const { settings, providers } = await call('settingsGet');
    const names = Object.fromEntries(providers.map((p) => [p.id, p.label]));
    const tested = keys.filter((k) => k.enabled && k.lastTest && k.lastTest.ok);
    while (sel.options.length > 1) sel.remove(1);
    for (const k of tested) sel.append(h('option', { value: k.id }, `${k.label ? k.label + ' \u00B7 ' : ''}${names[k.provider] || k.provider} \u00B7 ${k.masked.slice(-4)}`));
    sel.value = tested.some((k) => k.id === settings.preferredKey) ? settings.preferredKey : '';
    // a key that is gone or no longer tested must not stay in charge unseen
    if (settings.preferredKey && !sel.value) await call('settingsSet', { preferredKey: '' });
    const hidden = keys.length - tested.length;
    document.getElementById('aiKeyNote').textContent = hidden ? `${hidden} key${hidden > 1 ? 's are' : ' is'} not listed: press Test in AI keys first (and keep it switched on).` : '';
  }

  function updateButtons() {
    const go = document.getElementById('goBtn'); const stop = document.getElementById('stopBtn'); if (!go) return;
    go.disabled = A.running; go.textContent = A.running ? 'Working\u2026' : '\uD83D\uDD0D Analyze';
    stop.style.display = A.running ? '' : 'none';
  }

  async function start(force) {
    const text = (document.getElementById('jobText') || {}).value || A.text;
    if (text.trim().length < 30) { toast('Paste the full job description first.', 'warn'); return; }
    A.text = text; A.running = true; A.analysis = null; A.editing = null; A.sig = ''; A.msg = 'Starting\u2026'; A.open = new Set(); A.tab = 'proposals'; A.since = Date.now(); told = new Set();
    updateButtons(); renderResults();
    try {
      const r = await call('analyzeStart', { text, language: A.language, force: !!force });
      if (r.cached) A.running = false;
    } catch (e) { A.running = false; toast(e.message, 'err', 7000); renderResults(); updateButtons(); }
  }

  function openAnalysis(a) {
    A.editing = null; A.analysis = a; A.text = a.jobText; A.language = a.language; A.running = false; A.sig = ''; A.open = new Set(); A.tab = 'proposals';
    UJD.nav('analyze'); requestTrends();
  }

  /* ---------------------------------------------------------------- results */
  function renderResults() {
    const box = document.getElementById('results'); if (!box) return;
    const a = A.analysis;
    const scroll = document.getElementById('view').scrollTop;
    box.textContent = '';
    if (!a) {
      if (A.running) { box.append(h('div', { class: 'card' }, h('span', { class: 'spinner' }), ' ', h('span', { class: 'livemsg' }, working()))); return; }
      box.append(h('div', { class: 'card' }, h('h2', null, 'How it works'), h('div', { class: 'steps' },
        step(1, 'Paste', 'Copy a job from Upwork and paste it on the left.'),
        step(2, 'Analyze', 'The app finds every tool, language and term in the post.'),
        step(3, 'Learn', 'Each keyword gets a simple lesson, an analogy and a tiny example. Click the small trend icon to see how hot it is on GitHub and open the best projects to learn from.'),
        step(4, 'Deliver', 'You also get what the client really wants, a step-by-step plan, and how Gemini (or another AI) can help you finish it.'))));
      return;
    }

    // header
    box.append(h('div', { class: 'row', style: { marginBottom: '12px' } },
      h('div', { class: 'grow' }, h('h2', { style: { fontSize: '18px' } }, a.title || 'Job analysis'), h('div', { class: 'muted small' }, (a.jobType ? a.jobType + ' \u00B7 ' : '') + (a.models && a.models.length ? 'Answered by ' + a.models.join(', ') : 'Offline scan'))),
      !A.running ? h('button', { class: 'btn', onclick: async () => { try { const r = await call('historyExport', a.id); if (r.ok) toast('Saved: ' + r.path, 'ok', 6000); } catch (e) { toast(e.message, 'err'); } } }, '\u2B07 Study sheet (.md)') : null,
      !A.running ? h('button', { class: 'btn ghost', title: 'Ask the AI again from scratch', onclick: () => start(true) }, '\u21BB Re-analyze') : null));

    // progress
    const st = a.stages || {};
    box.append(h('div', { class: 'progress' }, STAGES.map(([k, l], i) => h('div', { class: 'pstep ' + (st[k] || 'pending') }, h('span', { class: 'si' }, st[k] === 'done' ? '\u2713' : st[k] === 'error' ? '!' : i + 1), l))));
    if (A.running) box.append(h('div', { class: 'statusline' }, h('span', { class: 'spinner' }), ' ', h('span', { class: 'livemsg' }, working())));
    box.append(h('div', { class: 'muted small', id: 'ghnote', style: { marginBottom: '6px' } }, A.ghwait));

    // tabs
    const tabs = [['proposals', 'Proposals'], ['keywords', `Keywords (${a.keywords.length})`], ['job', 'The job'], ['plan', 'How to complete'], ['ai', 'How AI helps']];
    box.append(h('div', { class: 'tabs' }, tabs.map(([k, l]) => h('button', { class: 'tab' + (A.tab === k ? ' active' : ''), onclick: () => { A.tab = k; A.editing = null; renderResults(); } }, l))));
    if (A.tab === 'keywords') box.append(keywordsTab(a));
    else if (A.tab === 'proposals') box.append(proposalsTab(a));
    else if (A.tab === 'job') box.append(stageGate(a, 'brief', () => jobTab(a)));
    else if (A.tab === 'plan') box.append(stageGate(a, 'brief', () => planTab(a)));
    else box.append(stageGate(a, 'ai', () => aiTab(a)));
    document.getElementById('view').scrollTop = scroll;
  }

  const step = (n, t, d) => h('div', { class: 'step' }, h('div', { class: 'n' }, n), h('div', null, h('b', null, t), h('div', { class: 'muted' }, d)));

  /** Show skeleton while a stage is pending/running, error banner (with Retry) when it failed, else the content. */
  function stageGate(a, stage, render) {
    const s = a.stages[stage];
    if (s === 'done') return render();
    if (s === 'error') return errorBox(a, stage);
    return h('div', { class: 'card' }, h('div', { class: 'skeleton', style: { width: '60%' } }), h('div', { class: 'skeleton' }), h('div', { class: 'skeleton', style: { width: '80%' } }), h('div', { class: 'muted small' }, A.running ? 'Writing this part\u2026' : 'Not generated yet.'));
  }

  function errorBox(a, stage) {
    const e = (a.errors && a.errors[stage]) || { message: 'Something went wrong.' };
    const fix = e.code === 'no_keys' || e.code === 'quota';
    return h('div', { class: 'notice err' },
      h('b', { class: 't' }, e.code === 'quota' ? 'Free AI limit used up' : e.code === 'no_keys' ? 'No AI key' : 'This part did not finish'), e.message,
      e.problems && e.problems.length ? h('ul', { class: 'tight small muted' }, e.problems.slice(0, 6).map((p) => h('li', null, p))) : null,
      h('div', { class: 'row', style: { marginTop: '8px' } },
        fix ? h('button', { class: 'btn primary', onclick: () => UJD.nav('settings') }, 'Open AI keys') : null,
        !A.running ? h('button', { class: 'btn', onclick: retry }, '\u21BB Retry') : null));
  }

  async function retry() {
    A.running = true; A.msg = 'Retrying\u2026'; A.since = Date.now(); told = new Set(); updateButtons(); scheduleRender();
    try { await call('analyzeRetry', { id: A.analysis.id }); } catch (e) { A.running = false; toast(e.message, 'err', 6000); scheduleRender(); updateButtons(); }
  }

  /* ---------------------------------------------------------------- keywords */
  function keywordsTab(a) {
    const wrap = h('div');
    const open = A.open;
    wrap.append(h('div', { class: 'row', style: { marginBottom: '10px' } },
      h('span', { class: 'muted small grow' }, 'Click a keyword to read its lesson. Click the small trend icon to see its GitHub trend and the best projects to learn from.'),
      h('button', { class: 'mini', onclick: () => { a.keywords.forEach((k) => open.add(k.id)); renderResults(); } }, 'Expand all'),
      h('button', { class: 'mini', onclick: () => { open.clear(); renderResults(); } }, 'Collapse all')));
    if (a.stages.keywords === 'error') wrap.append(errorBox(a, 'keywords'));
    if (a.stages.lessons === 'error') wrap.append(errorBox(a, 'lessons'));
    const grid = h('div', { class: 'kw-grid' });
    for (const k of a.keywords) grid.append(kwCard(a, k));
    if (!a.keywords.length) grid.append(h('div', { class: 'card muted' }, h('span', { class: 'spinner' }), ' Looking for keywords\u2026'));
    wrap.append(grid);
    return wrap;
  }

  function kwCard(a, k) {
    const L = k.lesson;
    const isOpen = A.open.has(k.id);
    const status = A.learn[k.id] || 'new';
    const head = h('div', { class: 'kw-head', onclick: () => { if (String(window.getSelection())) return; if (isOpen) A.open.delete(k.id); else A.open.add(k.id); renderResults(); } },
      h('span', { class: 'kw-chev' }, '\u25B6'),
      h('div', { class: 'kw-title' }, h('div', { class: 'kw-name' }, k.name, ' ', h('span', { class: 'pill' }, k.category || 'Other'), L && !L.offline ? h('span', { class: 'pill ' + (L.difficulty === 'advanced' ? 'err' : L.difficulty === 'intermediate' ? 'warn' : 'ok'), style: { marginLeft: '6px' } }, L.difficulty) : null, status !== 'new' ? h('span', { class: 'pill acc', style: { marginLeft: '6px' } }, status === 'learned' ? '\u2713 learned' : '\uD83D\uDCD6 learning') : null), h('div', { class: 'kw-why' }, k.why || (L && L.what_is_it ? L.what_is_it.slice(0, 110) + (L.what_is_it.length > 110 ? '\u2026' : '') : ''))),
      trendBadge(k, A.trends[k.id], openTrend));
    const card = h('div', { class: 'kw' + (isOpen ? ' open' : '') }, head);
    if (!isOpen) return card;
    const body = h('div', { class: 'kw-body' });
    if (!L) {
      body.append(k.lessonError ? h('div', { class: 'notice warn' }, k.lessonError) : [h('div', { class: 'skeleton', style: { width: '70%' } }), h('div', { class: 'skeleton' }), h('div', { class: 'skeleton', style: { width: '85%' } })]);
    } else {
      body.append(h('h4', null, 'What is it?'), h('p', null, L.what_is_it));
      if (L.offline) body.append(h('div', { class: 'notice' }, 'This is only a one-line meaning. The full lesson (analogy, steps, tiny example) needs an AI key.', ' ', h('a', { href: '#', class: 'ext', onclick: (e) => { e.preventDefault(); UJD.nav('settings'); } }, 'Add a key')));
      if (L.analogy) body.append(h('div', { class: 'analogy' }, '\uD83D\uDCA1 ', L.analogy));
      if (L.role_in_job) body.append(h('h4', null, 'Its role in this job'), h('p', null, L.role_in_job));
      if (L.how_to_build && L.how_to_build.length) body.append(h('h4', null, 'How to build / use it'), h('ol', { class: 'tight' }, L.how_to_build.map((s) => h('li', null, s))));
      if (L.tiny_example && (L.tiny_example.code || L.tiny_example.explanation)) {
        body.append(h('h4', null, 'Tiny example' + (L.tiny_example.title ? ' \u2014 ' + L.tiny_example.title : '')));
        if (L.tiny_example.code) body.append(codeBlock(L.tiny_example.code, L.tiny_example.language));
        if (L.tiny_example.explanation) body.append(h('p', { class: 'muted' }, L.tiny_example.explanation));
      }
      if (L.time_to_learn) body.append(h('p', { class: 'small' }, h('b', null, 'Time to learn the basics: '), L.time_to_learn));
      if (L.common_mistakes && L.common_mistakes.length) body.append(h('h4', null, 'Common beginner mistakes'), h('ul', { class: 'tight' }, L.common_mistakes.map((s) => h('li', null, s))));
      if (L.learn_next && L.learn_next.length) body.append(h('h4', null, 'Find a tutorial'), h('div', { class: 'chips' }, L.learn_next.map((q) => h('button', { class: 'chip', title: 'Search YouTube', onclick: () => ext('https://www.youtube.com/results?search_query=' + encodeURIComponent(q)) }, '\u25B6 ' + q))));
    }
    body.append(h('div', { class: 'row', style: { marginTop: '14px' } },
      h('span', { class: 'muted small' }, 'My learning list:'),
      h('div', { class: 'seg' }, [['new', 'Not started'], ['learning', 'Learning'], ['learned', 'Learned']].map(([s, l]) => h('button', { class: status === s ? 'on' : '', onclick: async () => { A.learn[k.id] = s; try { await call('learnSet', { id: k.id, status: s === 'new' ? 'none' : s, name: k.name, category: k.category, query: k.query }); } catch (e) { toast(e.message, 'err'); } renderResults(); UJD.refreshBadges && UJD.refreshBadges(); } }, l)))));
    card.append(body);
    return card;
  }

  /* ---------------------------------------------------------------- proposals */
  const boldChar = (c) => {
    const n = c.charCodeAt(0);
    if (n >= 65 && n <= 90) return String.fromCodePoint(0x1D5D4 + n - 65);
    if (n >= 97 && n <= 122) return String.fromCodePoint(0x1D5EE + n - 97);
    if (n >= 48 && n <= 57) return String.fromCodePoint(0x1D7EC + n - 48);
    return c;
  };
  /** Split text into plain pieces and the client's check words. */
  function marked(text, rules, wrap) {
    const words = rules.map((r) => r.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (!words.length) return [text];
    return text.split(new RegExp(`(${words.join('|')})`, 'i')).map((part, i) => (i % 2 ? wrap(part) : part));
  }

  async function writeProposals(a) {
    A.writing = true; A.editing = null; renderResults();
    try { A.analysis = await call('proposalsWrite', { id: a.id }); toast('Three new proposals are ready.', 'ok'); } catch (e) { toast(e.message, 'err', 7000); }
    A.writing = false; renderResults();
  }

  function proposalsTab(a) {
    const pr = a.proposals;
    if (A.writing) return h('div', { class: 'card' }, h('span', { class: 'spinner' }), ' Writing three proposals\u2026');
    if (!pr || !pr.variants.length) {
      if (a.stages.proposals === 'error') return errorBox(a, 'proposals');
      if (A.running) return h('div', { class: 'card' }, h('div', { class: 'skeleton', style: { width: '60%' } }), h('div', { class: 'skeleton' }), h('div', { class: 'muted small' }, 'Writing this part\u2026'));
      return h('div', { class: 'card' }, h('p', null, 'No proposals for this job yet.'), h('button', { class: 'btn primary', onclick: () => writeProposals(a) }, 'Write 3 proposals'));
    }
    const wrap = h('div');
    if (pr.rules.length) wrap.append(h('div', { class: 'notice warn', style: { marginBottom: '12px' } }, h('b', { class: 't' }, 'The client is checking for this'), pr.rules.map((r) => h('div', null, r.type === 'start' ? 'Start with: ' : r.type === 'end' ? 'End with: ' : 'Include: ', h('b', null, r.text), ' \u2713 added to all three'))));
    if (pr.notes && pr.notes.length) wrap.append(h('div', { class: 'notice', style: { marginBottom: '12px' } }, h('b', { class: 't' }, 'Other instructions from the client (check these yourself)'), h('ul', { class: 'tight' }, pr.notes.map((n) => h('li', null, n)))));
    wrap.append(h('div', { class: 'row', style: { marginBottom: '10px' } },
      h('span', { class: 'muted small grow' }, 'Read, edit, then choose one. Replace anything in [brackets] before sending.'),
      !A.running ? h('button', { class: 'mini', onclick: () => writeProposals(a) }, '\u21BB Write 3 new ones') : null));
    pr.variants.forEach((v, i) => wrap.append(proposalCard(a, pr, v, i)));
    return wrap;
  }

  function proposalCard(a, pr, v, i) {
    const editing = A.editing === i;
    const save = async (patch) => { a.proposals = await call('proposalSave', { id: a.id, index: i, ...patch }); };
    const use = async (bold) => {
      const text = bold ? marked(v.text, pr.rules, (w) => [...w].map(boldChar).join('')).join('') : v.text;
      try { await save({ selected: true }); await copy(text, 'Copied. Paste it into Upwork.'); } catch (e) { toast(e.message, 'err'); }
      renderResults();
    };
    const area = editing ? h('textarea', { class: 'prop-edit' }) : null;
    if (area) { area.value = A.draft != null ? A.draft : v.text; area.addEventListener('input', () => { A.draft = area.value; }); }
    const left = (v.text.match(/\[[^\]\n]+\]/g) || []).length;
    return h('div', { class: 'card proposal' + (pr.selected === i ? ' chosen' : '') },
      h('h2', null, v.title, h('span', { class: 'pill' }, v.words + ' words'), pr.selected === i ? h('span', { class: 'pill ok' }, '\u2713 your choice') : null, left ? h('span', { class: 'pill warn' }, left + ' to fill in') : null),
      area || h('div', { class: 'prop-text' }, marked(v.text, pr.rules, (w) => h('strong', null, w))),
      h('div', { class: 'row', style: { marginTop: '12px' } },
        editing
          ? h('button', { class: 'btn primary', onclick: async () => { try { await save({ text: area.value }); A.editing = null; A.draft = null; } catch (e) { toast(e.message, 'err'); } renderResults(); } }, 'Save changes')
          : h('button', { class: 'btn primary', onclick: () => use(false) }, 'Use this one (copy)'),
        !editing && pr.rules.length ? h('button', { class: 'btn', title: 'Uses special bold letters for the check word. Some client filters may not recognise them.', onclick: () => use(true) }, 'Copy with bold letters') : null,
        h('button', { class: 'btn ghost', onclick: () => { A.editing = editing ? null : i; A.draft = null; renderResults(); } }, editing ? 'Cancel' : 'Edit')));
  }

  /* ---------------------------------------------------------------- job / plan / ai */
  const list = (arr, ordered) => (arr && arr.length ? h(ordered ? 'ol' : 'ul', { class: 'tight' }, arr.map((x) => h('li', null, x))) : h('p', { class: 'muted' }, '\u2014'));

  function jobTab(a) {
    const o = a.overview || {};
    const c = o.complexity || { score: 3 };
    return h('div', null,
      h('div', { class: 'card' }, h('h2', null, '\uD83C\uDFAF What the client wants'), h('p', null, o.plain_summary),
        h('div', { class: 'two' }, h('div', null, h('h3', null, 'Main demands'), list(o.client_wants)), h('div', null, h('h3', null, 'Must hand over'), list(o.deliverables)))),
      h('div', { class: 'card' }, h('h2', null, '\uD83D\uDCCA The numbers'),
        h('dl', { class: 'kv' },
          h('dt', null, 'Budget / timeline'), h('dd', null, o.budget_timeline),
          h('dt', null, 'Level expected'), h('dd', null, o.experience_level),
          h('dt', null, 'Difficulty'), h('dd', null, h('span', { class: 'meter' }, [1, 2, 3, 4, 5].map((i) => h('i', { class: i <= c.score ? 'on' : '' }))), ' ' + c.score + '/5 \u2014 ' + (c.reason || '')),
          h('dt', null, 'My time estimate'), h('dd', null, o.estimated_hours && o.estimated_hours.max ? `${o.estimated_hours.min}\u2013${o.estimated_hours.max} hours. ${o.estimated_hours.note || ''}` : 'not estimated'),
          h('dt', null, 'Skills required'), h('dd', null, h('div', { class: 'chips' }, (o.must_have_skills || []).map((s) => h('span', { class: 'chip' }, s)))),
          h('dt', null, 'Nice to have'), h('dd', null, h('div', { class: 'chips' }, (o.nice_to_have || []).map((s) => h('span', { class: 'chip' }, s)))))),
      h('div', { class: 'two', style: { marginTop: '14px' } },
        h('div', { class: 'card', style: { margin: 0 } }, h('h2', null, '\u26A0\uFE0F Watch out'), list(o.red_flags && o.red_flags.length ? o.red_flags : ['Nothing obviously risky was found.'])),
        h('div', { class: 'card', style: { margin: 0 } }, h('h2', null, '\u2753 Ask the client'), list(o.questions_for_client))),
      h('div', { class: 'card' }, h('h2', null, '\u270D\uFE0F Proposal tips'), list(o.proposal_tips)));
  }

  function planTab(a) {
    const p = a.plan || {};
    return h('div', null,
      h('div', { class: 'card' }, h('h2', null, '\uD83D\uDDFA How to complete this job'), h('p', null, p.approach_summary),
        (p.phases || []).map((ph) => h('div', { class: 'phase' }, h('h4', null, ph.name, ph.time ? h('span', { class: 'pill', style: { marginLeft: '8px' } }, ph.time) : null), ph.goal ? h('div', { class: 'muted' }, ph.goal) : null, list(ph.steps), ph.tools && ph.tools.length ? h('div', { class: 'chips' }, ph.tools.map((t) => h('span', { class: 'chip' }, '\uD83D\uDD27 ' + t))) : null))),
      h('div', { class: 'two', style: { marginTop: '14px' } },
        h('div', { class: 'card', style: { margin: 0 } }, h('h2', null, '\u2705 Testing checklist'), list(p.testing_checklist)),
        h('div', { class: 'card', style: { margin: 0 } }, h('h2', null, '\uD83D\uDCE6 Delivery checklist'), list(p.delivery_checklist))),
      p.risks && p.risks.length ? h('div', { class: 'card' }, h('h2', null, '\uD83D\uDEE1 Risks and fixes'), h('ul', { class: 'tight' }, p.risks.map((r) => h('li', null, h('b', null, r.risk), r.fix ? ' \u2192 ' + r.fix : '')))) : null);
  }

  function aiTab(a) {
    const x = a.aiApproach || {};
    return h('div', null,
      h('div', { class: 'card' }, h('h2', null, '\uD83E\uDD16 How AI (Gemini and others) helps with this job'), h('p', null, x.summary),
        x.ai_approach && x.ai_approach.length ? [h('h3', null, 'How the AI would approach it, step by step'), list(x.ai_approach, true)] : null),
      h('div', { class: 'card' }, h('h2', null, '\uD83E\uDDF0 What to ask the AI to do'),
        (x.can_do || []).map((c) => h('div', { style: { marginBottom: '12px' } }, h('b', null, c.task), h('div', { class: 'muted' }, c.how), c.prompt_example ? h('div', { class: 'promptbox' }, h('span', null, c.prompt_example), h('button', { class: 'mini', onclick: () => copy(c.prompt_example, 'Prompt copied') }, 'Copy')) : null))),
      h('div', { class: 'two', style: { marginTop: '14px' } },
        h('div', { class: 'card', style: { margin: 0 } }, h('h2', null, '\uD83D\uDD01 Working together'), list(x.workflow, true)),
        h('div', { class: 'card', style: { margin: 0 } }, h('h2', null, '\uD83D\uDD0D You must check'), list(x.human_must_check), h('h3', null, 'AI is weak at'), list(x.limits))),
      h('div', { class: 'card' }, h('h2', null, '\uD83D\uDCA1 Free-key tips'), list(x.free_tier_tips), x.best_ai_for ? [h('h3', null, 'Which AI for which part'), h('p', null, x.best_ai_for)] : null));
  }

  window.UJD.analyze = { mount, openAnalysis, state: A };
  window.UJD.trendOf = (id) => A.trends[id];
  window.UJD.openTrend = openTrend;
})();
