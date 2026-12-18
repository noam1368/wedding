import { $, esc, api, toast, every, time, keyFromHash, demoBar, normText, setupInfo } from './core.js';

const key = keyFromHash();
setupInfo('infoSeenDj');
demoBar('<a href="index.html">דף האורחים</a> ·');
let songs = [];
let open = true;
let filter = 'pending';
const seen = new Set();
let first = true;
const showVoters = new Set();

if (!key) {
  $('main').innerHTML = '<div class="gate card"><h2>חסר קוד בקישור</h2><p class="muted">פתחו את הקישור המלא שקיבלתם מנועם.</p></div>';
} else {
  every(8000, load);
}

async function load() {
  try {
    const r = await api('djList', { key }, { retries: 0 });
    songs = r.songs; open = r.open;
    render();
    $('#upd').textContent = 'עודכן ' + time(new Date().toISOString());
  } catch (err) {
    if (err.code === 'auth') { $('main').innerHTML = '<div class="gate card"><h2>הקישור לא תקין</h2><p class="muted">בקשו מנועם את הקישור הנכון.</p></div>'; return; }
    $('#upd').textContent = 'אין חיבור, מנסה שוב…';
  }
}

function sorted() {
  const q = normText($('#q').value);
  let list = songs.filter(s => filter === 'all' || s.s === filter);
  if (q) list = list.filter(s => normText(s.t + ' ' + s.a + ' ' + s.by + ' ' + s.voters.join(' ')).includes(q));
  const rank = { pending: 0, approved: 1, rejected: 2 };
  return list.sort((a, b) => {
    if (filter === 'all' && rank[a.s] !== rank[b.s]) return rank[a.s] - rank[b.s];
    if (a.s !== 'pending' && filter !== 'all') return (a.d < b.d ? 1 : -1);
    return b.voters.length - a.voters.length || (a.at < b.at ? -1 : 1);
  });
}

const HEART = '<svg aria-hidden="true"><use href="#i-heart"/></svg>';

// One line per request: picture, song · singer, who asked and when, hearts, buttons.
function row(s) {
  const isNew = !first && !seen.has(s.id);
  const id = esc(s.id);
  const art = s.art ? '<img class="thumb" alt="" loading="lazy" src="' + esc(s.art) + '">' : '<span class="thumb"><svg><use href="#i-note"/></svg></span>';
  const acts = s.s === 'pending'
    ? '<button type="button" class="yes" data-set="approved" data-id="' + id + '" aria-label="אישור">✓<span class="t"> אישור</span></button>' +
      '<button type="button" class="no" data-set="rejected" data-id="' + id + '" aria-label="דחייה">✗<span class="t"> דחייה</span></button>'
    : '<button type="button" data-set="pending" data-id="' + id + '" aria-label="החזרה לממתינים">↺<span class="t"> החזרה</span></button>';
  const voters = showVoters.has(s.id) ? '<div class="voters">נתנו לב: ' + esc(s.voters.join(', ') || '—') + '</div>' : '';
  return '<div class="req st-' + s.s + '">' + art +
    '<div class="meta"><b dir="auto">' + esc(s.t) + '</b>' + (s.a ? '<i class="dot">·</i><span class="a" dir="auto">' + esc(s.a) + '</span>' : '') +
    '<span class="who"><span class="lbl">ביקש/ה: </span>' + esc(s.by) + ' · ' + time(s.at) + '</span></div>' +
    (isNew ? '<span class="new">חדש</span>' : '') +
    '<button type="button" class="heart on" data-voters="' + id + '" aria-label="מי נתן לב">' + HEART + '<span class="n">' + s.voters.length + '</span></button>' +
    '<div class="acts">' + acts + '</div>' + voters + '</div>';
}

function render() {
  const list = sorted();
  $('#list').innerHTML = list.length ? list.map(row).join('') : '<p class="empty">אין כאן בקשות כרגע.</p>';
  songs.forEach(s => seen.add(s.id));
  first = false;
  const n = st => songs.filter(s => s.s === st).length;
  $('#count').textContent = n('pending') + ' ממתינים · ' + n('approved') + ' אושרו · ' + n('rejected') + ' נדחו';
  document.title = (n('pending') ? '(' + n('pending') + ') ' : '') + 'מסך ה-DJ';
  const b = $('#openBtn');
  b.textContent = open ? 'הבקשות פתוחות' : 'הבקשות סגורות';
  b.classList.toggle('closed', !open);
}

document.addEventListener('click', async e => {
  const f = e.target.closest('[data-f]');
  if (f) {
    filter = f.getAttribute('data-f');
    document.querySelectorAll('[data-f]').forEach(x => x.setAttribute('aria-pressed', String(x === f)));
    render();
    return;
  }
  const v = e.target.closest('[data-voters]');
  if (v) { const id = v.getAttribute('data-voters'); showVoters.has(id) ? showVoters.delete(id) : showVoters.add(id); render(); return; }
  const b = e.target.closest('[data-set]');
  if (b) {
    const id = b.getAttribute('data-id');
    const status = b.getAttribute('data-set');
    const s = songs.find(x => x.id === id);
    if (!s) return;
    const before = [s.s, s.d];
    s.s = status; s.d = new Date().toISOString();
    render();
    try { await api('djSet', { key, songId: id, status }); }
    catch (err) { s.s = before[0]; s.d = before[1]; render(); toast(err.message, 'err'); }
  }
});
$('#q').addEventListener('input', render);
$('#openBtn').addEventListener('click', async () => {
  const want = !open;
  try {
    await api('djOpen', { key, open: want });
    open = want; render();
    toast(want ? 'האורחים יכולים לבקש שירים' : 'הבקשות נסגרו. האורחים עדיין יכולים לתת לב', 'ok');
  } catch (err) { toast(err.message, 'err'); }
});
