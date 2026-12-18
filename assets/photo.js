import { $, esc, api, toast, every, time, keyFromHash, demoBar, DEMO } from './core.js';

const key = keyFromHash();
demoBar('המפתח בהדגמה הוא <code>#demo</code>. בהדגמה ההורדה לא עובדת, כי אין קובץ אמיתי.');
const thumbs = new Map();
let data = null;
let lastIds = null;
let sound = false;
let audio = null;

if (!key) {
  $('main').innerHTML = '<div class="gate card"><h2>חסר קוד בקישור</h2><p class="muted">פתחו את הקישור המלא שקיבלתם מנועם.</p></div>';
} else {
  every(8000, load);
}

const dl = id => 'https://drive.google.com/uc?export=download&id=' + encodeURIComponent(id);
const view = id => 'https://drive.google.com/file/d/' + encodeURIComponent(id) + '/view';

async function load() {
  try {
    const r = await api('phList', { key, known: [...thumbs.keys()] }, { retries: 0 });
    r.queue.forEach(m => { if (m.thumb) thumbs.set(m.id, m.thumb); });
    const ids = r.queue.map(m => m.id);
    if (lastIds && ids.some(id => !lastIds.includes(id))) beep();
    lastIds = ids;
    data = r;
    render();
  } catch (err) {
    if (err.code === 'auth') { $('main').innerHTML = '<div class="gate card"><h2>הקישור לא תקין</h2><p class="muted">בקשו מנועם את הקישור הנכון.</p></div>'; return; }
    $('#count').textContent = 'אין חיבור, מנסה שוב…';
  }
}

function card(m, i) {
  const t = thumbs.get(m.id);
  const img = t ? '<img class="img" alt="" src="' + t + '">' : '<span class="img">בלי תצוגה מקדימה</span>';
  return '<div class="mcard' + (i === 0 ? ' next' : '') + '"><span class="pos">' + (i + 1) + '</span>' + img +
    '<div class="mid"><b>' + esc(m.name) + '</b><span class="muted">' + time(m.at) + '</span><span class="small muted">' + esc(m.fileName) + '</span></div>' +
    '<div class="acts"><a class="dl" href="' + dl(m.fileId) + '" target="_blank" rel="noopener">הורדה</a>' +
    '<button type="button" class="done" data-set="printed" data-id="' + esc(m.id) + '">הודפס ✓</button></div></div>';
}

function render() {
  if (!data) return;
  const q = data.queue;
  $('#queue').innerHTML = q.length ? q.map(card).join('') : '<p class="empty">אין תמונות בתור כרגע.</p>';
  $('#count').textContent = q.length + ' בתור · ' + data.printed.length + (data.printed.length === 40 ? '+' : '') + ' הודפסו';
  document.title = (q.length ? '(' + q.length + ') ' : '') + 'תור מגנטים';
  $('#printedTitle').textContent = 'הודפסו לאחרונה (' + data.printed.length + ')';
  $('#printed').innerHTML = data.printed.map(m =>
    '<div class="prow"><div class="mid"><b>' + esc(m.name) + '</b> <span class="muted small">' + time(m.printedAt) + '</span></div>' +
    '<a class="btn small" href="' + view(m.fileId) + '" target="_blank" rel="noopener">פתיחה</a>' +
    '<button type="button" class="btn small" data-set="waiting" data-id="' + esc(m.id) + '">החזרה לתור</button></div>').join('') || '<p class="empty">עוד לא הודפסו מגנטים.</p>';
  const f = $('#folder');
  if (data.folder) f.href = 'https://drive.google.com/drive/folders/' + encodeURIComponent(data.folder); else f.classList.add('hidden');
  const b = $('#openBtn');
  b.textContent = data.open ? 'מקבלים תמונות' : 'לא מקבלים תמונות';
  b.classList.toggle('closed', !data.open);
}

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-set]');
  if (!b || !data) return;
  const id = b.getAttribute('data-id');
  const status = b.getAttribute('data-set');
  b.disabled = true;
  try {
    await api('phSet', { key, id, status });
    toast(status === 'printed' ? 'סומן כמודפס. האורח יקבל הודעה בדף שלו' : 'הוחזר לתור', 'ok');
    await load();
  } catch (err) {
    b.disabled = false;
    toast(err.message, 'err');
  }
});

$('#openBtn').addEventListener('click', async () => {
  if (!data) return;
  const want = !data.open;
  try { await api('phOpen', { key, open: want }); data.open = want; render(); }
  catch (err) { toast(err.message, 'err'); }
});

$('#soundBtn').addEventListener('click', () => {
  sound = !sound;
  $('#soundBtn').setAttribute('aria-pressed', String(sound));
  if (sound) { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); beep(true); } catch { sound = false; } }
});

function beep(force) {
  if ((!sound && !force) || !audio) return;
  try {
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.25, audio.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.35);
    o.connect(g).connect(audio.destination);
    o.start(); o.stop(audio.currentTime + 0.4);
  } catch { /* */ }
}

if (DEMO) $('#help').insertAdjacentHTML('beforeend', ' <b>בהדגמה הכפתור "הורדה" לא יעבוד.</b>');
