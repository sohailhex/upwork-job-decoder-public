'use strict';
// Trend maths ported from SkillScope (same method, so both apps show the same verdict).

function pad(n) { return String(n).padStart(2, '0'); }
function monthKey(d) { return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`; }

// The last n months ending with the month of `now`, oldest first: ['2025-12', ..., '2026-12']
function monthKeys(now = new Date(), n = 13) {
  const out = [];
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  for (let i = n - 1; i >= 0; i--) out.push(monthKey(new Date(Date.UTC(y, m - i, 1))));
  return out;
}

function daysInMonth(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

// '2026-11' -> '2026-11-01..2026-11-30' (GitHub search date range)
function monthRange(key) {
  return `${key}-01..${key}-${pad(daysInMonth(key))}`;
}

function monthLabel(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
}

const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);

function pct(a, b) {
  if (!b) return a > 0 ? 100 : 0;
  return ((a - b) / b) * 100;
}

// Linear-regression slope as % of the mean per month.
function slopePct(vals) {
  const n = vals.length;
  if (n < 3) return 0;
  const mx = (n - 1) / 2;
  const my = avg(vals);
  let num = 0, den = 0;
  vals.forEach((v, i) => { num += (i - mx) * (v - my); den += (i - mx) ** 2; });
  if (!den || !my) return 0;
  return (num / den / my) * 100;
}

/**
 * Analyse a monthly series.
 * series:   { '2026-01': 120, ... }        raw counts
 * baseline: { '2026-01': 9000000, ... }   optional total for the same months (all GitHub repos,
 *           all job posts). When given, the trend uses the skill's SHARE of the total, so normal
 *           platform growth does not look like skill growth.
 * now:      current date; the current month is incomplete and only shown as a projection.
 */
function analyzeMonthly(series, { baseline = null, now = new Date(), months = 13 } = {}) {
  const keys = monthKeys(now, months);
  const current = keys[keys.length - 1];
  const complete = keys.slice(0, -1).filter((k) => series && series[k] != null);
  const value = (k) => {
    const v = series[k];
    if (v == null) return null;
    if (baseline && baseline[k]) return (v / baseline[k]) * 1e6; // per million
    return v;
  };
  let vals = complete.map(value);
  const raw = complete.map((k) => series[k]);
  // Dampen one-off spikes (bot/spam repos, a viral launch): cap any month at 3x the median.
  const spikes = [];
  if (vals.length >= 6) {
    const sorted = [...vals].sort((a, b) => a - b);
    const med = sorted[Math.floor(sorted.length / 2)];
    vals = vals.map((v, i) => { if (med > 0 && v > med * 3) { spikes.push(complete[i]); return med * 3; } return v; });
  }
  // Projection for the running month
  let projected = null;
  if (series && series[current] != null) {
    const day = now.getUTCDate();
    const dim = daysInMonth(current);
    projected = day >= 3 ? Math.round((series[current] / Math.max(1, day - 0.5)) * dim) : null;
  }
  const res = {
    months: keys, complete, raw, normalized: !!baseline, values: vals,
    current, currentCount: series ? series[current] ?? null : null, projected,
    lastMonth: raw.length ? raw[raw.length - 1] : null,
    change3: null, change12: null, slope: null, direction: 'unknown', strength: 0, enoughData: false, spikes,
  };
  if (vals.length < 6) return res;
  const recent = avg(vals.slice(-3));
  const prev = avg(vals.slice(-6, -3));
  const first = avg(vals.slice(0, 3));
  res.change3 = round1(pct(recent, prev));
  res.change12 = vals.length >= 9 ? round1(pct(recent, first)) : null;
  res.slope = round1(slopePct(vals));
  const volume = avg(raw.slice(-3));
  res.volume = Math.round(volume);
  res.enoughData = volume >= 3;
  res.direction = classify(res.change3, res.change12, res.slope, res.enoughData);
  res.strength = Math.max(-100, Math.min(100, round1(0.5 * res.change3 + 0.3 * (res.change12 ?? res.change3) / 3 + 0.2 * res.slope * 3)));
  return res;
}

function classify(c3, c12, slope, enough) {
  if (!enough) return 'low-data';
  const long = c12 == null ? c3 : c12;
  if ((c3 >= 10 && long >= -5) || c3 >= 25 || (slope >= 4 && c3 >= 0)) return 'rising';
  if ((c3 <= -10 && long <= 5) || c3 <= -25 || (slope <= -4 && c3 <= 0)) return 'falling';
  return 'stable';
}

function round1(x) { return Math.round(x * 10) / 10; }


module.exports = { monthKeys, analyzeMonthly, classify, pct, avg };
