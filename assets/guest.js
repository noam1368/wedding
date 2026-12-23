import {
  CONFIG, $, esc, api, guest, store, creds, forgetGuest, upload, thumbOf, toast, every, itunes, normText, demoBar,
  ringHtml, setRing, sleep,
} from './core.js?v=9a884535';
import { initBook, enterBook, videoInfo } from './book.js?v=9a884535';

const HEART = '<svg aria-hidden="true"><use href="#i-heart"/></svg>';
const TITLES = { photos: 'תמונות לזוג', magnet: 'מגנט למזכרת', songs: 'בקשת שיר', book: 'ספר הברכות' };
const VIEWS = ['home', 'photos', 'magnet', 'songs', 'book'];
let stopPoll = null;

demoBar('<a href="dj.html#demo">מסך ה-DJ</a> · <a href="photo.html#demo">מסך הצלם</a> · <a href="test.html#demo">בדיקות</a> ·');

// ---- navigation ---------------------------------------------------------------

function show() {
  let view = location.hash.replace('#', '');
  if (!VIEWS.includes(view)) view = 'home';
  VIEWS.forEach(v => $('#v-' + v).classList.toggle('hidden', v !== view));
  document.body.dataset.view = view;
  $('#topTitle').textContent = TITLES[view] || '';
  if (stopPoll) { stopPoll(); stopPoll = null; }
  if (view === 'songs') { lastTouch = Date.now(); stopPoll = every(SONG_POLL_MS, songTick); }
  if (view === 'magnet') { stopPoll = every(20000, loadMagnets); store.set('readyAck', Date.now()); $('#magBadge').classList.add('hidden'); }
  if (view === 'photos') renderMine();
  if (view === 'book') stopPoll = enterBook();
  if (view === 'home') { renderWho(); stopPoll = every(45000, homeStatus); }
  window.scrollTo(0, 0);
}
addEventListener('hashchange', show);

function $$(s) { return [...document.querySelectorAll(s)]; }

// Wi-Fi of the venue, with a button that copies the password
if (CONFIG.WIFI && CONFIG.WIFI.name) {
  $('#wifiName').textContent = CONFIG.WIFI.name;
  $('#wifiPass').textContent = CONFIG.WIFI.pass;
  $('#wifiCopy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(CONFIG.WIFI.pass); }
    catch {
      const t = document.createElement('textarea'); t.value = CONFIG.WIFI.pass; document.body.appendChild(t); t.select();
      try { document.execCommand('copy'); } catch { /* */ } t.remove();
    }
    toast('הסיסמה הועתקה', 'ok');
  });
} else $('#wifiLine').remove();

const gift = $('#giftTile');
if (/^https:\/\//.test(CONFIG.PAY_URL)) gift.href = CONFIG.PAY_URL;
else { gift.removeAttribute('href'); gift.classList.add('soon'); $('#giftSub').textContent = 'בקרוב'; }

function renderWho() {
  const g = guest();
  // once a guest is known there is nothing to show here (no "not you?": a guest has no reason to switch)
  $('#who').innerHTML = '';
  void g;
}

// ---- registration -------------------------------------------------------------

let regThen = null;
function openReg(then) {
  regThen = then || null;
  const g = guest();
  $('#regName').value = g ? g.name : '';
  $('#reg').classList.remove('hidden');
  setTimeout(() => $('#regName').focus(), 60);
}
function closeReg() { $('#reg').classList.add('hidden'); }
// Returns true if the guest is known. If not, asks first; the guest then taps again.
function needGuest(then) {
  if (guest()) return true;
  openReg(then);
  return false;
}
$('#regCancel').addEventListener('click', closeReg);
$('#reg').addEventListener('click', e => { if (e.target.id === 'reg') closeReg(); });
$('#regForm').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('#regName').value.trim();
  const phone = $('#regPhone').value.trim();
  if (name.length < 2) { toast('נא לכתוב שם', 'err'); return; }
  const btn = $('#regGo');
  btn.disabled = true;
  try {
    const r = await api('register', { name, phone });
    store.set('guest', { guestId: r.guestId, token: r.token, name: r.name });
    closeReg();
    toast('שלום ' + r.name + '!', 'ok');
    renderWho();
    if (regThen) { const f = regThen; regThen = null; f(); }
  } catch (err) {
    toast(err.message, 'err');
  } finally {
    btn.disabled = false;
  }
});

function handleErr(err) {
  if (err.code === 'auth') { toast('צריך להירשם שוב', 'err'); openReg(); return; }
  toast(err.message || 'משהו השתבש, נסו שוב', 'err');
}

// ---- photos for the couple ------------------------------------------------------

const queue = [];
let active = 0;
const PARALLEL = 2;
let seq = 0;

$('#pickPhotosBtn').addEventListener('click', () => {
  if (!needGuest(() => toast('עכשיו אפשר לבחור תמונות וסרטונים'))) return;
  $('#pickPhotos').click();
});
const isVideo = f => /^video\//.test(f.type || '') || /\.(mov|mp4|m4v|3gp|webm|mkv)$/i.test(f.name || '');
const videoFree = () => Date.now() >= Date.parse((CONFIG.VIDEO || {}).freeFrom || '2100-01-01');
// how long and how big a video may be: short during the evening, free from the day after
function videoLimitText() {
  const V = CONFIG.VIDEO;
  return videoFree() ? 'סרטונים עד ' + V.mbAfter + 'MB, בכל אורך.' : 'סרטונים עד דקה. סרטונים ארוכים? משתיים בלילה אפשר להעלות אותם בכל אורך, גם בדרך הביתה.';
}
$('#pickPhotos').addEventListener('change', async e => {
  const files = [...e.target.files];
  e.target.value = '';
  const V = CONFIG.VIDEO;
  for (const file of files) {
    const it = { file, id: 'q' + (++seq), state: 'wait', p: 0, video: isVideo(file) };
    if (it.video) {
      const mbMax = videoFree() ? V.mbAfter : V.mb;
      if (file.size > mbMax * 1048576) { toast('הסרטון גדול מדי (' + Math.round(file.size / 1048576) + 'MB). אפשר עד ' + mbMax + 'MB' + (videoFree() ? '' : '. משתיים בלילה אפשר עד ' + V.mbAfter + 'MB'), 'err'); continue; }
      const info = await videoInfo(file);
      if (!videoFree() && info.duration > V.sec + 1) {
        toast('הסרטון ארוך מדי (' + Math.round(info.duration) + ' שניות). כרגע אפשר עד דקה, ומשתיים בלילה אפשר להעלות אותו בכל אורך, גם בדרך הביתה', 'err');
        URL.revokeObjectURL(info.url);
        continue;
      }
      it.thumb = info.poster ? { url: info.poster } : null;
      URL.revokeObjectURL(info.url);
    }
    queue.push(it);
  }
  renderQueue();
  pump();
});
$('#videoNote').textContent = videoLimitText();

function pump() {
  while (active < PARALLEL) {
    const it = queue.find(x => x.state === 'wait');
    if (!it) break;
    active++;
    run(it).finally(() => { active--; pump(); });
  }
  renderSummary();
}

async function run(it) {
  it.state = 'up'; it.p = 0; it.err = '';
  renderItem(it);
  try {
    if (it.thumb === undefined) { it.thumb = await thumbOf(it.file, 260, 0.7); renderItem(it); }
    await upload(it.file, 'couple', { onProgress: p => { it.p = p; renderProgress(it); } });
    it.state = 'done';
    addMine(it.thumb && it.thumb.url, it.video);
  } catch (err) {
    it.state = 'err';
    it.err = err.message || 'לא נשלחה';
    if (err.code === 'auth') { queue.forEach(x => { if (x.state === 'wait') x.state = 'err'; }); handleErr(err); }
  }
  renderItem(it);
  renderSummary();
}

const STATE_TEXT = { wait: 'בתור', up: 'בשליחה…', done: 'הגיע ✓', err: 'לא נשלח' };

function itemHtml(it) {
  const img = (it.thumb ? '<img class="thumb" alt="" src="' + it.thumb.url + '">' : '<span class="thumb"><svg><use href="#i-photo"/></svg></span>');
  const vid = it.video ? '<span class="vbadge" aria-label="סרטון">▶</span>' : '';
  const extra = it.state === 'err'
    ? '<span class="small muted">' + esc(it.err) + '</span><button type="button" class="btn small" data-retry="' + it.id + '">לנסות שוב</button>'
    : '';
  const ring = it.state === 'wait' ? '' : ringHtml(it.p, it.state === 'done' ? 'done' : it.state === 'err' ? 'err' : 'up');
  return '<li class="item ' + it.state + '" id="' + it.id + '"><span class="thumbwrap">' + img + vid + '</span><div class="mid"><span class="name">' + esc(it.file.name || (it.video ? 'סרטון' : 'תמונה')) +
    '</span><span class="state">' + STATE_TEXT[it.state] + '</span>' + extra + '</div>' + ring + '</li>';
}
function renderQueue() { $('#upList').innerHTML = queue.slice().reverse().map(itemHtml).join(''); }
function renderItem(it) {
  const el = document.getElementById(it.id);
  if (el) el.outerHTML = itemHtml(it); else renderQueue();
}
function renderProgress(it) {
  setRing(document.querySelector('#' + it.id + ' .ring'), it.p);
}
function renderSummary() {
  const done = queue.filter(x => x.state === 'done').length;
  const left = queue.filter(x => x.state === 'wait' || x.state === 'up').length;
  const el = $('#upSummary');
  el.classList.toggle('hidden', !queue.length);
  el.textContent = left ? 'נשלחו ' + done + ' מתוך ' + queue.length + '. השאירו את הדף פתוח עד הסוף.' : (done === 1 ? 'נשלח קובץ אחד' : 'נשלחו ' + done + ' קבצים') + '. תודה!';
}
$('#upList').addEventListener('click', e => {
  const id = e.target.getAttribute('data-retry');
  if (!id) return;
  const it = queue.find(x => x.id === id);
  if (!guest()) { openReg(); return; }
  if (it) { it.state = 'wait'; renderItem(it); pump(); }
});
addEventListener('beforeunload', e => {
  if (queue.some(x => x.state === 'wait' || x.state === 'up')) { e.preventDefault(); e.returnValue = ''; }
});

function addMine(url, video) {
  const list = store.get('mine', []);
  list.unshift({ t: url || '', v: video ? 1 : 0, at: Date.now() });
  let keep = list.slice(0, 120);
  while (keep.length && !store.set('mine', keep)) keep = keep.slice(0, Math.floor(keep.length * 0.8));
  if (document.body.dataset.view === 'photos') renderMine();
}
function renderMine() {
  const list = store.get('mine', []);
  $('#myGrid').innerHTML = list.length
    ? list.map(x => '<span class="mineitem">' + (x.t ? '<img alt="" loading="lazy" src="' + x.t + '">' : '<span class="ph">' + (x.v ? 'סרטון' : 'תמונה') + '</span>') + (x.v ? '<span class="vbadge" aria-label="סרטון">▶</span>' : '') + '</span>').join('')
    : '<p class="empty" style="grid-column:1/-1">עוד לא שלחת תמונות או סרטונים.</p>';
}

// ---- magnet ---------------------------------------------------------------------

let magFile = null;
let magBusy = false;

$('#pickMagBtn').addEventListener('click', () => {
  if (!needGuest(() => toast('עכשיו אפשר לבחור תמונה'))) return;
  $('#pickMag').click();
});
$('#pickMag').addEventListener('change', async e => {
  magFile = e.target.files[0] || null;
  e.target.value = '';
  if (!magFile) return;
  const pv = await thumbOf(magFile, 1000, 0.85);
  $('#magImg').src = pv ? pv.url : '';
  $('#magImg').alt = pv ? 'התמונה שנבחרה' : (magFile.name || 'התמונה שנבחרה');
  $('#magPreview').classList.remove('hidden');
  $('#magRing').classList.add('hidden');
  $('#pickMagBtn').classList.add('hidden');
  $('#magPreview').scrollIntoView({ behavior: 'smooth', block: 'center' });
});
$('#magCancel').addEventListener('click', resetMag);
function resetMag() {
  if (magBusy) return;
  magFile = null;
  $('#magRing').classList.add('hidden');
  $('#magPreview').classList.add('hidden');
  $('#pickMagBtn').classList.remove('hidden');
}
$('#magSend').addEventListener('click', async () => {
  if (!magFile || magBusy) return;
  if (!needGuest()) return;
  magBusy = true;
  const btn = $('#magSend');
  btn.disabled = true; btn.textContent = 'שולח…';
  $('#magCancel').disabled = true;
  $('#magRing').innerHTML = ringHtml(0, 'up', 'big');
  $('#magRing').classList.remove('hidden');
  try {
    const th = await thumbOf(magFile, 320, 0.72);
    const r = await upload(magFile, 'magnet', { thumb: th && th.url, onProgress: p => setRing($('#magRing .ring'), p) });
    setRing($('#magRing .ring'), 1, 'done');
    await sleep(1300); // the green check, before the photo moves to the list
    const thumbs = store.get('magThumbs', {});
    if (th) thumbs[r.id] = th.url;
    store.set('magThumbs', thumbs);
    store.set('magActive', true);
    toast('התמונה בתור להדפסה!', 'ok');
    magBusy = false;
    resetMag();
    loadMagnets();
  } catch (err) {
    setRing($('#magRing .ring'), 0, 'err');
    handleErr(err);
  } finally {
    magBusy = false;
    btn.disabled = false; btn.textContent = 'שליחה להדפסה';
    $('#magCancel').disabled = false;
  }
});

function magHtml(m, thumbs) {
  const img = thumbs[m.id] ? '<img class="thumb" alt="" src="' + thumbs[m.id] + '">' : '<span class="thumb"><svg><use href="#i-magnet"/></svg></span>';
  let text;
  if (m.s === 'printed') text = '<b>מוכן! אפשר לאסוף בעמדת המגנטים</b><span class="chip ready">הודפס</span>';
  else if (m.pos === 1) text = '<b>הבא בתור להדפסה</b><span class="chip pending">בתור</span>';
  else text = '<b>בתור · מקום ' + m.pos + '</b><span class="chip pending">ממתין</span>';
  return '<li class="mag' + (m.s === 'printed' ? ' ready' : '') + '">' + img + '<div class="mid">' + text + '</div></li>';
}

async function loadMagnets() {
  if (!guest()) { $('#magList').innerHTML = '<li class="empty">עוד לא שלחת תמונה.</li>'; return; }
  let r;
  try { r = await api('myStatus', creds(), { retries: 0 }); } catch (err) { if (err.code === 'auth') handleErr(err); return; }
  const thumbs = store.get('magThumbs', {});
  const list = r.magnets.slice().reverse();
  $('#magList').innerHTML = list.length ? list.map(m => magHtml(m, thumbs)).join('') : '<li class="empty">עוד לא שלחת תמונה.</li>';
  notifyReady(r.magnets);
  store.set('magActive', r.magnets.some(m => m.s === 'waiting'));
}

function notifyReady(mags) {
  const seen = store.get('readySeen', []);
  const fresh = mags.filter(m => m.s === 'printed' && !seen.includes(m.id));
  if (!fresh.length) return false;
  store.set('readySeen', seen.concat(fresh.map(m => m.id)));
  toast('המגנט שלך מוכן! אפשר לאסוף בעמדת המגנטים', 'ok');
  try { navigator.vibrate && navigator.vibrate([120, 80, 120]); } catch { /* */ }
  return true;
}

async function homeStatus() {
  if (!guest() || !store.get('magActive')) return;
  const r = await api('myStatus', creds(), { retries: 0 });
  if (notifyReady(r.magnets)) $('#magBadge').classList.remove('hidden');
  store.set('magActive', r.magnets.some(m => m.s === 'waiting'));
}

// ---- songs ----------------------------------------------------------------------

let songs = [];
// live list: every 6 seconds while the guest is using the page, every 20 after two quiet minutes
const SONG_POLL_MS = 6000;
let lastTouch = Date.now();
let lastSlowLoad = 0;
['pointerdown', 'keydown', 'scroll'].forEach(ev => document.addEventListener(ev, () => { lastTouch = Date.now(); }, { passive: true }));
function songTick() {
  const quiet = Date.now() - lastTouch > 120000;
  if (quiet && Date.now() - lastSlowLoad < 19000) return;
  lastSlowLoad = Date.now();
  return loadSongs();
}
let shownIds = null;          // song ids already on screen (null before the first draw)
const shownHearts = {};       // song id -> heart count on screen
let songsOpen = true;
let maxOpen = 3;
let bonusAt = 5;
const ORDER = { approved: 0, pending: 0, played: 1, rejected: 2 };
// how the list is shown: 'songs' by hearts, 'pros' grouped by who asked (most hearts in total first); hiding played and rejected
let songSort = store.get('songSort', 'songs');
let hideDone = store.get('hideDone', false);
function paintSongTools() {
  document.querySelectorAll('[data-ssort]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.ssort === songSort)));
  $('#hideDone').setAttribute('aria-pressed', String(hideDone));
}
document.querySelectorAll('[data-ssort]').forEach(b => b.addEventListener('click', () => { songSort = b.dataset.ssort; store.set('songSort', songSort); paintSongTools(); renderSongs(); }));
$('#hideDone').addEventListener('click', () => { hideDone = !hideDone; store.set('hideDone', hideDone); paintSongTools(); renderSongs(); });
paintSongTools();

async function loadSongs() {
  try {
    const r = await api('songs', {}, { retries: 0 });
    songs = r.songs; songsOpen = r.open; maxOpen = r.max || 3; bonusAt = r.bonusAt || 5;
  } catch (err) {
    if (!songs.length) $('#songList').innerHTML = '<li class="empty">' + esc(err.message) + '</li>';
    return;
  }
  renderSongs();
}

const meId = () => (guest() || {}).guestId;
let openSong = '';      // your own request whose remove button is open

// One line: picture, song · singer, the DJ's decision, heart with the count.
// The guest who asked for a song already counts in it, so their heart is shown full and cannot be changed.
function songHtml(s, me) {
  const own = !!me && s.g === me;
  const on = s.vs.includes(me);
  const art = s.art ? '<img class="thumb" alt="" loading="lazy" src="' + esc(s.art) + '">' : '<span class="thumb"><svg><use href="#i-note"/></svg></span>';
  const em = s.s === 'approved' ? '<em class="ok">אושר ✓</em>' : s.s === 'played' ? '<em class="pl">נוגן ♪</em>' : s.s === 'rejected' ? '<em class="no">לא הפעם</em>' : own ? '<em class="me">ביקשת</em>' : '';
  const label = own ? 'השיר שביקשת, הלב שלך כבר נספר' : on ? 'הורדת הלב מהשיר ' + esc(s.t) : 'לב לשיר ' + esc(s.t);
  // your own request: tapping the row opens a remove button on the right (only while the DJ has not decided)
  const ownAttrs = own ? ' data-own="' + esc(s.id) + '" tabindex="0" role="button" aria-expanded="' + (openSong === s.id) + '" aria-label="' + esc(s.t) + ': השיר שביקשת' + (s.s === 'pending' ? '. לחיצה פותחת הסרה' : '') + '"' : '';
  const rm = own && s.s === 'pending' ? '<button type="button" class="rmsong" data-unsong="' + esc(s.id) + '" tabindex="' + (openSong === s.id ? 0 : -1) + '">הסרת<br>הבקשה</button>' : '';
  return '<li class="song st-' + s.s + (own ? ' mine' : '') + (own && openSong === s.id ? ' open' : '') + '" data-sid="' + esc(s.id) + '"' + ownAttrs + '>' + rm + art +
    '<div class="meta"><b dir="auto">' + esc(s.t) + '</b>' + (s.a ? '<i class="dot">·</i><span dir="auto">' + esc(s.a) + '</span>' : '') + em + '</div>' +
    '<button type="button" class="heart' + (on ? ' on' : '') + '" data-vote="' + esc(s.id) + '" aria-pressed="' + on + '"' +
    (s.s === 'rejected' || s.s === 'played' || own ? ' disabled' : '') + ' aria-label="' + label + '" title="' + label + '">' + HEART +
    '<span class="n">' + s.vs.length + '</span></button></li>';
}

function renderSongs() {
  const me = meId();
  const byHearts = (a, b) => ORDER[a.s] - ORDER[b.s] || b.vs.length - a.vs.length || (a.at < b.at ? -1 : 1);
  const visible = songs.filter(x => !hideDone || (x.s !== 'played' && x.s !== 'rejected'));
  let list = visible.slice().sort(byHearts);
  let html = '';
  if (songSort === 'pros') {
    // grouped by who asked: the one whose songs got the most hearts in total first, then their songs
    const groups = new Map();
    songs.forEach(x => { const k = x.g || '?'; if (!groups.has(k)) groups.set(k, { name: x.n || 'אורח', total: 0, items: [] }); groups.get(k).total += x.vs.length; });
    list.forEach(x => groups.get(x.g || '?').items.push(x));
    const order = [...groups.values()].filter(gr => gr.items.length).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'he'));
    list = order.flatMap(gr => gr.items);
    html = order.map(gr => '<li class="grouphead"><b dir="auto">' + esc(gr.name) + '</b><span>' + (gr.total === 1 ? 'לב אחד' : gr.total + ' לבבות') + '</span></li>' + gr.items.map(x => songHtml(x, me)).join('')).join('');
  } else {
    html = list.map(x => songHtml(x, me)).join('');
  }
  $('#songList').innerHTML = list.length ? html : '<li class="empty">' + (songs.length ? 'אין שירים להצגה. אפשר לבטל את ההסתרה למעלה.' : 'עוד אין בקשות. תהיו הראשונים!') + '</li>';
  // a new request drops in, and a heart count that changed pops
  list.forEach(x => {
    const li = $('#songList').querySelector('[data-sid="' + CSS.escape(x.id) + '"]');
    if (!li) return;
    if (shownIds && !shownIds.has(x.id)) li.classList.add('arrive');
    else if (shownIds && shownHearts[x.id] !== undefined && shownHearts[x.id] !== x.vs.length) {
      const h = li.querySelector('.heart');
      if (h) h.classList.add(x.vs.length > shownHearts[x.id] ? 'bump' : 'drop');
    }
    shownHearts[x.id] = x.vs.length;
  });
  shownIds = new Set(list.map(x => x.id));
  $('#songsClosed').classList.toggle('hidden', songsOpen);
  const mine = me ? songs.filter(s => s.g === me && s.s === 'pending').length : 0;
  // every song of yours (not rejected) that reached bonusAt hearts gives one more request
  const bonus = me ? songs.filter(s => s.g === me && s.s !== 'rejected' && s.vs.length >= bonusAt).length : 0;
  const left = Math.max(0, maxOpen + bonus - mine);
  $('#songLeft').textContent = me ? (left ? 'אפשר לבקש עוד ' + left + ' ' + (left === 1 ? 'שיר' : 'שירים') + ' כרגע.' : 'כל הבקשות שלך מחכות ל-DJ. בינתיים אפשר לתת לב לשירים אחרים.') +
    ' שיר שלך שמגיע ל-' + bonusAt + ' לבבות נותן לך עוד בקשה.' : '';
  if (me) {
    const key = 'bonusSeen_' + me;
    let seen = 0;
    try { seen = Number(localStorage.getItem(key) || 0); } catch {}
    if (bonus > seen) toast('השיר שלך הגיע ל-' + bonusAt + ' לבבות! קיבלת עוד בקשת שיר 🎉', 'ok');
    try { localStorage.setItem(key, String(bonus)); } catch {}
  }
}

async function toggleVote(id) {
  if (!needGuest()) return;
  const s = songs.find(x => x.id === id);
  if (!s || s.g === meId()) return;
  const me = meId();
  const on = !s.vs.includes(me);
  s.vs = on ? s.vs.concat(me) : s.vs.filter(x => x !== me);
  renderSongs(); renderResultsVotes();
  try {
    await api('vote', { ...creds(), songId: id, on });
  } catch (err) {
    s.vs = on ? s.vs.filter(x => x !== me) : s.vs.concat(me);
    renderSongs(); renderResultsVotes();
    handleErr(err);
  }
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-vote]');
  if (b && !b.disabled) { toggleVote(b.getAttribute('data-vote')); return; }
  const rm = e.target.closest('[data-unsong]');
  if (rm) { removeSong(rm.getAttribute('data-unsong')); return; }
  const own = e.target.closest('[data-own]');
  if (own) {
    const id = own.getAttribute('data-own');
    const sg = songs.find(x => x.id === id);
    if (sg && sg.s !== 'pending') { toast(sg.s === 'approved' ? 'ה-DJ כבר אישר את השיר, אז אי אפשר להסיר אותו' : 'ה-DJ כבר החליט על השיר הזה'); return; }
    openSong = openSong === id ? '' : id;
    renderSongs();
    return;
  }
  if (openSong && !e.target.closest('#songList')) { openSong = ''; renderSongs(); }
});
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[data-own]')) { e.preventDefault(); e.target.click(); }
});

let removing = false;
async function removeSong(id) {
  if (removing) return;
  removing = true;
  try {
    await api('unsong', { ...creds(), songId: id });
    songs = songs.filter(x => x.id !== id);
    openSong = '';
    renderSongs();
    toast('הבקשה הוסרה. אפשר לבקש שיר אחר במקומה', 'ok');
    loadSongs();
  } catch (err) {
    handleErr(err);
    loadSongs();
  } finally {
    removing = false;
  }
}

function matchLocal(q) {
  const nq = normText(q);
  const words = nq.split(' ').filter(w => w.length > 1);
  if (!words.length) return [];
  return songs.filter(s => {
    const hay = normText(s.t + ' ' + s.a);
    const title = normText(s.t);
    return words.every(w => hay.includes(w)) || (title.length > 2 && nq.includes(title));
  }).slice(0, 4);
}

let results = null;

$('#songForm').addEventListener('submit', async e => {
  e.preventDefault();
  const q = $('#songQ').value.trim();
  if (q.length < 2) { toast('כתבו שם של שיר או זמר', 'err'); return; }
  if (!needGuest(() => $('#songGo').click())) return;
  if (!songsOpen) { toast('ה-DJ סגר את הבקשות לעכשיו', 'err'); return; }
  $('#songQ').blur();
  // simple version: what the guest wrote goes to the DJ as is (no search)
  requestSong({ t: q, a: '', id: '', art: '' });
});

function renderResults() {
  const box = $('#songResults');
  if (!results) { box.classList.add('hidden'); box.innerHTML = ''; return; }
  const me = meId();
  const { q, local, found, failed } = results;
  let h = '';
  if (local.length) {
    h += '<div class="res"><h4>אולי כבר ביקשו את זה?</h4><ul class="rows">' + local.map(s => songHtml(s, me)).join('') + '</ul></div>';
  }
  h += '<div class="res"><h4>' + (found === null ? 'מחפש…' : found.length ? 'בחרו את השיר' : failed ? 'החיפוש לא זמין כרגע' : 'לא מצאנו שירים כאלה') + '</h4>';
  if (found && found.length) {
    // a result that is already on the list gets its heart instead of a second request
    const onList = r => songs.find(s => (r.id && s.i === r.id) || normText(s.t) === normText(r.t));
    h += '<ul class="rows">' + found.map((r, i) => {
      const ex = onList(r);
      if (ex) return songHtml(ex, me);
      const art = r.art ? '<img class="thumb" alt="" src="' + esc(r.art) + '">' : '<span class="thumb"><svg><use href="#i-note"/></svg></span>';
      return '<li><button type="button" class="song pickrow" data-pick="' + i + '">' + art + '<span class="meta"><b dir="auto">' + esc(r.t) + '</b>' + (r.a ? '<i class="dot">·</i><span dir="auto">' + esc(r.a) + '</span>' : '') + '</span><span class="btn small primary">לבקש</span></button></li>';
    }).join('') + '</ul>';
  }
  h += '</div><div class="res stack"><button type="button" class="btn block multi" data-free="1">לשלוח כמו שכתבתי: ״' + esc(q) + '״</button>' +
    '<button type="button" class="btn block" data-close="1">סגירה</button></div>';
  box.innerHTML = h;
  box.classList.remove('hidden');
}
function renderResultsVotes() { if (results && results.local.length) renderResults(); }

$('#songResults').addEventListener('click', async e => {
  const pick = e.target.closest('[data-pick]');
  if (e.target.closest('[data-close]')) { results = null; renderResults(); return; }
  if (e.target.closest('[data-free]')) { requestSong({ t: results.q, a: '', id: '', art: '' }); return; }
  if (pick) requestSong(results.found[Number(pick.getAttribute('data-pick'))]);
});

let requesting = false;
async function requestSong(r) {
  if (!r || requesting) return;
  requesting = true;
  try {
    const out = await api('addSong', { ...creds(), title: r.t, artist: r.a, itunesId: r.id, art: r.art });
    if (out.existed) toast(out.own ? 'כבר ביקשת את השיר הזה' : out.status === 'rejected' ? 'השיר הזה כבר ברשימה, וה-DJ החליט לא לנגן אותו' : 'השיר כבר ברשימה. הוספנו לו לב ממך', 'ok');
    else toast('הבקשה נשלחה ל-DJ!', 'ok');
    results = null; renderResults();
    $('#songQ').value = '';
    await loadSongs();
  } catch (err) {
    handleErr(err);
  } finally {
    requesting = false;
  }
}

// ---- light / dark button ---------------------------------------------------------
const MOON = 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z';
const SUN = 'M12 4V2M12 22v-2M4 12H2M22 12h-2M5.6 5.6 4.2 4.2M19.8 19.8l-1.4-1.4M5.6 18.4l-1.4 1.4M19.8 4.2l-1.4 1.4M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9z';
function paintTheme() {
  const dark = document.body.classList.contains('dark');
  $('#themeIco').setAttribute('d', dark ? SUN : MOON);
  const label = dark ? 'מצב בהיר' : 'מצב כהה';
  $('#themeBtn').setAttribute('aria-label', label); $('#themeBtn').title = label;
  const m = document.querySelector('meta[name="theme-color"]');
  if (m) m.content = dark ? '#1b1613' : '#f7f1ea';
}
$('#themeBtn').addEventListener('click', () => {
  const dark = document.body.classList.toggle('dark');
  try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch {}
  paintTheme();
});
paintTheme();

// ---- start ----------------------------------------------------------------------
initBook({ needGuest, handleErr });
show();
