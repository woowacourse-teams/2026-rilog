# 인증 저장소 MySQL 전환

Flyway `V9`가 기존 MySQL에 `refresh_session`과 `oauth_login_attempt` 테이블을 추가한다. 새 백엔드가 두 저장소에 MySQL을 사용한다.

- 리프레시 세션은 SHA-256 토큰 해시, 사용자 ID, UTC 만료 시각을 저장한다. 유효한 세션의 소비와 새 세션 저장은 같은 트랜잭션에서 처리한다.
- GitHub OAuth 로그인 시도는 `state` 해시, 제공자, 복귀 URL, UTC 만료 시각을 저장한다. `state`는 기본 5분 동안 유효하며 한 번만 소비할 수 있다.

두 저장소는 요청 시 만료를 검사한다. `AuthSessionCleanupScheduler`는 기본적으로 매일 새벽 2시(Asia/Seoul)에 만료된 행을 테이블별 최대 1,000개씩 정리한다. 실행 시각은 `AUTH_SESSION_CLEANUP_CRON`에 Spring cron 식을 지정한 뒤 앱을 재시작해 바꿀 수 있다. 정리 결과는 `auth_session_cleanup_completed` 로그의 `table`과 `deletedCount`로 확인할 수 있다. 테스트 프로필에서는 `auth.session.cleanup.enabled=false`로 자동 정리를 끄고 정리 메서드를 직접 검증한다.

## 배포 순서

1. 기존 인스턴스의 인증 요청 처리를 마친 뒤 새 버전으로 전환한다. 새 백엔드의 기동 로그에서 Flyway `V9` 적용을 확인한다.
2. GitHub 로그인, 토큰 갱신, 로그아웃을 순서대로 확인한다.
3. 인증 흐름이 정상이라면 운영 배포 스크립트에서 Redis 컨테이너를 참조하는 설정을 정리하고 Redis를 중지한다. GitHub 로그인과 토큰 갱신을 다시 확인한 뒤 컨테이너를 제거한다.

Redis의 기존 세션은 이관 없이 전환한다. 전환 시점에 로그인 중이던 사용자는 다음 토큰 갱신 때 한 번 다시 로그인해야 한다. 같은 GitHub 계정으로 로그인하면 기존 계정과 온보딩 완료 상태를 사용한다. 전환 직전 GitHub 로그인을 시작했다면 돌아온 요청이 거절될 수 있으며, 이 경우 로그인을 처음부터 다시 시도하면 된다.

롤백이 필요하면 `V9`를 포함하기 전의 운영 이미지와 빈 Redis를 사용한다. Flyway는 DB에 적용된 `V9`의 체크섬을 기록하므로, 다른 내용의 `V9`가 들어 있는 중간 이미지는 같은 DB에서 시작할 때 검증에 실패한다.
