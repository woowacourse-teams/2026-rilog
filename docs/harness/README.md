# Rilog 팀 하네스

이 폴더는 팀이 함께 따르는 운영 기본값을 둔다. 기능별 구현 규칙은 각 파트의 `AGENTS.md`와 해당 문서에서 관리한다.

## 시작 문서

- `team-defaults.md`: Git, 브랜치, PR, 완료 조건
- `quality-gates.md`: 프론트엔드 로컬·CI 검증
- `lore-commit.md`: commit과 squash message 형식
- [QA 자동화 등록](qa-agent-setup.md): 개인 설정 입력과 에이전트별 예약 실행 등록
- [로컬 QA 피드백 도구](qa-feedback-service.md): 설정·일일 비교·PR 이벤트 수신·Notion 처리 기록
- [QA 자동화 실행 지침](qa-agent-workflow.md): Notion QA 선택, 질의응답, 개발·리뷰와 복구
- [AI QA 승인 게이트](ai-qa-review-gate.md): 파트원 전원 승인 검사와 필수 검사 활성화
- `../testing/README.md`: 프론트엔드 테스트 기준
- `../qa/README.md`: 배포된 서비스의 수동 QA 절차
- `../../AGENTS.md`: 저장소 공통 작업 규칙
- `../../frontend/AGENTS.md`, `../../backend/AGENTS.md`: 파트별 규칙
- `../../.github/`: PR·이슈 템플릿
- `../adr/`: 공통 계약과 운영 결정

## QA 문서별 원본 범위

| 원본 문서 | 읽는 시점 | 관리하는 내용 |
| --- | --- | --- |
| [등록 가이드](qa-agent-setup.md) | 최초 등록·예약 변경 | 등록 프롬프트와 실제 예약 확인 |
| [공통 실행 지침](qa-agent-workflow.md) | 일일 실행·QA 작업, 조건부 재읽기 | 개인 설정 항목, 대화·상태·작업·PR·리뷰 규칙 |
| [로컬 피드백 도구](qa-feedback-service.md) | 도구 설정·일일 비교·PR 수신·피드백 기록 | CLI, 인증, JSON 기록과 복구 방식 |
| [승인 게이트](ai-qa-review-gate.md) | Actions 변경·필수 검사 활성화 | 판정 구현, 이벤트·권한, 배포·검증 |
| [ADR](../adr/) | 결정 배경 확인 | 선택 이유와 운영 원본 링크 |

규칙을 바꿀 때는 해당 원본을 수정하고 다른 문서에는 링크를 둔다. 자동화에 규칙 본문을 복사하지 않고, 전체 문서를 매 단계마다 읽도록 요구하지 않는다.

## 갱신 원칙

- 규칙을 바꾸면 관련 하네스 문서를 갱신하고, 파트 간 계약이나 운영 정책을 바꾸는 경우 ADR을 작성한다.
- 개인 선호는 팀 gate를 약화할 수 없다.
- CI를 도입하거나 변경하면 workflow와 `quality-gates.md`를 함께 갱신한다.
- 실제로 반복되는 문제를 해결하지 않는 새 도구나 절차는 추가하지 않는다.

## 적용 범위

- 루트 `AGENTS.md`는 팀 공통 규칙을 정의한다.
- `frontend/AGENTS.md`와 `backend/AGENTS.md`는 파트별 규칙을 추가한다.
- 개인 작업 습관은 팀·파트 규칙과 충돌할 수 없다.
