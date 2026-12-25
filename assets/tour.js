// A short guided tour of a vendor screen (the DJ, the photographer).
// Each step lights up one part of the real screen and explains it in a small card next to it.
// Some steps also play a small live example inside the card (a row being dragged, a card being picked).
// It opens by itself on the first visit on a device, and the "סיור" button in the header opens it again.
import { $, store } from './core.js?v=bf98b394';

let layer = null, hole = null, card = null;
let steps = [], at = 0, onEnd = null, stopDemo = null, raf = 0, keyHandler = null;

function build() {
  layer = document.createElement('div');
  layer.className = 'tour';
  layer.setAttribute('role', 'dialog');
  layer.setAttribute('aria-modal', 'true');
  layer.setAttribute('aria-labelledby', 'tourTitle');
  layer.innerHTML = '<div class="tour-hole"></div><div class="tour-card" tabindex="-1">' +
    '<div class="tour-top"><span class="tour-n"></span><button type="button" class="tour-skip">דילוג</button></div>' +
    '<h3 id="tourTitle"></h3><div class="tour-body"></div><div class="tour-demo"></div>' +
    '<div class="tour-dots" aria-hidden="true"></div>' +
    '<div class="tour-btns"><button type="button" class="btn tour-prev">הקודם</button><button type="button" class="btn primary tour-next">הבא</button></div></div>';
  document.body.appendChild(layer);
  hole = $('.tour-hole', layer);
  card = $('.tour-card', layer);
  $('.tour-skip', layer).addEventListener('click', end);
  $('.tour-prev', layer).addEventListener('click', () => go(at - 1));
  $('.tour-next', layer).addEventListener('click', () => (at === steps.length - 1 ? end() : go(at + 1)));
}

const target = s => (typeof s.el === 'function' ? s.el() : s.el ? document.querySelector(s.el) : null);

// Keeps the light and the card on the target while the page scrolls, resizes or redraws.
function place() {
  cancelAnimationFrame(raf);
  const s = steps[at];
  const el = s && target(s);
  const vw = innerWidth, vh = innerHeight;
  const w = Math.min(380, vw - 24);
  card.style.width = w + 'px';
  const ch = card.offsetHeight;
  if (!el || !el.getClientRects().length) {
    hole.style.cssText = 'left:50%;top:50%;width:0;height:0';
    card.style.left = Math.round((vw - w) / 2) + 'px';
    card.style.top = Math.max(12, Math.round((vh - ch) / 2)) + 'px';
  } else {
    const r = el.getBoundingClientRect();
    const pad = 6;
    const top = Math.max(4, r.top - pad), bottom = Math.min(vh - 4, r.bottom + pad);
    hole.style.cssText = 'left:' + (r.left - pad) + 'px;top:' + top + 'px;width:' + (r.width + pad * 2) + 'px;height:' + Math.max(0, bottom - top) + 'px';
    // the card goes under the target when it fits there, otherwise above it, otherwise at the bottom of the screen
    let y;
    if (bottom + 12 + ch <= vh - 8) y = bottom + 12;
    else if (top - 12 - ch >= 8) y = top - 12 - ch;
    else y = vh - ch - 8;
    const x = Math.min(vw - w - 12, Math.max(12, r.left + r.width / 2 - w / 2));
    card.style.left = Math.round(x) + 'px';
    card.style.top = Math.round(Math.max(8, y)) + 'px';
  }
  raf = requestAnimationFrame(place);
}

function go(i) {
  if (i < 0 || i >= steps.length) return;
  if (stopDemo) { stopDemo(); stopDemo = null; }
  at = i;
  const s = steps[i];
  $('.tour-n', layer).textContent = (i + 1) + ' / ' + steps.length;
  $('#tourTitle', layer).textContent = s.title;
  $('.tour-body', layer).innerHTML = s.html;
  const demo = $('.tour-demo', layer);
  demo.innerHTML = '';
  demo.classList.toggle('hidden', !s.demo);
  if (s.demo) stopDemo = s.demo(demo);
  $('.tour-dots', layer).innerHTML = steps.map((_, k) => '<i' + (k === i ? ' class="on"' : '') + '></i>').join('');
  $('.tour-prev', layer).classList.toggle('hidden', i === 0);
  $('.tour-next', layer).textContent = i === steps.length - 1 ? (s.last || 'הבנתי, מתחילים') : 'הבא';
  $('.tour-skip', layer).classList.toggle('hidden', i === steps.length - 1);
  const el = target(s);
  if (el && el.getClientRects().length) {
    const r = el.getBoundingClientRect();
    if (r.top < 70 || r.bottom > innerHeight - 220) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  layer.classList.toggle('nohole', !el);
  card.classList.remove('in'); void card.offsetWidth; card.classList.add('in');
  card.focus({ preventScroll: true });
  place();
}

function end() {
  if (!layer || layer.classList.contains('hidden')) return;
  if (stopDemo) { stopDemo(); stopDemo = null; }
  cancelAnimationFrame(raf);
  layer.classList.add('hidden');
  document.removeEventListener('keydown', keyHandler);
  if (onEnd) onEnd();
}

export function startTour(list, done) {
  if (!layer) build();
  steps = list;
  onEnd = done;
  layer.classList.remove('hidden');
  keyHandler = e => {
    if (e.key === 'Escape') end();
    else if (e.key === 'ArrowLeft') $('.tour-next', layer).click();
    else if (e.key === 'ArrowRight' && at > 0) go(at - 1);
  };
  document.addEventListener('keydown', keyHandler);
  go(0);
}

// The header button, and the first visit on this device. `ready` waits until the screen has its data.
export function setupTour({ steps: list, seenKey, button, ready }) {
  const btn = $(button);
  const start = () => startTour(list, () => { store.set(seenKey, true); if (btn) btn.focus({ preventScroll: true }); });
  if (btn) btn.addEventListener('click', start);
  if (!store.get(seenKey)) (ready || Promise.resolve()).then(() => setTimeout(start, 400));
}

// ---- small live examples, played inside the card ------------------------------------------

// A timeline of [time in ms, function] that repeats until the step changes.
export function loop(total, frames) {
  let t0 = performance.now(), id = 0, done = new Set();
  const tick = now => {
    let t = now - t0;
    if (t >= total) { t0 = now; t = 0; done = new Set(); }
    frames.forEach(([ms, fn], k) => { if (t >= ms && !done.has(k)) { done.add(k); fn(); } });
    id = requestAnimationFrame(tick);
  };
  id = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(id);
}
