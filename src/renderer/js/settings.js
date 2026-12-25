'use strict';
// AI keys, GitHub token, SkillScope link and general options.
(function () {
  const { h, call, toast, ext, fmtDate } = window.UJD;

  const MODES = [['free-first', 'Free first', 'Use free keys first. A paid key is used only when all free keys are used up. (Recommended)'], ['paid-first', 'Paid first', 'Best quality. Costs money.'], ['free-only', 'Free only', 'Never use a paid key.'], ['paid-only', 'Paid only', 'Never use a free key.']];

  async function render(view) {
    view.textContent = '';
    let data; let keys; let ss;
    try { data = await call('settingsGet'); const kl = await call('keysList'); keys = kl.keys; data.githubToken = kl.githubToken; ss = await call('skillscopeInfo'); } catch (e) { view.append(h('div', { class: 'notice err' }, e.message)); return; }
    const S = data.settings;
    const providers = data.providers;
    const provById = Object.fromEntries(providers.map((p) => [p.id, p]));
    const editing = { id: null };

    const page = h('div');
    view.append(h('div', { class: 'page-head' }, h('h1', null, 'AI keys & settings')), page);
    draw();

    function draw() {
      page.textContent = '';
      page.append(profileCard(), freeCard(), keysCard(), githubCard(), skillscopeCard(), generalCard());
    }

    /* ---- profile for proposals ---- */
    function profileCard() {
      const p = S.profile || {};
      const name = h('input', { type: 'text', id: 'pfName', value: p.name || '', placeholder: 'Your first name' });
      const title = h('input', { type: 'text', value: p.title || '', placeholder: 'e.g. WordPress and automation developer' });
      const exp = h('textarea', { rows: 4, id: 'pfExp', placeholder: 'Only true facts: your skills, projects you have built, results you can show.' });
      exp.value = p.experience || '';
      const port = h('input', { type: 'text', value: p.portfolio || '', placeholder: 'Portfolio or sample links (optional)' });
      return h('div', { class: 'card' }, h('h2', null, '\uD83D\uDC64 My profile for proposals'),
        h('p', { class: 'muted' }, 'Proposals use only what you write here, so they never invent experience. It is sent to the AI when a proposal is written.'),
        h('div', { class: 'row' }, h('div', { class: 'grow' }, h('label', { class: 'f' }, 'Name'), name), h('div', { class: 'grow' }, h('label', { class: 'f' }, 'Title'), title)),
        h('label', { class: 'f' }, 'Skills and real experience'), exp, h('label', { class: 'f' }, 'Links'), port,
        h('div', { class: 'row', style: { marginTop: '10px' } }, h('button', { class: 'btn primary', id: 'pfSave', onclick: async () => { S.profile = { name: name.value.trim(), title: title.value.trim(), experience: exp.value.trim(), portfolio: port.value.trim() }; await call('settingsSet', { profile: S.profile }); toast('Profile saved', 'ok', 1500); } }, 'Save profile')));
    }

    /* ---- free services at a glance ---- */
    function freeCard() {
      return h('div', { class: 'card' }, h('h2', null, '\uD83C\uDD93 Free AI services'),
        h('p', { class: 'muted' }, 'Each needs your own free account and key. Gemini plus Groq is a good start. Free tiers can change, and some use your text to improve their models.'),
        providers.filter((p) => p.tierHint === 'free').map((p) => h('div', { class: 'row', style: { marginTop: '8px' } },
          h('div', { class: 'grow' }, h('b', null, p.label), ' ', keys.some((k) => k.provider === p.id) ? h('span', { class: 'pill ok' }, 'added') : null, h('div', { class: 'muted small' }, p.help)),
          h('button', { class: 'mini', onclick: () => ext(p.keyUrl) }, 'Get a key \u2197'))));
    }

    /* ---- AI keys ---- */
    function keysCard() {
      const card = h('div', { class: 'card' });
      card.append(h('h2', null, '\uD83D\uDD11 AI keys'), h('p', { class: 'muted' }, 'Add free keys, paid keys, or both. Each key can be tested. Keys are encrypted by Windows (' + (data.encryption === 'safe' ? 'DPAPI' : 'basic') + ') and are never shown again.'));
      if (data.encryption !== 'safe') card.append(h('div', { class: 'notice warn' }, 'Windows encryption is not available here, so keys are stored with basic encoding only.'));
      card.append(h('div', { class: 'row', style: { margin: '6px 0' } },
        h('button', { type: 'button', class: 'switch' + (S.smartRouting !== false ? ' on' : ''), id: 'smartSwitch', onclick: async () => { S.smartRouting = S.smartRouting === false; await call('settingsSet', { smartRouting: S.smartRouting }); draw(); } }),
        h('span', null, h('b', null, 'Choose the best AI for each task'), h('div', { class: 'muted small' }, S.smartRouting !== false ? 'Keywords, lessons, proposals and teaching each go to the model that suits them. Add several free keys to give it more choice.' : 'Off: keys are used in the order listed below.'))));
      card.append(h('label', { class: 'f' }, 'Mode'),
        h('select', { onchange: async (e) => { await call('settingsSet', { aiMode: e.target.value }); S.aiMode = e.target.value; toast('Saved', 'ok', 1200); draw(); } }, MODES.map(([v, l]) => h('option', { value: v, selected: S.aiMode === v }, l))),
        h('div', { class: 'muted small', style: { marginTop: '4px' } }, (MODES.find((m) => m[0] === S.aiMode) || MODES[0])[2]));
      if (!keys.length) card.append(h('div', { class: 'notice', style: { marginTop: '12px' } }, 'No keys yet. Quickest start: get a free Gemini key (2 minutes) and paste it below.'));
      keys.forEach((k, i) => card.append(editing.id === k.id ? keyForm(k) : keyRow(k, i)));
      if (editing.id === 'new') card.append(keyForm(null));
      else card.append(h('div', { class: 'row', style: { marginTop: '14px' } }, h('button', { class: 'btn primary', onclick: () => { editing.id = 'new'; draw(); } }, '+ Add a key')));
      return card;
    }

    function keyRow(k, i) {
      const p = provById[k.provider] || { label: k.provider };
      const t = k.lastTest;
      return h('div', { class: 'keycard' + (k.enabled ? '' : ' off') },
        h('div', { class: 'grow' },
          h('div', null, h('b', null, k.label || p.label), ' ', h('span', { class: 'pill ' + (k.tier === 'paid' ? 'warn' : 'ok') }, k.tier === 'paid' ? 'Paid' : 'Free'), ' ', h('span', { class: 'pill' }, p.label), k.enabled ? null : h('span', { class: 'pill', style: { marginLeft: '6px' } }, 'off')),
          h('div', { class: 'muted small' }, k.masked + (k.model ? ' \u00B7 model ' + k.model : ' \u00B7 model chosen automatically')),
          t ? h('div', { class: 'small', style: { color: t.ok ? 'var(--ok)' : 'var(--err)' } }, (t.ok ? '\u2713 ' : '\u2717 ') + t.message + ' (' + fmtDate(t.at) + ')') : h('div', { class: 'muted small' }, 'Not tested yet'),
          h('div', { class: 'testres', id: 'tr-' + k.id })),
        h('button', { class: 'btn', onclick: (e) => runTest({ id: k.id }, document.getElementById('tr-' + k.id), e.currentTarget) }, 'Test'),
        h('button', { class: 'mini', disabled: i === 0, onclick: async () => { keys = (await call('keysMove', { id: k.id, dir: -1 })).keys; draw(); }, title: 'Use earlier' }, '\u2191'),
        h('button', { class: 'mini', disabled: i === keys.length - 1, onclick: async () => { keys = (await call('keysMove', { id: k.id, dir: 1 })).keys; draw(); }, title: 'Use later' }, '\u2193'),
        h('button', { class: 'mini', onclick: () => { editing.id = k.id; draw(); } }, 'Edit'),
        h('button', { class: 'mini', onclick: async () => { if (!confirm('Delete this key?')) return; keys = (await call('keysDelete', k.id)).keys; draw(); UJD.refreshStatus(); } }, 'Delete'));
    }

    async function runTest(entry, out, btn) {
      btn.disabled = true; const old = btn.textContent; btn.textContent = 'Testing\u2026';
      out.textContent = ''; out.append(h('span', { class: 'spinner' }), ' Contacting the provider\u2026');
      try {
        const r = await call('keysTest', entry);
        out.textContent = '';
        out.append(h('div', { class: 'notice ' + (r.ok ? (r.limited ? 'warn' : 'ok') : 'err') }, r.ok && !r.limited ? null : h('b', { class: 't' }, r.ok ? 'Key is valid (limited right now)' : 'Key problem'), r.message, r.model && !r.limited ? h('div', { class: 'small muted' }, 'Model: ' + r.model) : null));
        const kl = await call('keysList'); keys = kl.keys; UJD.refreshStatus();
      } catch (e) { out.textContent = ''; out.append(h('div', { class: 'notice err' }, e.message)); }
      btn.disabled = false; btn.textContent = old;
    }

    function keyForm(k) {
      const isNew = !k;
      const st = { provider: k ? k.provider : 'gemini', tier: k ? k.tier : 'free', enabled: k ? k.enabled : true };
      const f = h('div', { class: 'keycard', style: { display: 'block' } });
      const provSel = h('select', { onchange: (e) => { st.provider = e.target.value; st.tier = provById[st.provider].tierHint; refreshHelp(); tierSeg(); } }, providers.map((p) => h('option', { value: p.id, selected: p.id === st.provider }, p.label + (p.tierHint === 'paid' ? ' (paid)' : ' (free tier)'))));
      const help = h('div', { class: 'muted small', style: { marginTop: '4px' } });
      const getLink = h('a', { href: '#', class: 'ext small', onclick: (e) => { e.preventDefault(); ext(provById[st.provider].keyUrl); } }, 'Get a key \u2197');
      const keyIn = h('input', { type: 'password', placeholder: isNew ? 'Paste the key here' : 'Leave empty to keep the saved key (' + k.masked + ')', autocomplete: 'off', spellcheck: 'false' });
      const label = h('input', { type: 'text', placeholder: 'Optional name, e.g. "Gemini main"', value: k ? k.label : '' });
      const model = h('input', { type: 'text', placeholder: 'Leave empty = automatic (recommended)', value: k ? k.model : '' });
      const base = h('input', { type: 'text', placeholder: 'https://my-server/v1', value: k ? k.baseUrl : '' });
      const baseWrap = h('div');
      const tierWrap = h('div');
      const out = h('div', { class: 'testres' });
      function refreshHelp() { help.textContent = provById[st.provider].help || ''; baseWrap.textContent = ''; const cf = st.provider === 'cloudflare'; if (st.provider === 'custom' || cf) { base.placeholder = cf ? '32 letters and numbers' : 'https://my-server/v1'; baseWrap.append(h('label', { class: 'f' }, cf ? 'Cloudflare Account ID' : 'Server address (OpenAI-compatible, ends with /v1)'), base); } }
      function tierSeg() { tierWrap.textContent = ''; tierWrap.append(h('div', { class: 'seg' }, [['free', 'Free key'], ['paid', 'Paid key']].map(([v, l]) => h('button', { type: 'button', class: st.tier === v ? 'on' : '', onclick: () => { st.tier = v; tierSeg(); } }, l)))); }
      refreshHelp(); tierSeg();
      const collect = () => ({ id: k ? k.id : undefined, provider: st.provider, tier: st.tier, key: keyIn.value, label: label.value, model: model.value, baseUrl: base.value, enabled: st.enabled });
      f.append(
        h('div', { class: 'row' }, h('div', { class: 'grow' }, h('label', { class: 'f' }, 'Provider'), provSel), h('div', null, h('label', { class: 'f' }, 'This key is'), tierWrap)),
        help, getLink,
        h('label', { class: 'f' }, 'API key'), keyIn,
        h('div', { class: 'row' }, h('div', { class: 'grow' }, h('label', { class: 'f' }, 'Name'), label), h('div', { class: 'grow' }, h('label', { class: 'f' }, 'Model (advanced)'), model)),
        baseWrap,
        h('div', { class: 'row', style: { marginTop: '10px' } }, h('span', { class: 'small muted' }, 'Use this key'), (() => { const sw = h('button', { type: 'button', class: 'switch' + (st.enabled ? ' on' : ''), onclick: () => { st.enabled = !st.enabled; sw.classList.toggle('on', st.enabled); } }); return sw; })()),
        h('div', { class: 'row', style: { marginTop: '14px' } },
          h('button', { class: 'btn', onclick: (e) => { const c = collect(); if (!c.key && isNew) { toast('Paste the key first.', 'warn'); return; } runTest(c, out, e.currentTarget); } }, 'Test without saving'),
          h('button', { class: 'btn primary', onclick: async () => {
            try { const r = await call('keysSave', collect()); keys = r.keys; editing.id = null; draw(); UJD.refreshStatus(); toast('Key saved', 'ok');
              const tr = document.getElementById('tr-' + r.id); const b = tr && tr.parentElement.parentElement.querySelector('button.btn'); if (tr && b) runTest({ id: r.id }, tr, b); } catch (e) { toast(e.message, 'err'); }
          } }, 'Save & test'),
          h('button', { class: 'btn ghost', onclick: () => { editing.id = null; draw(); } }, 'Cancel')),
        out);
      return f;
    }

    /* ---- GitHub token ---- */
    function githubCard() {
      const tok = h('input', { type: 'password', placeholder: data.githubToken ? 'A token is saved (paste a new one to replace it)' : 'Optional: paste a GitHub token', autocomplete: 'off' });
      const out = h('div', { class: 'testres' });
      return h('div', { class: 'card' }, h('h2', null, '\uD83D\uDC19 GitHub (for trend icons)'),
        h('p', { class: 'muted' }, 'Works without a token, but GitHub then allows only 10 searches a minute, so the first trend lookups are slower. A free token (no permissions needed) makes it 3x faster.'),
        h('div', { class: 'row' }, h('div', { class: 'grow' }, tok), h('button', { class: 'btn', onclick: async (e) => {
          const b = e.currentTarget; b.disabled = true; out.textContent = ''; out.append(h('span', { class: 'spinner' }), ' Testing\u2026');
          try { const r = await call('githubTokenTest', tok.value); tok.value = ''; data.githubToken = true; out.textContent = ''; out.append(h('div', { class: 'notice ' + (r.ok ? 'ok' : 'err') }, r.message)); } catch (er) { out.textContent = ''; out.append(h('div', { class: 'notice err' }, er.message)); }
          b.disabled = false;
        } }, 'Save & test'), h('button', { class: 'btn', onclick: () => ext('https://github.com/settings/tokens') }, 'Create token \u2197')), out);
    }

    /* ---- SkillScope ---- */
    function skillscopeCard() {
      return h('div', { class: 'card' }, h('h2', null, '\uD83D\uDCC8 SkillScope link'),
        h('dl', { class: 'kv' },
          h('dt', null, 'App'), h('dd', null, ss.installed ? h('span', { class: 'pill ok' }, 'Found') : h('span', { class: 'pill warn' }, 'Not found')),
          h('dt', null, 'Trend data'), h('dd', null, ss.source === 'SkillScope data folder' ? 'Your SkillScope history' : 'Built-in snapshot (SkillScope data folder not found)'), 
          h('dt', null, 'Data folder'), h('dd', null, ss.dataDir || '\u2014'),
          h('dt', null, 'Skills tracked'), h('dd', null, String(ss.skills || 0))),
        h('p', { class: 'muted small' }, 'This app only reads SkillScope\u2019s saved history. It never changes your SkillScope. Trend icons for skills SkillScope tracks appear instantly and match what you see there.'),
        h('div', { class: 'row' }, h('button', { class: 'btn', onclick: async () => { const r = await call('skillscopeOpen'); toast(r.ok ? 'Opening SkillScope\u2026' : r.message, r.ok ? 'ok' : 'warn', 6000); } }, 'Open SkillScope'),
          h('button', { class: 'btn', onclick: async () => { const r = await call('pickSkillscopeFolder'); if (r.ok) { ss = r.info; toast('Folder saved', 'ok'); draw(); } } }, 'Choose data folder\u2026')));
    }

    /* ---- general ---- */
    function generalCard() {
      return h('div', { class: 'card' }, h('h2', null, '\u2699\uFE0F General'),
        h('div', { class: 'row' },
          h('div', { class: 'grow' }, h('label', { class: 'f' }, 'Explain lessons in'), h('select', { onchange: async (e) => { S.language = e.target.value; await call('settingsSet', { language: S.language }); UJD.analyze.state.language = S.language; toast('Saved', 'ok', 1200); } }, ['Simple English', 'English', 'Roman Urdu', 'Urdu'].map((l) => h('option', { value: l, selected: S.language === l }, l)))),
          h('div', { class: 'grow' }, h('label', { class: 'f' }, 'Theme'), h('select', { onchange: async (e) => { S.theme = e.target.value; await call('settingsSet', { theme: S.theme }); document.documentElement.dataset.theme = S.theme; } }, [['dark', 'Dark'], ['light', 'Light']].map(([v, l]) => h('option', { value: v, selected: S.theme === v }, l))))),
        h('div', { class: 'row', style: { marginTop: '14px' } }, h('button', { class: 'btn', onclick: () => call('openDataFolder') }, 'Open data folder'), h('span', { class: 'muted small' }, 'Version ' + (data.version || ''))));
    }
  }

  window.UJD.settings = { render };
})();
