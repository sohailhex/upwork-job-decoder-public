'use strict';
// A fake AI server that behaves like Gemini / OpenAI-compatible / Anthropic services,
// including the failure modes that broke earlier apps (503, per-day 429, retired models...).
const http = require('http');

const gemOk = (text, finish = 'STOP') => ({ status: 200, body: { candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: finish }], usageMetadata: { totalTokenCount: 10 } } });
const gemEmpty = (finish) => ({ status: 200, body: { candidates: [{ content: { role: 'model', parts: [] }, finishReason: finish }] } });
const gemErr = (status, gstatus, message, details) => ({ status, body: { error: { code: status, message, status: gstatus, details } } });
const err503 = () => gemErr(503, 'UNAVAILABLE', 'The model is overloaded. Please try again later.');
const err404 = (m) => gemErr(404, 'NOT_FOUND', `models/${m} is not found for API version v1beta, or is not supported for generateContent.`);
const errKey = () => gemErr(400, 'INVALID_ARGUMENT', 'API key not valid. Please pass a valid API key.', [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_INVALID', domain: 'googleapis.com' }]);
const errDaily = (model) => gemErr(429, 'RESOURCE_EXHAUSTED', `You exceeded your current quota, please check your plan and billing details. * Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, model: ${model}\nPlease retry in 41.7s.`, [
  { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaMetric: 'generativelanguage.googleapis.com/generate_content_free_tier_requests', quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier', quotaDimensions: { model, location: 'global' }, quotaValue: '20' }] },
  { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '41s' },
]);
const errMinute = (model, delay = '7s') => gemErr(429, 'RESOURCE_EXHAUSTED', `You exceeded your current quota. Quota exceeded for metric: generate_content_free_tier_requests, limit: 5, model: ${model}. Please retry in ${delay}.`, [
  { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaMetric: 'generativelanguage.googleapis.com/generate_content_free_tier_requests', quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier', quotaDimensions: { model }, quotaValue: '5' }] },
  { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: delay },
]);
const errThinking = () => gemErr(400, 'INVALID_ARGUMENT', 'Thinking level is not supported for this model.');

const oaOk = (text, finish = 'stop') => ({ status: 200, body: { choices: [{ message: { role: 'assistant', content: text }, finish_reason: finish }], usage: {} } });
const oaErr = (status, message, code) => ({ status, body: { error: { message, type: code || 'error', code } } });

const GEMINI_LIST = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-pro-preview', 'gemini-2.5-flash', 'gemini-flash-latest', 'gemini-3.8-flash-image', 'gemini-3.1-flash-tts', 'gemma-3-27b-it', 'embedding-001', 'gemini-3-flash-preview']
  .map((n) => ({ name: 'models/' + n, supportedGenerationMethods: /embedding|tts/.test(n) ? ['embedContent'] : ['generateContent'] }));

async function start() {
  const hits = []; // {path, model, body, headers}
  const script = {}; // key: 'gemini:<model>' | 'oa:<provider>' | 'anthropic'  -> array of responses (consumed in order; last one repeats)
  const lists = { gemini: GEMINI_LIST, groqModels: [{ id: 'openai/gpt-oss-120b' }, { id: 'whisper-large-v3' }, { id: 'openai/gpt-oss-20b' }] };
  const srv = { handler: null };
  const server = http.createServer((req, res) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      let body = null;
      try { body = data ? JSON.parse(data) : null; } catch (_) { /* ignore */ }
      const url = req.url.split('?')[0];
      const rec = { method: req.method, url: req.url, path: url, body, headers: req.headers };
      hits.push(rec);
      const send = (r) => { res.writeHead(r.status, { 'content-type': 'application/json', ...(r.headers || {}) }); res.end(JSON.stringify(r.body)); };
      const take = (k, dflt) => {
        const q = script[k];
        if (!q || !q.length) return dflt;
        return q.length > 1 ? q.shift() : q[0];
      };
      let m;
      if (url === '/v1beta/models' && req.method === 'GET') {
        const bad = take('gemini:list', null);
        return send(bad || { status: 200, body: { models: lists.gemini } });
      }
      if ((m = /^\/v1beta\/models\/([^:]+):generateContent$/.exec(url))) {
        const model = decodeURIComponent(m[1]);
        rec.model = model;
        if (srv.handler) { const r = srv.handler(model, body, rec); if (r) return send(r); }
        return send(take('gemini:' + model, take('gemini:*', gemOk('{"ok":true}'))));
      }
      if ((m = /^\/(groq|openai|openrouter|cerebras|deepseek|custom)\/v1\/models$/.exec(url))) {
        return send({ status: 200, body: { data: lists.groqModels } });
      }
      if ((m = /^\/(groq|openai|openrouter|cerebras|deepseek|custom)\/v1\/chat\/completions$/.exec(url))) {
        rec.model = body && body.model;
        return send(take('oa:' + m[1], oaOk('{"ok":true}')));
      }
      if (url === '/anthropic/v1/messages') {
        rec.model = body && body.model;
        return send(take('anthropic', { status: 200, body: { content: [{ type: 'text', text: '{"ok":true}' }], stop_reason: 'end_turn' } }));
      }
      if (url === '/anthropic/v1/models') return send({ status: 200, body: { data: [{ id: 'claude-sonnet-5-5' }, { id: 'claude-haiku-5-5' }, { id: 'claude-opus-5-5' }] } });
      send({ status: 404, body: { error: { message: 'no route ' + url } } });
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const origin = `http://127.0.0.1:${port}`;
  return Object.assign(srv, {
    origin, hits, script, lists,
    bases: { gemini: origin, groq: origin + '/groq/v1', openai: origin + '/openai/v1', openrouter: origin + '/openrouter/v1', cerebras: origin + '/cerebras/v1', deepseek: origin + '/deepseek/v1', anthropic: origin + '/anthropic' },
    reset() { hits.length = 0; for (const k of Object.keys(script)) delete script[k]; },
    close: () => new Promise((r) => server.close(r)),
  });
}

module.exports = { start, gemOk, gemEmpty, gemErr, err503, err404, errKey, errDaily, errMinute, errThinking, oaOk, oaErr };
