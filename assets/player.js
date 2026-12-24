// Our own video player, for videos in the blessing book and the gallery.
// The file comes straight from the Drive API with a key that only works from our site
// (Drive's own download links refuse to play in a page). If a phone cannot play a video
// (an iPhone HEVC video on some Android phones, say), the player falls back to Drive's player.
//
// One row of buttons (play, sound, time, speed, full screen) under the progress bar.
// While playing, the controls hide after 4 seconds without a touch; moving a finger over the
// video shows them again. A plain tap on the video pauses it, another tap plays it.

let KEY = '';
export function setVideoKey(k) { if (k) KEY = String(k); }

const HIDE_MS = 4000;
const SPEEDS = [0.5, 1, 1.5, 2];
const P = {
  play: 'M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z',
  pause: 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z',
  vol: 'M4 9v6h4l5 4V5L8 9H4zm12.5 3a4 4 0 0 0-2.2-3.6v7.2a4 4 0 0 0 2.2-3.6zM14.3 3.3v2.1a7 7 0 0 1 0 13.2v2.1a9 9 0 0 0 0-17.4z',
  mute: 'M4 9v6h4l5 4V5L8 9H4zm11.3.3 1.4-1.4 2.3 2.3 2.3-2.3 1.4 1.4-2.3 2.3 2.3 2.3-1.4 1.4-2.3-2.3-2.3 2.3-1.4-1.4 2.3-2.3z',
  gear: 'M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6a.5.5 0 0 0 .1-.6l-2-3.5a.5.5 0 0 0-.6-.2l-2.5 1a7.3 7.3 0 0 0-1.7-1l-.4-2.6a.5.5 0 0 0-.5-.5h-4a.5.5 0 0 0-.5.4l-.4 2.7a7.3 7.3 0 0 0-1.7 1l-2.5-1a.5.5 0 0 0-.6.2l-2 3.5a.5.5 0 0 0 .1.6L4.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6a.5.5 0 0 0-.1.6l2 3.5c.1.2.4.3.6.2l2.5-1a7.3 7.3 0 0 0 1.7 1l.4 2.6c0 .3.2.5.5.5h4c.3 0 .5-.2.5-.4l.4-2.7a7.3 7.3 0 0 0 1.7-1l2.5 1c.2.1.5 0 .6-.2l2-3.5a.5.5 0 0 0-.1-.6L19.4 13zM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z',
  full: 'M4 4h6v2.2H6.2V10H4zm10 0h6v6h-2.2V6.2H14zM4 14h2.2v3.8H10V20H4zm13.8 0H20v6h-6v-2.2h3.8z',
  exit: 'M8 4h2.2v6H4V7.8h4zm6 0h2.2v3.8H20V10h-6zM4 14h6v6H7.8v-3.8H4zm10 0h6v2.2h-3.8V20H14z',
};
const ico = d => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>';
const clock = s => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

// Drive's own player, as before
export function driveFrame(host, id, label = 'סרטון') {
  const f = document.createElement('iframe');
  f.src = 'https://drive.google.com/file/d/' + encodeURIComponent(id) + '/preview';
  f.allow = 'autoplay; fullscreen';
  f.setAttribute('allowfullscreen', '');
  f.title = label;
  f.className = 'vp-frame';
  host.replaceChildren(f);
  return null;
}

export function mountVideo(host, { id, poster = '', label = 'סרטון', autoplay = true } = {}) {
  if (!KEY || !id) return driveFrame(host, id, label);
  const box = document.createElement('div');
  box.className = 'vp show';
  box.dir = 'ltr';
  box.innerHTML =
    '<video playsinline webkit-playsinline preload="metadata"' + (poster ? ' poster="' + poster.replace(/"/g, '&quot;') + '"' : '') + '></video>' +
    '<span class="vp-flash" aria-hidden="true"></span>' +
    '<div class="vp-ui">' +
      '<div class="vp-bar" role="slider" aria-label="התקדמות" tabindex="0"><span class="vp-track"><span class="vp-buf"></span><span class="vp-fill"></span></span><span class="vp-knob"></span></div>' +
      '<div class="vp-row">' +
        '<button type="button" data-a="play" aria-label="הפעלה">' + ico(P.play) + '</button>' +
        '<button type="button" data-a="mute" aria-label="השתקה">' + ico(P.vol) + '</button>' +
        '<span class="vp-time">0:00 / 0:00</span>' +
        '<button type="button" data-a="speed" aria-label="מהירות">' + ico(P.gear) + '</button>' +
        '<button type="button" data-a="full" aria-label="מסך מלא">' + ico(P.full) + '</button>' +
      '</div>' +
      '<div class="vp-menu" hidden>' + SPEEDS.map(s => '<button type="button" data-speed="' + s + '"' + (s === 1 ? ' class="on"' : '') + '>' + (s === 1 ? 'רגיל' : s + 'x') + '</button>').join('') + '</div>' +
    '</div>';
  host.replaceChildren(box);
  const v = box.querySelector('video');
  const $b = s => box.querySelector(s);
  let hideT = 0;

  const paint = () => {
    const playing = !v.paused && !v.ended;
    $b('[data-a=play]').innerHTML = ico(playing ? P.pause : P.play);
    $b('[data-a=play]').setAttribute('aria-label', playing ? 'עצירה' : 'הפעלה');
    $b('[data-a=mute]').innerHTML = ico(v.muted || v.volume === 0 ? P.mute : P.vol);
    $b('[data-a=mute]').setAttribute('aria-label', v.muted ? 'הפעלת קול' : 'השתקה');
    const inFull = document.fullscreenElement === box || document.webkitFullscreenElement === box;
    $b('[data-a=full]').innerHTML = ico(inFull ? P.exit : P.full);
  };
  const progress = () => {
    const d = v.duration || 0;
    const p = d ? v.currentTime / d : 0;
    $b('.vp-fill').style.width = (p * 100) + '%';
    $b('.vp-knob').style.left = (p * 100) + '%';
    let buf = 0;
    try { if (v.buffered.length) buf = v.buffered.end(v.buffered.length - 1) / (d || 1); } catch { /* */ }
    $b('.vp-buf').style.width = Math.min(100, buf * 100) + '%';
    $b('.vp-time').textContent = clock(v.currentTime) + ' / ' + clock(d);
    $b('.vp-bar').setAttribute('aria-valuenow', String(Math.round(p * 100)));
  };
  const show = () => {
    box.classList.add('show');
    clearTimeout(hideT);
    if (!v.paused && !v.ended) hideT = setTimeout(() => { if (!v.paused && $b('.vp-menu').hidden) box.classList.remove('show'); }, HIDE_MS);
  };
  const flash = d => { const f = $b('.vp-flash'); f.innerHTML = ico(d); f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); };
  const toggle = () => {
    if (v.paused || v.ended) { v.play().catch(() => {}); flash(P.play); } else { v.pause(); flash(P.pause); }
  };

  v.addEventListener('play', () => { paint(); show(); });
  v.addEventListener('pause', () => { paint(); show(); });
  v.addEventListener('ended', () => { paint(); show(); });
  v.addEventListener('volumechange', paint);
  ['timeupdate', 'durationchange', 'progress', 'loadedmetadata'].forEach(t => v.addEventListener(t, progress));
  // Google sometimes refuses the file (for a while, to a busy network): then Drive's own player, which always works
  let gone = false;
  const fallback = () => { if (gone) return; gone = true; clearTimeout(slowT); driveFrame(host, id, label); };
  v.addEventListener('error', fallback, { once: true });
  const slowT = setTimeout(() => { if (v.readyState < 1) fallback(); }, 9000);
  v.addEventListener('loadedmetadata', () => clearTimeout(slowT), { once: true });

  // the video: a tap pauses or plays; a finger moving over it shows the controls
  let down = null;
  v.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, t: Date.now() }; });
  v.addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse' || (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8)) show();
  });
  v.addEventListener('pointerup', e => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y) > 10;
    down = null;
    if (!$b('.vp-menu').hidden) { $b('.vp-menu').hidden = true; show(); return; }
    if (!moved) toggle(); else show();
  });
  v.addEventListener('pointercancel', () => { down = null; show(); });
  v.addEventListener('contextmenu', e => e.preventDefault());

  // the progress bar: tap or drag to a place in the video
  const bar = $b('.vp-bar');
  const seekTo = x => {
    const r = bar.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (x - r.left) / r.width));
    if (v.duration) { v.currentTime = p * v.duration; progress(); }
  };
  bar.addEventListener('pointerdown', e => { e.stopPropagation(); bar.setPointerCapture(e.pointerId); bar.classList.add('drag'); seekTo(e.clientX); show(); });
  bar.addEventListener('pointermove', e => { if (bar.classList.contains('drag')) { seekTo(e.clientX); show(); } });
  const endDrag = () => { bar.classList.remove('drag'); show(); };
  bar.addEventListener('pointerup', endDrag);
  bar.addEventListener('pointercancel', endDrag);
  bar.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight') { v.currentTime = Math.min(v.duration || 0, v.currentTime + 5); show(); }
    if (e.key === 'ArrowLeft') { v.currentTime = Math.max(0, v.currentTime - 5); show(); }
  });

  // the buttons
  box.querySelector('.vp-ui').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    e.stopPropagation();
    const a = b.dataset.a;
    if (a === 'play') toggle();
    else if (a === 'mute') { v.muted = !v.muted; if (!v.muted && v.volume === 0) v.volume = 1; }
    else if (a === 'speed') { $b('.vp-menu').hidden = !$b('.vp-menu').hidden; }
    else if (a === 'full') {
      const inFull = document.fullscreenElement || document.webkitFullscreenElement;
      if (inFull) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else if (box.requestFullscreen) box.requestFullscreen().catch(() => { if (v.webkitEnterFullscreen) v.webkitEnterFullscreen(); });
      else if (box.webkitRequestFullscreen) box.webkitRequestFullscreen();
      else if (v.webkitEnterFullscreen) v.webkitEnterFullscreen(); // iPhone: the video alone goes full screen
    } else if (b.dataset.speed) {
      v.playbackRate = Number(b.dataset.speed);
      box.querySelectorAll('[data-speed]').forEach(x => x.classList.toggle('on', x === b));
      $b('.vp-menu').hidden = true;
    }
    show();
  });
  ['fullscreenchange', 'webkitfullscreenchange'].forEach(t => document.addEventListener(t, paint));

  v.src = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?alt=media&key=' + encodeURIComponent(KEY);
  paint(); progress();
  if (autoplay) v.play().catch(() => paint());
  return v;
}
