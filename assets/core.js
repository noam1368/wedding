// Shared code for all the pages: talking to the script, demo mode, uploads, small UI helpers.
import { CONFIG } from './config.js?v=45c69652';

export { CONFIG };
export const DEMO = !CONFIG.API || new URLSearchParams(location.search).has('demo');
// A link to another page of the site that stays in demo mode (the real system and the demo are the same code).
export function withDemo(href) {
  if (!DEMO || !CONFIG.API || !/^[\w.-]+\.html/.test(href)) return href;
  const [path, hash] = href.split('#');
  if (/[?&]demo\b/.test(path)) return href;
  return path + (path.includes('?') ? '&' : '?') + 'demo' + (hash !== undefined ? '#' + hash : '');
}
const NS = DEMO ? 'w_demo_' : 'w_';
const ROOT = new URL('../', import.meta.url).href;

export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---- storage on this phone -------------------------------------------------

const mem = {};
export const store = {
  get(k, d = null) {
    try { const v = localStorage.getItem(NS + k); return v == null ? (k in mem ? mem[k] : d) : JSON.parse(v); } catch { return k in mem ? mem[k] : d; }
  },
  set(k, v) {
    mem[k] = v;
    try { localStorage.setItem(NS + k, JSON.stringify(v)); return true; } catch { return false; }
  },
  del(k) { delete mem[k]; try { localStorage.removeItem(NS + k); } catch { /* */ } },
};

let asGuest = null; // the test page acts as its own guest, without touching the real one
export const useGuest = g => { asGuest = g; };
export const guest = () => asGuest || store.get('guest');
export const forgetGuest = () => { if (asGuest) asGuest = null; else store.del('guest'); };
export const creds = () => { const g = guest(); return g ? { guestId: g.guestId, token: g.token } : {}; };

// ---- demo mode: the real server code runs in this browser -------------------

let demoReady = null;
const DEMO_SEED = 4; // raise when the sample content changes
function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error('load ' + src));
    document.head.appendChild(s);
  });
}
function saveDemo() {
  try { localStorage.setItem('w_demo_world', GasMock.save()); } catch {
    const st = GasMock.state();
    Object.keys(st.cache).forEach(k => { if (k.startsWith('th_')) delete st.cache[k]; });
    try { localStorage.setItem('w_demo_world', GasMock.save()); } catch { /* */ }
  }
}
function demoPost(p) { return JSON.parse(doPost({ postData: { contents: JSON.stringify(p) } }).getContent()); }

export function demo() {
  if (!demoReady) {
    demoReady = (async () => {
      await loadScript(ROOT + 'gas/mock.js?v=45c69652');
      await loadScript(ROOT + 'gas/Code.js?v=45c69652');
      let saved = null;
      try { saved = JSON.parse(localStorage.getItem('w_demo_world') || 'null'); } catch { /* */ }
      // new sample content (like the blessing book): start the demo over, once
      if (saved && store.get('demoSeed') !== DEMO_SEED) {
        Object.keys(localStorage).filter(k => k.startsWith('w_demo_')).forEach(k => localStorage.removeItem(k));
        saved = null;
      }
      GasMock.install(saved);
      if (!saved) setup();
      const P = PropertiesService.getScriptProperties();
      ['DJ_KEY', 'PHOTO_KEY', 'ADMIN_KEY'].forEach(k => P.setProperty(k, 'demo'));
      if (!saved) { await seedDemo(); store.set('demoSeed', DEMO_SEED); }
      saveDemo();
    })();
  }
  return demoReady;
}

export function resetDemo() {
  try {
    Object.keys(localStorage).filter(k => k.startsWith('w_demo_')).forEach(k => localStorage.removeItem(k));
  } catch { /* */ }
  location.reload();
}

function demoThumb(label, hue) {
  const c = document.createElement('canvas');
  c.width = 320; c.height = 240;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 320, 240);
  g.addColorStop(0, `hsl(${hue} 45% 62%)`); g.addColorStop(1, `hsl(${hue + 40} 50% 38%)`);
  x.fillStyle = g; x.fillRect(0, 0, 320, 240);
  x.fillStyle = 'rgba(255,255,255,.9)'; x.font = 'bold 64px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(label, 160, 120);
  return c.toDataURL('image/jpeg', 0.7);
}

async function seedDemo() {
  const people = [['מיכל', '0501111111'], ['אורי', '0502222222'], ['שירה', '0503333333'], ['עמית', '0504444444'], ['דנה', '0505555555']];
  const g = people.map(([name, phone]) => demoPost({ action: 'register', name, phone }));
  const as = i => ({ guestId: g[i].guestId, token: g[i].token });
  const songs = [
    [0, 'תל אביב', 'עומר אדם'], [1, 'שמש', 'חנן בן ארי'], [2, 'September', 'Earth, Wind & Fire'],
    [3, 'איזה מזל', 'התקווה 6'], [4, 'יש לנו אהבה', 'סאבלימינל'], // one song per guest
  ];
  const ids = songs.map(([i, title, artist]) => demoPost({ action: 'addSong', ...as(i), title, artist }).songId);
  [[1, 0], [2, 0], [3, 0], [0, 3], [2, 3], [0, 1]].forEach(([i, s]) => demoPost({ action: 'vote', ...as(i), songId: ids[s], on: true }));
  demoPost({ action: 'djSet', key: 'demo', songId: ids[0], status: 'approved' });
  demoPost({ action: 'djSet', key: 'demo', songId: ids[4], status: 'rejected' });
  demoPost({ action: 'djSet', key: 'demo', songId: ids[2], status: 'played' });
  // a few shared photos in the gallery (their pictures come from this browser, as there is no Drive in the demo)
  const galDemo = {};
  [[0, '♥', 10], [2, '☺', 200], [3, '★', 120], [1, '♪', 300]].forEach(([i, l, h]) => {
    const st = demoPost({ action: 'startUpload', ...as(i), kind: 'couple', name: 'demo.jpg', size: 900000, mime: 'image/jpeg' });
    const f = GasMock.completeSession(st.sessionUrl);
    demoPost({ action: 'finishUpload', ...as(i), uploadId: st.uploadId, fileId: f.id, share: true });
    galDemo[f.id] = demoThumb(l, h);
  });
  store.set('galDemo', galDemo);
  [[0, 'מ', 150], [2, 'ש', 20], [0, 'מ', 200]].forEach(([i, l, h]) => {
    const st = demoPost({ action: 'startUpload', ...as(i), kind: 'magnet', name: 'demo.jpg', size: 2400000, mime: 'image/jpeg' });
    const f = GasMock.completeSession(st.sessionUrl);
    demoPost({ action: 'finishUpload', ...as(i), uploadId: st.uploadId, fileId: f.id, thumb: demoThumb(l, h) });
  });
  // a few blessings in the book, one with a photo (shown from this browser, as there is no Drive in the demo)
  const st = demoPost({ action: 'startUpload', ...as(1), kind: 'blessing', name: 'demo.jpg', size: 1800000, mime: 'image/jpeg' });
  const pic = GasMock.completeSession(st.sessionUrl);
  demoPost({ action: 'finishUpload', ...as(1), uploadId: st.uploadId, fileId: pic.id });
  store.set('bookMedia', { [pic.id]: demoThumb('נ ♥ מ', 340) });
  const bless = [
    [0, 0, 'playpen', 'מיכל', 'נועם ומוריאל היקרים!\nמאחלת לכם בית מלא צחוק, אהבה וטיולים. שתמיד תמצאו זמן לשבת יחד על כוס קפה בבוקר.\nאוהבת המון'],
    [1, 1, 'frank', 'אורי ומשפחה', 'מזל טוב! שתזכו לבנות בית נאמן בישראל, מלא שמחה ובריאות.', pic.id],
    [2, 2, 'bellefair', 'שירה', 'לזוג הכי מתוק שאני מכירה. שתמיד תהיו אחד לשנייה הבית.'],
    [3, 4, 'assistant', 'עמית', 'נועם, אחי, איזה יום! מהיום שהכרת את מוריאל ידעתי שזה זה. מוריאל, תודה שאת משלימה אותו ושאת סובלת את הבדיחות שלו. ' +
      'מאחל לכם שתמשיכו לצחוק ככה גם בעוד חמישים שנה, שתטיילו בכל העולם, ושהבית שלכם תמיד יהיה פתוח לחברים. ' +
      'ואם צריך מישהו שיעזור בהזזת ארונות, אתם יודעים למי להתקשר. מזל טוב ענק!'],
  ];
  bless.forEach(([i, slot, font, signature, text, fileId]) => demoPost({ action: 'bless', ...as(i), slot, font, signature, text, fileId: fileId || '' }));
}

// ---- talking to the script ----------------------------------------------------

export class ApiError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
// A round meter with the percentage in the middle, and a green check when the upload is done.
const RING_C = 2 * Math.PI * 20;
const CHECK = '<svg class="ok" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
export function ringHtml(p = 0, state = 'up', cls = '') {
  const v = Math.max(0, Math.min(1, state === 'done' ? 1 : p));
  const pct = Math.round(v * 100);
  return '<div class="ring ' + state + ' ' + cls + '" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '" aria-label="ההעלאה">' +
    '<svg viewBox="0 0 48 48" aria-hidden="true"><circle class="fill" cx="24" cy="24" r="23"/><circle class="trk" cx="24" cy="24" r="20"/>' +
    '<circle class="val" cx="24" cy="24" r="20" stroke-dasharray="' + RING_C.toFixed(2) + '" stroke-dashoffset="' + (RING_C * (1 - v)).toFixed(2) + '"/></svg>' +
    '<span class="pct">' + (state === 'done' ? CHECK : state === 'err' ? '!' : pct + '%') + '</span></div>';
}
// Moves a meter that is already on the page. Stops at 99% until the server confirms the file.
export function setRing(el, p, state = 'up') {
  if (!el) return;
  const v = state === 'done' ? 1 : Math.min(0.99, Math.max(0, p));
  el.className = el.className.replace(/\b(up|done|err)\b/, state);
  el.setAttribute('aria-valuenow', Math.round(v * 100));
  el.querySelector('.val').setAttribute('stroke-dashoffset', (RING_C * (1 - v)).toFixed(2));
  el.querySelector('.pct').innerHTML = state === 'done' ? CHECK : state === 'err' ? '!' : Math.round(v * 100) + '%';
}

export const NET_MSG = 'אין חיבור לשרת כרגע. בדקו את האינטרנט ונסו שוב.';

async function send(body, timeout) {
  if (DEMO) {
    await demo();
    await sleep(120 + Math.random() * 220);
    // another tab (the DJ or photographer screen) may have changed the demo data meanwhile
    try { const saved = JSON.parse(localStorage.getItem('w_demo_world') || 'null'); if (saved) GasMock.install(saved); } catch { /* keep what we have */ }
    const out = demoPost(body);
    saveDemo();
    return out;
  }
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    // text/plain (the default for a string body) avoids a CORS preflight
    const res = await fetch(CONFIG.API, { method: 'POST', body: JSON.stringify(body), signal: ctrl.signal });
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

export async function api(action, params = {}, { retries = 1, timeout = 30000 } = {}) {
  const body = Object.assign({ action }, params);
  for (let i = 0; ; i++) {
    let data;
    try {
      data = await send(body, timeout);
    } catch {
      if (i < retries) { await sleep(1000 * (i + 1)); continue; }
      throw new ApiError('net', NET_MSG);
    }
    if (data && data.ok) return data;
    const code = (data && data.error) || 'server_error';
    if (code === 'busy' && i < retries) { await sleep(1500 * (i + 1)); continue; }
    if (code === 'auth' && body.token) forgetGuest();
    throw new ApiError(code, (data && data.message) || 'משהו השתבש, נסו שוב');
  }
}

// ---- song search (iTunes, from the guest's phone) ---------------------------

function jsonp(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const cb = 'jp' + Date.now() + Math.floor(Math.random() * 1e6);
    const s = document.createElement('script');
    const done = () => { clearTimeout(timer); delete window[cb]; s.remove(); };
    const timer = setTimeout(() => { done(); reject(new Error('timeout')); }, timeoutMs);
    window[cb] = data => { done(); resolve(data); };
    s.onerror = () => { done(); reject(new Error('error')); };
    s.src = url + '&callback=' + cb;
    document.head.appendChild(s);
  });
}

// Song search from the guest's phone: iTunes first; if it does not answer (it fails on some iPhones), Deezer.
// The result list carries .src ('iTunes' or 'Deezer') and .why (why iTunes failed), for the test page.
export async function itunes(term, limit = 6) {
  let why = '';
  try {
    const data = await jsonp('https://itunes.apple.com/search?term=' + encodeURIComponent(term) +
      '&country=IL&media=music&entity=song&limit=' + limit, 5000);
    const out = (data && data.results || []).filter(r => r.trackName).map(r => ({
      id: String(r.trackId || ''), t: r.trackName, a: r.artistName || '',
      art: (r.artworkUrl100 || r.artworkUrl60 || '').replace(/^http:/, 'https:'),
    }));
    out.src = 'iTunes';
    return out;
  } catch (e) { why = e.message; }
  const data = await jsonp('https://api.deezer.com/search?q=' + encodeURIComponent(term) + '&limit=' + limit + '&output=jsonp', 6000);
  // no id (the server keeps iTunes ids only) and no picture (it keeps iTunes pictures only); the song name and singer are enough
  const out = (data && data.data || []).filter(r => r.title).map(r => ({ id: '', t: r.title, a: (r.artist && r.artist.name) || '', art: '' }));
  out.src = 'Deezer';
  out.why = why;
  return out;
}

export const normText = s => String(s || '').toLowerCase().replace(/[\u0591-\u05C7]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// ---- uploads -------------------------------------------------------------------

const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', heif: 'image/heif', webp: 'image/webp', gif: 'image/gif' };
export const mimeOf = f => f.type || MIME[(/\.([a-z0-9]+)$/i.exec(f.name || '') || [])[1]?.toLowerCase()] || 'application/octet-stream';

function blobToBase64(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1] || '');
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
}

function putDirect(url, file, mime, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    let loaded = 0;
    x.open('PUT', url);
    x.setRequestHeader('Content-Type', mime);
    x.upload.onprogress = e => { loaded = e.loaded; onProgress && onProgress(e.loaded / (e.total || file.size)); };
    x.onload = () => {
      if (x.status === 200 || x.status === 201) {
        let id = null;
        try { id = JSON.parse(x.responseText).id || null; } catch { /* the finish step finds it by name */ }
        resolve(id);
      } else {
        reject(Object.assign(new Error('drive ' + x.status), { status: x.status, loaded }));
      }
    };
    x.onerror = () => reject(Object.assign(new Error('network'), { status: 0, loaded }));
    x.ontimeout = x.onerror;
    x.timeout = 15 * 60 * 1000;
    x.send(file);
  });
}

async function putProxy(start, file, onProgress, who) {
  const size = start.chunk || 1572864;
  let offset = 0;
  while (offset < file.size) {
    const part = file.slice(offset, Math.min(offset + size, file.size));
    const data = await blobToBase64(part);
    const r = await api('uploadChunk', { ...(who || creds()), uploadId: start.uploadId, offset, data }, { retries: 2, timeout: 180000 });
    if (r.done) { onProgress && onProgress(1); return r.fileId; }
    offset = r.next || offset + part.size;
    onProgress && onProgress(offset / file.size);
  }
  throw new ApiError('upload_failed', 'ההעלאה לא הושלמה, נסו שוב');
}

const viaScript = () => (Date.now() - (Number(store.get('viaScriptAt')) || 0) < 20 * 60 * 1000) || new URLSearchParams(location.search).has('proxy');

// Sends one file to Drive. Tries the direct way first; if the browser is not allowed to,
// switches to the slower way through the script and remembers that on this phone.
// Android sometimes hands over a photo that is not readable yet (still coming from the cloud, like Google Photos)
// or stops being readable mid-upload. Read it into memory once, retrying for a few seconds.
// Some Android phones (seen on Android 10) refuse arrayBuffer() on a picked photo but still let it be drawn,
// so a photo can be rebuilt from its pixels as a full-size JPEG (image: true).
const readFR = file => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error || new Error('read')); r.readAsArrayBuffer(file); });
async function redraw(file) {
  const b = await createImageBitmap(file);
  const c = document.createElement('canvas'); c.width = b.width; c.height = b.height;
  c.getContext('2d').drawImage(b, 0, 0); b.close && b.close();
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.95));
  if (!blob) throw new Error('redraw');
  return new File([blob], (file.name || 'photo').replace(/\.[a-z0-9]+$/i, '') + '.jpg', { type: 'image/jpeg', lastModified: file.lastModified });
}
// The photographer's printing software reads JPEG only. A magnet that is not JPEG (PNG, WebP, a screenshot…)
// is drawn again as a full-size JPEG (95%) on the phone. HEIC that this phone's browser cannot open gets a clear message.
export async function toJpeg(file) {
  let head = null;
  try { head = new Uint8Array(await file.slice(0, 3).arrayBuffer()); } catch { /* read below */ }
  if (head && head[0] === 0xFF && head[1] === 0xD8 && head[2] === 0xFF) return file; // already JPEG, whatever its name says
  try { return await redraw(file); } catch (e) {
    throw new ApiError('not_jpeg', 'התמונה הזאת שמורה בפורמט שהמדפסת של שאקו לא קוראת (כנראה HEIC). אפשר לפתוח אותה בגלריה, לצלם צילום מסך ולשלוח אותו, או לבחור תמונה אחרת 🙂');
  }
}
export async function readNow(file, maxMb = 80, { image = false } = {}) {
  if (!file || file.size > maxMb * 1048576) return file;
  let last;
  for (let i = 0; i < 4; i++) {
    try {
      const buf = await file.arrayBuffer();
      return new File([buf], file.name || 'photo.jpg', { type: file.type, lastModified: file.lastModified });
    } catch (e) { last = e; }
    try {
      const buf = await readFR(file);
      return new File([buf], file.name || 'photo.jpg', { type: file.type, lastModified: file.lastModified });
    } catch (e) { last = e; }
    if (image || /^image\//.test(file.type)) { try { return await redraw(file); } catch (e) { last = e; } }
    await sleep(900 * (i + 1));
  }
  throw new ApiError('file_unreadable', 'לא הצלחתי לקרוא את הקובץ מהטלפון. אם הוא שמור רק בענן (למשל Google Photos), פתחו אותו פעם אחת בגלריה ונסו שוב' + (last && last.name ? ' (' + last.name + ')' : ''));
}

export async function upload(file, kind, opts = {}) {
  let step = 'read';
  try {
    return await uploadSteps(file, kind, opts, s => { step = s; });
  } catch (e) {
    e.step = step;
    throw e;
  }
}

async function uploadSteps(file, kind, { onProgress, thumb, share, who } = {}, at) {
  const C = () => who || creds(); // who: the guest to upload as (the load test runs several guests at once)
  const t0 = performance.now();
  file = await readNow(file);
  at('start');
  const mime = mimeOf(file);
  const begin = () => api('startUpload', { ...C(), kind, name: file.name, size: file.size, mime, origin: location.origin });
  let start = await begin();
  let fileId = null;
  let mode = 'direct';
  if (DEMO) {
    mode = 'demo';
    for (let p = 0.15; p < 1; p += 0.2 + Math.random() * 0.2) { onProgress && onProgress(p); await sleep(140); }
    fileId = GasMock.completeSession(start.sessionUrl).id;
    saveDemo();
  } else if (viaScript()) {
    mode = 'proxy'; at('proxy');
    fileId = await putProxy(start, file, onProgress, C());
  } else {
    try {
      at('direct');
      fileId = await putDirect(start.sessionUrl, file, mime, onProgress);
    } catch (e) {
      // The bytes may have arrived even if the browser could not read Drive's answer.
      try {
        const fin = await api('finishUpload', { ...C(), uploadId: start.uploadId, mode: 'direct', thumb, share: !!share });
        return { ...fin, mode: 'direct', ms: performance.now() - t0 };
      } catch (e2) {
        if (e2.code !== 'not_found') throw e2;
      }
      const blocked = e.status === 0 && !e.loaded && navigator.onLine !== false;
      if (!blocked) throw new ApiError('upload_failed', 'החיבור נקטע באמצע. נסו שוב');
      store.set('viaScriptAt', Date.now());
      mode = 'proxy'; at('proxy-start');
      start = await begin();
      at('proxy');
      fileId = await putProxy(start, file, onProgress, C());
    }
  }
  at('finish');
  const fin = await api('finishUpload', { ...C(), uploadId: start.uploadId, fileId, mode, thumb, share: !!share }, { retries: 2 });
  return { ...fin, mode, ms: performance.now() - t0 };
}

// For the test page: where an upload stopped, in words.
export const STEP_WORDS = {
  read: 'קריאת הקובץ בטלפון', start: 'פתיחת ההעלאה בשרת', direct: 'שליחה ישירה ל-Drive',
  'proxy-start': 'פתיחת העלאה דרך הסקריפט', proxy: 'שליחה דרך הסקריפט', finish: 'אישור הקובץ בשרת',
};

// A small JPEG of the photo, for "my photos" and the photographer's queue.
export async function thumbOf(file, max = 300, q = 0.72) {
  const draw = (src, w, h) => {
    const s = Math.min(1, max / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return { url: c.toDataURL('image/jpeg', q), w, h };
  };
  try {
    const b = await createImageBitmap(file);
    const out = draw(b, b.width, b.height);
    b.close && b.close();
    return out;
  } catch {
    try {
      const url = URL.createObjectURL(file);
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const out = draw(img, img.naturalWidth, img.naturalHeight);
      URL.revokeObjectURL(url);
      return out;
    } catch {
      return null; // e.g. HEIC on a browser that cannot show it
    }
  }
}

// ---- small UI helpers ------------------------------------------------------------

export function toast(msg, kind = '') {
  let box = $('#toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.setAttribute('role', 'status'); document.body.appendChild(box); }
  const t = document.createElement('div');
  t.className = 'toast ' + kind;
  t.textContent = msg;
  box.appendChild(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 400); }, kind === 'err' ? 5200 : 3200);
}

export function every(ms, fn) {
  let t = null;
  let stopped = false;
  const tick = async () => {
    if (stopped) return;
    if (document.visibilityState === 'visible') { try { await fn(); } catch { /* next time */ } }
    if (!stopped) t = setTimeout(tick, ms);
  };
  const onVis = () => { if (document.visibilityState === 'visible' && !stopped) { clearTimeout(t); tick(); } };
  document.addEventListener('visibilitychange', onVis);
  tick();
  return () => { stopped = true; clearTimeout(t); document.removeEventListener('visibilitychange', onVis); };
}

export const time = iso => {
  if (!iso) return '';
  try { return new Date(iso).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' }); } catch { return ''; }
};
export const mb = n => (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + 'MB';

export function demoBar(extra = '') {
  if (!DEMO) return;
  const bar = document.createElement('div');
  bar.className = 'demobar';
  bar.innerHTML = '<b>מצב הדגמה:</b> שום דבר לא נשלח באמת. ' + extra +
    ' <a href="demo.html">כל המסכים</a> · <button type="button" class="linkish" id="demoReset">איפוס</button>';
  bar.querySelectorAll('a[href]').forEach(a => a.setAttribute('href', withDemo(a.getAttribute('href'))));
  document.body.prepend(bar);
  $('#demoReset').addEventListener('click', resetDemo);
}

export const keyFromHash = () => decodeURIComponent(location.hash.replace(/^#/, '')).trim();

// The "i" button: opens the how-it-works window. With a seenKey it also opens by itself on the first visit
// (the vendor screens pass none: their first visit opens the short tour instead).
export function setupInfo(seenKey) {
  const modal = $('#info');
  const btn = $('#infoBtn');
  if (!modal || !btn) return;
  const open = () => { modal.classList.remove('hidden'); $('.box', modal).focus(); };
  const close = () => { modal.classList.add('hidden'); if (seenKey) store.set(seenKey, true); btn.focus(); };
  btn.addEventListener('click', open);
  modal.addEventListener('click', e => { if (e.target === modal || e.target.closest('[data-close]')) close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !modal.classList.contains('hidden')) close(); });
  if (seenKey && !store.get(seenKey)) open();
}

// ---- the phone's back button closes the window on top first ------------------------------
// Every pop-up (.sheet, the gallery viewer) gets a history step while it is open. Back closes it
// (by a click on its background, as each pop-up already handles), instead of leaving the page.
// Chrome on Android sometimes skips a step that a page added (its "history intervention"), and then Back
// goes straight to the previous tool (#songs → #book) with the pop-up still open. That case is caught too:
// the pop-up closes, the tool the guest was on is put back, and the tool change is swallowed.
// So the first Back always only closes the window on top; with no window open, Back works as usual.
export function backClosesPopups(selector = '.sheet, .galview') {
  const open = [];
  let ignore = 0;
  let base = null;          // the address (tool) when the first pop-up opened
  let swallow = 0;          // a tool change that Back caused while a pop-up was open
  const wanted = [];
  const isOpen = el => !el.classList.contains('hidden');
  const push = el => { history.pushState({ popup: el.id }, ''); };
  const closeTop = () => {
    const el = open[open.length - 1];
    if (!el) return null;
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    if (!isOpen(el)) open.splice(open.indexOf(el), 1);
    return el;
  };
  // while a window is open the page behind it does not scroll (a swipe on the window used to scroll the tool under it)
  const lock = () => document.documentElement.classList.toggle('popup-open', open.length > 0);
  const watch = el => new MutationObserver(() => {
    queueMicrotask(lock);
    const now = isOpen(el), at = open.indexOf(el);
    if (now && at < 0) {
      if (!open.length) base = location.href;
      open.push(el);
      if (ignore) wanted.push(el); else push(el);
    }
    if (!now && at >= 0) {
      open.splice(at, 1);
      if (history.state && history.state.popup === el.id) { ignore++; history.back(); }
    }
  }).observe(el, { attributes: true, attributeFilter: ['class'] });
  document.querySelectorAll(selector).forEach(watch);
  // runs before the page's own hashchange listener (capture listeners on the window go first)
  addEventListener('hashchange', e => {
    if (swallow > 0) { swallow--; e.stopImmediatePropagation(); }
  }, true);
  addEventListener('popstate', () => {
    if (ignore) { ignore--; if (!ignore) { wanted.splice(0).forEach(el => { if (isOpen(el)) push(el); }); } return; }
    if (!open.length) return;
    if (base && location.href !== base) {
      // Back skipped our step and went to the previous tool: close the window and stay where we were
      const back = base;
      const el = closeTop();
      history.pushState(el && isOpen(el) ? { popup: el.id } : {}, '', back);
      swallow++;
      setTimeout(() => { swallow = 0; }, 800);
      return;
    }
    const el = closeTop();
    if (el && isOpen(el)) push(el); // it could not close now (sending), so it keeps its step
  });
}

// A file input that is replaced before every use: some phones ignore a second click() on the same one.
export function filePicker(id, onFiles) {
  const fresh = () => {
    const old = document.getElementById(id);
    const el = old.cloneNode(false);
    el.value = '';
    el.addEventListener('change', e => { const files = [...e.target.files]; onFiles(files); });
    old.replaceWith(el);
    return el;
  };
  fresh();
  return () => fresh().click();
}
