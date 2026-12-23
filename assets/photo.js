import { $, esc, api, toast, every, time, keyFromHash, demoBar, DEMO, store, sleep, setupInfo } from './core.js?v=72bf2247';

const key = keyFromHash();
setupInfo('infoSeenPhoto');
demoBar('<a href="index.html">דף האורחים</a> ·');
const thumbs = new Map();      // magnet id -> small image (data URL)
const selected = new Set();    // magnet ids
let anchor = null;             // last clicked card, for Shift ranges
let data = null;
let lastIds = null;
let busy = false;
let sound = false;
let audio = null;
let dir = null;                // folder chosen on this computer (Chrome / Edge)
const got = new Set(store.get('downloaded', []));

if (!key) {
  $('main').innerHTML = '<div class="gate card"><h2>חסר קוד בקישור</h2><p class="muted">פתחו את הקישור המלא שקיבלתם מנועם.</p></div>';
  $('.bar2').classList.add('hidden');
} else {
  every(8000, load);
}
const canPickFolder = 'showDirectoryPicker' in window;
renderFolder();

async function load() {
  if (busy) return;
  try {
    const r = await api('phList', { key, known: [...thumbs.keys()] }, { retries: 0, timeout: 40000 });
    r.queue.forEach(m => { if (m.thumb) thumbs.set(m.id, m.thumb); });
    const ids = r.queue.map(m => m.id);
    if (lastIds && ids.some(id => !lastIds.includes(id))) beep();
    lastIds = ids;
    [...selected].forEach(id => { if (!ids.includes(id)) selected.delete(id); });
    data = r;
    render();
  } catch (err) {
    if (err.code === 'auth') {
      $('main').innerHTML = '<div class="gate card"><h2>הקישור לא תקין</h2><p class="muted">בקשו מנועם את הקישור הנכון.</p></div>';
      $('.bar2').classList.add('hidden');
      return;
    }
    $('#count').textContent = 'אין חיבור, מנסה שוב…';
  }
}

// ---- drawing ------------------------------------------------------------------------

function card(m, i) {
  const t = thumbs.get(m.id);
  const on = selected.has(m.id);
  const img = t ? '<img class="img" alt="" src="' + t + '">' : '<span class="img">התמונה בדרך…</span>';
  return '<div class="mcard' + (on ? ' on' : '') + (i === 0 ? ' next' : '') + '" data-card="' + esc(m.id) + '">' +
    '<div class="pic">' + img + '<input type="checkbox" class="tick" tabindex="0" data-tick="' + esc(m.id) + '"' + (on ? ' checked' : '') +
    ' aria-label="סימון התמונה של ' + esc(m.name) + '"><span class="pos">' + (i + 1) + '</span></div>' +
    '<div class="mid"><b>' + esc(m.name) + '</b><span class="muted">נשלחה ב-' + time(m.at) + '</span>' +
    (got.has(m.id) ? '<span class="got">ירדה למחשב ✓</span>' : '') + '</div>' +
    '<div class="acts"><button type="button" class="dl" data-dl="' + esc(m.id) + '">הורדה</button>' +
    '<button type="button" class="done" data-set="printed" data-id="' + esc(m.id) + '">הודפס ✓</button></div></div>';
}

function render() {
  if (!data) return;
  const q = data.queue;
  $('#queue').innerHTML = q.length ? q.map(card).join('') : '<p class="empty">אין תמונות בתור כרגע.</p>';
  $('#count').textContent = q.length + ' בתור · ' + data.printed.length + (data.printed.length === 40 ? '+' : '') + ' הודפסו';
  document.title = (q.length ? '(' + q.length + ') ' : '') + 'תור מגנטים';
  $('#printedTitle').textContent = 'הודפסו לאחרונה (' + data.printed.length + ')';
  $('#printed').innerHTML = data.printed.map(m => {
    const t = thumbs.get(m.id);
    return '<div class="prow">' + (t ? '<img class="thumb" alt="" src="' + t + '">' : '<span class="thumb"></span>') +
      '<div class="mid"><b>' + esc(m.name) + '</b> <span class="muted small">הודפס ב-' + time(m.printedAt) + '</span></div>' +
      '<button type="button" class="btn small" data-set="waiting" data-id="' + esc(m.id) + '">החזרה לתור</button></div>';
  }).join('') || '<p class="empty">עוד לא הודפסו מגנטים.</p>';
  const f = $('#folder');
  if (data.folder) { f.href = 'https://drive.google.com/drive/folders/' + encodeURIComponent(data.folder); f.textContent = 'התיקייה "להדפסה"'; }
  else f.classList.add('hidden');
  const b = $('#openBtn');
  b.textContent = data.open ? 'מקבלים תמונות' : 'לא מקבלים תמונות';
  b.classList.toggle('closed', !data.open);
  renderBar();
}

function renderBar() {
  const n = selected.size;
  $('#selCount').textContent = n ? n + ' נבחרו' : 'לא נבחרו';
  $('#dlBtn').textContent = n ? 'הורדת ' + n + ' המסומנות' : 'הורדת המסומנות';
  $('#printBtn').textContent = n ? 'סימון ' + n + ' כמודפסות' : 'סימון המסומנות כמודפסות';
  $('#dlBtn').disabled = !n || busy;
  $('#printBtn').disabled = !n || busy;
  $('#allBtn').disabled = busy || !data || !data.queue.length;
  $('#noneBtn').disabled = busy || !n;
}

function renderFolder() {
  if (!canPickFolder) {
    $('#folderInfo').textContent = 'הקבצים יורדו לתיקיית ההורדות.';
    return;
  }
  $('#folderInfo').innerHTML = dir
    ? 'נשמר בתיקייה: <b>' + esc(dir.name) + '</b> · <button type="button" class="linkish" id="pickDir">החלפה</button>'
    : 'בהורדה הראשונה תתבקשו לבחור תיקייה במחשב. <button type="button" class="linkish" id="pickDir">לבחור עכשיו</button>';
}

// ---- selecting ----------------------------------------------------------------------

function toggle(id, shift) {
  if (!data) return;
  const ids = data.queue.map(m => m.id);
  const i = ids.indexOf(id);
  if (i < 0) return;
  const want = !selected.has(id);
  if (shift && anchor !== null && ids.includes(anchor)) {
    const a = ids.indexOf(anchor);
    ids.slice(Math.min(a, i), Math.max(a, i) + 1).forEach(x => (want ? selected.add(x) : selected.delete(x)));
  } else if (want) selected.add(id);
  else selected.delete(id);
  anchor = id;
  render();
}

// Shift + click would also select text in the page; stop that.
document.addEventListener('mousedown', e => { if (e.shiftKey && e.target.closest('[data-card]')) e.preventDefault(); });

document.addEventListener('click', async e => {
  if (e.target.id === 'pickDir') { await chooseDir(); return; }
  const set = e.target.closest('[data-set]');
  if (set) { setStatus([set.getAttribute('data-id')], set.getAttribute('data-set'), set); return; }
  const dl = e.target.closest('[data-dl]');
  if (dl) { const m = data && data.queue.find(x => x.id === dl.getAttribute('data-dl')); if (m) download([m]); return; }
  const tick = e.target.closest('[data-tick]');
  const c = tick || e.target.closest('[data-card]');
  if (c) {
    e.preventDefault(); // the state is drawn from `selected`, not from the checkbox
    toggle(c.getAttribute(tick ? 'data-tick' : 'data-card'), e.shiftKey);
  }
});
document.addEventListener('keydown', e => {
  if ((e.key === ' ' || e.key === 'Enter') && e.target.matches('[data-tick]')) {
    e.preventDefault();
    const id = e.target.getAttribute('data-tick');
    toggle(id, e.shiftKey);
    const again = document.querySelector('[data-tick="' + CSS.escape(id) + '"]');
    if (again) again.focus();
  }
});

$('#allBtn').addEventListener('click', () => { if (data) { data.queue.forEach(m => selected.add(m.id)); render(); } });
$('#noneBtn').addEventListener('click', () => { selected.clear(); anchor = null; render(); });
$('#dlBtn').addEventListener('click', () => { if (data) download(data.queue.filter(m => selected.has(m.id))); });
$('#printBtn').addEventListener('click', () => setStatus([...selected], 'printed', $('#printBtn')));

// ---- marking printed ------------------------------------------------------------------

async function setStatus(ids, status, btn) {
  if (!ids.length) return;
  if (btn) btn.disabled = true;
  try {
    const r = await api('phSet', { key, ids, status }, { timeout: 120000 });
    ids.forEach(id => selected.delete(id));
    toast(status === 'printed'
      ? (r.count === 1 ? 'סומן כמודפס. האורח יראה בדף שלו שהמגנט מוכן' : r.count + ' סומנו כמודפסים')
      : 'הוחזר לתור', 'ok');
    await load();
  } catch (err) {
    toast(err.message, 'err');
  } finally {
    if (btn) btn.disabled = false;
    renderBar();
  }
}

// ---- downloading full files -------------------------------------------------------------

async function chooseDir() {
  if (!canPickFolder) return false;
  try {
    dir = await window.showDirectoryPicker({ id: 'magnets', mode: 'readwrite' });
    renderFolder();
    return true;
  } catch {
    return false; // cancelled: fall back to the downloads folder
  }
}

async function fetchFile(m) {
  if (DEMO) {
    const t = thumbs.get(m.id);
    await sleep(300);
    if (!t) throw new Error('אין קובץ בהדגמה');
    return { blob: await (await fetch(t)).blob(), name: m.fileName };
  }
  const parts = [];
  let offset = 0;
  let total = 1;
  let name = m.fileName;
  let mime = 'image/jpeg';
  while (offset < total) {
    const r = await api('phFile', { key, id: m.id, offset }, { retries: 2, timeout: 120000 });
    parts.push(await (await fetch('data:application/octet-stream;base64,' + r.data)).blob());
    total = r.total; name = r.name || name; mime = r.mime || mime;
    if (!r.size) break;
    offset += r.size;
  }
  return { blob: new Blob(parts, { type: mime }), name };
}

async function save(file) {
  if (dir) {
    const h = await dir.getFileHandle(file.name, { create: true });
    const w = await h.createWritable();
    await w.write(file.blob);
    await w.close();
    return;
  }
  const url = URL.createObjectURL(file.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 120000);
  await sleep(400); // browsers drop downloads that come too close together
}

async function download(list) {
  if (!list.length || busy) return;
  if (canPickFolder && !dir) await chooseDir(); // still inside the click, so the browser allows the picker
  if (dir && dir.requestPermission) {
    try { if ((await dir.requestPermission({ mode: 'readwrite' })) !== 'granted') dir = null; } catch { dir = null; }
    renderFolder();
  }
  busy = true;
  renderBar();
  $('#prog').classList.remove('hidden');
  let done = 0;
  const failed = [];
  const step = () => {
    $('#progText').textContent = 'מוריד ' + Math.min(done + 1, list.length) + ' מתוך ' + list.length + '…';
    $('#progBar').style.width = Math.round((done / list.length) * 100) + '%';
  };
  step();
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const m = list[next++];
      try {
        const f = await fetchFile(m);
        await save(f);
        got.add(m.id);
      } catch (err) {
        failed.push(m.name);
      }
      done++;
      step();
    }
  };
  await Promise.all([worker(), worker()]);
  store.set('downloaded', [...got].slice(-2000));
  busy = false;
  $('#prog').classList.add('hidden');
  render();
  if (failed.length) toast('לא ירדו ' + failed.length + ': ' + failed.join(', ') + '. אפשר לנסות שוב.', 'err');
  else toast(list.length === 1 ? 'התמונה ירדה' : list.length + ' תמונות ירדו' + (dir ? ' לתיקייה ' + dir.name : ''), 'ok');
}

// ---- receiving switch and sound -------------------------------------------------------

$('#openBtn').addEventListener('click', async () => {
  if (!data) return;
  const want = !data.open;
  try { await api('phOpen', { key, open: want }); data.open = want; render(); }
  catch (err) { toast(err.message, 'err'); }
});

$('#soundBtn').addEventListener('click', () => {
  sound = !sound;
  $('#soundBtn').setAttribute('aria-pressed', String(sound));
  if (sound) {
    try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); beep(true); } catch { sound = false; }
  }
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
    o.start();
    o.stop(audio.currentTime + 0.4);
  } catch { /* no sound */ }
}
