import { $, esc, api, toast, every, time, keyFromHash, demoBar, normText, setupInfo } from './core.js?v=4c257462';
import { setupTour, loop } from './tour.js?v=4c257462';

const key = keyFromHash();
setupInfo();
let markReady;
const ready = new Promise(r => { markReady = r; });
demoBar('<a href="index.html">דף האורחים</a> ·');
let songs = [];
let open = true;
// the tab marked in the page is the starting tab, so the page and the script can never disagree
// the filter: which states are shown (any mix). "הכול" is on exactly when all four are.
const STATES = ['pending', 'approved', 'played', 'rejected'];
let shown = (() => { try { const v = JSON.parse(localStorage.getItem('djShown')); if (Array.isArray(v)) return new Set(v.filter(x => STATES.includes(x))); } catch {} return new Set(STATES); })();
const allShown = () => STATES.every(s => shown.has(s));
function paintFilter() {
  document.querySelectorAll('[data-f]').forEach(x => {
    const f = x.getAttribute('data-f');
    x.setAttribute('aria-pressed', String(f === 'all' ? allShown() : shown.has(f)));
  });
  try { localStorage.setItem('djShown', JSON.stringify([...shown])); } catch {}
}
let sortBy = (() => { try { const v = localStorage.getItem('djSort'); return v === 'time' ? 'time' : 'status'; } catch { return 'status'; } })();
const seen = new Set();
let first = true;
const opened = new Set();     // rows showing their full details
let dragging = false;         // a finger (or the mouse) is on a row: the list is not redrawn meanwhile
let lastSig = '';
let redraw = false;

if (!key) {
  $('main').innerHTML = '<div class="gate card"><h2>חסר קוד בקישור</h2><p class="muted">פתחו את הקישור המלא שקיבלתם מנועם.</p></div>';
} else {
  every(8000, load);
  setupTour({ steps: tourSteps(), seenKey: 'tourSeenDj', button: '#tourBtn', ready });
}

async function load() {
  try {
    const r = await api('djList', { key }, { retries: 0 });
    // redraw only when something changed, so a row under the DJ's finger is not replaced
    const sig = JSON.stringify([r.songs, r.open]);
    if (sig !== lastSig || first) { lastSig = sig; songs = r.songs; open = r.open; render(); }
    $('#upd').textContent = 'עודכן ' + time(new Date().toISOString());
  } catch (err) {
    if (err.code === 'auth') { $('main').innerHTML = '<div class="gate card"><h2>הקישור לא תקין</h2><p class="muted">בקשו מנועם את הקישור הנכון.</p></div>'; return; }
    $('#upd').textContent = 'אין חיבור, מנסה שוב…';
  }
}

function sorted() {
  const q = normText($('#q').value);
  let list = songs.filter(s => shown.has(s.s));
  if (q) list = list.filter(s => normText(s.t + ' ' + s.a + ' ' + s.by + ' ' + s.voters.join(' ')).includes(q));
  const rank = { pending: 0, approved: 1, played: 2, rejected: 3 };
  const oldest = (a, b) => (a.at < b.at ? -1 : 1);
  const newest = (a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0);
  return list.sort((a, b) => {
    if (sortBy === 'time') return newest(a, b);
    if (rank[a.s] !== rank[b.s]) return rank[a.s] - rank[b.s]; // status: not marked yet, approved, played, rejected
    if (a.s !== 'pending') return (a.d < b.d ? 1 : -1); // decided: the latest decision first
    return oldest(a, b); // waiting: the oldest request first
  });
}
function paintSort() {
  document.querySelectorAll('[data-sort]').forEach(x => x.setAttribute('aria-pressed', String(x.getAttribute('data-sort') === sortBy)));
}
paintSort();
paintFilter();

const HEART = '<svg aria-hidden="true"><use href="#i-heart"/></svg>';

const ST_WORD = { approved: 'אושר', rejected: 'נדחה', played: 'נוגן' };

const COPY = '<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>';

// The details of a song, opened by tapping its row (or its heart). The buttons are for whoever prefers clicking to dragging.
function more(s) {
  const id = esc(s.id);
  const big = s.art ? '<img class="big" alt="" src="' + esc(s.art.replace(/100x100bb/, '300x300bb')) + '">' : '<span class="big"><svg><use href="#i-note"/></svg></span>';
  const acts = (s.s === 'pending' || s.s === 'rejected' ? '<button type="button" data-set="approved" data-id="' + id + '">✓ אישור</button>' : '') +
    (s.s === 'pending' || s.s === 'approved' ? '<button type="button" data-set="played" data-id="' + id + '">♪ נוגן</button>' : '') +
    (s.s === 'pending' || s.s === 'approved' ? '<button type="button" data-set="rejected" data-id="' + id + '">✗ דחייה</button>' : '') +
    (s.s !== 'pending' ? '<button type="button" data-set="pending" data-id="' + id + '">↺ החזרה לממתינים</button>' : '');
  return '<div class="more">' + big + '<div class="info"><div class="ttl"><b dir="auto">' + esc(s.t) + '</b>' +
    '<button type="button" class="copyic" data-copy="' + id + '" aria-label="העתקת שם השיר" title="העתקת שם השיר">' + COPY + '</button></div>' +
    (s.a ? '<span class="art" dir="auto">' + esc(s.a) + '</span>' : '') +
    '<span class="muted">ביקש/ה: ' + esc(s.by) + ' · ' + time(s.at) + '</span>' +
    '<div class="mact">' + acts + '</div></div></div>';
}

// One line per request: picture, song · singer, who asked and when, and an arrow that opens the details.
// Dragged right it is approved, dragged left it is rejected.
function row(s) {
  const isNew = !first && !seen.has(s.id);
  const id = esc(s.id);
  const open = opened.has(s.id);
  const art = s.art ? '<img class="thumb" alt="" loading="lazy" draggable="false" src="' + esc(s.art) + '">' : '<span class="thumb"><svg><use href="#i-note"/></svg></span>';
  return '<div class="req st-' + s.s + (open ? ' open' : '') + '" data-row="' + id + '">' +
    '<div class="bg" aria-hidden="true"><span class="lab"></span></div>' +
    '<div class="fg">' + art +
    '<div class="meta"><b dir="auto">' + esc(s.t) + '</b><span class="sub">' + (s.a ? '<span class="a" dir="auto">' + esc(s.a) + '</span><i class="dot">·</i>' : '') +
    '<span class="who"><span class="lbl">ביקש/ה: </span>' + esc(s.by) + ' · ' + time(s.at) + '</span></span></div>' +
    (isNew ? '<span class="new">חדש</span>' : '') +
    (s.s !== 'pending' && shown.size > 1 ? '<span class="st">' + ST_WORD[s.s] + '</span>' : '') +
    '<button type="button" class="heart info" data-more="' + id + '" aria-expanded="' + open + '" aria-label="הפרטים של השיר"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
    (open ? more(s) : '') + '</div></div>';
}

function render() {
  if (dragging) { redraw = true; return; }
  const list = sorted();
  $('#list').innerHTML = list.length ? list.map(row).join('') : '<p class="empty">' + (shown.size ? 'אין כאן בקשות כרגע.' : 'בחרי למעלה מה להציג.') + '</p>';
  songs.forEach(s => seen.add(s.id));
  first = false;
  const n = st => songs.filter(s => s.s === st).length;
  $('#count').textContent = n('pending') + ' ממתינים · ' + n('approved') + ' אושרו · ' + n('played') + ' נוגנו · ' + n('rejected') + ' נדחו';
  document.title = (n('pending') ? '(' + n('pending') + ') ' : '') + 'מסך ה-DJ';
  const b = $('#openBtn');
  b.textContent = open ? 'הבקשות פתוחות' : 'הבקשות סגורות';
  b.classList.toggle('closed', !open);
  markReady();
}

document.addEventListener('click', async e => {
  const f = e.target.closest('[data-f]');
  if (f) {
    const k = f.getAttribute('data-f');
    if (k === 'all') shown = allShown() ? new Set() : new Set(STATES); // "הכול" when on clears everything
    else if (shown.has(k)) shown.delete(k); else shown.add(k);
    paintFilter(); render();
    return;
  }
  const so = e.target.closest('[data-sort]');
  if (so) {
    sortBy = so.getAttribute('data-sort');
    try { localStorage.setItem('djSort', sortBy); } catch {}
    paintSort(); render();
    return;
  }
  if (swiped) return;
  const m = e.target.closest('[data-more]');
  if (m) { const id = m.getAttribute('data-more'); opened.has(id) ? opened.delete(id) : opened.add(id); render(); return; }
  const c = e.target.closest('[data-copy]');
  if (c) {
    const s = songs.find(x => x.id === c.getAttribute('data-copy'));
    if (s) { try { await navigator.clipboard.writeText(s.t + (s.a ? ' - ' + s.a : '')); toast('הועתק', 'ok'); } catch { toast('לא הצלחתי להעתיק', 'err'); } }
    return;
  }
  const b = e.target.closest('[data-set]');
  if (b) { setStatus(b.getAttribute('data-id'), b.getAttribute('data-set')); return; }
  // a tap anywhere on the row opens or closes its details (not inside the open details)
  const r = e.target.closest('.req');
  if (r && !e.target.closest('.more, button, a, input')) { const id = r.dataset.row; opened.has(id) ? opened.delete(id) : opened.add(id); render(); }
});

// ---- approve / reject / back to waiting -------------------------------------------
// A chain of states: played <-> approved <-> pending <-> rejected. A drag right moves one step toward "played",
// a drag left one step toward "rejected" (so a played song goes back to approved, a rejected one back to waiting).
const CHAIN = ['rejected', 'pending', 'approved', 'played'];
const STEP_LABEL = { approved: '✓ אישור', played: '♪ נוגן', pending: '↺ לממתינים', rejected: 'דחייה ✗' };
function stepTo(state, dx) {
  const i = CHAIN.indexOf(state || 'pending') + (dx > 0 ? 1 : -1);
  return dx && i >= 0 && i < CHAIN.length ? CHAIN[i] : null;
}
// the color and the words behind the row show where this drag will take the song
function paintDrag(el, to, dx) {
  el.classList.remove('drag-r', 'drag-l', 'to-approved', 'to-played', 'to-pending', 'to-rejected');
  if (!to) return;
  el.classList.add(dx > 0 ? 'drag-r' : 'drag-l', 'to-' + to);
  el.querySelector('.bg .lab').textContent = STEP_LABEL[to];
}

let undoTimer = null;
let undoFn = null;
function snack(text, undo) {
  clearTimeout(undoTimer);
  undoFn = undo;
  $('#snackText').textContent = text;
  $('#snack').classList.remove('hidden');
  undoTimer = setTimeout(() => { $('#snack').classList.add('hidden'); undoFn = null; }, 6000);
}
$('#snackUndo').addEventListener('click', () => {
  $('#snack').classList.add('hidden');
  clearTimeout(undoTimer);
  if (undoFn) { const f = undoFn; undoFn = null; f(); }
});

async function setStatus(id, status, { withUndo = true } = {}) {
  const s = songs.find(x => x.id === id);
  if (!s || s.s === status) { render(); return; }
  const before = [s.s, s.d];
  s.s = status; s.d = new Date().toISOString();
  render();
  if (withUndo) {
    const word = status === 'approved' ? 'אושר' : status === 'rejected' ? 'נדחה' : status === 'played' ? 'נוגן' : 'חזר לממתינים';
    snack(word + ': ' + s.t, () => setStatus(id, before[0], { withUndo: false }));
  }
  try { await api('djSet', { key, songId: id, status }); }
  catch (err) { s.s = before[0]; s.d = before[1]; render(); toast(err.message, 'err'); }
}

// ---- dragging a row ---------------------------------------------------------------

let swiped = false;
let drag = null;
const list = $('#list') || document.createElement('div'); // no list when the link has no key
list.addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (e.target.closest('button, a, input, .more')) return;
  const el = e.target.closest('.req');
  if (!el) return;
  drag = { el, fg: el.querySelector('.fg'), id: el.dataset.row, x: e.clientX, y: e.clientY, dx: 0, on: false, pid: e.pointerId };
  dragging = true;
});
function release() { dragging = false; if (redraw) { redraw = false; render(); } }
list.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.pid) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  if (!drag.on) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { drag = null; release(); return; } // scrolling the list
    if (Math.abs(dx) < 8) return;
    drag.on = true;
    drag.el.classList.add('dragging');
    try { drag.el.setPointerCapture(e.pointerId); } catch { /* */ }
  }
  const s = songs.find(x => x.id === drag.id) || {};
  const to = stepTo(s.s, dx);
  drag.to = to;
  drag.dx = to ? dx : dx * 0.25; // the end of the chain: the row resists and nothing happens
  const limit = Math.min(130, drag.el.offsetWidth * 0.3);
  const armed = !!to && Math.abs(dx) >= limit;
  if (armed && !drag.armed) { try { navigator.vibrate && navigator.vibrate(12); } catch { /* */ } }
  drag.armed = armed;
  paintDrag(drag.el, to, dx);
  drag.el.classList.toggle('armed', armed);
  drag.fg.style.setProperty('--dx', drag.dx + 'px');
});
function endDrag(e, cancel) {
  if (!drag || (e && e.pointerId !== drag.pid)) return;
  const d = drag;
  drag = null;
  if (!d.on) { release(); return; }
  swiped = true; setTimeout(() => { swiped = false; }, 300);
  const go = !cancel && d.armed ? d.to : null;
  d.el.classList.add('settle');
  d.fg.style.setProperty('--dx', go ? (d.dx > 0 ? '' : '-') + d.el.offsetWidth + 'px' : '0px');
  setTimeout(() => {
    paintDrag(d.el, null, 0);
    d.el.classList.remove('dragging', 'settle', 'armed');
    d.fg.style.setProperty('--dx', '0px');
    dragging = false;
    if (go) { redraw = false; setStatus(d.id, go); } else release();
  }, 230);
}
// on the window: a finger lifted outside the list still ends the press
addEventListener('pointerup', e => endDrag(e, false));
addEventListener('pointercancel', e => endDrag(e, true));
$('#q').addEventListener('input', render);
$('#openBtn').addEventListener('click', async () => {
  const want = !open;
  try {
    await api('djOpen', { key, open: want });
    open = want; render();
    toast(want ? 'האורחים יכולים לבקש שירים' : 'הבקשות נסגרו. האורחים עדיין יכולים לתת לב', 'ok');
  } catch (err) { toast(err.message, 'err'); }
});

// ---- the short tour (opens by itself on the first visit, and from "סיור" in the header) -----------

function tourSteps() {
  const firstRow = () => document.querySelector('#list .req') || $('#list');
  return [
    { title: 'היי שוהם! 🎧', html: '<p>סיור של חצי דקה במסך בקשות השירים. אפשר לדלג בכל רגע, והכפתור <b>"סיור"</b> למעלה פותח אותו שוב.</p>' },
    { el: firstRow, title: 'גרירה: צעד אחד בכל פעם', demo: swipeDemo,
      html: '<p>כל שיר נמצא על שרשרת: <b>נדחה ⟵ ממתין ⟶ אושר ⟶ נוגן</b>. גרירה <b>ימינה</b> מקדמת צעד אחד (ממתין ← אושר ← נוגן), וגרירה <b>שמאלה</b> מחזירה צעד אחד (נוגן ← אושר ← ממתין ← נדחה). מאחורי השורה כתוב לאן היא הולכת.</p><p>האורח רואה את ההחלטה תוך כמה שניות. טעית? מיד אחרי הגרירה מופיע למטה <b>"ביטול"</b>.</p>' },
    { el: firstRow, title: 'הפרטים של השיר',
      html: '<ul><li>לחיצה על השורה פותחת את השם המלא, עם כפתור העתקה.</li><li>יש שם גם כפתורים לכל מצב, למי שנוח יותר ללחוץ.</li><li>שיר שנוגן: מי שינסה לבקש אותו שוב יקבל הודעה שהוא כבר היה.</li></ul>' },
    { el: '.filterseg', title: 'מה להציג',
      html: '<p>אפשר לסמן כל צירוף: ממתינים, אושרו, נוגנו ונדחו. לחיצה על מצב מוסיפה או מורידה אותו, ו<b>"הכול"</b> מסמן את כולם. לחיצה נוספת על "הכול" מורידה את כל הסימונים. הבחירה נשמרת במכשיר.</p>' },
    { el: '#sortSeg', title: 'מיון',
      html: '<p><b>סטטוס:</b> קודם מה שמחכה לך, אחר כך מה שאושר, מה שנוגן ומה שנדחה.<br><b>זמן:</b> החדש למעלה.</p>' },
    { el: '#q', title: 'חיפוש', html: '<p>מוצא שיר, זמר או שם של אורח.</p>' },
    { el: '#openBtn', title: 'סגירת בקשות',
      html: '<p>בזמן החופה, או לקראת סוף הערב, לחיצה כאן סוגרת בקשות חדשות. לחיצה נוספת פותחת שוב.</p>' },
    { el: '#tourBtn', title: 'תמיד כאן בשבילך', last: 'יאללה, מתחילים',
      html: '<p>הכפתור הזה פותח את הסיור שוב, והכפתור <b>i</b> מסביר הכול בפירוט. ערב מוצלח! 🎶</p>' },
  ];
}

// A sample row that drags itself right (approved) and then left (rejected), over and over.
function swipeDemo(box) {
  box.innerHTML = '<div class="req st-pending" aria-hidden="true">' +
    '<div class="bg"><span class="lab"></span></div>' +
    '<div class="fg"><span class="thumb"><svg><use href="#i-note"/></svg></span>' +
    '<div class="meta"><b>שיר לדוגמה</b><span class="sub"><span class="a">זמר אהוב</span><i class="dot">·</i><span class="who">דודה רותי</span></span></div>' +
    '<span class="st"></span></div></div><span class="tour-finger"></span><span class="cap"></span>';
  const req = $('.req', box), fg = $('.fg', box), st = $('.st', box), cap = $('.cap', box), finger = $('.tour-finger', box);
  fg.style.transition = 'transform .7s ease-in-out';
  const D = Math.min(130, box.clientWidth * 0.32);
  const mid = () => box.clientWidth / 2;
  const fingerAt = (dx, on) => { finger.style.left = (mid() + dx) + 'px'; finger.style.top = (req.offsetTop + req.offsetHeight / 2) + 'px'; finger.style.opacity = on ? 1 : 0; };
  const WORD = { pending: '', approved: 'אושר', played: 'נוגן', rejected: 'נדחה' };
  let state = 'pending';
  const set = (to, text) => { state = to; req.className = 'req st-' + to; st.textContent = WORD[to]; if (text) cap.textContent = text; };
  const reset = text => { set('pending', text); fg.style.setProperty('--dx', '0px'); finger.style.transition = 'none'; fingerAt(0, true); void finger.offsetWidth; finger.style.transition = ''; };
  const drag = dir => { const to = stepTo(state, dir); finger.style.opacity = 1; finger.classList.add('press'); paintDrag(req, to, dir); req.classList.add('armed'); fg.style.setProperty('--dx', dir * D + 'px'); fingerAt(dir * D, true); return to; };
  const drop = (dir, text) => { const to = stepTo(state, dir); finger.classList.remove('press'); paintDrag(req, null, 0); req.classList.remove('armed'); fg.style.setProperty('--dx', '0px'); set(to, text); setTimeout(() => fingerAt(0, true), 400); };
  return loop(11000, [
    [0, () => reset('ממתין · גוררים ימינה…')],
    [500, () => drag(1)],
    [1300, () => drop(1, '✓ אושר: אצל האורח השיר ירוק. ועוד פעם ימינה…')],
    [2900, () => drag(1)],
    [3700, () => drop(1, '♪ נוגן! ועכשיו שמאלה, צעד אחורה…')],
    [5300, () => drag(-1)],
    [6100, () => drop(-1, 'חזר לאושר. עוד פעם שמאלה…')],
    [7300, () => drag(-1)],
    [8100, () => drop(-1, 'חזר לממתינים. ועוד פעם שמאלה…')],
    [9100, () => drag(-1)],
    [9800, () => drop(-1, '✗ נדחה: אצל האורח השיר אדום')],
  ]);
}
