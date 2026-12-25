/**
 * מערכת ה-QR לחתונה של נועם ומוריאל – השרת.
 *
 * הקובץ הזה רץ ב-Google Apps Script, בתוך Google Sheet בחשבון של נועם.
 * הטבלה היא מסד הנתונים, והתמונות נשמרות ב-Google Drive.
 * הוראות התקנה: README.md במאגר.
 *
 * הסקריפט מורשה לגשת רק לטבלה שלו ולקבצים שהוא עצמו יצר ב-Drive
 * (ההרשאות מוגדרות ב-appsscript.json).
 */

const VERSION = '2026-12-25.1';

const CFG = {
  SITE: 'https://noam1368.github.io/wedding/',
  ALLOWED_ORIGINS: ['https://noam1368.github.io'],
  MAX_WAITING_MAGNETS: 3, // מגנטים של אורח אחד שמחכים בתור בבת אחת
  MAX_TOTAL_MAGNETS: 0,   // מגנטים לאורח לכל הערב. 0 = בלי הגבלה
  MAX_OPEN_SONGS: 3,      // כמה שירים של אורח יכולים לחכות ל-DJ בבת אחת
  LONG_BLESSING: 260,     // ברכה ארוכה מזה (או עם תמונה/סרטון ויותר מ-90 תווים) מקבלת עמוד שלם: שני המקומות של העמוד
  LONG_WITH_MEDIA: 90,         // כל שיר של אורח שהגיע ל-5 לבבות (כמו שמוצג, כולל הלב שלו) נותן לו עוד בקשה
  MAX_FILE_MB: 40,
  MAX_VIDEO_MB: 200,      // סרטון לספר הברכות (עד דקה, נבדק בטלפון)
  COUPLE_VIDEO_MB: 200,   // סרטון ב"תמונות לזוג" בערב החתונה (הדף מגביל לדקה)
  COUPLE_VIDEO_MB_AFTER: 300, // ומשתיים בלילה, בלי הגבלת אורך
  VIDEO_FREE_FROM: '2026-12-28T00:00:00Z', // 02:00 בלילה בישראל, כבר בדרך הביתה
  MAX_BLESSINGS: 3,       // ברכות מאותו טלפון (משפחה עם טלפון אחד)
  MAX_BLESSING_CHARS: 1000,
  BOOK_SLOTS: 2000,       // מקומות בספר. בכל עמוד 2
  BOOK_CACHE_SEC: 10,
  CHUNK: 1572864,         // 1.5MB, כפולה של 256KB כמו ש-Drive דורש
  DL_CHUNK: 3145728,      // הורדה לצלם: 3MB בכל בקשה, אם הדף לא ביקש אחרת
  DL_CHUNK_MAX: 20971520, // הדף יכול לבקש עד 20MB בבקשה אחת (בדרך כלל כל התמונה בבת אחת)
  THUMBS_PER_CALL: 4,     // תמונות מוקטנות שהשרת מכין בכל רענון של מסך הצלם
  LIST_CACHE_SEC: 6,
};

// כל טבלה: שם הגיליון, ועמודות [מפתח בקוד, כותרת בגיליון].
const TABLES = {
  guests: {
    sheet: 'אורחים', rows: 2000,
    cols: [['id', 'מזהה'], ['name', 'שם'], ['phone', 'טלפון'], ['token', 'קוד גישה'], ['createdAt', 'נרשם']],
  },
  songs: {
    sheet: 'שירים', rows: 2000, status: ['pending', 'approved', 'rejected', 'played'],
    cols: [['id', 'מזהה'], ['title', 'שיר'], ['artist', 'זמר'], ['itunesId', 'iTunes'], ['art', 'תמונה'],
      ['guestId', 'ביקש (מזהה)'], ['guestName', 'ביקש'], ['createdAt', 'זמן'], ['status', 'מצב'], ['decidedAt', 'זמן החלטה']],
  },
  votes: {
    sheet: 'קולות', rows: 6000,
    cols: [['songId', 'שיר (מזהה)'], ['guestId', 'אורח (מזהה)'], ['createdAt', 'זמן']],
  },
  magnets: {
    sheet: 'מגנטים', rows: 3000, status: ['waiting', 'printed'],
    cols: [['id', 'מזהה'], ['guestId', 'אורח (מזהה)'], ['guestName', 'אורח'], ['fileId', 'קובץ (מזהה)'], ['fileName', 'שם הקובץ'],
      ['size', 'גודל'], ['createdAt', 'זמן'], ['status', 'מצב'], ['printedAt', 'הודפס'], ['downloadedAt', 'ירד למחשב']],
  },
  photos: {
    sheet: 'תמונות', rows: 6000,
    cols: [['id', 'מזהה'], ['guestId', 'אורח (מזהה)'], ['guestName', 'אורח'], ['kind', 'סוג'], ['fileId', 'קובץ (מזהה)'],
      ['fileName', 'שם הקובץ'], ['size', 'גודל'], ['mime', 'פורמט'], ['mode', 'דרך'], ['createdAt', 'זמן'],
      ['shared', 'בגלריה'], ['status', 'מצב']],
    status: ['visible', 'hidden'], // hidden = נועם ומוריאל הסתירו את התמונה מהגלריה
  },
  blessings: {
    sheet: 'ברכות', rows: 2000, status: ['visible', 'hidden', 'deleted'],
    cols: [['id', 'מזהה'], ['slot', 'מקום בספר'], ['guestId', 'אורח (מזהה)'], ['guestName', 'אורח'], ['signature', 'חתימה'],
      ['text', 'ברכה'], ['font', 'פונט'], ['fileId', 'קובץ (מזהה)'], ['mediaType', 'סוג קובץ'], ['createdAt', 'זמן'], ['status', 'מצב']],
  },
  feedback: { // אורחים מדווחים על באג או מציעים רעיון (הכפתור בתחתית הדף). האיפוס לא מוחק את הגיליון הזה.
    sheet: 'משוב', rows: 1000,
    cols: [['time', 'זמן'], ['guestId', 'אורח (מזהה)'], ['name', 'שם'], ['kind', 'סוג'], ['text', 'מה כתבו'], ['page', 'איפה בדף'], ['ua', 'טלפון/דפדפן']],
  },
  log: {
    sheet: 'שגיאות', rows: 2000,
    cols: [['time', 'זמן'], ['action', 'פעולה'], ['guestId', 'אורח'], ['error', 'שגיאה']],
  },
};

const KINDS = { couple: 'FOLDER_COUPLE', magnet: 'FOLDER_MAGNETS', blessing: 'FOLDER_BLESSINGS', test: 'FOLDER_TEST' };
const MIME_BY_EXT = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', heif: 'image/heif', webp: 'image/webp', gif: 'image/gif',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', '3gp': 'video/3gpp',
};
const EXT_BY_MIME = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/heic': 'heic', 'image/heif': 'heif', 'image/webp': 'webp', 'image/gif': 'gif',
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/3gpp': '3gp',
};
const FONTS = ['frank', 'bellefair', 'assistant', 'playpen']; // הפונטים שנועם בחר לספר הברכות
const UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,size,mimeType,parents';
const DRIVE_URL = 'https://www.googleapis.com/drive/v3/';

// ---------------------------------------------------------------------------
// כניסה

function doGet(e) {
  const p = (e && e.parameter) || {};
  return respond(route(p.action ? p : { action: 'ping' }));
}

function doPost(e) {
  let p;
  try {
    p = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return respond({ ok: false, error: 'bad_json', message: 'בקשה לא תקינה' });
  }
  return respond(route(p));
}

function respond(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

const ACTIONS = {
  ping, register, songs: songsList, addSong, vote, unsong, gallery,
  startUpload, uploadChunk, finishUpload, myStatus, unmagnet, clientError, feedback,
  djList, djSet, djOpen, phList, phSet, phOpen, phFile, phGot, stats,
  book: bookList, bless, rebless, unbless,
};

let ACTION = '';
function route(p) {
  const fn = Object.prototype.hasOwnProperty.call(ACTIONS, p.action) ? ACTIONS[p.action] : null;
  if (!fn) return { ok: false, error: 'unknown_action', message: 'פעולה לא מוכרת' };
  ACTION = p.action;
  const t0 = Date.now();
  console.log('start ' + p.action); // shown in the executions list, also for a run that never ends
  try {
    const out = fn(p) || {};
    out.ok = true;
    const ms = Date.now() - t0;
    if (ms > 25000) logError('slow:' + p.action, p.guestId, ms + 'ms');
    return out;
  } catch (err) {
    const code = err.code || 'server_error';
    if (code === 'busy') logError('busy:' + p.action, p.guestId, 'waited ' + (Date.now() - t0) + 'ms');
    if (!err.code || code === 'drive_error') logError(p.action, p.guestId, err);
    return { ok: false, error: code, message: err.code ? err.message : 'שגיאה בשרת, נסו שוב' };
  }
}

// ---------------------------------------------------------------------------
// עזרים

function fail(code, message) {
  const e = new Error(message || code);
  e.code = code;
  throw e;
}

function nowIso() { return new Date().toISOString(); }

function rid(prefix, n) { return prefix + Utilities.getUuid().replace(/-/g, '').slice(0, n || 8); }

function clean(s, max) {
  return String(s == null ? '' : s)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[=]+/, '') // שלא ייכתב בטבלה כנוסחה
    .slice(0, max || 100)
    .trim();
}

// כמו clean, אבל משאיר ירידות שורה (לברכה)
function cleanText(s, max) {
  return String(s == null ? '' : s)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .replace(/^[=+@-]+/, '')
    .slice(0, max || 1000)
    .trim();
}

function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/[\u0591-\u05C7]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function normPhone(p) {
  let d = String(p == null ? '' : p).replace(/[^\d+]/g, '');
  if (d.indexOf('+972') === 0) d = '0' + d.slice(4);
  else if (d.indexOf('972') === 0 && d.length === 12) d = '0' + d.slice(3);
  d = d.replace(/\+/g, '');
  if (/^5\d{8}$/.test(d)) d = '0' + d; // אם הטבלה מחקה את ה-0 בהתחלה
  return d;
}

function validPhone(d) { return /^05\d{8}$/.test(d) || /^0[2-9]\d{7}$/.test(d) || /^[1-9]\d{9,14}$/.test(d); }

function byTime(a, b) { return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0; }

function prop(k) { return PropertiesService.getScriptProperties().getProperty(k) || ''; }
function setProp(k, v) { PropertiesService.getScriptProperties().setProperty(k, String(v)); }

function cacheGet(k) {
  try { const v = CacheService.getScriptCache().get(k); return v ? JSON.parse(v) : null; } catch (e) { return null; }
}
function cachePut(k, v, sec) {
  try { CacheService.getScriptCache().put(k, JSON.stringify(v), sec || 600); } catch (e) { /* ערך גדול מדי */ }
}
function cachePutBig(k, v, sec) {
  try {
    const txt = JSON.stringify(v);
    const parts = {};
    const n = Math.ceil(txt.length / 90000) || 1;
    for (let i = 0; i < n; i++) parts[k + '_' + i] = txt.slice(i * 90000, (i + 1) * 90000);
    parts[k + '_n'] = String(n);
    CacheService.getScriptCache().putAll(parts, sec || 60);
  } catch (e) { /* בלי מטמון, קוראים מהטבלה */ }
}
function cacheGetBig(k) {
  try {
    const c = CacheService.getScriptCache();
    const n = Number(c.get(k + '_n'));
    if (!n) return null;
    const keys = [];
    for (let i = 0; i < n; i++) keys.push(k + '_' + i);
    const got = c.getAll(keys);
    let txt = '';
    for (let i = 0; i < n; i++) { if (got[keys[i]] == null) return null; txt += got[keys[i]]; }
    return JSON.parse(txt);
  } catch (e) { return null; }
}
function cacheDel(k) {
  try { CacheService.getScriptCache().remove(k); } catch (e) { /* לא חשוב */ }
}

// The lock keeps writes in order. In the load test one run held it for about 6 minutes, and every write in that
// time got "busy". A write that stays correct without the lock (orElse: adding a row, or updating one row of its
// own) waits 15 seconds and then goes ahead without it, so photos, magnets, songs and the DJ's and the
// photographer's work are never lost. A blessing still needs the lock (two guests must not get the same place).
function locked(fn, orElse) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(orElse ? 15000 : 20000)) {
    if (!orElse) fail('busy', 'השרת עמוס כרגע, נסו שוב בעוד רגע');
    logError('nolock:' + ACTION, '', 'ran without the lock');
    const out = fn();
    SpreadsheetApp.flush();
    return out;
  }
  const t0 = Date.now();
  let t1 = 0;
  try {
    const out = fn();
    t1 = Date.now();
    SpreadsheetApp.flush();
    return out;
  } finally {
    lock.releaseLock();
    // who holds the lock for long, and where (the work or the flush): for the "busy" minutes seen in the load test
    const ms = Date.now() - t0;
    console.log('lock held ' + ms + 'ms by ' + ACTION + ' (work ' + ((t1 || Date.now()) - t0) + 'ms)');
    if (ms > 8000) { try { logError('slow_lock:' + ACTION, '', 'held ' + ms + 'ms (work ' + ((t1 || Date.now()) - t0) + 'ms)'); } catch (e) { /* */ } }
  }
}

function logError(action, guestId, err) {
  try {
    addRow('log', { time: nowIso(), action: action || '', guestId: guestId || '', error: String(err && (err.stack || err.message) || err).slice(0, 500) });
  } catch (e) { /* לא מפילים בקשה בגלל לוג */ }
}

// ---------------------------------------------------------------------------
// הטבלה

function keysOf(t) { return TABLES[t].cols.map(c => c[0]); }

function tableSheet(t) {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const sh = book.getSheetByName(TABLES[t].sheet);
  if (sh) return sh;
  if (!prop('FOLDER_MAGNETS')) fail('not_setup', 'המערכת עוד לא הותקנה');
  return setupTable(book, t); // טבלה חדשה בגרסה חדשה של הקוד
}

function setupTable(book, t) {
  const def = TABLES[t];
  const sh = book.getSheetByName(def.sheet) || book.insertSheet(def.sheet);
  if (sh.getMaxRows() < def.rows) sh.insertRowsAfter(sh.getMaxRows(), def.rows - sh.getMaxRows());
  // טקסט פשוט, כדי שהטבלה לא תמחק 0 בהתחלה של מספר טלפון ולא תהפוך זמנים לתאריכים
  sh.getRange(1, 1, sh.getMaxRows(), def.cols.length).setNumberFormat('@');
  sh.getRange(1, 1, 1, def.cols.length).setValues([def.cols.map(c => c[1])]).setFontWeight('bold').setBackground('#e3ece5');
  sh.setFrozenRows(1);
  if (def.status) {
    const col = keysOf(t).indexOf('status') + 1;
    const rule = SpreadsheetApp.newDataValidation().requireValueInList(def.status, true).setAllowInvalid(false).build();
    sh.getRange(2, col, sh.getMaxRows() - 1, 1).setDataValidation(rule);
  }
  return sh;
}

function cell(v) { return v instanceof Date ? v.toISOString() : v == null ? '' : String(v); }

function rows(t) {
  const sh = tableSheet(t);
  const keys = keysOf(t);
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, keys.length).getValues()
    .map((r, i) => {
      const o = { _row: i + 2 };
      keys.forEach((k, j) => { o[k] = cell(r[j]); });
      return o;
    })
    .filter(o => o[keys[0]] !== '');
}

function rowValues(t, o) { return keysOf(t).map(k => (o[k] == null ? '' : String(o[k]))); }

function addRow(t, o) { tableSheet(t).appendRow(rowValues(t, o)); }

// a row is emptied, never deleted: rows below keep their numbers, so a write that runs without the lock
// (see locked) can never land on the wrong row. rows() skips empty rows.
function clearRow(t, o) { tableSheet(t).getRange(o._row, 1, 1, keysOf(t).length).clearContent(); }

function setRow(t, o) { tableSheet(t).getRange(o._row, 1, 1, keysOf(t).length).setValues([rowValues(t, o)]); }

// ---------------------------------------------------------------------------
// אורחים

// המפתח כולל "דור", כדי שאחרי clearTestData אורחים ישנים לא יזוהו מהזיכרון.
function guestKey(id) { return 'g' + (prop('GEN') || '0') + '_' + id; }

function guestById(id) {
  if (!id || typeof id !== 'string') return null;
  const c = cacheGet(guestKey(id));
  if (c) return c;
  const g = rows('guests').find(r => r.id === id);
  if (!g) return null;
  delete g._row;
  cachePut(guestKey(id), g, 21600);
  return g;
}

function auth(p) {
  const g = guestById(p.guestId);
  if (!g || !p.token || g.token !== p.token) fail('auth', 'צריך להירשם שוב');
  return g;
}

function ping() {
  return {
    time: nowIso(), version: VERSION, setup: !!prop('FOLDER_MAGNETS'),
    songsOpen: prop('SONGS_OPEN') !== '0', magnetsOpen: prop('MAGNETS_OPEN') !== '0',
    gen: prop('GEN') || '0', // changes after a reset: phones forget what they remember
  };
}

function register(p) {
  const name = clean(p.name, 40);
  const phone = normPhone(p.phone);
  if (name.length < 2) fail('bad_name', 'נא לכתוב שם');
  if (!validPhone(phone)) fail('bad_phone', 'מספר הטלפון לא נראה תקין');
  return locked(() => {
    let g = rows('guests').find(r => normPhone(r.phone) === phone);
    if (g) {
      if (g.name !== name) { g.name = name; setRow('guests', g); }
      cacheDel(guestKey(g.id));
    } else {
      g = { id: rid('g', 8), name, phone, token: 't' + Utilities.getUuid().replace(/-/g, ''), createdAt: nowIso() };
      addRow('guests', g);
    }
    return { guestId: g.id, token: g.token, name: g.name };
  }, true);
}

// ---------------------------------------------------------------------------
// שירים

function songKey(title, artist) { return norm(title) + '|' + norm(artist); }

function votesBySong() {
  const by = {};
  rows('votes').forEach(v => { (by[v.songId] = by[v.songId] || []).push(v.guestId); });
  return by;
}

function songsList() {
  const cached = cacheGet('songs');
  if (cached) return cached;
  const by = votesBySong();
  const out = {
    open: prop('SONGS_OPEN') !== '0',
    max: CFG.MAX_OPEN_SONGS,
    songs: rows('songs').map(s => ({ id: s.id, t: s.title, a: s.artist, art: s.art, i: s.itunesId, s: s.status || 'pending', at: s.createdAt, d: s.decidedAt, g: s.guestId, n: s.guestName, vs: by[s.id] || [] })),
  };
  cachePut('songs', out, CFG.LIST_CACHE_SEC);
  return out;
}

function addSong(p) {
  const g = auth(p);
  const title = clean(p.title, 120);
  const artist = clean(p.artist, 80);
  const itunesId = String(p.itunesId || '').replace(/\D/g, '').slice(0, 20);
  const art = /^https:\/\/[a-z0-9.-]+\.mzstatic\.com\/[^\s"'<>]+$/i.test(String(p.art || '')) ? String(p.art).slice(0, 300) : '';
  if (!title) fail('bad_song', 'נא לכתוב שם של שיר');
  if (prop('SONGS_OPEN') === '0') fail('songs_closed', 'DJ שוהם סגרה את הבקשות לעכשיו');
  return locked(() => {
    const songs = rows('songs');
    // אותו שיר: אותו מזהה iTunes, או אותו שם שיר כשהזמר זהה או חסר באחד מהם
    // (iTunes כותב לפעמים את הזמר באנגלית, והאורח בעברית)
    const t = norm(title);
    const a = norm(artist);
    let s = songs.find(x => (itunesId && x.itunesId === itunesId) ||
      (norm(x.title) === t && (norm(x.artist) === a || !a || !norm(x.artist))));
    const existed = !!s;
    if (s && s.status === 'played') fail('already_played', 'נו באמת... כבר היה את זה, איפה הייתם? יאללה, תנו שיר אחר 😉');
    if (!s) {
      const open = songs.filter(x => x.guestId === g.id && (x.status || 'pending') === 'pending').length;
      if (open >= CFG.MAX_OPEN_SONGS) {
        fail('too_many_songs', 'יש לכם כבר ' + CFG.MAX_OPEN_SONGS + ' שירים אצל DJ שוהם, תנו לה לנגן אותם קודם 😄');
      }
      s = { id: rid('s', 7), title, artist, itunesId, art, guestId: g.id, guestName: g.name, createdAt: nowIso(), status: 'pending', decidedAt: '' };
      addRow('songs', s);
    }
    if (!rows('votes').some(v => v.songId === s.id && v.guestId === g.id)) {
      addRow('votes', { songId: s.id, guestId: g.id, createdAt: nowIso() });
    }
    cacheDel('songs');
    return { songId: s.id, existed, own: s.guestId === g.id, status: s.status || 'pending' };
  }, true);
}

function vote(p) {
  const g = auth(p);
  const on = !(p.on === false || p.on === 'false' || p.on === 0);
  return locked(() => {
    const song = rows('songs').find(s => s.id === p.songId) || fail('no_song', 'השיר לא נמצא');
    if (song.guestId === g.id) fail('own_song', 'זה השיר שביקשת. הלב שלך כבר נספר.');
    if (on && song.status === 'played') fail('played', 'השיר הזה כבר נוגן');
    const mine = rows('votes').filter(v => v.songId === p.songId && v.guestId === g.id);
    if (on && !mine.length) addRow('votes', { songId: p.songId, guestId: g.id, createdAt: nowIso() });
    if (!on && mine.length) {
      const sh = tableSheet('votes');
      mine.map(v => v._row).sort((a, b) => b - a).forEach(r => sh.deleteRow(r));
    }
    cacheDel('songs');
    return { voted: on };
  });
}

// אורח מסיר שיר שהוא ביקש, כל עוד ה-DJ לא החליט עליו. הלבבות של השיר נמחקים איתו.
function unsong(p) {
  const g = auth(p);
  return locked(() => {
    const song = rows('songs').find(s => s.id === p.songId);
    if (!song) return { removed: true, existed: false }; // כבר הוסר (לחיצה כפולה)
    if (song.guestId !== g.id) fail('not_yours', 'אפשר להסיר רק שיר שביקשתם');
    if ((song.status || 'pending') !== 'pending') fail('decided', 'DJ שוהם כבר החליטה על השיר הזה, אז הוא נשאר 😉');
    rows('votes').filter(v => v.songId === song.id).forEach(clearRow.bind(null, 'votes'));
    clearRow('songs', song);
    cacheDel('songs');
    return { removed: true, existed: true };
  }, true);
}

// ---------------------------------------------------------------------------
// העלאות ל-Drive

function fileExt(name, mime) {
  const m = /\.([a-z0-9]{2,5})$/i.exec(String(name || ''));
  const e = m ? m[1].toLowerCase() : '';
  if (MIME_BY_EXT[e]) return e === 'jpeg' ? 'jpg' : e;
  return EXT_BY_MIME[mime] || 'jpg';
}

function safeName(s) { return clean(s, 30).replace(/[\\/:*?"<>|#%]+/g, '-').replace(/\s+/g, ' ') || 'אורח'; }

function stamp() { return Utilities.formatDate(new Date(), 'Asia/Jerusalem', 'yyyy-MM-dd_HH-mm-ss'); }

function driveToken() { return ScriptApp.getOAuthToken(); }

function hdr(res, name) {
  const h = (res.getAllHeaders ? res.getAllHeaders() : res.getHeaders()) || {};
  const key = Object.keys(h).find(k => k.toLowerCase() === name.toLowerCase());
  const v = key ? h[key] : '';
  return Array.isArray(v) ? v[0] : v;
}

function drive(method, path, body) {
  const opts = { method, headers: { Authorization: 'Bearer ' + driveToken() }, muteHttpExceptions: true };
  if (body) { opts.contentType = 'application/json; charset=UTF-8'; opts.payload = JSON.stringify(body); }
  const res = UrlFetchApp.fetch(DRIVE_URL + path, opts);
  const code = res.getResponseCode();
  if (code === 404) return null;
  if (code >= 300) fail('drive_error', 'Drive ' + code + ': ' + res.getContentText().slice(0, 300));
  const txt = res.getContentText();
  return txt ? JSON.parse(txt) : {};
}

function driveGet(id) {
  if (!/^[\w-]{10,200}$/.test(String(id || ''))) return null;
  return drive('get', 'files/' + encodeURIComponent(id) + '?fields=id,name,size,mimeType,parents,trashed');
}

function driveFind(folderId, name) {
  const q = "'" + folderId + "' in parents and name = '" + String(name).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "' and trashed = false";
  const r = drive('get', 'files?pageSize=5&fields=files(id,name,size,mimeType,parents)&q=' + encodeURIComponent(q));
  return (r && r.files && r.files[0]) || null;
}

function createSession(fileName, mime, size, folderId, who, origin) {
  const meta = { name: fileName, parents: [folderId], description: 'הועלה על ידי ' + who };
  const base = { Authorization: 'Bearer ' + driveToken(), 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(size) };
  const opts = headers => ({
    method: 'post', contentType: 'application/json; charset=UTF-8', payload: JSON.stringify(meta),
    headers, muteHttpExceptions: true, followRedirects: false,
  });
  let res = null;
  // Origin מאפשר לדפדפן של האורח להעלות ישירות ל-Drive
  if (CFG.ALLOWED_ORIGINS.indexOf(origin) >= 0) {
    try { res = UrlFetchApp.fetch(UPLOAD_URL, opts(Object.assign({ Origin: origin }, base))); } catch (e) { res = null; }
    if (res && res.getResponseCode() !== 200) res = null;
  }
  if (!res) res = UrlFetchApp.fetch(UPLOAD_URL, opts(base));
  if (res.getResponseCode() !== 200) fail('drive_error', 'Drive ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 300));
  const loc = hdr(res, 'Location');
  if (!loc) fail('drive_error', 'Drive did not return an upload session');
  return loc;
}

function kindByFolder(parents) {
  if ((parents || []).indexOf(prop('FOLDER_PRINTED')) >= 0) return 'magnet';
  const ks = Object.keys(KINDS);
  for (let i = 0; i < ks.length; i++) {
    if ((parents || []).indexOf(prop(KINDS[ks[i]])) >= 0) return ks[i];
  }
  return '';
}

function startUpload(p) {
  const g = auth(p);
  const kind = Object.prototype.hasOwnProperty.call(KINDS, p.kind) ? p.kind : fail('bad_kind', 'סוג העלאה לא מוכר');
  const size = Math.floor(Number(p.size) || 0);
  if (size <= 0) fail('bad_size', 'הקובץ ריק');
  let mime = String(p.mime || '').toLowerCase();
  const ext = fileExt(p.name, mime);
  if (!mime || mime === 'application/octet-stream') mime = MIME_BY_EXT[ext] || '';
  const video = (kind === 'blessing' || kind === 'couple') && /^video\/[a-z0-9.+-]+$/.test(mime);
  if (!video && !/^image\/[a-z0-9.+-]+$/.test(mime)) fail('bad_type', kind === 'blessing' || kind === 'couple' ? 'אפשר לשלוח תמונה או סרטון' : 'אפשר לשלוח רק תמונות');
  const coupleVideoMb = Date.now() >= Date.parse(CFG.VIDEO_FREE_FROM) ? CFG.COUPLE_VIDEO_MB_AFTER : CFG.COUPLE_VIDEO_MB;
  const maxMb = !video ? CFG.MAX_FILE_MB : kind === 'couple' ? coupleVideoMb : CFG.MAX_VIDEO_MB;
  if (size > maxMb * 1048576) fail('bad_size', 'הקובץ גדול מדי (עד ' + maxMb + 'MB)');

  if (kind === 'magnet') {
    if (prop('MAGNETS_OPEN') === '0') fail('magnets_closed', 'עמדת המגנטים לא מקבלת תמונות כרגע');
    const mine = rows('magnets').filter(m => m.guestId === g.id);
    if (mine.filter(m => m.status === 'waiting').length >= CFG.MAX_WAITING_MAGNETS) {
      fail('too_many_magnets', 'יש לך כבר ' + CFG.MAX_WAITING_MAGNETS + ' מגנטים בתור. אפשר לשלוח עוד אחרי שאחד יודפס.');
    }
    if (CFG.MAX_TOTAL_MAGNETS && mine.length >= CFG.MAX_TOTAL_MAGNETS) {
      fail('magnet_limit', 'הגעת למספר המגנטים המקסימלי לאורח');
    }
  }

  const folderId = prop(KINDS[kind]) || fail('not_setup', 'המערכת עוד לא הותקנה');
  const fileName = stamp() + '_' + safeName(g.name) + '_' + rid('', 4) + '.' + ext;
  const sessionUrl = createSession(fileName, mime, size, folderId, g.name, p.origin);
  const uploadId = rid('u', 16);
  cachePut('up_' + uploadId, { sessionUrl, guestId: g.id, kind, fileName, mime, size, folderId }, 21600);
  return { uploadId, sessionUrl, fileName, chunk: CFG.CHUNK };
}

// דרך גיבוי: הטלפון שולח חתיכות לסקריפט, והסקריפט מעביר אותן ל-Drive.
function uploadChunk(p) {
  const g = auth(p);
  const rec = cacheGet('up_' + p.uploadId) || fail('expired', 'ההעלאה פגה, נסו שוב');
  if (rec.guestId !== g.id) fail('auth', 'צריך להירשם שוב');
  const bytes = Utilities.base64Decode(String(p.data || ''));
  const offset = Math.floor(Number(p.offset) || 0);
  const total = Number(rec.size);
  const end = offset + bytes.length - 1;
  if (!bytes.length || end >= total) fail('bad_chunk', 'חלק לא תקין');
  const res = UrlFetchApp.fetch(rec.sessionUrl, {
    method: 'put', payload: bytes, contentType: rec.mime,
    headers: { Authorization: 'Bearer ' + driveToken(), 'Content-Range': 'bytes ' + offset + '-' + end + '/' + total },
    muteHttpExceptions: true, followRedirects: false,
  });
  const code = res.getResponseCode();
  if (code === 308) {
    const r = hdr(res, 'Range');
    return { done: false, next: r ? Number(String(r).split('-')[1]) + 1 : 0 };
  }
  if (code === 200 || code === 201) return { done: true, fileId: JSON.parse(res.getContentText()).id };
  fail('drive_error', 'Drive ' + code + ': ' + res.getContentText().slice(0, 300));
}

function finishUpload(p) {
  const g = auth(p);
  const doneKey = 'done_' + p.uploadId;
  const prev = p.uploadId ? cacheGet(doneKey) : null;
  if (prev) return prev;

  const rec = p.uploadId ? cacheGet('up_' + p.uploadId) : null;
  if (rec && rec.guestId !== g.id) fail('auth', 'צריך להירשם שוב');
  let file = p.fileId ? driveGet(p.fileId) : null;
  if (!file && rec) file = driveFind(rec.folderId, rec.fileName);
  if (!file || file.trashed) fail('not_found', 'התמונה לא הגיעה. נסו שוב');
  const kind = kindByFolder(file.parents);
  if (!kind || (rec && kind !== rec.kind)) fail('not_found', 'התמונה לא הגיעה. נסו שוב');

  const out = locked(() => {
    statusRules();
    if (kind === 'magnet') {
      const ex = rows('magnets').find(m => m.fileId === file.id);
      if (ex) return { id: ex.id };
      const m = {
        id: rid('m', 7), guestId: g.id, guestName: g.name, fileId: file.id, fileName: file.name,
        size: file.size || (rec && rec.size) || '', createdAt: nowIso(), status: 'waiting', printedAt: '',
      };
      addRow('magnets', m);
      const th = String(p.thumb || '');
      if (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(th) && th.length < 90000) cachePut('th_' + m.id, th, 21600);
      return { id: m.id };
    }
    const ex = rows('photos').find(x => x.fileId === file.id);
    if (ex) return { id: ex.id };
    const share = kind === 'couple' && (p.share === true || p.share === 'true');
    const ph = {
      id: rid('p', 8), guestId: g.id, guestName: g.name, kind, fileId: file.id, fileName: file.name,
      size: file.size || '', mime: file.mimeType || '', mode: clean(p.mode, 10), createdAt: nowIso(),
      shared: share ? 'yes' : '', status: 'visible',
    };
    addRow('photos', ph);
    if (share) cacheDel('gallery');
    return { id: ph.id, share };
  }, true);
  // a photo for the gallery: everyone with the link may see it (like the photos of the blessing book)
  if (out.share) { try { shareAnyone(file.id); } catch (e) { out.shareFailed = true; } }
  out.fileId = file.id;
  out.kind = kind;
  out.size = Number(file.size) || 0;
  out.mime = file.mimeType || '';
  if (p.uploadId) { cachePut(doneKey, out, 21600); cacheDel('up_' + p.uploadId); }
  return out;
}

// ---------------------------------------------------------------------------
// מגנטים: תור הוגן

// התמונה הראשונה שמחכה של כל אורח לפני השנייה של מישהו אחר. בתוך אותו סבב, לפי הזמן.
function fairQueue(mags) {
  const waiting = mags.filter(m => m.status === 'waiting').sort(byTime);
  const seen = {};
  waiting.forEach(m => { seen[m.guestId] = (seen[m.guestId] || 0) + 1; m.round = seen[m.guestId]; });
  return waiting.sort((a, b) => a.round - b.round || byTime(a, b));
}

// העלאה שנכשלה בטלפון של אורח נרשמת בגיליון "שגיאות", כדי שנוכל לראות מה קרה. עד 20 בשעה לכל אורח.
function clientError(p) {
  const g = auth(p);
  const k = 'cerr_' + g.id;
  const n = Number(cacheGet(k)) || 0;
  if (n >= 20) return { logged: false };
  cachePut(k, n + 1, 3600);
  const f = x => clean(x, 300);
  logError('phone:' + clean(p.where, 20), g.id, [f(p.code), f(p.step), f(p.msg), 'size=' + f(p.size), 'mime=' + f(p.mime), f(p.name), f(p.ua)].join(' | '));
  return { logged: true };
}

// באג או רעיון מאורח. עובד גם בלי הרשמה (אז עם השם שכתבו, אם כתבו). עד 10 בשעה לאורח, ו-60 בשעה לכל מי שלא נרשם יחד.
function feedback(p) {
  let g = null;
  if (p.guestId && p.token) { const x = guestById(p.guestId); if (x && x.token === p.token) g = x; }
  const text = cleanText(p.text, 1500).trim();
  if (!text) fail('bad_input', 'כתבו כמה מילים');
  const k = 'fb_' + (g ? g.id : 'anon');
  const n = Number(cacheGet(k)) || 0;
  if (n >= (g ? 10 : 60)) fail('too_many', 'קיבלנו הרבה ממך בשעה האחרונה, תודה! נסו שוב קצת יותר מאוחר');
  cachePut(k, n + 1, 3600);
  const kind = p.kind === 'idea' ? 'רעיון' : p.kind === 'bug' ? 'באג' : 'אחר';
  addRow('feedback', {
    time: nowIso(), guestId: g ? g.id : '', name: g ? g.name : clean(p.name, 40), kind, text,
    page: clean(p.page, 40), ua: clean(p.ua, 200),
  });
  return { ok: true };
}

function myStatus(p) {
  const g = auth(p);
  const mags = rows('magnets');
  const queue = fairQueue(mags);
  return {
    name: g.name,
    magnetsOpen: prop('MAGNETS_OPEN') !== '0',
    waiting: queue.length,
    maxWaiting: CFG.MAX_WAITING_MAGNETS,
    magnets: mags.filter(m => m.guestId === g.id).sort(byTime).map(m => ({
      id: m.id, s: m.status, at: m.createdAt, printedAt: m.printedAt,
      pos: m.status === 'waiting' ? queue.findIndex(q => q.id === m.id) + 1 : 0,
      prep: !!m.downloadedAt, // שאקו כבר הוריד אותה: בהכנה, ואי אפשר לבטל
    })),
  };
}

// אורח מבטל מגנט ששלח: רק כל עוד הוא בתור ושאקו עוד לא הוריד אותו. הקובץ עובר לאשפה של Drive.
function unmagnet(p) {
  const g = auth(p);
  const out = locked(() => {
    const m = rows('magnets').find(x => x.id === p.id);
    if (!m) return { removed: true, existed: false }; // כבר בוטל (לחיצה כפולה)
    if (m.guestId !== g.id) fail('not_yours', 'אפשר לבטל רק תמונה ששלחתם');
    if (m.status === 'printed') fail('printed', 'המגנט כבר הודפס, מחכה לכם בעמדה 🧲');
    if (m.downloadedAt) fail('in_progress', 'שאקו הצלם כבר מכין את המגנט הזה, אז הוא נשאר 😉');
    clearRow('magnets', m);
    return { removed: true, existed: true, fileId: m.fileId };
  }, true);
  if (out.fileId) { try { drive('patch', 'files/' + encodeURIComponent(out.fileId), { trashed: true }); } catch (e) { logError('unmagnet_trash', e); } }
  return { removed: true, existed: out.existed };
}

// ---------------------------------------------------------------------------
// מסך ה-DJ

function djAuth(p) { if (!p.key || p.key !== prop('DJ_KEY')) fail('auth', 'הקישור למסך ה-DJ לא תקין'); }

function djList(p) {
  djAuth(p);
  const names = {};
  rows('guests').forEach(g => { names[g.id] = g.name; });
  const by = votesBySong();
  return {
    open: prop('SONGS_OPEN') !== '0',
    songs: rows('songs').map(s => ({
      id: s.id, t: s.title, a: s.artist, art: s.art, s: s.status || 'pending', at: s.createdAt, d: s.decidedAt, by: s.guestName,
      voters: (by[s.id] || []).map(id => names[id] || '?'),
    })),
  };
}

function djSet(p) {
  djAuth(p);
  const st = ['pending', 'approved', 'rejected', 'played'].indexOf(p.status) >= 0 ? p.status : fail('bad_status', 'מצב לא מוכר'); // played = נוגן
  return locked(() => {
    statusRules();
    const s = rows('songs').find(x => x.id === p.songId) || fail('no_song', 'השיר לא נמצא');
    s.status = st;
    s.decidedAt = st === 'pending' ? '' : nowIso();
    setRow('songs', s);
    cacheDel('songs');
    return { status: st };
  }, true);
}

// The status column only accepts the values in TABLES. A sheet made before "played" existed still has the old
// list and refuses the new value, so the list is brought up to date once (RULES_V marks that it was done).
const RULES_V = '3';
function statusRules() {
  if (prop('RULES_V') === RULES_V) return;
  const book = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(TABLES).forEach(t => { if (book.getSheetByName(TABLES[t].sheet)) setupTable(book, t); }); // new columns and allowed values
  setProp('RULES_V', RULES_V);
}

function djOpen(p) {
  djAuth(p);
  setProp('SONGS_OPEN', p.open ? '1' : '0');
  cacheDel('songs');
  return { open: !!p.open };
}

// ---------------------------------------------------------------------------
// מסך צלם המגנטים

function phAuth(p) { if (!p.key || p.key !== prop('PHOTO_KEY')) fail('auth', 'הקישור למסך הצלם לא תקין'); }

function phList(p) {
  phAuth(p);
  const mags = rows('magnets');
  const queue = fairQueue(mags);
  const known = {};
  (Array.isArray(p.known) ? p.known : []).forEach(id => { known[id] = 1; });
  const need = queue.filter(m => !known[m.id]).slice(0, 40).map(m => 'th_' + m.id);
  let thumbs = {};
  if (need.length) { try { thumbs = CacheService.getScriptCache().getAll(need) || {}; } catch (e) { thumbs = {}; } }
  // אם אין תמונה מוקטנת מהאורח, מכינים אחת מ-Drive (כמה בכל רענון, כדי שהמסך יישאר מהיר)
  let made = 0;
  queue.forEach(m => {
    if (known[m.id] || thumbs['th_' + m.id] || made >= CFG.THUMBS_PER_CALL || cacheGet('thno_' + m.id)) return;
    made++;
    let t = '';
    try { t = driveThumb(m.fileId); } catch (e) { t = ''; }
    if (t) { cachePut('th_' + m.id, t, 21600); thumbs['th_' + m.id] = JSON.stringify(t); }
    else cachePut('thno_' + m.id, 1, 60); // Drive עוד מכין את התמונה, ננסה שוב בעוד דקה
  });
  const item = m => ({ id: m.id, name: m.guestName, fileId: m.fileId, fileName: m.fileName, at: m.createdAt, printedAt: m.printedAt, s: m.status, got: m.downloadedAt || '' });
  return {
    open: prop('MAGNETS_OPEN') !== '0',
    folder: prop('FOLDER_MAGNETS'),
    total: mags.length,
    queue: queue.map(m => {
      const o = item(m);
      const t = thumbs['th_' + m.id];
      if (t) { try { o.thumb = JSON.parse(t); } catch (e) { /* בלי תמונה מוקטנת */ } }
      return o;
    }),
    printed: mags.filter(m => m.status === 'printed').sort((a, b) => (a.printedAt < b.printedAt ? 1 : -1)).map(item), // all of them, newest first (no pictures: light)
  };
}

// מסמן מגנט אחד (id) או כמה (ids) כמודפסים או מחזיר אותם לתור.
function phSet(p) {
  phAuth(p);
  const st = ['waiting', 'printed'].indexOf(p.status) >= 0 ? p.status : fail('bad_status', 'מצב לא מוכר');
  const ids = (Array.isArray(p.ids) ? p.ids : [p.id]).map(String).slice(0, 200);
  const changed = locked(() => {
    const all = rows('magnets');
    const out = [];
    ids.forEach(id => {
      const row = all.find(x => x.id === id);
      if (!row) return;
      if (row.status !== st) {
        row.status = st;
        row.printedAt = st === 'printed' ? nowIso() : '';
        setRow('magnets', row);
      }
      out.push(row);
    });
    if (!out.length) fail('no_magnet', 'המגנט לא נמצא');
    return out;
  }, true);
  let moved = 0;
  changed.forEach(m => { if (moveMagnet(m.fileId, st)) moved++; });
  return { status: st, count: changed.length, moved: moved === changed.length, movedCount: moved };
}

// הצלם סיים להוריד מגנט אחד או כמה למחשב: רושמים מתי (רק בפעם הראשונה), כדי שכל מכשיר שלו יראה "כבר ירדה".
function phGot(p) {
  phAuth(p);
  const ids = (Array.isArray(p.ids) ? p.ids : [p.id]).map(String).slice(0, 200);
  return locked(() => {
    const sh = tableSheet('magnets');
    const col = keysOf('magnets').length;
    if (!sh.getRange(1, col).getValue()) { // עמודה חדשה בגיליון שהותקן לפני שהייתה
      sh.getRange(1, col).setValue(TABLES.magnets.cols[col - 1][1]).setFontWeight('bold').setBackground('#e3ece5');
      sh.getRange(1, col, sh.getMaxRows(), 1).setNumberFormat('@');
    }
    const now = nowIso();
    let marked = 0;
    rows('magnets').forEach(m => {
      if (ids.indexOf(m.id) < 0 || m.downloadedAt) return;
      sh.getRange(m._row, col).setValue(now);
      marked++;
    });
    return { marked, at: now };
  }, true);
}

// הקובץ המקורי בשביל הצלם, בחתיכות. ככה הוא מוריד בלי להיות מחובר ל-Google.
function phFile(p) {
  phAuth(p);
  // which file: from the cache when we can, so a download does not read the whole magnets sheet each time
  const ck = 'mf_' + String(p.id).slice(0, 40);
  let m = cacheGet(ck);
  if (!m || !m.fileId) {
    const r = rows('magnets').find(x => x.id === p.id) || fail('no_magnet', 'המגנט לא נמצא');
    m = { fileId: r.fileId, fileName: r.fileName };
    cachePut(ck, m, 21600);
  }
  const offset = Math.max(0, Math.floor(Number(p.offset) || 0));
  const chunk = Math.min(CFG.DL_CHUNK_MAX, Math.max(262144, Math.floor(Number(p.size) || CFG.DL_CHUNK)));
  const res = UrlFetchApp.fetch(DRIVE_URL + 'files/' + encodeURIComponent(m.fileId) + '?alt=media', {
    headers: { Authorization: 'Bearer ' + driveToken(), Range: 'bytes=' + offset + '-' + (offset + chunk - 1) },
    muteHttpExceptions: true,
  });
  const code = res.getResponseCode();
  if (code === 404) fail('no_file', 'הקובץ לא נמצא ב-Drive');
  if (code !== 200 && code !== 206) fail('drive_error', 'Drive ' + code + ': ' + res.getContentText().slice(0, 200));
  let bytes = res.getContent();
  let total;
  if (code === 206) {
    total = Number(String(hdr(res, 'Content-Range') || '').split('/')[1]) || offset + bytes.length;
  } else {
    total = bytes.length; // Drive החזיר את כל הקובץ
    bytes = bytes.slice(offset, offset + chunk);
  }
  return {
    name: m.fileName, mime: MIME_BY_EXT[fileExt(m.fileName, '')] || 'application/octet-stream',
    total, offset, size: bytes.length, data: Utilities.base64Encode(bytes),
  };
}

// תמונה מוקטנת מ-Drive, כשאין את זו שהטלפון של האורח שלח.
function driveThumb(fileId) {
  const f = drive('get', 'files/' + encodeURIComponent(fileId) + '?fields=thumbnailLink');
  if (!f || !f.thumbnailLink) return '';
  const res = UrlFetchApp.fetch(String(f.thumbnailLink).replace(/=s\d+$/, '=s320'), {
    headers: { Authorization: 'Bearer ' + driveToken() }, muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) return '';
  const type = String(hdr(res, 'Content-Type') || 'image/jpeg').split(';')[0];
  const b64 = Utilities.base64Encode(res.getContent());
  return /^image\//.test(type) && b64.length < 90000 ? 'data:' + type + ';base64,' + b64 : '';
}

// מגנט שהודפס עובר לתיקייה "הודפסו", כך שבתיקייה "להדפסה" נשאר רק מה שמחכה.
// זו רק החלפת תיקייה ב-Drive: הקובץ לא מועתק ולא יורד מחדש.
function moveMagnet(fileId, status) {
  const to = prop(status === 'printed' ? 'FOLDER_PRINTED' : 'FOLDER_MAGNETS');
  if (!to || !fileId) return false;
  try {
    const f = driveGet(fileId);
    if (!f) return false;
    const parents = f.parents || [];
    if (parents.length === 1 && parents[0] === to) return true;
    drive('patch', 'files/' + encodeURIComponent(fileId) + '?addParents=' + to +
      '&removeParents=' + parents.filter(x => x !== to).join(',') + '&fields=id,parents', {});
    return true;
  } catch (e) {
    logError('moveMagnet', '', e); // הסימון בטבלה כבר נשמר, ההעברה לא קריטית
    return false;
  }
}

function phOpen(p) {
  phAuth(p);
  setProp('MAGNETS_OPEN', p.open ? '1' : '0');
  return { open: !!p.open };
}

// ---------------------------------------------------------------------------
// ספר הברכות: כל האורחים רואים את כל הברכות. כל מקום בספר (slot) מחזיק ברכה אחת, 2 בכל עמוד.
// ברכה שמסמנים בגיליון "hidden" נעלמת מהספר אבל נשארת שמורה.

function bookList() {
  const cached = cacheGetBig('book');
  if (cached) return cached;
  const out = {
    max: CFG.MAX_BLESSING_CHARS, mine: CFG.MAX_BLESSINGS, fonts: FONTS, vk: videoKey(),
    items: rows('blessings').filter(b => (b.status || 'visible') === 'visible').map(b => ({
      id: b.id, s: Number(b.slot), g: b.guestId, n: b.signature || b.guestName, t: b.text, f: b.font,
      m: b.fileId, mt: b.mediaType, at: b.createdAt,
    })),
  };
  cachePutBig('book', out, CFG.BOOK_CACHE_SEC);
  return out;
}

// הגלריה של כולם: תמונות וסרטונים מ"תמונות לזוג" שהאורח בחר לשתף, בלי מה שנועם ומוריאל הסתירו
function gallery() {
  const hit = cacheGet('gallery');
  if (hit) return hit;
  const items = rows('photos').filter(x => x.kind === 'couple' && x.shared === 'yes' && (x.status || 'visible') === 'visible')
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .map(x => ({ id: x.id, f: x.fileId, v: /^video\//.test(x.mime) ? 1 : 0, at: x.createdAt }));
  const out = { items, vk: videoKey() };
  cachePut('gallery', out, 15);
  return out;
}

// מאפשר לכל מי שיש לו את הקישור לקובץ לראות אותו. רק קבצים של הספר, כדי שכל האורחים יראו אותם בספר.
// מפתח Drive API לנגן הסרטונים באתר. עובד רק מהאתר שלנו (הגבלה בהגדרות המפתח ב-Google Cloud),
// ונשמר במאפייני הסקריפט (DRIVE_KEY), לא במאגר.
function videoKey() { return prop('DRIVE_KEY') || ''; }

function shareAnyone(fileId) {
  drive('post', 'files/' + encodeURIComponent(fileId) + '/permissions?fields=id', { role: 'reader', type: 'anyone' });
}

function isLongBlessing(text, fileId) {
  return String(text || '').length > CFG.LONG_BLESSING || (!!fileId && String(text || '').length > CFG.LONG_WITH_MEDIA);
}

// a font for each line ("frank,playpen,..."), or one font for all of it
function fontsOf(f) {
  const fl = String(f || '').split(',').slice(0, 300).map(x => (FONTS.indexOf(x) >= 0 ? x : FONTS[0]));
  return fl.length && fl.every(x => x === fl[0]) ? fl[0] : fl.join(',');
}

// אורח עורך ברכה שלו (רק שלו): טקסט, כתב, חתימה ותמונה/סרטון. המקום בספר לא משתנה.
function rebless(p) {
  const g = auth(p);
  const text = cleanText(p.text, CFG.MAX_BLESSING_CHARS);
  const signature = clean(p.signature, 40) || g.name;
  const font = fontsOf(p.font);
  const out = locked(() => {
    const b = rows('blessings').find(x => x.id === p.id && x.guestId === g.id && (x.status || 'visible') !== 'deleted');
    if (!b) fail('no_blessing', 'הברכה לא נמצאה');
    let fileId = '', mediaType = '';
    if (p.fileId && p.fileId === b.fileId) { fileId = b.fileId; mediaType = b.mediaType; }
    else if (p.fileId) {
      const ph = rows('photos').find(x => x.fileId === p.fileId && x.kind === 'blessing' && x.guestId === g.id);
      if (!ph) fail('no_file', 'הקובץ לא נמצא. נסו לצרף אותו שוב');
      fileId = ph.fileId;
      mediaType = /^video\//.test(ph.mime) ? 'video' : 'image';
    }
    if (!text && !fileId) fail('empty', 'כתבו ברכה או צרפו תמונה');
    Object.assign(b, { text, font, signature, fileId, mediaType });
    setRow('blessings', b);
    cacheDel('book_n');
    return { id: b.id, slot: Number(b.slot), fileId };
  });
  if (out.fileId) { try { shareAnyone(out.fileId); } catch (e) { /* the book shows it once it is shared */ } }
  delete out.fileId;
  return out;
}

function bless(p) {
  const g = auth(p);
  const text = cleanText(p.text, CFG.MAX_BLESSING_CHARS);
  const signature = clean(p.signature, 40) || g.name;
  const font = fontsOf(p.font);
  let slot = Math.floor(Number(p.slot));
  if (!(slot >= 0 && slot < CFG.BOOK_SLOTS)) slot = -1;
  let fileId = '';
  let mediaType = '';
  if (p.fileId) {
    const ph = rows('photos').find(x => x.fileId === p.fileId && x.kind === 'blessing' && x.guestId === g.id);
    if (!ph) fail('no_file', 'הקובץ לא נמצא. נסו לצרף אותו שוב');
    fileId = ph.fileId;
    mediaType = /^video\//.test(ph.mime) ? 'video' : 'image';
    shareAnyone(fileId);
  }
  if (!text && !fileId) fail('empty', 'כתבו ברכה או צרפו תמונה');
  return locked(() => {
    const all = rows('blessings');
    const live = all.filter(b => (b.status || 'visible') !== 'deleted');
    // לחיצה כפולה: אותה ברכה כבר נשמרה
    const dup = live.find(b => b.guestId === g.id && b.text === text && b.fileId === fileId);
    if (dup) return { id: dup.id, slot: Number(dup.slot), moved: false, existed: true };
    if (live.filter(b => b.guestId === g.id).length >= CFG.MAX_BLESSINGS) {
      fail('too_many_blessings', 'אפשר לכתוב עד ' + CFG.MAX_BLESSINGS + ' ברכות מאותו טלפון');
    }
    const taken = {};
    const vis = all.filter(b => (b.status || 'visible') === 'visible');
    vis.forEach(b => { taken[Number(b.slot)] = true; });
    // ברכה ארוכה בראש עמוד תופסת גם את המקום השני בעמוד
    vis.forEach(b => { const s0 = Number(b.slot); if (s0 % 2 === 0 && isLongBlessing(b.text, b.fileId) && !taken[s0 + 1]) taken[s0 + 1] = 'long'; });
    let moved = false;
    if (isLongBlessing(text, fileId)) {
      // עמוד שלם פנוי, מהעמוד שהאורח בחר והלאה (ואם אין, מתחילת הספר)
      const from = slot >= 0 ? slot - (slot % 2) : 0;
      let s = from;
      while (s + 1 < CFG.BOOK_SLOTS && (taken[s] || taken[s + 1])) s += 2;
      if (s + 1 >= CFG.BOOK_SLOTS) { s = 0; while (s + 1 < CFG.BOOK_SLOTS && (taken[s] || taken[s + 1])) s += 2; }
      if (s + 1 >= CFG.BOOK_SLOTS) fail('book_full', 'הספר מלא');
      moved = slot >= 0 && s !== slot;
      slot = s;
    } else if (slot < 0 || taken[slot]) {
      // המקום נתפס רגע לפני: המקום הפנוי הבא אחריו, ואם אין, הראשון בספר
      moved = slot >= 0;
      let s = Math.max(slot, 0);
      while (s < CFG.BOOK_SLOTS && taken[s]) s++;
      if (s >= CFG.BOOK_SLOTS) { s = 0; while (s < CFG.BOOK_SLOTS && taken[s]) s++; }
      if (s >= CFG.BOOK_SLOTS) fail('book_full', 'הספר מלא');
      slot = s;
    }
    const b = {
      id: rid('b', 7), slot, guestId: g.id, guestName: g.name, signature, text, font, fileId, mediaType,
      createdAt: nowIso(), status: 'visible',
    };
    addRow('blessings', b);
    cacheDel('book_n');
    return { id: b.id, slot, moved };
  });
}

function unbless(p) {
  const g = auth(p);
  return locked(() => {
    const b = rows('blessings').find(x => x.id === p.id && x.guestId === g.id);
    if (!b) fail('no_blessing', 'הברכה לא נמצאה');
    b.status = 'deleted';
    setRow('blessings', b);
    cacheDel('book_n');
    return { deleted: true };
  }, true);
}

// ---------------------------------------------------------------------------
// סיכום לדף הבדיקות

function stats(p) {
  if (!p.key || p.key !== prop('ADMIN_KEY')) fail('auth', 'הקישור לדף הבדיקות לא תקין');
  const count = t => rows(t).length;
  return {
    guests: count('guests'), songs: count('songs'), votes: count('votes'),
    magnets: count('magnets'), photos: count('photos'), blessings: count('blessings'), errors: count('log'),
    version: VERSION,
  };
}

// ---------------------------------------------------------------------------
// התקנה. מריצים פעם אחת מתוך העורך: בוחרים setup ולוחצים "הרצה".

function setup() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const ours = Object.keys(TABLES).map(t => TABLES[t].sheet).concat(['קישורים']);
  Object.keys(TABLES).forEach(t => setupTable(book, t));
  book.getSheets().forEach(sh => {
    if (ours.indexOf(sh.getName()) < 0 && sh.getLastRow() === 0 && book.getSheets().length > 1) book.deleteSheet(sh);
  });

  ['DJ_KEY', 'PHOTO_KEY', 'ADMIN_KEY'].forEach(k => { if (!prop(k)) setProp(k, rid('', 20)); });
  if (!prop('SONGS_OPEN')) setProp('SONGS_OPEN', '1');
  if (!prop('MAGNETS_OPEN')) setProp('MAGNETS_OPEN', '1');

  const root = ensureFolder('ROOT_FOLDER', 'חתונה – נועם ומוריאל', null);
  ensureFolder('FOLDER_COUPLE', 'תמונות לזוג', root);
  const mags = ensureFolder('FOLDER_MAGNETS_ROOT', 'מגנטים', root);
  ensureFolder('FOLDER_MAGNETS', 'להדפסה', mags);
  ensureFolder('FOLDER_PRINTED', 'הודפסו', mags);
  ensureFolder('FOLDER_BLESSINGS', 'ברכות', root);
  ensureFolder('FOLDER_TEST', 'בדיקות', root);
  writeLinks();
  Logger.log('ההתקנה הסתיימה. הקישורים בגיליון "קישורים".');
}

function ensureFolder(key, name, parent) {
  const id = prop(key);
  if (id) {
    const f = driveGet(id);
    if (f && !f.trashed) return id;
  }
  const body = { name, mimeType: 'application/vnd.google-apps.folder' };
  if (parent) body.parents = [parent];
  const f = drive('post', 'files?fields=id', body);
  setProp(key, f.id);
  return f.id;
}

function folderUrl(key) { return 'https://drive.google.com/drive/folders/' + prop(key); }

// קובצי ההדפסה (השלטים). הקבצים עצמם במאגר, בתיקייה print. savePrintFiles שומרת אותם ב-Drive.
const PRINT_FILES = [
  {
    key: 'PRINT_PHONE_A', label: 'שלט טלפון ברכות – צד א (להדפסה)', src: 'print/phone-sign-a.pdf', preview: 'print/phone-sign-a-preview.jpg',
    name: 'שלט טלפון ברכות - צד א - A5 148x210mm - בריסטול 300 גרם מט - הדפסה דו-צדדית עם צד ב.pdf',
    how: 'A5 (14.8×21 ס"מ), בריסטול 300 גרם מט, דו-צדדי: צד א מאחורי צד ב. צבע מלא עד הקצה: להדפיס על גיליון גדול יותר ולחתוך לגודל. עותק אחד, ליד הטלפון.',
  },
  {
    key: 'PRINT_PHONE_B', label: 'שלט טלפון ברכות – צד ב (להדפסה)', src: 'print/phone-sign-b.pdf', preview: 'print/phone-sign-b-preview.jpg',
    name: 'שלט טלפון ברכות - צד ב - A5 148x210mm - בריסטול 300 גרם מט - הדפסה דו-צדדית עם צד א.pdf',
    how: 'הגב של צד א, באותו גיליון ובאותן הגדרות.',
  },
  {
    key: 'PRINT_TABLE_QR', label: 'שלט QR לשולחנות (להדפסה)', src: 'print/table-qr.pdf', preview: 'print/table-qr-preview.jpg',
    name: 'שלט QR לשולחנות - A5 148x210mm - בריסטול 300 גרם מט - צד אחד - עותק לכל שולחן ולעמדת המגנטים.pdf',
    how: 'A5 (14.8×21 ס"מ), בריסטול 300 גרם מט (מט ולא מבריק, כדי שהתאורה באולם לא תסנוור את המצלמה), צד אחד, חיתוך לגודל. עותק לכל שולחן ועוד כמה לעמדת המגנטים, לבר ולכניסה. לסמן בסטנד A5 שקוף.',
  },
  {
    key: 'PRINT_GIFT', label: 'שלט מתנה ליד הכספת (להדפסה)', src: 'print/gift-sign.pdf', preview: 'print/gift-sign-preview.jpg',
    name: 'שלט מתנה ליד הכספת - A5 148x210mm - בריסטול 300 גרם מט - צד אחד - 1-2 עותקים.pdf',
    how: 'A5 (14.8×21 ס"מ), בריסטול 300 גרם מט, צד אחד, חיתוך לגודל. עותק אחד ליד הכספת (ועוד אחד לכניסה, אם רוצים), בסטנד A5 שקוף. ה-QR מוביל לדף המתנה של רן (Gift4Event).',
  },
];

// כותב את הקישורים של המערכת לגיליון "קישורים". שורות אחרות (שנועם הוסיף בעצמו) נשארות כמו שהן.
function writeLinks() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const sh = book.getSheetByName('קישורים') || book.insertSheet('קישורים');
  const ours = [
    ['דף האורחים (ה-QR)', CFG.SITE, 'כולם'],
    ['מסך ה-DJ', CFG.SITE + 'dj.html#' + prop('DJ_KEY'), 'רק ל-DJ'],
    ['מסך צלם המגנטים', CFG.SITE + 'photo.html#' + prop('PHOTO_KEY'), 'רק לצלם'],
    ['דף הבדיקות', CFG.SITE + 'test.html#' + prop('ADMIN_KEY'), 'רק לנועם'],
    ['תיקייה ראשית ב-Drive', folderUrl('ROOT_FOLDER'), 'נועם ומוריאל'],
    ['תמונות לזוג', folderUrl('FOLDER_COUPLE'), 'נועם ומוריאל'],
    ['מגנטים (שתי התיקיות)', folderUrl('FOLDER_MAGNETS_ROOT'), 'לא חובה: גיבוי לצלם, אם המסך שלו לא עובד'],
    ['מגנטים להדפסה', folderUrl('FOLDER_MAGNETS'), 'הצלם'],
    ['מגנטים שהודפסו', folderUrl('FOLDER_PRINTED'), 'הצלם'],
    ['ברכות', folderUrl('FOLDER_BLESSINGS'), 'נועם ומוריאל'],
    ['בדיקות', folderUrl('FOLDER_TEST'), 'נועם'],
  ];
  const previews = {};
  PRINT_FILES.forEach(f => {
    if (!prop(f.key)) return;
    ours.push([f.label, 'https://drive.google.com/file/d/' + prop(f.key) + '/view', f.how]);
    previews[f.label] = CFG.SITE + f.preview;
  });
  if (sh.getLastRow() === 0) sh.getRange(1, 1, 1, 3).setValues([['מה', 'קישור', 'למי']]);
  sh.getRange(1, 1, 1, 4).setFontWeight('bold');
  sh.setFrozenRows(1);
  ours.forEach(r => {
    const last = sh.getLastRow();
    const labels = sh.getRange(1, 1, last, 1).getValues().map(x => String(x[0]));
    let at = labels.indexOf(r[0]) + 1;
    if (!at) at = last + 1; // שורה חדשה בסוף, אחרי כל מה שכבר יש
    sh.getRange(at, 1, 1, 3).setValues([r]);
    if (previews[r[0]]) {
      sh.getRange(1, 4).setValue('תצוגה');
      sh.getRange(at, 4).setFormula('=IMAGE("' + previews[r[0]] + '")');
      sh.setRowHeight(at, 230);
    }
  });
  if (Object.keys(previews).length) { sh.setColumnWidth(4, 170); sh.getRange(1, 3, sh.getLastRow(), 1).setWrap(true); }
}

// מריצים פעם אחת מהעורך: שומרת את קובצי ההדפסה בתיקייה "להדפסה – שלטים" ב-Drive ומוסיפה אותם לגיליון "קישורים".
// הרצה חוזרת מחליפה את הקבצים בגרסה שבמאגר.
function savePrintFiles() {
  const root = ensureFolder('ROOT_FOLDER', 'חתונה – נועם ומוריאל', null);
  const folder = ensureFolder('FOLDER_PRINT', 'להדפסה – שלטים', root);
  PRINT_FILES.forEach(f => {
    const res = UrlFetchApp.fetch(CFG.SITE + f.src + '?v=' + Date.now(), { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error('לא הצלחתי להוריד את ' + f.src + ' (' + res.getResponseCode() + ')');
    const bytes = res.getBlob().getBytes();
    const old = prop(f.key) ? driveGet(prop(f.key)) : null;
    const b = 'print' + Utilities.getUuid().replace(/-/g, '');
    const meta = old && !old.trashed ? { name: f.name } : { name: f.name, parents: [folder] };
    const head = Utilities.newBlob('--' + b + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) +
      '\r\n--' + b + '\r\nContent-Type: application/pdf\r\n\r\n').getBytes();
    const tail = Utilities.newBlob('\r\n--' + b + '--').getBytes();
    const url = 'https://www.googleapis.com/upload/drive/v3/files' + (old && !old.trashed ? '/' + old.id + '?uploadType=multipart' : '?uploadType=multipart') + '&fields=id';
    const up = UrlFetchApp.fetch(url, {
      method: old && !old.trashed ? 'patch' : 'post', contentType: 'multipart/related; boundary=' + b,
      payload: head.concat(bytes).concat(tail), headers: { Authorization: 'Bearer ' + driveToken() }, muteHttpExceptions: true,
    });
    if (up.getResponseCode() >= 300) throw new Error('Drive ' + up.getResponseCode() + ': ' + up.getContentText().slice(0, 200));
    setProp(f.key, JSON.parse(up.getContentText()).id);
  });
  writeLinks();
  Logger.log('קובצי ההדפסה נשמרו. הקישורים בגיליון "קישורים".');
}

// מחליף את הקישורים של ה-DJ, הצלם ודף הבדיקות (אם קישור דלף).
function newKeys() {
  ['DJ_KEY', 'PHOTO_KEY', 'ADMIN_KEY'].forEach(k => setProp(k, rid('', 20)));
  writeLinks();
}

// מוחק את כל השורות (אורחים, שירים, קולות, מגנטים, תמונות, ברכות) ומשאיר את הכותרות.
// להריץ אחרי הניסיון עם החברים, לפני החתונה. הקבצים ב-Drive לא נמחקים.
function clearTestData() {
  ['guests', 'songs', 'votes', 'magnets', 'photos', 'blessings', 'log'].forEach(t => {
    const sh = tableSheet(t);
    const last = sh.getLastRow();
    if (last > 1) sh.getRange(2, 1, last - 1, keysOf(t).length).clearContent();
  });
  setProp('GEN', String((Number(prop('GEN')) || 0) + 1));
  cacheDel('songs');
  cacheDel('book_n');
  cacheDel('gallery');
}

// איפוס מלא לפני בדיקות חדשות: מנקה את הטבלאות (כמו clearTestData) ומעביר לאשפה של Drive
// את כל מה שאורחים העלו: תמונות לזוג, מגנטים (גם מודפסים), תמונות הספר ובדיקות.
// קובצי ההדפסה (השלטים) לא נמחקים. מה שבאשפה אפשר לשחזר 30 יום. מריצים מהעורך.
function resetAll() {
  clearTestData();
  const out = {};
  ['FOLDER_COUPLE', 'FOLDER_MAGNETS', 'FOLDER_PRINTED', 'FOLDER_BLESSINGS', 'FOLDER_TEST'].forEach(k => {
    const folder = prop(k);
    let n = 0;
    if (folder) {
      for (let round = 0; round < 50; round++) {
        const q = "'" + folder + "' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'";
        const r = drive('get', 'files?pageSize=200&fields=files(id)&q=' + encodeURIComponent(q));
        const files = (r && r.files) || [];
        if (!files.length) break;
        files.forEach(f => { drive('patch', 'files/' + encodeURIComponent(f.id), { trashed: true }); n++; });
      }
    }
    out[k] = n;
  });
  Logger.log(JSON.stringify(out));
  return out;
}
