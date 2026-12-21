# ADR 0029: FE hosted runner의 SSH 배포

- 상태: 제안
- 날짜: 2026-12-21
- 소유자: frontend
- 관련 이슈: #961

## 맥락

부트캠프의 self-hosted 제약이 해제됐고, 새 ARM64 EC2에서 앱과 runner가 메모리를 공유하지 않도록 배포 방식을 바꾼다. FE 빌드는 이미 GitHub hosted에서 실행하지만 배포와 수동 콘텐츠 갱신은 서버 내부 runner의 파일 경로를 사용한다.

## 결정

ARM64 hosted runner에서 빌드하고 hosted runner의 SSH·SCP로 EC2의 ubuntu 계정에 배포한다. FE 전용 개인키와 host key를 repository secret으로 관리하며 BE 관리자 접속 수단을 재사용하지 않는다. 서버의 제한된 sudo 정책, PM2 단일 fork, 환경 설정과 오전 6시 systemd 갱신은 유지한다.

런타임 환경 파일은 일반 artifact에 포함하지 않고 권한 600의 임시 파일로 전송한다. 임시 파일은 종료 시 정리하고 SSH host key를 검증한다. 배포·수동 갱신의 기존 concurrency와 예약 갱신 종료 대기도 유지한다.

## 검토한 대안

- self-hosted 유지: SSH 전송을 추가하지 않아도 되지만 EC2에서 runner를 계속 운영해야 한다.
- 관리자 키 공유: 새 키 관리가 줄지만 GitHub 배포에 서버 관리자 접속 권한을 제공하고 BE와 키 교체 시점을 결합한다.
- 배포 구조 개편: 별도 release 전환이나 컨테이너 도입은 이번 서버 이전에 필요한 범위를 넘으므로 기존 산출물 교체 방식을 유지한다.

## 결과와 후속 작업

runner 운영은 EC2에서 제거하지만 의존 설치와 앱·ISR 부하는 EC2에 남는다. hosted runner의 SSH 접근 정책과 키 교체를 관리해야 하며, 단일 앱의 산출물 교체 중 짧은 중단과 실패 시 재배포 위험은 유지된다.

새 서버에 먼저 배포·검증한 후 공개 접속을 전환한다. 복구를 위해 기존 서버를 보존하고 EIP·DNS와 timer를 되돌릴 수 있게 한다. SSH smoke 성공은 배포·앱 기능·재부팅 복구까지 검증한 결과가 아니므로 각각 확인한다. 실행 절차는 [더 리로그 빌드·갱신 안내](../qa/the-rilog-build.md)의 새 FE EC2 전환 절차를 따른다.
