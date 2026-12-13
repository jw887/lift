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

function doGet() {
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
