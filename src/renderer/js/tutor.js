'use strict';
// The teacher window: first lesson, then follow-up questions.
(function () {
  const { h, call, markdown, copy } = window.UJD;
  const $ = (id) => document.getElementById(id);
  let topic = null; let history = []; let busy = false; let token = 0;
  const QUICK = ['Explain it even more simply', 'Give me another example', 'Show a real-life example', 'Quiz me'];

  function start(t) {
    topic = t; history = []; busy = false; token++;
    $('tHead').textContent = '';
    $('tHead').append(h('div', { class: 'muted small' }, 'Teach me' + (t.jobTitle ? ' \u00B7 ' + t.jobTitle : '')), h('h2', null, t.term.length > 140 ? t.term.slice(0, 140) + '\u2026' : t.term));
    $('tChat').textContent = '';
    ask('');
  }

  async function ask(question) {
    if (busy || !topic) return;
    busy = true; const mine = token;
    const chat = $('tChat');
    const q = question ? h('div', { class: 'bubble you' }, question) : null;
    const wait = h('div', { class: 'card' }, h('span', { class: 'spinner' }), ' Your teacher is preparing the answer\u2026');
    if (q) chat.append(q);
    chat.append(wait);
    wait.scrollIntoView({ block: 'end' });
    try {
      const r = await call('tutorAsk', { topic, history, question });
      if (mine !== token) return;
      if (question) history.push({ role: 'you', text: question });
      history.push({ role: 'teacher', text: r.text });
      const card = h('div', { class: 'card answer' }, markdown(r.text), h('div', { class: 'row' }, h('span', { class: 'muted small grow' }, 'Answered by ' + r.model + '. AI can be wrong; check important facts.'), h('button', { class: 'mini', onclick: () => copy(r.text) }, 'Copy')));
      wait.replaceWith(card);
      (q || card).scrollIntoView({ block: 'start' });
    } catch (e) {
      if (mine !== token) return;
      wait.replaceWith(h('div', { class: 'notice err' }, e.message, h('div', null, h('button', { class: 'mini', onclick: (ev) => { ev.target.closest('.notice').remove(); if (q) q.remove(); ask(question); } }, 'Try again'))));
    }
    busy = false;
  }

  function footer() {
    const input = h('input', { type: 'text', id: 'tInput', placeholder: 'Ask your teacher anything about this\u2026' });
    const send = () => { const v = input.value.trim(); if (v && !busy) { input.value = ''; ask(v); } };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
    $('tFoot').append(h('div', { class: 'chips' }, QUICK.map((q) => h('button', { class: 'chip', onclick: () => ask(q) }, q))), h('div', { class: 'row' }, h('div', { class: 'grow' }, input), h('button', { class: 'btn primary', onclick: send }, 'Ask')));
  }

  window.addEventListener('DOMContentLoaded', async () => {
    footer();
    window.api.on('tutor:new', start);
    const r = await call('tutorInit');
    document.documentElement.dataset.theme = r.theme || 'dark';
    if (r.topic) start(r.topic);
  });
})();
