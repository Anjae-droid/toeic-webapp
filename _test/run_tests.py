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
        browser.close()
    t_build_validation()
    bad = [r for r in results if not r[1]]
    print(f'\n{len(results) - len(bad)}/{len(results)} 통과')
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
