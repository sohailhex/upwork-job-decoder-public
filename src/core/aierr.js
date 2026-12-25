'use strict';
// Turn raw HTTP failures from any AI provider into one small set of "kinds" the app can act on.
//
//  invalid_key   key rejected (wrong/blocked/expired)  -> skip this key
//  payment       no credit left / billing problem       -> skip this key
//  quota_daily   free daily limit used up for a model   -> skip model until the daily reset
//  rate_minute   per-minute limit                       -> wait, then retry
//  overloaded    503/overloaded                         -> short backoff, then other model
//  not_found     model retired / not available to key   -> forget model for a day
//  bad_thinking  provider refused the thinking option   -> retry without it
//  bad_json_mode provider refused JSON mode             -> retry without it
//  blocked       safety block                           -> other model
//  server        500/502/504                            -> retry, then other model
//  network       no internet / timeout                  -> retry, then other model
//  bad_request   anything else 4xx                      -> other model

/** "31s", "1.5s", "2m3.5s", "350ms", "PT30S" -> milliseconds (or null). */
function parseDuration(s) {
  if (s == null) return null;
  const str = String(s).trim();
  if (/^\d+(\.\d+)?$/.test(str)) return Math.round(parseFloat(str) * 1000);
  let ms = 0;
  let any = false;
  const re = /(\d+(?:\.\d+)?)\s*(ms|h|m|s)/gi;
  let m;
  while ((m = re.exec(str)) !== null) {
    any = true;
    const v = parseFloat(m[1]);
    const u = m[2].toLowerCase();
    ms += u === 'ms' ? v : u === 's' ? v * 1000 : u === 'm' ? v * 60000 : v * 3600000;
  }
  return any ? Math.round(ms) : null;
}

/** Midnight in US Pacific time: when Google resets daily request quotas. */
function nextPacificMidnight(now = Date.now()) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles', hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const p = Object.fromEntries(fmt.formatToParts(new Date(now)).map((x) => [x.type, x.value]));
  const h = p.hour === '24' ? 0 : +p.hour;
  const secs = h * 3600 + +p.minute * 60 + +p.second;
  return now - (now % 1000) + (86400 - secs) * 1000;
}

function parseBody(text) {
  if (text && typeof text === 'object') return text;
  try { return JSON.parse(text); } catch (_) { return null; }
}

function getHeader(headers, name) {
  if (!headers) return null;
  if (typeof headers.get === 'function') return headers.get(name);
  const k = Object.keys(headers).find((x) => x.toLowerCase() === name.toLowerCase());
  return k ? headers[k] : null;
}

/**
 * @param {number} status HTTP status (0 for network failure)
 * @param {string|object} bodyText raw body
 * @param {object} headers fetch Headers or plain object
 * @param {{provider?:string}} ctx
 */
function classifyHttp(status, bodyText, headers, ctx = {}) {
  const raw = typeof bodyText === 'string' ? bodyText : JSON.stringify(bodyText || '');
  const body = parseBody(bodyText);
  const err = (body && body.error) || (body && body.errors && body.errors[0]) || {};
  const message = String(err.message || (body && body.message) || raw || '').slice(0, 600);
  const low = message.toLowerCase();
  const code = String(err.code || err.type || '').toLowerCase();
  const gstatus = String(err.status || '').toUpperCase();
  const details = Array.isArray(err.details) ? err.details : [];
  const out = { status, message, kind: 'bad_request', retryAfterMs: null, daily: false };

  // Gemini: RetryInfo + QuotaFailure
  let quotaIds = [];
  for (const d of details) {
    const t = String(d['@type'] || '');
    if (/RetryInfo/i.test(t) && d.retryDelay) out.retryAfterMs = parseDuration(d.retryDelay);
    if (/QuotaFailure/i.test(t)) {
      for (const v of d.violations || []) {
        quotaIds.push(String(v.quotaId || v.quotaMetric || ''));
        if (String(v.quotaValue) === '0') out.zeroQuota = true;
      }
    }
    if (/ErrorInfo/i.test(t) && d.reason) out.reason = String(d.reason);
  }
  if (out.retryAfterMs == null) {
    const m = /retry (?:in|after) ([\d.]+\s*(?:ms|s|m|h)?)/i.exec(message) || /try again in ([\dhms. ]+)/i.exec(message);
    if (m) out.retryAfterMs = parseDuration(m[1].trim().match(/[a-z]/i) ? m[1].trim() : m[1].trim() + 's');
  }
  const ra = getHeader(headers, 'retry-after');
  if (out.retryAfterMs == null && ra) out.retryAfterMs = parseDuration(ra);

  if (status === 0) { out.kind = 'network'; return out; }
  // the request itself is too big for this model: waiting will not help
  if (status === 413) { out.kind = 'bad_request'; return out; }

  if (status === 401 || (status === 400 && (out.reason === 'API_KEY_INVALID' || /api key not valid|invalid api key|api_key_invalid|incorrect api key|invalid x-api-key|api key expired/.test(low)))) {
    out.kind = 'invalid_key'; return out;
  }
  if (status === 402 || code === 'insufficient_quota' || /insufficient balance|credit balance is too low|prepayment credits? (?:are|is) depleted|billing hard limit|payment required/.test(low)) {
    out.kind = 'payment'; return out;
  }
  if (status === 403) {
    out.kind = /location|region|not supported in your|user location/.test(low) ? 'region' : 'invalid_key';
    return out;
  }
  if (status === 404 || gstatus === 'NOT_FOUND' || /model.{0,40}(not found|does not exist|is not supported|no longer available|has been deprecated|decommissioned)/.test(low) || code === 'model_not_found') {
    out.kind = 'not_found'; return out;
  }
  if (status === 429 || gstatus === 'RESOURCE_EXHAUSTED' || code === 'rate_limit_exceeded' || code === 'insufficient_quota') {
    const perDay = quotaIds.some((q) => /perday/i.test(q)) || /per day|daily|\brpd\b|\btpd\b|requests per day|tokens per day/.test(low);
    const perMin = quotaIds.some((q) => /perminute|permin/i.test(q)) || /per minute|\brpm\b|\btpm\b/.test(low);
    if (out.zeroQuota || /limit: 0\b/.test(low)) { out.kind = 'quota_daily'; out.daily = true; return out; }
    if (perDay && !(perMin && !quotaIds.some((q) => /perday/i.test(q)))) { out.kind = 'quota_daily'; out.daily = true; return out; }
    out.kind = 'rate_minute';
    // a "retry in 20 hours" style answer is really a daily limit
    if (out.retryAfterMs != null && out.retryAfterMs > 10 * 60 * 1000) { out.kind = 'quota_daily'; out.daily = true; }
    return out;
  }
  if (status === 503 || gstatus === 'UNAVAILABLE' || /overloaded|high demand|try again later|temporarily unavailable|capacity/.test(low)) {
    out.kind = 'overloaded'; return out;
  }
  if (status === 408 || status === 500 || status === 502 || status === 504 || status >= 500) { out.kind = 'server'; return out; }
  if (status === 400) {
    if (/thinking|thought|reasoning_effort/.test(low)) { out.kind = 'bad_thinking'; return out; }
    if (/response_format|json_object|json mode|responsemimetype|response mime/.test(low)) { out.kind = 'bad_json_mode'; return out; }
    out.kind = 'bad_request'; return out;
  }
  return out;
}

function classifyNetworkError(e) {
  const code = (e && (e.code || (e.cause && e.cause.code))) || '';
  const name = (e && e.name) || '';
  const timeout = name === 'AbortError' || name === 'TimeoutError' || /ETIMEDOUT|UND_ERR_(CONNECT_)?TIMEOUT/.test(code);
  return { status: 0, kind: 'network', timeout, message: timeout ? 'The request took too long (timeout).' : `Could not reach the service (${code || (e && e.message) || 'network error'}).`, retryAfterMs: null, daily: false };
}

function formatLocalTime(ms) {
  try { return new Date(ms).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }); } catch (_) { return new Date(ms).toISOString(); }
}

module.exports = { parseDuration, nextPacificMidnight, classifyHttp, classifyNetworkError, formatLocalTime };
