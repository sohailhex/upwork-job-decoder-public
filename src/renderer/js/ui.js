'use strict';
// Small helpers shared by every screen. No framework: plain DOM, text is always inserted as text (never as HTML).
(function () {
  const UJD = (window.UJD = window.UJD || {});

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === 'text') el.textContent = v;
        else if (k === 'dataset') Object.assign(el.dataset, v);
        else if (v === true) el.setAttribute(k, '');
        else el.setAttribute(k, v);
      }
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }

  const svgNS = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs, ...kids) {
    const el = document.createElementNS(svgNS, tag);
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
    for (const kid of kids.flat()) if (kid) el.append(kid);
    return el;
  }

  async function call(method, arg) {
    const r = await window.api[method](arg);
    if (!r.ok) { const e = new Error(r.error || 'Something went wrong.'); e.code = r.code; throw e; }
    return r.value;
  }

  function toast(msg, kind = 'info', ms = 4200) {
    const t = h('div', { class: 'toast ' + kind }, msg);
    document.getElementById('toasts').append(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, ms);
  }

  async function copy(text, label = 'Copied') {
    try { await call('copyText', text); toast(label, 'ok', 1800); } catch (_) { toast('Could not copy', 'err'); }
  }

  function ext(url) { call('openExternal', url).catch(() => {}); }
  function extLink(text, url, cls) { return h('a', { href: '#', class: 'ext ' + (cls || ''), onclick: (e) => { e.preventDefault(); ext(url); }, title: url }, text); }

  /* ---------- trend badge ---------- */
  const TONE = { hot: ['\u2197', 'Hot', 'hot'], rising: ['\u2197', 'Rising', 'up'], stable: ['\u2192', 'Stable', 'flat'], falling: ['\u2198', 'Falling', 'down'], niche: ['\u00B7', 'Small / new', 'niche'], unknown: ['?', 'No data', 'niche'] };

  function sparkSvg(values, w = 34, hgt = 14) {
    const v = (values || []).filter((x) => x != null);
    if (v.length < 2) return null;
    const max = Math.max(...v); const min = Math.min(...v);
    const span = max - min || 1;
    const pts = v.map((x, i) => `${(i / (v.length - 1)) * (w - 2) + 1},${hgt - 2 - ((x - min) / span) * (hgt - 4)}`).join(' ');
    return svg('svg', { viewBox: `0 0 ${w} ${hgt}`, width: w, height: hgt, class: 'spark' }, svg('polyline', { points: pts, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  }

  /** The small clickable trend icon shown on every keyword. */
  function trendBadge(kw, trend, onClick) {
    const b = h('button', { class: 'trend', type: 'button', 'data-trend': kw.id });
    fillBadge(b, trend);
    b.addEventListener('click', (e) => { e.stopPropagation(); onClick(kw); });
    return b;
  }
  function fillBadge(b, trend) {
    b.textContent = '';
    b.className = 'trend';
    if (!trend) { b.classList.add('loading'); b.title = 'Loading GitHub trend… click for details'; b.append(h('span', { class: 'dot' }), h('span', { class: 'lbl' }, 'trend')); return; }
    if (trend.error) { b.classList.add('niche'); b.title = trend.error + ' — click for details'; b.append(h('span', { class: 'arr' }, '\u26A0'), h('span', { class: 'lbl' }, 'n/a')); return; }
    const [arrow, label, tone] = TONE[trend.verdict] || TONE.unknown;
    b.classList.add(tone);
    const pct = trend.verdict === 'niche' || trend.verdict === 'unknown' ? '' : (trend.changePct > 0 ? '+' : '') + trend.changePct + '%';
    b.title = `${label}${pct ? ' ' + pct : ''} — ${trend.source === 'skillscope' ? 'from SkillScope' : 'live GitHub'} · click for details`;
    b.append(h('span', { class: 'arr' }, arrow), h('span', { class: 'lbl' }, pct || label), sparkSvg(trend.spark));
  }

  /* ---------- safe markdown (README viewer) ---------- */
  function inline(text) {
    const frag = document.createDocumentFragment();
    const re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\[([^\]]+)\]\((https?:\/\/[^)\s]+)[^)]*\))|(!\[([^\]]*)\]\([^)]*\))|(https?:\/\/[^\s<)]+)/g;
    let last = 0; let m;
    while ((m = re.exec(text)) !== null) {
      if (m.index > last) frag.append(text.slice(last, m.index));
      if (m[1]) frag.append(h('code', null, m[1].slice(1, -1)));
      else if (m[2]) frag.append(h('b', null, m[2].slice(2, -2)));
      else if (m[3]) frag.append(extLink(m[4], m[5]));
      else if (m[6]) frag.append(h('span', { class: 'img-ph' }, '[image' + (m[7] ? ': ' + m[7] : '') + ']'));
      else if (m[8]) frag.append(extLink(m[8], m[8]));
      last = re.lastIndex;
    }
    if (last < text.length) frag.append(text.slice(last));
    return frag;
  }

  function markdown(src) {
    const root = h('div', { class: 'md' });
    // strip HTML tags outside code blocks only, so HTML examples survive
    const lines = String(src || '').replace(/\r/g, '').split(/(^\s*```[\s\S]*?(?:^\s*```|$(?![\s\S])))/m).map((part, n) => (n % 2 ? part : part.replace(/<!--[\s\S]*?-->/g, '').replace(/<\/?[a-zA-Z][^>\n]*>/g, ''))).join('').split('\n');
    let i = 0; let list = null; let para = [];
    const flush = () => { if (para.length) { root.append(h('p', null, inline(para.join(' ')))); para = []; } };
    const endList = () => { list = null; };
    while (i < lines.length) {
      const line = lines[i];
      let m;
      if ((m = /^\s*```(\w*)/.exec(line))) {
        flush(); endList();
        const code = []; i++;
        while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]);
        i++;
        root.append(h('pre', { class: 'code' }, h('code', null, code.join('\n'))));
        continue;
      }
      if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) { flush(); endList(); root.append(h('h' + Math.min(6, m[1].length + 1), null, inline(m[2].replace(/#+\s*$/, '')))); i++; continue; }
      if (/^\s*([-*_])\s*\1\s*\1[\s\S]*$/.test(line) && /^\s*[-*_]{3,}\s*$/.test(line)) { flush(); endList(); root.append(h('hr')); i++; continue; }
      if ((m = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line))) {
        flush();
        const ordered = /^\s*\d/.test(line);
        if (!list || list.ordered !== ordered) { list = { ordered, el: h(ordered ? 'ol' : 'ul') }; root.append(list.el); }
        list.el.append(h('li', null, inline(m[1])));
        i++; continue;
      }
      if ((m = /^\s*>\s?(.*)$/.exec(line))) { flush(); endList(); root.append(h('blockquote', null, inline(m[1]))); i++; continue; }
      if (/^\s*\|.*\|\s*$/.test(line)) { flush(); endList(); const rows = []; while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]); root.append(h('pre', { class: 'code' }, h('code', null, rows.join('\n')))); continue; }
      if (!line.trim()) { flush(); endList(); i++; continue; }
      endList(); para.push(line.trim()); i++;
    }
    flush();
    return root;
  }

  function codeBlock(code, lang) {
    return h('div', { class: 'codebox' },
      h('div', { class: 'codebar' }, h('span', null, lang || 'code'), h('button', { class: 'mini', type: 'button', onclick: () => copy(code, 'Code copied') }, 'Copy')),
      h('pre', { class: 'code' }, h('code', null, code)));
  }

  function fmtDate(iso) { try { return new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }); } catch (_) { return iso || ''; } }
  function fmtNum(n) { return n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'k' : String(n); }
  function ago(iso) { const d = (Date.now() - Date.parse(iso)) / 864e5; return d < 1 ? 'today' : d < 2 ? 'yesterday' : d < 31 ? Math.round(d) + ' days ago' : d < 365 ? Math.round(d / 30) + ' months ago' : Math.round(d / 365) + ' years ago'; }

  function empty(icon, title, text, action) {
    return h('div', { class: 'empty' }, h('div', { class: 'empty-ico' }, icon), h('h3', null, title), h('p', null, text), action || null);
  }

  Object.assign(UJD, { h, svg, call, toast, copy, ext, extLink, trendBadge, fillBadge, sparkSvg, markdown, codeBlock, fmtDate, fmtNum, ago, empty, TONE });
})();
