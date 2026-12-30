const STATUS_CONTEXT = 'AI QA Review';
const TARGET_BRANCHES = new Set(['develop', 'production']);
const TEAMS = Object.freeze({
  frontend: ['gustn99', 'JetProc'],
  backend: ['koreaioi', 'Wlsflfh'],
});

function hasAiLabel(pull) {
  return pull.labels.some((label) => label.name === 'ai-qa');
}

function requiredReviewers(pull, files) {
  const parts = new Set();
  for (const file of files) {
    for (const path of [file.filename, file.previous_filename].filter(Boolean)) {
      if (path.startsWith('frontend/')) parts.add('frontend');
      if (path.startsWith('backend/')) parts.add('backend');
    }
  }
  // Common-only changes require both teams; changing labels cannot change ownership.
  if (parts.size === 0) Object.keys(TEAMS).forEach((part) => parts.add(part));
  const author = pull.user.login.toLowerCase();
  return [...new Set([...parts].flatMap((part) => TEAMS[part]))]
    .filter((login) => login.toLowerCase() !== author);
}

function evaluate(pull, files, reviews) {
  if (!hasAiLabel(pull)) {
    return { state: 'success', required: [], missing: [], description: '일반 PR: AI QA 승인 검사 대상 아님' };
  }
  if (pull.draft) {
    return { state: 'pending', required: [], missing: [], description: 'Draft: AI 검토·수정 후 Ready 전환 필요' };
  }
  if (!Array.isArray(files) || files.length !== pull.changed_files) {
    throw new Error('전체 변경 파일을 확인하지 못했습니다. 승인 검사를 통과시키지 않습니다.');
  }
  const required = requiredReviewers(pull, files);
  const latest = new Map();
  // API order is chronological. Sort explicitly for tests and same-timestamp reviews.
  const ordered = [...reviews].sort((a, b) => {
    const date = String(a.submitted_at || '').localeCompare(String(b.submitted_at || ''));
    return date || (BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0);
  });
  for (const review of ordered) {
    if (review.user?.type !== 'User') continue;
    // A comment after approval does not revoke that approval. A dismissed decision does.
    if (!['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state)) continue;
    latest.set(review.user.login.toLowerCase(), review);
  }
  const missing = required.filter((login) => {
    const review = latest.get(login.toLowerCase());
    return review?.state !== 'APPROVED' || review.commit_id !== pull.head.sha;
  });
  return {
    state: missing.length ? 'failure' : 'success', required, missing,
    description: missing.length
      ? `최신 커밋 승인 대기: ${missing.join(', ')}`
      : `파트원 ${required.length}명 전원 최신 커밋 승인 완료`,
  };
}

function relevant(pull, repo) {
  return pull.state === 'open' && TARGET_BRANCHES.has(pull.base.ref)
    && pull.base.repo.full_name.toLowerCase() === repo.toLowerCase();
}

function isQaSignal(run) {
  return run?.path === '.github/workflows/rilog-ai-qa-review-events.yml'
    && ['pull_request', 'pull_request_review'].includes(run.event);
}

async function eventPullNumbers(github, context) {
  if (context.eventName === 'workflow_dispatch') {
    const number = Number(context.payload.inputs.pr_number);
    if (!Number.isSafeInteger(number) || number <= 0) throw new Error('유효한 PR 번호가 필요합니다.');
    return [number];
  }
  const run = context.payload.workflow_run;
  if (context.eventName !== 'workflow_run' || !isQaSignal(run)) {
    throw new Error('승인된 PR·리뷰 이벤트 workflow가 아닙니다.');
  }
  if (run.pull_requests?.length) return run.pull_requests.map((pull) => pull.number);
  // Fork runs can omit pull_requests. Resolve via GitHub, never artifacts or PR code.
  const pulls = await github.paginate(github.rest.repos.listPullRequestsAssociatedWithCommit, {
    ...context.repo, commit_sha: run.head_sha, per_page: 100,
  });
  if (!pulls.length) throw new Error('PR·리뷰 이벤트의 PR 연결을 확인하지 못했습니다.');
  return pulls.map((pull) => pull.number);
}

async function evaluateEvent({ github, context, core }) {
  const repo = `${context.repo.owner}/${context.repo.repo}`;
  const numbers = await eventPullNumbers(github, context);
  const visited = new Set();
  for (const number of new Set(numbers)) {
    const { data: triggerPull } = await github.rest.pulls.get({ ...context.repo, pull_number: number });
    if (!relevant(triggerPull, repo) || visited.has(triggerPull.head.sha)) continue;
    const sha = triggerPull.head.sha;
    visited.add(sha);
    const publish = (state, description) => github.rest.repos.createCommitStatus({
      ...context.repo, sha, context: STATUS_CONTEXT, state,
      description: description.slice(0, 140),
      target_url: `${context.serverUrl}/${repo}/actions/runs/${context.runId}`,
    });
    await publish('pending', 'AI QA 파트원 승인 확인 중');
    try {
      // Statuses belong to a commit, not a PR. A normal PR with the same SHA must not
      // overwrite a failing AI PR's status with success.
      const associated = await github.paginate(github.rest.repos.listPullRequestsAssociatedWithCommit, {
        ...context.repo, commit_sha: sha, per_page: 100,
      });
      const related = new Map([[number, triggerPull]]);
      for (const pull of associated) {
        if (pull.head.sha === sha && relevant(pull, repo)) related.set(pull.number, pull);
      }
      const results = [];
      for (const candidate of related.values()) {
        const { data: pull } = await github.rest.pulls.get({ ...context.repo, pull_number: candidate.number });
        if (pull.head.sha !== sha || !relevant(pull, repo)) continue;
        let files = [];
        let reviews = [];
        if (hasAiLabel(pull) && !pull.draft) {
          [files, reviews] = await Promise.all([
            github.paginate(github.rest.pulls.listFiles, { ...context.repo, pull_number: pull.number, per_page: 100 }),
            github.paginate(github.rest.pulls.listReviews, { ...context.repo, pull_number: pull.number, per_page: 100 }),
          ]);
        }
        const result = evaluate(pull, files, reviews);
        const { data: fresh } = await github.rest.pulls.get({ ...context.repo, pull_number: pull.number });
        if (fresh.head.sha !== sha || fresh.updated_at !== pull.updated_at
            || fresh.draft !== pull.draft || hasAiLabel(fresh) !== hasAiLabel(pull)) {
          throw new Error('검사 중 PR이 변경됐습니다. 새 이벤트 또는 수동 실행으로 다시 확인하세요.');
        }
        results.push(result);
        await core.summary.addHeading(`PR #${pull.number}`, 3)
          .addRaw(`${result.description}\n\n필요 리뷰어: ${result.required.join(', ') || '해당 없음'}\n`).write();
      }
      if (!results.length) throw new Error('검사 대상 PR을 확인하지 못했습니다.');
      const blocked = results.find((result) => result.state === 'failure')
        || results.find((result) => result.state === 'pending');
      const result = blocked || results[0];
      await publish(result.state, result.description);
      if (result.state === 'failure') core.setFailed(result.description);
    } catch (error) {
      await publish('error', '승인 조회·검증 실패: workflow 로그 확인 필요');
      throw error;
    }
  }
}

async function run(args) {
  const { github, context } = args;
  // Invalidate an earlier success before API discovery. Otherwise an API outage on
  // a dismissal event could leave the previous successful status untouched.
  const signal = context.payload.workflow_run;
  const eventSha = context.eventName === 'workflow_run' && isQaSignal(signal)
    ? signal.head_sha : null;
  const knownSha = /^[a-f0-9]{40}$/i.test(eventSha || '') ? eventSha : null;
  const publish = (state, description) => github.rest.repos.createCommitStatus({
    ...context.repo, sha: knownSha, context: STATUS_CONTEXT, state, description,
    target_url: `${context.serverUrl}/${context.repo.owner}/${context.repo.repo}/actions/runs/${context.runId}`,
  });
  if (knownSha) await publish('pending', '승인 이벤트 수신: 최신 상태 확인 중');
  try {
    await evaluateEvent(args);
  } catch (error) {
    if (knownSha) await publish('error', '승인 조회·검증 실패: workflow 로그 확인 필요');
    throw error;
  }
}

module.exports = { STATUS_CONTEXT, TEAMS, requiredReviewers, evaluate, eventPullNumbers, run };
