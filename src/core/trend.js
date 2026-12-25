'use strict';
// Trend maths. "How many NEW GitHub projects mention this skill" as a SHARE of all new
// GitHub projects, so GitHub's own growth is not mistaken for skill growth.

const DAY = 86400000;
const ymd = (d) => new Date(d).toISOString().slice(0, 10);

/** Three consecutive 60-day windows, newest first. */
function recentWindows(now = Date.now(), n = 3, days = 60) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const to = now - i * days * DAY;
    const from = to - (days - 1) * DAY;
    out.push({ from: ymd(from), to: ymd(to) });
  }
  return out;
}

/** The last 12 calendar months, oldest first; the running month is flagged partial. */
function lastMonths(now = Date.now(), n = 12) {
  const d = new Date(now);
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
    const partial = i === 0;
    out.push({ label: start.toISOString().slice(0, 7), from: ymd(start), to: partial ? ymd(now) : ymd(end), partial });
  }
  return out;
}

const VERDICTS = {
  hot: { label: 'Hot', arrow: '\u2197', tone: 'hot' },
  rising: { label: 'Rising', arrow: '\u2197', tone: 'up' },
  stable: { label: 'Stable', arrow: '\u2192', tone: 'flat' },
  falling: { label: 'Falling', arrow: '\u2198', tone: 'down' },
  niche: { label: 'Small / new', arrow: '\u00B7', tone: 'niche' },
  unknown: { label: 'No data', arrow: '?', tone: 'niche' },
};

/**
 * @param {{count:number,total:number}[]} w windows, newest first
 */
function trendFromWindows(w) {
  const ok = (w || []).filter((x) => x && typeof x.count === 'number' && typeof x.total === 'number' && x.total > 0);
  if (ok.length < 2) return { verdict: 'unknown', changePct: 0, volume: 0, shares: [] };
  const shares = ok.map((x) => x.count / x.total);
  const volume = ok.reduce((s, x) => s + x.count, 0);
  const recent = shares[0];
  const rest = shares.slice(1);
  const base = rest.reduce((s, x) => s + x, 0) / rest.length;
  let ratio;
  if (base > 0) ratio = recent / base;
  else ratio = recent > 0 ? 3 : 1;
  const changePct = Math.round((ratio - 1) * 100);
  let verdict = 'stable';
  if (volume < 30) verdict = 'niche';
  else if (ratio >= 1.5) verdict = 'hot';
  else if (ratio >= 1.12) verdict = 'rising';
  else if (ratio <= 0.88) verdict = 'falling';
  return { verdict, changePct, volume, ratio: Math.round(ratio * 100) / 100, shares };
}

/** Per-10,000-new-projects share for each month (for the bar chart). */
function monthlyShares(months) {
  return months.map((m) => ({ ...m, share: m.total > 0 && typeof m.count === 'number' ? Math.round((m.count / m.total) * 1e6) / 100 : null }));
}

module.exports = { recentWindows, lastMonths, trendFromWindows, monthlyShares, VERDICTS, ymd };
