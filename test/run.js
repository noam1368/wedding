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
  for (const n of ['אורחים', 'שירים', 'קולות', 'מגנטים', 'תמונות', 'ברכות', 'שגיאות', 'קישורים']) assert.ok(names.includes(n), n);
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

test('songs: up to 3 waiting for the DJ at a time', () => {
  const w = world();
  const a = w.ok({ action: 'register', name: 'דנה', phone: '0521111111' });
  const A = { guestId: a.guestId, token: a.token };
  const ids = ['א', 'ב', 'ג'].map(t => w.ok({ action: 'addSong', ...A, title: 'שיר ' + t }).songId);
  w.err({ action: 'addSong', ...A, title: 'שיר ד' }, 'too_many_songs');
  assert.strictEqual(w.ok({ action: 'songs' }).max, 3);
  w.ok({ action: 'djSet', key: w.prop('DJ_KEY'), songId: ids[0], status: 'played' });
  w.ok({ action: 'addSong', ...A, title: 'שיר ד' }); // a played song frees its place
  w.err({ action: 'addSong', ...A, title: 'שיר ה' }, 'too_many_songs');
  w.ok({ action: 'unsong', ...A, songId: ids[1] });
  w.ok({ action: 'addSong', ...A, title: 'שיר ה' }); // and so does a removed one
});

test('gallery: only photos the guest chose to share, newest first, not hidden ones', () => {
  const w = world();
  const g = w.ok({ action: 'register', name: 'דנה', phone: '0521111111' });
  const G = { guestId: g.guestId, token: g.token };
  const send = (name, share, mime) => {
    const st = w.ok({ action: 'startUpload', ...G, kind: 'couple', name, size: 1000, mime: mime || 'image/jpeg' });
    const f = w.ctx.GasMock.completeSession(st.sessionUrl);
    return w.ok({ action: 'finishUpload', ...G, uploadId: st.uploadId, fileId: f.id, share });
  };
  send('a.jpg', false);
  const b = send('b.jpg', true);
  const c = send('c.mov', true, 'video/quicktime');
  let list = w.ok({ action: 'gallery' }).items;
  assert.deepStrictEqual(list.map(x => x.f), [c.fileId, b.fileId]);
  assert.strictEqual(list[0].v, 1);
  // Noam and Moriel hide one in the sheet
  vm.runInContext("(function(){ const r = rows('photos').find(x => x.fileId === '" + b.fileId + "'); r.status = 'hidden'; setRow('photos', r); cacheDel('gallery'); })()", w.ctx);
  list = w.ok({ action: 'gallery' }).items;
  assert.deepStrictEqual(list.map(x => x.f), [c.fileId]);
});
test('magnets: the third one goes in, the fourth waits; a failed upload on a phone is logged', () => {
  const w = world();
  const g = w.ok({ action: 'register', name: 'נועם', phone: '0521234567' });
  const G = { guestId: g.guestId, token: g.token };
  const send = name => {
    const st = w.ok({ action: 'startUpload', ...G, kind: 'magnet', name, size: 900000, mime: 'image/jpeg' });
    const f = w.ctx.GasMock.completeSession(st.sessionUrl);
    return w.ok({ action: 'finishUpload', ...G, uploadId: st.uploadId, fileId: f.id });
  };
  send('1.jpg'); send('2.jpg'); send('3.jpg');
  const st = w.ok({ action: 'myStatus', ...G });
  assert.strictEqual(st.magnets.filter(m => m.s === 'waiting').length, 3);
  assert.strictEqual(st.maxWaiting, 3);
  assert.strictEqual(w.call({ action: 'startUpload', ...G, kind: 'magnet', name: '4.jpg', size: 900000, mime: 'image/jpeg' }).error, 'too_many_magnets');
  assert.strictEqual(w.ok({ action: 'clientError', ...G, where: 'magnet', code: 'file_unreadable', msg: 'x', size: 5, mime: 'image/jpeg' }).logged, true);
  const log = vm.runInContext("rows('log')", w.ctx);
  assert.ok(log.some(r => r.action === 'phone:magnet' && /file_unreadable/.test(r.error)));
});
test('resetAll: empty tables, uploads go to the trash, print files stay, phones see a new gen', () => {
  const w = world();
  const g = w.ok({ action: 'register', name: 'נועם', phone: '0521234567' });
  const G = { guestId: g.guestId, token: g.token };
  const gen0 = w.ok({ action: 'ping' }).gen;
  const st = w.ok({ action: 'startUpload', ...G, kind: 'couple', name: 'a.jpg', size: 1000, mime: 'image/jpeg' });
  const f = w.ctx.GasMock.completeSession(st.sessionUrl);
  w.ok({ action: 'finishUpload', ...G, uploadId: st.uploadId, fileId: f.id, share: true });
  w.ok({ action: 'addSong', ...G, title: 'שיר' });
  const out = vm.runInContext('resetAll()', w.ctx);
  assert.strictEqual(out.FOLDER_COUPLE, 1);
  assert.notStrictEqual(w.ok({ action: 'ping' }).gen, gen0);
  assert.strictEqual(w.call({ action: 'myStatus', ...G }).error, 'auth');
  assert.strictEqual(w.ok({ action: 'gallery' }).items.length, 0);
  assert.strictEqual(w.ok({ action: 'songs' }).songs.length, 0);
  assert.strictEqual(vm.runInContext("rows('photos').length", w.ctx), 0);
});
test('book: a guest edits only their own blessing', () => {
  const w = world();
  const a = w.ok({ action: 'register', name: 'דנה', phone: '0521111111' });
  const b = w.ok({ action: 'register', name: 'יוסי', phone: '0522222222' });
  const A = { guestId: a.guestId, token: a.token }, B = { guestId: b.guestId, token: b.token };
  const r = w.ok({ action: 'bless', ...A, slot: 0, text: 'מזל טוב', font: 'frank' });
  w.ok({ action: 'rebless', ...A, id: r.id, text: 'מזל טוב!!\nאוהבים', font: 'playpen,frank', signature: 'דנה ויוסי' });
  const it = w.ok({ action: 'book' }).items.find(x => x.id === r.id);
  assert.strictEqual(it.t, 'מזל טוב!!\nאוהבים'); assert.strictEqual(it.f, 'playpen,frank'); assert.strictEqual(it.n, 'דנה ויוסי'); assert.strictEqual(it.s, 0);
  w.err({ action: 'rebless', ...B, id: r.id, text: 'שלי עכשיו' }, 'no_blessing');
  w.err({ action: 'rebless', ...A, id: r.id, text: '' }, 'empty');
});
test('a stuck lock: songs, magnets and the DJ still work, a blessing waits', () => {
  const w = world();
  const g = w.ok({ action: 'register', name: 'דנה', phone: '0521111111' });
  const G = { guestId: g.guestId, token: g.token };
  w.ctx.GasMock.lockStuck = true;
  const s = w.ok({ action: 'addSong', ...G, title: 'שיר בזמן תקיעה' });
  const st = w.ok({ action: 'startUpload', ...G, kind: 'magnet', name: 'a.jpg', size: 1000, mime: 'image/jpeg' });
  const f = w.ctx.GasMock.completeSession(st.sessionUrl);
  w.ok({ action: 'finishUpload', ...G, uploadId: st.uploadId, fileId: f.id });
  w.ok({ action: 'djSet', key: w.prop('DJ_KEY'), songId: s.songId, status: 'played' });
  assert.strictEqual(w.call({ action: 'bless', ...G, slot: 0, text: 'מזל טוב' }).error, 'busy');
  w.ctx.GasMock.lockStuck = false;
  assert.strictEqual(w.ok({ action: 'myStatus', ...G }).magnets.length, 1);
  assert.strictEqual(w.ok({ action: 'songs' }).songs.find(x => x.id === s.songId).s, 'played');
});
test('removing a song empties its row and keeps the other rows in place', () => {
  const w = world();
  const g = w.ok({ action: 'register', name: 'דנה', phone: '0521111111' });
  const G = { guestId: g.guestId, token: g.token };
  const a = w.ok({ action: 'addSong', ...G, title: 'ראשון' }), b = w.ok({ action: 'addSong', ...G, title: 'שני' });
  w.ok({ action: 'unsong', ...G, songId: a.songId });
  w.ok({ action: 'djSet', key: w.prop('DJ_KEY'), songId: b.songId, status: 'approved' });
  const list = w.ok({ action: 'songs' }).songs;
  assert.deepStrictEqual(list.map(x => x.t + ':' + x.s), ['שני:approved']);
  const c = w.ok({ action: 'addSong', ...G, title: 'שלישי' });
  assert.strictEqual(w.ok({ action: 'songs' }).songs.length, 2, c.songId);
});
test('book: a long blessing takes a whole free page', () => {
  const w = world();
  const g = [1, 2, 3].map(i => w.ok({ action: 'register', name: 'אורח ' + i, phone: '052100000' + i }));
  const C = x => ({ guestId: x.guestId, token: x.token });
  w.ok({ action: 'bless', ...C(g[0]), slot: 1, text: 'קצרה' });                 // page 1, second place
  const long = 'א'.repeat(300);
  const a = w.ok({ action: 'bless', ...C(g[1]), slot: 0, text: long });        // page 1 is half taken: next page
  assert.strictEqual(a.slot, 2);
  const b = w.ok({ action: 'bless', ...C(g[2]), slot: 3, text: 'עוד קצרה' });  // the long one holds place 3 too: the next free one
  assert.strictEqual(b.slot, 4);
  assert.strictEqual(b.moved, true);
  const c = w.ok({ action: 'bless', ...C(g[2]), slot: 0, text: 'שלישית' });
  assert.strictEqual(c.slot, 0);
});


test('songs: a guest removes a request of theirs while it waits for the DJ', () => {
  const w = world();
  const a = w.ok({ action: 'register', name: 'דנה', phone: '0521111111' });
  const b = w.ok({ action: 'register', name: 'יוסי', phone: '0522222222' });
  const A = { guestId: a.guestId, token: a.token };
  const B = { guestId: b.guestId, token: b.token };
  const s1 = w.ok({ action: 'addSong', ...A, title: 'שיר אחד' });
  const s2 = w.ok({ action: 'addSong', ...A, title: 'שיר שני' });
  w.ok({ action: 'vote', ...B, songId: s1.songId, on: true });
  w.err({ action: 'unsong', ...B, songId: s1.songId }, 'not_yours');
  assert.strictEqual(w.ok({ action: 'unsong', ...A, songId: s1.songId }).existed, true);
  assert.strictEqual(w.ok({ action: 'unsong', ...A, songId: s1.songId }).existed, false); // a second tap
  let list = w.ok({ action: 'songs' });
  assert.deepStrictEqual(list.songs.map(s => s.id), [s2.songId]);
  assert.strictEqual(w.ctx.GasMock.state().sheets.find(x => x.name === 'קולות').data.filter(r => r[0] === s1.songId).length, 0, 'its hearts are gone');
  w.ok({ action: 'djSet', key: w.prop('DJ_KEY'), songId: s2.songId, status: 'approved' });
  w.err({ action: 'unsong', ...A, songId: s2.songId }, 'decided');
});


test('songs: played songs, asking again, and the name of who asked', () => {
  const w = world();
  const a = w.ok({ action: 'register', name: 'דנה', phone: '0521111111' });
  const b = w.ok({ action: 'register', name: 'יוסי', phone: '0522222222' });
  const A = { guestId: a.guestId, token: a.token };
  const B = { guestId: b.guestId, token: b.token };
  const s1 = w.ok({ action: 'addSong', ...A, title: 'מלכת הדור' });
  assert.strictEqual(w.ok({ action: 'songs' }).songs[0].n, 'דנה');
  w.ok({ action: 'djSet', key: w.prop('DJ_KEY'), songId: s1.songId, status: 'played' });
  assert.strictEqual(w.ok({ action: 'songs' }).songs[0].s, 'played');
  w.err({ action: 'addSong', ...B, title: 'מלכת הדור' }, 'already_played');
  w.err({ action: 'vote', ...B, songId: s1.songId, on: true }, 'played');
  w.err({ action: 'djSet', key: w.prop('DJ_KEY'), songId: s1.songId, status: 'weird' }, 'bad_status');
  // a sheet made before "played" existed: its status list is brought up to date on the first decision
  vm.runInContext("PropertiesService.getScriptProperties().deleteProperty('RULES_V'); setupTable(SpreadsheetApp.getActiveSpreadsheet(), 'songs')", w.ctx);
  vm.runInContext("TABLES.songs.status = ['pending', 'approved', 'rejected']; setupTable(SpreadsheetApp.getActiveSpreadsheet(), 'songs'); TABLES.songs.status = ['pending', 'approved', 'rejected', 'played']", w.ctx);
  const s2 = w.ok({ action: 'addSong', ...B, title: 'שיר ישן' });
  w.ok({ action: 'djSet', key: w.prop('DJ_KEY'), songId: s2.songId, status: 'played' });

});

test('songs: DJ decisions and closing', () => {
  const w = world();
  const a = w.ok({ action: 'register', name: 'דנה', phone: '0521111111' });
  const A = { guestId: a.guestId, token: a.token };
  const ids = ['א', 'ב', 'ג'].map(t => w.ok({ action: 'addSong', ...A, title: 'שיר ' + t }).songId);
  w.err({ action: 'addSong', ...A, title: 'שיר ד' }, 'too_many_songs');
  const key = w.prop('DJ_KEY');
  w.err({ action: 'djSet', key: 'bad', songId: ids[0], status: 'approved' }, 'auth');
  w.ok({ action: 'djSet', key, songId: ids[0], status: 'approved' });
  w.ok({ action: 'djSet', key, songId: ids[1], status: 'rejected' });
  w.ok({ action: 'djSet', key, songId: ids[2], status: 'rejected' });
  w.ok({ action: 'addSong', ...A, title: 'שיר ד' }); // a rejected song does not count, so there is room again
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
  // videos for the couple: up to 200MB on the evening, a magnet must stay a photo
  const mov = w.ok({ action: 'startUpload', ...G, kind: 'couple', name: 'IMG_5.MOV', size: 150 * 1048576, mime: 'video/quicktime' });
  assert.ok(mov.fileName.endsWith('.mov'));
  // during the wedding a 250MB video is too big; from 28.12 02:00 the limit is 300MB, so it is accepted
  if (Date.now() < Date.parse('2026-12-28T00:00:00Z')) w.err({ action: 'startUpload', ...G, kind: 'couple', name: 'IMG_6.MOV', size: 250 * 1048576, mime: 'video/quicktime' }, 'bad_size');
  else w.ok({ action: 'startUpload', ...G, kind: 'couple', name: 'IMG_6.MOV', size: 250 * 1048576, mime: 'video/quicktime' });
  w.err({ action: 'startUpload', ...G, kind: 'magnet', name: 'IMG_7.MOV', size: 10, mime: 'video/quicktime' }, 'bad_type');
  // from the morning after: up to 300MB
  vm.runInContext("CFG.VIDEO_FREE_FROM = '2000-01-01T00:00:00Z'", w.ctx);
  w.ok({ action: 'startUpload', ...G, kind: 'couple', name: 'IMG_6.MOV', size: 250 * 1048576, mime: 'video/quicktime' });
  w.err({ action: 'startUpload', ...G, kind: 'couple', name: 'IMG_8.MOV', size: 350 * 1048576, mime: 'video/quicktime' }, 'bad_size');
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
  // the page can ask for a bigger piece, so most pictures come in one request
  const whole = w.ok({ action: 'phFile', key, id: big, offset: 0, size: 20 * 1048576 });
  assert.strictEqual(whole.size, whole.total);
  assert.strictEqual(w.ok({ action: 'phFile', key, id: big, offset: 0, size: 999999999 }).size, whole.total, 'capped, still whole');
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

test('a guest cancels a magnet only while it waits and the photographer has not downloaded it', () => {
  const w = world();
  const key = w.prop('PHOTO_KEY');
  const r = w.ok({ action: 'register', name: 'דנה', phone: '0531111111' });
  const g = { guestId: r.guestId, token: r.token };
  const o = w.ok({ action: 'register', name: 'יוסי', phone: '0532222222' });
  const a = directUpload(w, g, 'magnet').id, b = directUpload(w, g, 'magnet').id, c = directUpload(w, g, 'magnet').id;
  w.err({ action: 'unmagnet', guestId: o.guestId, token: o.token, id: a }, 'not_yours');
  assert.strictEqual(w.ok({ action: 'unmagnet', ...g, id: a }).existed, true);
  assert.strictEqual(w.ok({ action: 'unmagnet', ...g, id: a }).existed, false, 'a double tap is fine');
  w.ok({ action: 'phGot', key, ids: [b] });
  let st = w.ok({ action: 'myStatus', ...g });
  assert.deepStrictEqual(st.magnets.map(m => [m.id, m.prep]), [[b, true], [c, false]]);
  w.err({ action: 'unmagnet', ...g, id: b }, 'in_progress');
  w.ok({ action: 'phSet', key, id: c, status: 'printed' });
  w.err({ action: 'unmagnet', ...g, id: c }, 'printed');
  assert.deepStrictEqual(w.ok({ action: 'phList', key }).queue.map(m => m.id), [b]);
});

test('feedback: with or without signing up, kept in its own sheet, not cleared by the reset', () => {
  const w = world();
  const r = w.ok({ action: 'register', name: 'דנה', phone: '0530000009' });
  w.ok({ action: 'feedback', guestId: r.guestId, token: r.token, kind: 'bug', text: 'הכפתור לא נלחץ', page: 'book', ua: 'test' });
  w.ok({ action: 'feedback', kind: 'idea', text: 'אפשר גם קריוקי?', name: 'יוסי' });
  w.err({ action: 'feedback', kind: 'idea', text: '   ' }, 'bad_input');
  const fb = () => vm.runInContext("rows('feedback')", w.ctx);
  const rows = fb();
  assert.strictEqual(rows.length, 2);
  assert.deepStrictEqual([rows[0].name, rows[0].kind, rows[0].text, rows[0].page], ['דנה', 'באג', 'הכפתור לא נלחץ', 'book']);
  assert.deepStrictEqual([rows[1].name, rows[1].kind, rows[1].guestId], ['יוסי', 'רעיון', '']);
  for (let i = 0; i < 9; i++) w.ok({ action: 'feedback', guestId: r.guestId, token: r.token, text: 'עוד ' + i });
  w.err({ action: 'feedback', guestId: r.guestId, token: r.token, text: 'יותר מדי' }, 'too_many');
  vm.runInContext('clearTestData()', w.ctx);
  assert.strictEqual(fb().length, 11);
});

test('photographer: "already downloaded" is kept on the server, once, and seen from every device', () => {
  const w = world();
  const key = w.prop('PHOTO_KEY');
  const g = ['דנה', 'יוסי'].map((n, i) => { const r = w.ok({ action: 'register', name: n, phone: '053000000' + i }); return { guestId: r.guestId, token: r.token }; });
  const a = directUpload(w, g[0], 'magnet').id;
  const b = directUpload(w, g[1], 'magnet').id;
  let q = w.ok({ action: 'phList', key }).queue;
  assert.deepStrictEqual(q.map(m => m.got), ['', '']);
  const r1 = w.ok({ action: 'phGot', key, ids: [a, 'nope'] });
  assert.strictEqual(r1.marked, 1);
  q = w.ok({ action: 'phList', key }).queue;
  assert.strictEqual(q.find(m => m.id === a).got, r1.at);
  assert.strictEqual(q.find(m => m.id === b).got, '');
  assert.strictEqual(w.ok({ action: 'phGot', key, ids: [a, b] }).marked, 1, 'the first time is kept');
  assert.strictEqual(w.ok({ action: 'phList', key }).queue.find(m => m.id === a).got, r1.at);
  // printing keeps the mark
  w.ok({ action: 'phSet', key, id: a, status: 'printed' });
  assert.strictEqual(w.ok({ action: 'phList', key }).printed[0].got, r1.at);
  w.err({ action: 'phGot', key: 'bad', ids: [a] }, 'auth');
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

test('blessing book: places, conflicts, media sharing, limits, hide and delete', () => {
  const w = world();
  const a = w.ok({ action: 'register', name: 'דנה', phone: '0521111111' });
  const b = w.ok({ action: 'register', name: 'יוסי', phone: '0522222222' });
  const A = { guestId: a.guestId, token: a.token };
  const B = { guestId: b.guestId, token: b.token };
  assert.strictEqual(w.ok({ action: 'book' }).items.length, 0);
  // a text blessing on place 5, with line breaks kept
  const r1 = w.ok({ action: 'bless', ...A, slot: 5, text: '  מזל טוב!\r\n\r\n\r\nשתהיו מאושרים  ', font: 'playpen', signature: 'דנה והילדים' });
  assert.strictEqual(r1.slot, 5);
  assert.strictEqual(r1.moved, false);
  let book = w.ok({ action: 'book' });
  assert.strictEqual(book.items.length, 1);
  assert.strictEqual(book.items[0].t, 'מזל טוב!\n\nשתהיו מאושרים');
  assert.strictEqual(book.items[0].f, 'playpen');
  assert.strictEqual(book.items[0].n, 'דנה והילדים');
  // a double tap does not add a second one
  assert.strictEqual(w.ok({ action: 'bless', ...A, slot: 5, text: 'מזל טוב!\n\nשתהיו מאושרים', font: 'playpen' }).existed, true);
  // someone else took place 5 a moment before: moved to the next free place after it
  const r2 = w.ok({ action: 'bless', ...B, slot: 5, text: 'אוהבים', font: 'nope' });
  assert.strictEqual(r2.slot, 6);
  assert.strictEqual(r2.moved, true);
  book = w.ok({ action: 'book' });
  assert.strictEqual(book.items.find(x => x.s === 6).f, 'frank', 'unknown font falls back');
  // no place given: the first free place in the book
  assert.strictEqual(w.ok({ action: 'bless', ...B, text: 'עוד ברכה' }).slot, 0);
  // a photo: upload to the blessings folder, then the blessing shares it with anyone who has the link
  const st = w.ok({ action: 'startUpload', ...A, kind: 'blessing', name: 'IMG_2.jpg', size: 3000, mime: 'image/jpeg' });
  const f = w.ctx.GasMock.completeSession(st.sessionUrl);
  w.ok({ action: 'finishUpload', ...A, uploadId: st.uploadId, fileId: f.id });
  assert.ok(!w.ctx.GasMock.state().files[f.id].anyone);
  const r3 = w.ok({ action: 'bless', ...A, slot: 7, text: '', fileId: f.id });
  assert.ok(w.ctx.GasMock.state().files[f.id].anyone, 'shared after the blessing');
  book = w.ok({ action: 'book' });
  const withPic = book.items.find(x => x.id === r3.id);
  assert.strictEqual(withPic.m, f.id);
  assert.strictEqual(withPic.mt, 'image');
  // someone else's file cannot be attached
  w.err({ action: 'bless', ...B, slot: 9, text: 'x', fileId: f.id }, 'no_file');
  // a video is allowed only for the book, and up to 150MB
  const v = w.ok({ action: 'startUpload', ...B, kind: 'blessing', name: 'IMG_3.MOV', size: 80 * 1048576, mime: 'video/quicktime' });
  assert.ok(v.fileName.endsWith('.mov'), v.fileName);
  const vf = w.ctx.GasMock.completeSession(v.sessionUrl);
  w.ok({ action: 'finishUpload', ...B, uploadId: v.uploadId, fileId: vf.id });
  w.err({ action: 'startUpload', ...B, kind: 'magnet', name: 'a.mov', size: 10, mime: 'video/quicktime' }, 'bad_type'); // a magnet is always a photo
  w.err({ action: 'startUpload', ...B, kind: 'blessing', name: 'a.mov', size: 201 * 1048576, mime: 'video/quicktime' }, 'bad_size');
  w.err({ action: 'startUpload', ...B, kind: 'blessing', name: 'a.jpg', size: 41 * 1048576, mime: 'image/jpeg' }, 'bad_size');
  // 3 per phone (B already has 2)
  const r4 = w.ok({ action: 'bless', ...B, slot: 10, text: 'סרטון', fileId: vf.id });
  assert.strictEqual(w.ok({ action: 'book' }).items.find(x => x.id === r4.id).mt, 'video');
  w.err({ action: 'bless', ...B, slot: 11, text: 'רביעית' }, 'too_many_blessings');
  w.err({ action: 'bless', ...A, slot: 12, text: '   ' }, 'empty');
  // delete your own only; a deleted place is free again and does not count
  w.err({ action: 'unbless', ...A, id: r2.id }, 'no_blessing');
  w.ok({ action: 'unbless', ...B, id: r2.id });
  assert.ok(!w.ok({ action: 'book' }).items.some(x => x.id === r2.id));
  assert.strictEqual(w.ok({ action: 'bless', ...B, slot: 6, text: 'במקום' }).slot, 6);
  // hidden in the sheet by the couple: not shown in the book
  const sh = w.ctx.GasMock.state().sheets.find(s => s.name === 'ברכות');
  const row = sh.data.find(r => r[0] === r1.id);
  row[10] = 'hidden';
  w.ctx.GasMock.state().cache = {};
  assert.ok(!w.ok({ action: 'book' }).items.some(x => x.id === r1.id));
  // a sheet that is missing (older install) is created on first use
  w.ctx.GasMock.state().sheets = w.ctx.GasMock.state().sheets.filter(s => s.name !== 'ברכות');
  w.ctx.GasMock.state().cache = {};
  assert.strictEqual(w.ok({ action: 'book' }).items.length, 0);
  assert.ok(w.ctx.GasMock.state().sheets.some(s => s.name === 'ברכות'));
});

test('blessing book: a long book is cached in parts', () => {
  const w = world();
  const people = [];
  for (let i = 0; i < 40; i++) people.push(w.ok({ action: 'register', name: 'אורח ' + i, phone: '05230000' + String(i).padStart(2, '0') }));
  const long = 'ברכה ארוכה מאוד '.repeat(62).slice(0, 1000);
  people.forEach((g, i) => [0, 1, 2].forEach(j => w.ok({ action: 'bless', guestId: g.guestId, token: g.token, slot: i * 3 + j, text: long + i + '-' + j })));
  const first = w.ok({ action: 'book' });
  assert.strictEqual(first.items.length, 120);
  const st = w.ctx.GasMock.state();
  assert.ok(Number(st.cache.book_n.v) >= 2, 'more than 100KB: several parts');
  // the cached answer is the same
  assert.strictEqual(JSON.stringify(w.ok({ action: 'book' }).items), JSON.stringify(first.items));
});

test('links sheet: rows Noam added stay when the links are written again', () => {
  const w = world();
  const sh = w.ctx.GasMock.state().sheets.find(x => x.name === 'קישורים');
  const n = sh.data.filter(r => r[0]).length;
  sh.data.push(['הדגמה', 'https://noam1368.github.io/wedding/demo.html', 'לספקים']);
  const oldDj = sh.data.find(r => r[0] === 'מסך ה-DJ')[1];
  vm.runInContext('newKeys()', w.ctx);
  const rows = sh.data.filter(r => r[0]);
  assert.strictEqual(rows.length, n + 1, 'no rows added or removed');
  assert.strictEqual(rows[rows.length - 1][0], 'הדגמה');
  assert.strictEqual(rows[rows.length - 1][1], 'https://noam1368.github.io/wedding/demo.html');
  assert.notStrictEqual(sh.data.find(r => r[0] === 'מסך ה-DJ')[1], oldDj, 'the DJ link was replaced in place');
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
