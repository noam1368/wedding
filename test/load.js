// Load test: fills the real system the way a full wedding night would.
// Run from a page of the site (same origin as the guest page), in the browser console or via import:
//   const L = await import('./test/load.js'); L.run();        // guests, songs, blessings, magnets, photos
//   L.status()                                                 // progress
// DJ and photographer steps need their screens' keys, so they run on those pages:
//   on dj.html#KEY:    (await import('./test/load.js')).djNight()
//   on photo.html#KEY: (await import('./test/load.js')).printNight()
// Progress is kept in localStorage, so a reload continues where it stopped.
// Everything here is test data: resetAll() in the script editor clears it (files go to Drive's trash).

import { api, upload, thumbOf } from '../assets/core.js';

const PLAN = { guests: 110, songs: 50, blessings: 300, magnets: 300, couplePhotos: 70, coupleVideos: 8 };
const WORKERS = 3;
const ST = 'loadtest_v1' + (new URLSearchParams(location.search).has('demo') ? '_demo' : '');
const S = (() => { try { return JSON.parse(localStorage.getItem(ST)) || {}; } catch { return {}; } })();
const save = () => { try { localStorage.setItem(ST, JSON.stringify(S)); } catch { /* */ } };
S.guests ||= []; S.done ||= {}; S.errors ||= [];
const LOG = window.LOAD = { phase: '', done: S.done, errors: S.errors, running: false };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pick = (a, r = Math.random()) => a[Math.floor(r * a.length)];
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// ---- people ------------------------------------------------------------------------
const FIRST = ['דנה', 'יוסי', 'מיכל', 'אורי', 'שירה', 'עמית', 'נועה', 'איתי', 'תמר', 'רון', 'יעל', 'גיל', 'הדר', 'אלון', 'מאיה', 'עידו', 'ליאת', 'אביב', 'רותם', 'עומר',
  'שני', 'נדב', 'אורנה', 'משה', 'רחל', 'דוד', 'חיה', 'אבי', 'סיגל', 'ערן', 'קרן', 'יונתן', 'ענבל', 'בועז', 'טל', 'אסף', 'הילה', 'שגיא', 'מורן', 'אלעד',
  'סבתא רינה', 'סבא שלמה', 'דודה אסתר', 'דוד מוטי', 'נגה', 'יהונתן', 'אריאל', 'ליה', 'עדי', 'אופיר'];
const LAST = ['כהן', 'לוי', 'מזרחי', 'פרץ', 'ביטון', 'אברהם', 'פרידמן', 'שפירא', 'אזולאי', 'דהן', 'גולן', 'חדד', 'אוחיון', 'רוזן', 'ברק', 'סעדה'];
const SIG = (g, r) => r < .25 ? g.name + ' ו' + pick(FIRST, rnd()) : r < .4 ? 'משפחת ' + g.last : r < .5 ? g.first + ' והילדים' : g.name;

// ---- blessings (written for this test, with love) ------------------------------------
const SHORT = [
  'מזל טוב! שתזכו לבנות בית נאמן בישראל, מלא שמחה ובריאות.',
  'איזה זוג מהמם! שתמיד תצחקו ככה ביחד ❤️',
  'מזל טוב לזוג הכי מתוק שיש. אוהבים אתכם!',
  'שתהיה לכם אהבה גדולה, סבלנות אינסופית והרבה טיולים.',
  'נועם ומוריאל, מאחלים לכם חיים מלאים באושר. היה ערב מושלם!',
  'שיהיה בית חם, מלא חברים, אוכל טוב ומוזיקה.',
  'מזל טוב!!! איזו חתונה, איזה אוכל, איזה DJ 🎶',
  'שתמשיכו לגדול ביחד ולהפתיע אחד את השנייה כל יום מחדש.',
  'אוהבים, מתרגשים ושמחים בשמחתכם. מזל טוב!',
  'בהצלחה בדרך החדשה. שתמיד תמצאו זמן לכוס קפה ביחד בבוקר.',
  'שהאהבה שראינו הערב תלווה אתכם כל החיים.',
  'מזל טוב! הרחבה הייתה בוערת, מגיע לכם רק טוב.',
  'נועם, שמור עליה. מוריאל, שמרי עליו. ושניכם, תשמרו עלינו 😄',
  'שתזכו לרגעים קטנים ומאושרים, כל יום.',
  'כמה יופי בערב אחד. תודה שהזמנתם אותנו, מזל טוב!',
  'שתהיו בריאים, מאושרים ותמיד יחד.',
  'מזל טוב מכל הלב! מחכים לטיול הזוגי הבא שלכם 🌍',
  'אין עליכם. פשוט אין. מזל טוב!',
  'שהבית שלכם יהיה תמיד פתוח, מואר ומלא צחוק.',
  'אהבה כזאת לא רואים כל יום. שמחים להיות חלק מהיום הזה.',
];
const OPEN = ['נועם ומוריאל היקרים!', 'לזוג המדהים,', 'מוריאל ונועם שלנו,', 'לנועם ומוריאל באהבה,', 'זוג יקר,', 'מזל טוב!!'];
const MIDDLE = [
  'מהרגע הראשון שראינו אתכם ביחד ידענו שזה זה. יש לכם משהו מיוחד, שקט כזה של שני אנשים שפשוט מבינים אחד את השנייה בלי מילים.',
  'אנחנו זוכרים את הפעם הראשונה שנועם סיפר על מוריאל, עם החיוך הזה שלא ירד לו מהפנים כל הערב. היום ראינו את החיוך הזה שוב, רק גדול יותר.',
  'הערב הזה היה בדיוק כמוכם: חם, שמח, מלא אנשים שאוהבים אתכם ומלא הפתעות קטנות ומתוקות.',
  'שתדעו לריב מעט ולהשלים מהר, לצחוק הרבה, לטייל בכל העולם ולחזור תמיד הביתה אחד אל השנייה.',
  'אתם מזכירים לכולנו שאהבה אמיתית היא לא רק רגעים גדולים, אלא בעיקר הרבה רגעים קטנים של אכפתיות, הקשבה ופרגון.',
  'שיהיו לכם בוקר של שישי עם קפה ועיתון, ערבים ארוכים על המרפסת, חברים שבאים בלי להודיע ובית שתמיד יש בו מקום לעוד אחד.',
  'תודה שאתם מי שאתם, ושנתתם לנו לחגוג איתכם את אחד הימים הכי יפים בחיים שלכם.',
  'מוריאל, נכנסת למשפחה כמו שתמיד היית חלק ממנה. נועם, איזה מזל יש לך, ואתה יודע את זה.',
];
const CLOSE = ['אוהבים המון,', 'באהבה גדולה,', 'שלכם תמיד,', 'מזל טוב מכל הלב,', 'מחבקים חזק,'];
function longBlessing(r) {
  const parts = [pick(OPEN, r), pick(MIDDLE, rnd()), pick(MIDDLE, rnd())];
  if (rnd() < .6) parts.push(pick(MIDDLE, rnd()));
  parts.push(pick(CLOSE, rnd()));
  return [...new Set(parts)].join('\n');
}
const FONTS = ['frank', 'bellefair', 'assistant', 'playpen'];
function fontsFor(text) {
  const n = text.split('\n').length;
  if (rnd() < .55) return pick(FONTS, rnd());
  const head = pick(FONTS, rnd()), body = pick(FONTS, rnd());
  return Array.from({ length: n }, (_, i) => (i === 0 ? head : body)).join(',');
}

// ---- songs ----------------------------------------------------------------------------
const SONGS = [
  ['תתארו לכם', 'עומר אדם'], ['שמש', 'עדן חסון'], ['מחר', 'מוקי'], ['בואי', 'עידן רייכל'], ['September', 'Earth, Wind & Fire'], ['Uptown Funk', 'Bruno Mars'],
  ['הלב שלי', 'אייל גולן'], ['זה הזמן', 'שלמה ארצי'], ['Dancing Queen', 'ABBA'], ['I Gotta Feeling', 'Black Eyed Peas'], ['ילד מזדקן', 'נתן גושן'], ['תגידי', 'סטטיק ובן אל'],
  ['Shut Up and Dance', 'Walk the Moon'], ['Mr. Brightside', 'The Killers'], ['לונה פארק', 'עדן בן זקן'], ['מי שמאמין', 'עומר אדם'], ['ביום שהשמש', 'הדג נחש'],
  ['Can\'t Stop the Feeling', 'Justin Timberlake'], ['Hey Ya!', 'OutKast'], ['רק בגללך', 'משה פרץ'], ['אבא', 'עדן חסון'], ['Toxic', 'Britney Spears'],
  ['ברוקלין', 'נועה קירל'], ['Despacito', 'Luis Fonsi'], ['Don\'t Stop Me Now', 'Queen'], ['סלסולים', 'אושר כהן'], ['ים של דמעות', 'אייל גולן'],
  ['Levitating', 'Dua Lipa'], ['Yeah!', 'Usher'], ['תל אביב', 'עומר אדם'], ['כל הכבוד', 'הדג נחש'], ['Happy', 'Pharrell Williams'], ['Wake Me Up', 'Avicii'],
  ['מכה אפורה', 'שלום חנוך'], ['השיר שלנו', 'אריק איינשטיין'], ['Sweet Caroline', 'Neil Diamond'], ['Rasputin', 'Boney M.'], ['ואלס להגנת הצומח', 'אריק איינשטיין'],
  ['Waka Waka', 'Shakira'], ['Bailando', 'Enrique Iglesias'], ['תוכו רצוף אהבה', 'שלמה ארצי'], ['כמה טוב שבאת', 'אבי טולדנו'], ['Crazy in Love', 'Beyoncé'],
  ['Shape of You', 'Ed Sheeran'], ['מהפכה של שמחה', 'עומר אדם'], ['Billie Jean', 'Michael Jackson'], ['Sunflower', 'Post Malone'], ['רוקדים עם דמעות', 'עדן בן זקן'],
  ['Mamma Mia', 'ABBA'], ['Titanium', 'David Guetta'],
];

// ---- media ------------------------------------------------------------------------------
async function photo(i, { w = 4032, h = 3024, q = 0.93, label = 'תמונה' } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  const hue = (i * 47) % 360;
  const g = x.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, `hsl(${hue} 55% 55%)`); g.addColorStop(1, `hsl(${(hue + 80) % 360} 60% 35%)`);
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  for (let k = 0; k < 60; k++) {
    x.fillStyle = `hsla(${(hue + k * 13) % 360} 70% ${40 + (k % 5) * 10}% / .35)`;
    x.beginPath(); x.arc(rnd() * w, rnd() * h, 40 + rnd() * w / 6, 0, Math.PI * 2); x.fill();
  }
  // fine noise, so the JPEG is as heavy as a real phone photo
  const img = x.getImageData(0, 0, w, h); const d = img.data;
  for (let p = 0; p < d.length; p += 4) { const n = (Math.random() - .5) * 46; d[p] += n; d[p + 1] += n; d[p + 2] += n; }
  x.putImageData(img, 0, 0);
  x.fillStyle = 'rgba(255,255,255,.92)'; x.font = `bold ${Math.round(w / 12)}px sans-serif`; x.textAlign = 'center';
  x.fillText(label + ' ' + (i + 1), w / 2, h / 2);
  const b = await new Promise(r => c.toBlob(r, 'image/jpeg', q));
  return new File([b], 'IMG_' + (2000 + i) + '.jpg', { type: 'image/jpeg', lastModified: Date.now() });
}
const vids = {};
async function video(kind) {
  if (!vids[kind]) {
    const name = kind === 'big' ? 'big-55s.mp4' : 'small-12s.mp4';
    const b = await (await fetch(new URL('./fixtures/' + name, import.meta.url))).blob();
    vids[kind] = b;
  }
  return new File([vids[kind]], 'VID_' + kind + '_' + Date.now() + '.mp4', { type: 'video/mp4' });
}

// ---- running ----------------------------------------------------------------------------
async function pool(name, total, fn) {
  LOG.phase = name;
  S.done[name] ||= 0;
  let next = S.done[name];
  const work = async () => {
    while (next < total && LOG.running) {
      const i = next++;
      for (let attempt = 1; ; attempt++) {
        try { await fn(i); break; } catch (e) {
          const msg = name + ' #' + i + ': ' + (e.code || '') + ' ' + (e.message || e);
          if (attempt >= 3) { S.errors.push(msg); if (S.errors.length > 200) S.errors.shift(); break; }
          await sleep(1500 * attempt);
        }
      }
      S.done[name] = Math.max(S.done[name], i + 1); save();
      document.title = '⏳ ' + name + ' ' + S.done[name] + '/' + total;
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, work));
}
const as = i => S.guests[i % S.guests.length];
const who = g => ({ guestId: g.guestId, token: g.token });

export async function run(plan = {}) {
  if (LOG.running) return 'already running';
  Object.assign(PLAN, plan);
  LOG.running = true;
  const t0 = Date.now();
  try {
    // guests
    await pool('guests', PLAN.guests, async i => {
      if (S.guests[i]) return;
      const first = FIRST[i % FIRST.length], last = LAST[(i * 7) % LAST.length];
      const name = first.includes(' ') ? first : first + ' ' + last;
      const r = await api('register', { name, phone: '0549' + String(100000 + i).slice(-6) }, { retries: 2 });
      S.guests[i] = { guestId: r.guestId, token: r.token, name, first, last };
    });
    S.guests = S.guests.filter(Boolean); save();
    // songs: one or two per guest, spread
    await pool('songs', PLAN.songs, async i => {
      const g = S.guests[(i * 3) % S.guests.length];
      const [title, artist] = SONGS[i % SONGS.length];
      await api('addSong', { guestId: g.guestId, token: g.token, title, artist }, { retries: 1 });
    });
    // blessings: 300, a third with a photo or video, about a quarter long
    await pool('blessings', PLAN.blessings, async i => {
      const g = as(Math.floor(i / 3));
      seed = 1000 + i;
      const r = rnd();
      const long = r < .26;
      const media = rnd() < .36 ? (rnd() < .14 ? (rnd() < .4 ? 'big' : 'small') : 'image') : '';
      let text = long ? longBlessing(rnd()) : (rnd() < .3 ? pick(OPEN, rnd()) + '\n' + pick(SHORT, rnd()) : pick(SHORT, rnd()));
      if (media && rnd() < .12) text = ''; // a photo with no words
      let fileId = '';
      if (media) {
        const f = media === 'image' ? await photo(i, { w: rnd() < .5 ? 4032 : 3024, h: rnd() < .5 ? 3024 : 4032, label: 'ברכה' }) : await video(media);
        fileId = (await upload(f, 'blessing', { who: who(g) })).fileId;
      }
      await api('bless', { guestId: g.guestId, token: g.token, slot: -1, text, font: fontsFor(text || 'x'), signature: SIG(g, rnd()), fileId }, { retries: 2, timeout: 60000 });
    });
    // magnets: 300, three per guest, big phone photos (2-9MB)
    await pool('magnets', PLAN.magnets, async i => {
      const g = as(Math.floor(i / 3));
      seed = 5000 + i;
      const portrait = rnd() < .7;
      const f = await photo(i, { w: portrait ? 3024 : 4032, h: portrait ? 4032 : 3024, q: .86 + rnd() * .1, label: 'מגנט' });
      const th = await thumbOf(f, 320, .72);
      await upload(f, 'magnet', { thumb: th && th.url, who: who(g) });
    });
    // photos for the album: 70 photos and 8 videos, about half shared to the gallery
    await pool('couple', PLAN.couplePhotos + PLAN.coupleVideos, async i => {
      const g = as(i * 2 + 1);
      seed = 9000 + i;
      const f = i < PLAN.couplePhotos ? await photo(i, { label: 'אלבום' }) : await video(i % 3 === 0 ? 'big' : 'small');
      await upload(f, 'couple', { share: rnd() < .55, who: who(g) });
    });
    LOG.phase = 'done';
    document.title = '✅ load test done';
  } finally {
    LOG.running = false;
    LOG.minutes = Math.round((Date.now() - t0) / 60000);
    save();
  }
  return status();
}
export function stop() { LOG.running = false; return 'stopping after the current items'; }
export function status() {
  return JSON.stringify({ phase: LOG.phase, running: LOG.running, done: S.done, guests: S.guests.length, errors: S.errors.length, lastErrors: S.errors.slice(-3) });
}

// ---- the DJ's night: most songs approved, many played, a few not this time --------------
export async function djNight() {
  const key = decodeURIComponent(location.hash.slice(1));
  const r = await api('djList', { key });
  const list = (r.songs || []).filter(s => s.s === 'pending');
  let n = 0;
  for (const s of list) {
    const x = (n++ * 37) % 100;
    const status = x < 70 ? 'played' : x < 88 ? 'approved' : 'rejected';
    await api('djSet', { key, songId: s.id, status }, { retries: 2 });
  }
  return 'dj: ' + n + ' songs decided';
}

// ---- the photographer's night: almost every magnet printed --------------------------------
export async function printNight(leave = 12) {
  const key = decodeURIComponent(location.hash.slice(1));
  const r = await api('phList', { key, known: [] }, { timeout: 60000 });
  const ids = r.queue.map(m => m.id).slice(0, Math.max(0, r.queue.length - leave));
  for (let i = 0; i < ids.length; i += 40) await api('phSet', { key, ids: ids.slice(i, i + 40), status: 'printed' }, { timeout: 120000 });
  return 'printed ' + ids.length + ', left ' + Math.min(leave, r.queue.length) + ' waiting';
}
