import {
  CONFIG, $, esc, api, guest, store, creds, forgetGuest, upload, thumbOf, toast, every, itunes, normText, demoBar,
  ringHtml, setRing, sleep, DEMO, readNow, toJpeg, backClosesPopups, filePicker,
} from './core.js?v=b8c3a7f7';
import { mountVideo, setVideoKey } from './player.js?v=b8c3a7f7';
import { initBook, enterBook, videoInfo } from './book.js?v=b8c3a7f7';

const HEART = '<svg aria-hidden="true"><use href="#i-heart"/></svg>';
const TITLES = { photos: 'תמונות לאלבום', magnet: 'מגנט למזכרת', songs: 'בקשת שיר', book: 'ספר הברכות' };
const VIEWS = ['home', 'photos', 'magnet', 'songs', 'book'];
let stopPoll = null;

demoBar('<a href="dj.html#demo">מסך ה-DJ</a> · <a href="photo.html#demo">מסך הצלם</a> · <a href="test.html#demo">בדיקות</a> ·');

// ---- navigation ---------------------------------------------------------------

// after the wedding: a thank-you card, and the magnets and song requests are gone (the photographer and the DJ went home)
const AFTER = !!CONFIG.AFTER && Date.now() >= Date.parse(CONFIG.AFTER);
if (AFTER) {
  document.body.classList.add('after');
  $('#welcomeAfter').classList.remove('hidden');
  $('#welcomeBefore').classList.add('hidden');
}
function show() {
  let view = location.hash.replace('#', '');
  if (!VIEWS.includes(view) || (AFTER && (view === 'magnet' || view === 'songs'))) view = 'home';
  VIEWS.forEach(v => $('#v-' + v).classList.toggle('hidden', v !== view));
  document.body.dataset.view = view;
  $('#topTitle').textContent = TITLES[view] || '';
  document.querySelectorAll('[data-nav]').forEach(a => { if (a.dataset.nav === view) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (stopPoll) { stopPoll(); stopPoll = null; }
  if (view === 'songs') { lastTouch = Date.now(); stopPoll = every(SONG_POLL_MS, songTick); }
  if (view === 'magnet') { stopPoll = every(20000, loadMagnets); store.set('readyAck', Date.now()); $('#magBadge').classList.add('hidden'); }
  if (view === 'photos') { renderMine(); stopPoll = every(30000, loadGallery); }
  if (view === 'book') stopPoll = enterBook();
  if (view === 'home') { renderWho(); stopPoll = every(45000, homeStatus); }
  // keep the navigation bar where it is: if the header was scrolled away, the new tool starts right under the bar
  const bar = $('.navbar');
  const barTop = bar.offsetTop;
  if (scrollY > barTop) window.scrollTo(0, barTop);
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

document.querySelectorAll('#giftNav, .wegift').forEach(gift => {
  if (/^https:\/\//.test(CONFIG.PAY_URL)) gift.href = CONFIG.PAY_URL;
  else { gift.removeAttribute('href'); gift.classList.add('soon'); }
});

function renderWho() {
  const g = guest();
  // once a guest is known there is nothing to show here (no "not you?": a guest has no reason to switch)
  $('#who').innerHTML = '';
  // the personal greeting: the first word of the name from signing up, or none before signing up
  const first = g && g.name ? String(g.name).trim().split(/\s+/)[0] : '';
  $('#greet').innerHTML = (first ? '<bdi>' + esc(first) + '</bdi>, ' : '') + (AFTER ? 'איזה ערב עשינו ביחד! 🤍' : 'איזה כיף שאתם חלק מהסיפור שלנו! 🥂');
}

// ---- registration -------------------------------------------------------------

let regThen = null;
function openReg(then) {
  regThen = then || null;
  const g = guest();
  $('#regName').value = g ? g.name : '';
  if (CONFIG.NAME_ONLY) {
    $('#regPhone').classList.add('hidden'); $('#regPhone').required = false;
    $('#regTitle').textContent = 'איך קוראים לכם?';
  }
  $('#reg').classList.remove('hidden');
  // no automatic focus on the text box: the keyboard opens only when the guest taps it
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
  // name only: this phone gets its own internal id instead of a number. It starts with 999, which no real phone number
  // does, so it can never match (and rename) a guest who signed up with a real number. Kept on the phone, so the same
  // guest stays the same guest (their blessing, what they sent).
  let phone = $('#regPhone').value.trim();
  if (CONFIG.NAME_ONLY) {
    phone = store.get('deviceId', '');
    if (!/^999\d{12}$/.test(phone)) {
      const a = new Uint8Array(12); crypto.getRandomValues(a);
      phone = '999' + Array.from(a, x => x % 10).join('');
      store.set('deviceId', phone);
    }
  }
  if (name.length < 2) { toast('נא לכתוב שם', 'err'); return; }
  const btn = $('#regGo');
  btn.disabled = true;
  try {
    const r = await api('register', { name, phone });
    store.set('guest', { guestId: r.guestId, token: r.token, name: r.name });
    closeReg();
    toast('איזה כיף שאתם פה, ' + r.name + '! 🥂', 'ok');
    renderWho();
    if (regThen) { const f = regThen; regThen = null; f(); }
  } catch (err) {
    toast(err.message, 'err');
  } finally {
    btn.disabled = false;
  }
});

// a failed upload is written to the "שגיאות" sheet, so we can see what went wrong on a guest's phone
function reportErr(where, err, file) {
  try {
    api('clientError', { ...creds(), where, code: err && err.code || '', step: err && err.step || '', msg: String(err && err.message || err).slice(0, 300),
      size: file ? file.size : '', mime: file ? file.type : '', name: file ? String(file.name || '').slice(-40) : '', ua: navigator.userAgent.slice(0, 160) }, { retries: 0, timeout: 15000 }).catch(() => {});
  } catch { /* never let the report break the page */ }
}

function handleErr(err) {
  if (err.code === 'auth') { toast('צריך להירשם שוב', 'err'); openReg(); return; }
  toast(err.message || 'אופס, משהו השתבש. נסו שוב?', 'err');
}

// ---- photos for the couple ------------------------------------------------------

const queue = [];
let active = 0;
const PARALLEL = 2;
let seq = 0;

let openPhotos = () => {};
$('#pickPhotosBtn').addEventListener('click', () => {
  if (!needGuest(() => toast('עכשיו אפשר לבחור תמונות וסרטונים'))) return;
  openPhotos();
});
const isVideo = f => /^video\//.test(f.type || '') || /\.(mov|mp4|m4v|3gp|webm|mkv)$/i.test(f.name || '');
const videoFree = () => Date.now() >= Date.parse((CONFIG.VIDEO || {}).freeFrom || '2100-01-01');
// how long and how big a video may be: short during the evening, free from the day after
function videoLimitText() {
  const V = CONFIG.VIDEO;
  return videoFree() ? 'סרטונים עד ' + V.mbAfter + 'MB, בכל אורך.' : 'יצא לכם סרטון ארוך? משתיים בלילה אפשר להעלות אותו בכל אורך, גם בדרך הביתה.';
}
// before sending: share with everyone in the gallery, or only with Noam and Moriel (asked every time)
function askShare() {
  return new Promise(resolve => {
    const box = $('#shareAsk');
    const done = v => { box.classList.add('hidden'); box.removeEventListener('click', outside); resolve(v); };
    const outside = e => { if (e.target === box) done(null); };
    $('#shareYes').onclick = () => done(true);
    $('#shareNo').onclick = () => done(false);
    box.addEventListener('click', outside);
    box.classList.remove('hidden');
    $('#shareYes').focus();
  });
}
openPhotos = filePicker('pickPhotos', async picked => {
  if (!picked.length) return;
  const V = CONFIG.VIDEO;
  // Read every file into the phone's memory right away, before anything else (even before the share question).
  // On Android a picked file can stop being readable after a short while or after one failed read
  // (NotReadableError / InvalidStateError, seen at the wedding); a copy in memory always stays readable.
  const files = [];
  for (const f of picked) {
    const video = isVideo(f);
    try { files.push(await readNow(f, video ? (videoFree() ? V.mbAfter : V.mb) + 5 : 80, { image: !video })); } catch (err) {
      reportErr('couple-pick', err, f);
      toast((f.name ? f.name + ': ' : '') + (err.message || 'לא הצלחתי לקרוא את הקובץ'), 'err');
    }
  }
  if (!files.length) return;
  const share = await askShare();
  if (share === null) return; // closed without choosing: nothing is sent
  for (const file of files) {
    const it = { file, id: 'q' + (++seq), state: 'wait', p: 0, video: isVideo(file), share };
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
    // a connection cut in the middle (weak signal) is tried again by itself, twice, before the guest sees an error
    for (let attempt = 0; ; attempt++) {
      try { await upload(it.file, 'couple', { share: it.share, onProgress: p => { it.p = p; renderProgress(it); } }); break; } catch (err) {
        if (attempt >= 2 || !['upload_failed', 'net', 'timeout'].includes(err.code)) throw err;
        it.p = 0; renderProgress(it);
        await sleep(attempt ? 6000 : 2500);
      }
    }
    if (it.share) setTimeout(loadGallery, 1500);
    it.state = 'done';
    addMine(it.thumb && it.thumb.url, it.video);
  } catch (err) {
    it.state = 'err';
    it.err = err.message || 'לא נשלחה';
    reportErr('couple', err, it.file);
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
  el.textContent = left ? 'נשלחו ' + done + ' מתוך ' + queue.length + '. השאירו את הדף פתוח עד הסוף.' : 'תודה שאתם משתפים אותנו ברגעים שלכם ❤️';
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

let magWaiting = 0, magMax = 3; // from the last myStatus
function magFull() {
  const box = $('#magFull');
  $('#magFullTitle b').textContent = 'יש לכם כבר ' + magMax + ' תמונות בתור 🧲';
  const close = () => { box.classList.add('hidden'); box.onclick = null; };
  box.onclick = e => { if (e.target === box) close(); };
  $('#magFullOk').onclick = close;
  box.classList.remove('hidden');
  $('#magFullOk').focus();
}
// ---- "ספרו לנו": a bug or an idea, from the footer -------------------------------------------
let fbKind = 'bug';
function openFeedback() {
  const box = $('#fb');
  const g = guest();
  $('#fbName').classList.toggle('hidden', !!g);
  setFbKind(fbKind);
  box.classList.remove('hidden');
  // no automatic focus on the text box: the keyboard opens only when the guest taps it
}
function setFbKind(k) {
  fbKind = k;
  document.querySelectorAll('#fb [data-kind]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.kind === k)));
  $('#fbText').placeholder = k === 'idea' ? 'מה הרעיון? נשמח לשמוע' : 'מה קרה, ואיפה בדף?';
}
const closeFeedback = () => $('#fb').classList.add('hidden');
$('#fbOpen').addEventListener('click', openFeedback);
$('#fbCancel').addEventListener('click', closeFeedback);
$('#fb').addEventListener('click', e => {
  if (e.target.id === 'fb') closeFeedback();
  const k = e.target.closest('[data-kind]');
  if (k) setFbKind(k.dataset.kind);
});
$('#fbForm').addEventListener('submit', async e => {
  e.preventDefault();
  const text = $('#fbText').value.trim();
  if (!text) { toast('כתבו לנו כמה מילים', 'err'); return; }
  const go = $('#fbGo');
  go.disabled = true; go.textContent = 'שולחים…';
  try {
    await api('feedback', { ...creds(), kind: fbKind, text, name: $('#fbName').value.trim(),
      page: document.body.dataset.view || '', ua: navigator.userAgent.slice(0, 200) });
    $('#fbText').value = '';
    closeFeedback();
    toast(fbKind === 'idea' ? 'תודה על הרעיון! ❤️' : 'תודה שסיפרתם לנו! נבדוק את זה ❤️');
  } catch (err) {
    toast(err.message || 'לא הצלחנו לשלוח, נסו שוב בעוד רגע', 'err');
  } finally {
    go.disabled = false; go.textContent = 'שליחה';
  }
});

$('#pickMagBtn').addEventListener('click', () => {
  if (!needGuest(() => toast('עכשיו אפשר לבחור תמונה'))) return;
  if (magWaiting >= magMax) { magFull(); loadMagnets(); return; }
  openMag();
});
// Android: a picker for "image/jpeg" only opens the files app, whose photos can stop being readable after the
// first read. The general photo picker (like in "photos for the album", which works) does not have this.
// iPhone keeps "image/jpeg", so Safari turns HEIC into JPEG for printing.
if (/Android/i.test(navigator.userAgent)) $('#pickMag').accept = 'image/*';
let magPick = 0;
const openMag = filePicker('pickMag', async files => {
  const picked = files[0] || null;
  if (!picked) return;
  const my = ++magPick; // a newer pick wins (some phones send the same pick twice)
  // read the photo into memory right away, before anything else touches it
  let f;
  try { f = await toJpeg(await readNow(picked, 60, { image: true })); } catch (err) { if (my !== magPick) return; magFile = null; reportErr('magnet-pick', err, picked); handleErr(err); return; }
  if (my !== magPick) return;
  magFile = f;
  const pv = await thumbOf(magFile, 1000, 0.85);
  $('#magImg').onload = () => { if (pv) cropStart(pv); };
  crop = null;
  $('#magImg').src = pv ? pv.url : '';
  $('#magImg').alt = pv ? 'התמונה שנבחרה' : (magFile.name || 'התמונה שנבחרה');
  $('#magPreview').classList.remove('hidden');
  $('#magRing').classList.add('hidden');
  $('#pickMagBtn').classList.add('hidden');
  $('#magPreview').scrollIntoView({ behavior: 'smooth', block: 'center' });
});
$('#magCancel').addEventListener('click', resetMag);

// ---- the magnet frame (7.5×10 cm) ---------------------------------------------------------------
// The guest moves the photo (one finger / mouse) and zooms it (two fingers, the slider, the mouse wheel) inside a
// frame shaped like the magnet, upright or sideways. On sending, exactly what is inside the frame is cut from the
// full-size photo and sent as JPEG, so the photographer gets the magnet as the guest chose it.
let crop = null; // { iw, ih, full: [w, h] of the photo, z, tx, ty }
const stage = () => $('#magCrop');
function cropStart(pv) {
  const img = $('#magImg');
  crop = { iw: img.naturalWidth, ih: img.naturalHeight, full: [pv.w, pv.h], z: 1, tx: 0, ty: 0 };
  setWide(crop.iw > crop.ih);
}
function setWide(wide) {
  stage().classList.toggle('wide', wide);
  $('#magTurn').textContent = wide ? '⟲ לאורך' : '⟲ לרוחב';
  crop.z = 1; $('#magZoom').value = 1;
  requestAnimationFrame(() => cropLayout(true));
}
function cropScale() { const S = stage(); return Math.max(S.clientWidth / crop.iw, S.clientHeight / crop.ih) * crop.z; }
function cropLayout(center) {
  if (!crop) return;
  const S = stage(), SW = S.clientWidth, SH = S.clientHeight, s = cropScale();
  const dw = crop.iw * s, dh = crop.ih * s;
  if (center) { crop.tx = (SW - dw) / 2; crop.ty = (SH - dh) / 2; }
  crop.tx = Math.min(0, Math.max(SW - dw, crop.tx)); // the photo always covers the whole frame
  crop.ty = Math.min(0, Math.max(SH - dh, crop.ty));
  $('#magImg').style.transform = 'translate(' + crop.tx + 'px,' + crop.ty + 'px) scale(' + s + ')';
}
function zoomAt(z, cx, cy) { // keep the point (cx, cy) of the frame under the finger
  const s0 = cropScale();
  crop.z = Math.min(4, Math.max(1, z));
  const s1 = cropScale();
  crop.tx = cx - (cx - crop.tx) * s1 / s0; crop.ty = cy - (cy - crop.ty) * s1 / s0;
  $('#magZoom').value = crop.z;
  cropLayout(false);
}
{
  const pts = new Map();
  let last = null;
  const local = e => { const r = stage().getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const gesture = () => {
    const v = [...pts.values()];
    if (v.length === 1) return { x: v[0][0], y: v[0][1], d: 0 };
    return { x: (v[0][0] + v[1][0]) / 2, y: (v[0][1] + v[1][1]) / 2, d: Math.hypot(v[0][0] - v[1][0], v[0][1] - v[1][1]) };
  };
  stage().addEventListener('pointerdown', e => {
    if (!crop || magBusy) return;
    stage().setPointerCapture(e.pointerId); pts.set(e.pointerId, local(e)); last = gesture();
  });
  stage().addEventListener('pointermove', e => {
    if (!crop || !pts.has(e.pointerId)) return;
    pts.set(e.pointerId, local(e));
    const g = gesture();
    if (last && g.d && last.d) zoomAt(crop.z * g.d / last.d, g.x, g.y);
    if (last) { crop.tx += g.x - last.x; crop.ty += g.y - last.y; cropLayout(false); }
    last = g;
  });
  const up = e => { pts.delete(e.pointerId); last = pts.size ? gesture() : null; };
  stage().addEventListener('pointerup', up);
  stage().addEventListener('pointercancel', up);
  stage().addEventListener('wheel', e => {
    if (!crop) return;
    e.preventDefault();
    const [x, y] = local(e);
    zoomAt(crop.z * Math.exp(-e.deltaY / 400), x, y);
  }, { passive: false });
}
$('#magZoom').addEventListener('input', () => { if (crop) zoomAt(Number($('#magZoom').value), stage().clientWidth / 2, stage().clientHeight / 2); });
$('#magTurn').addEventListener('click', () => { if (crop && !magBusy) setWide(!stage().classList.contains('wide')); });
addEventListener('resize', () => { if (crop && !$('#magPreview').classList.contains('hidden')) cropLayout(true); });

// what is inside the frame, cut from the full-size photo (a JPEG at 95%, at most 4000 pixels on its long side)
async function cropOut(file) {
  if (!crop) return file;
  const S = stage(), s = cropScale();
  const bmp = await createImageBitmap(file);
  const R = bmp.width / crop.iw;
  let sx = -crop.tx / s * R, sy = -crop.ty / s * R, sw = S.clientWidth / s * R, sh = S.clientHeight / s * R;
  sx = Math.max(0, sx); sy = Math.max(0, sy); sw = Math.min(sw, bmp.width - sx); sh = Math.min(sh, bmp.height - sy);
  const k = Math.min(1, 4000 / Math.max(sw, sh));
  const c = document.createElement('canvas'); c.width = Math.round(sw * k); c.height = Math.round(sh * k);
  c.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
  bmp.close && bmp.close();
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.95));
  if (!blob) return file;
  return new File([blob], (file.name || 'magnet').replace(/\.[a-z0-9]+$/i, '') + '.jpg', { type: 'image/jpeg', lastModified: Date.now() });
}
function resetMag() {
  if (magBusy) return;
  magFile = null;
  crop = null;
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
    // exactly what is inside the frame; if cutting fails on this phone, the whole photo goes (the photographer can still cut it)
    let out = magFile;
    try { out = await cropOut(magFile); } catch (err) { reportErr('magnet-crop', err, magFile); }
    const th = await thumbOf(out, 320, 0.72);
    const r = await upload(out, 'magnet', { thumb: th && th.url, onProgress: p => setRing($('#magRing .ring'), p) });
    setRing($('#magRing .ring'), 1, 'done');
    await sleep(1300); // the green check, before the photo moves to the list
    const thumbs = store.get('magThumbs', {});
    if (th) thumbs[r.id] = th.url;
    store.set('magThumbs', thumbs);
    store.set('magActive', true);
    toast('התמונה אצל שאקו הצלם, עוד רגע היא מגנט!', 'ok');
    magBusy = false;
    resetMag();
    loadMagnets();
  } catch (err) {
    setRing($('#magRing .ring'), 0, 'err');
    reportErr('magnet', err, magFile);
    if (err.code === 'too_many_magnets') { magBusy = false; resetMag(); loadMagnets(); magFull(); return; }
    handleErr(err);
  } finally {
    magBusy = false;
    btn.disabled = false; btn.textContent = 'שליחה להדפסה';
    $('#magCancel').disabled = false;
  }
});

// "ביטול" asks once more ("לבטל?") before it removes the picture from the queue
$('#magList').addEventListener('click', async e => {
  const b = e.target.closest('[data-unmag]');
  if (!b || b.disabled) return;
  if (!b.classList.contains('sure')) {
    b.classList.add('sure'); b.textContent = 'לבטל?';
    setTimeout(() => { if (b.isConnected && !b.disabled) { b.classList.remove('sure'); b.textContent = 'ביטול'; } }, 4000);
    return;
  }
  b.disabled = true; b.textContent = 'מבטלים…';
  try {
    await api('unmagnet', { ...creds(), id: b.dataset.unmag });
    const th = store.get('magThumbs', {}); delete th[b.dataset.unmag]; store.set('magThumbs', th);
    toast('התמונה בוטלה ויצאה מהתור. אפשר לשלוח אחרת 🙂');
  } catch (err) {
    toast(err.message || 'לא הצלחנו לבטל, נסו שוב', 'err');
  }
  loadMagnets();
});

function magHtml(m, thumbs) {
  const img = thumbs[m.id] ? '<img class="thumb" alt="" src="' + thumbs[m.id] + '">' : '<span class="thumb"><svg><use href="#i-magnet"/></svg></span>';
  let text;
  let cancel = '';
  if (m.s === 'printed') text = '<b>מוכן! אפשר לאסוף בעמדת המגנטים</b><span class="chip ready">הודפס</span>';
  else if (m.prep) text = '<b>שאקו הצלם כבר מכין אותה</b><span class="chip pending">בהכנה</span>';
  else {
    text = '<b>בתור להדפסה</b><span class="chip pending">ממתין</span>'; // no place number: guests don't need it
    // a picture can be cancelled only until the photographer downloads it
    cancel = '<button type="button" class="unmag" data-unmag="' + esc(m.id) + '">ביטול</button>';
  }
  return '<li class="mag' + (m.s === 'printed' ? ' ready' : '') + '">' + img + '<div class="mid">' + text + '</div>' + cancel + '</li>';
}

async function loadMagnets() {
  if (!guest()) { $('#magList').innerHTML = '<li class="empty">עוד לא שלחת תמונה.</li>'; return; }
  let r;
  try { r = await api('myStatus', creds(), { retries: 0 }); } catch (err) { if (err.code === 'auth') handleErr(err); return; }
  const thumbs = store.get('magThumbs', {});
  magWaiting = r.magnets.filter(m => m.s === 'waiting').length;
  if (r.maxWaiting) magMax = r.maxWaiting;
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
  toast('המגנט שלכם מחכה לכם בעמדה! 🧲', 'ok');
  try { navigator.vibrate && navigator.vibrate([120, 80, 120]); } catch { /* */ }
  return true;
}

async function homeStatus() {
  if (!guest() || !store.get('magActive')) return;
  const r = await api('myStatus', creds(), { retries: 0 });
  if (notifyReady(r.magnets)) $('#magBadge').classList.remove('hidden');
  store.set('magActive', r.magnets.some(m => m.s === 'waiting'));
}

// ---- the gallery of everyone: photos and videos guests chose to share ----------------
let gal = [];
let galAt = -1;
const galImg = (id, w) => (store.get('galDemo', {})[id]) || 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(id) + '&sz=w' + w;
async function loadGallery() {
  try {
    const r = await api('gallery', {}, { retries: 1 });
    setVideoKey(r.vk);
    const same = r.items.length === gal.length && r.items.every((x, i) => x.id === gal[i].id);
    gal = r.items;
    if (!same || !$('#galGrid button')) renderGallery();
  } catch { if (!gal.length) $('#galGrid').innerHTML = '<p class="empty">לא הצלחנו לטעון את הגלריה. ננסה שוב עוד רגע.</p>'; }
}
function renderGallery() {
  $('#galGrid').innerHTML = gal.length ? gal.map((x, i) => '<button type="button" data-gal="' + i + '" aria-label="' + (x.v ? 'סרטון' : 'תמונה') + ' ' + (i + 1) + '">' +
    '<img alt="" loading="lazy" src="' + galImg(x.f, 400) + '" onerror="this.outerHTML=\'<span class=ph><svg><use href=#i-camera /></svg></span>\'">' +
    (x.v ? '<span class="vbadge">▶</span>' : '') + '</button>').join('') : '<p class="empty">עוד אין כאן תמונות. תהיו הראשונים לשתף!</p>';
}
function showGal(i) {
  if (!gal.length) return;
  galAt = (i + gal.length) % gal.length;
  const x = gal[galAt];
  if (x.v && !DEMO) mountVideo($('#galBody'), { id: x.f, poster: galImg(x.f, 800), label: 'סרטון מהגלריה' });
  else $('#galBody').innerHTML = '<img alt="" src="' + galImg(x.f, 1600) + '">';
  $('#galCount').textContent = (galAt + 1) + ' / ' + gal.length;
  $('#galView').classList.remove('hidden');
}
function closeGal() { $('#galView').classList.add('hidden'); $('#galBody').innerHTML = ''; galAt = -1; }
$('#galGrid').addEventListener('click', e => { const b = e.target.closest('[data-gal]'); if (b) showGal(Number(b.dataset.gal)); });
$('#galClose').addEventListener('click', closeGal);
$('#galNext').addEventListener('click', () => showGal(galAt + 1));
$('#galPrev').addEventListener('click', () => showGal(galAt - 1));
$('#galView').addEventListener('click', e => { if (e.target === $('#galView') || e.target === $('#galBody')) closeGal(); });
document.addEventListener('keydown', e => {
  if (galAt < 0) return;
  if (e.key === 'Escape') closeGal();
  if (e.key === 'ArrowLeft') showGal(galAt + 1);
  if (e.key === 'ArrowRight') showGal(galAt - 1);
});
// swipe in the viewer: to the left for the next one (a Hebrew page turns the other way, but photos follow the arrows)
let gx = null;
$('#galView').addEventListener('touchstart', e => { gx = e.target.closest('.vp-ui') ? null : e.touches[0].clientX; }, { passive: true });
$('#galView').addEventListener('touchend', e => {
  if (gx === null) return;
  const dx = e.changedTouches[0].clientX - gx; gx = null;
  if (Math.abs(dx) > 50) showGal(galAt + (dx < 0 ? 1 : -1));
}, { passive: true });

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
let songsOpen = true;
let maxOpen = 3;

async function loadSongs() {
  try {
    const r = await api('songs', {}, { retries: 0 });
    songs = r.songs; songsOpen = r.open; maxOpen = r.max || 3;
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
  const art = s.art ? '<img class="thumb" alt="" loading="lazy" src="' + esc(s.art) + '">' : '<span class="thumb"><svg><use href="#i-note"/></svg></span>';
  const em = s.s === 'approved' ? '<em class="ok">אושר ✓</em>' : s.s === 'played' ? '<em class="pl">נוגן ♪</em>' : s.s === 'rejected' ? '<em class="no">לא הפעם</em>' : '<em class="me">אצל DJ שוהם</em>';
  // your own request: tapping the row opens a remove button on the right (only while the DJ has not decided)
  const ownAttrs = own ? ' data-own="' + esc(s.id) + '" tabindex="0" role="button" aria-expanded="' + (openSong === s.id) + '" aria-label="' + esc(s.t) + ': השיר שביקשתם' + (s.s === 'pending' ? '. לחיצה פותחת הסרה' : '') + '"' : '';
  const rm = own && s.s === 'pending' ? '<button type="button" class="rmsong" data-unsong="' + esc(s.id) + '" tabindex="' + (openSong === s.id ? 0 : -1) + '">הסרת<br>הבקשה</button>' : '';
  return '<li class="song st-' + s.s + (own ? ' mine' : '') + (own && openSong === s.id ? ' open' : '') + '" data-sid="' + esc(s.id) + '"' + ownAttrs + '>' + rm + art +
    '<div class="meta"><b dir="auto">' + esc(s.t) + '</b>' + (s.a ? '<i class="dot">·</i><span dir="auto">' + esc(s.a) + '</span>' : '') + em + '</div></li>';
}

// "DJ שוהם שמה את 'X' של Y בשביל Z"
function playedHtml(s) {
  const song = '<b dir="auto">\'' + esc(s.t) + '\'</b>' + (s.a ? ' של <span dir="auto">' + esc(s.a) + '</span>' : '');
  const when = s.d ? new Date(s.d).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }) : '';
  return '<li data-sid="' + esc(s.id) + '">🎶 DJ שוהם שמה את ' + song + ' בשביל <b dir="auto">' + esc(s.n || 'אורח') + '</b>' + (when ? '<small>' + when + '</small>' : '') + '</li>';
}

function renderSongs() {
  const me = meId();
  // my requests: waiting first, then the rest, newest first
  const rank = { pending: 0, approved: 1, played: 2, rejected: 3 };
  const mine = me ? songs.filter(x => x.g === me).sort((a, b) => rank[a.s] - rank[b.s] || (a.at < b.at ? 1 : -1)) : [];
  $('#songList').innerHTML = mine.length ? mine.map(x => songHtml(x, me)).join('') : '<li class="empty">עוד לא ביקשתם שיר.</li>';
  mine.forEach(x => {
    const li = $('#songList').querySelector('[data-sid="' + CSS.escape(x.id) + '"]');
    if (li && shownIds && !shownIds.has(x.id)) li.classList.add('arrive');
  });
  shownIds = new Set(mine.map(x => x.id));
  // what was already played, for everyone, with the name of who asked
  const played = songs.filter(x => x.s === 'played').sort((a, b) => ((a.d || a.at) < (b.d || b.at) ? 1 : -1));
  const before = new Set([...document.querySelectorAll('#playedList [data-sid]')].map(li => li.dataset.sid));
  $('#playedList').innerHTML = played.length ? played.map(playedHtml).join('') : '<li class="empty">עוד שום שיר לא נוגן. הרחבה מחכה לכם!</li>';
  if (before.size) played.forEach(x => { if (!before.has(x.id)) { const li = $('#playedList').querySelector('[data-sid="' + CSS.escape(x.id) + '"]'); if (li) li.classList.add('arrive'); } });
  $('#songsClosed').classList.toggle('hidden', songsOpen);
  $('#songLeft').textContent = '';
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
    if (sg && sg.s !== 'pending') { toast(sg.s === 'approved' ? 'DJ שוהם כבר אישרה את השיר, אז הוא נשאר 😉' : 'DJ שוהם כבר החליטה על השיר הזה'); return; }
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
    toast('הבקשה הוסרה. איזה שיר במקומה?', 'ok');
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
  if (!songsOpen) { toast('DJ שוהם סגרה את הבקשות לעכשיו', 'err'); return; }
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
    if (out.existed) toast(out.own ? 'כבר ביקשתם את השיר הזה 😉' : out.status === 'rejected' ? 'DJ שוהם החליטה לא לנגן את השיר הזה הערב. תנו שיר אחר?' : 'מישהו כבר ביקש את השיר הזה לפניכם, הוא אצל DJ שוהם 🎶', 'ok');
    else toast('השיר אצל DJ שוהם! 🎶', 'ok');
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
backClosesPopups();
// after Noam resets the system, this phone forgets the old guest and what it sent
async function checkReset() {
  try {
    const r = await api('ping', {}, { retries: 0, timeout: 15000 });
    const gen = String(r.gen ?? '');
    const had = store.get('gen');
    store.set('gen', gen);
    // a phone from before the first reset has no gen yet: its old data is from before the reset too
    if (had === gen || (had == null && !store.get('guest') && !store.get('mine', []).length)) return;
    ['guest', 'mine', 'magThumbs', 'readySeen', 'readyAck', 'magActive', 'blessDraft', 'bookMedia'].forEach(k => store.del(k));
    location.reload();
  } catch { /* offline: check next time */ }
}
initBook({ needGuest, handleErr });
show();
if (!DEMO) checkReset();
