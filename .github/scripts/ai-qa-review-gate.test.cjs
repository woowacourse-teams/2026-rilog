const assert = require('node:assert/strict');
const test = require('node:test');
const { evaluate, requiredReviewers, eventPullNumbers, run } = require('./ai-qa-review-gate.cjs');

const files = [{ filename: 'frontend/src/editor.tsx' }];
function pull(overrides = {}) {
  return {
    number: 10, state: 'open', draft: false, user: { login: 'gustn99' },
    labels: [{ name: 'ai-qa' }], head: { sha: 'head-sha' }, changed_files: 1,
    base: { ref: 'develop', repo: { full_name: 'team/repo' } },
    updated_at: '2026-12-01T00:00:00Z', ...overrides,
  };
}
function review(login, state = 'APPROVED', id = 1, commit = 'head-sha') {
  return { id, state, commit_id: commit, user: { login, type: 'User' },
    submitted_at: '2026-12-01T00:00:00Z' };
}

test('일반 PR은 승인 없이 통과하고 AI Draft는 대기한다', () => {
  assert.equal(evaluate(pull({ labels: [] }), [], []).state, 'success');
  assert.equal(evaluate(pull({ draft: true }), [], []).state, 'pending');
});

test('FE 작성자는 제외하고 다른 FE 팀원의 승인만 요구한다', () => {
  assert.deepEqual(requiredReviewers(pull(), files), ['JetProc']);
  assert.equal(evaluate(pull(), files, [review('JetProc')]).state, 'success');
  assert.equal(evaluate(pull(), files, [review('gustn99'), review('koreaioi')]).state, 'failure');
});

test('FE 작성자의 BE PR은 BE 팀원 모두의 승인이 필요하다', () => {
  const backend = [{ filename: 'backend/src/Controller.java' }];
  assert.deepEqual(requiredReviewers(pull(), backend), ['koreaioi', 'Wlsflfh']);
  assert.equal(evaluate(pull(), backend, [review('koreaioi')]).state, 'failure');
  assert.equal(evaluate(pull(), backend, [review('koreaioi'), review('Wlsflfh', 'APPROVED', 2)]).state, 'success');
});

test('파트 라벨과 리뷰 요청 목록을 바꿔도 실제 파일로 승인자를 계산한다', () => {
  const value = pull({ labels: [{ name: 'ai-qa' }, { name: 'backend' }], requested_reviewers: [] });
  assert.deepEqual(evaluate(value, files, []).missing, ['JetProc']);
});

test('공통 변경과 파트 간 이동은 관련 양쪽 팀을 확인한다', () => {
  assert.deepEqual(requiredReviewers(pull(), [{ filename: 'docs/guide.md' }]), ['JetProc', 'koreaioi', 'Wlsflfh']);
  assert.deepEqual(requiredReviewers(pull(), [{ filename: 'backend/moved.txt', previous_filename: 'frontend/old.txt' }]),
    ['koreaioi', 'Wlsflfh', 'JetProc']);
});

test('GitHub 사용자명은 대소문자를 구분하지 않는다', () => {
  assert.equal(evaluate(pull(), files, [review('jetproc')]).state, 'success');
  assert.deepEqual(requiredReviewers(pull({ user: { login: 'JETPROC' } }), files), ['gustn99']);
});

test('다른 팀원·봇의 승인으로 대신할 수 없다', () => {
  const bot = review('JetProc');
  bot.user.type = 'Bot';
  assert.equal(evaluate(pull(), files, [review('other'), bot]).state, 'failure');
});

test('이전 커밋 승인은 새 커밋을 통과시키지 않는다', () => {
  assert.equal(evaluate(pull(), files, [review('JetProc', 'APPROVED', 1, 'old-sha')]).state, 'failure');
});

test('승인 후 일반 댓글은 승인을 취소하지 않는다', () => {
  assert.equal(evaluate(pull(), files, [review('JetProc'), review('JetProc', 'COMMENTED', 2)]).state, 'success');
});

test('마지막 변경 요청·승인 취소는 이전 승인을 무효화한다', () => {
  for (const state of ['CHANGES_REQUESTED', 'DISMISSED']) {
    assert.equal(evaluate(pull(), files, [review('JetProc'), review('JetProc', state, 2)]).state, 'failure');
  }
  assert.equal(evaluate(pull(), files, [review('JetProc', 'CHANGES_REQUESTED'), review('JetProc', 'APPROVED', 2)]).state, 'success');
});

test('아직 제출하지 않은 리뷰는 기존 판단을 바꾸지 않는다', () => {
  assert.equal(evaluate(pull(), files, [review('JetProc'), review('JetProc', 'PENDING', 2)]).state, 'success');
});

test('전체 변경 파일을 확보하지 못하면 통과시키지 않는다', () => {
  assert.throws(() => evaluate(pull({ changed_files: 3001 }), files, []), /전체 변경 파일/);
});

function qaSignal(event, pull_requests = [], head_sha) {
  return { event, path: '.github/workflows/rilog-ai-qa-review-events.yml', pull_requests, head_sha };
}

function harness(pulls = [pull()], reviews = []) {
  const statuses = [];
  const endpoints = { listFiles: 'files', listReviews: 'reviews' };
  const github = {
    rest: {
      pulls: {
        ...endpoints,
        get: async ({ pull_number }) => ({ data: pulls.find((item) => item.number === pull_number) }),
      },
      repos: {
        listPullRequestsAssociatedWithCommit: 'associated',
        createCommitStatus: async (status) => { statuses.push(status); },
      },
    },
    paginate: async (endpoint) => ({ associated: pulls, files, reviews })[endpoint],
  };
  const summary = { addHeading() { return this; }, addRaw() { return this; }, async write() {} };
  const failures = [];
  const core = { summary, setFailed: (message) => failures.push(message) };
  const context = { repo: { owner: 'team', repo: 'repo' }, eventName: 'workflow_run',
    payload: { workflow_run: qaSignal('pull_request', [{ number: pulls[0].number }]) }, runId: 1, serverUrl: 'https://github.com' };
  return { github, core, context, statuses, failures };
}

test('PR head SHA에 상태를 기록하며 base SHA 상태로 대체하지 않는다', async () => {
  const h = harness([pull()], [review('JetProc')]);
  await run(h);
  assert.deepEqual(h.statuses.map((status) => status.state), ['pending', 'success']);
  assert.ok(h.statuses.every((status) => status.sha === 'head-sha' && status.context === 'AI QA Review'));
});

test('동일 SHA의 일반 PR이 AI PR의 실패 상태를 통과로 덮지 않는다', async () => {
  const h = harness([pull({ number: 11, labels: [] }), pull()]);
  await run(h);
  assert.equal(h.statuses.at(-1).state, 'failure');
  assert.equal(h.failures.length, 1);
});

test('리뷰 조회 실패는 오류 상태로 닫힌다', async () => {
  const h = harness();
  h.github.paginate = async () => { throw new Error('API unavailable'); };
  await assert.rejects(run(h), /API unavailable/);
  assert.equal(h.statuses.at(-1).state, 'error');
});

test('첫 PR 조회부터 실패해도 이벤트 SHA의 이전 성공을 무효화한다', async () => {
  const h = harness();
  h.context.payload.workflow_run.head_sha = 'a'.repeat(40);
  h.github.rest.pulls.get = async () => { throw new Error('API unavailable'); };
  await assert.rejects(run(h), /API unavailable/);
  assert.deepEqual(h.statuses.map((status) => status.state), ['pending', 'error']);
  assert.ok(h.statuses.every((status) => status.sha === 'a'.repeat(40)));
});

test('검사 중 새 커밋이 생기면 이전 판정을 성공으로 게시하지 않는다', async () => {
  const h = harness([pull()], [review('JetProc')]);
  let count = 0;
  h.github.rest.pulls.get = async () => ({ data: ++count >= 3 ? pull({ head: { sha: 'new-sha' } }) : pull() });
  await assert.rejects(run(h), /PR이 변경/);
  assert.equal(h.statuses.at(-1).state, 'error');
});

test('리뷰 신호는 승인된 workflow 경로만 사용한다', async () => {
  const h = harness();
  h.context.eventName = 'workflow_run';
  h.context.payload = { workflow_run: { event: 'pull_request_review', path: 'other.yml', pull_requests: [] } };
  await assert.rejects(eventPullNumbers(h.github, h.context), /승인된 PR·리뷰 이벤트/);
});

test('fork 리뷰 이벤트에 PR 목록이 없으면 API로 연결을 확인한다', async () => {
  const h = harness();
  h.context.eventName = 'workflow_run';
  h.context.payload = { workflow_run: { event: 'pull_request_review',
    path: '.github/workflows/rilog-ai-qa-review-events.yml', head_sha: 'head-sha', pull_requests: [] } };
  assert.deepEqual(await eventPullNumbers(h.github, h.context), [10]);
});

test('수동 재검사는 양의 정수 PR 번호만 받는다', async () => {
  const h = harness();
  h.context.eventName = 'workflow_dispatch';
  h.context.payload = { inputs: { pr_number: '12' } };
  assert.deepEqual(await eventPullNumbers(h.github, h.context), [12]);
  h.context.payload.inputs.pr_number = '0';
  await assert.rejects(eventPullNumbers(h.github, h.context));
});

test('PR 변경 신호에서 라벨 없는 PR의 현재 head에 성공 상태를 기록한다', async () => {
  const h = harness([pull({ labels: [], head: { sha: 'b'.repeat(40) } })]);
  h.context.payload.workflow_run.head_sha = 'a'.repeat(40);
  await run(h);
  assert.deepEqual(h.statuses.map(({ sha, state }) => [sha, state]), [
    ['a'.repeat(40), 'pending'], ['b'.repeat(40), 'pending'], ['b'.repeat(40), 'success'],
  ]);
});

test('fork PR 변경 신호에 PR 목록이 없으면 API에서 확인한다', async () => {
  const h = harness();
  h.context.payload.workflow_run = qaSignal('pull_request', [], 'head-sha');
  assert.deepEqual(await eventPullNumbers(h.github, h.context), [10]);
});

test('승인된 경로라도 PR·리뷰 이외 이벤트에는 상태를 기록하지 않는다', async () => {
  const h = harness();
  h.context.payload.workflow_run = qaSignal('push', [{ number: 10 }], 'a'.repeat(40));
  await assert.rejects(run(h), /승인된 PR·리뷰 이벤트/);
  assert.deepEqual(h.statuses, []);
});
