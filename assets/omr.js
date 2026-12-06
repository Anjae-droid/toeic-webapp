/* 1모듈 OMR 실전 (1-A) · 풀이일·회상 (1-B) */
(function () {
  'use strict';
  var T = window.TOEIC;
  var esc = T.esc;
  var top = document.getElementById('top');
  var app = document.getElementById('app');
  var dock = document.getElementById('dock');
  var dockIn = document.getElementById('dock-in');
  var ABCD = ['A', 'B', 'C', 'D'];

  var view = 'home';      // home | run | sum | key | scale | rev | recall
  var sumId = null;       // 결과·풀이 화면의 세션 id
  var recall = null;      // {list, i, back}
  var urls = [];          // 사진 미리보기 objectURL (화면을 다시 그릴 때 해제)
  var viewing = null;     // 크게 보는 사진 {pid, n}
  var RXS = { A: '바로 맞음', B: '헷갈려 맞음', C: '둘 중 틀림', D: '아예 모름' };
  var draft = null;       // 세트 등록 화면의 임시 정답 {번호: 답}
  var timer = null;

  /* ---------- 세션 ---------- */
  function load() { return T.omrSessions(); }
  function save(list) { T.set('omr.sessions', list); }
  function active(list) {
    for (var i = list.length - 1; i >= 0; i--) if (!list[i].done) return list[i];
    return null;
  }
  function update(fn) {
    var list = load(), s = active(list);
    if (!s) return null;
    fn(s);
    s.updatedAt = Date.now();
    save(list);
    return s;
  }

  function bySid(id) { return load().filter(function (x) { return x.id === id; })[0]; }
  function updateById(id, fn) {
    var list = load(), s = list.filter(function (x) { return x.id === id; })[0];
    if (!s) return null;
    fn(s);
    s.updatedAt = Date.now();
    save(list);
    return s;
  }

  function start(mode) {
    var set = document.getElementById('set').value;
    if (!set) return;
    var list = load(), cur = active(list);
    if (cur) {
      if (!confirm('진행 중인 실전을 끝내고 새로 시작할까요?')) return;
      cur.done = true; cur.endAt = cur.endAt || Date.now(); cur.updatedAt = Date.now();
    }
    var now = Date.now();
    list.push({ id: T.uid(), startedAt: now, updatedAt: now, set: set, mode: mode,
      phase: mode === 'full' ? 'lc' : 'rc', rcStart: mode === 'full' ? null : now,
      endAt: null, laps: [], items: {}, done: false });
    save(list);
    go('run');
  }

  function inTime(s, now) { return s.phase === 'lc' || now <= s.rcStart + T.RC_MS; }

  function mark(n, a) {
    var now = Date.now();
    var s = update(function (s) {
      var it = s.items[n] || (s.items[n] = {});
      var v = it.f === a ? '' : a;               // 같은 선지를 다시 누르면 지움
      if (inTime(s, now)) { it.t = v; it.f = v; }
      else { it.f = v; it.x = true; }             // 연장 중: 최종 답만, 연장 표시
      if (v && !it.at) it.at = now;
    });
    redrawRow(s, n);
  }
  function flag(n, k) {
    var s = update(function (s) {
      var it = s.items[n] || (s.items[n] = {});
      it[k] = !it[k];
    });
    redrawRow(s, n);
  }
  function maxEntered(s) {
    var m = 0;
    Object.keys(s.items).forEach(function (n) { if (+n >= 101 && s.items[n].f && +n > m) m = +n; });
    return m;
  }
  function lap(k) {
    var now = Date.now(), cnt = 0;
    var s = update(function (s) {
      s.laps.push({ k: k, at: now, max: maxEntered(s) });
      cnt = s.laps.filter(function (l) { return l.k === 'p7'; }).length;
    });
    T.toast({ p5: 'Part 5 종료', p6: 'Part 6 종료', p7: '지문 ' + cnt }[k] + ' ' + T.mss(now - s.rcStart));
    renderDock(s);
  }
  function rcStart() {
    update(function (s) { s.phase = 'rc'; s.rcStart = Date.now(); });
    go('run');
  }
  function finish() {
    if (!confirm('종료할까요?')) return;
    var s = update(function (s) { s.done = true; s.endAt = Date.now(); s.phase = 'done'; });
    T.wakeLock(false);
    sumId = s.id;
    go('sum');
  }

  /* ---------- 화면 공통 ---------- */
  function go(v) {
    view = v;
    render();
    window.scrollTo(0, 0);
  }
  function fitDock() {
    dock.hidden = !dockIn.innerHTML;
    app.style.paddingBottom = dock.hidden ? '' : (dock.offsetHeight + 16) + 'px';
  }
  function render() {
    var s = active(load());
    if (view === 'run' && !s) view = 'home';
    clearInterval(timer);
    urls.forEach(function (u) { URL.revokeObjectURL(u); });
    urls = [];
    T.wakeLock(view === 'run' && s.phase === 'rc');
    ({ home: renderHome, run: renderRun, sum: renderSum, key: renderKey, scale: renderScale,
      rev: renderRev, recall: renderRecall })[view](s);
    fitDock();
  }

  function setNames() { return Object.keys(T.omrSets()).sort(naturalCmp); }
  function naturalCmp(a, b) { return a.localeCompare(b, 'ko', { numeric: true }); }
  function books() {
    var b = {};
    setNames().forEach(function (n) { b[T.bookOf(n)] = 1; });
    Object.keys(T.get('omr.customScale', {}) || {}).forEach(function (n) { b[n] = 1; });
    return Object.keys(b).sort(naturalCmp);
  }
  function bookList() {
    return '<datalist id="books">' + books().map(function (b) { return '<option value="' + esc(b) + '">'; }).join('') + '</datalist>';
  }

  /* ---------- 목록 ---------- */
  function renderHome(s) {
    top.innerHTML = '<a href="index.html">← 처음</a><h1>OMR 실전</h1>';
    var h = '';
    if (s) {
      h += '<button class="btn primary" data-act="resume">이어 하기<span class="sub">' + esc(s.set) + ' · ' +
        T.MODE_LABEL[s.mode] + '</span></button>';
    }
    var names = setNames(), last = T.get('omr.lastSet', '');
    h += '<div class="card"' + (s ? ' style="margin-top:12px"' : '') + '><h2>새 실전</h2>' +
      '<select id="set" class="sel">' + names.map(function (n) {
        return '<option' + (n === last ? ' selected' : '') + '>' + esc(n) + '</option>';
      }).join('') + '</select>' +
      '<div class="row" style="margin-top:10px"><button class="btn" data-act="full">전체 실전</button>' +
      '<button class="btn primary" data-act="rc">RC 실전 75분</button></div></div>';
    var rn = T.omrRecall().length;
    if (rn) h += '<button class="btn" data-act="recall" style="margin-bottom:10px">회상<span class="sub">' + rn + '문항</span></button>';
    h += '<div class="row"><button class="btn" data-act="key">세트 등록</button>' +
      '<button class="btn" data-act="scale">환산표</button></div>';
    var done = load().filter(function (x) { return x.done; }).reverse();
    if (done.length) {
      h += '<div class="card" style="margin-top:12px"><h2>기록</h2><ul class="list">' + done.map(function (x) {
        var st = T.omrStats(x), rc = st.area.RC;
        return '<li class="tap" data-sum="' + x.id + '">' + T.dayKey(x.startedAt).slice(5).replace('-', '/') + ' ' +
          esc(x.set) + '<span class="nums">' + T.MODE_LABEL[x.mode] +
          (rc ? ' · RC ' + rc.t + '·' + rc.f : '') + '</span></li>';
      }).join('') + '</ul></div><button class="btn" data-act="csv">CSV</button>';
    }
    app.innerHTML = h;
    dockIn.innerHTML = '';
  }

  /* ---------- 실전 ---------- */
  function rowHtml(s, n) {
    var it = s.items[n] || {};
    return '<div class="omr-row" id="r' + n + '"><span class="no">' + n + '</span>' +
      ABCD.map(function (a) {
        var cls = 'bub' + (it.f === a ? ' on' : '') + (it.t === a && it.f !== a ? ' was' : '');
        return '<button class="' + cls + '" data-n="' + n + '" data-a="' + a + '">' + a + '</button>';
      }).join('') +
      '<button class="flg' + (it.g ? ' on' : '') + '" data-n="' + n + '" data-f="g">찍음</button>' +
      '<button class="flg' + (it.h ? ' on' : '') + '" data-n="' + n + '" data-f="h">헷갈림</button>' +
      (it.x ? '<i class="ext-dot"></i>' : '') + '</div>';
  }
  function redrawRow(s, n) {
    var el = document.getElementById('r' + n);
    if (el) el.outerHTML = rowHtml(s, n);   // 그 줄만 바꿔 스크롤 유지
  }

  function renderRun(s) {
    var rc = s.phase === 'rc';
    top.innerHTML = '<button class="link" data-act="home">← 목록</button><h1>' + esc(T.roundOf(s.set)) + '</h1>' +
      '<span class="meta" id="clock"></span>';
    var lo = rc ? 101 : 1, hi = rc ? 200 : 100, h = '';
    T.PARTS.forEach(function (p) {
      if (p[1] < lo || p[2] > hi) return;
      h += '<div class="part">' + p[0].replace('P', 'Part ') + '</div>';
      for (var n = p[1]; n <= p[2]; n++) h += rowHtml(s, n);
    });
    app.innerHTML = '<div class="omr">' + h + '</div>';
    renderDock(s);
    if (rc) { tick(); timer = setInterval(tick, 1000); }
  }
  function renderDock(s) {
    if (s.phase === 'lc') {
      dockIn.innerHTML = '<div class="row"><button class="btn" data-act="finish">종료</button>' +
        '<button class="btn primary" data-act="rcstart">RC 시작</button></div>';
    } else {
      var n7 = s.laps.filter(function (l) { return l.k === 'p7'; }).length;
      dockIn.innerHTML = '<div class="laps">' +
        '<button class="btn" data-lap="p5">Part 5 종료</button>' +
        '<button class="btn" data-lap="p6">Part 6 종료</button>' +
        '<button class="btn primary" data-lap="p7">Part 7 지문 완료<span class="sub">' + n7 + '</span></button>' +
        '<button class="btn" data-act="finish">종료</button></div>';
    }
    fitDock();
  }
  // 경과 = 지금 − 저장된 RC 시작 시각 (표시만 1초마다 갱신)
  function tick() {
    var s = active(load()), el = document.getElementById('clock');
    if (!s || !el || !s.rcStart) return;
    var ms = Date.now() - s.rcStart;
    var ext = ms > T.RC_MS;
    el.textContent = ext ? '연장 +' + T.mss(ms - T.RC_MS) : T.mss(ms) + ' / 75:00';
    top.classList.toggle('ext', ext);
  }

  /* ---------- 결과 ---------- */
  function renderSum() {
    var s = load().filter(function (x) { return x.id === sumId; })[0];
    if (!s) return go('home');
    top.innerHTML = '<button class="link" data-act="home">← 목록</button><h1>' + esc(T.roundOf(s.set)) + '</h1>';
    app.innerHTML = '<div class="card"><pre class="sum">' + esc(T.omrBlock(s)) + '</pre></div>' +
      '<button class="btn" data-act="del">삭제</button>';
    dockIn.innerHTML = T.omrStats(s).list.length ? '<button class="btn primary" data-act="rev">풀이</button>' : '';
  }

  /* ---------- 풀이일: 분류·1줄 해설·사진 ---------- */
  function renderRev() {
    var s = bySid(sumId);
    if (!s) return go('home');
    var list = T.omrStats(s).list;
    top.innerHTML = '<button class="link" data-act="sum">← 결과</button><h1>' + esc(T.roundOf(s.set)) + ' 풀이</h1>' +
      '<span class="meta" id="rvcount"></span>';
    app.innerHTML = list.map(revCard).join('');
    dockIn.innerHTML = '';
    revCount(list);
    list.forEach(function (x) { drawPhotos(s.id, x.n, true); });
  }
  function revCard(x) {
    var allowed = x.ok ? 'AB' : 'CD';   // 최종 답이 정답이면 A·B, 오답·미응답이면 C·D
    return '<div class="card rv" id="v' + x.n + '">' +
      '<div class="rv-h"><b class="' + (x.ok ? 'ok' : 'ng') + '">' + x.n + '</b> ' + x.part +
      ' · 내 답 ' + (x.ans || '없음') + ' · 정답 ' + (x.key || '?') +
      (x.flags.length ? ' <span class="muted">' + x.flags.join('·') + '</span>' : '') + '</div>' +
      '<div class="rx">' + ABCD.map(function (k) {
        return '<button class="rxb' + (x.c === k ? ' on' : '') + '" data-n="' + x.n + '" data-c="' + k + '"' +
          (allowed.indexOf(k) < 0 ? ' disabled' : '') + '><b>' + k + '</b><small>' + RXS[k] + '</small></button>';
      }).join('') + '</div>' +
      '<input class="note" data-e="' + x.n + '" maxlength="200" placeholder="1줄 해설" value="' + esc(x.e) + '">' +
      '<div class="phs" id="ph' + x.n + '"></div></div>';
  }
  function revCount(list) {
    var el = document.getElementById('rvcount');
    if (el) el.textContent = list.filter(function (x) { return x.c; }).length + '/' + list.length;
  }
  function classify(n, c) {
    var s = updateById(sumId, function (s) {
      var it = s.items[n] || (s.items[n] = {});
      it.c = it.c === c ? '' : c;
      it.cu = Date.now();
    });
    if (!s) return;
    // 분류 버튼만 바꿈(해설 입력칸·사진·스크롤 유지)
    var el = document.getElementById('v' + n);
    if (el) el.querySelectorAll('.rxb').forEach(function (b) { b.classList.toggle('on', b.dataset.c === s.items[n].c); });
    revCount(T.omrStats(s).list);
  }
  function note(n, v) {
    updateById(sumId, function (s) {
      var it = s.items[n] || (s.items[n] = {}), now = Date.now();
      it.e = v.trim();
      if (!it.e) delete it.eu;
      else if (!it.eu) it.eu = now;   // 회상은 처음 쓴 날 다음 날부터
      it.cu = now;
    });
  }
  // edit: 풀이 화면(사진 추가·삭제) / 아니면 회상 화면("문제 보기"로 펼침)
  function drawPhotos(sid, n, edit) {
    T.photoList(sid, n).then(function (ps) {
      var box = document.getElementById('ph' + n);
      if (!box) return;
      var imgs = ps.map(function (p) {
        var u = URL.createObjectURL(p.blob);
        urls.push(u);
        return '<img src="' + u + '" data-pid="' + p.id + '" data-n="' + n + '" alt="">';
      }).join('');
      if (edit) {
        box.innerHTML = imgs + '<label class="phadd">사진<input type="file" accept="image/*" multiple data-ph="' + n + '"></label>';
      } else if (ps.length) {
        box.innerHTML = '<button class="tr-toggle" data-act="pshow">문제 보기</button><div class="phimgs" hidden>' + imgs + '</div>';
      }
    }, function () { /* IndexedDB 미지원: 사진 없이 사용 */ });
  }
  function addPhotos(n, files) {
    var sid = sumId;
    files.reduce(function (p, f) {
      return p.then(function () { return T.shrinkImage(f); }).then(function (b) { return T.photoAdd(sid, n, b); });
    }, Promise.resolve()).then(function () { drawPhotos(sid, n, true); }, function () {
      T.toast('사진 저장 실패');
      drawPhotos(sid, n, true);
    });
  }
  function showPhoto(img) {
    viewing = { pid: img.dataset.pid, n: +img.dataset.n };
    var ov = document.createElement('div');
    ov.className = 'ov';
    ov.id = 'ov';
    ov.innerHTML = '<img src="' + img.src + '" alt=""><div class="row">' +
      (view === 'rev' ? '<button class="btn" data-ov="del">삭제</button>' : '') +
      '<button class="btn primary" data-ov="close">닫기</button></div>';
    document.body.appendChild(ov);
  }
  function closePhoto() {
    var ov = document.getElementById('ov');
    if (ov) ov.remove();
    viewing = null;
  }

  /* ---------- 회상 ---------- */
  function startRecall() {
    var list = T.omrRecall();
    for (var i = list.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1)), t = list[i];
      list[i] = list[j]; list[j] = t;
    }
    recall = { list: list, i: 0, back: false };
    go('recall');
  }
  function renderRecall() {
    if (!recall || !recall.list.length) return go('home');
    var r = recall, x = r.list[r.i];
    top.innerHTML = '<button class="link" data-act="home">← 목록</button><h1>회상</h1>' +
      '<span class="meta">' + (r.i + 1) + ' / ' + r.list.length + '</span>';
    app.innerHTML = '<div class="card"><div class="muted">' + esc(T.bookOf(x.set)) + '</div>' +
      '<p class="rc-no">' + esc(T.roundOf(x.set)) + '-' + x.n + ' <span class="muted">' + x.part + '</span></p>' +
      '<p class="stat">내 답 <b class="' + (x.ok ? 'ok' : 'ng') + '">' + (x.ans || '없음') + '</b> · 정답 <b class="ok">' +
      (x.key || '?') + '</b></p><div class="phs" id="ph' + x.n + '"></div></div>' +
      (r.back ? '<div class="card"><p class="stat" id="rcback">' + esc(x.e) + '</p></div>' : '');
    dockIn.innerHTML = r.back
      ? '<button class="btn primary" data-act="rnext">' + (r.i + 1 < r.list.length ? '다음' : '끝') + '</button>'
      : '<button class="btn primary" data-act="rflip">뒤집기</button>';
    drawPhotos(x.sid, x.n, false);
  }

  /* ---------- 세트 등록 ---------- */
  function renderKey() {
    top.innerHTML = '<button class="link" data-act="home">← 목록</button><h1>세트 등록</h1>';
    var f = keyForm();
    if (!draft) draft = loadDraft(f);
    app.innerHTML = bookList() +
      '<div class="card"><label class="fl">교재명<input id="kbook" list="books" value="' + esc(f.book) + '"></label>' +
      '<label class="fl">회차<input id="kround" value="' + esc(f.round) + '"></label>' +
      '<label class="fl">영역<select id="karea"><option' + (f.area === 'LC' ? ' selected' : '') + '>LC</option>' +
      '<option' + (f.area === 'RC' ? ' selected' : '') + '>RC</option></select></label>' +
      '<textarea id="kpaste" class="exp" placeholder="ABCD…"></textarea>' +
      '<button class="btn" data-act="kpaste">붙여넣기</button></div>' +
      '<div class="omr" id="kgrid"></div>';
    dockIn.innerHTML = '<button class="btn primary" data-act="ksave">저장 <span id="kcount"></span></button>';
    drawKeyGrid();
  }
  // 입력칸은 두고 정답 격자만 다시 그림(입력 중 포커스 유지)
  function drawKeyGrid() {
    var lo = keyForm().area === 'LC' ? 1 : 101, h = '';
    for (var n = lo; n < lo + 100; n++) {
      h += '<div class="omr-row" id="k' + n + '"><span class="no">' + n + '</span>' + ABCD.map(function (a) {
        return '<button class="bub' + (draft[n] === a ? ' on' : '') + '" data-k="' + n + '" data-a="' + a + '">' + a + '</button>';
      }).join('') + '</div>';
    }
    document.getElementById('kgrid').innerHTML = h;
    countDraft();
  }
  function keyForm() {
    var b = document.getElementById('kbook'), r = document.getElementById('kround'), a = document.getElementById('karea');
    var k = T.get('omr.keyForm', {}) || {};
    return { book: b ? b.value.trim() : (k.book || ''), round: r ? r.value.trim() : (k.round || ''),
      area: a ? a.value : (k.area || 'RC') };
  }
  function loadDraft(f) {
    var set = T.omrSets()[f.book + '-' + f.round], out = {};
    if (set) Object.keys(set.key).forEach(function (n) { out[n] = set.key[n]; });
    return out;
  }
  function countDraft() {
    var f = keyForm(), lo = f.area === 'LC' ? 1 : 101, c = 0;
    for (var n = lo; n < lo + 100; n++) if (draft[n]) c++;
    var el = document.getElementById('kcount');
    if (el) el.textContent = c + '/100';
  }
  function keySave() {
    var f = keyForm();
    if (!f.book || !f.round || f.book.indexOf('-') >= 0) return T.toast('교재명·회차 확인');
    var lo = f.area === 'LC' ? 1 : 101, key = {};
    for (var n = lo; n < lo + 100; n++) {
      if (!draft[n]) return T.toast(n + '번 비어 있음');
      key[n] = draft[n];
    }
    var name = f.book + '-' + f.round, custom = T.get('omr.customSets', {}) || {};
    custom[name] = custom[name] || { key: {} };
    Object.assign(custom[name].key, key);
    T.set('omr.customSets', custom);
    T.set('omr.lastSet', name);
    T.toast('저장됨');
    draft = null;
    go('home');
  }

  /* ---------- 환산표 ---------- */
  function renderScale() {
    top.innerHTML = '<button class="link" data-act="home">← 목록</button><h1>환산표</h1>';
    var last = T.get('omr.lastSet', ''), book = last ? T.bookOf(last) : (books()[0] || '');
    var cur = document.getElementById('sbook');
    if (cur) book = cur.value.trim();
    var sc = T.omrScale(book);
    app.innerHTML = bookList() +
      '<div class="card"><label class="fl">교재명<input id="sbook" list="books" value="' + esc(book) + '"></label>' +
      '<textarea id="spaste" class="exp" placeholder="RC 0 5 5 5"></textarea>' +
      '<button class="btn" data-act="ssave">저장</button></div>' +
      ['LC', 'RC'].map(function (a) {
        if (!sc[a]) return '';
        return '<div class="card"><h2>' + a + '</h2><pre class="sum">' + sc[a].map(function (r) {
          return r[0] + '~' + r[1] + '  →  ' + (r[2] === r[3] ? r[2] : r[2] + '~' + r[3]);
        }).join('\n') + '</pre></div>';
      }).join('');
    dockIn.innerHTML = '';
  }
  // 줄마다 [교재명,] 영역, 정답수 하한, 상한, 점수 하한, 상한 (탭·쉼표·공백 구분, 엑셀 복사 가능)
  function scaleSave() {
    var book = document.getElementById('sbook').value.trim();
    if (!book) return T.toast('교재명 확인');
    var acc = {}, bad = 0;
    document.getElementById('spaste').value.split(/\r?\n/).forEach(function (line) {
      line = line.trim();
      if (!line) return;
      var tk = line.split(/[\t,]/).map(function (x) { return x.trim(); }).filter(Boolean);
      if (tk.length < 5) tk = line.split(/\s+/);
      tk = tk.slice(-5);
      var area = (tk[0] || '').toUpperCase(), nums = tk.slice(1).map(Number);
      if ((area !== 'LC' && area !== 'RC') || nums.some(isNaN)) { if (!/[가-힣]/.test(line)) bad++; return; }
      (acc[area] = acc[area] || []).push(nums);
    });
    var areas = Object.keys(acc);
    if (bad || !areas.length) return T.toast('형식 확인');
    for (var i = 0; i < areas.length; i++) {
      if (!T.checkScale(acc[areas[i]])) return T.toast(areas[i] + ' 0~100 구간 확인');
      acc[areas[i]].sort(function (a, b) { return a[0] - b[0]; });
    }
    var all = T.get('omr.customScale', {}) || {};
    all[book] = Object.assign(all[book] || {}, acc);
    T.set('omr.customScale', all);
    T.toast('저장됨');
    render();
  }

  /* ---------- 입력 ---------- */
  document.addEventListener('click', function (e) {
    var ovb = e.target.closest('[data-ov]');
    if (ovb) {
      if (ovb.dataset.ov === 'del' && viewing && confirm('사진을 지울까요?')) {
        var n = viewing.n;
        T.photoDel(viewing.pid).then(function () { drawPhotos(sumId, n, true); });
      }
      return closePhoto();
    }
    var img = e.target.closest('img[data-pid]');
    if (img) return showPhoto(img);
    var li = e.target.closest('[data-sum]');
    if (li) { sumId = li.dataset.sum; return go('sum'); }
    var b = e.target.closest('button');
    if (!b) return;
    var d = b.dataset;
    if (d.n && d.c) return classify(+d.n, d.c);
    if (d.n && d.a) return mark(+d.n, d.a);
    if (d.n && d.f) return flag(+d.n, d.f);
    if (d.k) {
      draft[d.k] = draft[d.k] === d.a ? '' : d.a;
      b.parentNode.querySelectorAll('.bub').forEach(function (x) { x.classList.toggle('on', draft[d.k] === x.dataset.a); });
      return countDraft();
    }
    if (d.lap) return lap(d.lap);
    switch (d.act) {
      case 'resume': return go('run');
      case 'full': case 'rc':
        T.set('omr.lastSet', document.getElementById('set').value);
        return start(d.act);
      case 'rcstart': return rcStart();
      case 'finish': return finish();
      case 'home': draft = null; return go('home');
      case 'key': draft = null; return go('key');
      case 'scale': return go('scale');
      case 'csv': return T.download('toeic-omr-' + T.stamp() + '.csv', T.omrCsv(), 'text/csv;charset=utf-8');
      case 'kpaste':
        var f = keyForm(), lo = f.area === 'LC' ? 1 : 101;
        var s = document.getElementById('kpaste').value.toUpperCase().replace(/[^ABCD]/g, '');
        if (s.length !== 100) return T.toast(s.length + '자 (100자 필요)');
        for (var i = 0; i < 100; i++) draft[lo + i] = s[i];
        return drawKeyGrid();
      case 'ksave': return keySave();
      case 'ssave': return scaleSave();
      case 'del':
        if (!confirm('이 기록을 지울까요?')) return;
        save(load().filter(function (x) { return x.id !== sumId; }));
        T.photoDelSession(sumId).catch(function () {});
        return go('home');
      case 'sum': return go('sum');
      case 'rev': return go('rev');
      case 'recall': return startRecall();
      case 'rflip': recall.back = true; return render();
      case 'rnext':
        if (recall.i + 1 >= recall.list.length) { recall = null; return go('home'); }
        recall.i++; recall.back = false;
        return go('recall');
      case 'pshow':
        var box = b.nextElementSibling;
        box.hidden = !box.hidden;
        return;
    }
  });
  document.addEventListener('input', function (e) {
    var n = e.target.dataset && e.target.dataset.e;
    if (n) note(+n, e.target.value);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target.dataset && e.target.dataset.e) e.target.blur();
  });
  document.addEventListener('change', function (e) {
    if (e.target.dataset && e.target.dataset.ph) {
      addPhotos(+e.target.dataset.ph, [].slice.call(e.target.files || []));
      return;
    }
    var id = e.target.id;
    if (id === 'kbook' || id === 'kround' || id === 'karea') {
      var f = keyForm();
      T.set('omr.keyForm', f);
      // 이미 있는 세트 이름이면 그 정답을 불러오고, 새 이름이면 입력 중인 것을 유지
      if (T.omrSets()[f.book + '-' + f.round]) draft = loadDraft(f);
      drawKeyGrid();
    }
    if (id === 'sbook') render();
  });
  document.addEventListener('visibilitychange', function () {
    // 숨겨지면 브라우저가 Wake Lock 을 풀므로 돌아올 때 다시 요청
    if (!document.hidden && view === 'run') {
      tick();
      var s = active(load());
      T.wakeLock(false);
      if (s && s.phase === 'rc') T.wakeLock(true);
    }
  });
  window.addEventListener('resize', fitDock);

  if (active(load())) go('run');
  else go('home');
})();
