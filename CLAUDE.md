# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 현재 상태

2026-12-06: ver1 구현 완료 — 2모듈(Part 5, 태그 100문항)·1-A(OMR 실전, 정답키 TEST 1~10, 교재 환산표)·1-B(풀이일·사진·회상) 구현·배포. 저장소 https://github.com/Anjae-droid/toeic-webapp → Pages https://anjae-droid.github.io/toeic-webapp/ (main 루트). 커밋 작성자는 저장소 로컬 설정의 noreply 주소.
진행 체크리스트는 [00. 기획서/기획서_클로드.md](00.%20기획서/기획서_클로드.md) 의 "진행 상황".
**모든 설계 결정은 [00. 기획서/기획_토익_웹앱.md](00.%20기획서/기획_토익_웹앱.md) 에 있습니다. 구현 전에 그 문서의 5장(알려진 함정)·6장(결정 사항)을 먼저 읽습니다.**
기획서 1~6장은 claude.ai 기획 채팅이 확정하므로 고치지 않습니다. Claude Code 는 7장(버전별 변경)과 8장(남은 작업)만 갱신합니다. 설계·사용법 상세는 `README_토익웹앱.md`(구현 시 작성)에 씁니다.

## 무엇을 만드는가

TOEIC 개인용 정적 웹앱(GitHub Pages, 저장소 `toeic-webapp`, Public). 사용자는 재환.
- **2모듈 `part5.html`** — Part 5 고난도 100문항을 1문항씩 풀고, 해설을 직접 쓰고, 오답 태그를 누적.
- **1모듈 `omr.html`** — 종이로 푼 실전 회차를 OMR처럼 입력·채점, RC 랩 타이머·연장 모드, 풀이일(A/B/C/D 분류·1줄 해설·사진)·회상 모드.
- **`index.html`** — 진입, 오늘 기록 복사, 백업, 설정.

개발 순서: **2모듈 → 1-A → 1-B** (기획서 6-2, 8-1-1).

## 아키텍처 (기획서 9장)

- 빌드 단계 없는 정적 페이지. HTML 이 `assets/*.js` 와 `data/*.js` 를 `<script src>` 로 읽음 → `file://` 로 열어도 동작해야 함. `fetch`·모듈 import·외부 네트워크 호출·인증키 금지.
- 데이터 흐름: `PDF 자료/*.pdf` → `tools/extract_*.py` → `source/*.csv`(사람이 엑셀로 편집하는 원본) → `tools/build_data.py`(검증 포함) → `data/part5.js`(`window.PART5`), `data/sets.js`(`window.SETS`).
  - `data/` 는 생성물이라 직접 수정하지 않습니다. 고칠 땐 `source/` CSV 를 고치고 다시 빌드.
- 공통 코드(저장·백업·기록 텍스트·시간 계산·CSV)는 `assets/common.js` 한 곳에만 둡니다. 페이지별로 복사하지 않습니다.
- 풀이 기록은 서버로 가지 않고 기기별 브라우저에만 저장: 기록·해설·설정은 localStorage, 사진은 IndexedDB(긴 변 1280px JPEG, 백업 파일에 미포함).
- 기록 모델은 세션 객체(`id`, `startedAt`, `updatedAt`, `items{}`). 백업 불러오기는 같은 `id` 면 `updatedAt` 이 나중인 쪽 유지.
- 하루 기록의 영구 보관은 "[토익 학습 기록]" 텍스트 복사 → 학습 채팅방 몫. 텍스트 형식은 기획서 6-6 을 따르고, 형식을 바꾸면 사용자에게 학습 채팅방에도 알리라고 말합니다.

## 반드시 지킬 규칙

- **저장 키는 전부 `toeic.` 접두.** 같은 출처(`anjae-droid.github.io`)를 한능검 웹앱(`hkh.` 키)과 공유하므로, 백업·불러오기·초기화는 `toeic.` 키만 다루고 `hkh.` 키를 절대 건드리지 않습니다(회귀 테스트 대상).
- **타이머는 `경과 = 지금 − 저장된 시작 시각`.** `setInterval` 로 1초씩 더하지 않습니다(모바일 백그라운드에서 멈춤). 새로 고침 후에도 이어져야 함. Wake Lock 은 실패해도 무시.
- 1모듈은 문항마다 **시간 내 답**과 **최종 답**을 따로 저장하고 연장 중 입력은 `연장` 표시. 시간 내 정답률은 시간 내 답, 무제한은 최종 답 기준.
- 2모듈 태그는 해설 영역에서만 표시(풀기 전에 보이면 힌트가 됨).
- A/B/C/D 분류: 정답이면 A·B, 오답·미응답이면 C·D 만 선택 가능.
- 답 입력으로 화면을 다시 그릴 때 스크롤 위치를 유지.
- 모바일 한 손 조작 기준: 선지·다음 버튼은 화면 아래쪽에 크게.
- **화면에 설명 문구를 넣지 않습니다.** 요청 범위 밖 기능·UI 를 추가하지 않습니다.
- 디자인 톤은 한능검 웹앱(베이지·적갈색·둥근 카드)을 따릅니다. 한능검 웹앱과 나라장터 저장소(`g2b-monitoring`)는 **읽기 전용 참고**이며 수정하지 않습니다.

## 데이터 추출 시 주의 (기획서 5-1 ~ 5-3)

- **답안지 PDF**(`YBM_TOEIC_LC_1000_Vol.2_ANSWERS[1].pdf`, 파일명과 달리 RC 101~200 정답): 4열째 번호 뒤에 군더더기 `5`가 붙음(`1045(D)`, `104 5(C)`). `번호(3자리) + 선택적 5 + (A~D)` 로 읽고 TEST 1~10 각각 101~200 정확히 100개인지 검증, 어긋나면 그 TEST 는 등록하지 않고 알림.
- **Part 5 PDF**: 한 쪽 2단(왼쪽 1~5, 오른쪽 6~10). `pdftotext -layout` 은 단이 섞이므로 PyMuPDF 단어 좌표로 쪽 가운데 기준 분리. 1~11쪽 문제, 12~19쪽 정답+해석. 검증: 100문항, 선지 4개, 빈칸 `-------` 1개, 정답 A~D. 실패 시 `검토필요=Y`. 해석의 붙은 띄어쓰기는 원문 그대로.
- **태그**(`어휘` 또는 `문법 - <포인트>`)는 LLM 판단 작업: 1~10번 표본 초안 → 재환 검수 → 기준 확정 후 100문항. 애매하면 `검토필요=Y`.
- LC 정답 키·환산표는 폴더에 없음(환산표는 재환이 교재에서 입력).

## 파일·인코딩·Git 규칙

- CSV(원본·내보내기 모두) 는 **UTF-8 with BOM**.
- `.bat` 파일은 **ASCII 만**(한글 경로·주석 금지). `데이터_갱신.bat` 는 `build_data.py` 실행만.
- 기존 파일을 크게 바꾸기 전 구버전은 `_archive/` 에 보관.
- 회귀 테스트는 `_test/` 에 둡니다.
- `.gitignore` 는 **화이트리스트 방식**(`*` 로 막고 올릴 것만 `!` 로 명시). `PDF 자료/`, `_archive/` 는 절대 커밋하지 않습니다.

## 명령

```powershell
python tools/extract_part5.py      # Part 5 PDF → source/part5_문항.csv (태그·검토필요=Y 보존)
python tools/extract_answers.py    # 답안지 PDF → source/정답키.csv (1-A 에서 작성 예정)
python tools/build_data.py         # source/*.csv → data/*.js (검증 포함, HTML ?v= 갱신)
python _test/run_tests.py          # 회귀 테스트 (--shots: _test/shots/ 스크린샷)
```
Git·gh 는 설치 직후라 현재 셸 PATH 에 없을 수 있음: `$env:Path += ";C:\Program Files\Git\cmd;C:\Program Files\GitHub CLI"`.

확인은 `index.html` 을 브라우저로 직접 열면 됩니다(서버 불필요). 환경은 Windows / PowerShell 5.1.
