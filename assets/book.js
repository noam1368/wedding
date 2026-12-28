// The blessing book on the guest page: everyone reads everyone's blessings, page by page,
// and writes theirs in a free place. Two places on each page. Photos and videos are kept in Drive.
import { mountVideo, setVideoKey } from './player.js?v=b8c3a7f7';
import { PageFlip } from './vendor/page-flip.module.js?v=b8c3a7f7';
import { $, esc, api, guest, store, creds, upload, thumbOf, toast, every, time, DEMO, mb, ringHtml, setRing, sleep, readNow, filePicker } from './core.js?v=b8c3a7f7';

const PER_PAGE = 2;
// the shape of the book: wide (landscape, the two places side by side) or tall (portrait, one above the other)
const WIDE = false;
const MIN_PAGES = 8;
// a long blessing gets a whole page (both places of a page); the server uses the same rule
const LONG_CHARS = 260;
const LONG_WITH_MEDIA = 90;
const isLong = (t, m) => (t || '').length > LONG_CHARS || (!!m && (t || '').length > LONG_WITH_MEDIA);
const MAX_VIDEO_SEC = 60;
const MAX_VIDEO_MB = 200;
const MAX_IMAGE_MB = 40;
const FONT_NAMES = ['frank', 'bellefair', 'assistant', 'playpen'];
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

let data = { items: [], max: 1000, mine: 3 };
let bySlot = new Map();
let cur = 0;          // the open page: 0 is the cover
let turning = false;
let flip = null;        // the page-flip book
let flipCount = 0;     // pages it was built with
let afterFlip = null;  // what to do when the current turn ends
let lastFlipAt = 0;
let loaded = false;
let hooks = {};       // needGuest, handleErr from the guest page
const pending = { slot: 0, file: null, fileId: '', kind: '', local: '', url: '' };
let sending = false;

const stage = () => $('#bookStage');
const meId = () => (guest() || {}).guestId || '';
const fontOk = f => (FONT_NAMES.includes(f) ? f : 'frank');
const driveImg = (id, w) => 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(id) + '&sz=w' + w;
const driveImg2 = (id, w) => 'https://lh3.googleusercontent.com/d/' + encodeURIComponent(id) + '=w' + w;
const mediaCache = () => store.get('bookMedia', {});

function cacheMedia(id, url) {
  if (!id || !url) return;
  const m = mediaCache();
  m[id] = url;
  let keys = Object.keys(m);
  while (keys.length > 12) { delete m[keys.shift()]; }
  while (!store.set('bookMedia', m) && keys.length) { delete m[keys.shift()]; }
}

function setData(r) {
  data = { items: r.items || [], max: r.max || 1000, mine: r.mine || 3 };
  bySlot = new Map();
  data.items.slice().sort((a, b) => (a.at < b.at ? -1 : 1)).forEach(it => { if (!bySlot.has(it.s)) bySlot.set(it.s, it); });
  // a long blessing at the top of a page takes the page's second place too
  data.items.forEach(it => {
    if (bySlot.get(it.s) === it && it.s % 2 === 0 && isLong(it.t, it.m) && !bySlot.has(it.s + 1)) bySlot.set(it.s + 1, { cont: it });
  });
}
const isFullPage = a => { const n = bySlot.get(a + 1); return !!(n && n.cont); };

function contentPages() {
  let last = -1;
  bySlot.forEach((_, s) => { if (s > last) last = s; });
  return Math.max(MIN_PAGES, Math.floor(last / PER_PAGE) + 2);
}
const totalPages = () => 2 + contentPages(); // cover, pages, back cover
const pageOfSlot = s => Math.floor(s / PER_PAGE) + 1;
function firstFree(from = 0) { let s = from; while (bySlot.has(s)) s++; return s; }
const mine = () => data.items.filter(it => it.g && it.g === meId()).sort((a, b) => a.s - b.s);

// ---- drawing the pages ---------------------------------------------------------

// the text of a blessing, line by line: each line has its own font ("frank,frank,playpen"; one name = all lines)
function linesOf(t, f) {
  const fs = String(f || '').split(',');
  return String(t || '').split('\n').map((x, i) => ({ t: x, f: fontOk(fs[Math.min(i, fs.length - 1)]) }));
}
function textHtml(it, cls) {
  return '<p class="' + cls + '" dir="auto">' + linesOf(it.t, it.f).map(l => '<span class="ln f-' + l.f + '">' + (l.t ? esc(l.t) : '&nbsp;') + '</span>').join('') + '</p>';
}
// a photo stuck in the book like a polaroid: its side, angle and height change from blessing to blessing
function hashOf(s) { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }
function polaHtml(it, w, alone, forceSide) {
  const h = hashOf(it.id || it.m);
  const side = forceSide || (h % 2 ? 'L' : 'R');
  const deg = ((h >>> 3) % 9) - 4 || (h % 2 ? 3 : -3); // -4..4, never straight
  const drop = alone ? 0 : (h >>> 7) % 3 * 10;          // 0, 10 or 20px lower
  const local = mediaCache()[it.m];
  const src = local || driveImg(it.m, w);
  return '<span class="pola ' + side + (alone ? ' alone' : '') + '" style="--r:' + deg + 'deg;--drop:' + drop + 'px">' +
    '<img class="dimg" data-id="' + esc(it.m) + '" data-w="' + w + '" src="' + esc(src) + '" alt="' + (it.mt === 'video' ? 'סרטון' : 'תמונה') + ' מהברכה של ' + esc(it.n) + '" loading="lazy" referrerpolicy="no-referrer">' +
    (it.mt === 'video' ? '<span class="play" aria-hidden="true"><svg><use href="#i-play"/></svg></span>' : '') + '</span>';
}

function mediaHtml(it, w, cls = '') {
  const local = mediaCache()[it.m];
  const src = local || driveImg(it.m, w);
  const img = '<img class="dimg" data-id="' + esc(it.m) + '" data-w="' + w + '" src="' + esc(src) + '" alt="' +
    (it.mt === 'video' ? 'סרטון' : 'תמונה') + ' מהברכה של ' + esc(it.n) + '" loading="lazy" referrerpolicy="no-referrer">';
  return '<div class="media ' + cls + '">' + img + (it.mt === 'video' ? '<span class="play" aria-hidden="true"><svg><use href="#i-play"/></svg></span>' : '') + '</div>';
}

// on a page with two photos, the second polaroid sits on the other side from the first
function sideFor(s) {
  if (s % 2 === 0) return '';
  const first = bySlot.get(s - 1);
  if (!first || first.cont || !first.m || !first.t) return '';
  return hashOf(first.id || first.m) % 2 ? 'R' : 'L';
}

function slotHtml(s, full) {
  const it = bySlot.get(s);
  if (it && it.cont) return '';
  const p = pageOfSlot(s);
  if (!it) {
    return '<div role="button" tabindex="0" class="slot empty" data-s="' + s + '" data-write="' + s + '" aria-label="מקום פנוי בעמוד ' + p + '. כתבו כאן ברכה">' +
      '<span class="plus" aria-hidden="true">+</span><b>מקום פנוי</b><small>כתבו כאן ברכה</small></div>';
  }
  const own = it.g && it.g === meId();
  return '<div role="button" tabindex="0" class="slot filled' + (full ? ' full' : '') + '" data-s="' + s + '" data-open="' + esc(it.id) + '" aria-label="ברכה מאת ' + esc(it.n) + ', לקריאה">' +
    (own ? '<span class="mine">שלך</span>' : '') +
    (it.t ? '<div class="txt' + (full && it.m ? ' fullpola' : '') + '">' + (it.m && !full ? polaHtml(it, 500, false, sideFor(s)) : '') + textHtml(it, 'lines') + (it.m && full ? polaHtml(it, 600, false, 'L') : '') + '</div>' : (it.m ? '<div class="txt only">' + polaHtml(it, 700, true) + '</div>' : '')) +
    '<span class="sig">— ' + esc(it.n) + '</span></div>';
}

const GOLD_NAMES = '<p class="foil names">נועם ומוריאל</p>';
function coverHtml() {
  return '<img class="art tr" src="assets/art/branch-corner.webp" alt="" aria-hidden="true">' +
    '<p class="kicker">ספר הברכות של</p>' + GOLD_NAMES +
    '<p class="foil date" dir="ltr">27 · 12 · 2026</p>' +
    '<span class="foil rule" aria-hidden="true">❦</span>' +
    '<p class="lead">דפדפו, תתרגשו, ותשאירו לנו כמה מילים מהלב.</p>' +
    '<button type="button" id="bookFree" class="btn goldbtn coverwrite">כתבו לנו ברכה</button>';
}
function backHtml() {
  return '<img class="art tr" src="assets/art/branch-corner.webp" alt="" aria-hidden="true">' +
    '<span class="foil heart" aria-hidden="true">♥</span>' + GOLD_NAMES + '<p class="foil date" dir="ltr">27.12.26</p>';
}

// what a page shows (its inside is drawn un-mirrored, see .rtlbook in book.css)
function pageInner(i, total) {
  if (i === 0) return coverHtml();
  if (i === total - 1) return backHtml();
  const a = (i - 1) * PER_PAGE;
  const arrow = '<button type="button" class="pgnext" data-next aria-label="לעמוד הבא"><svg viewBox="0 0 14 36" aria-hidden="true"><path d="M11 3L3 18l8 15"/></svg></button>';
  const slots = isFullPage(a) ? '<div class="slots one">' + slotHtml(a, true) + arrow + '</div>' : '<div class="slots">' + slotHtml(a) + slotHtml(a + 1) + arrow + '</div>';
  return slots + '<span class="pno">' + i + '</span>';
}
function pageClass(i, total) { return i === 0 ? 'page leather cover' : i === total - 1 ? 'page leather back' : 'page paper'; }
function makePage(i, total) {
  const el = document.createElement('div');
  el.className = pageClass(i, total);
  el.dataset.page = i;
  el.dataset.density = (i === 0 || i === total - 1) ? 'hard' : 'soft';
  // only the pages near the open one are drawn; the others are filled when the book gets near them (fillAround).
  // A book of 240 pages with 100 pictures was very slow to open on an older phone.
  const near = Math.abs(i - cur) <= NEAR;
  el.innerHTML = '<div class="pin">' + (near ? pageInner(i, total) : '') + '</div>';
  if (near) el.dataset.filled = '1';
  return el;
}
const NEAR = 4;
function fillAround(c) {
  const total = totalPages();
  $('#bookFlip').querySelectorAll('.page').forEach(el => {
    const i = Number(el.dataset.page);
    if (Math.abs(i - c) <= NEAR && !el.dataset.filled) { el.querySelector('.pin').innerHTML = pageInner(i, total); el.dataset.filled = '1'; }
  });
}

function updateNav() {
  const total = totalPages();
  $('#bookPrev').disabled = cur <= 0;
  $('#bookNext').disabled = cur >= total - 1;
  $('#bookPos').textContent = cur === 0 ? 'כריכה' : cur === total - 1 ? 'סוף הספר' : 'עמוד ' + cur + ' מתוך ' + (total - 2);
  $('#bookCount').textContent = ''; // how many blessings there are is not shown
  $('#bookMine').classList.toggle('hidden', !mine().length);
  $('#bookMine').textContent = mine().length > 1 ? 'הברכות שלי' : 'הברכה שלי';
}

function buildFlip(total) {
  const host = $('#bookFlip');
  stage().classList.toggle('wide', WIDE);
  if (flip) { try { flip.destroy(); } catch {} flip = null; }
  host.replaceChildren();
  const box = document.createElement('div');
  host.appendChild(box);
  const pages = [];
  for (let i = 0; i < total; i++) { const el = makePage(i, total); box.appendChild(el); pages.push(el); }
  flip = new PageFlip(box, {
    ...(WIDE ? { width: 600, height: 420, minWidth: 260, maxWidth: 720, minHeight: 180, maxHeight: 520 } : { width: 420, height: 600, minWidth: 230, maxWidth: 560, minHeight: 330, maxHeight: 800 }),
    size: 'stretch',
    usePortrait: true, showCover: true, drawShadow: true, maxShadowOpacity: .55, flippingTime: 850,
    mobileScrollSupport: true, clickEventForward: true, disableFlipByClick: true, swipeDistance: 25,
    showPageCorners: !matchMedia('(pointer: coarse)').matches, startPage: Math.min(cur, total - 1), autoSize: true,
  });
  flip.loadFromHTML(pages);
  flip.on('flip', e => {
    cur = e.data; lastFlipAt = Date.now(); fillAround(cur); updateNav();
    const f = afterFlip; afterFlip = null; if (f) setTimeout(f, 30);
  });
  flip.on('changeState', e => { turning = e.data !== 'read'; });
  flipCount = total;
}

// draw the book again: rebuilt only when the number of pages changes, otherwise the pages are refreshed in place
function render() {
  const total = totalPages();
  cur = Math.min(cur, total - 1);
  if (!flip || flipCount !== total) buildFlip(total);
  else $('#bookFlip').querySelectorAll('.page').forEach(el => {
    const i = Number(el.dataset.page);
    if (Math.abs(i - cur) <= NEAR) { el.querySelector('.pin').innerHTML = pageInner(i, total); el.dataset.filled = '1'; }
    else if (el.dataset.filled) { el.querySelector('.pin').innerHTML = ''; delete el.dataset.filled; } // drawn again when near
  });
  updateNav();
}

function glow(s) {
  const el = stage().querySelector('[data-s="' + s + '"]');
  if (!el) return;
  el.classList.remove('glow');
  void el.offsetWidth;
  el.classList.add('glow');
  el.focus({ preventScroll: true });
}

// Hebrew book: the book is drawn mirrored, so the library's "next" turns the page over to the right
function turn(to, after) {
  const total = totalPages();
  to = Math.max(0, Math.min(total - 1, to));
  if (!flip) render();
  if (to === cur) { if (after) after(); return; }
  if (turning) return;
  // one page (the arrow, "הבא", "הקודם") always turns like a finger swipe, also on phones with fewer animations
  fillAround(to);
  if (Math.abs(to - cur) > 1) {
    // far pages: jump close, then turn one page so it still looks like a book
    const near = reduced() ? to : (to > cur ? to - 1 : to + 1);
    fillAround(near); flip.turnToPage(near); cur = near;
    if (reduced()) { updateNav(); if (after) after(); return; }
  }
  afterFlip = after || null;
  if (to > cur) flip.flipNext('bottom'); else flip.flipPrev('bottom');
}
const next = () => turn(cur + 1);
const prev = () => turn(cur - 1);

function goFree() {
  const s = firstFree();
  turn(pageOfSlot(s), () => glow(s));
}

let mineIdx = -1;
function goMine() {
  const list = mine();
  if (!list.length) return;
  mineIdx = (mineIdx + 1) % list.length;
  const s = list[mineIdx].s;
  turn(pageOfSlot(s), () => glow(s));
}

// ---- loading -------------------------------------------------------------------

async function loadBook() {
  let r;
  try { r = await api('book', {}, { retries: 0 }); } catch (err) {
    if (!loaded && !fromCache) toast(err.message, 'err');
    if (fromCache) $('#bookLoading').classList.add('hidden');
    return;
  }
  setVideoKey(r.vk);
  const before = JSON.stringify(data.items);
  setData(r);
  const first = !loaded && !fromCache;
  loaded = true;
  $('#bookLoading').classList.add('hidden');
  try { store.set('bookCache', r); } catch { /* a full phone: no copy, that's fine */ }
  if (first || JSON.stringify(data.items) !== before) {
    if (!turning && $('#bview').classList.contains('hidden')) render(); else updateNav();
  }
}

// ---- writing a blessing ----------------------------------------------------------

// The editor: every line is a <div data-f> in its own font. A font button changes the line(s) the guest is on,
// and a new line goes on in the font of the line before it (the browser copies the div).
let curFont = 'frank';
let lastRange = null;
const ed = () => $('#blessText');

function showFont(f) {
  document.querySelectorAll('input[name=bfont]').forEach(i => { i.checked = i.value === f; i.closest('.fontopt').classList.toggle('on', i.checked); });
}
function lineDiv(t, f) {
  const d = document.createElement('div');
  d.dataset.f = f; d.className = 'f-' + f;
  if (t) d.textContent = t; else d.appendChild(document.createElement('br'));
  return d;
}
function edLines() {
  const out = [];
  ed().childNodes.forEach(n => {
    if (n.nodeType === 3) { if (n.textContent) out.push({ t: n.textContent, f: curFont }); return; }
    if (n.nodeName === 'BR') { out.push({ t: '', f: curFont }); return; }
    if (n.nodeType !== 1) return;
    const f = fontOk(n.dataset.f);
    String(n.innerText || '').replace(/\n$/, '').split('\n').forEach(t => out.push({ t, f }));
  });
  while (out.length && !out[out.length - 1].t.trim()) out.pop();
  while (out.length && !out[0].t.trim()) out.shift();
  return out;
}
function edValue() {
  const ls = edLines();
  const text = ls.map(l => l.t.replace(/\s+$/, '')).join('\n');
  const fs = ls.map(l => l.f);
  const font = fs.length && fs.every(f => f === fs[0]) ? fs[0] : fs.join(',') || curFont;
  return { text, font };
}
function edSet(text, font) {
  const el = ed();
  el.innerHTML = '';
  const ls = text ? linesOf(text, font) : [];
  ls.forEach(l => el.appendChild(lineDiv(l.t, l.f)));
  curFont = ls.length ? ls[ls.length - 1].f : fontOk(font);
  showFont(curFont);
  el.classList.toggle('empty', !text);
}
// typing must always land inside a line div
function edEnsure() {
  const el = ed();
  if (!el.querySelector('div')) {
    const keep = el.textContent;
    el.innerHTML = '';
    const d = lineDiv(keep, curFont);
    el.appendChild(d);
    const r = document.createRange(); r.selectNodeContents(d); r.collapse(false);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  }
  [...el.childNodes].forEach(n => { if (n.nodeType === 1 && n.nodeName === 'DIV' && !n.dataset.f) { n.dataset.f = curFont; n.className = 'f-' + curFont; } });
}
function lineAtCaret() {
  const s = getSelection();
  if (!s.rangeCount) return null;
  let n = s.anchorNode;
  while (n && n.parentNode !== ed()) n = n.parentNode;
  return n && n.nodeType === 1 ? n : null;
}
function applyFont(f) {
  f = fontOk(f);
  curFont = f;
  const el = ed();
  const lines = [...el.children];
  let targets = lastRange ? lines.filter(d => lastRange.intersectsNode(d)) : [];
  if (!targets.length && !lastRange) targets = lines; // chose a font before writing: all of it
  targets.forEach(d => { d.dataset.f = f; d.className = 'f-' + f; });
  showFont(f);
  if (lastRange) { el.focus({ preventScroll: true }); const s = getSelection(); s.removeAllRanges(); s.addRange(lastRange); }
  saveDraft();
}
function currentFont() { return curFont; }

function saveDraft() { if (editId) return; const v = edValue(); store.set('blessDraft', { text: v.text, font: v.font, sig: $('#blessSig').value }); }

function countChars() {
  const t = edValue().text;
  ed().classList.toggle('empty', !ed().textContent.trim() && !ed().querySelector('div + div'));
  $('#blessCount').textContent = (isLong(t.trim(), pending.file) ? 'ברכה ארוכה: היא תקבל עמוד שלם בספר · ' : '') + t.length + '/' + data.max;
}
// a whole free page for a long blessing, from the page the guest chose onwards
function longSlot(slot) {
  let a = (pageOfSlot(slot) - 1) * PER_PAGE;
  while (bySlot.has(a) || bySlot.has(a + 1)) a += PER_PAGE;
  return a;
}

function clearMedia() {
  if (pending.url) URL.revokeObjectURL(pending.url);
  Object.assign(pending, { file: null, fileId: '', kind: '', local: '', url: '' });
  $('#blessMedia').classList.add('hidden');
  $('#blessMedia').innerHTML = '';
  $('#blessPick').classList.remove('hidden');
  countChars();
}

// editing a blessing of mine: the same window, filled with what I wrote
let editId = '';
function composeMode(edit) {
  $('#blessTitle').textContent = edit ? 'עריכת הברכה שלכם' : 'ברכה לנועם ומוריאל';
  $('#blessGo').textContent = edit ? 'שמירת השינויים' : 'הוספה לספר';
  // deleting a blessing is part of editing it: the button shows only in the edit window, and asks once more
  const d = $('#blessDel');
  d.classList.toggle('hidden', !edit);
  d.disabled = false; delete d.dataset.sure; d.classList.remove('danger'); d.textContent = 'מחיקת הברכה';
  d.dataset.del = edit ? editId : '';
}
function openEdit(id) {
  const it = data.items.find(x => x.id === id);
  if (!it || it.g !== meId()) return;
  $('#bview').classList.add('hidden');
  $('#bviewBody').innerHTML = '';
  editId = id;
  composeMode(true);
  clearMedia();
  pending.slot = it.s;
  lastRange = null;
  edSet(it.t || '', it.f || 'frank');
  $('#blessSig').value = it.n || '';
  if (it.m) {
    Object.assign(pending, { fileId: it.m, kind: it.mt || 'image', local: mediaCache()[it.m] || '' });
    const src = pending.local || driveImg(it.m, 700);
    $('#blessMedia').innerHTML = '<div class="mprev"><img src="' + esc(src) + '" alt="' + (it.mt === 'video' ? 'הסרטון' : 'התמונה') + ' שבברכה" referrerpolicy="no-referrer">' +
      (it.mt === 'video' ? '<span class="play" aria-hidden="true"><svg><use href="#i-play"/></svg></span>' : '') +
      '<button type="button" class="rm" data-rm="1" aria-label="הסרה">×</button></div>';
    $('#blessMedia').classList.remove('hidden');
    $('#blessPick').classList.add('hidden');
  }
  countChars();
  $('#blessBar').classList.add('hidden');
  $('#bless').classList.remove('hidden');
  // no automatic focus: the keyboard opens only when the guest taps the text
}

function openCompose(slot) {
  if (!hooks.needGuest(() => openCompose(slot))) return;
  editId = '';
  composeMode(false);
  if (mine().length >= data.mine) { toast('אפשר לכתוב עד ' + data.mine + ' ברכות מאותו טלפון', 'err'); return; }
  pending.slot = slot;
  const d = store.get('blessDraft', null) || {};
  lastRange = null;
  edSet(d.text || '', d.font || 'frank');
  $('#blessSig').value = d.sig || (guest() || {}).name || '';
  countChars();
  $('#blessBar').classList.add('hidden');
  $('#bless').classList.remove('hidden');
  // no automatic focus: the keyboard opens only when the guest taps the text
}

function closeCompose() {
  if (sending) return;
  if (editId) { editId = ''; clearMedia(); composeMode(false); $('#bless').classList.add('hidden'); return; }
  saveDraft();
  $('#bless').classList.add('hidden');
}

export function videoInfo(file) {
  return new Promise(resolve => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    let finished = false;
    const end = (out) => { if (finished) return; finished = true; resolve(Object.assign({ url }, out)); };
    v.preload = 'metadata'; v.muted = true; v.playsInline = true;
    v.onloadedmetadata = () => {
      const duration = v.duration;
      // a frame for the page, so the guest sees it at once (Drive takes a while to make one)
      v.onseeked = () => {
        try {
          const s = Math.min(1, 480 / Math.max(v.videoWidth, v.videoHeight));
          const c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(v.videoWidth * s)); c.height = Math.max(1, Math.round(v.videoHeight * s));
          c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
          end({ duration, poster: c.toDataURL('image/jpeg', 0.72) });
        } catch { end({ duration, poster: '' }); }
      };
      try { v.currentTime = Math.min(0.2, (duration || 1) / 2); } catch { end({ duration, poster: '' }); }
      setTimeout(() => end({ duration, poster: '' }), 2500);
    };
    v.onerror = () => end({ duration: NaN, poster: '' });
    setTimeout(() => end({ duration: NaN, poster: '' }), 6000);
    v.src = url;
  });
}

async function pickMedia(file) {
  if (!file) return;
  // read it into memory right away: on Android a picked photo can stop being readable later
  try { file = await readNow(file, 160); } catch (err) { hooks.handleErr(err); return; }
  const isVideo = /^video\//.test(file.type) || /\.(mov|mp4|m4v|webm|3gp)$/i.test(file.name || '');
  const maxMb = isVideo ? MAX_VIDEO_MB : MAX_IMAGE_MB;
  if (file.size > maxMb * 1048576) { toast('הקובץ גדול מדי (' + mb(file.size) + '). אפשר עד ' + maxMb + 'MB', 'err'); return; }
  clearMedia();
  if (isVideo) {
    const info = await videoInfo(file);
    if (info.duration > MAX_VIDEO_SEC + 1) {
      URL.revokeObjectURL(info.url);
      toast('הסרטון ארוך מדי (' + Math.round(info.duration) + ' שניות). אפשר עד ' + MAX_VIDEO_SEC + ' שניות', 'err');
      return;
    }
    Object.assign(pending, { file, kind: 'video', local: info.poster, url: info.url }); countChars();
    $('#blessMedia').innerHTML = '<div class="mprev"><video src="' + info.url + '" controls playsinline muted preload="metadata"></video>' +
      '<button type="button" class="rm" data-rm="1" aria-label="הסרת הסרטון">×</button></div>';
  } else {
    const [big, small] = await Promise.all([thumbOf(file, 1000, 0.85), thumbOf(file, 560, 0.74)]);
    Object.assign(pending, { file, kind: 'image', local: small ? small.url : '' }); countChars();
    $('#blessMedia').innerHTML = '<div class="mprev">' + (big ? '<img src="' + big.url + '" alt="התמונה שנבחרה">' : '<p class="empty">' + esc(file.name || 'תמונה') + '</p>') +
      '<button type="button" class="rm" data-rm="1" aria-label="הסרת התמונה">×</button></div>';
  }
  $('#blessMedia').classList.remove('hidden');
  $('#blessPick').classList.add('hidden');
}

async function send(e) {
  e.preventDefault();
  if (sending) return;
  const v = edValue();
  const text = v.text.trim();
  const font = v.font;
  if (text.length > data.max) { toast('הברכה ארוכה מדי (' + text.length + '/' + data.max + ')', 'err'); return; }
  const signature = $('#blessSig').value.trim() || (guest() || {}).name || '';
  if (!text && !pending.file && !pending.fileId) { toast('כתבו ברכה או צרפו תמונה', 'err'); return; }
  if (!hooks.needGuest()) return;
  sending = true;
  saveDraft();
  const btn = $('#blessGo');
  btn.disabled = true; $('#blessCancel').disabled = true;
  try {
    if (pending.file && !pending.fileId) {
      btn.textContent = 'שולח את ה' + (pending.kind === 'video' ? 'סרטון' : 'תמונה') + '…';
      $('#blessBar').innerHTML = ringHtml(0, 'up', 'big');
      $('#blessBar').classList.remove('hidden');
      const r = await upload(pending.file, 'blessing', { onProgress: p => setRing($('#blessBar .ring'), p) });
      setRing($('#blessBar .ring'), 1, 'done');
      await sleep(900);
      pending.fileId = r.fileId;
      cacheMedia(r.fileId, pending.local);
    }
    if (editId) {
      btn.textContent = 'שומר…';
      const out = await api('rebless', { ...creds(), id: editId, text, font, signature, fileId: pending.fileId || '' }, { retries: 2 });
      const it = data.items.find(x => x.id === editId);
      if (it) Object.assign(it, { n: signature, t: text.slice(0, data.max), f: font, m: pending.fileId || '', mt: pending.fileId ? pending.kind : '' });
      setData(data);
      render();
      sending = false;
      editId = '';
      clearMedia();
      $('#bless').classList.add('hidden');
      toast('הברכה עודכנה ❤️', 'ok');
      turn(pageOfSlot(out.slot), () => glow(out.slot));
      setTimeout(loadBook, 1500);
      return;
    }
    btn.textContent = 'מוסיף לספר…';
    const long = isLong(text, pending.fileId);
    const want = long ? longSlot(pending.slot) : pending.slot;
    const out = await api('bless', { ...creds(), slot: want, text, font, signature, fileId: pending.fileId || '' }, { retries: 2 });
    // shown at once, before the next refresh from the server
    if (!data.items.some(it => it.id === out.id)) {
      data.items.push({ id: out.id, s: out.slot, g: meId(), n: signature, t: text.slice(0, data.max), f: font, m: pending.fileId || '', mt: pending.fileId ? pending.kind : '', at: new Date().toISOString() });
      setData(data);
    }
    render(); // the pages are kept by the book, so draw the new blessing into them
    store.del('blessDraft');
    sending = false;
    clearMedia();
    $('#bless').classList.add('hidden');
    toast(out.moved ? 'המקום נתפס רגע לפניכם, אז הברכה נכנסה למקום הפנוי הבא' :
      long && pageOfSlot(out.slot) !== pageOfSlot(pending.slot) ? 'תודה! הברכה שלכם קיבלה עמוד שלם משלה (עמוד ' + pageOfSlot(out.slot) + '), ומחר נקרא אותה ונתרגש ❤️' : out.existed ? 'הברכה כבר בספר' : 'תודה! הברכה שלכם נכתבה, ומחר נקרא אותה ונתרגש ❤️', 'ok');
    turn(pageOfSlot(out.slot), () => glow(out.slot));
    setTimeout(loadBook, 1500);
  } catch (err) {
    hooks.handleErr(err);
    if (err.code === 'too_many_blessings') { sending = false; $('#bless').classList.add('hidden'); }
  } finally {
    sending = false;
    btn.disabled = false; composeMode(!!editId);
    $('#blessCancel').disabled = false;
    $('#blessBar').classList.add('hidden');
  }
}

// ---- reading one blessing --------------------------------------------------------

function openView(id, play) {
  const it = data.items.find(x => x.id === id);
  if (!it) return;
  const own = it.g && it.g === meId();
  let media = '';
  if (it.m && it.mt === 'video') {
    const poster = mediaCache()[it.m] || driveImg(it.m, 900);
    media = '<div class="vmedia"><button type="button" class="vposter" data-play="' + esc(it.m) + '" aria-label="ניגון הסרטון">' +
      '<img class="dimg" data-id="' + esc(it.m) + '" data-w="900" src="' + esc(poster) + '" alt="סרטון מהברכה של ' + esc(it.n) + '" referrerpolicy="no-referrer">' +
      '<span class="play" aria-hidden="true"><svg><use href="#i-play"/></svg></span></button></div>';
  } else if (it.m) {
    const local = mediaCache()[it.m];
    media = '<div class="vmedia"><img class="dimg" data-id="' + esc(it.m) + '" data-w="1600" src="' + esc(local && DEMO ? local : driveImg(it.m, 1600)) +
      '" alt="תמונה מהברכה של ' + esc(it.n) + '" referrerpolicy="no-referrer"></div>';
  }
  $('#bviewBody').innerHTML = media +
    (it.t ? textHtml(it, 'full') : '') +
    '<p class="vsig">— ' + esc(it.n) + '</p><p class="vwhen muted small">' + esc(time(it.at)) + ' · עמוד ' + pageOfSlot(it.s) + '</p>' +
    '<div class="btnrow">' + (own ? '<button type="button" class="btn" data-edit="' + esc(it.id) + '">עריכת הברכה</button>' : '') +
    '<button type="button" class="btn primary" data-close="1">סגירה</button></div>' +
    (it.mt === 'video' ? '<p class="vnote muted small">אם הסרטון לא מתנגן, Google עוד מכין אותו. נסו שוב בעוד כמה דקות.</p>' : '');
  $('#bview').classList.remove('hidden');
  const c = $('#bviewBody [data-close]');
  if (c) c.focus({ preventScroll: true });
  if (play && it.mt === 'video') { const pb = $('#bviewBody [data-play]'); if (pb) pb.click(); }
}

function closeView() {
  $('#bview').classList.add('hidden');
  $('#bviewBody').innerHTML = ''; // stops a playing video
  render();
}

async function del(btn) {
  if (!btn.dataset.sure) {
    btn.dataset.sure = '1';
    btn.textContent = 'בטוח? למחוק מהספר';
    btn.classList.add('danger');
    return;
  }
  btn.disabled = true;
  try {
    await api('unbless', { ...creds(), id: btn.dataset.del });
    data.items = data.items.filter(x => x.id !== btn.dataset.del);
    setData(data);
    render();
    toast('הברכה נמחקה מהספר', 'ok');
    if (editId) { editId = ''; clearMedia(); composeMode(false); $('#bless').classList.add('hidden'); }
    closeView();
  } catch (err) {
    btn.disabled = false;
    hooks.handleErr(err);
  }
}

// ---- wiring ------------------------------------------------------------------------

export function initBook(h) {
  hooks = h;
  const st = stage();
  st.addEventListener('click', e => {
    if (turning || Date.now() - lastFlipAt < 350) { e.preventDefault(); return; } // the end of a drag is not a tap
    const w = e.target.closest('[data-write]');
    const o = e.target.closest('[data-open]');
    if (e.target.closest('[data-next]')) next();
    else if (e.target.closest('[data-free]')) goFree();
    else if (w) openCompose(Number(w.dataset.write));
    else if (o) openView(o.dataset.open, !!e.target.closest('.pola'));
  });
  st.addEventListener('keydown', e => { // the places on a page are not buttons (so a swipe can start on them): Enter and Space open them
    if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('[data-write],[data-open]')) { e.preventDefault(); e.target.click(); }
  });
  $('#bookNext').addEventListener('click', next);
  $('#bookPrev').addEventListener('click', prev);
  // the button is on the cover, which is drawn again now and then, so the click is caught on the book itself
  $('#bookFlip').addEventListener('click', e => { if (e.target.closest('#bookFree')) goFree(); });
  $('#bookWrite').addEventListener('click', goFree); // the same, under the book (under "הברכה שלי")
  $('#bookMine').addEventListener('click', goMine);
  $('#bookRibbon').addEventListener('click', () => {
    if (mine().length) goMine();
    else toast('עוד לא כתבתם לנו ברכה. בחרו מקום פנוי ✍️');
  });
  document.addEventListener('keydown', e => {
    if (document.body.dataset.view !== 'book') return;
    if (e.key === 'Escape') { if (!$('#bview').classList.contains('hidden')) closeView(); else if (!$('#bless').classList.contains('hidden')) closeCompose(); return; }
    if (!$('#bview').classList.contains('hidden') || !$('#bless').classList.contains('hidden')) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target || {}).tagName || '')) return;
    if (e.key === 'ArrowLeft') next();
    if (e.key === 'ArrowRight') prev();
  });

  // a picture from Drive that cannot be shown: try the other address, then a note
  document.addEventListener('error', e => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || !img.classList.contains('dimg')) return;
    if (!img.dataset.tried && !img.src.startsWith('data:')) {
      img.dataset.tried = '1';
      img.src = driveImg2(img.dataset.id, img.dataset.w || 800);
    } else {
      const span = document.createElement('span');
      span.className = 'noimg';
      span.textContent = 'התמונה עוד בדרך';
      img.replaceWith(span);
    }
  }, true);

  $('#blessForm').addEventListener('submit', send);
  $('#blessCancel').addEventListener('click', closeCompose);
  $('#blessDel').addEventListener('click', e => { if (!sending) del(e.currentTarget); });
  $('#bless').addEventListener('click', e => {
    if (e.target.id === 'bless') closeCompose();
    if (e.target.closest('[data-rm]')) clearMedia();
  });
  document.querySelectorAll('input[name=bfont]').forEach(i => i.addEventListener('change', () => applyFont(i.value)));
  // a tap on a font keeps the keyboard and the place in the text
  document.querySelectorAll('.fontopt').forEach(l => l.addEventListener('mousedown', e => e.preventDefault()));
  try { document.execCommand('defaultParagraphSeparator', false, 'div'); } catch { /* */ }
  const el = ed();
  el.addEventListener('focus', () => { edEnsure(); });
  el.addEventListener('input', () => { edEnsure(); countChars(); saveDraft(); });
  el.addEventListener('beforeinput', e => {
    if (/^insert/.test(e.inputType) && e.inputType !== 'insertParagraph' && edValue().text.length >= data.max) e.preventDefault();
  });
  el.addEventListener('paste', e => { // plain text only
    e.preventDefault();
    const t = (e.clipboardData || window.clipboardData).getData('text/plain') || '';
    document.execCommand('insertText', false, t.slice(0, Math.max(0, data.max - edValue().text.length)));
  });
  document.addEventListener('selectionchange', () => {
    const s = getSelection();
    if (!s.rangeCount || !el.contains(s.anchorNode)) return;
    lastRange = s.getRangeAt(0).cloneRange();
    const d = lineAtCaret();
    if (d && d.dataset.f && d.dataset.f !== curFont) { curFont = fontOk(d.dataset.f); showFont(curFont); }
  });
  $('#blessSig').addEventListener('input', saveDraft);
  if (/Android/i.test(navigator.userAgent)) $('#blessFile').accept = 'image/*,video/*'; // the general photo picker (see the magnet)
  const openBlessFile = filePicker('blessFile', files => pickMedia(files[0]));
  $('#blessPick').addEventListener('click', openBlessFile);

  $('#bview').addEventListener('click', e => {
    if (e.target.id === 'bview' || e.target.closest('[data-close]')) { closeView(); return; }
    const d = e.target.closest('[data-del]');
    if (d) { del(d); return; }
    const ed1 = e.target.closest('[data-edit]');
    if (ed1) { openEdit(ed1.dataset.edit); return; }
    const p = e.target.closest('[data-play]');
    if (p) {
      if (DEMO) { toast('בהדגמה אין סרטונים אמיתיים'); return; }
      const host = document.createElement('div');
      host.className = 'vhost';
      p.replaceWith(host);
      mountVideo(host, { id: p.dataset.play, poster: (p.querySelector('img') || {}).src || '', label: 'סרטון מהברכה' });
    }
  });
}

// Called when the guest opens the book. Returns a function that stops the refreshing.
let fromCache = false;
export function enterBook() {
  // the book this phone saw last time appears at once; the fresh one replaces it when it arrives
  if (!loaded && !fromCache) {
    const c = store.get('bookCache');
    if (c && c.items) { setVideoKey(c.vk); setData(c); fromCache = true; }
  }
  $('#bookLoading').classList.toggle('hidden', loaded);
  $('#bookLoading').textContent = fromCache ? 'מעדכן את הספר…' : 'טוען את הספר…';
  if (!flip) render();
  return every(30000, loadBook);
}

// for tests and debugging
export const bookState = () => ({ cur, turning, index: flip ? flip.getCurrentPageIndex() : -1, state: flip ? flip.getState() : '', pages: flipCount });
