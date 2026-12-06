/* 토익 웹앱 공통: 저장(toeic. 키)·백업·시간 계산·기록 텍스트·CSV.
   같은 출처를 쓰는 한능검 웹앱(hkh. 키)을 건드리지 않도록 모든 저장 접근은 여기서 toeic. 접두를 강제한다. */
(function () {
  'use strict';
  var P = 'toeic.';
  var TRANSIENT = [];            // 백업에서 뺄 키(현재 없음)
  var IDB_NAME = 'toeic';        // 사진(1-B)용 IndexedDB 이름

  function fullKey(key) { return key.indexOf(P) === 0 ? key : P + key; }

  function get(key, def) {
    try {
      var s = localStorage.getItem(fullKey(key));
      return s == null ? def : JSON.parse(s);
    } catch (e) { return def; }
  }

  function set(key, val) {
    try {
      localStorage.setItem(fullKey(key), JSON.stringify(val));
      return true;
    } catch (e) {
      alert('저장 실패');
      return false;
    }
  }

  function ownKeys() {
    var out = [];
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (k && k.indexOf(P) === 0) out.push(k);
    }
    return out;
  }

  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  /* ---------- 시간 ---------- */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dayKey(ms) {
    var d = new Date(ms);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function dayLabel(key) {
    var p = key.split('-');
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    return key + '(' + '일월화수목금토'[d.getDay()] + ')';
  }
  function mss(ms) {
    var s = Math.max(0, Math.floor(ms / 1000));
    return Math.floor(s / 60) + ':' + pad(s % 60);
  }
  function elapsed(startMs, now) { return (now || Date.now()) - startMs; }

  /* 백그라운드(숨김) 구간을 빼는 계측. 상태를 저장해 두면 새로 고침 후에도 이어진다.
     w = {start, hid, since}  since: 숨김 시작 시각(보이는 중이면 null) */
  var watch = {
    start: function (now) { return { start: now, hid: 0, since: null }; },
    pause: function (w, now) { if (w && w.since == null) w.since = now; },
    resume: function (w, now) {
      if (w && w.since != null) { w.hid += Math.max(0, now - w.since); w.since = null; }
    },
    ms: function (w, now) {
      if (!w) return 0;
      var hidden = w.hid + (w.since != null ? now - w.since : 0);
      return Math.max(0, now - w.start - hidden);
    }
  };

  /* ---------- 설정 ---------- */
  function settings() {
    var s = get('settings', {}) || {};
    if (!(s.targetSec > 0)) s.targetSec = 20;
    return s;
  }

  /* ---------- Part 5 기록 ---------- */
  function p5Sessions() { return get('part5.sessions', []) || []; }
  function p5Exps() { return get('part5.exps', {}) || {}; }
  function p5Map() {
    var m = {};
    (window.PART5 || []).forEach(function (q) { m[q.n] = q; });
    return m;
  }
  // 모든 풀이 시도 [{n, ans, ok, sec, at}] (시각순)
  function p5Attempts() {
    var out = [];
    p5Sessions().forEach(function (s) {
      Object.keys(s.items || {}).forEach(function (n) {
        var it = s.items[n];
        out.push({ n: +n, ans: it.ans, ok: it.ok, sec: it.sec, at: it.at });
      });
    });
    out.sort(function (a, b) { return a.at - b.at; });
    return out;
  }
  // 가장 최근 풀이가 오답인 문항 번호
  function p5WrongLatest() {
    var last = {};
    p5Attempts().forEach(function (a) { last[a.n] = a; });
    return Object.keys(last).map(Number).filter(function (n) { return !last[n].ok; })
      .sort(function (a, b) { return a - b; });
  }
  // 오답 포인트: 틀린 시도를 태그별로 누적 [{tag, count, nums[]}] (횟수 많은 순)
  function p5WrongPoints() {
    var m = p5Map(), acc = {};
    p5Attempts().forEach(function (a) {
      if (a.ok) return;
      var tag = (m[a.n] && m[a.n].tag) || '태그 없음';
      var t = acc[tag] || (acc[tag] = { tag: tag, count: 0, nums: [] });
      t.count++;
      if (t.nums.indexOf(a.n) < 0) t.nums.push(a.n);
    });
    return Object.keys(acc).map(function (k) {
      acc[k].nums.sort(function (a, b) { return a - b; });
      return acc[k];
    }).sort(function (a, b) { return b.count - a.count || (a.tag < b.tag ? -1 : 1); });
  }

  function p5Block(day) {
    var m = p5Map(), exps = p5Exps(), target = settings().targetSec;
    var list = p5Attempts().filter(function (a) { return dayKey(a.at) === day; });
    var lines = [];
    if (list.length) {
      var ok = list.filter(function (a) { return a.ok; }).length;
      var avg = Math.round(list.reduce(function (s, a) { return s + a.sec; }, 0) / list.length);
      var over = list.filter(function (a) { return a.sec > target; }).length;
      lines.push('■ Part 5 고난도 — 풀이 ' + list.length + '문항 · 정답 ' + ok + ' (' +
        Math.round(ok * 100 / list.length) + '%) · 평균 ' + avg + '초 (목표 ' + target + '초 초과 ' + over + '문항)');
      var wrong = list.filter(function (a) { return !a.ok; });
      if (wrong.length) {
        lines.push('[오답]');
        wrong.forEach(function (a) {
          var q = m[a.n] || {};
          lines.push('P5-' + a.n + ' / ' + (q.tag || '태그 없음') + ' / 내 답 ' + a.ans + '·정답 ' + q.a +
            ' / ' + a.sec + '초 / ' + expText(exps[a.n]));
        });
      }
    }
    // 오늘 쓴 해설 중 오답 줄에 실리지 않은 것(정답 문항·다른 날 푼 문항)
    var shown = {};
    list.forEach(function (a) { if (!a.ok) shown[a.n] = 1; });
    var extra = Object.keys(exps).map(Number).filter(function (n) {
      var e = exps[n];
      return e && e.t && dayKey(e.u) === day && !shown[n];
    }).sort(function (a, b) { return a - b; });
    if (extra.length) {
      if (!lines.length) lines.push('■ Part 5 고난도 — 해설만 작성');
      lines.push('[해설 작성]');
      extra.forEach(function (n) {
        var q = m[n] || {};
        lines.push('P5-' + n + ' / ' + (q.tag || '태그 없음') + ' / 정답 ' + q.a + ' / ' + expText(exps[n]));
      });
    }
    if (!lines.length) return '';
    var pts = p5WrongPoints();
    if (pts.length) {
      lines.push('[오답 포인트 누적] ' + pts.map(function (t) { return t.tag + ' ' + t.count; }).join(', '));
    }
    return lines.join('\n');
  }
  function expText(e) { return e && e.t ? e.t.replace(/\s*\n\s*/g, ' ').trim() : '(해설 없음)'; }

  /* ---------- 1모듈 OMR ---------- */
  var PARTS = [['P1', 1, 6], ['P2', 7, 31], ['P3', 32, 70], ['P4', 71, 100],
    ['P5', 101, 130], ['P6', 131, 146], ['P7', 147, 200]];
  var RC_MS = 75 * 60000;
  var MODE_LABEL = { full: '전체 실전', rc: 'RC 실전 75분' };

  function partOf(n) {
    for (var i = 0; i < PARTS.length; i++) if (n >= PARTS[i][1] && n <= PARTS[i][2]) return PARTS[i][0];
    return '';
  }
  function bookOf(name) { var i = name.lastIndexOf('-'); return i > 0 ? name.slice(0, i) : name; }
  function roundOf(name) { var i = name.lastIndexOf('-'); return i > 0 ? name.slice(i + 1) : name; }

  function omrSessions() { return get('omr.sessions', []) || []; }
  // 미리 넣은 세트(data/sets.js) + 화면에서 등록한 세트(번호 단위로 덮어씀)
  function omrSets() {
    var base = (window.SETS && window.SETS.sets) || {}, custom = get('omr.customSets', {}) || {}, out = {};
    Object.keys(base).forEach(function (k) { out[k] = { key: Object.assign({}, base[k].key) }; });
    Object.keys(custom).forEach(function (k) {
      out[k] = out[k] || { key: {} };
      Object.assign(out[k].key, (custom[k] && custom[k].key) || {});
    });
    return out;
  }
  function omrScale(book) {
    var base = (window.SETS && window.SETS.scale && window.SETS.scale[book]) || {};
    var custom = (get('omr.customScale', {}) || {})[book] || {};
    return Object.assign({}, base, custom);
  }
  // 환산표 검증: 정답수 0~100 을 겹침·빈틈 없이 덮어야 함 (build_data.py 와 같은 규칙)
  function checkScale(items) {
    if (!items.length) return false;
    items = items.slice().sort(function (a, b) { return a[0] - b[0]; });
    if (items[0][0] !== 0 || items[items.length - 1][1] !== 100) return false;
    for (var i = 0; i < items.length; i++) {
      var r = items[i];
      if (r.some(function (v) { return !(v >= 0) || v % 1; }) || r[0] > r[1] || r[2] > r[3]) return false;
      if (i && r[0] !== items[i - 1][1] + 1) return false;
    }
    return true;
  }
  function score(book, area, count) {
    var rows = omrScale(book)[area];
    if (!rows || count == null) return '';
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (count >= r[0] && count <= r[1]) return r[2] === r[3] ? String(r[2]) : r[2] + '~' + r[3];
    }
    return '';
  }

  /* 세션 집계. 시간 내 = 시간 내 답(t), 무제한 = 최종 답(f). LC 는 시간이 없어 t = f. */
  function omrStats(s, now) {
    now = now || Date.now();
    var key = (omrSets()[s.set] || { key: {} }).key, items = s.items || {};
    function ok(n, a) { return !!a && key[n] === a; }
    var st = { parts: [], area: {}, list: [], guess: { n: 0, ok: 0 }, unsure: { n: 0, ok: 0 } };
    var areas = s.mode === 'full' ? ['LC', 'RC'] : ['RC'];
    PARTS.forEach(function (p) {
      var area = p[1] <= 100 ? 'LC' : 'RC';
      if (areas.indexOf(area) < 0) return;
      var row = { p: p[0], area: area, t: 0, f: 0, total: p[2] - p[1] + 1, keyed: 0 };
      for (var n = p[1]; n <= p[2]; n++) {
        if (!key[n]) continue;
        row.keyed++;
        var it = items[n] || {};
        if (ok(n, it.t)) row.t++;
        if (ok(n, it.f)) row.f++;
      }
      st.parts.push(row);
    });
    areas.forEach(function (a) {
      var ps = st.parts.filter(function (r) { return r.area === a; });
      var keyed = ps.reduce(function (x, r) { return x + r.keyed; }, 0);
      st.area[a] = keyed === 100 ? {
        t: ps.reduce(function (x, r) { return x + r.t; }, 0),
        f: ps.reduce(function (x, r) { return x + r.f; }, 0)
      } : null;   // 정답 키가 다 없으면 집계하지 않음
    });
    var lo = s.mode === 'full' ? 1 : 101;
    st.blank = 0;
    for (var n = lo; n <= 200; n++) {
      var it = items[n] || {};
      if (n >= 101 && s.rcStart && !it.t) st.blank++;
      if (it.g) { st.guess.n++; if (ok(n, it.f)) st.guess.ok++; }
      if (it.h) { st.unsure.n++; if (ok(n, it.f)) st.unsure.ok++; }
      if (n >= 101 && !s.rcStart) continue;
      var wrong = key[n] && !ok(n, it.f);
      if (wrong || it.g || it.h || it.x) {
        st.list.push({ n: n, part: partOf(n), ans: it.f || '', key: key[n] || '', ok: ok(n, it.f),
          flags: [it.g && '찍음', it.h && '헷갈림', it.x && '연장'].filter(Boolean), c: it.c || '', e: it.e || '' });
      }
    }
    // 랩·지문
    var laps = s.laps || [];
    function lapAt(k) { for (var i = laps.length - 1; i >= 0; i--) if (laps[i].k === k) return laps[i].at; return null; }
    var rel = function (t) { return t == null || !s.rcStart ? null : t - s.rcStart; };
    var p7in = lapAt('p6');
    if (p7in == null) {
      for (var m = 147; m <= 200; m++) {
        var a = items[m] && items[m].at;
        if (a && (p7in == null || a < p7in)) p7in = a;
      }
    }
    st.p5end = rel(lapAt('p5'));
    st.p6end = rel(lapAt('p6'));
    st.p7in = rel(p7in);
    st.passages = [];
    var prev = p7in;
    laps.filter(function (l) { return l.k === 'p7'; }).forEach(function (l, i) {
      st.passages.push({ i: i + 1, max: l.max, ms: prev != null ? l.at - prev : null });
      prev = l.at;
    });
    var end = s.endAt || now;
    st.extMs = s.rcStart ? Math.max(0, end - s.rcStart - RC_MS) : 0;
    return st;
  }

  function omrBlock(s, now) {
    var st = omrStats(s, now), book = bookOf(s.set), round = roundOf(s.set), L = [];
    var ext = st.extMs > 0 ? ' (연장 ' + Math.max(1, Math.round(st.extMs / 60000)) + '분)' : '';
    L.push('■ 실전 — ' + s.set + ' / ' + MODE_LABEL[s.mode] + (s.rcStart ? ext : ''));
    if (s.mode === 'full') {
      var lc = st.area.LC, lcs = lc ? score(book, 'LC', lc.f) : '';
      L.push('LC 정답: ' + (lc ? lc.f + '/100' : '정답 키 없음') + (lcs ? ' / 환산 LC: ' + lcs : ''));
      L.push('LC 파트별 정답: ' + st.parts.filter(function (r) { return r.area === 'LC'; })
        .map(function (r) { return r.p + ' ' + r.f + '/' + r.total; }).join(', '));
    }
    if (s.rcStart) {
      var rc = st.area.RC;
      if (rc) {
        var a = score(book, 'RC', rc.t), b = score(book, 'RC', rc.f);
        L.push('RC 정답: 시간 내 ' + rc.t + '/100 · 무제한 ' + rc.f + '/100' +
          (a || b ? ' / 환산 RC: 시간 내 ' + (a || '-') + ' · 무제한 ' + (b || '-') : ''));
      } else L.push('RC 정답: 정답 키 없음');
      L.push('파트별 정답(시간 내·무제한): ' + st.parts.filter(function (r) { return r.area === 'RC'; })
        .map(function (r) { return r.p + ' ' + r.t + '·' + r.f + '/' + r.total; }).join(', '));
      var t = function (ms) { return ms == null ? '-' : mss(ms); };
      L.push('시간: P5 종료 ' + t(st.p5end) + ' / P6 종료 ' + t(st.p6end) + ' / P7 진입 ' + t(st.p7in));
    }
    L.push((s.rcStart ? '못 푼 문항(시간 종료 시): ' + st.blank + ' / ' : '') +
      '찍음: ' + st.guess.n + ' (정답 ' + st.guess.ok + ') / 헷갈림: ' + st.unsure.n + ' (정답 ' + st.unsure.ok + ')');
    if (st.passages.length) {
      L.push('[지문별 소요 시간]');
      L.push(st.passages.map(function (p) {
        return '지문' + p.i + ' (~' + p.max + ') ' + (p.ms == null ? '-' : mss(p.ms));
      }).join(' / '));
    }
    if (st.list.length) {
      L.push('[오답·찍음·헷갈림·연장 문항]');
      st.list.forEach(function (x) { L.push(omrLine(round, x)); });
    }
    return L.join('\n');
  }
  function omrLine(round, x) {
    return (x.c || '-') + ' | ' + round + '-' + x.n + ' / ' + x.part + ' / 내 답 ' + (x.ans || '없음') +
      '·정답 ' + (x.key || '?') + (x.flags.length ? ' / ' + x.flags.join('·') : '') + ' / ' +
      (x.e || (x.c ? '(해설 없음)' : '(분류 전)'));
  }

  // 그날 본 실전 전체 + 다른 날 본 실전을 그날 풀이(분류·1줄 해설)한 문항
  function omrDayBlock(day) {
    var out = [];
    omrSessions().forEach(function (s) {
      if (dayKey(s.startedAt) === day) return out.push(omrBlock(s));
      var items = s.items || {};
      var rows = omrStats(s).list.filter(function (x) { var cu = (items[x.n] || {}).cu; return cu && dayKey(cu) === day; });
      if (!rows.length) return;
      out.push(['■ 실전 풀이 — ' + s.set + ' (' + dayKey(s.startedAt).slice(5) + ' 실전)']
        .concat(rows.map(function (x) { return omrLine(roundOf(s.set), x); })).join('\n'));
    });
    return out.join('\n\n');
  }

  // 회상 대상: 1줄 해설을 쓴 날(eu)의 다음 날부터
  function omrRecall(now) {
    var today = dayKey(now || Date.now()), out = [];
    omrSessions().forEach(function (s) {
      if (!s.done) return;
      omrStats(s).list.forEach(function (x) {
        var it = s.items[x.n];
        if (x.e && it.eu && dayKey(it.eu) < today) out.push(Object.assign({ sid: s.id, set: s.set }, x));
      });
    });
    return out;
  }

  /* ---------- 사진 (IndexedDB 'toeic', 백업 미포함) ---------- */
  var idbP = null;
  function idb() {
    if (!idbP) {
      idbP = new Promise(function (res, rej) {
        var r = indexedDB.open(IDB_NAME, 1);
        r.onupgradeneeded = function () {
          var st = r.result.createObjectStore('photos', { keyPath: 'id' });
          st.createIndex('k', 'k');
          st.createIndex('sid', 'sid');
        };
        r.onsuccess = function () { res(r.result); };
        r.onerror = function () { idbP = null; rej(r.error); };
      });
    }
    return idbP;
  }
  function photoTx(mode, fn) {
    return idb().then(function (db) {
      return new Promise(function (res, rej) {
        var t = db.transaction('photos', mode), req = fn(t.objectStore('photos'));
        t.oncomplete = function () { res(req ? req.result : undefined); };
        t.onerror = t.onabort = function () { rej(t.error); };
      });
    });
  }
  function photoAdd(sid, n, blob) {
    return photoTx('readwrite', function (st) {
      return st.put({ id: uid(), sid: sid, n: n, k: sid + ':' + n, blob: blob, at: Date.now() });
    });
  }
  function photoList(sid, n) {
    return photoTx('readonly', function (st) { return st.index('k').getAll(sid + ':' + n); })
      .then(function (r) { return (r || []).sort(function (a, b) { return a.at - b.at; }); });
  }
  function photoDel(id) { return photoTx('readwrite', function (st) { return st.delete(id); }); }
  function photoDelSession(sid) {
    return photoTx('readwrite', function (st) {
      st.index('sid').openCursor(IDBKeyRange.only(sid)).onsuccess = function (e) {
        var c = e.target.result;
        if (c) { c.delete(); c.continue(); }
      };
    });
  }
  // 긴 변 1280px JPEG 로 줄임
  function shrinkImage(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * k);
        c.height = Math.round(img.naturalHeight * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { b ? res(b) : rej(new Error('변환 실패')); }, 'image/jpeg', 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('이미지 아님')); };
      img.src = url;
    });
  }

  function omrCsv() {
    var rows = [['날짜', '세트', '번호', '파트', '시간 내 답', '최종 답', '정답', 'O/X', '찍음', '헷갈림', '연장', '분류', '1줄 해설']];
    var sets = omrSets();
    omrSessions().forEach(function (s) {
      var key = (sets[s.set] || { key: {} }).key, items = s.items || {};
      var lo = s.mode === 'full' ? 1 : 101, hi = s.rcStart ? 200 : 100;
      for (var n = lo; n <= hi; n++) {
        var it = items[n] || {};
        rows.push([dayKey(s.startedAt), s.set, n, partOf(n), it.t || '', it.f || '', key[n] || '',
          key[n] ? (it.f === key[n] ? 'O' : 'X') : '', it.g ? 'Y' : '', it.h ? 'Y' : '', it.x ? 'Y' : '',
          it.c || '', it.e || '']);
      }
    });
    return csvText(rows);
  }

  /* ---------- 기록 텍스트 ---------- */
  var blockMakers = [omrDayBlock];   // 6-6 순서: 실전 → Part 5
  function dayText(day) {
    day = day || dayKey(Date.now());
    var blocks = blockMakers.concat([p5Block]).map(function (f) { return f(day); })
      .filter(function (b) { return b; });
    if (!blocks.length) return '';
    return '[토익 학습 기록] ' + dayLabel(day) + '\n\n' + blocks.join('\n\n');
  }

  function copyText(text, done) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.className = 'copy-fallback';
      ta.setAttribute('readonly', '');
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      if (ok) { ta.remove(); done && done(true); }
      else {
        // 복사 실패: 선택된 상태로 남겨 직접 복사하게 함
        ta.addEventListener('blur', function () { ta.remove(); });
        done && done(false);
      }
    }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { done && done(true); }, fallback);
    } else fallback();
  }

  /* ---------- CSV (UTF-8 with BOM) ---------- */
  function csvCell(v) {
    v = v == null ? '' : String(v);
    return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  function csvText(rows) {
    return '﻿' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n') + '\r\n';
  }
  function download(name, text, type) {
    var blob = new Blob([text], { type: type || 'text/plain;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function stamp() {
    var d = new Date();
    return dayKey(d.getTime()).replace(/-/g, '') + '-' + pad(d.getHours()) + pad(d.getMinutes());
  }
  function p5Csv() {
    var m = p5Map(), exps = p5Exps();
    var rows = [['날짜', '번호', '태그', '내 답', '정답', 'O/X', '소요 초', '해설']];
    p5Attempts().forEach(function (a) {
      var q = m[a.n] || {};
      rows.push([dayKey(a.at), a.n, q.tag || '', a.ans, q.a || '', a.ok ? 'O' : 'X', a.sec,
        exps[a.n] && exps[a.n].t || '']);
    });
    return csvText(rows);
  }

  /* ---------- 백업 ---------- */
  function backupData() {
    var data = {};
    ownKeys().forEach(function (k) {
      if (TRANSIENT.indexOf(k) >= 0) return;
      try { data[k] = JSON.parse(localStorage.getItem(k)); } catch (e) { /* 깨진 값은 건너뜀 */ }
    });
    return { app: 'toeic', v: 1, exportedAt: Date.now(), data: data };
  }

  function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }

  // 같은 id 는 updatedAt 이 나중인 쪽, 해설은 문항 단위로 u 가 나중인 쪽
  function mergeValue(key, local, inc) {
    if (local == null) return inc;
    if (/\.sessions$/.test(key) && Array.isArray(local) && Array.isArray(inc)) {
      var byId = {};
      local.forEach(function (s) { byId[s.id] = s; });
      inc.forEach(function (s) {
        if (!s || !s.id) return;
        var cur = byId[s.id];
        if (!cur || (s.updatedAt || 0) > (cur.updatedAt || 0)) byId[s.id] = s;
      });
      return Object.keys(byId).map(function (id) { return byId[id]; })
        .sort(function (a, b) { return (a.startedAt || 0) - (b.startedAt || 0); });
    }
    if (key === P + 'part5.exps' && isObj(local) && isObj(inc)) {
      var out = Object.assign({}, local);
      Object.keys(inc).forEach(function (n) {
        if (!out[n] || ((inc[n] && inc[n].u) || 0) > (out[n].u || 0)) out[n] = inc[n];
      });
      return out;
    }
    if (isObj(local) && isObj(inc)) return Object.assign({}, inc, local);  // 그 밖의 객체: 이 기기 값 우선
    return local;
  }

  function restore(obj) {
    if (!obj || obj.app !== 'toeic' || !isObj(obj.data)) throw new Error('토익 웹앱 백업 파일이 아님');
    var n = 0;
    Object.keys(obj.data).forEach(function (k) {
      if (k.indexOf(P) !== 0) return;   // toeic. 키만
      var local = get(k, null);
      var merged = mergeValue(k, local, obj.data[k]);
      if (JSON.stringify(merged) !== JSON.stringify(local)) { set(k, merged); n++; }
    });
    return n;
  }

  function resetAll() {
    ownKeys().forEach(function (k) { localStorage.removeItem(k); });
    function drop() { try { indexedDB.deleteDatabase(IDB_NAME); } catch (e) { /* 미지원 무시 */ } }
    if (idbP) idbP.then(function (db) { db.close(); idbP = null; drop(); }, drop);   // 열린 연결이 있으면 닫고 지움
    else drop();
  }

  /* ---------- 기타 ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function toast(msg) {
    var d = document.createElement('div');
    d.className = 'toast';
    d.textContent = msg;
    document.body.appendChild(d);
    setTimeout(function () { d.remove(); }, 1600);
  }

  // 화면 꺼짐 방지(1모듈). 미지원·실패는 무시.
  var lock = null;
  function wakeLock(on) {
    try {
      if (on && navigator.wakeLock && !lock) {
        navigator.wakeLock.request('screen').then(function (l) { lock = l; }, function () {});
      } else if (!on && lock) { lock.release().catch(function () {}); lock = null; }
    } catch (e) { /* 무시 */ }
  }

  // 저장 공간 보존 요청(결과 무시)
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); } catch (e) { /* 무시 */ }

  window.TOEIC = {
    get: get, set: set, uid: uid,
    dayKey: dayKey, dayLabel: dayLabel, mss: mss, elapsed: elapsed, watch: watch,
    settings: settings,
    p5Sessions: p5Sessions, p5Exps: p5Exps, p5Map: p5Map, p5Attempts: p5Attempts,
    p5WrongLatest: p5WrongLatest, p5WrongPoints: p5WrongPoints, p5Csv: p5Csv,
    PARTS: PARTS, RC_MS: RC_MS, MODE_LABEL: MODE_LABEL, partOf: partOf, bookOf: bookOf, roundOf: roundOf,
    omrSessions: omrSessions, omrSets: omrSets, omrScale: omrScale, checkScale: checkScale, score: score,
    omrStats: omrStats, omrBlock: omrBlock, omrCsv: omrCsv, omrRecall: omrRecall,
    photoAdd: photoAdd, photoList: photoList, photoDel: photoDel, photoDelSession: photoDelSession,
    shrinkImage: shrinkImage,
    blockMakers: blockMakers, dayText: dayText, copyText: copyText,
    csvText: csvText, download: download, stamp: stamp,
    backupData: backupData, restore: restore, resetAll: resetAll,
    esc: esc, toast: toast, wakeLock: wakeLock
  };
})();
