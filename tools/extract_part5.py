"""Part 5 고난도 PDF -> source/part5_문항.csv

사용: python tools/extract_part5.py [--sample]
  --sample  1~10번만 출력 (검수 게이트 ①용)

- 1~11쪽: 2단 편집. 줄의 x 시작 좌표가 쪽 가운데보다 왼쪽이면 왼쪽 단.
- 12~19쪽: 1단. 12쪽 위쪽에 정답 격자(1~100), 그 아래부터 '번호 (정답) / 해석 ...'.
  정답 격자와 문항별 정답을 서로 대조한다.
- 해석은 원문 띄어쓰기 그대로(연속 공백만 하나로).
- 기존 CSV 의 태그 칸과 검토필요=Y 는 번호 기준으로 보존한다(사람이 엑셀에서 고침).
"""
import csv
import re
import sys
from pathlib import Path

import pymupdf

ROOT = Path(__file__).resolve().parent.parent
PDF = ROOT / 'PDF 자료' / 'YBM_TOEIC_LC_1000_Vol.2_PART_5.pdf'
OUT = ROOT / 'source' / 'part5_문항.csv'
FIELDS = ['번호', '문장', 'A', 'B', 'C', 'D', '정답', '해석', '태그', '검토필요']
BLANK = '-------'
# 교재 정답 오기 정정 {번호: 정답} — 격자·문항별 정답 대조 후 적용
ANSWER_FIX = {
    37: 'C',  # 교재 (D) functions → (C) alternatives. 해석 "포장 대안들"과 일치 (재환 확인 2026-12-06)
}
HEADER_Y = 60   # 머리글(교재명) 아래
FOOTER_Y = 775  # 바닥글(저작권 문구) 위


def rows_of(page, x_min=None, x_max=None, y_min=HEADER_Y, y_max=FOOTER_Y):
    """쪽의 span 을 y 기준 행으로 묶어 [(y, x0, text)] 반환. span 텍스트를 x 순으로 이어 붙임."""
    spans = []
    for b in page.get_text('dict')['blocks']:
        for l in b.get('lines', []):
            for s in l['spans']:
                x0, y0, x1, y1 = s['bbox']
                if not (y_min <= y0 <= y_max):
                    continue
                if x_min is not None and x0 < x_min:
                    continue
                if x_max is not None and x0 >= x_max:
                    continue
                spans.append((round(y0, 1), x0, s['text']))
    spans.sort(key=lambda t: (t[0], t[1]))
    rows = []
    for y, x, t in spans:
        if rows and abs(rows[-1][0] - y) <= 2.0:
            rows[-1][2].append((x, t))
        else:
            rows.append([y, x, [(x, t)]])
    out = []
    for y, x, parts in rows:
        parts.sort()
        text = ''.join(t for _, t in parts)
        text = re.sub(r'\s+', ' ', text).strip()
        if text:
            out.append((y, parts[0][0], text))
    return out


def parse_questions(doc):
    qs = {}
    order = []
    for pn in range(1, 11):  # 0-based 1..10 = 2~11쪽
        page = doc[pn]
        mid = page.rect.width / 2
        for col in ((None, mid), (mid, None)):
            cur = None
            for _, _, text in rows_of(page, *col):
                m = re.match(r'^(\d{1,3})\.\s*(.*)$', text)
                if m:
                    cur = {'번호': int(m.group(1)), 'sent': [m.group(2)], 'opts': {}, 'last': None}
                    qs[cur['번호']] = cur
                    order.append(cur['번호'])
                    continue
                if cur is None:
                    continue
                m = re.match(r'^\(([A-D])\)\s*(.*)$', text)
                if m:
                    cur['opts'][m.group(1)] = m.group(2)
                    cur['last'] = m.group(1)
                    continue
                if cur['opts']:
                    # 선지가 두 줄로 넘어간 경우
                    cur['opts'][cur['last']] += ' ' + text
                else:
                    cur['sent'].append(text)
    return qs, order


def parse_answers(doc):
    grid = {}
    items = {}
    cur = None
    for pn in range(11, doc.page_count):  # 12~19쪽
        page = doc[pn]
        rows = rows_of(page)
        for y, x, text in rows:
            if pn == 11 and y < 345:
                # 정답 격자: '1 (B) 2 (B) ...'
                for n, a in re.findall(r'(\d{1,3})\s*\(\s*([A-D])\s*\)', text):
                    grid[int(n)] = a
                continue
            m = re.match(r'^(\d{1,3})\s*\(\s*([A-D])\s*\)$', text)
            if m and x < 60:
                cur = {'ans': m.group(2), 'tr': []}
                items[int(m.group(1))] = cur
                continue
            if cur is None:
                continue
            m = re.match(r'^해석\s*(.*)$', text)
            if m:
                cur['tr'].append(m.group(1))
            elif cur['tr']:
                cur['tr'].append(text)  # 해석이 다음 줄로 이어짐
    return grid, items


def load_manual():
    """사람이 엑셀에서 채운 태그·검토필요를 번호별로 읽음."""
    if not OUT.exists():
        return {}
    with OUT.open(encoding='utf-8-sig', newline='') as f:
        return {r['번호']: r for r in csv.DictReader(f)}


def main():
    sample = '--sample' in sys.argv
    doc = pymupdf.open(PDF)
    qs, order = parse_questions(doc)
    grid, items = parse_answers(doc)
    manual = load_manual()

    rows, problems = [], []
    for n in range(1, 101):
        q = qs.get(n)
        it = items.get(n)
        why = []
        sent = re.sub(r'\s+', ' ', ' '.join(q['sent'])).strip() if q else ''
        opts = q['opts'] if q else {}
        ans = it['ans'] if it else ''
        tr = re.sub(r'\s+', ' ', ' '.join(it['tr'])).strip() if it else ''
        if not q:
            why.append('문항 없음')
        if len(opts) != 4:
            why.append(f'선지 {len(opts)}개')
        if sent.count(BLANK) != 1 or '--------' in sent:
            why.append(f'빈칸 {sent.count(BLANK)}개')
        if ans not in ('A', 'B', 'C', 'D'):
            why.append('정답 없음')
        if grid.get(n) != ans:
            why.append(f'정답 격자 불일치({grid.get(n)}/{ans})')
        if not tr:
            why.append('해석 없음')
        if n in ANSWER_FIX:
            ans = ANSWER_FIX[n]
        if why:
            problems.append((n, why))
        prev = manual.get(str(n), {})
        rows.append({
            '번호': n, '문장': sent,
            'A': opts.get('A', ''), 'B': opts.get('B', ''), 'C': opts.get('C', ''), 'D': opts.get('D', ''),
            '정답': ans, '해석': tr, '태그': prev.get('태그', ''),
            '검토필요': 'Y' if why or prev.get('검토필요') == 'Y' else '',
        })
    dup = sorted({n for n in order if order.count(n) > 1})
    if dup:
        problems.append(('중복', [str(d) for d in dup]))

    if sample:
        rows = rows[:10]
        out = OUT.with_name('part5_문항_표본.csv')
    else:
        out = OUT
    out.parent.mkdir(exist_ok=True)
    with out.open('w', encoding='utf-8-sig', newline='') as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        w.writeheader()
        w.writerows(rows)

    ok = 100 - len([p for p in problems if p[0] != '중복'])
    print(f'문항 {len(set(order))}개 추출, 정답 격자 {len(grid)}개, 문항별 정답 {len(items)}개')
    print(f'검증 통과 {ok}/100')
    for n, why in problems:
        print(f'  - {n}: {", ".join(why)}')
    print(f'출력: {out.relative_to(ROOT)} ({len(rows)}행)')
    return 0 if not problems else 1


if __name__ == '__main__':
    sys.exit(main())
