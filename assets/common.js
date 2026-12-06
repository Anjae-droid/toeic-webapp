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

  /* ---------- 기록 텍스트 ---------- */
  var blockMakers = [];   // 1모듈 블록은 omr 쪽 구현 시 앞에 추가(6-6 순서: 실전 → Part 5)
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
    try { indexedDB.deleteDatabase(IDB_NAME); } catch (e) { /* 미지원 무시 */ }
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
    blockMakers: blockMakers, dayText: dayText, copyText: copyText,
    csvText: csvText, download: download, stamp: stamp,
    backupData: backupData, restore: restore, resetAll: resetAll,
    esc: esc, toast: toast, wakeLock: wakeLock
  };
})();
