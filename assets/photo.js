import { $, esc, api, toast, every, time, keyFromHash, demoBar, DEMO, store, sleep, setupInfo, normText } from './core.js?v=e193e960';
import { setupTour, loop } from './tour.js?v=e193e960';

const key = keyFromHash();
setupInfo();
let markReady;
const ready = new Promise(r => { markReady = r; });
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
// magnet id -> when it was downloaded ('' = on this computer, not yet confirmed by the server)
let query = '';                // the name search
const matches = m => !query || normText(m.name).includes(query);
// the queue as shown: the cards that match the search, each with its real place in the queue
const visible = () => (data ? data.queue.filter(matches) : []);
const got = new Map((store.get('downloaded', []) || []).map(x => (Array.isArray(x) ? x : [x, ''])));

if (!key) {
  $('main').innerHTML = '<div class="gate card"><h2>חסר קוד בקישור</h2><p class="muted">פתחו את הקישור המלא שקיבלתם מנועם.</p></div>';
  $('.bar2').classList.add('hidden');
} else {
  every(8000, load);
  setupTour({ steps: tourSteps(), seenKey: 'tourSeenPhoto', button: '#tourBtn', ready });
}
const canPickFolder = 'showDirectoryPicker' in window;
renderFolder();

async function load() {
  if (busy) return;
  try {
    const r = await api('phList', { key, known: [...thumbs.keys()] }, { retries: 0, timeout: 40000 });
    r.queue.forEach(m => { if (m.thumb) thumbs.set(m.id, m.thumb); });
    // "already downloaded" comes from the server, so every device of the photographer sees it
    [...r.queue, ...r.printed].forEach(m => { if (m.got) got.set(m.id, m.got); });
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
    (got.has(m.id) ? '<span class="got">כבר ירדה ✓' + (got.get(m.id) ? ' ' + time(got.get(m.id)) : '') + '</span>' : '') + '</div>' +
    '<div class="acts"><button type="button" class="dl' + (got.has(m.id) ? ' was' : '') + '" data-dl="' + esc(m.id) + '">הורדה' + (got.has(m.id) ? ' ✓' : '') + '</button>' +
    '<button type="button" class="done" data-set="printed" data-id="' + esc(m.id) + '">הודפס ✓</button></div></div>';
}

function render() {
  if (!data) return;
  const q = data.queue;
  const shown = q.map((m, i) => [m, i]).filter(([m]) => matches(m));
  $('#queue').innerHTML = shown.length ? shown.map(([m, i]) => card(m, i)).join('')
    : '<p class="empty">' + (q.length ? 'אין בתור תמונה של "' + esc($('#q').value.trim()) + '".' : 'אין תמונות בתור כרגע.') + '</p>';
  $('#qInfo').textContent = query ? shown.length + ' מתוך ' + q.length + ' בתור' : '';
  $('#count').textContent = q.length + ' בתור · ' + data.printed.length + (data.printed.length === 40 ? '+' : '') + ' הודפסו';
  document.title = (q.length ? '(' + q.length + ') ' : '') + 'תור מגנטים';
  $('#printedTitle').textContent = 'הודפסו (' + data.printed.length + ')';
  // every printed magnet, newest first, as light rows (no pictures, so a long list costs nothing)
  $('#printed').innerHTML = data.printed.filter(matches).map(m => {
    return '<div class="prow"><div class="mid"><b>' + esc(m.name) + '</b> <span class="muted small">הודפס ב-' + time(m.printedAt) +
      ' · נשלח ב-' + time(m.at) + '</span></div>' +
      '<button type="button" class="btn small" data-set="waiting" data-id="' + esc(m.id) + '">החזרה לתור</button></div>';
  }).join('') || '<p class="empty">עוד לא הודפסו מגנטים.</p>';
  const f = $('#folder');
  if (data.folder) { f.href = 'https://drive.google.com/drive/folders/' + encodeURIComponent(data.folder); f.textContent = 'התיקייה "להדפסה"'; }
  else f.classList.add('hidden');
  const b = $('#openBtn');
  b.textContent = data.open ? 'מקבלים תמונות' : 'לא מקבלים תמונות';
  b.classList.toggle('closed', !data.open);
  renderBar();
  markReady();
}

function renderBar() {
  const n = selected.size;
  $('#selCount').textContent = n ? n + ' נבחרו' : 'לא נבחרו';
  $('#dlBtn').textContent = n ? 'הורדת ' + n + ' המסומנות' : 'הורדת המסומנות';
  $('#printBtn').textContent = n ? 'סימון ' + n + ' כמודפסות' : 'סימון המסומנות כמודפסות';
  $('#dlBtn').disabled = !n || busy;
  $('#printBtn').disabled = !n || busy;
  $('#allBtn').disabled = busy || !visible().length;
  const fresh = visible().filter(m => !got.has(m.id)).length, old = visible().length - fresh;
  $('#newBtn').textContent = fresh ? fresh + ' שעוד לא ירדו' : 'הכול כבר ירד ✓';
  $('#newBtn').disabled = busy || !fresh;
  $('#oldBtn').textContent = old ? old + ' שכבר ירדו' : 'עוד לא ירד כלום';
  $('#oldBtn').disabled = busy || !old;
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
  const ids = visible().map(m => m.id);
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
  if (dl) { const m = data && data.queue.find(x => x.id === dl.getAttribute('data-dl')); if (m) askThenDownload([m]); return; }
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

$('#allBtn').addEventListener('click', () => { if (data) { visible().forEach(m => selected.add(m.id)); render(); } });
$('#q').addEventListener('input', () => {
  query = normText($('#q').value);
  // what the search hides is also unselected, so a download or "printed" never touches a card that is not on the screen
  if (data) data.queue.forEach(m => { if (!matches(m)) selected.delete(m.id); });
  render();
});
$('#noneBtn').addEventListener('click', () => { selected.clear(); anchor = null; render(); });
$('#dlBtn').addEventListener('click', () => { if (data) askThenDownload(data.queue.filter(m => selected.has(m.id))); });
const pickBy = wasDownloaded => {
  if (!data) return;
  selected.clear();
  visible().forEach(m => { if (got.has(m.id) === wasDownloaded) selected.add(m.id); });
  render();
};
$('#newBtn').addEventListener('click', () => pickBy(false));
$('#oldBtn').addEventListener('click', () => pickBy(true));

// Some of the picked ones were downloaded already: ask before downloading them again.
function askThenDownload(list) {
  const again = list.filter(m => got.has(m.id));
  if (!again.length || busy) { download(list); return; }
  const fresh = list.filter(m => !got.has(m.id));
  const box = $('#again');
  const one = list.length === 1;
  $('#againText').textContent = one ? 'התמונה של ' + list[0].name + ' כבר ירדה למחשב. להוריד אותה שוב?'
    : again.length === list.length ? 'כל ' + list.length + ' המסומנות כבר ירדו למחשב. להוריד אותן שוב?'
    : again.length + ' מתוך ' + list.length + ' המסומנות כבר ירדו למחשב.';
  $('#againBtns').innerHTML = (fresh.length ? '<button type="button" class="btn primary" data-again="fresh">רק ' + (fresh.length === 1 ? 'החדשה' : 'את ' + fresh.length + ' החדשות') + '</button>' : '') +
    '<button type="button" class="btn' + (fresh.length ? '' : ' primary') + '" data-again="all">' + (fresh.length ? 'את כולן' : 'להוריד שוב') + '</button>' +
    '<button type="button" class="btn" data-again="no">ביטול</button>';
  box.classList.remove('hidden');
  $('.box', box).focus();
  box.onclick = e => {
    const b = e.target.closest('[data-again]');
    if (!b && e.target !== box) return;
    box.classList.add('hidden');
    const k = b ? b.getAttribute('data-again') : 'no';
    if (k === 'fresh') download(fresh); else if (k === 'all') download(list);
  };
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') $('#again').classList.add('hidden'); });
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

// Each request to the server costs about a second of its own, so a picture comes whole in one request (up to 20MB),
// and 6 pictures download at the same time (leaving the server room for the guests).
const DL_PIECE = 20 * 1048576, DL_AT_ONCE = 6; // measured live: 6 at once ≈ 2.5MB/s, about 3 times faster than before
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
    const r = await api('phFile', { key, id: m.id, offset, size: DL_PIECE }, { retries: 2, timeout: 120000 });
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
  const ok = [];
  const worker = async () => {
    while (next < list.length) {
      const m = list[next++];
      try {
        const f = await fetchFile(m);
        await save(f);
        if (!got.has(m.id)) got.set(m.id, '');
        ok.push(m.id);
      } catch (err) {
        failed.push(m.name);
      }
      done++;
      step();
    }
  };
  await Promise.all(Array.from({ length: Math.min(DL_AT_ONCE, list.length) }, worker));
  store.set('downloaded', [...got].slice(-2000));
  // tell the server, so the mark shows on every device (and in the sheet); the local mark stays meanwhile
  if (ok.length) api('phGot', { key, ids: ok }, { retries: 3 }).then(r => { ok.forEach(id => { if (!got.get(id)) got.set(id, r.at); }); store.set('downloaded', [...got].slice(-2000)); render(); }).catch(() => {});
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

// ---- the short tour (opens by itself on the first visit, and from "סיור" in the header) -----------

function tourSteps() {
  return [
    { title: 'היי שאקו! 📸', html: '<p>סיור של חצי דקה במסך המגנטים. אפשר לדלג בכל רגע, והכפתור <b>"סיור"</b> למעלה פותח אותו שוב.</p>' },
    { el: () => document.querySelector('#queue .mcard') || $('#queue'), title: 'התור', demo: cardDemo,
      html: '<ul><li>כל תמונה שאורח שולח מגיעה לכאן באיכות המקורית. המסך מתעדכן לבד.</li><li>המספר בעיגול הוא המקום בתור, והעיגול הירוק הוא הבאה בתור.</li><li>התור הוגן: התמונה הראשונה של כל אורח לפני השנייה של מישהו אחר.</li></ul>' },
    { el: '.bar2 .in', title: 'בחירה והורדה',
      html: '<ul><li>לחיצה על כרטיס מסמנת אותו. <kbd>Shift</kbd> עם לחיצה מסמן רצף, ו"בחירת הכל" מסמן את כל התור.</li><li><b>"הורדת המסומנות"</b> מוריד כל תמונה כקובץ נפרד באיכות המקורית, 6 בבת אחת. ב-Chrome בוחרים תיקייה בפעם הראשונה, ומאז הכול נשמר בה.</li></ul>' },
    { el: '.selgrp', title: 'מה כבר ירד', demo: cardDemo,
      html: '<ul><li>תמונה שכבר הורדת מסומנת <b>"כבר ירדה ✓"</b> עם השעה, בכל מכשיר שלך, והכפתור <b>"הורדה ✓"</b> שלה ירוק. הוא עדיין מוריד שוב אם צריך, אחרי שאלה קטנה.</li><li><b>"שעוד לא ירדו"</b> מסמן רק את החדשות, כדי להוריד אותן בלחיצה אחת.</li><li><b>"שכבר ירדו"</b> מסמן את כל מה שירד, כדי לסמן אותן יחד כמודפסות.</li></ul>' },
    { el: '#q', title: 'חיפוש לפי שם', html: '<p>אורח שואל מה עם המגנט שלו? כותבים כאן את השם שלו ורואים רק את התמונות שלו, ואיפה הן בתור.</p>' },
    { el: '#printBtn', title: 'אחרי ההדפסה',
      html: '<p>מסמנים את מה שהודפס ולוחצים כאן (או <b>"הודפס ✓"</b> בכרטיס עצמו). האורח מקבל בטלפון הודעה שהמגנט מוכן ושאפשר לבוא לאסוף.</p>' },
    { el: '#printedBox', title: 'טעות? אין בעיה',
      html: '<p>בתחתית המסך, ב<b>"הודפסו"</b>, יש רשימה של כל המגנטים שהודפסו, החדשים למעלה, ולכל אחד <b>"החזרה לתור"</b>.</p>' },
    { el: '#soundBtn', title: 'צליל לתמונה חדשה', html: '<p>צפצוף קצר בכל פעם שמגיעה תמונה, כדי שלא תצטרך להסתכל על המסך כל הזמן.</p>' },
    { el: '#openBtn', title: 'עצירת קבלת תמונות',
      html: '<p>נגמר הנייר או שצריך הפסקה? לחיצה כאן עוצרת תמונות חדשות, ולחיצה נוספת פותחת שוב.</p>' },
    { el: '#tourBtn', title: 'תמיד כאן בשבילך', last: 'יאללה, מתחילים',
      html: '<p>הכפתור הזה פותח את הסיור שוב, והכפתור <b>i</b> מסביר הכול בפירוט. ערב מוצלח! 🧲</p>' },
  ];
}

// A sample card that gets picked, downloaded and printed, over and over.
function cardDemo(box) {
  box.innerHTML = '<div class="mcard next" aria-hidden="true"><div class="pic"><span class="img"></span><input type="checkbox" class="tick" tabindex="-1"><span class="pos">1</span></div>' +
    '<div class="mid"><b>דודה רותי</b><span class="muted">נשלחה ב-21:42</span><span class="got hidden">כבר ירדה ✓ 21:44</span></div>' +
    '<div class="acts"><button type="button" class="dl" tabindex="-1">הורדה</button><button type="button" class="done" tabindex="-1">הודפס ✓</button></div></div>' +
    '<span class="tour-finger"></span><span class="cap"></span>';
  const c = $('.mcard', box), tick = $('.tick', box), gotEl = $('.got', box), cap = $('.cap', box), finger = $('.tour-finger', box);
  const at = (el, show = true) => {
    const b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
    finger.style.left = (r.left - b.left + r.width / 2) + 'px'; finger.style.top = (r.top - b.top + r.height / 2) + 'px'; finger.style.opacity = show ? 1 : 0;
  };
  const tap = () => { finger.classList.add('press'); setTimeout(() => finger.classList.remove('press'), 180); };
  return loop(7000, [
    [0, () => { c.className = 'mcard next'; tick.checked = false; gotEl.classList.add('hidden'); $('.dl', box).classList.remove('was'); $('.dl', box).textContent = 'הורדה'; finger.style.transition = 'none'; at($('.img', box)); void finger.offsetWidth; finger.style.transition = ''; cap.textContent = 'לחיצה על הכרטיס…'; }],
    [700, () => { tap(); c.classList.add('on'); tick.checked = true; cap.textContent = 'מסומן'; }],
    [1500, () => at($('.dl', box))],
    [2300, () => { tap(); gotEl.classList.remove('hidden'); const d = $('.dl', box); d.classList.add('was'); d.textContent = 'הורדה ✓'; cap.textContent = 'ירד למחשב, ומסומן ✓'; }],
    [3400, () => at($('.done', box))],
    [4200, () => { tap(); cap.textContent = 'הודפס! האורח מקבל הודעה לבוא לאסוף'; }],
    [4600, () => { c.classList.add('gone'); at($('.done', box), false); }],
  ]);
}
