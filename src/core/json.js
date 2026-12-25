'use strict';
// Tolerant JSON extraction. AI models sometimes wrap JSON in markdown fences, add chatter,
// leave trailing commas, or stop in the middle (token limit). This recovers what it can.

function stripFences(s) {
  return String(s || '')
    .replace(/^\uFEFF/, '')
    .replace(/```(?:json|JSON)?\s*/g, '')
    .replace(/```/g, '')
    .trim();
}

/** Find the first balanced {...} or [...] block, string-aware. Returns {text, complete}. */
function sliceBalanced(s) {
  let start = -1;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '{' || s[i] === '[') { start = i; break; }
  }
  if (start < 0) return null;
  const stack = [];
  let inStr = false;
  let esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{' || c === '[') stack.push(c);
    else if (c === '}' || c === ']') {
      stack.pop();
      if (stack.length === 0) return { text: s.slice(start, i + 1), complete: true };
    }
  }
  return { text: s.slice(start), complete: false, openStack: stack, inStr };
}

function fixCommon(t) {
  return t
    .replace(/[\u201C\u201D]/g, '"')          // smart quotes used as JSON quotes
    .replace(/,\s*([}\]])/g, '$1')            // trailing commas
    .replace(/\/\/[^\n"]*$/gm, '');           // stray // comments at line end (outside quotes, best effort)
}

/** Candidate repairs for a reply that stopped in the middle (token limit). Best-effort, most complete first. */
function truncationCandidates(t, openStack, inStr) {
  const closers = (stack) => stack.slice().reverse().map((c) => (c === '{' ? '}' : ']')).join('');
  const out = [];
  out.push(t + (inStr ? '"' : '') + closers(openStack));
  // cut back to the last complete item: last top-level-ish comma, then close
  let depth = 0; let str = false; let esc = false; const stack = []; let lastComma = -1; let lastComma2 = -1; const stacksAtComma = {};
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (str) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') str = false; continue; }
    if (c === '"') str = true;
    else if (c === '{' || c === '[') stack.push(c);
    else if (c === '}' || c === ']') stack.pop();
    else if (c === ',') { lastComma2 = lastComma; lastComma = i; stacksAtComma[i] = stack.slice(); }
  }
  for (const idx of [lastComma, lastComma2]) {
    if (idx > 0) out.push(t.slice(0, idx) + closers(stacksAtComma[idx]));
  }
  return out;
}

/**
 * @returns {{ok:true,value:any,repaired:boolean,truncated:boolean}|{ok:false,error:string}}
 */
function extractJSON(raw) {
  const s = stripFences(raw);
  if (!s) return { ok: false, error: 'empty reply' };
  try { return { ok: true, value: JSON.parse(s), repaired: false, truncated: false }; } catch (_) { /* continue */ }
  const sl = sliceBalanced(s);
  if (!sl) return { ok: false, error: 'no JSON found in the reply' };
  const attempts = [sl.text, fixCommon(sl.text)];
  if (!sl.complete) {
    for (const c of truncationCandidates(sl.text, sl.openStack || [], sl.inStr)) { attempts.push(c); attempts.push(fixCommon(c)); }
  }
  for (let i = 0; i < attempts.length; i++) {
    try {
      const value = JSON.parse(attempts[i]);
      return { ok: true, value, repaired: i > 0, truncated: !sl.complete };
    } catch (_) { /* next */ }
  }
  return { ok: false, error: 'the reply was not valid JSON' };
}

module.exports = { extractJSON, stripFences };
