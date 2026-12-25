'use strict';
// Phone behaviour: long-press selection opens the "learn more" question, and Analyze scrolls to the results.
(function () {
  let timer = null;
  document.addEventListener('selectionchange', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const active = document.activeElement;
      const target = active && active.id === 'jobText' ? active : document.body;
      const found = window.UJD.select.picked(target);
      const n = found ? found.term.trim().length : 0;
      // an empty selection does not close the question: tapping "Yes" clears the selection first
      if (n >= 2 && n <= 600) window.UJD.select.show(0, 0, found);
    }, 700);
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest || !e.target.closest('#goBtn')) return;
    setTimeout(() => { const r = document.getElementById('results'); const t = document.getElementById('jobText'); if (r && t && t.value.trim().length >= 30) { t.blur(); r.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, 150);
  });
})();
