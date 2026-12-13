// Lift — a phone-only progressive overload tracker.
// All data lives on this device (IndexedDB). Optional sync to your own Google
// Drive through a Google Apps Script web app (see google-apps-script/Code.gs).
import { nextExerciseTargets, setPerformance, deloadAdvice, estimateOneRepMax } from './algorithm.js';
import { LIBRARY } from './library.js';
import { EX_GUIDE, restFor, runGuide, LIFT_WARMUP } from './guide.js';
import { predict, trainingStatus, goalEta, hrProfile, raceSec, GOAL_VDOT, fmtTime, fmtPaceS, DIST } from './predictor.js';

const APP_VERSION = '1.7.1';
const LB = 2.20462;
const $main = document.getElementById('main');

// ───────────────────────── storage (IndexedDB) ─────────────────────────
let _db;
function idb() {
  if (_db) return Promise.resolve(_db);
  return new Promise((res, rej) => {
    const r = indexedDB.open('lift-phone', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => { _db = r.result; res(_db); };
    r.onerror = () => rej(r.error);
  });
}
async function kvGet(k) {
  const db = await idb();
  return new Promise((res, rej) => {
    const q = db.transaction('kv').objectStore('kv').get(k);
    q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
  });
}
async function kvSet(k, v) {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(v, k);
    tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error);
  });
}

// ───────────────────────── state ─────────────────────────
// S (synced):  exercises, plans, targets, sessions — every record has id + u (updated ms);
//              deleted records stay as tombstones { id, deleted: true, u } so deletes sync.
// CFG (this device only): unit, rest, syncUrl, syncKey, lastSync, syncState, syncMsg
let S, CFG;
const UI = { tab: 'today', view: null, arg: null, filter: 'all', q: '', recap: null, wk: 0, open: {} };

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
const live = arr => arr.filter(r => !r.deleted);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function localDate(d = new Date()) {
  const z = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}
function fmtDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

function freshState() {
  return {
    exercises: LIBRARY.map(e => ({ id: 'lib-' + slug(e.name), ...e, custom: false, u: 0 })),
    plans: [], targets: [], sessions: [], schedule: [], checks: [], runs: [],
  };
}

async function load() {
  S = (await kvGet('state')) || freshState();
  CFG = Object.assign({ unit: 'kg', rest: 90, syncUrl: '', syncKey: '', lastSync: 0, syncState: 'off', syncMsg: '', dirty: false },
    (await kvGet('cfg')) || {});
  // Library additions in future versions
  for (const e of LIBRARY) {
    const id = 'lib-' + slug(e.name);
    if (!S.exercises.some(x => x.id === id)) S.exercises.push({ id, ...e, custom: false, u: 0 });
  }
  S.schedule ||= []; S.checks ||= []; S.runs ||= []; S.paces ||= []; S.efforts ||= []; S.profile ||= [];
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
}
let saveTimer;
async function save({ sync = true } = {}) {
  await kvSet('state', S);
  if (sync) { CFG.dirty = true; scheduleSync(); }
  await kvSet('cfg', CFG);
}
const saveCfg = () => kvSet('cfg', CFG);

function put(coll, rec) {
  rec.u = Date.now();
  const arr = S[coll], i = arr.findIndex(r => r.id === rec.id);
  if (i >= 0) arr[i] = rec; else arr.push(rec);
  return rec;
}
function del(coll, id) { put(coll, { id, deleted: true }); }
const byId = (coll, id) => S[coll].find(r => r.id === id && !r.deleted);
const getEx = id => byId('exercises', id);
const activePlan = () => live(S.plans).filter(p => p.active).sort((a, b) => b.u - a.u)[0] || null;
const targetKey = (planId, exId) => `${planId}:${exId}`;
const getTargets = (planId, exId) => byId('targets', targetKey(planId, exId))?.sets || null;
const setTargets = (planId, exId, sets) => put('targets', { id: targetKey(planId, exId), sets });
const activeSession = () => live(S.sessions).find(s => s.status === 'active') || null;
const doneSessions = () => live(S.sessions).filter(s => s.status === 'done').sort((a, b) => (b.end || 0) - (a.end || 0));

// ───────────────────────── units ─────────────────────────
const toDisp = kg => kg == null ? null : (CFG.unit === 'lb' ? Math.round(kg * LB * 10) / 10 : Math.round(kg * 100) / 100);
const fromDisp = v => { if (v == null) return null; v = String(v).trim().replace(',', '.'); if (v === '' || isNaN(v)) return null; return CFG.unit === 'lb' ? Number(v) / LB : Number(v); };
const fmtW = kg => kg == null ? '—' : `${toDisp(kg)}`;
const U = () => CFG.unit;
function fmtSet(t, ex) {
  if (!t) return '—';
  if (ex?.equip === 'bodyweight') return `${t.reps} reps`;
  return t.weight == null ? `${t.reps} reps` : `${fmtW(t.weight)} × ${t.reps}`;
}

// ───────────────────────── progression ─────────────────────────
function priorSessions(planId, exId, before) {
  return doneSessions().filter(s => s.planId === planId && s.id !== before?.id
    && (before?.start == null || (s.end || 0) <= before.start)
    && s.entries.some(e => e.exId === exId));
}
function volumeRatio(entry) {
  let a = 0, t = 0;
  for (const s of entry?.sets || []) {
    if (!s.done) continue;
    a += (s.weight || 0) * s.reps;
    if (s.t?.weight > 0) t += s.t.weight * s.t.reps;
  }
  return t > 0 ? a / t : null;
}
// Same rule as FitnessTrack: two straight beats → fast, two straight shortfalls → slow.
function tempoInfo(planId, exId, before, repsOnly) {
  if (repsOnly) return { tempo: 'normal', known: false };
  const ratios = priorSessions(planId, exId, before).slice(0, 2)
    .map(s => volumeRatio(s.entries.find(e => e.exId === exId))).filter(r => r != null);
  if (ratios.length < 2) return { tempo: 'normal', known: false };
  if (ratios.every(r => r > 1.02)) return { tempo: 'fast', known: true };
  if (ratios.every(r => r < 0.98)) return { tempo: 'slow', known: true };
  return { tempo: 'normal', known: true };
}
function progressEntry(sess, entry) {
  const ex = getEx(entry.exId) || entry.snap;
  const repMin = ex.repMin, repMax = ex.repMax, repsOnly = ex.equip === 'bodyweight';
  const tempo = tempoInfo(sess.planId, entry.exId, sess, repsOnly).tempo;
  const prev = priorSessions(sess.planId, entry.exId, sess)[0]?.entries.find(e => e.exId === entry.exId);
  const setData = entry.sets.map((s, i) => ({
    set_num: i + 1,
    target: { weight: s.t.weight, reps: s.t.reps },
    logged: s.done ? { weight_used: s.weight, reps_done: s.reps, skipped: false } : s.skipped ? { skipped: true } : null,
    priorFloorMiss: !!(prev?.sets[i]?.done && prev.sets[i].reps < repMin),
  }));
  const next = nextExerciseTargets(setData, { repMin, repMax, increment: ex.inc || 2.5, equipment: ex.equip, tempo })
    .map(n => ({ weight: n.weight ?? null, reps: n.reps }));
  // Bodyweight escape hatch: every set at the ceiling → add a set (max 6).
  const anyDone = setData.some(s => s.logged && !s.logged.skipped);
  if (repsOnly && anyDone && next.length < 6 && setData.every(s => s.logged && (s.logged.skipped || s.logged.reps_done >= repMax)))
    next.push({ weight: next.at(-1)?.weight ?? null, reps: repMin });
  return { next, tempo };
}
function bestE1rm(entry) {
  let best = null;
  for (const s of entry.sets) if (s.done && s.weight > 0) {
    const e = estimateOneRepMax(s.weight, s.reps);
    if (e != null && (best == null || e > best)) best = e;
  }
  return best;
}
function deloadFor(plan) {
  if (!plan) return null;
  const exIds = [...new Set(plan.days.flatMap(d => d.items.map(i => i.exId)))];
  const lifts = exIds.map(id => {
    const ex = getEx(id); if (!ex) return null;
    const t = tempoInfo(plan.id, id, null, ex.equip === 'bodyweight');
    return { name: ex.name, ...t };
  }).filter(Boolean);
  return deloadAdvice(lifts);
}

// ───────────────────────── session flow ─────────────────────────
function startSession(plan, day) {
  const entries = day.items.map(item => {
    const ex = getEx(item.exId); if (!ex) return null;
    const tg = getTargets(plan.id, item.exId) || [];
    const n = item.sets;
    const sets = [];
    for (let i = 0; i < n; i++) {
      const t = tg[i] || tg.at(-1) || { weight: null, reps: ex.repMin };
      sets.push({ t: { ...t }, weight: ex.equip === 'bodyweight' ? (t.weight ?? 0) : t.weight, reps: t.reps, done: false, skipped: false });
    }
    return { exId: ex.id, name: ex.name, snap: { equip: ex.equip, repMin: ex.repMin, repMax: ex.repMax, inc: ex.inc }, sets };
  }).filter(Boolean);
  put('sessions', { id: uid(), planId: plan.id, planName: plan.name, dayId: day.id, dayName: day.name,
    date: localDate(), start: Date.now(), end: null, status: 'active', entries });
  save(); go('today');
}
function finishSession(sess) {
  const prior = doneSessions();
  const recap = [];
  const plan = byId('plans', sess.planId);
  for (const entry of sess.entries) {
    const ex = getEx(entry.exId) || entry.snap;
    const { next, tempo } = progressEntry(sess, entry);
    const anyLogged = entry.sets.some(s => s.done);
    if (anyLogged) {
      setTargets(sess.planId, entry.exId, next);
      // keep the plan's set count in step with an added bodyweight set
      if (plan) for (const d of plan.days) for (const it of d.items)
        if (it.exId === entry.exId && next.length > it.sets) it.sets = next.length;
    }
    const e1 = bestE1rm(entry);
    let pr = false;
    if (e1 != null) {
      const before = prior.flatMap(s => s.entries.filter(e => e.exId === entry.exId)).map(bestE1rm).filter(v => v != null);
      pr = before.length > 0 && e1 > Math.max(...before);
    }
    recap.push({ name: entry.name, ex, sets: entry.sets, next: anyLogged ? next : null, tempo, pr, e1 });
  }
  if (plan) put('plans', plan);
  sess.status = 'done'; sess.end = Date.now();
  put('sessions', sess);
  save();
  UI.recap = { sess: sess.id, items: recap };
  stopTimer();
  celebrate(`Workout logged! 🔥 ${streakInfo().current}-day streak`);
  go('today', 'recap');
  syncNow();
}

// ───────────────────────── rest timer ─────────────────────────
// iOS freezes a web app's JavaScript when the phone locks or the app is backgrounded,
// so the timer is built to survive that:
//  • the screen is kept awake (Wake Lock) for the whole workout, so the phone doesn't auto-lock;
//  • the end time is a timestamp saved to storage, so after unlocking / reopening the countdown is
//    still exact (it never "pauses");
//  • when rest ends it beeps and flashes; if the end passed while you were away, it beeps as soon
//    as you come back.
let timerInt = null, timerEnd = 0, timerBeeped = false;
const $timer = document.getElementById('timer');
const TKEY = 'lift-rest-end';

// ── sound (iOS only allows audio that was unlocked by a tap) ──
let actx = null;
function unlockAudio() {
  try {
    if (!actx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      // 'transient' = a short alert that ducks your music instead of stopping it
      try { if (navigator.audioSession) navigator.audioSession.type = 'transient'; } catch {}
      actx = new AC();
    }
    if (actx.state !== 'running') actx.resume();
  } catch {}
}
function beep() {
  if (!actx) return;
  try {
    if (actx.state !== 'running') actx.resume();
    const t0 = actx.currentTime + 0.05;
    [0, 0.25, 0.5].forEach((dt, i) => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = 'sine'; o.frequency.value = i === 2 ? 1320 : 880;
      g.gain.setValueAtTime(0.0001, t0 + dt);
      g.gain.exponentialRampToValueAtTime(0.6, t0 + dt + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.18);
      o.connect(g).connect(actx.destination); o.start(t0 + dt); o.stop(t0 + dt + 0.2);
    });
  } catch {}
  navigator.vibrate?.([200, 100, 200]); // Android only; iPhone ignores it
}
document.addEventListener('pointerdown', unlockAudio, { capture: true });

// ── keep the screen on during a workout ──
let wakeLock = null;
async function syncWakeLock() {
  const want = !!activeSession() && document.visibilityState === 'visible';
  try {
    if (want && !wakeLock && 'wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!want && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { wakeLock = null; }
}

function tickTimer() {
  const left = Math.ceil((timerEnd - Date.now()) / 1000);
  $timer.hidden = false;
  $timer.classList.toggle('over', left <= 0);
  $timer.textContent = left > 0 ? `Rest ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}  ✕` : `Rest done — go!  ✕`;
  if (left <= 0 && !timerBeeped) {
    timerBeeped = true; beep();
    document.body.classList.add('flash'); setTimeout(() => document.body.classList.remove('flash'), 1200);
  }
  if (left < -60) stopTimer();
}
function runTimer(end, beeped = false) {
  timerEnd = end; timerBeeped = beeped;
  clearInterval(timerInt);
  tickTimer(); timerInt = setInterval(tickTimer, 250);
}
function startTimer() {
  if (!CFG.rest) return;
  unlockAudio();
  const end = Date.now() + CFG.rest * 1000;
  try { localStorage.setItem(TKEY, String(end)); } catch {}
  runTimer(end);
}
function stopTimer() {
  clearInterval(timerInt); timerInt = null; $timer.hidden = true; timerEnd = 0;
  try { localStorage.removeItem(TKEY); } catch {}
}
// Pick the timer back up after the app was reloaded or iOS killed it in the background.
function resumeTimer() {
  let end = 0; try { end = +localStorage.getItem(TKEY) || 0; } catch {}
  if (!end || !activeSession() || Date.now() - end > 60000) { if (end) stopTimer(); return; }
  runTimer(end);
}
$timer.onclick = stopTimer;

// ───────────────────────── rendering ─────────────────────────
function go(tab, view = null, arg = null) {
  UI.tab = tab; UI.view = view; UI.arg = arg;
  render(); window.scrollTo(0, 0);
}
function render() {
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === UI.tab));
  const views = { today: renderToday, run: renderRun, week: renderWeek, progress: renderProgress, plans: renderPlans, history: renderHistory, settings: renderSettings };
  $main.innerHTML = views[UI.tab]();
  renderSyncPill();
  syncWakeLock();
}

// ───────────────────────── tap-to-expand guides ─────────────────────────
const isOpen = k => !!UI.open[k];
const chev = k => `<span class="chev">${isOpen(k) ? '▴' : '▾'}</span>`;
function exCue(ex) {
  const g = EX_GUIDE[ex.name];
  return g ? `<ol class="cue">${g.map(l => `<li>${esc(l)}</li>`).join('')}</ol>`
    : '<p class="muted small" style="margin:4px 0">No how-to for this custom exercise yet.</p>';
}
function exTargetLine(plan, item, ex) {
  const n = item.sets, tg = getTargets(plan.id, item.exId) || [];
  const sets = Array.from({ length: n }, (_, i) => tg[i] || tg.at(-1) || null);
  if (ex.equip === 'bodyweight') return `${n} sets × ${sets[0]?.reps ?? ex.repMin} reps`;
  if (!sets[0] || sets[0].weight == null)
    return `${n} sets × ${ex.repMin}–${ex.repMax} reps · first time: pick a weight you can lift ${ex.repMin} times with 2 reps left`;
  const txt = sets.map(t => fmtSet(t, ex));
  return new Set(txt).size === 1 ? `${n} sets × ${txt[0]}` : txt.join(' · ');
}
// Full breakdown of one plan day: warm-up, then each exercise with today's targets, rest and form cues.
function dayBreakdown(plan, day) {
  if (!day.items.length) return '<p class="muted small">No exercises in this day yet.</p>';
  return `<div class="expand">
    <div class="sub">Warm-up</div><ol class="cue">${LIFT_WARMUP.map(l => `<li>${esc(l)}</li>`).join('')}</ol>
    ${day.items.map((item, i) => {
      const ex = getEx(item.exId); if (!ex) return '';
      return `<div class="exg"><div class="row between"><b>${i + 1}. ${esc(ex.name)}</b><span class="muted small">rest ${restFor(ex)}</span></div>
        <div class="tgt">${esc(exTargetLine(plan, item, ex))}</div>${exCue(ex)}</div>`;
    }).join('')}
    <p class="muted small" style="margin:6px 0 0">Log every set in the app — the next session's weights are set from what you actually did.</p></div>`;
}
function liftDetail(it) {
  const p = activePlan(), day = p && p.days.find(x => x.name === it.dayName);
  if (!day) return `<div class="expand"><p class="muted small">No day called "${esc(it.dayName || it.title)}" in your active plan.</p></div>`;
  return dayBreakdown(p, day);
}
function runDetail(it) {
  const g = runGuide(it), pc = byId('paces', 'current'), pace = g.pace && pc?.[g.pace];
  return `<div class="expand">
    <div class="sub">${esc(g.name)}${it.km ? ` · ${fmtKm(it.km)} km` : ''}${pace ? ` · target ${esc(pace)}` : ''}</div>
    ${it.detail ? `<p class="small" style="margin:4px 0">${esc(it.detail)}</p>` : ''}
    <ol class="cue">${g.steps.map(l => `<li>${esc(l)}</li>`).join('')}</ol>
    <p class="muted small" style="margin:6px 0 0">Record it on your Garmin — it lands here after the watch syncs.</p></div>`;
}

function renderToday() {
  if (UI.view === 'recap' && UI.recap) return renderRecap();
  const sess = activeSession();
  if (sess) return renderSession(sess);
  const plan = activePlan();
  setTitle('Workout');
  if (!plan) return `<div class="empty"><p>No active plan yet.</p>
    <button class="primary" data-action="new-plan">Create a plan</button>
    <p class="small">or <button class="ghost" data-action="template">start from a template</button></p></div>`;
  // Suggest the day after the most recently completed one
  const last = doneSessions().find(s => s.planId === plan.id);
  const idx = last ? plan.days.findIndex(d => d.id === last.dayId) : -1;
  const next = plan.days.length ? plan.days[(idx + 1) % plan.days.length] : null;
  const dl = deloadFor(plan);
  return `${comingUp()}
    <p class="muted small">Active plan</p><h2 style="margin-top:0">${esc(plan.name)}</h2>
    ${dl?.suggest ? `<div class="banner">⚠️ ${dl.slow} of ${dl.judged} lifts have come up short two sessions running (${esc(dl.slow_lifts.join(', '))}). Consider a lighter deload week.</div>` : ''}
    ${plan.days.length === 0 ? `<div class="empty">This plan has no days. <button class="ghost" data-action="edit-plan" data-id="${plan.id}">Edit plan</button></div>` : ''}
    ${plan.days.map(d => {
      const lastDone = doneSessions().find(s => s.planId === plan.id && s.dayId === d.id);
      return `<div class="card">
        <div class="row between"><h3>${esc(d.name)}</h3>${d === next ? '<span class="badge">Up next</span>' : ''}</div>
        <div class="tap" data-action="toggle-open" data-key="day:${d.id}"><p class="muted small" style="margin:4px 0">${d.items.map(i => esc(getEx(i.exId)?.name || '?')).join(' · ') || 'No exercises'} ${chev('day:' + d.id)}</p></div>
        ${isOpen('day:' + d.id) ? dayBreakdown(plan, d) : ''}
        <div class="row between"><span class="muted small">${lastDone ? 'Last: ' + fmtDate(lastDone.date) : 'Not done yet'}</span>
        <button class="${d === next ? 'primary' : ''}" data-action="start" data-day="${d.id}" ${d.items.length ? '' : 'disabled'}>Start</button></div>
      </div>`;
    }).join('')}`;
}

function renderSession(sess) {
  setTitle(sess.dayName);
  const mins = Math.round((Date.now() - sess.start) / 60000);
  return `<p class="muted small">${esc(sess.planName)} · started ${mins} min ago · weights in ${U()}</p>
  ${sess.entries.map((e, ei) => {
    const ex = getEx(e.exId) || e.snap;
    const bw = ex.equip === 'bodyweight';
    const prev = priorSessions(sess.planId, e.exId, sess)[0]?.entries.find(x => x.exId === e.exId);
    const prevTxt = prev ? prev.sets.filter(s => s.done).map(s => fmtSet({ weight: s.weight, reps: s.reps }, ex)).join(', ') : '';
    return `<div class="card">
      <div class="row between"><h3>${esc(e.name)}</h3><span class="row"><button class="ghost sm" data-action="toggle-open" data-key="how:${ei}">How ${chev('how:' + ei)}</button><span class="badge">${ex.repMin}–${ex.repMax} reps</span></span></div>
      ${isOpen('how:' + ei) ? `<div class="expand">${exCue(ex)}<p class="muted small" style="margin:4px 0 0">Rest ${restFor(ex)} between sets.</p></div>` : ''}
      ${prevTxt ? `<p class="muted small" style="margin:4px 0 0">Last time: ${prevTxt}</p>` : ''}
      ${e.sets.map((s, si) => {
        const g = s.done ? setPerformance(s.t.reps, s.reps) : null;
        const glyph = g === 'up' ? '<b class="glyph-up">▲</b>' : g === 'met' ? '<b class="glyph-met">=</b>' : g === 'down' ? '<b class="glyph-down">▼</b>' : '';
        if (s.done || s.skipped) return `<div class="set ${s.done ? 'done' : 'skipped'}">
          <div class="n">${si + 1}</div>
          <div>${s.skipped ? '<span class="muted">Skipped</span>' : `<b>${bw ? '' : fmtW(s.weight) + ' ' + U() + ' × '}${s.reps}</b> ${glyph}`}
            <div class="target">target ${fmtSet(s.t, ex)}</div></div>
          <button class="ghost sm" data-action="undo-set" data-e="${ei}" data-s="${si}">Edit</button></div>`;
        return `<div class="set"><div class="n">${si + 1}</div>
          <div><div class="inputs">
            ${bw ? '' : `<input class="num" inputmode="decimal" data-field="weight" data-e="${ei}" data-s="${si}" value="${s.weight == null ? '' : toDisp(s.weight)}" placeholder="${U()}"><span class="x">×</span>`}
            <input class="num" inputmode="numeric" data-field="reps" data-e="${ei}" data-s="${si}" value="${s.reps ?? ''}" placeholder="reps">
          </div><div class="target">target ${fmtSet(s.t, ex)}</div></div>
          <div class="row"><button class="ghost sm" data-action="skip-set" data-e="${ei}" data-s="${si}">Skip</button>
          <button class="good sm" data-action="log-set" data-e="${ei}" data-s="${si}">✓</button></div></div>`;
      }).join('')}
    </div>`;
  }).join('')}
  <button class="primary block" data-action="finish">Finish workout</button>
  <button class="danger block" data-action="discard">Discard workout</button>`;
}

function renderRecap() {
  setTitle('Workout done 💪');
  return `<p class="muted">Next session's targets were set automatically from what you logged.</p>
  ${UI.recap.items.map(r => `<div class="card">
    <div class="row between"><h3>${esc(r.name)}</h3><span>${r.pr ? '<span class="badge good">🏆 PR</span> ' : ''}${r.tempo !== 'normal' ? `<span class="badge ${r.tempo === 'slow' ? 'warn' : 'good'}">pace: ${r.tempo}</span>` : ''}</span></div>
    <p class="small" style="margin:6px 0">${r.sets.map(s => {
      if (s.skipped || !s.done) return '<span class="muted">skip</span>';
      const g = setPerformance(s.t.reps, s.reps);
      return `${fmtSet({ weight: s.weight, reps: s.reps }, r.ex)} <span class="glyph-${g}">${g === 'up' ? '▲' : g === 'met' ? '=' : '▼'}</span>`;
    }).join(' · ')}</p>
    <p class="small muted" style="margin:0">${r.next ? 'Next: ' + r.next.map(t => fmtSet(t, r.ex)).join(' · ') : 'Not logged — targets unchanged'}</p>
  </div>`).join('')}
  <button class="primary block" data-action="recap-done">Done</button>`;
}

function renderPlans() {
  if (UI.view === 'plan') return renderPlanEditor(byId('plans', UI.arg));
  if (UI.view === 'pick') return renderPicker();
  if (UI.view === 'exedit') return renderExEdit();
  setTitle('Plans');
  const plans = live(S.plans);
  return `${plans.length ? '' : '<div class="empty">No plans yet.</div>'}
  ${plans.map(p => `<div class="card"><div class="row between">
      <div class="grow" data-action="edit-plan" data-id="${p.id}"><h3>${esc(p.name)}</h3>
      <span class="muted small">${p.days.length} day${p.days.length === 1 ? '' : 's'} · ${p.days.reduce((n, d) => n + d.items.length, 0)} exercises</span></div>
      ${p.active ? '<span class="badge good">Active</span>' : `<button class="sm" data-action="activate" data-id="${p.id}">Make active</button>`}
    </div></div>`).join('')}
  <button class="primary block" data-action="new-plan">+ New plan</button>
  <button class="block" data-action="template">+ From template (3-day full body)</button>
  <button class="block" data-action="template" data-kind="upperlower">+ From template (4-day upper/lower)</button>
  <button class="block" data-action="exercises">Exercise library</button>`;
}

function renderPlanEditor(p) {
  if (!p) { UI.view = null; return renderPlans(); }
  setTitle('Edit plan');
  return `<button class="ghost" data-action="back-plans">‹ Plans</button>
  <div class="row between"><h2>${esc(p.name)}</h2><button class="ghost sm" data-action="rename-plan" data-id="${p.id}">Rename</button></div>
  ${p.active ? '' : `<button class="sm" data-action="activate" data-id="${p.id}">Make active</button>`}
  ${p.days.map((d, di) => `<div class="card">
    <div class="row between"><h3>${esc(d.name)}</h3><span>
      <button class="ghost sm" data-action="rename-day" data-d="${di}">Rename</button>
      <button class="ghost sm" data-action="del-day" data-d="${di}">Delete</button></span></div>
    ${d.items.map((it, ii) => {
      const ex = getEx(it.exId);
      const tg = getTargets(p.id, it.exId);
      return `<div class="list-item">
        <div class="grow"><div>${esc(ex?.name || 'Deleted exercise')}</div>
          <div class="muted small">${tg ? 'next: ' + fmtSet(tg[0], ex) : 'no starting weight'} · ${ex?.repMin}–${ex?.repMax} reps
            <button class="ghost sm" data-action="set-start" data-d="${di}" data-i="${ii}">${ex?.equip === 'bodyweight' ? '' : 'set weight'}</button></div></div>
        <div class="stepper"><button data-action="sets-" data-d="${di}" data-i="${ii}">−</button><span>${it.sets}×</span><button data-action="sets+" data-d="${di}" data-i="${ii}">+</button></div>
        <div style="display:flex;flex-direction:column"><button class="ghost sm" data-action="up" data-d="${di}" data-i="${ii}">↑</button>
        <button class="ghost sm" data-action="rm-item" data-d="${di}" data-i="${ii}">✕</button></div>
      </div>`;
    }).join('')}
    <button class="block sm" data-action="add-ex" data-d="${di}">+ Add exercise</button>
  </div>`).join('')}
  <button class="primary block" data-action="add-day">+ Add day</button>
  <button class="danger block" data-action="del-plan" data-id="${p.id}">Delete plan</button>`;
}

const MUSCLES = ['all', 'chest', 'back', 'shoulders', 'biceps', 'triceps', 'legs', 'core'];
function renderPicker() {
  const picking = !!UI.arg;
  setTitle(picking ? 'Add exercise' : 'Exercises');
  const q = UI.q.toLowerCase();
  const list = live(S.exercises).filter(e => (UI.filter === 'all' || e.muscle === UI.filter) && e.name.toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name));
  return `<button class="ghost" data-action="${picking ? 'back-plan' : 'back-plans'}">‹ Back</button>
  <input id="search" placeholder="Search exercises" value="${esc(UI.q)}" autocomplete="off">
  <div class="chips">${MUSCLES.map(m => `<button class="${UI.filter === m ? 'on' : ''}" data-action="filter" data-m="${m}">${m}</button>`).join('')}</div>
  <div class="card" id="exlist">${list.map(e => `<div class="list-item">
    <div class="grow" ${picking ? `data-action="pick" data-id="${e.id}"` : ''}><div>${esc(e.name)}${e.custom ? ' <span class="badge">custom</span>' : ''}</div>
    <div class="muted small">${e.muscle} · ${e.equip} · ${e.repMin}–${e.repMax} reps${e.equip === 'bodyweight' ? '' : ` · +${fmtW(e.inc)} ${U()}`}</div></div>
    ${picking ? `<button class="primary sm" data-action="pick" data-id="${e.id}">Add</button>` : ''}
    <button class="ghost sm" data-action="edit-ex" data-id="${e.id}">✎</button></div>`).join('') || '<p class="muted">No matches.</p>'}</div>
  <button class="block" data-action="new-ex">+ Custom exercise</button>`;
}

function renderExEdit() {
  const e = UI.arg2 ? getEx(UI.arg2) : { name: '', muscle: 'chest', equip: 'dumbbell', inc: 1, repMin: 8, repMax: 12, custom: true };
  setTitle(UI.arg2 ? 'Edit exercise' : 'New exercise');
  const opt = (list, v) => list.map(x => `<option ${x === v ? 'selected' : ''}>${x}</option>`).join('');
  return `<button class="ghost" data-action="back-pick">‹ Back</button>
  <div class="card">
    <label>Name</label><input id="f-name" value="${esc(e.name)}" ${e.custom ? '' : 'disabled'}>
    <label>Muscle group</label><select id="f-muscle">${opt(MUSCLES.slice(1), e.muscle)}</select>
    <label>Equipment</label><select id="f-equip">${opt(['barbell', 'dumbbell', 'cable', 'machine', 'bodyweight'], e.equip)}</select>
    <div class="row"><div class="grow"><label>Rep range min</label><input id="f-min" inputmode="numeric" value="${e.repMin}"></div>
    <div class="grow"><label>Rep range max</label><input id="f-max" inputmode="numeric" value="${e.repMax}"></div></div>
    <label>Weight increment (${U()})</label><input id="f-inc" inputmode="decimal" value="${toDisp(e.inc)}">
    <p class="muted small">When every rep of a set hits the max, the weight goes up by this step (capped at 10% of the working weight) and reps reset to the min.</p>
  </div>
  <button class="primary block" data-action="save-ex">Save</button>
  ${UI.arg2 && e.custom ? `<button class="danger block" data-action="del-ex">Delete exercise</button>` : ''}`;
}

function renderHistory() {
  if (UI.view === 'session') return renderSessionDetail(byId('sessions', UI.arg));
  if (UI.view === 'exchart') return renderExChart(UI.arg);
  setTitle('History');
  const ss = doneSessions();
  if (!ss.length) return '<div class="empty">No workouts logged yet.</div>';
  const exIds = [...new Set(ss.flatMap(s => s.entries.filter(e => e.sets.some(x => x.done)).map(e => e.exId)))];
  return `<div class="chips">${['sessions', 'exercises'].map(m => `<button class="${(UI.filter2 || 'sessions') === m ? 'on' : ''}" data-action="hfilter" data-m="${m}">${m}</button>`).join('')}</div>
  ${(UI.filter2 || 'sessions') === 'sessions'
    ? `<div class="card">${ss.map(s => {
        const vol = s.entries.reduce((n, e) => n + e.sets.reduce((m, x) => m + (x.done ? (x.weight || 0) * x.reps : 0), 0), 0);
        const sets = s.entries.reduce((n, e) => n + e.sets.filter(x => x.done).length, 0);
        return `<div class="list-item" data-action="open-session" data-id="${s.id}"><div class="grow">
          <div><b>${esc(s.dayName)}</b> <span class="muted small">${esc(s.planName)}</span></div>
          <div class="muted small">${fmtDate(s.date)} · ${sets} sets · ${Math.round(toDisp(vol))} ${U()} volume</div></div><span class="muted">›</span></div>`;
      }).join('')}</div>`
    : `<div class="card">${exIds.map(id => `<div class="list-item" data-action="open-ex" data-id="${id}"><div class="grow">${esc(getEx(id)?.name || ss.flatMap(s => s.entries).find(e => e.exId === id)?.name)}</div><span class="muted">›</span></div>`).join('')}</div>`}`;
}

function renderSessionDetail(s) {
  if (!s) { UI.view = null; return renderHistory(); }
  setTitle(s.dayName);
  return `<button class="ghost" data-action="back-history">‹ History</button>
  <p class="muted">${esc(s.planName)} · ${fmtDate(s.date)} · ${Math.round(((s.end || s.start) - s.start) / 60000)} min</p>
  ${s.entries.map(e => {
    const ex = getEx(e.exId) || e.snap;
    return `<div class="card"><h3>${esc(e.name)}</h3><p class="small" style="margin:6px 0 0">${e.sets.map(x => x.done ? fmtSet({ weight: x.weight, reps: x.reps }, ex) : '<span class="muted">skip</span>').join(' · ')}</p></div>`;
  }).join('')}
  <button class="danger block" data-action="del-session" data-id="${s.id}">Delete this workout</button>`;
}

function renderExChart(exId) {
  const ex = getEx(exId) || {};
  const pts = doneSessions().slice().reverse().map(s => {
    const e = s.entries.find(x => x.exId === exId);
    if (!e || !e.sets.some(x => x.done)) return null;
    const bw = (ex.equip || e.snap?.equip) === 'bodyweight';
    const val = bw ? Math.max(...e.sets.filter(x => x.done).map(x => x.reps)) : bestE1rm(e);
    const top = Math.max(...e.sets.filter(x => x.done).map(x => x.weight || 0));
    return val == null ? null : { date: s.date, val: bw ? val : toDisp(val), top: toDisp(top), sets: e.sets };
  }).filter(Boolean);
  const bw = ex.equip === 'bodyweight';
  setTitle(ex.name || 'Exercise');
  return `<button class="ghost" data-action="back-history">‹ History</button>
  <h2>${esc(ex.name)}</h2><p class="muted small">${bw ? 'Best set (reps)' : `Estimated 1-rep max (${U()}, Epley)`}</p>
  ${lineChart(pts.map(p => p.val))}
  <div class="card">${pts.slice().reverse().map(p => `<div class="list-item"><div class="grow">${fmtDate(p.date)}<div class="muted small">${p.sets.filter(x => x.done).map(x => fmtSet({ weight: x.weight, reps: x.reps }, ex)).join(' · ')}</div></div><b>${p.val}</b></div>`).join('')}</div>`;
}
function lineChart(vals) {
  if (vals.length < 2) return '<p class="muted small">Log this exercise at least twice to see a trend.</p>';
  const W = 320, H = 150, P = 24, min = Math.min(...vals), max = Math.max(...vals), span = (max - min) || 1;
  const xy = vals.map((v, i) => [P + i * (W - 2 * P) / (vals.length - 1), H - P - (v - min) / span * (H - 2 * P)]);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}">
    <polyline fill="none" stroke="#4f8cff" stroke-width="2.5" points="${xy.map(p => p.join(',')).join(' ')}"/>
    ${xy.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="#4f8cff"/>`).join('')}
    <text x="6" y="16" fill="#9aa3b2" font-size="11">${max}</text><text x="6" y="${H - 6}" fill="#9aa3b2" font-size="11">${min}</text></svg>`;
}

function renderSettings() {
  setTitle('Settings');
  const last = CFG.lastSync ? new Date(CFG.lastSync).toLocaleString() : 'never';
  return `<div class="card"><h3>Units & timer</h3>
    <div class="chips">${['kg', 'lb'].map(u => `<button class="${CFG.unit === u ? 'on' : ''}" data-action="unit" data-u="${u}">${u}</button>`).join('')}</div>
    <label>Rest timer after each set (seconds, 0 = off)</label><input id="rest" inputmode="numeric" value="${CFG.rest}">
  </div>
  <div class="card"><h3>Google Drive sync</h3>
    <p class="muted small">Paste the web app URL and key from your Google Apps Script (see the setup guide). Your data is saved as a file in your own Google Drive, with daily backup copies.</p>
    <label>Web app URL</label><input id="syncUrl" value="${esc(CFG.syncUrl)}" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off" autocapitalize="off">
    <label>Sync key</label><input id="syncKey" value="${esc(CFG.syncKey)}" autocomplete="off" autocapitalize="off">
    <button class="primary block" data-action="save-sync">Save & sync now</button>
    <p class="small ${CFG.syncState === 'err' ? 'glyph-down' : 'muted'}">Last sync: ${last}${CFG.syncMsg ? ' — ' + esc(CFG.syncMsg) : ''}</p>
    ${CFG.syncUrl ? '<button class="ghost sm" data-action="restore-drive">Replace this phone\'s data with the Drive copy…</button>' : ''}
  </div>
  <div class="card"><h3>Backup file</h3>
    <p class="muted small">A full copy of your data you can save to Files or iCloud Drive.</p>
    <button class="block" data-action="export">Export backup</button>
    <button class="block" data-action="import">Import backup…</button>
    <input type="file" id="importFile" accept="application/json,.json" hidden>
  </div>
  <div class="card"><h3>About</h3>
    <p class="muted small">Lift ${APP_VERSION}. Progression algorithm from <a href="https://github.com/Gman0909/FitnessTrack" style="color:var(--accent)">FitnessTrack</a> by Giuliano Maciocci (MIT License). Data stays on this phone unless you set up Google Drive sync.</p>
    <p class="muted small" id="persist"></p>
  </div>
  <button class="danger block" data-action="wipe">Erase all data on this phone</button>`;
}
// ───────────────────────── schedule, week & progress ─────────────────────────
// S.schedule: one record per date { id: 'YYYY-MM-DD', date, items: [{ id, kind, title, detail, km, dayName }] }
// kind: lift | run | test | race | rest | oncall. Lift days count as done when a workout is
// finished that date; run/test/race days when you tick them (S.checks: { id: itemId, done }).
const TRAIN = new Set(['lift', 'run', 'test', 'race']);
const ICON = { lift: '🏋️', run: '🏃', test: '⏱️', race: '🏅', rest: '😴', oncall: '🏥' };
const isoAdd = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return localDate(new Date(y, m - 1, d + n)); };
const mondayOf = iso => { const [y, m, d] = iso.split('-').map(Number); const dt = new Date(y, m - 1, d); return isoAdd(iso, -((dt.getDay() + 6) % 7)); };
const dayLabel = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }); };
const schedFor = iso => byId('schedule', iso);
const isChecked = id => !!byId('checks', id)?.done;
const liftDates = () => new Set(doneSessions().map(s => s.date));
const runsOn = iso => live(S.runs || []).filter(r => r.date === iso);
const fmtPace = sec => sec ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}/km` : '';
const runLine = r => [`${fmtKm(r.km)} km`, fmtPace(r.paceSecPerKm), r.avgHr ? `HR ${Math.round(r.avgHr)}` : '', r.cadence ? `${r.cadence} spm` : ''].filter(Boolean).join(' · ');
function itemDone(it, iso, lifts = liftDates()) {
  const c = byId('checks', it.id);
  if (it.kind === 'lift') return c?.undone ? false : (lifts.has(iso) || !!c?.done);
  return !!c?.done;
}
// status of one date: done | partial | missed | rest | oncall | future | today | none
function dayStatus(iso, today = localDate(), lifts = liftDates()) {
  const rec = schedFor(iso);
  const items = (rec?.items || []).filter(i => TRAIN.has(i.kind));
  const done = items.filter(i => itemDone(i, iso, lifts)).length;
  const extra = !items.length && (lifts.has(iso) || runsOn(iso).length > 0);   // trained on an unscheduled day: still counts
  if (extra) return 'done';
  if (!rec) return iso > today ? 'future' : 'none';
  if (!items.length) return rec.items.some(i => i.kind === 'oncall') ? 'oncall' : 'rest';
  if (done === items.length) return 'done';
  if (iso > today) return 'future';
  if (iso === today) return done ? 'partial' : 'today';
  return done ? 'partial' : 'missed';
}
function streakInfo() {
  const today = localDate(), lifts = liftDates();
  const dates = live(S.schedule).map(r => r.id).concat([...lifts]).sort();
  if (!dates.length) return { current: 0, best: 0 };
  let best = 0, run = 0;
  for (let d = dates[0]; d <= today; d = isoAdd(d, 1)) {
    const st = dayStatus(d, today, lifts);
    if (st === 'done' || st === 'partial') { run++; best = Math.max(best, run); }
    else if (st === 'missed') run = 0;
    // rest, on-call, unscheduled days and today-not-yet-done keep the streak alive
  }
  return { current: run, best };
}
function weekSummary(mon, lifts = liftDates()) {
  let planned = 0, done = 0, kmPlan = 0, kmDone = 0, liftsP = 0, liftsD = 0, runsP = 0, runsD = 0;
  for (let i = 0; i < 7; i++) {
    const iso = isoAdd(mon, i);
    for (const it of schedFor(iso)?.items || []) {
      if (!TRAIN.has(it.kind)) continue;
      const ok = itemDone(it, iso, lifts);
      planned++; if (ok) done++;
      if (it.kind === 'lift') { liftsP++; if (ok) liftsD++; }
      else { runsP++; if (ok) runsD++; kmPlan += it.km || 0; if (ok) { const a = byId('checks', it.id)?.actual, r = a && byId('runs', a); kmDone += r ? r.km : (it.km || 0); } }
    }
  }
  return { planned, done, kmPlan, kmDone, liftsP, liftsD, runsP, runsD };
}
const fmtKm = v => (Math.round(v * 10) / 10).toString();

function renderWeek() {
  setTitle('Week');
  const today = localDate(), lifts = liftDates();
  const mon = isoAdd(mondayOf(today), 7 * UI.wk);
  const w = weekSummary(mon, lifts);
  const has = live(S.schedule).length > 0;
  const days = [];
  for (let i = 0; i < 7; i++) {
    const iso = isoAdd(mon, i), rec = schedFor(iso);
    const items = rec?.items || [];
    const extraLift = !items.some(x => x.kind === 'lift') && lifts.has(iso);
    const unscheduledRuns = runsOn(iso).length;
    days.push(`<div class="day ${iso === today ? 'today' : iso < today ? 'past' : ''}">
      <div class="dh"><b>${esc(dayLabel(iso))}${iso === today ? ' · Today' : ''}</b>${statusBadge(dayStatus(iso, today, lifts))}</div>
      ${items.length ? items.map(it => itemRow(it, iso, today, lifts)).join('') : (extraLift || unscheduledRuns ? '' : '<p class="muted small" style="margin:2px 0">Nothing planned</p>')}
      ${extraLift ? `<div class="item done"><div class="ic">🏋️</div><div><div class="t">Workout logged</div></div><div></div></div>` : ''}
      ${runsOn(iso).filter(r => !live(S.checks).some(c => c.actual === r.id && c.done)).map(r => `<div class="item done"><div class="ic">⌚</div><div class="grow"><div class="t">${esc(r.name || 'Run')}</div><div class="actual">${esc(runLine(r))}</div></div><div></div></div>`).join('')}
    </div>`);
  }
  return `
    <div class="wk-tabs">
      <button class="${UI.wk === -1 ? 'on' : ''}" data-action="wk" data-wk="-1">Last week</button>
      <button class="${UI.wk === 0 ? 'on' : ''}" data-action="wk" data-wk="0">This week</button>
      <button class="${UI.wk === 1 ? 'on' : ''}" data-action="wk" data-wk="1">Next week</button>
    </div>
    <p class="muted small" style="margin:4px 2px">${esc(dayLabel(mon))} – ${esc(dayLabel(isoAdd(mon, 6)))}</p>
    ${has ? '' : '<div class="banner">No schedule yet. Ask Claude to send your plan — it arrives through Drive sync.</div>'}
    <div class="stats">
      <div class="stat"><b>${w.done}/${w.planned}</b><span>sessions</span></div>
      <div class="stat"><b>${w.liftsD}/${w.liftsP}</b><span>lifts</span></div>
      <div class="stat"><b>${fmtKm(w.kmDone)}/${fmtKm(w.kmPlan)}</b><span>km run</span></div>
    </div>
    ${w.planned ? `<div class="bar"><div style="width:${Math.round(100 * w.done / w.planned)}%"></div></div>` : ''}
    ${days.join('')}`;
}
// Next few planned sessions, shown on the Workout tab.
function comingUp() {
  if (!live(S.schedule).length) return '';
  const today = localDate(), lifts = liftDates(), rows = [];
  for (let i = 0; i < 14 && rows.length < 4; i++) {
    const iso = isoAdd(today, i);
    for (const it of schedFor(iso)?.items || []) {
      if (rows.length >= 4) break;
      if (it.kind === 'rest') continue;
      rows.push(itemRow(it, iso, today, lifts, true).replace('<div class="t">', `<div class="t"><span class="muted small">${i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : esc(dayLabel(iso))} · </span>`));
    }
  }
  if (!rows.length) return '';
  return `<div class="card"><div class="row between"><h3>Coming up</h3><button class="ghost sm" data-action="goweek">Full week ›</button></div>${rows.join('')}</div>`;
}
// ── Run tab ──
const RACE_DATE = () => { const r = live(S.schedule).flatMap(x => (x.items || []).filter(i => i.kind === 'race').map(() => x.id)).sort(); return r[r.length - 1] || null; };
const daysBetween = (a, b) => { const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number); return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000); };
// ── Race predictor card (top of Run tab) ──
function hardRunIds() {
  const ids = new Set();
  for (const rec of live(S.schedule)) for (const it of rec.items || [])
    if (it.kind === 'test' || it.kind === 'race') {
      const c = byId('checks', it.id); if (!c?.done) continue;
      // the hard effort is the longest run that day (the warm-up jog is often logged separately)
      const day = runsOn(rec.id).sort((x, y) => (y.km || 0) - (x.km || 0))[0];
      if (day && day.km >= 3) ids.add(day.id); else if (c.actual) ids.add(c.actual);
    }
  return ids;
}
const monthsTxt = m => m < 1.5 ? `~${Math.max(1, Math.round(m * 4.3))} weeks` : m > 36 ? '3+ years' : `~${Math.round(m)} months`;
const monthLbl = iso => { const [y, m] = iso.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }); };
function predictorCard() {
  const today = localDate(), runs = live(S.runs || []), efforts = live(S.efforts || []);
  const prof = byId('profile', 'runner') || {}, hp = hrProfile(runs, prof), hard = hardRunIds();
  const pred = predict(runs, efforts, prof, today, hard);
  const st = trainingStatus(runs, prof, today, hard);
  const race = RACE_DATE();
  const eta = goalEta(pred, st, today, race);
  const stColor = { prod: 'good', maint: '', base: '', over: 'warn', unprod: 'warn', detrain: 'bad', none: '' }[st.key];

  const form = `<div class="tap" data-action="toggle-open" data-key="pred-add"><p class="small" style="margin:8px 0 0;color:var(--accent)">+ Enter a time-trial / race result ${chev('pred-add')}</p></div>
    ${isOpen('pred-add') ? `<div class="expand">
      <div class="row" style="gap:6px;flex-wrap:wrap">
        <select id="ef-dist"><option value="5">5K</option><option value="10">10K</option><option value="21.0975">Half</option><option value="3">3K</option></select>
        <input id="ef-time" placeholder="mm:ss or h:mm:ss" style="flex:1;min-width:110px">
        <input id="ef-date" type="date" value="${today}" style="width:140px">
      </div>
      <button class="primary sm" style="margin-top:8px" data-action="add-effort">Save result</button>
      ${efforts.length ? `<div class="sub" style="margin-top:10px">Your results</div>${efforts.sort((a, b) => a.date < b.date ? 1 : -1).map(e => `<div class="row between small" style="padding:4px 0;border-top:1px solid var(--line)"><span>${esc(dayLabel(e.date))} · ${esc(e.label)}</span><span><b>${fmtTime(e.sec)}</b> <button class="ghost sm" data-action="del-effort" data-id="${e.id}">✕</button></span></div>`).join('')}` : ''}
      <div class="sub" style="margin-top:10px">Heart rate (makes every run count)</div>
      <div class="row" style="gap:6px"><input id="hr-max" inputmode="numeric" placeholder="max HR" value="${prof.hrMax || ''}" style="flex:1"><input id="hr-rest" inputmode="numeric" placeholder="resting HR" value="${prof.hrRest || ''}" style="flex:1"><button class="sm" data-action="save-hr">Save</button></div>
      <p class="muted small" style="margin:4px 0 0">${hp.hrMax ? `Using max ${hp.hrMax}${hp.fromWatch ? ' (highest your watch has seen)' : ''}, resting ${hp.hrRest}.` : 'No max HR yet — runs can only count via time trials until one is known.'}</p>
    </div>` : ''}`;

  if (!pred) return `<div class="card hero pred">
    <div class="cap">Race predictor</div>
    <p style="margin:6px 0">No prediction yet — there's no hard effort and no heart-rate runs to work from.</p>
    <p class="muted small" style="margin:0">Do the 5K time trial, then enter the time below. That alone gives a usable prediction.</p>
    <div class="status ${stColor}" style="margin-top:10px"><b>Training status: ${esc(st.label)}</b><span>${esc(st.why)}</span></div>
    ${form}</div>`;

  const hmGap = pred.mid.hm - 7200;
  const need5 = raceSec(GOAL_VDOT, DIST.FIVEK), need10 = raceSec(GOAL_VDOT, DIST.TENK);
  const v = pred.vol;
  const checks = [
    [`5K ≤ ${fmtTime(need5)}`, fmtTime(pred.mid.k5), pred.mid.k5 <= need5],
    [`10K ≤ ${fmtTime(need10)}`, fmtTime(pred.mid.k10), pred.mid.k10 <= need10],
    ['Long run ≥ 16 km', `${fmtKm(v.longest)} km`, v.longest >= 16],
    ['≥ 30 km / week', `${fmtKm(v.weeklyKm)} km`, v.weeklyKm >= 30],
  ];
  let verdict;
  if (!eta || eta.done) verdict = '<b style="color:var(--good)">Sub-2 is within your current fitness. Now hold the pace for 21 km.</b>';
  else {
    const late = d => eta.daysToRace == null ? '' : (() => { const diff = Math.round(d * 30.4 - eta.daysToRace); return diff <= 0 ? ` — <span style="color:var(--good)">ready ${monthsTxt(-diff / 30.4)} before race day</span>` : ` — <span style="color:var(--bad)">${monthsTxt(diff / 30.4)} AFTER race day</span>`; })();
    verdict = `${st.key === 'base' ? `<p class="muted small" style="margin:4px 0">Not enough weeks of runs yet to judge your current volume — showing the target-volume scenario.</p>` : `<div class="eta"><span>At your current ${fmtKm(v.weeklyKm)} km/week</span><b>${monthsTxt(eta.months.now)} · ${esc(monthLbl(eta.etaNow))}</b><span class="small">${late(eta.months.now)}</span></div>`}
      ${v.weeklyKm < 30 || st.key === 'base' ? `<div class="eta"><span>If you build to 30 km/week with a 16 km+ long run</span><b>${monthsTxt(eta.months.at30)} · ${esc(monthLbl(eta.eta30))}</b><span class="small">${late(eta.months.at30)}</span></div>` : ''}`;
  }
  const truth = (() => {
    if (!eta || eta.done) return 'You have the engine. The only thing left is pacing discipline and long-run durability.';
    const bits = [];
    if (pred.nEff === 0) bits.push('No time trial in the last 8 weeks, so this rests on heart rate — treat it as rough.');
    if (v.weeklyKm < 20 && st.key !== 'base') bits.push(`${fmtKm(v.weeklyKm)} km/week will not get you to sub-2. Volume is the limiter, not willpower.`);
    if (v.longest < 12) bits.push(`Your longest recent run is ${fmtKm(v.longest)} km. A half is 21.1 km — right now the back half would fall apart.`);
    if (eta.daysToRace != null && eta.months.at30 * 30.4 > eta.daysToRace) bits.push('Even with a big jump in training, June is unlikely. Plan for sub-2 later, and run June for a PB.');
    else if (eta.daysToRace != null) bits.push('June is possible only if the volume actually happens. Missed weeks push this date back.');
    return bits.join(' ');
  })();

  return `<div class="card hero pred">
    <div class="row between"><div class="cap">Race predictor</div><span class="cap">VDOT ${pred.v.toFixed(1)} ± ${pred.pm}</span></div>
    <div class="row between" style="align-items:flex-end;margin-top:4px">
      <div><div class="big" style="font-size:38px;line-height:1.1">${fmtTime(pred.mid.hm)}</div><div class="cap">half marathon · ${fmtPaceS(pred.mid.hm, DIST.HM)}</div></div>
      <div style="text-align:right"><div class="small">range ${fmtTime(pred.fast.hm)}–${fmtTime(pred.slow.hm)}</div>
        <div class="small" style="color:${hmGap > 0 ? 'var(--bad)' : 'var(--good)'}">${hmGap > 0 ? `${fmtTime(hmGap)} off sub-2` : 'sub-2 ✓'}</div></div>
    </div>
    <div class="stats" style="margin:10px 0 0">
      <div class="stat"><b>${fmtTime(pred.mid.k5)}</b><span>5K</span></div>
      <div class="stat"><b>${fmtTime(pred.mid.k10)}</b><span>10K</span></div>
      <div class="stat"><b>${fmtTime(pred.mid.hm)}</b><span>Half</span></div>
    </div>
    <div class="status ${stColor}"><b>Training status: ${esc(st.label)}</b><span>${esc(st.why)}</span>
      ${st.ratio != null && st.key !== 'base' ? `<span class="muted">7-day load ${st.acute} vs usual ${st.chronic}/week${st.trend != null ? ` · fitness ${st.trend >= 0 ? '+' : ''}${st.trend.toFixed(1)} VDOT vs last month` : ''}</span>` : ''}</div>
    <div class="sub" style="margin-top:12px">When will you run sub-2:00?</div>
    ${verdict}
    <div class="sub" style="margin-top:12px">What sub-2 needs vs you now</div>
    ${checks.map(([k, val, ok]) => `<div class="row between small" style="padding:4px 0;border-top:1px solid var(--line)"><span>${ok ? '✅' : '❌'} ${k}</span><b>${val}</b></div>`).join('')}
    <div class="truth"><b>Honest take:</b> ${esc(truth)}</div>
    ${form}
    <div class="tap" data-action="toggle-open" data-key="pred-how"><p class="muted small" style="margin:8px 0 0">How is this worked out? ${chev('pred-how')}</p></div>
    ${isOpen('pred-how') ? `<div class="expand small">
      <p style="margin:0 0 6px">Fitness = <b>VDOT</b> (Jack Daniels' fitness score), estimated from: time trials/races (${pred.nEff}), heart-rate vs pace on your other runs (${pred.nHr}), Garmin VO2max (${pred.nGm}). Recent data counts more.</p>
      <p style="margin:0 0 6px">Race times come from the Daniels–Gilbert equations. The half is then slowed ${Math.round((pred.endF - 1) * 100)}% for your endurance gap (long run and weekly km), because VDOT alone assumes you're trained for the distance.</p>
      <p style="margin:0 0 6px">Sub-2 needs VDOT ${GOAL_VDOT.toFixed(1)}${eta && !eta.done ? ` (${eta.needV.toFixed(1)} at today's volume)` : ''}. Time-to-goal uses typical gains for newer runners (more km/week → faster gains, slowing as you get fitter), blended with your own measured trend once there are 6+ weeks of data.</p>
      <p style="margin:0" class="muted">Heat and humidity push your heart rate up, which makes HR-based estimates pessimistic. A cool-evening time trial every 4–6 weeks keeps this honest.</p></div>` : ''}
  </div>`;
}

function renderRun() {
  setTitle('Run');
  const today = localDate(), lifts = liftDates();
  const runs = live(S.runs || []).slice().sort((a, b) => (b.start || b.date) < (a.start || a.date) ? -1 : 1);
  const race = RACE_DATE();
  // next planned run
  let next = null;
  for (let i = 0; i < 21 && !next; i++) {
    const iso = isoAdd(today, i);
    const it = (schedFor(iso)?.items || []).find(x => ['run', 'test', 'race'].includes(x.kind) && !itemDone(x, iso, lifts));
    if (it) next = { iso, it };
  }
  // weekly km, last 8 weeks
  const mon0 = mondayOf(today), weeks = [];
  for (let w = 7; w >= 0; w--) {
    const mon = isoAdd(mon0, -7 * w), end = isoAdd(mon, 6);
    const km = runs.filter(r => r.date >= mon && r.date <= end).reduce((t, r) => t + (r.km || 0), 0);
    weeks.push({ mon, km, plan: weekSummary(mon, lifts).kmPlan });
  }
  const maxKm = Math.max(5, ...weeks.map(w => Math.max(w.km, w.plan)));
  const W = 340, H = 140, bw = W / weeks.length;
  const bars = weeks.map((w, i) => {
    const h = (w.km / maxKm) * (H - 30), ph = (w.plan / maxKm) * (H - 30), x = i * bw + 6;
    return `<rect x="${x}" y="${H - 18 - h}" width="${bw - 12}" height="${h}" rx="4" fill="var(--good)"/>
      ${w.plan ? `<line x1="${x - 2}" x2="${x + bw - 10}" y1="${H - 18 - ph}" y2="${H - 18 - ph}" stroke="var(--accent)" stroke-width="2" stroke-dasharray="4 3"/>` : ''}
      <text x="${x + (bw - 12) / 2}" y="${H - 4}" fill="var(--muted)" font-size="10" text-anchor="middle">${+w.mon.slice(8)}/${+w.mon.slice(5, 7)}</text>
      ${w.km ? `<text x="${x + (bw - 12) / 2}" y="${H - 22 - h}" fill="var(--text)" font-size="10" text-anchor="middle">${fmtKm(w.km)}</text>` : ''}`;
  }).join('');
  const tw = weeks[weeks.length - 1];
  const longest = runs.reduce((m, r) => (!m || r.km > m.km ? r : m), null);
  const fastest = runs.filter(r => r.km >= 3 && r.paceSecPerKm).reduce((m, r) => (!m || r.paceSecPerKm < m.paceSecPerKm ? r : m), null);
  const recent4 = runs.filter(r => daysBetween(r.date, today) <= 28);
  const avg = k => { const v = recent4.map(r => r[k]).filter(Boolean); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const pc = byId('paces', 'current');
  const paces = pc ? [['Easy / long', pc.easy], ['Tempo', pc.tempo], ['Interval', pc.interval], ['Race goal', pc.goal]] : [];
  return `
    ${predictorCard()}
    ${race ? `<div class="card hero" style="padding:14px"><div class="cap">Half marathon · ${esc(dayLabel(race))}</div>
      <div class="big" style="font-size:38px">${Math.max(0, daysBetween(today, race))}</div><div class="cap">days to go · goal sub-2:00 (5:40/km)</div></div>` : ''}
    ${next ? `<div class="card"><div class="row between"><h3>Next run</h3><span class="muted small">${daysBetween(today, next.iso) === 0 ? 'Today' : daysBetween(today, next.iso) === 1 ? 'Tomorrow' : esc(dayLabel(next.iso))}</span></div>
      ${itemRow(next.it, next.iso, today, lifts)}</div>` : ''}
    <div class="stats">
      <div class="stat"><b>${fmtKm(tw.km)}/${fmtKm(tw.plan)}</b><span>km this week</span></div>
      <div class="stat"><b>${avg('paceSecPerKm') ? fmtPace(Math.round(avg('paceSecPerKm'))).replace('/km', '') : '–'}</b><span>avg pace (4 wk)</span></div>
      <div class="stat"><b>${avg('cadence') ? Math.round(avg('cadence')) : '–'}</b><span>avg cadence</span></div>
    </div>
    <div class="card"><div class="row between"><h3>Weekly distance</h3><span class="muted small"><span style="color:var(--good)">■</span> done <span style="color:var(--accent)">┄</span> plan</span></div>
      <svg class="chart" viewBox="0 0 ${W} ${H}" style="margin-top:8px;background:none">${bars}</svg></div>
    ${paces.length ? `<div class="card"><h3>Your training paces</h3>${paces.map(([k, v]) => `<div class="row between" style="padding:6px 0;border-top:1px solid var(--line)"><span>${esc(k)}</span><b>${esc(v || '–')}</b></div>`).join('')}
      ${pc.note ? `<p class="muted small" style="margin:8px 0 0">${esc(pc.note)}</p>` : ''}</div>` : ''}
    <div class="stats">
      <div class="stat"><b>${runs.length}</b><span>runs logged</span></div>
      <div class="stat"><b>${longest ? fmtKm(longest.km) : '–'}</b><span>longest km</span></div>
      <div class="stat"><b>${fastest ? fmtPace(fastest.paceSecPerKm).replace('/km', '') : '–'}</b><span>fastest 3k+</span></div>
    </div>
    <h2>Recent runs</h2>
    ${runs.length ? runs.slice(0, 15).map(runCard).join('') : '<div class="empty" style="padding:20px">No runs yet. Runs from your Garmin arrive here within an hour of syncing your watch.</div>'}`;
}
function runCard(r) {
  const z = r.hrZonesSec || [], zt = z.reduce((a, b) => a + b, 0);
  const zc = ['#5d6575', '#4f8cff', '#3ecf8e', '#f5a524', '#ff5d5d'];
  const mins = r.movingSec ? `${Math.floor(r.movingSec / 60)}:${String(r.movingSec % 60).padStart(2, '0')}` : '';
  return `<div class="card">
    <div class="row between"><div class="grow"><h3>${esc(r.name || 'Run')}</h3><div class="muted small">${esc(dayLabel(r.date))}${r.sport && r.sport !== 'running' ? ' · ' + esc(r.sport.replace(/_/g, ' ')) : ''}</div></div>
      <b style="font-size:20px">${fmtKm(r.km)} km</b></div>
    <div class="stats" style="grid-template-columns:repeat(4,1fr);margin:8px 0 0">
      <div class="stat" style="padding:6px"><b style="font-size:15px">${fmtPace(r.paceSecPerKm).replace('/km', '') || '–'}</b><span>pace</span></div>
      <div class="stat" style="padding:6px"><b style="font-size:15px">${mins || '–'}</b><span>time</span></div>
      <div class="stat" style="padding:6px"><b style="font-size:15px">${r.avgHr ? Math.round(r.avgHr) : '–'}</b><span>avg HR</span></div>
      <div class="stat" style="padding:6px"><b style="font-size:15px">${r.cadence || '–'}</b><span>spm</span></div>
    </div>
    ${zt ? `<div style="display:flex;height:8px;border-radius:999px;overflow:hidden;margin-top:8px">${z.map((s, i) => s ? `<div style="width:${100 * s / zt}%;background:${zc[i]}"></div>` : '').join('')}</div>
      <div class="muted small" style="margin-top:4px">HR zones · ${z.map((s, i) => s ? `Z${i + 1} ${Math.round(100 * s / zt)}%` : '').filter(Boolean).join(' · ')}</div>` : ''}
    ${r.aerobicTE || r.trainingLoad ? `<div class="muted small" style="margin-top:4px">${r.aerobicTE ? `Aerobic TE ${r.aerobicTE}` : ''}${r.aerobicTE && r.trainingLoad ? ' · ' : ''}${r.trainingLoad ? `Load ${Math.round(r.trainingLoad)}` : ''}</div>` : ''}
  </div>`;
}
function statusBadge(st) {
  return { done: '<span class="badge good">✓ Done</span>', partial: '<span class="badge good">Part done</span>',
    missed: '<span class="badge warn">Missed</span>', oncall: '<span class="badge">On-call</span>', rest: '<span class="badge">Rest</span>',
    today: '<span class="badge">To do</span>' }[st] || '';
}
function itemRow(it, iso, today, lifts, compact = false) {
  const ok = TRAIN.has(it.kind) && itemDone(it, iso, lifts);
  const past = iso < today;
  let ctl = '';
  const attrs = `data-action="toggle-check" data-id="${esc(it.id)}" data-kind="${it.kind}" data-date="${iso}" data-title="${esc(it.title)}"`;
  if (it.kind === 'lift') {
    ctl = ok ? `<button class="chk on" ${attrs}>✓</button>`
      : iso === today ? `<button class="primary sm" data-action="start-named" data-name="${esc(it.dayName || '')}">Start</button>`
      : `<button class="chk ${past ? 'miss' : ''}" ${attrs}>${past ? '✕' : ''}</button>`;
  } else if (TRAIN.has(it.kind)) {
    ctl = `<button class="chk ${ok ? 'on' : past ? 'miss' : ''}" ${attrs}>${ok ? '✓' : past ? '✕' : ''}</button>`;
  }
  const act = byId('checks', it.id)?.actual, run = act && byId('runs', act);
  const key = `it:${it.id}:${iso}`, canOpen = it.kind === 'lift' || TRAIN.has(it.kind);
  const open = canOpen && isOpen(key);
  return `<div class="item ${ok ? 'done' : ''}"><div class="ic">${ICON[it.kind] || '•'}</div>
    <div class="grow ${canOpen ? 'tap' : ''}" ${canOpen ? `data-action="toggle-open" data-key="${esc(key)}"` : ''}><div class="t">${esc(it.title)}${it.km ? ` · ${fmtKm(it.km)} km` : ''}${canOpen ? ' ' + chev(key) : ''}</div>${it.detail && !compact && !open ? `<div class="dt">${esc(it.detail)}</div>` : ''}${run && ok ? `<div class="actual">⌚ ${esc(runLine(run))}</div>` : ''}</div>
    <div>${ctl}</div>
    ${open ? `<div class="full">${it.kind === 'lift' ? liftDetail(it) : runDetail(it)}</div>` : ''}</div>`;
}

function renderProgress() {
  setTitle('Progress');
  const today = localDate(), lifts = liftDates();
  const { current, best } = streakInfo();
  const startMon = isoAdd(mondayOf(today), -7 * 7);           // last 8 weeks incl. this one
  let rows = '', done = 0, due = 0, missed = 0;
  for (let w = 0; w < 9; w++) {
    const mon = isoAdd(startMon, 7 * w);
    rows += `<div class="wl">${+mon.slice(8)}/${+mon.slice(5, 7)}</div>`;
    for (let i = 0; i < 7; i++) {
      const iso = isoAdd(mon, i), st = dayStatus(iso, today, lifts);
      if (iso <= today) { if (st === 'done' || st === 'partial') done++; if (st === 'missed') missed++; if (['done', 'partial', 'missed'].includes(st)) due++; }
      const mark = { done: '✓', partial: '½', missed: '✕', oncall: '🏥', today: '•' }[st] || '';
      rows += `<div class="cell ${st === 'today' ? 'future' : st} ${iso === today ? 'today' : ''}" title="${iso}">${mark}</div>`;
    }
  }
  const pct = due ? Math.round(100 * done / due) : 0;
  const tw = weekSummary(mondayOf(today), lifts);
  const allTime = (() => {
    const real = live(S.runs || []);
    let km = real.reduce((t, r) => t + (r.km || 0), 0), runs = real.length;
    const counted = new Set(live(S.checks).filter(c => c.actual).map(c => c.id));
    for (const r of live(S.schedule)) for (const it of r.items || []) if (it.kind !== 'lift' && TRAIN.has(it.kind) && isChecked(it.id) && !counted.has(it.id)) { km += it.km || 0; runs++; }
    return { km, runs };
  })();
  const liftCount = doneSessions().length;
  const msg = current >= 14 ? 'Unstoppable. Keep the chain alive. ⛓️' : current >= 7 ? 'A full week unbroken — this is who you are now.'
    : current >= 3 ? 'Momentum is building. Don\'t break the chain!' : current >= 1 ? 'Good start. Show up again next session.' : 'Every streak starts with one session. Today counts.';
  const badges = [
    ['🌱', 'First session', liftCount + allTime.runs >= 1], ['🔥', '3 streak', best >= 3], ['⚡', '7 streak', best >= 7], ['🏆', '14 streak', best >= 14],
    ['💯', 'Perfect week', perfectWeek()], ['🏃', '25 km run', allTime.km >= 25], ['🚀', '100 km run', allTime.km >= 100], ['🏋️', '20 lifts', liftCount >= 20],
  ];
  return `
    <div class="card hero">
      <div class="flame">${current ? '🔥' : '🌑'}</div>
      <div class="big">${current}</div>
      <div class="cap">session streak · best ${best}</div>
      <div class="msg">${esc(msg)}</div>
    </div>
    <div class="card">
      <div class="row between"><h3>This week</h3><span class="muted small">${tw.done}/${tw.planned} sessions</span></div>
      <div class="bar" style="margin-top:8px"><div style="width:${tw.planned ? Math.round(100 * tw.done / tw.planned) : 0}%"></div></div>
      <p class="muted small" style="margin:8px 0 0">${tw.planned - tw.done > 0 ? `${tw.planned - tw.done} to go — ${fmtKm(tw.kmPlan - tw.kmDone)} km of running left.` : tw.planned ? 'Week complete! 💯' : 'Nothing scheduled this week.'}</p>
    </div>
    <div class="stats">
      <div class="stat"><b>${pct}%</b><span>hit rate (9 wk)</span></div>
      <div class="stat"><b>${done}</b><span>days achieved</span></div>
      <div class="stat"><b>${missed}</b><span>days skipped</span></div>
    </div>
    <div class="card">
      <h3>Last 9 weeks</h3>
      <div class="heat" style="margin-top:8px">
        <div></div>${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(x => `<div class="h">${x}</div>`).join('')}
        ${rows}
      </div>
      <div class="legend"><span><i style="background:var(--good)"></i>Done</span><span><i style="background:#2f6f52"></i>Part</span>
        <span><i style="background:#4a1f22"></i>Skipped</span><span><i style="background:#1e222b"></i>Rest</span><span><i style="background:#2a2440"></i>On-call</span></div>
    </div>
    <div class="card">
      <h3>Badges</h3>
      <div class="badges" style="margin-top:8px">${badges.map(([e, t, got]) => `<div class="bdg ${got ? 'got' : ''}"><span class="e">${e}</span>${esc(t)}</div>`).join('')}</div>
    </div>
    <div class="stats">
      <div class="stat"><b>${liftCount}</b><span>lifts logged</span></div>
      <div class="stat"><b>${allTime.runs}</b><span>runs done</span></div>
      <div class="stat"><b>${fmtKm(allTime.km)}</b><span>km run</span></div>
    </div>`;
}
function perfectWeek() {
  const today = localDate(), lifts = liftDates();
  const first = live(S.schedule).map(r => r.id).sort()[0];
  if (!first) return false;
  for (let mon = mondayOf(first); isoAdd(mon, 6) <= today; mon = isoAdd(mon, 7)) {
    const w = weekSummary(mon, lifts); if (w.planned >= 3 && w.done === w.planned) return true;
  }
  return false;
}
function celebrate(text) {
  const fx = document.getElementById('fx'); if (!fx) return;
  const em = ['🔥', '💪', '⭐', '🎉', '✨', '🏃', '🏋️'];
  for (let i = 0; i < 26; i++) {
    const s = document.createElement('span');
    s.textContent = em[i % em.length];
    s.style.left = '50%'; s.style.top = '45%';
    const a = Math.random() * Math.PI * 2, r = 120 + Math.random() * 160;
    s.style.setProperty('--dx', `${Math.cos(a) * r}px`); s.style.setProperty('--dy', `${Math.sin(a) * r - 60}px`);
    s.style.setProperty('--r', `${(Math.random() - .5) * 120}deg`);
    s.style.animationDelay = `${Math.random() * 120}ms`;
    fx.appendChild(s); setTimeout(() => s.remove(), 1400);
  }
  if (text) {
    document.getElementById('toast')?.remove();
    const t = document.createElement('div'); t.id = 'toast'; t.textContent = text; document.body.appendChild(t);
    setTimeout(() => t.remove(), 2600);
  }
  navigator.vibrate?.(30);
}

function setTitle(t) { document.getElementById('title').textContent = t; }

// ───────────────────────── templates ─────────────────────────
function makeTemplate(kind = 'fullbody') {
  const L = n => 'lib-' + slug(n);
  const day = (name, items) => ({ id: uid(), name, items: items.map(([n, sets]) => ({ id: uid(), exId: L(n), sets })) });
  if (kind === 'upperlower') return { id: uid(), name: 'Upper/Lower 4-day (cut)', active: false, days: [
    day('Upper A', [['Dumbbell Bench Press', 3], ['Lat Pulldown', 3], ['Dumbbell Shoulder Press', 3], ['Seated Cable Row', 3], ['Lateral Raise', 3], ['Tricep Pushdown', 2]]),
    day('Lower A', [['Leg Press', 3], ['Dumbbell Stiff Legged Deadlift', 3], ['Bulgarian Split Squat', 2], ['Leg Curl', 2], ['Calf Raise', 3], ['Plank', 2]]),
    day('Upper B', [['Incline Dumbbell Press', 3], ['Dumbbell Row', 3], ['Pec Deck', 2], ['Face Pull', 2], ['Incline Curl', 2], ['Overhead Tricep Extension', 2]]),
    day('Lower B', [['Dumbbell Hip Thrust', 3], ['Step-up', 3], ['Leg Extension', 2], ['Leg Curl', 2], ['Calf Raise', 3], ['Crunch', 2]]),
  ] };
  return { id: uid(), name: 'Full body 3-day', active: false, days: [
    day('Day A', [['Squat', 3], ['Bench Press', 3], ['Barbell Row', 3], ['Lateral Raise', 2], ['Dumbbell Curl', 2]]),
    day('Day B', [['Romanian Deadlift', 3], ['Overhead Press', 3], ['Lat Pulldown', 3], ['Tricep Pushdown', 2], ['Plank', 2]]),
    day('Day C', [['Leg Press', 3], ['Incline Dumbbell Press', 3], ['Seated Cable Row', 3], ['Face Pull', 2], ['Hammer Curl', 2]]),
  ] };
}
function activate(id) {
  for (const p of live(S.plans)) if (!!p.active !== (p.id === id)) { p.active = p.id === id; put('plans', p); }
}

// ───────────────────────── backup ─────────────────────────
async function exportBackup() {
  const blob = new Blob([JSON.stringify({ app: 'lift', version: APP_VERSION, exported: new Date().toISOString(), data: S }, null, 1)], { type: 'application/json' });
  const name = `lift-backup-${localDate()}.json`;
  const file = new File([blob], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function validState(d) { return d && Array.isArray(d.exercises) && Array.isArray(d.plans) && Array.isArray(d.sessions) && Array.isArray(d.targets); }

// ───────────────────────── Google Drive sync ─────────────────────────
function mergeColl(a = [], b = []) {
  const m = new Map();
  for (const r of [...a, ...b]) { const c = m.get(r.id); if (!c || (r.u || 0) > (c.u || 0)) m.set(r.id, r); }
  return [...m.values()];
}
function mergeState(a, b) {
  if (!validState(b)) return a;
  // every collection either side carries (exercises, plans, targets, sessions, schedule, checks, runs…)
  const out = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (Array.isArray(a[k]) || Array.isArray(b[k])) out[k] = mergeColl(a[k], b[k]);
  return out;
}
async function callScript(body) {
  const r = await fetch(CFG.syncUrl, { method: 'POST', body: JSON.stringify({ key: CFG.syncKey, ...body }), redirect: 'follow' });
  const txt = await r.text();
  let j; try { j = JSON.parse(txt); } catch { throw new Error('Unexpected reply — check the URL and that the script is deployed with access "Anyone"'); }
  if (!j.ok) throw new Error(j.error || 'Sync failed');
  return j;
}
let syncing = false, syncTimer;
function scheduleSync() { clearTimeout(syncTimer); if (CFG.syncUrl) syncTimer = setTimeout(syncNow, 8000); renderSyncPill(); }
async function syncNow() {
  if (!CFG.syncUrl || !CFG.syncKey || syncing) return;
  if (!navigator.onLine) { CFG.syncState = 'pend'; CFG.syncMsg = 'offline — will sync later'; renderSyncPill(); return; }
  syncing = true; CFG.syncState = 'busy'; renderSyncPill();
  try {
    const pulled = await callScript({ action: 'pull' });
    const merged = pulled.data ? mergeState(S, pulled.data) : S;
    await callScript({ action: 'push', data: merged });
    // keep any edits made while the network calls were in flight
    S = mergeState(merged, S);
    CFG.dirty = false; CFG.lastSync = Date.now(); CFG.syncState = 'ok'; CFG.syncMsg = '';
    await kvSet('state', S);
  } catch (e) {
    CFG.syncState = 'err'; CFG.syncMsg = e.message || String(e);
  } finally {
    syncing = false; await saveCfg();
    if (!document.activeElement?.matches?.('input')) render(); else renderSyncPill();
  }
}
function renderSyncPill() {
  const el = document.getElementById('syncPill');
  if (!CFG.syncUrl) { el.hidden = true; return; }
  el.hidden = false;
  const st = syncing ? 'busy' : CFG.syncState === 'err' ? 'err' : CFG.dirty ? 'pend' : 'ok';
  el.className = 'pill ' + ({ ok: 'ok', err: 'err', pend: 'pend', busy: 'pend' }[st]);
  el.textContent = { ok: '☁︎ Synced', err: '☁︎ Sync error', pend: '☁︎ Not synced', busy: '☁︎ Syncing…' }[st];
}

// ───────────────────────── events ─────────────────────────
function curPlan() { return byId('plans', UI.view === 'plan' ? UI.arg : UI.planCtx); }

document.getElementById('tabs').addEventListener('click', e => {
  const b = e.target.closest('button[data-tab]'); if (!b) return;
  UI.filter = 'all'; UI.q = '';
  if (b.dataset.tab === 'week') UI.wk = new Date().getDay() === 0 ? 1 : 0;
  go(b.dataset.tab);
});

$main.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'search') {
    UI.q = t.value;
    const pos = t.selectionStart;
    render();
    const s = document.getElementById('search'); s.focus(); s.setSelectionRange(pos, pos);
  }
});
$main.addEventListener('change', async e => {
  const t = e.target;
  if (t.dataset.field) {
    const sess = activeSession(); if (!sess) return;
    const set = sess.entries[+t.dataset.e].sets[+t.dataset.s];
    if (t.dataset.field === 'weight') set.weight = fromDisp(t.value);
    else set.reps = t.value === '' ? null : parseInt(t.value, 10);
    put('sessions', sess); save({ sync: false });
  } else if (t.id === 'rest') { CFG.rest = Math.max(0, parseInt(t.value, 10) || 0); saveCfg(); }
  else if (t.id === 'importFile' && t.files[0]) {
    try {
      const j = JSON.parse(await t.files[0].text());
      const d = j.data || j;
      if (!validState(d)) throw new Error('Not a Lift backup file');
      if (!confirm('Merge this backup into the data on this phone? (Newer edits win; nothing is lost.)')) return;
      S = mergeState(S, d); await save(); alert('Backup imported.'); render();
    } catch (err) { alert('Import failed: ' + err.message); }
  }
});

$main.addEventListener('click', async e => {
  const el = e.target.closest('[data-action]'); if (!el) return;
  const a = el.dataset.action, d = el.dataset;
  const sess = activeSession();
  const plan = curPlan();
  switch (a) {
    case 'toggle-open': UI.open[d.key] = !UI.open[d.key]; render(); return;
    case 'add-effort': {
      const km = +document.getElementById('ef-dist').value, raw = document.getElementById('ef-time').value.trim();
      const date = document.getElementById('ef-date').value || localDate();
      const parts = raw.split(/[:.]/).map(Number);
      if (!raw || parts.some(isNaN) || parts.length < 2 || parts.length > 3) { alert('Enter the time like 32:30 or 1:05:10'); return; }
      const sec = parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : parts[0] * 60 + parts[1];
      const pace = sec / km; if (pace < 150 || pace > 720) { alert(`That's ${Math.floor(pace / 60)}:${String(Math.round(pace % 60)).padStart(2, '0')}/km — check the time and distance.`); return; }
      const label = { 5: '5K', 10: '10K', 21.0975: 'Half marathon', 3: '3K' }[km] || `${km} km`;
      put('efforts', { id: uid(), date, km, sec, label }); save(); render(); return;
    }
    case 'del-effort': if (confirm('Delete this result?')) { del('efforts', d.id); save(); render(); } return;
    case 'save-hr': {
      const mx = parseInt(document.getElementById('hr-max').value, 10), rs = parseInt(document.getElementById('hr-rest').value, 10);
      if (mx && (mx < 150 || mx > 220)) { alert('Max HR should be between 150 and 220.'); return; }
      if (rs && (rs < 35 || rs > 90)) { alert('Resting HR should be between 35 and 90.'); return; }
      put('profile', { id: 'runner', hrMax: mx || null, hrRest: rs || null }); save(); render(); return;
    }
    // workout
    case 'start': {
      const p = activePlan(); startSession(p, p.days.find(x => x.id === d.day)); break;
    }
    case 'log-set': {
      const ent = sess.entries[+d.e], s = ent.sets[+d.s];
      const card = el.closest('.set');
      const wIn = card.querySelector('[data-field=weight]'), rIn = card.querySelector('[data-field=reps]');
      const bw = (getEx(ent.exId) || ent.snap).equip === 'bodyweight';
      if (wIn) s.weight = fromDisp(wIn.value);
      s.reps = rIn.value === '' ? null : parseInt(rIn.value, 10);
      if (!(s.reps >= 0)) { alert('Enter the reps you did.'); return; }
      if (!bw && !(s.weight > 0)) { alert('Enter the weight you used.'); return; }
      s.done = true; s.skipped = false;
      // carry the weight you actually used into the next untouched set
      const nx = ent.sets[+d.s + 1];
      if (nx && !nx.done && !nx.skipped && !bw && s.weight !== s.t.weight) nx.weight = s.weight;
      put('sessions', sess); save({ sync: false }); startTimer(); render(); break;
    }
    case 'skip-set': { const s = sess.entries[+d.e].sets[+d.s]; s.skipped = true; s.done = false; put('sessions', sess); save({ sync: false }); render(); break; }
    case 'undo-set': { const s = sess.entries[+d.e].sets[+d.s]; s.done = false; s.skipped = false; put('sessions', sess); save({ sync: false }); render(); break; }
    case 'finish': {
      const open = sess.entries.flatMap(x => x.sets).filter(s => !s.done && !s.skipped).length;
      if (open && !confirm(`${open} set(s) not logged — they'll count as skipped. Finish anyway?`)) return;
      finishSession(sess); break;
    }
    case 'discard': if (confirm('Discard this workout? Nothing from it will be saved.')) { del('sessions', sess.id); save(); stopTimer(); go('today'); } break;
    case 'recap-done': UI.recap = null; go('today'); break;

    // week & progress
    case 'wk': UI.wk = +d.wk; render(); break;
    case 'goweek': UI.wk = new Date().getDay() === 0 ? 1 : 0; go('week'); break;
    case 'toggle-check': {
      const it = { id: d.id, kind: d.kind };
      const was = itemDone(it, d.date);
      if (was) {
        const fromWorkout = d.kind === 'lift' && liftDates().has(d.date);
        if (!confirm(`Undo "${d.title}"?\n\nIt will be marked as NOT done${fromWorkout ? ' (your logged workout stays in History)' : ''}.`)) return;
        put('checks', { id: d.id, done: false, undone: fromWorkout });
        save(); render(); break;
      }
      put('checks', { id: d.id, done: true, undone: false });
      save(); render();
      celebrate(d.kind === 'lift' ? `Done! 🔥 ${streakInfo().current}-day streak` : `Run done! 🏃 ${streakInfo().current}-day streak`);
      break;
    }
    case 'start-named': {
      const p = activePlan(); const day = p && p.days.find(x => x.name === d.name);
      if (!day) { alert(`No day called "${d.name}" in your active plan.`); return; }
      if (activeSession()) { go('today'); return; }
      startSession(p, day); break;
    }

    // plans
    case 'new-plan': {
      const name = prompt('Plan name', 'My plan'); if (!name) return;
      const p = put('plans', { id: uid(), name: name.trim(), active: !activePlan(), days: [{ id: uid(), name: 'Day 1', items: [] }] });
      save(); go('plans', 'plan', p.id); break;
    }
    case 'template': { const p = put('plans', makeTemplate(d.kind)); if (!activePlan()) activate(p.id); save(); go('plans', 'plan', p.id); break; }
    case 'edit-plan': go('plans', 'plan', d.id); break;
    case 'activate': activate(d.id); save(); render(); break;
    case 'rename-plan': { const n = prompt('Plan name', plan.name); if (n) { plan.name = n.trim(); put('plans', plan); save(); render(); } break; }
    case 'del-plan': if (confirm(`Delete plan "${plan.name}"? Logged workouts stay in History.`)) { del('plans', plan.id); save(); go('plans'); } break;
    case 'add-day': { const n = prompt('Day name', `Day ${plan.days.length + 1}`); if (n) { plan.days.push({ id: uid(), name: n.trim(), items: [] }); put('plans', plan); save(); render(); } break; }
    case 'rename-day': { const day = plan.days[+d.d]; const n = prompt('Day name', day.name); if (n) { day.name = n.trim(); put('plans', plan); save(); render(); } break; }
    case 'del-day': if (confirm(`Delete ${plan.days[+d.d].name}?`)) { plan.days.splice(+d.d, 1); put('plans', plan); save(); render(); } break;
    case 'sets-': case 'sets+': {
      const it = plan.days[+d.d].items[+d.i];
      it.sets = Math.max(1, Math.min(10, it.sets + (a === 'sets+' ? 1 : -1)));
      const tg = getTargets(plan.id, it.exId);
      if (tg && tg.length > it.sets) setTargets(plan.id, it.exId, tg.slice(0, it.sets));
      put('plans', plan); save(); render(); break;
    }
    case 'up': { const items = plan.days[+d.d].items, i = +d.i; if (i > 0) { [items[i - 1], items[i]] = [items[i], items[i - 1]]; put('plans', plan); save(); render(); } break; }
    case 'rm-item': plan.days[+d.d].items.splice(+d.i, 1); put('plans', plan); save(); render(); break;
    case 'set-start': {
      const it = plan.days[+d.d].items[+d.i], ex = getEx(it.exId);
      const cur = getTargets(plan.id, it.exId)?.[0];
      const v = prompt(`Working weight for ${ex.name} (${U()}) — applies to all ${it.sets} sets`, cur?.weight != null ? toDisp(cur.weight) : '');
      if (v == null) return;
      const kg = fromDisp(v.replace(',', '.'));
      if (!(kg > 0)) { alert('Enter a number.'); return; }
      const r = prompt(`Target reps (rep range ${ex.repMin}–${ex.repMax})`, cur?.reps ?? ex.repMin);
      const reps = Math.max(1, parseInt(r, 10) || ex.repMin);
      setTargets(plan.id, it.exId, Array.from({ length: it.sets }, () => ({ weight: kg, reps })));
      save(); render(); break;
    }
    case 'add-ex': UI.planCtx = plan.id; UI.dayCtx = +d.d; UI.filter = 'all'; UI.q = ''; go('plans', 'pick', true); break;
    case 'back-plan': go('plans', 'plan', UI.planCtx); break;
    case 'back-plans': go('plans'); break;
    case 'exercises': UI.filter = 'all'; UI.q = ''; go('plans', 'pick', null); break;
    case 'filter': UI.filter = d.m; render(); break;
    case 'pick': {
      const p = byId('plans', UI.planCtx); const ex = getEx(d.id);
      p.days[UI.dayCtx].items.push({ id: uid(), exId: ex.id, sets: 3 });
      put('plans', p); save(); go('plans', 'plan', p.id); break;
    }
    case 'edit-ex': UI.pickArg = UI.arg; UI.arg2 = d.id; UI.view = 'exedit'; render(); break;
    case 'new-ex': UI.pickArg = UI.arg; UI.arg2 = null; UI.view = 'exedit'; render(); break;
    case 'back-pick': UI.view = 'pick'; UI.arg = UI.pickArg; render(); break;
    case 'save-ex': {
      const v = id => document.getElementById(id).value;
      const ex = UI.arg2 ? { ...getEx(UI.arg2) } : { id: uid(), custom: true };
      if (ex.custom) ex.name = v('f-name').trim();
      if (!ex.name) { alert('Give it a name.'); return; }
      ex.muscle = v('f-muscle'); ex.equip = v('f-equip');
      ex.repMin = parseInt(v('f-min'), 10); ex.repMax = parseInt(v('f-max'), 10);
      ex.inc = fromDisp(v('f-inc').replace(',', '.')) ?? 0;
      if (!(ex.repMin >= 1 && ex.repMax > ex.repMin)) { alert('Rep range: max must be bigger than min.'); return; }
      put('exercises', ex); save(); UI.view = 'pick'; UI.arg = UI.pickArg; render(); break;
    }
    case 'del-ex': if (confirm('Delete this custom exercise?')) { del('exercises', UI.arg2); save(); UI.view = 'pick'; UI.arg = UI.pickArg; render(); } break;

    // history
    case 'hfilter': UI.filter2 = d.m; render(); break;
    case 'open-session': go('history', 'session', d.id); break;
    case 'open-ex': go('history', 'exchart', d.id); break;
    case 'back-history': go('history'); break;
    case 'del-session': if (confirm('Delete this workout from history? (Future targets are not changed.)')) { del('sessions', d.id); save(); go('history'); } break;

    // settings
    case 'unit': CFG.unit = d.u; saveCfg(); render(); break;
    case 'save-sync':
      CFG.syncUrl = document.getElementById('syncUrl').value.trim();
      CFG.syncKey = document.getElementById('syncKey').value.trim();
      CFG.syncState = CFG.syncUrl ? 'pend' : 'off'; CFG.syncMsg = '';
      await saveCfg(); render(); await syncNow(); break;
    case 'restore-drive': {
      if (!confirm('Replace ALL data on this phone with the copy in Google Drive?')) return;
      try { const j = await callScript({ action: 'pull' }); if (!validState(j.data)) throw new Error('No data in Drive yet');
        S = j.data; await save({ sync: false }); alert('Restored from Drive.'); render(); } catch (err) { alert(err.message); }
      break;
    }
    case 'export': exportBackup(); break;
    case 'import': document.getElementById('importFile').click(); break;
    case 'wipe':
      if (confirm('Erase every plan and workout on this phone? This cannot be undone (unless you have a backup or Drive sync).') && confirm('Really erase?')) {
        S = freshState(); await save({ sync: false }); go('today');
      }
      break;
  }
});
document.getElementById('syncPill').onclick = () => syncNow();
// Block pinch-zoom gestures (iOS Safari); double-tap zoom is turned off in CSS (touch-action).
['gesturestart', 'gesturechange'].forEach(ev => document.addEventListener(ev, e => e.preventDefault(), { passive: false }));
document.addEventListener('visibilitychange', () => {
  syncWakeLock();
  if (document.visibilityState === 'visible') {
    unlockAudio();
    if (timerEnd) tickTimer();   // jump straight to the right time (and beep if rest ended while away)
    syncNow();
  }
});
window.addEventListener('online', () => syncNow());

// ───────────────────────── boot ─────────────────────────
(async () => {
  await load();
  render();
  resumeTimer();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  if (navigator.storage?.persisted) navigator.storage.persisted().then(p => {
    const el = document.getElementById('persist'); if (el) el.textContent = p ? 'Storage: persistent ✓' : 'Storage: standard (add to Home Screen and export backups regularly)';
  });
  syncNow();
})();

// test hook
window.__lift = { get S() { return S; }, get CFG() { return CFG; }, mergeState, progressEntry };
