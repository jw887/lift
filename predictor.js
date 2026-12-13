// Race predictor, training status and goal ETA.
//
// Fitness is expressed as VDOT (Jack Daniels' running-fitness number, built on the
// Daniels–Gilbert oxygen-cost equations). It is estimated from three sources:
//   1. Hard efforts — time trials / races you enter or that your watch logs (most accurate).
//   2. Every other run, through heart rate: pace gives the oxygen cost, heart-rate reserve
//      gives the fraction of your max you were using (Swain: %HRR ≈ %VO2 reserve).
//   3. Garmin's own VO2max estimate, if your watch reports one (small weight).
// Race times come from inverting the VDOT curve, then the half marathon is slowed for an
// endurance gap (short long-runs / low weekly km), which pure VDOT ignores.
// Everything here is an estimate; the ranges are shown on purpose.

const HM = 21097.5, TENK = 10000, FIVEK = 5000;
export const GOAL = { dist: HM, sec: 2 * 3600, label: 'Half marathon sub-2:00' };

// ── Daniels–Gilbert ──
const vo2At = v => -4.60 + 0.182258 * v + 0.000104 * v * v;               // v in m/min
const pctMax = t => 0.8 + 0.1894393 * Math.exp(-0.012778 * t) + 0.2989558 * Math.exp(-0.1932605 * t); // t in min
export function vdotFromRace(meters, sec) {
  const t = sec / 60; return vo2At(meters / t) / pctMax(t);
}
export function raceSec(vdot, meters) {      // invert by bisection
  let lo = meters / 600, hi = meters / 60;    // min: 600 m/min … 60 m/min
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; vdotFromRace(meters, mid * 60) > vdot ? lo = mid : hi = mid; }
  return Math.round(((lo + hi) / 2) * 60);
}
export const GOAL_VDOT = vdotFromRace(GOAL.dist, GOAL.sec);

const DAY = 86400000;
const toMs = iso => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const ago = (iso, today) => Math.round((toMs(today) - toMs(iso)) / DAY);
const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// weighted percentile (p in 0..1) of [{v, w}]
function wPct(items, p) {
  if (!items.length) return null;
  const s = [...items].sort((a, b) => a.v - b.v), tot = s.reduce((t, x) => t + x.w, 0);
  let acc = 0; for (const x of s) { acc += x.w; if (acc >= p * tot) return x.v; }
  return s.at(-1).v;
}

const HARD_NAME = /time ?trial|\btt\b|race|parkrun|all.?out|\b5k\b.*(test|tt)|test/i;

// HR max / rest: profile values if set, else the highest max HR your watch has seen.
export function hrProfile(runs, profile = {}) {
  const seen = Math.max(0, ...runs.map(r => r.maxHr || 0));
  const hrMax = profile.hrMax || (seen >= 150 ? seen : null);
  const hrRest = profile.hrRest || 60;
  return { hrMax, hrRest, fromWatch: !profile.hrMax && !!hrMax };
}

// All fitness estimates from the last `days` days.
export function fitnessSamples(runs, efforts, profile, today, hardRunIds = new Set(), days = 56) {
  const { hrMax, hrRest } = hrProfile(runs, profile);
  const out = [];
  for (const e of efforts) {
    const d = ago(e.date, today); if (d < 0 || d > days) continue;
    out.push({ src: 'effort', date: e.date, v: vdotFromRace(e.km * 1000, e.sec), w: 3 * Math.exp(-d / 28), label: e.label });
  }
  for (const r of runs) {
    const d = ago(r.date, today); if (d < 0 || d > days || !r.km || !r.movingSec) continue;
    const hard = hardRunIds.has(r.id) || (HARD_NAME.test(r.name || '') && r.km >= 3);
    if (hard && r.km >= 3) {
      out.push({ src: 'effort', date: r.date, v: vdotFromRace(r.km * 1000, r.movingSec), w: 3 * Math.exp(-d / 28), label: r.name });
      continue;
    }
    if (r.km < 2.5 || !r.avgHr || !hrMax) continue;
    const hrr = (r.avgHr - hrRest) / (hrMax - hrRest);
    if (hrr < 0.55 || hrr > 1) continue;
    const v = (r.km * 1000) / (r.movingSec / 60);
    const est = (vo2At(v) - 3.5 * (1 - hrr)) / hrr;
    if (est < 15 || est > 85) continue;
    out.push({ src: 'hr', date: r.date, v: est, w: Math.exp(-d / 21) * Math.min(1, r.km / 6) });
  }
  for (const r of runs) {
    const d = ago(r.date, today);
    if (r.vo2max && d >= 0 && d <= days) out.push({ src: 'garmin', date: r.date, v: r.vo2max, w: 0.5 * Math.exp(-d / 28) });
  }
  return out;
}

function combine(samples) {
  const ef = samples.filter(s => s.src === 'effort'), hr = samples.filter(s => s.src === 'hr'), gm = samples.filter(s => s.src === 'garmin');
  // Efforts: trust the best recent one (a time trial can't be faked upwards).
  const efV = ef.length ? Math.max(...ef.filter(s => s.w >= ef.reduce((m, x) => Math.max(m, x.w), 0) * 0.35).map(s => s.v)) : null;
  // HR estimates are dragged down by heat and drift → use the upper-middle (70th pct).
  const hrV = hr.length >= 2 ? wPct(hr, 0.7) : null;
  const gmV = gm.length ? wPct(gm, 0.5) : null;
  const parts = [];
  if (efV != null) parts.push([efV, 0.65]);
  if (hrV != null) parts.push([hrV, efV != null ? 0.25 : 0.8]);
  if (gmV != null) parts.push([gmV, 0.15]);
  if (!parts.length) return null;
  const wt = parts.reduce((t, p) => t + p[1], 0);
  const v = parts.reduce((t, p) => t + p[0] * p[1], 0) / wt;
  // uncertainty
  let pm = efV != null ? 0.8 : 1.6;
  if (hr.length >= 6 && efV == null) pm = 1.2;
  if (ef.length >= 2) pm = 0.6;
  return { v, pm, nEff: ef.length, nHr: hr.length, nGm: gm.length };
}

// km per week (avg of last 4 full+current weeks) and longest run in the last 6 weeks
export function volume(runs, today) {
  const last28 = runs.filter(r => { const d = ago(r.date, today); return d >= 0 && d < 28; });
  const last42 = runs.filter(r => { const d = ago(r.date, today); return d >= 0 && d < 42; });
  return {
    weeklyKm: last28.reduce((t, r) => t + (r.km || 0), 0) / 4,
    longest: Math.max(0, ...last42.map(r => r.km || 0)),
    runsPerWeek: last28.length / 4,
  };
}

// Half marathon slows down when the long run and the weekly volume aren't there yet.
function hmEnduranceFactor(vol) {
  const p = Math.max(0, 16 - vol.longest) * 0.006 + Math.max(0, 25 - vol.weeklyKm) * 0.0015;
  return 1 + Math.min(0.12, p);
}

export function predict(runs, efforts, profile, today, hardRunIds) {
  const samples = fitnessSamples(runs, efforts, profile, today, hardRunIds);
  const fit = combine(samples);
  if (!fit) return null;
  const vol = volume(runs, today), endF = hmEnduranceFactor(vol);
  const at = (vd) => ({ k5: raceSec(vd, FIVEK), k10: raceSec(vd, TENK) * (1 + Math.max(0, 8 - vol.longest) * 0.004), hm: raceSec(vd, HM) * endF });
  return { ...fit, vol, endF, mid: at(fit.v), fast: at(fit.v + fit.pm), slow: at(fit.v - fit.pm), samples };
}

// ── training status (load from Garmin training load, else HR-TRIMP, else distance) ──
function runLoad(r, hp) {
  if (r.trainingLoad) return r.trainingLoad;
  const min = (r.movingSec || 0) / 60;
  if (r.avgHr && hp.hrMax) {
    const x = Math.max(0, Math.min(1, (r.avgHr - hp.hrRest) / (hp.hrMax - hp.hrRest)));
    return min * x * 0.64 * Math.exp(1.92 * x);            // Banister TRIMP
  }
  return (r.km || 0) * 6;
}
export function trainingStatus(runs, profile, today, hardRunIds) {
  const hp = hrProfile(runs, profile);
  const daily = d => runs.filter(r => ago(r.date, today) === d).reduce((t, r) => t + runLoad(r, hp), 0);
  let acute = 0, chronic = 0;
  for (let d = 0; d < 28; d++) { const L = daily(d); if (d < 7) acute += L; chronic += L; }
  chronic /= 4;
  const ages = runs.map(r => ago(r.date, today)).filter(d => d >= 0);
  const lastRun = ages.length ? Math.min(...ages) : Infinity, firstRun = ages.length ? Math.max(...ages) : 0;
  // fitness trend: last 3 weeks vs the 4 weeks before that
  const s = fitnessSamples(runs, [], profile, today, hardRunIds, 49).filter(x => x.src !== 'garmin');
  const recent = median(s.filter(x => ago(x.date, today) <= 21).map(x => x.v));
  const before = median(s.filter(x => ago(x.date, today) > 21).map(x => x.v));
  const trend = recent != null && before != null ? recent - before : null;
  const ratio = chronic > 0 ? acute / chronic : null;

  let key, label, why;
  if (!runs.length) { key = 'none'; label = 'No data'; why = 'No runs have synced from your Garmin yet.'; }
  else if (lastRun >= 14) { key = 'detrain'; label = 'Detraining'; why = `No run for ${lastRun} days. Aerobic fitness starts slipping after ~2 weeks off.`; }
  else if (firstRun < 21) { key = 'base'; label = 'Building a baseline'; why = `Only ${firstRun + 1} day${firstRun ? "s" : ""} of runs synced. Status gets reliable after 3–4 weeks of data.`; }
  else if (chronic < 30) { key = 'detrain'; label = 'Detraining'; why = 'Your training load is too low to hold, let alone build, fitness.'; }
  else if (ratio > 1.5) { key = 'over'; label = 'Overreaching'; why = `This week is ${Math.round(ratio * 100)}% of your usual load — injury risk is up. Back off a little.`; }
  else if (ratio < 0.7) { key = 'detrain'; label = 'Detraining'; why = `This week is only ${Math.round(ratio * 100)}% of your usual load.`; }
  else if (trend != null && trend >= 0.3) { key = 'prod'; label = 'Productive'; why = 'Load is steady and your fitness is going up.'; }
  else if (trend != null && trend <= -0.5) { key = 'unprod'; label = 'Unproductive'; why = 'You are training but fitness is dropping — sleep, heat, stress or too much intensity.'; }
  else if (ratio >= 1.05) { key = 'prod'; label = 'Building'; why = 'Load is going up. Fitness gains show up in 2–4 weeks.'; }
  else { key = 'maint'; label = 'Maintaining'; why = 'Enough to hold fitness, not enough to improve it.'; }
  return { key, label, why, acute: Math.round(acute), chronic: Math.round(chronic), ratio, trend, lastRun };
}

// ── goal ETA ──
// Realistic VDOT gain per month for a newer runner, driven by weekly volume, with
// diminishing returns as fitness rises. If you have 6+ weeks of data, your measured
// trend is blended in.
export function monthlyGain(vdot, weeklyKm) {
  const base = Math.min(1.4, Math.max(0.15, 0.15 + 0.035 * weeklyKm));
  const level = vdot < 35 ? 1 : vdot < 42 ? 0.65 : 0.35;
  return base * level;
}
export function goalEta(pred, status, today, raceIso) {
  if (!pred) return null;
  // endurance gap is converted into the VDOT you'd need to "cover" it
  // At today's volume the endurance gap still counts against you; if you build to ~30 km/wk
  // with long runs of 16+ km it disappears, so that scenario only needs the pure VDOT.
  const needV = vdotFromRace(GOAL.dist, GOAL.sec / pred.endF), need30 = GOAL_VDOT;
  const gap = needV - pred.v, gap30 = Math.max(0, need30 - pred.v);
  const daysToRace = raceIso ? Math.round((toMs(raceIso) - toMs(today)) / DAY) : null;
  if (gap <= 0) return { done: true, gap, needV, daysToRace };
  const rate = (w) => {
    let g = monthlyGain(pred.v, w);
    if (status.trend != null && pred.nHr + pred.nEff >= 6) g = 0.6 * g + 0.4 * Math.max(0, status.trend * (30 / 28));
    return Math.max(0.15, g);
  };
  const now = gap / rate(pred.vol.weeklyKm);                      // months at current volume
  const at30 = gap30 / rate(Math.max(30, pred.vol.weeklyKm));        // months if you build to 30 km/wk
  const months = { now, at30 };
  const eta = m => { const d = new Date(toMs(today) + m * 30.4 * DAY); return d.toISOString().slice(0, 10); };
  return { done: false, gap, gap30, needV, need30, months, etaNow: eta(now), eta30: eta(at30), daysToRace };
}

export const fmtTime = s => {
  if (s == null) return '–';
  s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
};
export const fmtPaceS = (sec, meters) => { const p = Math.round(sec / (meters / 1000)); return `${Math.floor(p / 60)}:${String(p % 60).padStart(2, '0')}/km`; };
export const DIST = { FIVEK, TENK, HM };
