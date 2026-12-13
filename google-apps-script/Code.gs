/**
 * Lift — Google Drive sync backend (Google Apps Script web app)
 *
 * Stores your Lift data as one JSON file in a "Lift Sync" folder in YOUR Google
 * Drive, and keeps a dated backup copy for each day you sync (last 60 days).
 *
 * SETUP (once):
 *   1. Go to https://script.google.com → New project → paste this whole file
 *      over the default code → Save.
 *   2. Choose the function "setup" in the toolbar and press Run. Approve the
 *      Google permission prompt (Advanced → Go to project → Allow).
 *   3. Open "Execution log" — copy the SYNC KEY it prints.
 *   4. Deploy → New deployment → type: Web app.
 *        Execute as: Me      Who has access: Anyone
 *      Deploy → copy the Web app URL (ends in /exec).
 *   5. In the Lift app: Settings → Google Drive sync → paste the URL and key.
 *
 * "Anyone" only means the URL is reachable without a Google login (the phone
 * app can't log in to Google). Every request must carry the secret key, and
 * the script only ever touches the one folder it created.
 * To lock out access later: run "rotateKey" (and paste the new key in the app),
 * or archive the deployment.
 */

var FOLDER_NAME = 'Lift Sync';
var FILE_NAME = 'lift-data.json';
var KEEP_BACKUPS = 60;

function setup() {
  var props = PropertiesService.getScriptProperties();
  var key = props.getProperty('SYNC_KEY');
  if (!key) {
    key = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8);
    props.setProperty('SYNC_KEY', key);
  }
  getFolder_();
  Logger.log('SYNC KEY (paste into the Lift app): ' + key);
  Logger.log('Data folder in your Drive: ' + FOLDER_NAME);
}

function rotateKey() {
  PropertiesService.getScriptProperties().deleteProperty('SYNC_KEY');
  setup();
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.code || p.error) return stravaCallback_(p);
  return json_({ ok: true, app: 'lift-sync', hint: 'Send POST requests from the Lift app.' });
}

function doPost(e) {
  var req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'Bad request' }); }
  var key = PropertiesService.getScriptProperties().getProperty('SYNC_KEY');
  if (!key) return json_({ ok: false, error: 'Run setup() in the script editor first' });
  if (!req || req.key !== key) return json_({ ok: false, error: 'Wrong sync key' });

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var folder = getFolder_();
    if (req.action === 'pull') {
      var merged = applyInbox_(folder);
      if (merged) return json_({ ok: true, data: merged });
      var f = findFile_(folder, FILE_NAME);
      return json_({ ok: true, data: f ? JSON.parse(f.getBlob().getDataAsString()) : null });
    }
    if (req.action === 'push') {
      var d = req.data;
      if (!d || !d.exercises || !d.plans || !d.sessions || !d.targets) return json_({ ok: false, error: 'Missing data' });
      var text = JSON.stringify(d);
      writeFile_(folder, FILE_NAME, text);
      var tz = Session.getScriptTimeZone() || 'Asia/Kuala_Lumpur';
      writeFile_(backupFolder_(folder), 'lift-backup-' + Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd') + '.json', text);
      pruneBackups_(backupFolder_(folder));
      return json_({ ok: true, saved: new Date().toISOString() });
    }
    return json_({ ok: false, error: 'Unknown action' });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

// ── inbox: plans dropped into "Lift Sync/inbox" by you or Claude ───────────
// Any .json file there that looks like a Lift backup ({exercises, plans,
// targets, sessions}, each record with id + u) is merged into lift-data.json on
// the next pull, newest `u` wins, the same rule the app uses. A merged file is
// moved to the trash; a file that can't be read is renamed "FAILED-…" and left.
function applyInbox_(folder) {
  var it = folder.getFoldersByName('inbox');
  if (!it.hasNext()) return null;
  var inbox = it.next(), files = inbox.getFiles(), found = [];
  while (files.hasNext()) {
    var f = files.next();
    if (!f.isTrashed() && /\.json$/i.test(f.getName()) && f.getName().indexOf('FAILED-') !== 0) found.push(f);
  }
  if (!found.length) return null;
  var cur = findFile_(folder, FILE_NAME);
  var data = cur ? JSON.parse(cur.getBlob().getDataAsString()) : { exercises: [], plans: [], targets: [], sessions: [] };
  var changed = false;
  found.sort(function (a, b) { return a.getName() < b.getName() ? -1 : 1; });
  for (var i = 0; i < found.length; i++) {
    try {
      var d = JSON.parse(found[i].getBlob().getDataAsString());
      if (!d || !Array.isArray(d.exercises) || !Array.isArray(d.plans) || !Array.isArray(d.targets) || !Array.isArray(d.sessions)) throw new Error('not a Lift file');
      // (schedule and checks are optional)
      // merge every collection the file carries (exercises, plans, targets, sessions, schedule, checks…)
      Object.keys(d).forEach(function (k) { if (Array.isArray(d[k])) data[k] = mergeColl_(data[k], d[k]); });
      found[i].setTrashed(true);
      changed = true;
    } catch (err) {
      found[i].setName('FAILED-' + found[i].getName());
    }
  }
  if (!changed) return null;
  writeFile_(folder, FILE_NAME, JSON.stringify(data));
  return data;
}
function mergeColl_(a, b) {
  var m = {}, order = [];
  (a || []).concat(b || []).forEach(function (r) {
    if (!r || r.id == null) return;
    var c = m[r.id];
    if (!c) order.push(r.id);
    if (!c || (r.u || 0) > (c.u || 0)) m[r.id] = r;
  });
  return order.map(function (id) { return m[id]; });
}

// ── helpers ────────────────────────────────────────────────────────────────
function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function getFolder_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('FOLDER_ID');
  if (id) { try { var f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  var folder = DriveApp.createFolder(FOLDER_NAME);
  props.setProperty('FOLDER_ID', folder.getId());
  return folder;
}
function backupFolder_(parent) {
  var it = parent.getFoldersByName('backups');
  return it.hasNext() ? it.next() : parent.createFolder('backups');
}
function findFile_(folder, name) {
  var it = folder.getFilesByName(name);
  while (it.hasNext()) { var f = it.next(); if (!f.isTrashed()) return f; }
  return null;
}
function writeFile_(folder, name, text) {
  var f = findFile_(folder, name);
  if (f) f.setContent(text); else folder.createFile(name, text, MimeType.PLAIN_TEXT);
}
function pruneBackups_(folder) {
  var files = [], it = folder.getFiles();
  while (it.hasNext()) files.push(it.next());
  files.sort(function (a, b) { return b.getName() < a.getName() ? -1 : 1; });
  for (var i = KEEP_BACKUPS; i < files.length; i++) files[i].setTrashed(true);
}

// ── Strava: pull your runs into Lift (free Strava API, no subscription) ─────
// One-time setup:
//   1. strava.com/settings/api → create an app. Authorization Callback Domain:
//      script.google.com
//   2. Here: Project Settings (⚙️) → Script properties → add
//      STRAVA_CLIENT_ID and STRAVA_CLIENT_SECRET from that page.
//   3. Run "connectStrava" below, open the link it logs, tap Authorize.
// After that, syncStrava runs every hour: each new run is dropped into
// "Lift Sync/inbox" (merged on the app's next sync), stored under `runs`, and
// ticks the matching run/test/race planned for that day.
function connectStrava() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('STRAVA_CLIENT_ID');
  if (!id || !props.getProperty('STRAVA_CLIENT_SECRET')) throw new Error('Add STRAVA_CLIENT_ID and STRAVA_CLIENT_SECRET in Project Settings → Script properties first.');
  var state = Utilities.getUuid();
  props.setProperty('STRAVA_STATE', state);
  var url = 'https://www.strava.com/oauth/authorize?client_id=' + encodeURIComponent(id) +
    '&response_type=code&approval_prompt=auto&scope=activity:read_all' +
    '&redirect_uri=' + encodeURIComponent(stravaRedirect_()) + '&state=' + state;
  // hourly sync trigger (only one)
  var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'syncStrava'; });
  if (!has) ScriptApp.newTrigger('syncStrava').timeBased().everyHours(1).create();
  Logger.log('Open this link and tap Authorize:\n' + url);
  return url;
}
function stravaRedirect_() {
  var u = PropertiesService.getScriptProperties().getProperty('WEBAPP_URL') || ScriptApp.getService().getUrl();
  return u.replace(/\/dev$/, '/exec');
}
function stravaCallback_(p) {
  var props = PropertiesService.getScriptProperties();
  var page = function (msg) { return HtmlService.createHtmlOutput('<meta name="viewport" content="width=device-width,initial-scale=1"><div style="font:18px -apple-system,sans-serif;padding:32px;text-align:center">' + msg + '</div>'); };
  if (p.error) return page('Strava was not connected (' + p.error + ').');
  if (!p.state || p.state !== props.getProperty('STRAVA_STATE')) return page('This link has expired. Run connectStrava again.');
  var r = UrlFetchApp.fetch('https://www.strava.com/oauth/token', { method: 'post', muteHttpExceptions: true, payload: {
    client_id: props.getProperty('STRAVA_CLIENT_ID'), client_secret: props.getProperty('STRAVA_CLIENT_SECRET'),
    code: p.code, grant_type: 'authorization_code' } });
  var j = JSON.parse(r.getContentText());
  if (!j.refresh_token) return page('Strava said no: ' + (j.message || r.getResponseCode()));
  props.setProperties({ STRAVA_REFRESH: j.refresh_token, STRAVA_ACCESS: j.access_token, STRAVA_EXPIRES: String(j.expires_at) });
  props.deleteProperty('STRAVA_STATE');
  var n = 0;
  try { n = syncStrava(); } catch (err) {}
  return page('✅ Strava connected' + (j.athlete ? ' for ' + (j.athlete.firstname || '') : '') + '.<br><br>' + n + ' recent run(s) sent to Lift. New runs arrive within an hour.<br><br>You can close this page.');
}
function stravaToken_() {
  var props = PropertiesService.getScriptProperties();
  var exp = Number(props.getProperty('STRAVA_EXPIRES') || 0);
  if (exp - 120 > Date.now() / 1000) return props.getProperty('STRAVA_ACCESS');
  var refresh = props.getProperty('STRAVA_REFRESH');
  if (!refresh) throw new Error('Strava is not connected yet: run connectStrava.');
  var j = JSON.parse(UrlFetchApp.fetch('https://www.strava.com/oauth/token', { method: 'post', payload: {
    client_id: props.getProperty('STRAVA_CLIENT_ID'), client_secret: props.getProperty('STRAVA_CLIENT_SECRET'),
    refresh_token: refresh, grant_type: 'refresh_token' } }).getContentText());
  props.setProperties({ STRAVA_REFRESH: j.refresh_token, STRAVA_ACCESS: j.access_token, STRAVA_EXPIRES: String(j.expires_at) });
  return j.access_token;
}
// Returns how many runs were sent.
function syncStrava() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('STRAVA_REFRESH')) return 0;
  var after = Number(props.getProperty('STRAVA_LAST') || 0) || Math.floor(Date.now() / 1000) - 14 * 86400;
  var res = UrlFetchApp.fetch('https://www.strava.com/api/v3/athlete/activities?per_page=50&after=' + after,
    { headers: { Authorization: 'Bearer ' + stravaToken_() }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('Strava ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
  var acts = JSON.parse(res.getContentText()).filter(function (a) { return /Run/.test(a.sport_type || a.type || ''); });
  if (!acts.length) return 0;
  var folder = getFolder_(), cur = findFile_(folder, FILE_NAME);
  var data = cur ? JSON.parse(cur.getBlob().getDataAsString()) : {};
  var sched = {}, done = {};
  (data.schedule || []).forEach(function (r) { if (!r.deleted) sched[r.id] = r; });
  (data.checks || []).forEach(function (c) { if (c.done) done[c.id] = true; });
  var now = Date.now(), runs = [], checks = [], last = after;
  acts.sort(function (a, b) { return a.start_date < b.start_date ? -1 : 1; });
  acts.forEach(function (a) {
    var date = String(a.start_date_local).slice(0, 10);
    var km = Math.round(a.distance / 10) / 100;
    var run = { id: 'strava-' + a.id, date: date, name: a.name, sport: a.sport_type || a.type, km: km,
      movingSec: a.moving_time, elapsedSec: a.elapsed_time,
      paceSecPerKm: a.distance > 0 ? Math.round(a.moving_time / (a.distance / 1000)) : null,
      avgHr: a.average_heartrate || null, maxHr: a.max_heartrate || null,
      cadence: a.average_cadence ? Math.round(a.average_cadence * 2) : null,   // Strava stores one-foot cadence for runs
      elevM: a.total_elevation_gain || 0, start: a.start_date_local, u: now };
    runs.push(run);
    var items = ((sched[date] || {}).items || []).filter(function (it) { return /^(run|test|race)$/.test(it.kind); });
    var it = items.filter(function (x) { return !done[x.id]; })[0] || items[0];
    if (it) { checks.push({ id: it.id, done: true, undone: false, actual: run.id, u: now }); done[it.id] = true; }
    last = Math.max(last, Math.floor(new Date(a.start_date).getTime() / 1000));
  });
  var inboxIt = folder.getFoldersByName('inbox');
  var inbox = inboxIt.hasNext() ? inboxIt.next() : folder.createFolder('inbox');
  inbox.createFile('strava-' + now + '.json', JSON.stringify({ exercises: [], plans: [], targets: [], sessions: [], runs: runs, checks: checks }), MimeType.PLAIN_TEXT);
  props.setProperty('STRAVA_LAST', String(last));
  return runs.length;
}
