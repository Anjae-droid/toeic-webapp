/* 2모듈 Part 5 고난도 */
(function () {
  'use strict';
  var T = window.TOEIC;
  var Q = window.PART5 || [];
  var M = T.p5Map();
  var top = document.getElementById('top');
  var app = document.getElementById('app');
  var dock = document.getElementById('dock');
  var dockIn = document.getElementById('dock-in');
  var esc = T.esc;

  var view = 'home';   // home | q | done
  var doneId = null;

  /* ---------- 세션 ---------- */
  function load() { return T.p5Sessions(); }
  function save(list) { T.set('part5.sessions', list); }
  function active(list) {
    for (var i = list.length - 1; i >= 0; i--) if (!list[i].done) return list[i];
    return null;
  }
  // 진행 중 세션을 고치고 저장
  function update(fn) {
    var list = load(), s = active(list);
    if (!s) return null;
    fn(s);
    s.updatedAt = Date.now();
    save(list);
    return s;
  }

  function start(mode, queue) {
    if (!queue.length) return;
    var list = load(), cur = active(list);
    if (cur) {
      if (!confirm('진행 중인 풀이를 끝내고 새로 시작할까요?')) return;
      if (!Object.keys(cur.items).length) list.splice(list.indexOf(cur), 1);
      else { cur.done = true; cur.updatedAt = Date.now(); }
    }
    var now = Date.now();
    list.push({ id: T.uid(), startedAt: now, updatedAt: now, mode: mode, queue: queue,
      pos: 0, cur: null, done: false, items: {} });
    save(list);
    openQ();
  }

  /* ---------- 문항 시간(숨김 구간 제외) ---------- */
  function enterQ(s, now) {
    var n = s.queue[s.pos];
    if (!s.cur || s.cur.n !== n) { s.cur = T.watch.start(now); s.cur.n = n; }
    else if (!s.items[n]) T.watch.resume(s.cur, now);
  }
  function pauseQ(now) {
    update(function (s) {
      if (s.cur && !s.items[s.queue[s.pos]]) T.watch.pause(s.cur, now);
    });
  }
  function openQ() {
    var now = Date.now();
    update(function (s) { enterQ(s, now); });
    view = 'q';
    render(true);
  }

  function answer(letter) {
    var now = Date.now();
    update(function (s) {
      var n = s.queue[s.pos];
      if (s.items[n] || !M[n]) return;
      s.items[n] = { ans: letter, ok: letter === M[n].a, sec: Math.round(T.watch.ms(s.cur, now) / 1000), at: now };
    });
    var y = window.scrollY;
    render();
    window.scrollTo(0, y);
  }

  function next() {
    var now = Date.now(), finished = null;
    update(function (s) {
      s.pos++;
      s.cur = null;
      if (s.pos >= s.queue.length) { s.done = true; finished = s.id; }
      else enterQ(s, now);
    });
    if (finished) { doneId = finished; view = 'done'; }
    render(true);
  }

  /* ---------- 화면 ---------- */
  function fitDock() {
    dock.hidden = !dockIn.innerHTML || document.body.classList.contains('typing');
    app.style.paddingBottom = dock.hidden ? '' : (dock.offsetHeight + 16) + 'px';
    var q = view === 'q' && !dock.hidden;
    app.classList.toggle('qview', q);
    app.style.minHeight = q ? (window.innerHeight - top.offsetHeight) + 'px' : '';
  }

  function render(resetScroll) {
    var s = active(load());
    if (view === 'q' && !s) view = 'home';
    if (view === 'q') renderQ(s);
    else if (view === 'done') renderDone();
    else renderHome(s);
    fitDock();
    if (resetScroll) window.scrollTo(0, 0);
  }

  function sentence(q) {
    return esc(q.q).replace('-------', '<span class="blank">-------</span>');
  }

  function renderQ(s) {
    var n = s.queue[s.pos], q = M[n], it = s.items[n];
    top.innerHTML = '<button class="link" data-act="home">← 목록</button><h1>P5-' + n + '</h1>' +
      '<span class="meta">' + (s.pos + 1) + ' / ' + s.queue.length + '</span>';
    if (!q) {
      app.innerHTML = '<div class="card">P5-' + n + ' 없음</div>';
      dockIn.innerHTML = '<button class="btn primary" data-act="next">다음</button>';
      return;
    }
    // 위·아래 빈칸을 같은 비율로 나눠 문제를 선지 쪽으로 내림(빈 공간의 절반)
    var h = '<div class="gap"></div><div class="card"><p class="q-text">' + sentence(q) + '</p></div>';
    if (it) {
      var target = T.settings().targetSec;
      var exps = T.p5Exps();
      h += '<div class="card">' +
        '<p class="result ' + (it.ok ? 'ok' : 'ng') + '">' +
        (it.ok ? 'O 정답 ' + q.a : 'X 내 답 ' + it.ans + ' · 정답 ' + q.a) +
        ' <span class="t' + (it.sec > target ? ' over' : '') + '">' + it.sec + '초</span></p>' +
        (q.tag ? '<span class="tag">' + esc(q.tag) + '</span>' : '') +
        '<textarea class="exp" data-n="' + n + '" placeholder="해설">' +
        esc(exps[n] && exps[n].t || '') + '</textarea>' +
        '<button class="tr-toggle" data-act="tr">해석</button>' +
        '<p class="tr" id="tr" hidden>' + esc(q.tr) + '</p>' +
        '</div>';
    }
    app.innerHTML = h + '<div class="gap"></div>';
    var opts = '<div class="opts">' + ['A', 'B', 'C', 'D'].map(function (k, i) {
      var cls = 'opt';
      if (it && k === q.a) cls += ' is-correct';
      else if (it && k === it.ans) cls += ' is-wrong';
      return '<button class="' + cls + '" data-ans="' + k + '"' + (it ? ' disabled' : '') + '>' +
        '<span class="k">(' + k + ')</span>' + esc(q.o[i]) + '</button>';
    }).join('') + '</div>';
    if (it) {
      opts += '<button class="btn primary" data-act="next">' +
        (s.pos + 1 < s.queue.length ? '다음' : '완료') + '</button>';
    }
    dockIn.innerHTML = opts;
  }

  function tagCounts() {
    var acc = {};
    Q.forEach(function (q) {
      if (!q.tag) return;
      (acc[q.tag] = acc[q.tag] || []).push(q.n);
    });
    return Object.keys(acc).sort().map(function (t) { return { tag: t, nums: acc[t] }; });
  }

  function renderHome(s) {
    top.innerHTML = '<a href="index.html">← 처음</a><h1>Part 5 고난도</h1>';
    var h = '';
    if (s) {
      h += '<button class="btn primary" data-act="resume">이어 풀기<span class="sub">P5-' +
        s.queue[s.pos] + ' · ' + (s.pos + 1) + ' / ' + s.queue.length + '</span></button>';
    }
    var wrong = T.p5WrongLatest();
    h += '<button class="btn" data-act="all">처음부터<span class="sub">1~' + Q.length + '</span></button>';
    h += '<button class="btn" data-act="wrong"' + (wrong.length ? '' : ' disabled') +
      '>오답만<span class="sub">' + wrong.length + '문항</span></button>';
    var tags = tagCounts();
    if (tags.length) {
      h += '<div class="card" style="margin-top:12px"><h2>태그별</h2><div class="chips">' +
        tags.map(function (t, i) {
          return '<button class="chip" data-tag="' + i + '">' + esc(t.tag) + '<b>' + t.nums.length + '</b></button>';
        }).join('') + '</div></div>';
    }
    var pts = T.p5WrongPoints();
    if (pts.length) {
      h += '<div class="card"><h2>오답 포인트</h2><ul class="list">' + pts.map(function (p) {
        return '<li>' + esc(p.tag) + ' <b>' + p.count + '</b><span class="nums">' +
          p.nums.map(function (n) { return 'P5-' + n; }).join(', ') + '</span></li>';
      }).join('') + '</ul></div>';
    }
    if (T.p5Attempts().length) h += '<button class="btn" data-act="csv">CSV</button>';
    app.innerHTML = h;
    dockIn.innerHTML = '';
  }

  function renderDone() {
    var s = load().filter(function (x) { return x.id === doneId; })[0];
    top.innerHTML = '<h1>결과</h1>';
    if (!s) { view = 'home'; return render(true); }
    var items = Object.keys(s.items).map(function (n) { var it = s.items[n]; it.n = +n; return it; })
      .sort(function (a, b) { return a.at - b.at; });
    var ok = items.filter(function (x) { return x.ok; }).length;
    var target = T.settings().targetSec;
    var avg = items.length ? Math.round(items.reduce(function (a, x) { return a + x.sec; }, 0) / items.length) : 0;
    var over = items.filter(function (x) { return x.sec > target; }).length;
    var wrong = items.filter(function (x) { return !x.ok; });
    var h = '<div class="card"><p class="stat">풀이 ' + items.length + ' · 정답 ' + ok +
      (items.length ? ' (' + Math.round(ok * 100 / items.length) + '%)' : '') + '</p>' +
      '<p class="stat muted">평균 ' + avg + '초 · 목표 ' + target + '초 초과 ' + over + '</p></div>';
    if (wrong.length) {
      h += '<div class="card"><h2>오답</h2><ul class="list">' + wrong.map(function (x) {
        var q = M[x.n] || {};
        return '<li>P5-' + x.n + ' · ' + esc(q.tag || '') + '<span class="nums">내 답 ' + x.ans +
          ' · 정답 ' + q.a + ' · ' + x.sec + '초</span></li>';
      }).join('') + '</ul></div>';
    }
    h += '<button class="btn primary" data-act="home">목록</button>';
    app.innerHTML = h;
    dockIn.innerHTML = '';
  }

  /* ---------- 입력 ---------- */
  document.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.ans) return answer(b.dataset.ans);
    if (b.dataset.tag != null) {
      var t = tagCounts()[+b.dataset.tag];
      return t && start('tag:' + t.tag, t.nums.slice());
    }
    switch (b.dataset.act) {
      case 'next': return next();
      case 'resume': return openQ();
      case 'all': return start('all', Q.map(function (q) { return q.n; }));
      case 'wrong': return start('wrong', T.p5WrongLatest());
      case 'home':
        if (view === 'q') pauseQ(Date.now());
        view = 'home';
        return render(true);
      case 'tr':
        var tr = document.getElementById('tr');
        if (tr) tr.hidden = !tr.hidden;
        return;
      case 'csv':
        return T.download('toeic-part5-' + T.stamp() + '.csv', T.p5Csv(), 'text/csv;charset=utf-8');
    }
  });

  app.addEventListener('input', function (e) {
    var ta = e.target;
    if (!ta.classList.contains('exp')) return;
    var exps = T.p5Exps();
    exps[ta.dataset.n] = { t: ta.value, u: Date.now() };
    T.set('part5.exps', exps);
  });
  // 해설 입력 중 키보드가 열려 화면이 줄었을 때만 하단 영역을 숨김
  var maxH = 0, maxW = 0;
  function viewH() { return window.visualViewport ? window.visualViewport.height : window.innerHeight; }
  function syncTyping() {
    if (window.innerWidth !== maxW) { maxW = window.innerWidth; maxH = 0; }
    maxH = Math.max(maxH, viewH());
    var focused = document.activeElement && document.activeElement.tagName === 'TEXTAREA';
    var on = focused && viewH() < maxH * 0.8;
    if (on !== document.body.classList.contains('typing')) {
      document.body.classList.toggle('typing', on);
      fitDock();
    }
  }
  app.addEventListener('focusin', function () { setTimeout(syncTyping, 300); });
  app.addEventListener('focusout', function () { setTimeout(syncTyping, 0); });
  if (window.visualViewport) window.visualViewport.addEventListener('resize', syncTyping);
  syncTyping();

  document.addEventListener('visibilitychange', function () {
    if (view !== 'q') return;
    var now = Date.now();
    if (document.hidden) pauseQ(now);
    else update(function (s) { if (s.cur && !s.items[s.queue[s.pos]]) T.watch.resume(s.cur, now); });
  });
  window.addEventListener('pagehide', function () { if (view === 'q') pauseQ(Date.now()); });
  window.addEventListener('resize', function () { syncTyping(); fitDock(); });

  /* ---------- 시작 ---------- */
  if (active(load())) openQ();
  else render(true);
})();
