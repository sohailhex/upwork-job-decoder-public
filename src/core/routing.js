'use strict';
// Which model suits which job. Each list is best-first: [provider, model-name pattern].
// Anything not listed still works as a backup, after the listed ones.

const HEAVY_FREE = [
  ['nvidia', /nemotron-3-ultra/], ['openrouter', /nemotron-3-ultra|glm-/], ['groq', /gpt-oss-120b/],
];

const TASKS = {
  // short structured answer: keep the best free quotas for the harder work
  extract: {
    label: 'Finding keywords',
    prefer: [['groq', /gpt-oss-120b/], ['gemini', /flash-lite/], ['groq', /gpt-oss-20b|qwen/], ['cloudflare', /gpt-oss/], ['gemini', /flash/]],
  },
  // long, many calls
  lesson: {
    label: 'Writing lessons',
    prefer: [['gemini', /^gemini-[\d.]+-flash$/], ['gemini', /flash/], ['nvidia', /nemotron-3-ultra|gpt-oss-120b/], ['groq', /gpt-oss-120b/], ['openrouter', /nemotron-3-ultra|gemma-4/], ['cohere', /command-a/]],
  },
  // understanding the job and planning it
  reason: {
    label: 'Understanding the job',
    prefer: [['anthropic', /sonnet/], ['gemini', /hydrogen/], ['gemini', /^gemini-[\d.]+-flash$/], ...HEAVY_FREE, ['cohere', /command-a/]],
  },
  // client-facing writing: the most natural writers first
  write: {
    label: 'Writing proposals',
    prefer: [['anthropic', /sonnet/], ['gemini', /hydrogen/], ['gemini', /^gemini-[\d.]+-flash$/], ['cohere', /command-a/], ...HEAVY_FREE],
  },
  // interactive teaching: good and reasonably quick
  teach: {
    label: 'Teaching',
    prefer: [['gemini', /^gemini-[\d.]+-flash$/], ['gemini', /hydrogen|flash/], ['groq', /gpt-oss-120b/], ['nvidia', /nemotron-3-ultra|gpt-oss-120b/], ['openrouter', /nemotron-3-ultra|gemma-4/], ['cohere', /command-a/]],
  },
};

// Open models are much weaker than these at Urdu and Roman Urdu.
const URDU_GOOD = [['gemini', /hydrogen|flash/], ['anthropic', /./], ['openai', /./], ['openrouter', /gemma-4/], ['groq', /qwen/]];

/** Lower is better. */
function score(task, provider, model, language) {
  const t = TASKS[task];
  if (!t) return 0;
  const urdu = /urdu/i.test(language || '') && (task === 'lesson' || task === 'teach' || task === 'reason');
  const list = t.prefer;
  let i = list.findIndex(([p, re]) => p === provider && re.test(model));
  if (i < 0) i = list.length;
  if (urdu && !URDU_GOOD.some(([p, re]) => p === provider && re.test(model))) i += 100;
  return i;
}

module.exports = { TASKS, score };
