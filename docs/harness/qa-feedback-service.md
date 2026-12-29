# 로컬 QA 피드백 도구

이 문서는 로컬 도구의 설정·명령·처리 기록 형식의 원본이다. 실행 시점과 QA 대화의 처리 책임은 [사람의 PR 피드백과 이벤트 대기](qa-agent-workflow.md#사람의-pr-피드백과-이벤트-대기)를 따른다.

| 파일 | 실행 시점·역할 |
| --- | --- |
| `scripts/qa-feedback-service.py` | 등록 또는 일일 실행에서 호출하는 명령 진입점 |
| `scripts/qa-feedback-listener.py` | PR별 연결 후 이벤트를 기다리는 프로세스 |
| `scripts/qa_feedback.py` | 두 실행 경로가 공유하는 API·상태 비교 모듈 |

## 최초 개인 등록

Python 3.11 이상, 로그인된 `gh`·`codex` CLI와 Notion QA 데이터 소스 읽기·쓰기 권한이 필요하다. 일일 실행 환경의 PATH와 Python 절대 경로를 확인한다. 현재 앱 PID 확인과 수신 연결은 macOS용이며, 다른 운영체제·에이전트는 기존 대화 재개 수단을 별도 검증한다.

인증은 기존 Notion MCP 설정의 `env.NOTION_TOKEN` 또는 `NOTION_TOKEN` 환경 변수에서 프로세스 안으로 읽는다. 토큰을 프롬프트·명령 인자·로그·저장소에 넣지 않는다. 개인 로컬 파일에는 저장소·사용자·인증 참조·앱 경로 등 설정과 로그만 두고, QA 상태와 처리 이력은 아래 Notion 기록을 사용한다.

[개인 설정](qa-agent-workflow.md#개인-설정과-사전-확인)의 값으로 명령을 채운다. `app-executable`은 helper가 아닌 현재 앱 주 실행 파일의 절대 경로다. 예를 들어 `/Applications/ChatGPT.app/Contents/MacOS/ChatGPT`인 환경이 있지만 팀원 환경도 같다고 가정하지 않는다.

```sh
<Python 경로> scripts/qa-feedback-service.py setup \
  --repo <소유자/저장소> --owner <본인 GitHub 사용자명> \
  --notion-user-id <본인 Notion ID> --data-source-id <QA 데이터 소스 ID> \
  --notion-mcp-server <기존 MCP 서버 이름> \
  --app-executable <앱 주 실행 파일 절대 경로>
```

`setup`은 Notion 접근과 GitHub 로그인 계정 일치를 확인하고 개인 `config` 경로를 출력한다. 설정·로그는 `~/Library/Application Support/Rilog QA/<개인 식별자>/`에 저장된다. 자동 시작 서비스를 설치하지 않는다. config 경로가 개인 설정에서 누락됐으면 이 위치에서 같은 저장소·사용자의 기존 설정을 먼저 확인한다. `setup`은 동일한 설정을 재사용하며 값이 충돌하면 덮어쓰지 않고 실패한다. 확인된 config 경로를 개인 설정에 저장한다. Python·저장소·앱 위치가 바뀌면 경로를 재확인한다.

기존 QA를 이관할 때는 검증한 연결마다 `--target <QA페이지ID>:<PR번호>:<기존대화ID>`를 반복 지정한다. 처리 여부를 알 수 없는 기존 댓글을 완료로 초기화하지 않는다. 미기록 항목은 최초 비교에서 기존 QA 대화가 이력을 확인해 정리한다.

## 일일 실행

```sh
<Python 경로> scripts/qa-feedback-service.py scan --config <개인 설정 경로> --connect
```

`scan`은 Notion의 본인 소유 리뷰 대기 QA를 조회하고 현재 GitHub 피드백·PR 상태와 비교한다. `--connect`는 현재 앱 PID에 연결된 PR별 수신 프로세스도 복구한다. 변경이 없으면 `unchanged`, 동일 항목을 이미 전달했으면 `already_queued`, 새 전달은 `queued`를 출력하고 종료한다. 하위 QA 완료나 다음 이벤트를 기다리지 않는다.

채팅 재개·Notion 수정·수신 연결 없이 비교 결과만 확인하려면 `--dry-run`을 사용한다.

```sh
<Python 경로> scripts/qa-feedback-service.py scan --config <개인 설정 경로> --dry-run
```

미등록 QA·중복 JSON 블록·API 조회 실패는 피드백 없음과 구분해 보고한다. 성공으로 가정하지 말고 실패 원인을 확인한 후 다시 실행한다.

## PR 생성과 수신 연결

검증된 QA 페이지·PR 번호·기존 대화 ID를 등록한다. 같은 PR의 대화 ID가 기존 기록과 다르면 조용히 교체하지 않고 실패한다.

```sh
<Python 경로> scripts/qa-feedback-service.py register --config <개인 설정 경로> \
  --page <QA페이지ID> --pr <PR번호> --thread <기존QA대화ID>
```

새 PR의 수신은 아래 명령을 표준 입력이 닫힌 별도 세션의 백그라운드 프로세스로 실행한다. 표준 출력·오류는 개인 로그 경로로 보낸다.

```sh
<Python 경로> scripts/qa-feedback-listener.py \
  --config <개인 설정 경로> \
  --pr <PR URL> --thread <기존QA대화ID> --qa-page <QA페이지ID> \
  --owner <본인 GitHub 사용자명> --app-pid <앱 주 프로세스 ID>
```

수신 프로그램은 `gh event listen --follow`로 댓글 생성·리뷰 제출·PR 상태 변경을 받고 `codex queue --thread <기존QA대화ID>`로 연결한다. 모델이 도구 대기를 반복하지 않는다. PR별 잠금으로 중복 프로세스를 막고 연결 후 스냅샷을 비교한다. 연결이 끊기면 CLI 구독만 재연결하며 앱 종료·PR 닫힘·사용자 중지 시 종료한다. `scan --connect`와 직접 실행 모두 실제 프로세스 생존과 PR 로그의 구독 성공을 확인한다.

## 피드백 처리 기록

QA 본문의 기존 `자동화 실행 기록` 영역에 `schema: rilog-qa-feedback/v1`인 JSON 코드 블록 하나를 둔다. `register`·`checkpoint` 명령이 이를 생성·갱신하며 기존 원문·DB 속성과 사람이 읽는 이력을 보존한다. 여러 PR이면 `targets`에 각각 기록한다. 같은 스키마 블록을 중복 생성하거나 전체 실행 기록을 덮어쓰지 않는다.

각 대상은 저장소·PR 번호·대화 ID·담당자, 마지막으로 반영한 PR 상태와 `processed`를 가진다. `processed`는 `comment:<ID>`, `review:<ID>`, `review_comment:<ID>`를 키로 사용한다. 각 값에는 내용·수정 시각 등에서 계산한 `version`, GitHub 수정 시각, 처리 결과, 반영 커밋, 판단 근거와 완료 시각을 기록한다. 제출 리뷰에 수정 시각이 없더라도 본문·리뷰 상태 변경은 내용 해시로 구분한다.

재개 시 `inspect`로 항목의 key/version을 확보하고 실제 내용을 읽은 뒤 수정·검증한다. 끝난 항목만 `checkpoint --item <key>=<version> --result <결과> --reason <근거>`로 기록한다. 결과는 `applied`(반영), `no_change`(검토 후 변경 불필요), `test`(테스트 댓글), `declined`(이유를 남기고 반영하지 않음) 중 실제 판단을 사용한다. 수정 반영에는 `--commit`으로 커밋을 남긴다. 미해결·답변 대기·검증 실패는 완료로 기록하지 않는다. PR 상태를 Notion에 반영한 뒤에만 `--ack-state open|closed|merged`로 확인 상태를 기록한다. 기록 전 댓글이 바뀌면 명령이 거부하므로 내용을 다시 확인한다.

`delivery`는 채팅 전달 예약·성공·실패를 기록하는 별도 값이다. 전달 성공을 리뷰 처리 완료로 간주하지 않는다. 동일 스냅샷의 중복 전달은 억제하되 24시간 동안 처리되지 않은 전달은 다음 비교 때 복구 대상으로 재개한다. 전달 예약 중 프로세스가 죽으면 2분 후 재시도 가능하며 실패는 완료 처리하지 않는다. 같은 컴퓨터의 중복 실행은 잠금으로 막고, 여러 컴퓨터 사이의 원자적 잠금까지 보장하지 않으므로 에이전트도 실제 처리 기록을 다시 확인한다.

### 조회와 완료 기록 명령

```sh
<Python 경로> scripts/qa-feedback-service.py inspect --config <개인 설정 경로> \
  --page <QA페이지ID> --pr <PR번호>
```

실제 검토한 key/version만 완료로 기록한다. 여러 항목은 `--item`을 반복한다.

```sh
<Python 경로> scripts/qa-feedback-service.py checkpoint --config <개인 설정 경로> \
  --page <QA페이지ID> --pr <PR번호> \
  --item '<comment:ID>=<inspect가 반환한 version>' \
  --result applied --commit <반영커밋> --reason '<실제 반영·검증 내용>'
```

### 수신 필터와 중복 방지

지정 저장소·PR에 속한 본인 또는 저장소 팀원·협업자의 사람 피드백을 비교한다. 봇·미제출 리뷰·자동화 표식이 있는 댓글은 제외하고, 짧은 시간에 들어온 이벤트는 모아 전달한다. 개인 계정 전체를 제외하지 않으며 에이전트가 PR 댓글을 작성하면 본문 첫 줄에 `<!-- rilog-qa-agent -->`를 넣어 순환을 막는다.

이벤트의 링크와 식별자만 고정된 재개 지시로 전달하고 실제 본문은 QA 에이전트가 읽는다. 사람 판단과 요구사항 변경은 [피드백 처리 규칙](qa-agent-workflow.md#사람의-pr-피드백과-이벤트-대기)을 따른다.

## 수신 중지

프로세스 명령에서 대상 PR·QA와 PID를 확인한 뒤 종료한다. 개인 설정·Notion 이력은 보존한다. 이후 재연결 시점은 [공통 실행 규칙](qa-agent-workflow.md#사람의-pr-피드백과-이벤트-대기)을 따른다.

## 검증

```sh
PYTHONDONTWRITEBYTECODE=1 <Python 경로> scripts/qa-feedback-listener.test.py
PYTHONDONTWRITEBYTECODE=1 <Python 경로> scripts/qa-feedback-service.test.py
```
