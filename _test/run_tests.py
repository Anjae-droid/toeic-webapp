"""토익 웹앱 회귀 테스트 (Playwright, file:// 로 직접 열기)

사용: python _test/run_tests.py [--shots]
  --shots  모바일 화면 스크린샷을 _test/shots/ 에 저장
브라우저는 Playwright Chromium → Edge → Chrome 순으로 찾는다.
"""
import csv
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
URL_INDEX = (ROOT / 'index.html').as_uri()
URL_P5 = (ROOT / 'part5.html').as_uri()
SHOTS = '--shots' in sys.argv
MOBILE = {'width': 390, 'height': 760}
DAY0 = '2026-12-06T09:00:00'   # 가짜 시계 시작(로컬 시각)

results = []


def check(name, cond, detail=''):
    results.append((name, bool(cond), detail))
    print(('  PASS ' if cond else '  FAIL ') + name + ('' if cond else f'  — {detail}'))


def launch(p):
    for kw in ({}, {'channel': 'msedge'}, {'channel': 'chrome'}):
        try:
            return p.chromium.launch(**kw)
        except Exception:
            continue
    raise SystemExit('브라우저를 찾지 못함')


def new_page(browser, viewport=MOBILE, clock=True):
    ctx = browser.new_context(viewport=viewport, accept_downloads=True)
    page = ctx.new_page()
    page.on('pageerror', lambda e: check('JS 오류 없음', False, str(e)))
    if clock:
        page.clock.install(time=DAY0)
    return ctx, page


def set_hidden(page, hidden):
    page.evaluate("""h => {
        Object.defineProperty(document, 'hidden', {configurable: true, get: () => h});
        Object.defineProperty(document, 'visibilityState', {configurable: true, get: () => h ? 'hidden' : 'visible'});
        document.dispatchEvent(new Event('visibilitychange'));
    }""", hidden)


def ls(page):
    return page.evaluate('() => Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)]))')


def shot(page, name):
    if SHOTS:
        d = ROOT / '_test' / 'shots'
        d.mkdir(exist_ok=True)
        page.screenshot(path=str(d / f'{name}.png'), full_page=False)


# ---------------------------------------------------------------- 테스트
def t_storage_isolation(browser):
    print('[hkh. 키 보존 — 백업·불러오기·초기화]')
    ctx, page = new_page(browser)
    page.goto(URL_INDEX)
    page.evaluate("""() => {
        localStorage.setItem('hkh.sessions', '[{"id":"h1"}]');
        localStorage.setItem('hkh.settings', '{"x":1}');
        localStorage.setItem('toeic.settings', '{"targetSec":25}');
    }""")
    with page.expect_download() as dl:
        page.click('#backup')
    data = json.loads(Path(dl.value.path()).read_text(encoding='utf-8'))
    keys = list(data['data'].keys())
    check('백업 파일에 toeic. 키만', keys and all(k.startswith('toeic.') for k in keys), keys)

    # 백업 파일에 hkh. 키가 섞여 있어도 불러오기가 쓰지 않음
    bad = {'app': 'toeic', 'v': 1, 'data': {'hkh.sessions': [], 'hkh.new': 1, 'toeic.part5.exps': {'3': {'t': 'x', 'u': 1}}}}
    f = Path(tempfile.mkdtemp()) / 'b.json'
    f.write_text(json.dumps(bad), encoding='utf-8')
    page.set_input_files('#file', str(f))
    page.wait_for_timeout(300)
    s = ls(page)
    check('불러오기 후 hkh. 값 그대로', s.get('hkh.sessions') == '[{"id":"h1"}]' and 'hkh.new' not in s, s)
    check('불러오기로 toeic. 값 반영', 'toeic.part5.exps' in s)

    page.on('dialog', lambda d: d.accept())
    page.click('#reset')
    page.wait_for_timeout(200)
    s = ls(page)
    check('초기화 후 toeic. 키 없음', not any(k.startswith('toeic.') for k in s), s)
    check('초기화 후 hkh. 키 그대로', s.get('hkh.sessions') == '[{"id":"h1"}]' and s.get('hkh.settings') == '{"x":1}', s)
    ctx.close()


def t_timer_and_flow(browser):
    print('[Part 5 — 타이머·태그 비노출·스크롤·다시 풀기]')
    ctx, page = new_page(browser)
    page.goto(URL_P5)
    shot(page, '1_home')
    page.click('[data-act=all]')
    check('1번 문항 표시', 'P5-1' in page.inner_text('#top'))
    check('풀기 전 태그 비노출', page.locator('.tag').count() == 0 and '문법 - 품사' not in page.content())
    g = page.evaluate("""() => {
        const c = document.querySelector('main .card').getBoundingClientRect();
        return [c.top - document.getElementById('top').getBoundingClientRect().bottom,
                document.getElementById('dock').getBoundingClientRect().top - c.bottom];
    }""")
    check('문제가 빈 공간 가운데(위·아래 간격 비슷)', abs(g[0] - g[1]) < 40, g)
    shot(page, '2_question')

    page.clock.run_for(10_000)
    page.reload()                                   # 새로 고침 후 이어짐
    check('새로 고침 후 같은 문항', 'P5-1' in page.inner_text('#top'))
    page.clock.run_for(5_000)
    set_hidden(page, True)
    page.clock.run_for(30_000)                      # 숨김 30초는 빼야 함
    set_hidden(page, False)
    page.clock.run_for(3_000)

    page.evaluate('window.scrollTo(0, 40)')
    y0 = page.evaluate('window.scrollY')
    page.click('[data-ans=A]')                      # 1번 정답은 B → 오답
    y1 = page.evaluate('window.scrollY')
    check('답 입력 후 스크롤 유지', y0 == y1, f'{y0} -> {y1}')
    res = page.inner_text('.result')
    check('소요 18초(숨김 30초 제외)', '18초' in res, res)
    check('풀이 후 태그 표시', page.locator('.tag').count() == 1)
    check('해석 기본 접힘', page.locator('#tr').is_hidden())
    page.click('[data-act=tr]')
    check('해석 펼침', page.locator('#tr').is_visible())
    page.fill('textarea.exp', '부사 자리')
    check('해설 입력 중(키보드 없음) 하단 유지', page.locator('#dock').is_visible())
    page.set_viewport_size({'width': MOBILE['width'], 'height': 420})   # 키보드 열림 흉내
    page.wait_for_timeout(50)
    check('키보드 열리면 하단 숨김', page.locator('#dock').is_hidden())
    page.set_viewport_size(MOBILE)                                       # 키보드 닫힘(포커스 유지)
    page.wait_for_timeout(50)
    check('키보드 닫히면 하단 다시 표시', page.locator('#dock').is_visible())
    page.evaluate('document.activeElement.blur()')
    page.evaluate('window.scrollTo(0, 0)')
    shot(page, '3_answered')

    page.click('[data-act=next]')
    page.click('[data-ans=B]')                      # 2번 정답 B
    check('정답 표시', page.inner_text('.result').startswith('O'))
    page.click('[data-act=next]')
    page.click('[data-act=home]')
    btn = page.inner_text('[data-act=wrong]')
    check('오답만 1문항', '1문항' in btn, btn)
    shot(page, '4_home_after')

    page.on('dialog', lambda d: d.accept())
    page.click('[data-act=wrong]')
    meta = page.inner_text('#top')
    check('오답만 = 최근 오답 1번', 'P5-1' in meta and '1 / 1' in meta, meta)
    page.click('[data-ans=B]')
    page.click('[data-act=next]')
    check('끝나면 결과 화면', '결과' in page.inner_text('#top'))
    page.click('[data-act=home]')
    check('다시 맞히면 오답만 0', '0문항' in page.inner_text('[data-act=wrong]'))

    tags = page.evaluate('() => PART5.filter(q => q.tag === "어휘").map(q => q.n)')
    page.locator('.chip', has_text='어휘').click()
    meta = page.inner_text('#top')
    check('태그별 = 어휘 문항 전부', f'P5-{tags[0]}' in meta and f'1 / {len(tags)}' in meta, meta)

    txt = page.evaluate('TOEIC.dayText()')
    check('기록 텍스트에 해설', '부사 자리' in txt, txt)
    csv_text = page.evaluate('TOEIC.p5Csv()')
    check('CSV BOM', csv_text.startswith('﻿'))
    ctx.close()


def t_merge_and_text(browser):
    print('[백업 병합·기록 텍스트 형식]')
    ctx, page = new_page(browser)
    page.goto(URL_INDEX)
    t = page.evaluate("new Date('2026-12-06T10:00:00').getTime()")
    out = page.evaluate("""t => {
        localStorage.setItem('toeic.part5.sessions', JSON.stringify([
          {id:'a', startedAt:t, updatedAt:100, done:true, items:{'1':{ans:'A',ok:false,sec:31,at:t}}},
          {id:'b', startedAt:t+1, updatedAt:500, done:true, items:{}}]));
        localStorage.setItem('toeic.part5.exps', JSON.stringify({'1':{t:'old',u:100}, '2':{t:'mine',u:900}}));
        TOEIC.restore({app:'toeic', v:1, data:{
          'toeic.part5.sessions':[
            {id:'a', startedAt:t, updatedAt:200, done:true, items:{'1':{ans:'A',ok:false,sec:31,at:t},'2':{ans:'B',ok:true,sec:12,at:t+5}}},
            {id:'b', startedAt:t+1, updatedAt:400, done:true, items:{'9':{ans:'A',ok:false,sec:9,at:t}}},
            {id:'c', startedAt:t+2, updatedAt:1, done:true, items:{}}],
          'toeic.part5.exps': {'1':{t:'new',u:200}, '2':{t:'theirs',u:300}}}});
        return {s: TOEIC.p5Sessions(), e: TOEIC.p5Exps()};
    }""", t)
    by = {s['id']: s for s in out['s']}
    check('같은 id: updatedAt 나중 쪽(들어온 쪽)', len(by['a']['items']) == 2)
    check('같은 id: updatedAt 나중 쪽(이 기기)', by['b']['items'] == {})
    check('새 id 추가', 'c' in by)
    check('해설 문항 단위 병합', out['e']['1']['t'] == 'new' and out['e']['2']['t'] == 'mine', out['e'])

    page.evaluate("""t => {
        localStorage.setItem('toeic.settings', JSON.stringify({targetSec: 20}));
        localStorage.setItem('toeic.part5.exps', JSON.stringify({'1':{t:'부사 자리',u:t}}));
        localStorage.setItem('toeic.part5.sessions', JSON.stringify([
          {id:'x', startedAt:t, updatedAt:t, done:true, items:{
            '1':{ans:'A',ok:false,sec:31,at:t}, '2':{ans:'B',ok:true,sec:12,at:t+1000},
            '3':{ans:'C',ok:true,sec:20,at:t+2000}}}]));
    }""", t)
    txt = page.evaluate("TOEIC.dayText('2026-12-06')")
    expect = ('[토익 학습 기록] 2026-12-06(일)\n\n'
              '■ Part 5 고난도 — 풀이 3문항 · 정답 2 (67%) · 평균 21초 (목표 20초 초과 1문항)\n'
              '[오답]\n'
              'P5-1 / 문법 - 품사 / 내 답 A·정답 B / 31초 / 부사 자리\n'
              '[오답 포인트 누적] 문법 - 품사 1')
    check('기록 텍스트 형식(6-6)', txt == expect, '\n' + txt)
    check('다른 날 기록 없음', page.evaluate("TOEIC.dayText('2026-12-07')") == '')
    ctx.close()


URL_OMR = (ROOT / 'omr.html').as_uri()
SET1 = 'YBM 실전토익 RC 1000 Vol.2-TEST 1'


def t_omr(browser):
    print('[1모듈 OMR — 시간 내/최종 답·랩·연장·환산·세트 등록]')
    ctx, page = new_page(browser)
    page.on('dialog', lambda d: d.accept())
    page.goto(URL_OMR)
    key = page.evaluate(f'() => SETS.sets[{json.dumps(SET1)}].key')
    check('정답키 TEST 1~10 미리 등록', page.evaluate('Object.keys(SETS.sets).length') == 10 and len(key) == 100)
    wrong = lambda n: 'A' if key[str(n)] != 'A' else 'B'
    page.select_option('#set', SET1)
    shot(page, '5_omr_home')
    page.click('[data-act=rc]')
    check('RC 실전 시작 → 101~200 표시', page.locator('#r101').count() == 1 and page.locator('#r1').count() == 0)

    def tap(n, a):
        page.click(f'#r{n} [data-a="{a}"]')

    def item(n):
        return page.evaluate(f'() => (TOEIC.omrSessions().slice(-1)[0].items[{n}] || {{}})')

    tap(101, key['101'])
    tap(102, wrong(102))
    page.click('#r102 [data-f=g]')
    tap(103, 'C'); tap(103, 'C')
    check('같은 선지 다시 누르면 지움', item(103).get('f') == '')
    page.evaluate('document.getElementById("r120").scrollIntoView()')
    y0 = page.evaluate('window.scrollY')
    tap(121, 'A')
    check('OMR 입력 후 스크롤 유지', page.evaluate('window.scrollY') == y0 and y0 > 0)
    tap(121, 'A')
    shot(page, '6_omr_run')

    page.clock.run_for(12 * 60_000); page.click('[data-lap=p5]')
    tap(131, key['131'])
    page.clock.run_for(7 * 60_000); page.click('[data-lap=p6]')        # 19:00 → P7 진입
    tap(147, key['147']); tap(148, key['148'])
    page.clock.run_for(2 * 60_000); page.click('[data-lap=p7]')        # 지문1 (~148) 2:00
    tap(149, key['149']); tap(150, wrong(150))
    page.clock.run_for(150_000); page.click('[data-lap=p7]')           # 지문2 (~150) 2:30
    page.reload()
    check('새로 고침 후 실전 이어짐', page.locator('#r101').count() == 1)
    clock = page.inner_text('#clock')
    check('경과 시간 이어짐(23:30)', clock.startswith('23:3'), clock)

    page.clock.run_for(52 * 60_000 + 30_000)                           # 76:00 → 연장
    page.clock.run_for(1000)
    check('75분 후 연장 표시', '연장' in page.inner_text('#clock'), page.inner_text('#clock'))
    tap(160, key['160'])
    tap(150, key['150'])                                               # 시간 내 오답 → 연장 중 정정
    i150, i160 = item(150), item(160)
    check('연장 중 정정: 시간 내 답 유지·최종 답 변경', i150.get('t') == wrong(150) and i150.get('f') == key['150'] and i150.get('x'), i150)
    check('연장 중 새 입력: 시간 내 답 없음', not i160.get('t') and i160.get('f') == key['160'] and i160.get('x'), i160)
    check('연장 입력 줄 표시', page.locator('#r150 .ext-dot').count() == 1)
    shot(page, '7_omr_ext')
    page.click('[data-act=finish]')

    st = page.evaluate('() => TOEIC.omrStats(TOEIC.omrSessions().slice(-1)[0])')
    rc = st['area']['RC']
    check('시간 내 정답 수', rc['t'] == 5, rc)          # 101,131,147,148,149
    check('무제한 정답 수', rc['f'] == 7, rc)           # + 150, 160
    near = lambda a, b: abs(a - b) < 2000   # 가짜 시계도 클릭 사이 실제 시간만큼 흐름
    check('P7 진입 = P6 종료(19:00)', near(st['p7in'], 19 * 60_000), st['p7in'])
    ps = st['passages']
    check('지문별 시간', [p['max'] for p in ps] == [148, 150] and near(ps[0]['ms'], 120_000) and near(ps[1]['ms'], 150_000), ps)
    check('못 푼 문항(시간 종료 시)', st['blank'] == 100 - 7, st['blank'])   # 시간 내 입력 7개(101,102,131,147~150)
    check('찍음 집계', st['guess'] == {'n': 1, 'ok': 0}, st['guess'])
    txt = page.inner_text('pre.sum')
    check('결과: 연장 분', 'RC 실전 75분 (연장 1분)' in txt, txt)
    check('결과: 연장 문항 줄', '- | TEST 1-160 / P7 / 내 답 ' + key['160'] + '·정답 ' + key['160'] + ' / 연장 / (분류 전)' in txt, txt)
    check('결과: 찍음 줄', f'TEST 1-102 / P5 / 내 답 {wrong(102)}·정답 {key["102"]} / 찍음' in txt, txt)
    check('결과: 지문 줄', '지문1 (~148) 2:00 / 지문2 (~150) 2:30' in txt, txt)
    shot(page, '8_omr_sum')

    # 환산표 화면 입력 → 결과에 환산
    page.click('[data-act=home]')
    page.click('[data-act=scale]')
    page.fill('#sbook', 'YBM 실전토익 RC 1000 Vol.2')
    page.fill('#spaste', 'RC\t0\t6\t5\t30\nRC\t7\t100\t35\t495')
    page.click('[data-act=ssave]')
    check('환산표 저장', page.evaluate('TOEIC.omrScale("YBM 실전토익 RC 1000 Vol.2").RC.length') == 2)
    page.fill('#spaste', 'RC 0 5 5 5\nRC 7 100 10 495')                 # 빈틈 → 거부
    page.click('[data-act=ssave]')
    check('빈틈 있는 환산표 거부', page.evaluate('TOEIC.omrScale("YBM 실전토익 RC 1000 Vol.2").RC[0][1]') == 6)
    page.click('[data-act=home]')
    page.click('[data-sum]')
    check('환산 RC 시간 내·무제한', '환산 RC: 시간 내 5~30 · 무제한 35~495' in page.inner_text('pre.sum'))

    # 세트 등록(100자 붙여넣기) → 전체 실전
    page.click('[data-act=home]')
    page.click('[data-act=key]')
    page.fill('#kbook', '테스트 교재'); page.fill('#kround', 'TEST 1')
    page.select_option('#karea', 'LC')
    page.fill('#kpaste', 'ABCD ' * 25)
    page.click('[data-act=kpaste]')
    page.click('#k5 [data-a=D]')                                        # 번호별 수정
    page.click('[data-act=ksave]')
    k = page.evaluate('TOEIC.omrSets()["테스트 교재-TEST 1"].key')
    check('세트 등록(붙여넣기+번호별)', len(k) == 100 and k['1'] == 'A' and k['5'] == 'D' and k['100'] == 'D', k.get('5'))
    page.select_option('#set', '테스트 교재-TEST 1')
    page.click('[data-act=full]')
    check('전체 실전: LC 1~100 먼저', page.locator('#r1').count() == 1 and page.locator('#r101').count() == 0)
    page.click('#r1 [data-a=A]')
    page.click('[data-act=rcstart]')
    check('RC 시작 → 101~200', page.locator('#r101').count() == 1)
    s = page.evaluate('TOEIC.omrSessions().slice(-1)[0]')
    check('RC 시작 시각 저장', s['rcStart'] and s['phase'] == 'rc' and s['items']['1']['t'] == 'A')
    txt = page.evaluate('TOEIC.dayText()')
    check('기록 텍스트에 실전 블록', txt.count('■ 실전 — ') == 2 and 'LC 정답: 1/100' in txt, txt)
    csv_text = page.evaluate('TOEIC.omrCsv()')
    check('OMR CSV BOM·열', csv_text.startswith('﻿날짜,세트,번호,파트,시간 내 답,최종 답'))
    ctx.close()


def png_bytes(w, h):
    import pymupdf
    pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, w, h), False)
    pix.clear_with(200)
    return pix.tobytes('png')


def t_review(browser):
    print('[1-B 풀이일 — 분류 제한·1줄 해설·사진·회상·환산표]')
    ctx, page = new_page(browser)
    page.on('dialog', lambda d: d.accept())
    page.goto(URL_OMR)
    key = page.evaluate(f'() => SETS.sets[{json.dumps(SET1)}].key')
    wrong = lambda n: 'A' if key[str(n)] != 'A' else 'B'
    check('교재 환산표 LC·RC 등록', page.evaluate(
        '() => { const s = SETS.scale["YBM 실전토익 RC 1000 Vol.2"]; return s.LC.length === 21 && s.RC.length === 21; }'))
    check('환산: RC 61 → 235~285, LC 0 → 5', page.evaluate(
        '() => TOEIC.score("YBM 실전토익 RC 1000 Vol.2", "RC", 61) === "235~285" && TOEIC.score("YBM 실전토익 RC 1000 Vol.2", "LC", 0) === "5"'))
    t = page.evaluate('Date.now()')
    items = {'101': {'t': key['101'], 'f': key['101'], 'h': True, 'at': t},
             '102': {'t': wrong(102), 'f': wrong(102), 'at': t}}
    for n in range(104, 201):
        items[str(n)] = {'t': key[str(n)], 'f': key[str(n)], 'at': t}
    sess = {'id': 'r1', 'startedAt': t, 'updatedAt': t, 'set': SET1, 'mode': 'rc', 'phase': 'done',
            'rcStart': t, 'endAt': t + 60_000, 'laps': [], 'items': items, 'done': True}
    page.evaluate("""s => {
        localStorage.setItem('toeic.omr.sessions', JSON.stringify([s]));
        return new Promise(r => { const q = indexedDB.open('hkh', 1);
          q.onupgradeneeded = () => q.result.createObjectStore('x');
          q.onsuccess = () => { q.result.close(); r(); }; });
    }""", sess)
    page.reload()
    page.click('[data-sum]')
    page.click('[data-act=rev]')
    check('풀이 목록 = 헷갈림·오답·미응답', page.locator('.rv').count() == 3, page.locator('.rv').count())
    en = lambda n: page.evaluate(f'() => [...document.querySelectorAll("#v{n} .rxb")].filter(b => !b.disabled).map(b => b.dataset.c).join("")')
    check('정답 문항은 A·B만', en(101) == 'AB', en(101))
    check('오답 문항은 C·D만', en(102) == 'CD', en(102))
    check('미응답 문항은 C·D만', en(103) == 'CD', en(103))
    page.set_viewport_size({'width': 390, 'height': 300})
    page.evaluate('document.querySelector("#v102 .rx").scrollIntoView({block: "center"})')
    y0 = page.evaluate('window.scrollY')
    page.click('#v102 [data-c=C]')
    check('분류 후 스크롤 유지', page.evaluate('window.scrollY') == y0 and y0 > 0, y0)
    page.set_viewport_size(MOBILE)
    page.click('#v101 [data-c=B]')
    page.fill('#v102 .note', '시제 일치 놓침')
    it = page.evaluate('() => TOEIC.omrSessions()[0].items')
    check('분류·1줄 해설 저장', it['101']['c'] == 'B' and it['102']['c'] == 'C' and it['102']['e'] == '시제 일치 놓침' and it['102'].get('eu'), it['102'])
    check('분류 개수 표시', page.inner_text('#rvcount') == '2/3', page.inner_text('#rvcount'))

    page.set_input_files('#v102 input[type=file]', files=[{'name': 'a.png', 'mimeType': 'image/png', 'buffer': png_bytes(2000, 1000)}])
    page.wait_for_selector('#ph102 img')
    info = page.evaluate("""() => TOEIC.photoList('r1', 102).then(ps => createImageBitmap(ps[0].blob)
        .then(b => [ps.length, ps[0].blob.type, b.width, b.height]))""")
    check('사진 긴 변 1280px JPEG', info == [1, 'image/jpeg', 1280, 640], info)
    check('백업에 사진 없음', 'blob' not in json.dumps(page.evaluate('TOEIC.backupData()')))
    shot(page, '9_review')
    page.click('#ph102 img')
    check('사진 크게 보기', page.locator('#ov').is_visible())
    page.click('[data-ov=close]')

    txt = page.evaluate('TOEIC.dayText()')
    check('기록 텍스트: 분류·1줄 해설', f'C | TEST 1-102 / P5 / 내 답 {wrong(102)}·정답 {key["102"]} / 시제 일치 놓침' in txt
          and f'B | TEST 1-101 / P5 / 내 답 {key["101"]}·정답 {key["101"]} / 헷갈림 / (해설 없음)' in txt, txt)
    page.click('[data-act=sum]')
    page.click('[data-act=home]')
    check('회상: 해설 쓴 당일은 없음', page.locator('[data-act=recall]').count() == 0)

    page.clock.run_for(86_400_000)                                      # 다음 날
    page.reload()
    check('회상: 다음 날 1문항', '1문항' in page.inner_text('[data-act=recall]'))
    page.click('[data-act=recall]')
    front = page.inner_text('main')
    check('회상 앞면: 세트-번호·내 답·정답, 해설 숨김', 'TEST 1-102' in front and f'내 답 {wrong(102)}' in front
          and '시제 일치 놓침' not in front, front)
    page.wait_for_selector('[data-act=pshow]')
    check('사진은 접힘', page.locator('.phimgs').is_hidden())
    page.click('[data-act=pshow]')
    check('문제 보기로 펼침', page.locator('.phimgs img').is_visible())
    shot(page, '10_recall')
    page.click('[data-act=rflip]')
    check('회상 뒷면: 1줄 해설', page.inner_text('#rcback') == '시제 일치 놓침')
    page.click('[data-act=rnext]')
    check('회상 끝 → 목록', page.locator('[data-act=recall]').count() == 1)

    # 다음 날 풀이한 문항은 그날 기록에 '실전 풀이' 블록으로
    page.click('[data-sum]')
    page.click('[data-act=rev]')
    page.click('#v103 [data-c=D]')
    day2 = page.evaluate('TOEIC.dayText()')
    check('다음 날 풀이 블록', f'■ 실전 풀이 — {SET1} (12-06 실전)\nD | TEST 1-103 / P5 / 내 답 없음·정답 {key["103"]} / (해설 없음)' in day2
          and 'TEST 1-102' not in day2, day2)
    csv_text = page.evaluate('TOEIC.omrCsv()')
    check('CSV 분류·1줄 해설', ',C,시제 일치 놓침' in csv_text)

    page.click('[data-act=sum]')
    page.click('[data-act=del]')
    page.wait_for_timeout(200)
    check('기록 삭제 시 사진도 삭제', page.evaluate("TOEIC.photoList('r1', 102).then(p => p.length)") == 0)
    page.evaluate("TOEIC.photoAdd('r2', 101, new Blob(['x']))")
    page.evaluate('TOEIC.resetAll()')
    page.wait_for_timeout(300)
    dbs = page.evaluate('indexedDB.databases().then(d => d.map(x => x.name))')
    check('초기화: toeic DB만 삭제, hkh DB 그대로', 'hkh' in dbs and 'toeic' not in dbs, dbs)
    ctx.close()


def t_build_validation():
    print('[build_data.py 검증 실패 케이스]')
    tmp = Path(tempfile.mkdtemp())
    src, out = tmp / 'src', tmp / 'out'
    src.mkdir()
    rows = list(csv.DictReader((ROOT / 'source' / 'part5_문항.csv').open(encoding='utf-8-sig')))
    rows[4]['D'] = ''                                    # 5번 선지 3개
    with (src / 'part5_문항.csv').open('w', encoding='utf-8-sig', newline='') as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    with (src / '정답키.csv').open('w', encoding='utf-8-sig', newline='') as f:
        f.write('세트,번호,정답\n')
        for n in range(101, 200):                          # 99개
            f.write(f'X-TEST 1,{n},A\n')
        for n in range(101, 201):
            f.write(f'X-TEST 2,{n},B\n')
    r = subprocess.run([sys.executable, str(ROOT / 'tools' / 'build_data.py'), '--src', str(src),
                        '--out', str(out), '--no-stamp'], capture_output=True, text=True, encoding='utf-8')
    check('실패 시 종료코드 1', r.returncode == 1, r.stdout)
    p5 = (out / 'part5.js').read_text(encoding='utf-8')
    check('선지 3개 문항 제외', '"n":5,' not in p5 and '"n":6,' in p5)
    sets = (out / 'sets.js').read_text(encoding='utf-8')
    check('정답키 99개 세트 제외', 'X-TEST 1' not in sets and 'X-TEST 2' in sets)
    shutil.rmtree(tmp, ignore_errors=True)


def main():
    with sync_playwright() as p:
        browser = launch(p)
        t_storage_isolation(browser)
        t_timer_and_flow(browser)
        t_merge_and_text(browser)
        t_omr(browser)
        t_review(browser)
        browser.close()
    t_build_validation()
    bad = [r for r in results if not r[1]]
    print(f'\n{len(results) - len(bad)}/{len(results)} 통과')
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
