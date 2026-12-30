# AI QA PR 승인 게이트

이 문서는 GitHub Actions 판정 구현과 필수 검사 활성화 절차의 원본이다. 필요한 리뷰어·팀원 명단·작성자 제외·최신 커밋 승인 규칙은 [사람 리뷰어 지정](qa-agent-workflow.md#사람-리뷰어-지정), Draft/Ready 운영은 [Ready 전환](qa-agent-workflow.md#ready-전환)을 따른다.

## 판정 구현

구현은 [판정 스크립트](../../.github/scripts/ai-qa-review-gate.cjs)와 [회귀 테스트](../../.github/scripts/ai-qa-review-gate.test.cjs)에 있다. 팀원 명단이나 정책을 변경하면 위 공통 지침과 구현을 함께 갱신한다.

팀원별 마지막 결정 상태인 `APPROVED`, `CHANGES_REQUESTED`, `DISMISSED`를 기준으로 판정한다. 뒤에 달린 `COMMENTED`만으로 이전 승인을 취소하지 않으며, `PENDING` 리뷰는 결정에 포함하지 않는다. 승인 커밋은 현재 PR head와 일치해야 한다.

리뷰·파일 목록은 페이지네이션하며 변경 파일을 모두 확보하지 못하면 오류 처리한다. API 오류나 검사 도중 PR 변경을 성공으로 처리하지 않는다. 커밋 상태는 PR head SHA에 기록한다. 같은 SHA를 공유하는 다른 일반 PR이 AI PR의 차단 상태를 성공으로 덮어쓰지 않도록 관련 열린 PR을 함께 확인한다.

## 이벤트와 권한

- `rilog-ai-qa-review-events.yml`: `pull_request`로 PR 생성·재개·새 커밋·라벨·Draft/Ready·리뷰 요청 변경을 받고, `pull_request_review`로 리뷰 제출·수정·승인 취소를 받는다. 신호에는 쓰기 권한이 없으며 PR 코드나 artifact를 읽지 않는다.
- `rilog-ai-qa-review-gate.yml`: 신호 workflow가 끝나면 `workflow_run`으로 기본 브랜치의 판정 코드를 실행한다. 수동 재검사도 지원한다. 공개 저장소에서 기본 차단되는 `pull_request_target`은 쓰지 않는다. fork 이벤트에 PR 번호가 없으면 GitHub API에서 커밋과 연결된 PR을 찾는다.

쓰기 권한이 있는 게이트는 기본 브랜치의 `.github/scripts`만 checkout하고 PR head·merge 코드를 실행하지 않는다. 권한은 저장소·PR 읽기와 커밋 상태 쓰기로 제한한다. 리뷰 이벤트 workflow의 이름·경로·이벤트 유형을 확인하고 실제 리뷰는 GitHub API로 다시 조회한다. PR 정보는 셸 명령에 삽입하지 않는다.

게이트는 `ai-qa` 라벨로 대상을 구분하며 Notion을 직접 조회하지 않는다. 라벨은 [원본 Notion QA에서 시작한 PR](qa-agent-workflow.md#draft-생성라벨과-notion-pr-속성)에만 붙이고 해당 PR에서 유지한다. 라벨이 없으면 일반 PR로 취급한다. 라벨 제거까지 막으려면 별도로 신뢰할 수 있는 AI PR 등록 기록과 대조해야 하며 현재 검사는 그 우회 방지까지 제공하지 않는다. 리뷰 이벤트 처리와 상태 갱신은 비동기이므로 API·Actions 지연은 발생할 수 있다.

## 필수 검사 활성화

workflow 파일만 추가한 상태에서는 머지가 차단되지 않는다. `develop`은 현재 classic branch protection을 사용하며 기존 필수 검사 목록이 비어 있는 것을 확인했다. 활성화 시점에는 다시 조회해 현재 설정을 기준으로 작업한다.

1. 두 workflow와 판정 스크립트를 기본 브랜치 `develop`에 PR로 반영한다. direct push로 배포하지 않는다.
2. Actions의 **Rilog AI QA Review Gate**에서 `pr_number`를 넣어 수동 실행하거나 PR 메타데이터 이벤트를 발생시킨다. 일반 PR은 성공하고 AI PR은 승인 전 실패·대기하는지 실제 PR head에서 확인한다.
3. `Settings → Branches → develop 보호 규칙 → Require status checks to pass before merging`에 **`AI QA Review`**를 추가한다. workflow job 이름인 `Evaluate AI QA approvals`나 리뷰 신호 job을 필수 검사로 고르지 않는다. 가능한 경우 상태 출처를 GitHub Actions로 제한한다.
4. 기존 필수 검사·strict 설정·관리자 적용과 다른 보호 조건을 보존한다. 일반 PR 전체의 필수 승인 인원 수를 늘리지 않는다. 현재 관리자 보호가 켜져 있으므로 그 설정도 유지한다. 필요하면 `production`에도 같은 검사를 별도로 등록한다.
5. AI FE PR의 미승인·전원 승인·새 커밋·승인 취소와 일반 PR 통과를 검증한다. 활성화 완료 전에는 강제 적용됐다고 보고하지 않는다.

기본 브랜치 반영 전에 필수 검사부터 켜면 해당 상태가 없는 모든 PR이 막힐 수 있다. merge queue를 도입할 경우 현재 workflow에는 `merge_group` 판정이 없으므로 먼저 그 이벤트 지원을 추가한다.

## 로컬 검증

```sh
node --test .github/scripts/ai-qa-review-gate.test.cjs
actionlint .github/workflows/rilog-ai-qa-review-events.yml .github/workflows/rilog-ai-qa-review-gate.yml
```
