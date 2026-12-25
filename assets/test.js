import { $, esc, api, upload, useGuest, itunes, thumbOf, toast, keyFromHash, demoBar, DEMO, CONFIG, mb, mimeOf, readNow, STEP_WORDS,
} from './core.js?v=0929e30b';

const key = keyFromHash();
demoBar('<a href="index.html">דף האורחים</a> ·');
const lines = [];
const log = s => { lines.push(s); $('#report').value = lines.join('\n'); };

log('דף בדיקות · ' + new Date().toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' }));
log('מצב: ' + (DEMO ? 'הדגמה (בלי שרת)' : 'מחובר לשרת'));
log('דפדפן: ' + navigator.userAgent);
const conn = navigator.connection;
if (conn) log('רשת לפי הדפדפן: ' + (conn.effectiveType || '?') + (conn.downlink ? ', ~' + conn.downlink + 'Mbps' : ''));

function item(list, ok, title, value, note) {
  const li = document.createElement('li');
  li.className = ok === true ? 'ok' : ok === false ? 'bad' : ok === 'warn' ? 'warn' : '';
  li.innerHTML = '<span class="s">' + (ok === true ? '✓' : ok === false ? '✗' : ok === 'warn' ? '!' : '·') + '</span>' +
    '<span>' + esc(title) + (note ? '<small>' + esc(note) + '</small>' : '') + '</span><span class="v">' + esc(value || '') + '</span>';
  $(list).appendChild(li);
  log((ok === true ? '✓ ' : ok === false ? '✗ ' : ok === 'warn' ? '! ' : '· ') + title + (value ? ': ' + value : '') + (note ? ' (' + note + ')' : ''));
  return li;
}

// Registering again with the same phone returns the same guest, so this is safe to repeat.
async function testGuest() {
  const r = await api('register', { name: 'בדיקה', phone: '0500000000' });
  const g = { guestId: r.guestId, token: r.token, name: r.name };
  useGuest(g);
  return g;
}

const ms = t0 => Math.round(performance.now() - t0);
const median = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };

function randomFile(bytes, name) {
  const parts = [];
  for (let left = bytes; left > 0; left -= 65536) {
    const n = Math.min(65536, left);
    parts.push(crypto.getRandomValues(new Uint8Array(n)));
  }
  return new File(parts, name, { type: 'image/jpeg' });
}

const speed = (bytes, t) => (bytes * 8 / (t / 1000) / 1e6).toFixed(1) + 'Mbps';

// ---- quick test -------------------------------------------------------------------

$('#runQuick').addEventListener('click', async () => {
  const btn = $('#runQuick');
  btn.disabled = true;
  $('#quickRes').innerHTML = '';
  log('');
  log('בדיקה מהירה · ' + ($('#where').value.trim() || 'בלי מיקום') + ' · ' + new Date().toLocaleTimeString('he-IL'));
  item('#quickRes', navigator.onLine !== false, 'הטלפון מחובר לאינטרנט', navigator.onLine === false ? 'לא' : 'כן');
  try {
    const times = [];
    let info = null;
    for (let i = 0; i < 5; i++) { const t0 = performance.now(); info = await api('ping', {}, { retries: 0, timeout: 15000 }); times.push(ms(t0)); }
    const m = median(times);
    item('#quickRes', m < 2500 ? true : 'warn', 'השרת עונה', m + 'ms', 'הכי איטי: ' + Math.max(...times) + 'ms, גרסה ' + info.version);
    if (!info.setup) item('#quickRes', false, 'ההתקנה בשרת', 'חסרה', 'צריך להריץ setup');
  } catch (e) {
    item('#quickRes', false, 'השרת עונה', 'לא', e.message);
    btn.disabled = false;
    return;
  }
  try {
    const t0 = performance.now();
    const r = await api('songs', {}, { retries: 0 });
    item('#quickRes', true, 'רשימת השירים', ms(t0) + 'ms', r.songs.length + ' שירים, הבקשות ' + (r.open ? 'פתוחות' : 'סגורות'));
  } catch (e) { item('#quickRes', false, 'רשימת השירים', '', e.message); }
  try {
    const t0 = performance.now();
    const he = await itunes('עומר אדם', 5);
    const t1 = ms(t0);
    const en = await itunes('Coldplay', 5);
    item('#quickRes', he.length ? true : 'warn', 'חיפוש שירים (' + he.src + ')', t1 + 'ms', 'עברית: ' + he.length + ' תוצאות (' + (he[0] ? he[0].t : '—') + '), אנגלית: ' + en.length +
      (he.src !== 'iTunes' ? ' · iTunes לא ענה (' + he.why + '), אז חיפשנו ב-Deezer' : ''));
  } catch (e) { item('#quickRes', 'warn', 'חיפוש שירים', 'לא עובד (גם לא Deezer)', 'האורחים יוכלו לכתוב שם של שיר בלי חיפוש'); }
  try {
    await testGuest();
    const f = randomFile(3 * 1048576, 'בדיקה-3MB.jpg');
    const r = await upload(f, 'test');
    const okSize = r.size === f.size;
    item('#quickRes', okSize ? (r.ms < 20000 ? true : 'warn') : false, 'העלאה של 3MB', (r.ms / 1000).toFixed(1) + 's',
      speed(f.size, r.ms) + ' · דרך: ' + (r.mode === 'direct' ? 'ישירות ל-Drive' : r.mode === 'proxy' ? 'דרך הסקריפט' : r.mode) + (okSize ? '' : ' · הגודל שהגיע לא תואם!'));
  } catch (e) { item('#quickRes', false, 'העלאה של 3MB', '', e.message + (e.step ? ' · נעצר ב: ' + (STEP_WORDS[e.step] || e.step) : '')); }
  btn.disabled = false;
});

// ---- format test --------------------------------------------------------------------

$('#pickJpeg').addEventListener('click', () => $('#fileJpeg').click());
$('#pickAny').addEventListener('click', () => $('#fileAny').click());
$('#fileJpeg').addEventListener('change', e => checkFile(e.target, 'JPEG'));
$('#fileAny').addEventListener('change', e => checkFile(e.target, 'מקורי'));

async function exifDate(file) {
  try {
    const buf = new DataView(await file.slice(0, 262144).arrayBuffer());
    if (buf.getUint16(0) !== 0xFFD8) return null; // not a JPEG
    let off = 2;
    while (off + 10 < buf.byteLength) {
      const marker = buf.getUint16(off);
      const len = buf.getUint16(off + 2);
      if (marker === 0xFFE1 && buf.getUint32(off + 4) === 0x45786966) {
        const tiff = off + 10;
        const le = buf.getUint16(tiff) === 0x4949;
        const u16 = o => buf.getUint16(o, le);
        const u32 = o => buf.getUint32(o, le);
        const find = (ifd, tag) => { const n = u16(ifd); for (let i = 0; i < n; i++) { const e = ifd + 2 + i * 12; if (u16(e) === tag) return e; } return 0; };
        const str = e => { const n = Math.min(u32(e + 4), 25); const o = tiff + u32(e + 8); let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(buf.getUint8(o + i)); return s.replace(/\0/g, '').trim(); };
        const ifd0 = tiff + u32(tiff + 4);
        const ptr = find(ifd0, 0x8769);
        if (ptr) { const d = find(tiff + u32(ptr + 8), 0x9003); if (d) return str(d); }
        const d0 = find(ifd0, 0x0132);
        return d0 ? str(d0) : '';
      }
      if ((marker & 0xFF00) !== 0xFF00 || marker === 0xFFDA) break;
      off += 2 + len;
    }
    return '';
  } catch { return ''; }
}

async function checkFile(input, label) {
  let file = input.files[0];
  input.value = '';
  if (!file) return;
  try { file = await readNow(file); } catch (e) { log('בדיקת פורמט · ' + label); item('#fmtRes', false, 'קריאת הקובץ', 'נכשלה', e.message); return; }
  $('#fmtRes').innerHTML = '';
  log('');
  log('בדיקת פורמט · ' + label);
  item('#fmtRes', null, 'שם הקובץ', file.name || '—');
  const mime = mimeOf(file);
  item('#fmtRes', null, 'סוג', mime, label === 'JPEG' && !/jpeg/.test(mime) ? 'ביקשנו JPEG וקיבלנו משהו אחר' : '');
  item('#fmtRes', null, 'גודל', mb(file.size) + ' (' + file.size.toLocaleString() + ' בתים)');
  const th = await thumbOf(file, 64);
  if (th) {
    const mp = (th.w * th.h / 1e6).toFixed(1);
    item('#fmtRes', th.w * th.h >= 2e6, 'מידות', th.w + '×' + th.h, mp + ' מגה-פיקסל' + (th.w * th.h < 2e6 ? ' · קטן מדי להדפסה טובה' : ''));
  } else {
    item('#fmtRes', 'warn', 'מידות', 'לא ידוע', 'הדפדפן הזה לא מציג את הפורמט הזה');
  }
  const d = await exifDate(file);
  if (d === null) item('#fmtRes', null, 'תאריך צילום', 'לא נבדק', 'נבדק רק בקובצי JPEG');
  else item('#fmtRes', d ? true : 'warn', 'תאריך צילום בקובץ', d || 'אין', d ? '' : 'המידע הנלווה של התמונה לא הגיע');
  try {
    await testGuest();
    const r = await upload(file, 'test');
    item('#fmtRes', r.size === file.size, 'הגיע ל-Drive', r.size === file.size ? 'שלם' : 'גודל שונה!',
      mb(r.size) + ' · ' + (r.ms / 1000).toFixed(1) + 's · ' + speed(file.size, r.ms) + ' · ' + (r.mode === 'direct' ? 'ישירות' : r.mode === 'proxy' ? 'דרך הסקריפט' : r.mode));
  } catch (e) { item('#fmtRes', false, 'הגיע ל-Drive', 'לא', e.message + (e.step ? ' · נעצר ב: ' + (STEP_WORDS[e.step] || e.step) : '')); }
}

// ---- load test --------------------------------------------------------------------------

$('#runLoad').addEventListener('click', async () => {
  const btn = $('#runLoad');
  btn.disabled = true;
  $('#loadRes').innerHTML = '';
  const n = Number($('#nReq').value);
  const u = Number($('#nUp').value);
  log('');
  log('בדיקת עומס · ' + n + ' בקשות, ' + u + ' העלאות');
  for (const action of ['ping', 'songs']) {
    const t0 = performance.now();
    const res = await Promise.all(Array.from({ length: n }, async () => {
      const t = performance.now();
      try { await api(action, {}, { retries: 0, timeout: 40000 }); return { ok: true, ms: ms(t) }; } catch (e) { return { ok: false, ms: ms(t), err: e.code }; }
    }));
    const good = res.filter(r => r.ok);
    const errs = [...new Set(res.filter(r => !r.ok).map(r => r.err))].join(', ');
    item('#loadRes', good.length === n ? true : good.length >= n * 0.9 ? 'warn' : false, n + ' × ' + (action === 'ping' ? 'בדיקת חיבור' : 'רשימת שירים'),
      good.length + '/' + n, 'חציון ' + median(good.map(r => r.ms)) + 'ms, הכי איטי ' + Math.max(0, ...good.map(r => r.ms)) + 'ms, הכול ' + ms(t0) + 'ms' + (errs ? ' · שגיאות: ' + errs : ''));
  }
  if (u) {
    try {
      await testGuest();
      const t0 = performance.now();
      const res = await Promise.all(Array.from({ length: u }, (_, i) =>
        upload(randomFile(1048576, 'עומס-' + (i + 1) + '.jpg'), 'test').then(r => ({ ok: r.size === 1048576, ms: r.ms, mode: r.mode }), e => ({ ok: false, err: e.message + (e.step ? ' · נעצר ב: ' + (STEP_WORDS[e.step] || e.step) : '') }))));
      const good = res.filter(r => r.ok);
      const total = ms(t0);
      item('#loadRes', good.length === u ? true : false, u + ' העלאות של 1MB במקביל', good.length + '/' + u,
        'הכול ' + (total / 1000).toFixed(1) + 's · ' + speed(u * 1048576, total) + ' · ' + [...new Set(good.map(r => r.mode))].join('/') +
        (good.length < u ? ' · ' + [...new Set(res.filter(r => !r.ok).map(r => r.err))].join(', ') : ''));
    } catch (e) { item('#loadRes', false, 'העלאות במקביל', '', e.message); }
  }
  btn.disabled = false;
});

// ---- stats ------------------------------------------------------------------------------

async function loadStats() {
  if (!key) return;
  try {
    const s = await api('stats', { key }, { retries: 0 });
    $('#statsRes').innerHTML = '';
    [['אורחים', s.guests], ['שירים', s.songs], ['קולות', s.votes], ['מגנטים', s.magnets], ['תמונות', s.photos], ['שגיאות בשרת', s.errors]]
      .forEach(([t, v]) => item('#statsRes', t === 'שגיאות בשרת' ? (v ? 'warn' : true) : null, t, String(v)));
  } catch (e) { $('#statsRes').innerHTML = ''; item('#statsRes', false, 'הקישור', '', e.message); }
}
loadStats();

$('#copy').addEventListener('click', async () => {
  const t = $('#report');
  try { await navigator.clipboard.writeText(t.value); toast('הועתק', 'ok'); }
  catch { t.focus(); t.select(); toast('סמנו והעתיקו ידנית'); }
});

if (!DEMO && !CONFIG.API) log('חסרה כתובת השרת ב-config.js');
