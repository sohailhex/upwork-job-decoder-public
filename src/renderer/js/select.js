'use strict';
// Select any text in the job post or its analysis -> "Want to know more about this?" -> teacher window.
(function () {
  const { h, call, toast } = window.UJD;
  let pop = null;
  const hide = () => { if (pop) { pop.remove(); pop = null; } };

  function picked(target) {
    if (target && target.id === 'jobText') {
      const s = target.value.slice(target.selectionStart, target.selectionEnd);
      return { term: s, context: target.value.slice(Math.max(0, target.selectionStart - 1200), target.selectionEnd + 1200) };
    }
    const sel = window.getSelection();
    const node = sel && sel.rangeCount ? sel.getRangeAt(0).commonAncestorContainer : null;
    const el = node && (node.nodeType === 1 ? node : node.parentElement);
    if (!el || !el.closest('#results')) return null;
    const around = el.closest('p, li, dd, .prop-text, .kw-body, .card') || el;
    return { term: String(sel), context: around.innerText || around.textContent };
  }

  function show(x, y, found) {
    hide();
    const term = found.term.trim();
    const state = window.UJD.analyze.state;
    pop = h('div', { class: 'selpop', role: 'dialog' },
      h('div', { class: 'selpop-q' }, 'Want to know more about this?'),
      h('div', { class: 'muted small selpop-t' }, '\u201C' + (term.length > 70 ? term.slice(0, 70) + '\u2026' : term) + '\u201D'),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', id: 'selYes', onclick: async () => {
          hide();
          try { await call('openTutor', { term, context: found.context, jobTitle: state.analysis && state.analysis.title, language: state.language }); } catch (e) { toast(e.message, 'err'); }
        } }, 'Yes, teach me'),
        h('button', { class: 'btn ghost', onclick: hide }, 'No')));
    document.body.append(pop);
    pop.style.left = Math.max(8, Math.min(x, window.innerWidth - pop.offsetWidth - 8)) + 'px';
    pop.style.top = (y + pop.offsetHeight + 16 > window.innerHeight ? Math.max(8, y - pop.offsetHeight - 16) : y + 12) + 'px';
  }

  window.UJD.select = { picked, show, hide };
  document.addEventListener('mouseup', (e) => {
    if (pop && pop.contains(e.target)) return;
    const target = e.target; const x = e.clientX; const y = e.clientY;
    if (target.closest && target.closest('button, select, .prop-edit')) return;
    setTimeout(() => {
      const found = picked(target);
      const n = found ? found.term.trim().length : 0;
      if (n >= 2 && n <= 600) show(x, y, found); else hide();
    }, 10);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
})();
