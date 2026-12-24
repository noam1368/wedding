/*
 * Stand-ins for the Google services that Code.js uses (Sheets, Drive, cache, locks...).
 * Used by the local tests (node test/run.js) and by the demo mode of the site,
 * so the real server logic runs in the browser before the script is deployed.
 * Not part of the Apps Script project.
 */
(function (root) {
  'use strict';

  let S = null; // the whole fake world, serialisable

  function fresh() {
    return { sheets: [], props: {}, cache: {}, files: {}, sessions: {}, seq: 1 };
  }

  function uid(n) {
    const a = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let s = '';
    for (let i = 0; i < n; i++) s += a[Math.floor(Math.random() * a.length)];
    return s;
  }

  // ---- Sheets --------------------------------------------------------------

  function Range(sh, r, c, nr, nc) {
    const self = {
      getValues() {
        const out = [];
        for (let i = 0; i < nr; i++) {
          const row = sh.data[r - 1 + i] || [];
          const vals = [];
          for (let j = 0; j < nc; j++) vals.push(row[c - 1 + j] == null ? '' : row[c - 1 + j]);
          out.push(vals);
        }
        return out;
      },
      setValues(vals) {
        // like a real sheet: a column with a list of allowed values refuses anything else
        for (let i = 0; i < vals.length; i++) for (let j = 0; j < vals[i].length; j++) {
          const list = (sh.rules || {})[c + j];
          if (list && r + i > 1 && vals[i][j] !== '' && list.indexOf(String(vals[i][j])) < 0) throw new Error('The data you entered in cell violates the data validation rules set on this cell.');
        }
        for (let i = 0; i < vals.length; i++) {
          const ri = r - 1 + i;
          while (sh.data.length <= ri) sh.data.push([]);
          for (let j = 0; j < vals[i].length; j++) sh.data[ri][c - 1 + j] = vals[i][j];
        }
        if (sh.data.length > sh.maxRows) sh.maxRows = sh.data.length;
        return self;
      },
      clearContent() {
        for (let i = 0; i < nr; i++) {
          const row = sh.data[r - 1 + i];
          if (row) for (let j = 0; j < nc; j++) row[c - 1 + j] = '';
        }
        return self;
      },
      getValue() { return self.getValues()[0][0]; },
      setValue(v) { return self.setValues([[v]]); },
      setNumberFormat() { return self; },
      setFontWeight() { return self; },
      setBackground() { return self; },
      setDataValidation(rule) { sh.rules = sh.rules || {}; sh.rules[c] = rule && rule.list; return self; },
    };
    return self;
  }

  function Sheet(sh) {
    const self = {
      _raw: sh,
      getName() { return sh.name; },
      getLastRow() {
        for (let i = sh.data.length - 1; i >= 0; i--) {
          if ((sh.data[i] || []).some(v => v !== '' && v != null)) return i + 1;
        }
        return 0;
      },
      getMaxRows() { return sh.maxRows; },
      getMaxColumns() { return 26; },
      insertRowsAfter(after, n) { sh.maxRows += n; return self; },
      getRange(r, c, nr, nc) { return Range(sh, r, c, nr || 1, nc || 1); },
      appendRow(vals) {
        const r = self.getLastRow() + 1;
        Range(sh, r, 1, 1, vals.length).setValues([vals.slice()]);
        return self;
      },
      deleteRow(r) { sh.data.splice(r - 1, 1); return self; },
      setFrozenRows() { return self; },
      clear() { sh.data = []; return self; },
    };
    return self;
  }

  const Book = {
    getSheetByName(name) {
      const sh = S.sheets.find(x => x.name === name);
      return sh ? Sheet(sh) : null;
    },
    insertSheet(name) {
      const sh = { name, data: [], maxRows: 1000 };
      S.sheets.push(sh);
      return Sheet(sh);
    },
    getSheets() { return S.sheets.map(Sheet); },
    deleteSheet(sheet) { S.sheets = S.sheets.filter(x => x !== sheet._raw); },
    getId() { return 'mock-book'; },
    getUrl() { return 'https://docs.google.com/spreadsheets/d/mock-book'; },
  };

  // ---- Drive over UrlFetchApp ---------------------------------------------

  function resp(code, text, headers, bytes) {
    return {
      getResponseCode: () => code,
      getContent: () => bytes || [],
      getContentText: () => text || '',
      getHeaders: () => headers || {},
      getAllHeaders: () => headers || {},
    };
  }

  function byteLength(payload) {
    if (payload == null) return 0;
    if (typeof payload === 'string') return payload.length;
    return payload.length || payload.byteLength || 0;
  }

  function makeFile(meta, size, mime) {
    const id = '1' + uid(27);
    const f = { id, name: meta.name, mimeType: mime || meta.mimeType || 'application/octet-stream', parents: meta.parents || ['root'], size: String(size || 0), trashed: false };
    S.files[id] = f;
    return f;
  }

  function pick(f) { return { id: f.id, name: f.name, size: f.size, mimeType: f.mimeType, parents: f.parents, trashed: f.trashed }; }

  function finishSession(id) {
    const ses = S.sessions[id];
    const f = makeFile(ses.meta, ses.size, ses.mime);
    ses.fileId = f.id;
    return f;
  }

  function header(h, name) {
    const k = Object.keys(h || {}).find(x => x.toLowerCase() === name.toLowerCase());
    return k ? h[k] : undefined;
  }

  function fetch(url, opts) {
    opts = opts || {};
    const method = String(opts.method || 'get').toLowerCase();
    const headers = opts.headers || {};
    if (Mock.failNext) { const f = Mock.failNext; Mock.failNext = null; return resp(f, 'forced failure'); }

    if (url.indexOf('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable') === 0 && method === 'post') {
      const meta = JSON.parse(opts.payload || '{}');
      const id = uid(20);
      S.sessions[id] = { meta, size: Number(header(headers, 'X-Upload-Content-Length')) || 0, mime: header(headers, 'X-Upload-Content-Type'), received: 0, origin: header(headers, 'Origin') || '' };
      return resp(200, '', { Location: 'https://mock.upload/session/' + id });
    }

    if (url.indexOf('https://mock.thumb/') === 0) {
      return resp(200, '', { 'Content-Type': 'image/jpeg' }, [255, 216, 255, 224, 0, 16, 74, 70, 73, 70]);
    }

    if (url.indexOf('https://mock.upload/session/') === 0 && method === 'put') {
      const id = url.split('/').pop();
      const ses = S.sessions[id];
      if (!ses) return resp(404, 'no session');
      const range = /bytes (\d+)-(\d+)\/(\d+)/.exec(header(headers, 'Content-Range') || '');
      const n = byteLength(opts.payload);
      const end = range ? Number(range[2]) : n - 1;
      ses.received = Math.max(ses.received, end + 1);
      if (ses.received >= ses.size) return resp(200, JSON.stringify(pick(S.files[ses.fileId] || finishSession(id))));
      return resp(308, '', { Range: 'bytes=0-' + (ses.received - 1) });
    }

    const base = 'https://www.googleapis.com/drive/v3/';
    if (url.indexOf(base) === 0) {
      const path = url.slice(base.length);
      const perm = /^files\/([^/?]+)\/permissions/.exec(path);
      if (method === 'post' && perm) {
        const f = S.files[decodeURIComponent(perm[1])];
        if (!f) return resp(404, '{"error":"notFound"}');
        const body = JSON.parse(opts.payload || '{}');
        if (body.type === 'anyone' && body.role === 'reader') f.anyone = true;
        return resp(200, JSON.stringify({ id: 'anyoneWithLink' }));
      }
      if (method === 'post' && path.indexOf('files') === 0) {
        const body = JSON.parse(opts.payload || '{}');
        const f = makeFile(body, 0, body.mimeType);
        return resp(200, JSON.stringify({ id: f.id }));
      }
      const one = /^files\/([^?]+)/.exec(path);
      if (method === 'get' && one && /[?&]alt=media/.test(path)) {
        const f = S.files[decodeURIComponent(one[1])];
        if (!f) return resp(404, '{"error":"notFound"}');
        const total = Number(f.size) || 0;
        const r = /bytes=(\d+)-(\d+)/.exec(header(headers, 'Range') || '');
        const start = r ? Number(r[1]) : 0;
        const end = Math.min(total - 1, r ? Number(r[2]) : total - 1);
        const bytes = [];
        for (let i = start; i <= end; i++) bytes.push(i % 251);
        return resp(206, '', { 'Content-Range': 'bytes ' + start + '-' + end + '/' + total }, bytes);
      }
      if (method === 'get' && one && /fields=thumbnailLink/.test(path)) {
        const f = S.files[decodeURIComponent(one[1])];
        return resp(200, JSON.stringify(f && Mock.thumbs ? { thumbnailLink: 'https://mock.thumb/' + f.id + '=s220' } : {}));
      }
      if (method === 'patch' && one) {
        const f = S.files[decodeURIComponent(one[1])];
        if (!f) return resp(404, '{"error":"notFound"}');
        const q = k => decodeURIComponent((new RegExp('[?&]' + k + '=([^&]*)').exec(path) || [])[1] || '');
        const add = q('addParents').split(',').filter(Boolean);
        const rem = q('removeParents').split(',').filter(Boolean);
        if (rem.some(id => f.parents.indexOf(id) < 0)) return resp(400, '{"error":"notAParent"}');
        f.parents = f.parents.filter(id => rem.indexOf(id) < 0).concat(add.filter(id => f.parents.indexOf(id) < 0));
        const body = JSON.parse(opts.payload || '{}');
        if (typeof body.trashed === 'boolean') f.trashed = body.trashed;
        return resp(200, JSON.stringify(pick(f)));
      }
      if (method === 'get' && one) {
        const f = S.files[decodeURIComponent(one[1])];
        return f ? resp(200, JSON.stringify(pick(f))) : resp(404, '{"error":"notFound"}');
      }
      if (method === 'get' && path.indexOf('files?') === 0) {
        const q = decodeURIComponent((/[?&]q=([^&]*)/.exec(path) || [])[1] || '');
        const all = /^'([^']+)' in parents and trashed = false and mimeType != /.exec(q);
        if (all) return resp(200, JSON.stringify({ files: Object.values(S.files).filter(f => !f.trashed && f.parents.indexOf(all[1]) >= 0).map(pick) }));
        const m = /'([^']+)' in parents and name = '((?:[^'\\]|\\.)*)'/.exec(q);
        const parent = m ? m[1] : '';
        const name = m ? m[2].replace(/\\(.)/g, '$1') : '';
        const files = Object.values(S.files).filter(f => !f.trashed && f.parents.indexOf(parent) >= 0 && f.name === name).map(pick);
        return resp(200, JSON.stringify({ files }));
      }
    }
    return resp(404, 'mock: unknown url ' + method + ' ' + url);
  }

  // ---- install -------------------------------------------------------------

  function b64decode(s) {
    if (typeof Buffer !== 'undefined') return Array.from(Buffer.from(s, 'base64'));
    const bin = atob(s);
    const out = new Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function formatDate(d, tz) {
    let parts;
    try {
      const f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
      parts = {};
      f.formatToParts(d).forEach(p => { parts[p.type] = p.value; });
    } catch (e) {
      parts = { year: d.getFullYear(), month: pad(d.getMonth() + 1), day: pad(d.getDate()), hour: pad(d.getHours()), minute: pad(d.getMinutes()), second: pad(d.getSeconds()) };
    }
    return parts.year + '-' + parts.month + '-' + parts.day + '_' + parts.hour + '-' + parts.minute + '-' + parts.second;
  }

  const Mock = {
    failNext: null,
    thumbs: false, // tests turn this on; in the demo there are no thumbnails from "Drive"
    install(saved) {
      S = saved ? Object.assign(fresh(), saved) : fresh();
      root.SpreadsheetApp = {
        getActiveSpreadsheet: () => Book,
        flush() {},
        newDataValidation() {
          let list = null;
          const b = { requireValueInList(l) { list = l.slice(); return b; }, setAllowInvalid() { return b; }, build() { return { list }; } };
          return b;
        },
      };
      root.PropertiesService = {
        getScriptProperties: () => ({
          getProperty: k => (Object.prototype.hasOwnProperty.call(S.props, k) ? S.props[k] : null),
          setProperty(k, v) { S.props[k] = String(v); return this; },
          deleteProperty(k) { delete S.props[k]; return this; },
          getProperties: () => Object.assign({}, S.props),
        }),
      };
      root.CacheService = {
        getScriptCache: () => ({
          get(k) {
            const e = S.cache[k];
            if (!e) return null;
            if (e.exp < Date.now()) { delete S.cache[k]; return null; }
            return e.v;
          },
          put(k, v, sec) {
            if (String(v).length > 100000) throw new Error('Argument too large');
            S.cache[k] = { v: String(v), exp: Date.now() + (sec || 600) * 1000 };
          },
          remove(k) { delete S.cache[k]; },
          putAll(o, sec) { Object.keys(o).forEach(k => this.put(k, o[k], sec)); },
          getAll(keys) { const out = {}; keys.forEach(k => { const v = this.get(k); if (v != null) out[k] = v; }); return out; },
          getAll(keys) {
            const out = {};
            keys.forEach(k => { const v = this.get(k); if (v != null) out[k] = v; });
            return out;
          },
        }),
      };
      root.LockService = { getScriptLock: () => ({ tryLock: () => !root.GasMock.lockStuck, waitLock() {}, releaseLock() {} }) }; // GasMock.lockStuck: as if another run holds the lock
      root.Utilities = {
        getUuid: () => (root.crypto && root.crypto.randomUUID ? root.crypto.randomUUID() : uid(8) + '-' + uid(4) + '-' + uid(4) + '-' + uid(4) + '-' + uid(12)),
        base64Decode: b64decode,
        base64Encode: bytes => (typeof Buffer !== 'undefined' ? Buffer.from(bytes).toString('base64') : btoa(String.fromCharCode.apply(null, bytes))),
        formatDate,
        sleep() {},
      };
      root.ContentService = {
        MimeType: { JSON: 'application/json' },
        createTextOutput(s) { return { setMimeType() { return this; }, getContent: () => s }; },
      };
      root.ScriptApp = { getOAuthToken: () => 'mock-token' };
      root.UrlFetchApp = { fetch };
      root.Logger = { log() {} };
      return Mock;
    },
    state: () => S,
    save() { return JSON.stringify(S); },
    // What the guest's browser does in direct mode: send the whole file to the session.
    completeSession(url) {
      const id = String(url).split('/').pop();
      const ses = S.sessions[id];
      if (!ses) throw new Error('no session');
      ses.received = ses.size;
      return pick(S.files[ses.fileId] || finishSession(id));
    },
  };

  root.GasMock = Mock;
})(typeof globalThis !== 'undefined' ? globalThis : this);
