'use strict';
// Provider list + model picking rules. Pure data/logic, no network.

const PROVIDERS = {
  gemini: {
    id: 'gemini', label: 'Google Gemini', kind: 'gemini', tierHint: 'free',
    base: 'https://generativelanguage.googleapis.com',
    keyUrl: 'https://aistudio.google.com/apikey',
    help: 'Free key from Google AI Studio. Leave Model empty: the app asks Google which models your key can use.',
    fallbackModels: ['gemini-flash-latest', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-lite-latest', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'],
  },
  groq: {
    id: 'groq', label: 'Groq', kind: 'openai', tierHint: 'free',
    base: 'https://api.groq.com/openai/v1', keyUrl: 'https://console.groq.com/keys',
    help: 'Free, very fast. Good backup when the Gemini free limit is used up.',
    fallbackModels: ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b'],
  },
  openrouter: {
    id: 'openrouter', label: 'OpenRouter', kind: 'openai', tierHint: 'free',
    base: 'https://openrouter.ai/api/v1', keyUrl: 'https://openrouter.ai/keys',
    help: 'One key for many models. Models ending in :free cost nothing.',
    fallbackModels: ['nvidia/nemotron-3-ultra-550b-a55b:free', 'google/gemma-4-31b-it:free', 'nvidia/nemotron-3.5-lightning:free'],
  },
  cerebras: {
    id: 'cerebras', label: 'Cerebras', kind: 'openai', tierHint: 'paid',
    base: 'https://api.cerebras.ai/v1', keyUrl: 'https://cloud.cerebras.ai/',
    help: 'No longer free: a one-time trial credit, then pay as you go.',
    fallbackModels: ['gpt-oss-120b', 'qwen-3.8-27b'],
  },
  nvidia: {
    id: 'nvidia', label: 'NVIDIA NIM', kind: 'openai', tierHint: 'free',
    base: 'https://integrate.api.nvidia.com/v1', keyUrl: 'https://build.nvidia.com/settings/api-keys',
    help: 'Free for testing and evaluation (about 40 requests a minute). Sign-up may ask for a phone number. Large open models.',
    fallbackModels: ['nvidia/nemotron-3-ultra-550b-a55b', 'openai/gpt-oss-120b'],
  },
  cloudflare: {
    id: 'cloudflare', label: 'Cloudflare Workers AI', kind: 'openai', tierHint: 'free',
    base: 'https://api.cloudflare.com/client/v4/accounts/{account}/ai/v1', keyUrl: 'https://dash.cloudflare.com/profile/api-tokens',
    help: 'Free daily allowance. Needs two things: an API token with Workers AI permission, and your Account ID.',
    fallbackModels: ['@cf/openai/gpt-oss-120b', '@cf/openai/gpt-oss-20b'],
  },
  cohere: {
    id: 'cohere', label: 'Cohere', kind: 'openai', tierHint: 'free',
    base: 'https://api.cohere.ai/compatibility/v1', keyUrl: 'https://dashboard.cohere.com/api-keys',
    help: 'Free trial key: about 1,000 calls a month, for testing and personal use. Good at natural writing.',
    fallbackModels: ['command-a-plus-05-2026', 'command-a-03-2025'],
  },
  openai: {
    id: 'openai', label: 'OpenAI (ChatGPT)', kind: 'openai', tierHint: 'paid',
    base: 'https://api.openai.com/v1', keyUrl: 'https://platform.openai.com/api-keys',
    help: 'Paid. The app prefers the newest small (mini) model to keep cost low.',
    fallbackModels: ['gpt-4.1-mini', 'gpt-4o-mini'],
  },
  anthropic: {
    id: 'anthropic', label: 'Anthropic (Claude)', kind: 'anthropic', tierHint: 'paid',
    base: 'https://api.anthropic.com', keyUrl: 'https://console.anthropic.com/settings/keys',
    help: 'Paid. The app prefers the newest Haiku/Sonnet model.',
    fallbackModels: ['claude-haiku-5-5', 'claude-sonnet-5-6'],
  },
  deepseek: {
    id: 'deepseek', label: 'DeepSeek', kind: 'openai', tierHint: 'paid',
    base: 'https://api.deepseek.com', keyUrl: 'https://platform.deepseek.com/api_keys',
    help: 'Paid, very low price.',
    fallbackModels: ['deepseek-chat'],
  },
  custom: {
    id: 'custom', label: 'Custom (OpenAI-compatible)', kind: 'openai', tierHint: 'paid',
    base: '', keyUrl: '', help: 'Any service with an OpenAI-style /chat/completions API. Enter its Base URL and a model name.',
    fallbackModels: [],
  },
};

/** Clean what people paste into a key box: spaces, quotes, "key=" prefixes, hidden characters. */
function cleanKey(raw) {
  let k = String(raw || '');
  k = k.replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '').trim();
  k = k.replace(/^(?:authorization\s*[:=]\s*)?bearer\s+/i, '').trim();
  k = k.replace(/^(?:[a-z_]*api[_ -]?key|key|authorization)\s*[:=]\s*/i, '').trim();
  k = k.replace(/^["'`]+|["'`]+$/g, '').trim();
  k = k.replace(/\s+/g, '');
  return k;
}

function maskKey(k) {
  const s = String(k || '');
  if (s.length <= 10) return s ? '••••' : '';
  return s.slice(0, 4) + '••••••' + s.slice(-4);
}

/* ---------- Gemini model ranking ---------- */

const GEMINI_SKIP = /(tts|image|imagen|veo|live|audio|embedding|embed|robotics|computer-use|native|vision|learnlm|aqa|gemma|customtools|deep-research|-exp(?:-|$)|thinking-exp)/i;

function parseGemini(name) {
  const m = /^gemini-(\d+(?:\.\d+)?)-(flash-lite|flash|pro)(.*)$/.exec(name);
  if (m) return { ver: parseFloat(m[1]), fam: m[2], rest: m[3] || '', alias: false };
  const hy = /^gemini-(\d+(?:\.\d+)?)-hydrogen(.*)$/.exec(name);
  if (hy) return { ver: parseFloat(hy[1]), fam: 'hydrogen', rest: hy[2] || '', alias: false };
  const a = /^gemini-(flash-lite|flash|pro)-latest$/.exec(name);
  if (a) return { ver: 0, fam: a[1], rest: '-latest', alias: true };
  return null;
}

/**
 * Rank models returned by ListModels. Flash first (free tier works), then Flash-Lite, then Pro.
 * Stable beats preview. Newer beats older. "-latest" aliases are kept as safety nets.
 */
function rankGeminiModels(list) {
  const items = [];
  for (const m of list || []) {
    const name = String(m.name || m.id || '').replace(/^models\//, '');
    const methods = m.supportedGenerationMethods;
    if (Array.isArray(methods) && !methods.includes('generateContent')) continue;
    if (GEMINI_SKIP.test(name)) continue;
    const p = parseGemini(name);
    if (!p) continue;
    items.push({ name, ...p, preview: /preview|beta/.test(p.rest) });
  }
  const famRank = { flash: 0, 'flash-lite': 1, hydrogen: 2, pro: 3 };
  items.sort((a, b) => {
    if (a.alias !== b.alias) return a.alias ? 1 : -1;
    if (famRank[a.fam] !== famRank[b.fam]) return famRank[a.fam] - famRank[b.fam];
    if (a.preview !== b.preview) return a.preview ? 1 : -1;
    if (a.ver !== b.ver) return b.ver - a.ver;
    return a.name.localeCompare(b.name);
  });
  const names = items.map((i) => i.name);
  // keep the plain-flash alias right after the best stable flash model: it survives retirements
  const aliasIdx = names.indexOf('gemini-flash-latest');
  if (aliasIdx > 1) { names.splice(aliasIdx, 1); names.splice(1, 0, 'gemini-flash-latest'); }
  return names;
}

/** Thinking options by model name. Returns the generationConfig.thinkingConfig object or null. */
function geminiThinkingConfig(model) {
  const m = /gemini-(\d+(?:\.\d+)?)/.exec(model);
  const ver = m ? parseFloat(m[1]) : (/latest/.test(model) ? 3 : 0);
  const isPro = /pro/.test(model);
  if (ver >= 3) return { thinkingLevel: 'low' };
  if (ver >= 2.5) return { thinkingBudget: isPro ? 128 : 0 };
  return null;
}

/* ---------- OpenAI-compatible model ranking ---------- */

function rankOpenAICompat(providerId, ids) {
  const list = (ids || []).map((x) => (typeof x === 'string' ? x : x.id)).filter(Boolean);
  const bad = /(embed|whisper|tts|audio|realtime|image|dall|moderation|transcribe|search|guard|vision-preview|codex|turbo-instruct|davinci|babbage|sora|computer-use|safeguard)/i;
  let cand = list.filter((id) => !bad.test(id));
  const score = (id) => {
    const low = id.toLowerCase();
    if (providerId === 'groq') {
      if (/gpt-oss-120b/.test(low)) return 0;
      if (/qwen/.test(low)) return 1;
      if (/gpt-oss-20b/.test(low)) return 2;
      return 9;
    }
    if (providerId === 'cerebras') {
      if (/gpt-oss-120b/.test(low)) return 0;
      if (/qwen/.test(low)) return 1;
      return 9;
    }
    if (providerId === 'openrouter') {
      if (!/:free$/.test(low)) return 99;
      if (/nemotron-3-ultra/.test(low)) return 0;
      if (/glm-/.test(low)) return 1;
      if (/gemma-4-31b/.test(low)) return 2;
      if (/gpt-oss-120b/.test(low)) return 3;
      if (/nemotron-3\.5-lightning/.test(low)) return 4;
      if (/qwen|gemma|mistral|llama|deepseek/.test(low)) return 5;
      return 8;
    }
    if (providerId === 'nvidia') {
      if (/nemotron-3-ultra/.test(low)) return 0;
      if (/gpt-oss-120b/.test(low)) return 1;
      if (/glm-|qwen|deepseek/.test(low)) return 2;
      if (/gemma-4|llama-3\.3-70b/.test(low)) return 3;
      return 99;
    }
    if (providerId === 'cloudflare') return /gpt-oss-120b/.test(low) ? 0 : /gpt-oss-20b/.test(low) ? 1 : 9;
    if (providerId === 'cohere') return /command-a-plus/.test(low) ? 0 : /command-a-0/.test(low) ? 1 : 99;
    if (providerId === 'openai') {
      const m = /^gpt-(\d+(?:\.\d+)?)(?:-(mini|nano))?$/.exec(low);
      if (m) return (m[2] === 'mini' ? 0 : m[2] === 'nano' ? 50 : 100) - parseFloat(m[1]) * 10;
      const o = /^gpt-4o-mini$/.exec(low);
      if (o) return 5;
      return 99;
    }
    if (providerId === 'deepseek') return /deepseek-chat/.test(low) ? 0 : 5;
    return 5;
  };
  cand = cand.filter((id) => score(id) < 99).sort((a, b) => score(a) - score(b) || a.localeCompare(b));
  return cand;
}

function rankAnthropic(ids) {
  const list = (ids || []).map((x) => (typeof x === 'string' ? x : x.id)).filter(Boolean);
  const score = (id) => {
    const m = /claude-(haiku|sonnet|opus)-(\d+)(?:[-.](\d+))?/.exec(id) || /claude-(\d+)(?:[-.](\d+))?-(haiku|sonnet|opus)/.exec(id);
    if (!m) return 999;
    const fam = isNaN(+m[1]) ? m[1] : m[3];
    const major = isNaN(+m[1]) ? +m[2] : +m[1];
    const minor = isNaN(+m[1]) ? +(m[3] || 0) : +(m[2] || 0);
    const famRank = { haiku: 0, sonnet: 1, opus: 2 }[fam];
    return famRank * 1000 - (major * 10 + minor);
  };
  return list.filter((id) => score(id) < 999).sort((a, b) => score(a) - score(b));
}

module.exports = { PROVIDERS, cleanKey, maskKey, rankGeminiModels, geminiThinkingConfig, rankOpenAICompat, rankAnthropic };
