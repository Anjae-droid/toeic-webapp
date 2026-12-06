"""답안지 PDF(RC 101~200, TEST 1~10) -> source/정답키.csv

사용: python tools/extract_answers.py

- 파일명은 LC_1000 이지만 내용은 RC 1000 Vol.2 의 RC 정답(교재와 일치 확인, 기획서 4-2).
- 4열째 번호 뒤에 군더더기 '5'가 붙음: '1045(D)', '104 5(D)' → 번호(3자리) + 선택적 5 + (A~D).
- TEST 마다 101~200 이 정확히 100개인지 검증. 어긋난 TEST 는 등록하지 않고 알림(종료코드 1).
- 한 쪽에 2단 x 2행으로 TEST 4개. 'TEST n' 머리 덩어리와 정답 덩어리가 따로 나오므로,
  정답 덩어리를 같은 단(x 좌표)에서 바로 위에 있는 머리에 붙인다.
- source/환산표.csv 가 없으면 머리줄만 만든다(값은 재환이 교재에서 입력).
"""
import csv
import re
import sys
from pathlib import Path

import pymupdf

ROOT = Path(__file__).resolve().parent.parent
PDF = ROOT / 'PDF 자료' / 'YBM_TOEIC_LC_1000_Vol.2_ANSWERS[1].pdf'
OUT = ROOT / 'source' / '정답키.csv'
SCALE = ROOT / 'source' / '환산표.csv'
BOOK = 'YBM 실전토익 RC 1000 Vol.2'
ITEM = re.compile(r'(?<!\d)(\d{3})\s*5?\s*\(\s*([A-D])\s*\)')
HEAD = re.compile(r'TEST\s*(\d{1,2})(?!\d)')


def main():
    doc = pymupdf.open(PDF)
    found = {}   # test -> [(번호, 정답)]
    for page in doc:
        blocks = page.get_text('blocks')
        heads = []   # (x0, y0, test)
        for b in blocks:
            m = HEAD.fullmatch(b[4].strip())
            if m:
                heads.append((b[0], b[1], int(m.group(1))))
                found.setdefault(int(m.group(1)), [])
        for b in blocks:
            items = ITEM.findall(b[4])
            if not items:
                continue
            # 같은 단(x 가 가까움)에서 바로 위에 있는 TEST 머리
            cand = [h for h in heads if abs(h[0] - b[0]) < 30 and h[1] < b[1]]
            if not cand:
                print(f'  ! {page.number + 1}쪽 머리 없는 정답 덩어리 {len(items)}개')
                continue
            t = max(cand, key=lambda h: h[1])[2]
            found[t].extend((int(n), a) for n, a in items)

    rows, bad = [], []
    for t in range(1, 11):
        items = found.get(t, [])
        nums = [n for n, _ in items]
        ok = len(items) == 100 and sorted(nums) == list(range(101, 201))
        if not ok:
            miss = sorted(set(range(101, 201)) - set(nums))
            dup = sorted({n for n in nums if nums.count(n) > 1})
            bad.append(f'TEST {t}: {len(items)}개, 빠짐 {miss[:5]}, 겹침 {dup[:5]}')
            continue
        for n, a in sorted(items):
            rows.append({'세트': f'{BOOK}-TEST {t}', '번호': n, '정답': a})

    OUT.parent.mkdir(exist_ok=True)
    with OUT.open('w', encoding='utf-8-sig', newline='') as f:
        w = csv.DictWriter(f, fieldnames=['세트', '번호', '정답'])
        w.writeheader()
        w.writerows(rows)
    if not SCALE.exists():
        SCALE.write_text('﻿교재명,영역,정답수 하한,정답수 상한,점수 하한,점수 상한\n', encoding='utf-8')

    print(f'등록 TEST {len(rows) // 100}/10, 정답 {len(rows)}개 → {OUT.relative_to(ROOT)}')
    for m in bad:
        print('  ! 등록 안 함 — ' + m)
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
