// Local tests for gas/Code.js with the fake Google services in gas/mock.js.
// Run: node test/run.js
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

function world() {
  const ctx = { console, Buffer, Intl, crypto: globalThis.crypto };
  vm.createContext(ctx);
  for (const f of ['gas/mock.js', 'gas/Code.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx, { filename: f });
  }
  ctx.GasMock.install();
  vm.runInContext('setup()', ctx);
  const call = p => JSON.parse(vm.runInContext('doPost(__req).getContent()', Object.assign(ctx, { __req: { postData: { contents: JSON.stringify(p) } } })));
  const ok = p => { const r = call(p); assert.ok(r.ok, p.action + ' failed: ' + JSON.stringify(r)); return r; };
  const err = (p, code) => { const r = call(p); assert.strictEqual(r.ok, false, p.action + ' should fail'); assert.strictEqual(r.error, code, JSON.stringify(r)); return r; };
  const prop = k => ctx.GasMock.state().props[k];
  return { ctx, call, ok, err, prop };
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('setup creates sheets, keys and folders', () => {
  const w = world();
  const names = w.ctx.GasMock.state().sheets.map(s => s.name);
  for (const n of ['אורחים', 'שירים', 'קולות', 'מגנטים', 'תמונות', 'שגיאות', 'קישורים']) assert.ok(names.includes(n), n);
  for (const k of ['DJ_KEY', 'PHOTO_KEY', 'ADMIN_KEY', 'FOLDER_COUPLE', 'FOLDER_MAGNETS', 'FOLDER_PRINTED', 'FOLDER_MAGNETS_ROOT', 'FOLDER_TEST', 'ROOT_FOLDER']) assert.ok(w.prop(k), k);
  const files = w.ctx.GasMock.state().files;
  assert.strictEqual(JSON.stringify(files[w.prop('FOLDER_PRINTED')].parents), JSON.stringify([w.prop('FOLDER_MAGNETS_ROOT')]));
  const r = w.ok({ action: 'ping' });
  assert.strictEqual(r.setup, true);
  // running setup again keeps the same folders
  const before = w.prop('FOLDER_MAGNETS');
  vm.runInContext('setup()', w.ctx);
  assert.strictEqual(w.prop('FOLDER_MAGNETS'), before);
});

test('register: same phone in any format is the same guest', () => {
  const w = world();
  const a = w.ok({ action: 'register', name: 'דנה', phone: '052-123-4567' });
  const b = w.ok({ action: 'register', name: 'דנה כהן', phone: '+972521234567' });
  assert.strictEqual(a.guestId, b.guestId);
  assert.strictEqual(a.token, b.token);
  assert.strictEqual(b.name, 'דנה כהן');
  w.err({ action: 'register', name: 'x', phone: '0521234567' }, 'bad_name');
  w.err({ action: 'register', name: 'יוסי', phone: '123' }, 'bad_phone');
  w.err({ action: 'addSong', guestId: a.guestId, token: 'wrong', title: 'x' }, 'auth');
});

test('songs: dedupe by iTunes id and by name, one vote per guest', () => {
  const w = world();
  const a = w.ok({ action: 'register', name: 'דנה', phone: '0521111111' });
  const b = w.ok({ action: 'register', name: 'יוסי', phone: '0522222222' });
  const A = { guestId: a.guestId, token: a.token };
  const B = { guestId: b.guestId, token: b.token };
  const s1 = w.ok({ action: 'addSong', ...A, title: 'תל אביב', artist: 'עומר אדם', itunesId: '123', art: 'https://is1-ssl.mzstatic.com/image/x.jpg' });
  assert.strictEqual(s1.existed, false);
  const s2 = w.ok({ action: 'addSong', ...B, title: 'Tel Aviv', artist: 'Omer Adam', itunesId: '123' });
  assert.strictEqual(s2.existed, true);
  assert.strictEqual(s2.songId, s1.songId);
  const s3 = w.ok({ action: 'addSong', ...B, title: '  תל-אביב ', artist: 'עומר  אדם' });
  assert.strictEqual(s3.songId, s1.songId, 'same name, no iTunes id');
  const s3b = w.ok({ action: 'addSong', ...B, title: 'תל אביב', artist: '' });
  assert.strictEqual(s3b.songId, s1.songId, 'same name, singer missing');
  const other = w.ok({ action: 'addSong', ...B, title: 'תל אביב', artist: 'זמר אחר' });
  assert.notStrictEqual(other.songId, s1.songId, 'same name, a different singer is a different song');
  let list = w.ok({ action: 'songs' });
  assert.strictEqual(list.songs.length, 2);
  assert.strictEqual(list.songs[0].i, '123');
  assert.deepStrictEqual(list.songs[0].vs.sort(), [a.guestId, b.guestId].sort());
  assert.ok(list.songs[0].art.startsWith('https://is1-ssl.mzstatic.com/'));
  // un-vote and vote again
  w.ok({ action: 'vote', ...B, songId: s1.songId, on: false });
  w.ok({ action: 'vote', ...B, songId: s1.songId, on: true });
  w.ok({ action: 'vote', ...B, songId: s1.songId, on: true });
  list = w.ok({ action: 'songs' });
  assert.strictEqual(list.songs[0].vs.length, 2);
  w.err({ action: 'vote', ...B, songId: 'nope', on: true }, 'no_song');
  w.err({ action: 'vote', ...B, songId: other.songId, on: false }, 'own_song');
  // art from another host is dropped
  const s4 = w.ok({ action: 'addSong', ...A, title: 'שיר אחר', art: 'https://evil.example/x.jpg' });
  list = w.ok({ action: 'songs' });
  assert.strictEqual(list.songs.find(s => s.id === s4.songId).art, '');
});

test('songs: limit of open requests, DJ decisions and closing', () => {
  const w = world();
  const a = w.ok({ action: 'register', name: 'דנה', phone: '0521111111' });
  const A = { guestId: a.guestId, token: a.token };
  const ids = ['א', 'ב', 'ג'].map(t => w.ok({ action: 'addSong', ...A, title: 'שיר ' + t }).songId);
  w.err({ action: 'addSong', ...A, title: 'שיר ד' }, 'too_many_songs');
  const key = w.prop('DJ_KEY');
  w.err({ action: 'djSet', key: 'bad', songId: ids[0], status: 'approved' }, 'auth');
  w.ok({ action: 'djSet', key, songId: ids[0], status: 'approved' });
  w.ok({ action: 'djSet', key, songId: ids[1], status: 'rejected' });
  w.ok({ action: 'addSong', ...A, title: 'שיר ד' }); // two decided, so there is room again
  const list = w.ok({ action: 'songs' });
  assert.strictEqual(list.songs.find(s => s.id === ids[0]).s, 'approved');
  assert.strictEqual(list.songs.find(s => s.id === ids[1]).s, 'rejected');
  const dj = w.ok({ action: 'djList', key });
  assert.strictEqual(dj.songs.length, 4);
  assert.deepStrictEqual(dj.songs[0].voters, ['דנה']);
  assert.strictEqual(dj.songs[0].by, 'דנה');
  w.ok({ action: 'djOpen', key, open: false });
  w.err({ action: 'addSong', ...A, title: 'עוד שיר' }, 'songs_closed');
  assert.strictEqual(w.ok({ action: 'songs' }).open, false);
  w.ok({ action: 'djOpen', key, open: true });
});

function directUpload(w, G, kind, extra) {
  const st = w.ok({ action: 'startUpload', ...G, kind, name: 'IMG_1.HEIC', size: 3000000, mime: 'image/jpeg', origin: 'https://noam1368.github.io' });
  const file = w.ctx.GasMock.completeSession(st.sessionUrl);
  return w.ok({ action: 'finishUpload', ...G, uploadId: st.uploadId, fileId: file.id, ...(extra || {}) });
}

test('upload direct: session, file in the right folder, idempotent finish', () => {
  const w = world();
  const a = w.ok({ action: 'register', name: 'דנה', phone: '0521111111' });
  const G = { guestId: a.guestId, token: a.token };
  const st = w.ok({ action: 'startUpload', ...G, kind: 'couple', name: 'IMG_1.JPG', size: 1234, mime: 'image/jpeg', origin: 'https://noam1368.github.io' });
  assert.ok(st.sessionUrl.startsWith('https://mock.upload/'));
  assert.ok(/_דנה_[0-9a-f]{4}\.jpg$/.test(st.fileName), st.fileName);
  const ses = Object.values(w.ctx.GasMock.state().sessions)[0];
  assert.strictEqual(ses.origin, 'https://noam1368.github.io');
  assert.strictEqual(JSON.stringify(ses.meta.parents), JSON.stringify([w.prop('FOLDER_COUPLE')]));
  const f = w.ctx.GasMock.completeSession(st.sessionUrl);
  const fin = w.ok({ action: 'finishUpload', ...G, uploadId: st.uploadId, fileId: f.id });
  assert.strictEqual(fin.kind, 'couple');
  assert.strictEqual(fin.size, 1234);
  const again = w.ok({ action: 'finishUpload', ...G, uploadId: st.uploadId, fileId: f.id });
  assert.strictEqual(again.id, fin.id);
  const rows = w.ctx.GasMock.state().sheets.find(s => s.name === 'תמונות').data.filter(r => r[0]);
  assert.strictEqual(rows.length, 2, 'header + one photo');
  // an unknown origin still gets a session, without Origin
  w.ok({ action: 'startUpload', ...G, kind: 'couple', name: 'a.png', size: 10, mime: 'image/png', origin: 'https://evil.example' });
  assert.strictEqual(Object.values(w.ctx.GasMock.state().sessions)[1].origin, '');
  w.err({ action: 'startUpload', ...G, kind: 'couple', name: 'a.pdf', size: 10, mime: 'application/pdf' }, 'bad_type');
  w.err({ action: 'startUpload', ...G, kind: '__proto__', name: 'a.jpg', size: 10, mime: 'image/jpeg' }, 'bad_kind');
  w.err({ action: 'startUpload', ...G, kind: 'couple', name: 'a.jpg', size: 999999999, mime: 'image/jpeg' }, 'bad_size');
  const heic = w.ok({ action: 'startUpload', ...G, kind: 'couple', name: 'IMG_9.HEIC', size: 10, mime: '' });
  assert.ok(heic.fileName.endsWith('.heic'));
});

test('upload: browser could not read the answer, finish finds the file by name', () => {
  const w = world();
  const a = w.ok({ action: 'register', name: 'דנה', phone: '0521111111' });
  const G = { guestId: a.guestId, token: a.token };
  const st = w.ok({ action: 'startUpload', ...G, kind: 'magnet', name: 'x.jpg', size: 500, mime: 'image/jpeg' });
  w.err({ action: 'finishUpload', ...G, uploadId: st.uploadId }, 'not_found');
  w.ctx.GasMock.completeSession(st.sessionUrl);
  const fin = w.ok({ action: 'finishUpload', ...G, uploadId: st.uploadId });
  assert.strictEqual(fin.kind, 'magnet');
});

test('upload via the script in chunks (backup path)', () => {
  const w = world();
  const a = w.ok({ action: 'register', name: 'דנה', phone: '0521111111' });
  const G = { guestId: a.guestId, token: a.token };
  const size = 2 * 1572864 + 1000;
  const st = w.ok({ action: 'startUpload', ...G, kind: 'couple', name: 'big.jpg', size, mime: 'image/jpeg' });
  const chunk = n => Buffer.alloc(n, 7).toString('base64');
  let r = w.ok({ action: 'uploadChunk', ...G, uploadId: st.uploadId, offset: 0, data: chunk(1572864) });
  assert.deepStrictEqual([r.done, r.next], [false, 1572864]);
  r = w.ok({ action: 'uploadChunk', ...G, uploadId: st.uploadId, offset: r.next, data: chunk(1572864) });
  r = w.ok({ action: 'uploadChunk', ...G, uploadId: st.uploadId, offset: r.next, data: chunk(1000) });
  assert.strictEqual(r.done, true);
  const fin = w.ok({ action: 'finishUpload', ...G, uploadId: st.uploadId, fileId: r.fileId, mode: 'proxy' });
  assert.strictEqual(fin.size, size);
  w.err({ action: 'uploadChunk', ...G, uploadId: 'nope', offset: 0, data: chunk(10) }, 'expired');
});

test('magnets: 3 waiting per guest, fair queue, ready status, photographer', () => {
  const w = world();
  const g = ['דנה', 'יוסי', 'רוני'].map((n, i) => {
    const r = w.ok({ action: 'register', name: n, phone: '052000000' + i });
    return { guestId: r.guestId, token: r.token };
  });
  const thumb = 'data:image/jpeg;base64,' + Buffer.from('thumb').toString('base64');
  const up = G => directUpload(w, G, 'magnet', { thumb }).id;
  const tick = () => { const t = Date.now(); while (Date.now() === t) { /* distinct timestamps */ } };
  const d1 = up(g[0]); tick();
  const d2 = up(g[0]); tick();
  const d3 = up(g[0]); tick();
  w.err({ action: 'startUpload', ...g[0], kind: 'magnet', name: 'x.jpg', size: 10, mime: 'image/jpeg' }, 'too_many_magnets');
  const y1 = up(g[1]); tick();
  const r1 = up(g[2]); tick();
  const key = w.prop('PHOTO_KEY');
  let ph = w.ok({ action: 'phList', key });
  assert.deepStrictEqual(ph.queue.map(m => m.id), [d1, y1, r1, d2, d3]);
  assert.strictEqual(ph.queue[0].thumb, thumb);
  assert.strictEqual(ph.queue[0].name, 'דנה');
  // thumbnails the screen already has are not sent again
  ph = w.ok({ action: 'phList', key, known: [d1, y1] });
  assert.strictEqual(ph.queue[0].thumb, undefined);
  assert.strictEqual(ph.queue[2].thumb, thumb);
  let me = w.ok({ action: 'myStatus', ...g[1] });
  assert.deepStrictEqual(me.magnets.map(m => [m.s, m.pos]), [['waiting', 2]]);
  const fileOf = id => w.ok({ action: 'phList', key }).queue.concat(w.ok({ action: 'phList', key }).printed).find(m => m.id === id).fileId;
  const d1file = fileOf(d1);
  const parentOf = f => JSON.stringify(w.ctx.GasMock.state().files[f].parents);
  assert.strictEqual(parentOf(d1file), JSON.stringify([w.prop('FOLDER_MAGNETS')]));
  assert.strictEqual(w.ok({ action: 'phSet', key, id: d1, status: 'printed' }).moved, true);
  assert.strictEqual(parentOf(d1file), JSON.stringify([w.prop('FOLDER_PRINTED')]), 'printed magnet moves to the printed folder');
  assert.strictEqual(w.ok({ action: 'phSet', key, id: d1, status: 'printed' }).moved, true, 'marking twice is fine');
  w.ok({ action: 'phSet', key, id: y1, status: 'printed' });
  me = w.ok({ action: 'myStatus', ...g[1] });
  assert.deepStrictEqual(me.magnets.map(m => [m.s, m.pos]), [['printed', 0]]);
  // Dana's second has waited longer than Roni's first, so it is next; her third comes after Roni's
  me = w.ok({ action: 'myStatus', ...g[0] });
  assert.deepStrictEqual(me.magnets.map(m => [m.s, m.pos]), [['printed', 0], ['waiting', 1], ['waiting', 3]]);
  // a printed one makes room again
  w.ok({ action: 'startUpload', ...g[0], kind: 'magnet', name: 'x.jpg', size: 10, mime: 'image/jpeg' });
  ph = w.ok({ action: 'phList', key });
  assert.deepStrictEqual(ph.printed.map(m => m.id).sort(), [d1, y1].sort());
  w.ok({ action: 'phSet', key, id: d1, status: 'waiting' });
  assert.strictEqual(w.ok({ action: 'phList', key }).queue[0].id, d1);
  assert.strictEqual(parentOf(d1file), JSON.stringify([w.prop('FOLDER_MAGNETS')]), 'and back when returned to the queue');
  w.err({ action: 'phList', key: 'bad' }, 'auth');
  w.ok({ action: 'phOpen', key, open: false });
  w.err({ action: 'startUpload', ...g[1], kind: 'magnet', name: 'x.jpg', size: 10, mime: 'image/jpeg' }, 'magnets_closed');
});

test('hearts: the requester cannot heart or un-heart their own song', () => {
  const w = world();
  const a = w.ok({ action: 'register', name: 'דנה', phone: '0521111111' });
  const b = w.ok({ action: 'register', name: 'יוסי', phone: '0522222222' });
  const s = w.ok({ action: 'addSong', guestId: a.guestId, token: a.token, title: 'שמש' });
  w.err({ action: 'vote', guestId: a.guestId, token: a.token, songId: s.songId, on: false }, 'own_song');
  w.err({ action: 'vote', guestId: a.guestId, token: a.token, songId: s.songId, on: true }, 'own_song');
  w.ok({ action: 'vote', guestId: b.guestId, token: b.token, songId: s.songId, on: true });
  const list = w.ok({ action: 'songs' });
  assert.strictEqual(list.songs[0].vs.length, 2, 'the requester counts once, plus one heart');
  assert.strictEqual(list.songs[0].g, a.guestId);
});

test('photographer: batch printed, full file in chunks, thumbnails from Drive', () => {
  const w = world();
  const key = w.prop('PHOTO_KEY');
  const g = ['דנה', 'יוסי'].map((n, i) => { const r = w.ok({ action: 'register', name: n, phone: '052000000' + i }); return { guestId: r.guestId, token: r.token }; });
  const st = w.ok({ action: 'startUpload', ...g[0], kind: 'magnet', name: 'big.jpg', size: 5000000, mime: 'image/jpeg' });
  const f = w.ctx.GasMock.completeSession(st.sessionUrl);
  const big = w.ok({ action: 'finishUpload', ...g[0], uploadId: st.uploadId, fileId: f.id }).id; // no thumb from the phone
  const small = directUpload(w, g[1], 'magnet').id;
  // full file: two chunks, right total, bytes as Drive has them
  let r = w.ok({ action: 'phFile', key, id: big, offset: 0 });
  assert.deepStrictEqual([r.total, r.size, r.mime], [5000000, 3145728, 'image/jpeg']);
  assert.ok(r.name.endsWith('.jpg'));
  const first = Buffer.from(r.data, 'base64');
  assert.strictEqual(first.length, 3145728);
  assert.strictEqual(first[300], 300 % 251);
  r = w.ok({ action: 'phFile', key, id: big, offset: 3145728 });
  assert.strictEqual(r.size, 5000000 - 3145728);
  w.err({ action: 'phFile', key: 'bad', id: big }, 'auth');
  w.err({ action: 'phFile', key, id: 'nope' }, 'no_magnet');
  // thumbnails: none from Drive yet, then Drive has one
  let q = w.ok({ action: 'phList', key }).queue;
  assert.strictEqual(q.find(m => m.id === big).thumb, undefined);
  w.ctx.GasMock.thumbs = true;
  vm.runInContext("CacheService.getScriptCache().remove('thno_" + big + "')", w.ctx);
  q = w.ok({ action: 'phList', key }).queue;
  assert.ok(String(q.find(m => m.id === big).thumb).startsWith('data:image/jpeg;base64,'), 'thumbnail made from Drive');
  // batch printed
  const out = w.ok({ action: 'phSet', key, ids: [big, small, 'nope'], status: 'printed' });
  assert.deepStrictEqual([out.count, out.moved], [2, true]);
  const ph = w.ok({ action: 'phList', key });
  assert.deepStrictEqual([ph.queue.length, ph.printed.length], [0, 2]);
  w.err({ action: 'phSet', key, ids: ['nope'], status: 'printed' }, 'no_magnet');
});

test('clearTestData forgets guests even if they are still in the cache', () => {
  const w = world();
  const a = w.ok({ action: 'register', name: 'דנה', phone: '0521111111' });
  const A = { guestId: a.guestId, token: a.token };
  w.ok({ action: 'addSong', ...A, title: 'שיר' });
  vm.runInContext('clearTestData()', w.ctx);
  w.err({ action: 'addSong', ...A, title: 'שיר' }, 'auth');
  assert.strictEqual(w.ok({ action: 'songs' }).songs.length, 0);
  const b = w.ok({ action: 'register', name: 'דנה', phone: '0521111111' });
  assert.notStrictEqual(b.guestId, a.guestId);
});

test('stats and unknown actions', () => {
  const w = world();
  w.err({ action: 'nope' }, 'unknown_action');
  w.err({ action: 'constructor' }, 'unknown_action');
  w.err({ action: 'stats', key: 'x' }, 'auth');
  assert.strictEqual(w.ok({ action: 'stats', key: w.prop('ADMIN_KEY') }).guests, 0);
  const g = JSON.parse(vm.runInContext('doGet({parameter:{}}).getContent()', w.ctx));
  assert.strictEqual(g.ok, true);
});

let failed = 0;
for (const t of tests) {
  try { t.fn(); console.log('ok   ', t.name); } catch (e) { failed++; console.log('FAIL ', t.name, '\n     ', e.message); }
}
console.log(failed ? failed + ' failed' : 'all ' + tests.length + ' passed');
process.exit(failed ? 1 : 0);
