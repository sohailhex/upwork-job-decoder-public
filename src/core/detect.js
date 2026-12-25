'use strict';
const { SKILLS, slug } = require('./catalog');

// Compile each skill into one regex once.
const COMPILED = SKILLS.map((s) => ({
  skill: s,
  re: new RegExp('(?<![a-z0-9+#])(?:' + s.rx.join('|') + ')(?![a-z0-9]|\\+\\+|#)', 'gi'),
}));

/** Find well-known skills in a job post. Works offline, no AI needed. */
function detectSkills(text) {
  const src = String(text || '');
  const found = [];
  for (const { skill, re } of COMPILED) {
    re.lastIndex = 0;
    let m;
    let count = 0;
    let first = -1;
    while ((m = re.exec(src)) !== null) {
      if (m[0].length === 0) { re.lastIndex++; continue; }
      count++;
      if (first < 0) first = m.index;
      if (count > 50) break;
    }
    if (count > 0) found.push({ id: skill.id, name: skill.name, category: skill.cat, query: skill.q, what: skill.what, mentions: count, first });
  }
  // A job's own wording first (earlier in the post = more central), then by number of mentions.
  found.sort((a, b) => a.first - b.first);
  return found;
}

/** Clean a free-text keyword into a safe GitHub search term. */
function safeQuery(q, fallbackName) {
  let s = String(q || fallbackName || '').toLowerCase();
  s = s.replace(/["'`:()\[\]{}<>\\|^~*?!@$%&=;,]/g, ' ').replace(/\s+/g, ' ').trim();
  if (s.length > 40) s = s.slice(0, 40).trim();
  return s;
}

/**
 * Merge AI keywords with catalog hits. Catalog identity wins (so "n8n" never appears twice),
 * AI-only keywords are kept with a cleaned GitHub query.
 */
function mergeKeywords(aiList, catalogHits, max = 16) {
  const out = [];
  const seen = new Set();
  const push = (k) => {
    const key = k.id;
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push(k);
  };
  const byName = new Map();
  for (const c of catalogHits) byName.set(c.name.toLowerCase(), c);
  for (const c of catalogHits) byName.set(c.id, c);

  for (const a of aiList || []) {
    const name = String(a.name || '').trim();
    if (!name) continue;
    const hit = byName.get(name.toLowerCase()) || byName.get(slug(name)) || catalogHits.find((c) => slug(c.name) === slug(name));
    if (hit) {
      push({ id: hit.id, name: hit.name, category: hit.category, query: hit.query, why: a.why || '', importance: Number(a.importance) || 2, source: 'catalog+ai', what: hit.what });
    } else {
      push({ id: slug(name), name, category: String(a.category || 'Other'), query: safeQuery(a.github_query, name), why: a.why || '', importance: Number(a.importance) || 2, source: 'ai' });
    }
  }
  for (const c of catalogHits) {
    push({ id: c.id, name: c.name, category: c.category, query: c.query, why: '', importance: c.mentions > 1 ? 2 : 1, source: 'catalog', what: c.what });
  }
  out.sort((a, b) => b.importance - a.importance);
  return out.slice(0, max);
}

module.exports = { detectSkills, mergeKeywords, safeQuery };
