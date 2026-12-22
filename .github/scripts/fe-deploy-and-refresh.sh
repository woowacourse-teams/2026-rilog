#!/bin/bash
set -eo pipefail

use_node() {
  export NVM_DIR="$HOME/.nvm"
  source "$NVM_DIR/nvm.sh"
  nvm use 24.19.0 >/dev/null
}

wait_for_scheduled_refresh() {
  if ! systemctl cat the-rilog-refresh.service >/dev/null 2>&1; then
    echo 'No scheduled refresh service is installed; continuing with manual refresh.'
    return 0
  fi
  for attempt in {1..190}; do
    REFRESH_STATE=$(systemctl show --property=ActiveState --value the-rilog-refresh.service)
    if [[ "$REFRESH_STATE" == 'inactive' || "$REFRESH_STATE" == 'failed' ]]; then
      return 0
    fi
    if [[ "$attempt" == 190 ]]; then
      echo "${1:-The scheduled refresh did not finish before the wait limit.}" >&2
      return 1
    fi
    sleep 2
  done
}

deploy() {
  TARGET_DIR="/home/ubuntu/rilog-next"
  STAGE_DIR="${STAGE_DIR:?STAGE_DIR is required for deployment}"
  use_node
  test -s "$STAGE_DIR/fe-build.tar.gz"
  test -n "$ENV_SECRET"
  tar -tzf "$STAGE_DIR/fe-build.tar.gz" >/dev/null

  # Check timer installation privileges before changing the running deployment.
  sudo -n true
  if sudo -n systemctl cat the-rilog-refresh.timer >/dev/null 2>&1; then
    # Restore scheduling even if a later deployment command fails.
    if sudo -n systemctl is-active --quiet the-rilog-refresh.timer; then
      trap 'sudo -n systemctl start the-rilog-refresh.timer' EXIT
    fi
    sudo -n systemctl stop the-rilog-refresh.timer
    # Let an existing refresh finish before replacing its snapshot and page files.
    wait_for_scheduled_refresh 'The Rilog refresh did not finish before the deployment wait limit.'
  fi

  # 0. 이전 빌드 산출물 정리 (게시글 본문 HTML 캐시는 .next 밖에 유지)
  mkdir -p "$TARGET_DIR"
  rm -rf "$TARGET_DIR/.next"
  rm -rf "$TARGET_DIR/public"

  # 1. 대상 디렉터리 생성 및 압축 해제
  mkdir -p $TARGET_DIR
  tar -xzf "$STAGE_DIR/fe-build.tar.gz" -C $TARGET_DIR
  rm -rf "$STAGE_DIR"

  cd $TARGET_DIR

  # 런타임 전용 secret. 빌드 artifact에는 포함하지 않는다.
  umask 077
  install -m 600 /dev/null .env.production.local
  printf '%s\n%s\n' "$ENV_SECRET" "$SENTRY_WEBHOOK_CONFIG" > .env.production.local

  # 2. EC2 서버에서 의존성 설치 (실행 환경 호환성 문제 우회)
  npm install -g pnpm@11.21.0
  pnpm install --prod --frozen-lockfile

  # 3. pm2 재시작
  # ecosystem.config.cjs를 사용해 프로세스 리로드 (update-env로 환경변수 갱신 보장)
  pm2 reload ecosystem.config.cjs --update-env || pm2 start ecosystem.config.cjs
  pm2 save

  # The daily job captures data and warms only /the-rilog; it never builds or reloads PM2.
  bash scripts/install-the-rilog-timer.sh
}

refresh() {
  cd /home/ubuntu/rilog-next
  use_node
  node --env-file=.env.production.local scripts/refresh-the-rilog.mjs
}

case "${FE_TASK:-}" in
  deploy) deploy ;;
  wait) wait_for_scheduled_refresh ;;
  refresh) refresh ;;
  *) echo 'FE_TASK must be deploy, wait, or refresh' >&2; exit 2 ;;
esac
