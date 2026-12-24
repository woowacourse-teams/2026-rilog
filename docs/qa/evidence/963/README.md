# 코드 블록 언어 검색 UI 증거

2026-12-24 Asia/Seoul에 실제 제품 경로 `/write`에서 다시 촬영했다. 별도 데모 화면은 사용하지 않았으며 인증과 목록 API만 기존 Playwright fixture로 대체했다. 운영 계정·API 검증은 포함하지 않는다.

변경 전은 PR 기준 커밋 `45529ac8`, 변경 후는 구현 커밋 `811c6595`다. 별도 worktree에서 원본을 실행해 변경 전 화면을 복구 촬영했다. 이번 변경은 증거 보완이며 기능 코드는 수정하지 않았다.

## 동일 조건과 절차

Chromium, viewport 1280×900, device scale factor 1, 동일한 글쓰기 권한 fixture, 빈 localStorage, 페이지와 언어 목록의 초기 스크롤 위치를 사용했다. Node v24.19.0 / pnpm 11.21.0.

1. `/write`에서 제목 `코드 언어 검색 QA` 입력.
2. 본문 `/코드` → Enter로 코드 블록 생성.
3. `const answer = 42;` → Enter → `answer;` 입력.
4. `Plain Text` 메뉴를 열어 TypeScript를 찾고 선택.
5. 선택 후 Enter와 `const next = answer + 1;` 입력으로 기존 코드 보존과 포커스 복귀 확인.

변경 전에는 검색 입력이 없어 동일한 검색 조작을 실행할 수 없다. 목록을 스크롤해 TypeScript를 찾는다. 변경 후에는 같은 진입점에서 `TyPe`를 입력해 TypeScript 하나로 좁힌다. 불일치·Escape 검증은 아래에 별도 시나리오로 구분했다.

## 변경 전후

| 확인 지점         | 변경 전                  | 변경 후                                  |
| ----------------- | ------------------------ | ---------------------------------------- |
| 언어 메뉴 열기    | 검색 입력 없이 전체 목록 | 검색 입력에 포커스, 빈 검색은 전체 목록  |
| TypeScript 찾기   | 목록 스크롤 후 클릭      | `TyPe`로 필터 후 ArrowDown → Enter       |
| 선택 후 코드 입력 | 마우스 선택 후 개행·입력 | 키보드 선택 후 개행·입력, 기존 코드 유지 |

변경 전 메뉴:

![검색 입력 없이 전체 목록](before-menu.png)

변경 후 같은 메뉴:

![검색 입력과 전체 목록](after-menu.png)

변경 전에는 아래로 스크롤해야 TypeScript가 보인다.

![스크롤해 TypeScript 노출](before-scroll-to-typescript.png)

변경 후에는 `TyPe` 입력으로 TypeScript 하나만 보인다.

![대소문자를 무시한 부분 검색](after-filter.png)

## 변경 후 예외와 키보드 흐름

`no-language-matches`를 입력하면 결과 없음 안내가 보인다.

![결과 없음 안내](after-empty.png)

Escape로 닫으면 언어 트리거로 포커스가 돌아간다. 트리거에서 ArrowDown으로 재개방하면 검색이 비워진다. 다시 `TyPe` 입력 → ArrowDown → Enter로 선택했다. `data-language=typescript`와 최근 언어 localStorage를 확인하고, Enter와 새 코드가 기존 코드 블록에 이어지는 것을 검증했다.

![TypeScript 선택 후 기존 코드와 다음 줄 입력](after-selected.png)

## 조작 영상

- [변경 전: 진입 → 목록 스크롤 → TypeScript 클릭 → 코드 입력](before-flow.webm)
- [변경 후: 진입 → 부분 검색 → 빈 결과 → Escape·재개방 → 키보드 선택 → 코드 입력](after-flow.webm)

무음 브라우저 원본 기록이며 개발 서버 첫 로딩도 포함한다. 각 조작 시점의 캡처를 별도로 저장했다. 변경 전후 각각 촬영용 Playwright 시나리오 1건이 통과했다.

검색은 표시명과 언어 값 모두를 대상으로 한다. `script`는 값이 `shellscript`인 Shell에도 일치하므로, 이번 비교에는 결과가 명확한 `TyPe`를 사용했다.

실제 운영 API·계정, 실기기, 전체 및 production E2E는 이번 증거 재촬영 범위 밖이다. 기존 독립 코드 리뷰 결과는 유지하며 머지·배포하지 않았다.
