"""source/*.csv -> data/part5.js, data/sets.js (검증 포함)

사용: python tools/build_data.py [--src DIR] [--out DIR] [--no-stamp]
  --src / --out  테스트용 입력·출력 폴더 (기본 source/, data/)
  --no-stamp     HTML 의 ?v= 캐시 쿼리를 갱신하지 않음

검증에 실패한 항목은 data 에서 빼고 종료코드 1 로 끝낸다.
"""
import csv
import json
import re
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HTML_FILES = ['index.html', 'part5.html', 'omr.html']
BLANK = '-------'
ABCD = ('A', 'B', 'C', 'D')
RANGES = {'LC': range(1, 101), 'RC': range(101, 201)}

errors = []


def err(msg):
    errors.append(msg)
    print('  ! ' + msg)


def read_csv(path):
    if not path.exists():
        return None
    with path.open(encoding='utf-8-sig', newline='') as f:
        return [{k.strip(): (v or '').strip() for k, v in r.items() if k} for r in csv.DictReader(f)]


def build_part5(src):
    rows = read_csv(src / 'part5_문항.csv')
    if rows is None:
        err('part5_문항.csv 없음')
        return []
    out, seen = [], set()
    for r in rows:
        n = r.get('번호', '')
        why = []
        if not n.isdigit():
            why.append('번호 오류')
        elif int(n) in seen:
            why.append('번호 중복')
        opts = [r.get(k, '') for k in ABCD]
        if not all(opts):
            why.append(f'선지 {sum(1 for o in opts if o)}개')
        if r.get('문장', '').count(BLANK) != 1:
            why.append('빈칸 개수')
        if r.get('정답') not in ABCD:
            why.append('정답 A~D 아님')
        tag = r.get('태그', '')
        if tag and not (tag == '어휘' or re.fullmatch(r'문법 - \S.*', tag)):
            why.append(f'태그 형식({tag})')
        if why:
            err(f'Part 5 {n}: {", ".join(why)} → 제외')
            continue
        seen.add(int(n))
        out.append({'n': int(n), 'q': r['문장'], 'o': opts, 'a': r['정답'],
                    'tr': r.get('해석', ''), 'tag': tag})
    out.sort(key=lambda x: x['n'])
    if len(out) != 100:
        err(f'Part 5 문항 {len(out)}개 (100개 아님)')
    return out


def build_keys(src):
    rows = read_csv(src / '정답키.csv')
    if rows is None:
        return {}
    by_set = {}
    for r in rows:
        by_set.setdefault(r.get('세트', ''), []).append(r)
    sets = {}
    for name, rs in by_set.items():
        if not name or '-' not in name:
            err(f'정답키 세트 이름 오류({name!r}) → 제외')
            continue
        key, bad = {}, []
        for r in rs:
            n, a = r.get('번호', ''), r.get('정답', '')
            if not n.isdigit() or not 1 <= int(n) <= 200 or a not in ABCD or n in key:
                bad.append(n)
            else:
                key[n] = a
        for area, rg in RANGES.items():
            have = [n for n in key if int(n) in rg]
            if have and len(have) != 100:
                bad.append(f'{area} {len(have)}개')
        if bad:
            err(f'정답키 {name}: {", ".join(bad[:5])} → 세트 제외')
            continue
        sets[name] = {'key': key}
    return sets


def build_scale(src):
    rows = read_csv(src / '환산표.csv')
    if rows is None:
        return {}
    groups = {}
    for r in rows:
        try:
            item = [int(r['정답수 하한']), int(r['정답수 상한']), int(r['점수 하한']), int(r['점수 상한'])]
        except (KeyError, ValueError):
            err(f'환산표 숫자 오류: {r}')
            continue
        groups.setdefault((r.get('교재명', ''), r.get('영역', '')), []).append(item)
    scale = {}
    for (book, area), items in groups.items():
        items.sort()
        ok = area in RANGES and items[0][0] == 0 and items[-1][1] == 100
        for a, b in zip(items, items[1:]):
            if b[0] != a[1] + 1:
                ok = False
        if any(lo > hi or slo > shi for lo, hi, slo, shi in items):
            ok = False
        if not ok:
            err(f'환산표 {book} {area}: 0~100 구간 겹침·빈틈·형식 오류 → 제외')
            continue
        scale.setdefault(book, {})[area] = items
    return scale


def write_js(path, var, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    body = json.dumps(data, ensure_ascii=False, separators=(',', ':'))
    path.write_text(f'// 생성물: tools/build_data.py — 직접 수정 금지\nwindow.{var}={body};\n', encoding='utf-8')


def stamp_html(root):
    v = time.strftime('%Y%m%d%H%M%S')
    for name in HTML_FILES:
        p = root / name
        if not p.exists():
            continue
        s = p.read_text(encoding='utf-8')
        s2 = re.sub(r'((?:src|href)="(?:assets|data)/[^"?]+\.(?:js|css))(?:\?v=[^"]*)?"', rf'\1?v={v}"', s)
        if s2 != s:
            p.write_text(s2, encoding='utf-8')
    return v


def main(argv):
    def opt(name, default):
        return Path(argv[argv.index(name) + 1]) if name in argv else default
    src = opt('--src', ROOT / 'source')
    out = opt('--out', ROOT / 'data')

    print('[Part 5]')
    p5 = build_part5(src)
    print(f'  {len(p5)}문항')
    print('[정답키·환산표]')
    sets = build_keys(src)
    scale = build_scale(src)
    print(f'  세트 {len(sets)}개, 환산표 교재 {len(scale)}개')

    write_js(out / 'part5.js', 'PART5', p5)
    write_js(out / 'sets.js', 'SETS', {'sets': sets, 'scale': scale})
    if '--no-stamp' not in argv:
        print(f'[캐시 쿼리] v={stamp_html(ROOT)}')

    if errors:
        print(f'실패 {len(errors)}건 — 위 항목은 data 에서 제외됨')
        return 1
    print('완료')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
