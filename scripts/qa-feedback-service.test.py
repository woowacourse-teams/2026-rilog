import copy
import importlib.util
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Event, local
import tempfile
import unittest
from unittest.mock import Mock, patch

import qa_feedback as feedback

spec = importlib.util.spec_from_file_location('service', Path(__file__).with_name('qa-feedback-service.py'))
service = importlib.util.module_from_spec(spec)
spec.loader.exec_module(service)

CONFIG = {'repo': 'team/repo', 'owner': 'alice',
          'notion_user_id': '11111111-1111-4111-8111-111111111111',
          'data_source_id': '22222222-2222-4222-8222-222222222222'}
THREAD = '33333333-3333-4333-8333-333333333333'
PAGE = '44444444-4444-4444-8444-444444444444'


class MemoryNotion:
    def __init__(self):
        self.state = {'schema': feedback.SCHEMA, 'targets': [{
            'repo': 'team/repo', 'owner': 'alice', 'pr': 1, 'thread': THREAD,
            'processed': {}, 'pr_state': 'open', 'delivery': None,
        }]}

    def children(self, _page):
        return [{'id': PAGE, 'type': 'code', 'code': {'rich_text': [
            {'plain_text': json.dumps(self.state)}]}}]

    def request(self, method, path, body):
        self.state = json.loads(''.join(t['text']['content'] for t in body['code']['rich_text']))


class CheckpointTests(unittest.TestCase):
    def setUp(self):
        self.notion = MemoryNotion()
        self.current = {'state': 'open', 'items': [{
            'key': 'comment:7', 'version': 'v1', 'updated_at': 'today', 'url': 'https://github.com/t/r',
        }]}
        self.snapshot = patch.object(feedback, 'snapshot', return_value=self.current)
        self.snapshot.start()
        self.addCleanup(self.snapshot.stop)

    def reconcile(self, enqueue=None, **kwargs):
        return feedback.reconcile(CONFIG, self.notion, PAGE, 1, enqueue or Mock(), **kwargs)

    def test_queue_once_without_marking_feedback_completed(self):
        queue = Mock()
        self.assertEqual(self.reconcile(queue)['decision'], 'queued')
        self.assertEqual(self.reconcile(queue)['decision'], 'already_queued')
        queue.assert_called_once()
        self.assertEqual(queue.call_args.args[-1], ['comment:7'])
        self.assertEqual(self.notion.state['targets'][0]['processed'], {})

    def test_completed_feedback_silent_but_edit_resumes(self):
        feedback.checkpoint(CONFIG, self.notion, PAGE, 1, {'comment:7': 'v1'},
                            'applied', 'abc123', 'Spacing corrected', 'open')
        self.assertEqual(self.reconcile()['decision'], 'unchanged')
        self.current['items'][0]['version'] = 'v2'
        self.assertEqual(self.reconcile()['decision'], 'queued')

    def test_checkpoint_rejects_concurrent_edits_and_pending_outcomes(self):
        before = copy.deepcopy(self.notion.state)
        for version, result in [('old', 'applied'), ('v1', 'pending')]:
            with self.assertRaises(ValueError):
                feedback.checkpoint(CONFIG, self.notion, PAGE, 1, {'comment:7': version},
                                    result, None, 'Must not be marked completed')
        self.assertEqual(before, self.notion.state)

    def test_checkpoints_for_two_prs_on_the_same_page_preserve_both_results(self):
        notion = self.notion
        feedback.register(CONFIG, notion, PAGE, 2, THREAD)
        first_has_read = Event()
        second_tried_lock = Event()
        release_first = Event()
        worker = local()
        real_flock = feedback.fcntl.flock
        second_was_blocked = []

        def observe_lock(lock, operation):
            if worker.number == 2:
                try:
                    real_flock(lock, operation | feedback.fcntl.LOCK_NB)
                except BlockingIOError:
                    second_was_blocked.append(True)
                else:
                    second_was_blocked.append(False)
                finally:
                    second_tried_lock.set()
            return real_flock(lock, operation)

        def snapshot(_config, number):
            if number == 1:
                first_has_read.set()
                if not release_first.wait(5):
                    raise TimeoutError('First checkpoint was not released')
            return self.current

        def save(number, page):
            worker.number = number
            feedback.checkpoint(CONFIG, notion, page, number, {'comment:7': 'v1'},
                                'applied', f'commit-{number}', 'Fixed')

        with patch.object(feedback, 'snapshot', side_effect=snapshot), \
             patch.object(feedback.fcntl, 'flock', side_effect=observe_lock), \
             ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(save, 1, PAGE)
            try:
                self.assertTrue(first_has_read.wait(5))
                second = pool.submit(save, 2, PAGE.replace('-', ''))
                self.assertTrue(second_tried_lock.wait(5))
                self.assertEqual(second_was_blocked, [True])
            finally:
                release_first.set()
            first.result(timeout=5)
            second.result(timeout=5)
        self.assertEqual(
            {t['pr']: t['processed']['comment:7']['commit'] for t in notion.state['targets']},
            {1: 'commit-1', 2: 'commit-2'},
        )

    def test_queue_failure_is_retryable_and_never_completed(self):
        with self.assertRaises(RuntimeError):
            self.reconcile(Mock(side_effect=RuntimeError('queue failed')))
        self.assertEqual(self.notion.state['targets'][0]['delivery']['status'], 'failed')
        self.assertEqual(self.reconcile()['decision'], 'queued')

    def test_applied_requires_commit_and_terminal_outcomes_require_reason(self):
        for commit, reason in [(None, 'Fixed'), ('abc123', '')]:
            with self.assertRaises(ValueError):
                feedback.checkpoint(CONFIG, self.notion, PAGE, 1, {'comment:7': 'v1'},
                                    'applied', commit, reason)

    def test_dry_run_does_not_write_or_enqueue(self):
        before = copy.deepcopy(self.notion.state)
        queue = Mock()
        self.assertEqual(self.reconcile(queue, dry_run=True)['decision'], 'would_queue')
        self.assertEqual(before, self.notion.state)
        queue.assert_not_called()

    def test_merge_detected_without_new_comments(self):
        self.current.update(state='merged', items=[])
        self.assertEqual(self.reconcile()['decision'], 'queued')

    def test_queued_but_uncompleted_feedback_retried_after_stale_window(self):
        self.reconcile()
        self.notion.state['targets'][0]['delivery']['at'] = '2000-01-01T00:00:00+00:00'
        self.assertEqual(self.reconcile()['decision'], 'queued')


class SnapshotTests(unittest.TestCase):
    def test_review_edit_detected_even_without_updated_at(self):
        data = {'id': 1, 'html_url': 'https://github.com/t/r', 'body': 'original',
                'submitted_at': 'yesterday', 'state': 'COMMENTED',
                'user': {'type': 'User', 'login': 'alice'}}
        first = feedback.feedback_item('review', data, 'alice')
        data['body'] = 'edited'
        self.assertNotEqual(first['version'], feedback.feedback_item('review', data, 'alice')['version'])

    def test_bot_agent_marker_and_pending_reviews_not_forwarded(self):
        data = {'id': 1, 'html_url': 'https://github.com/t/r', 'body': 'Review',
                'state': 'PENDING', 'user': {'type': 'User', 'login': 'alice'}}
        self.assertIsNone(feedback.feedback_item('review', data, 'alice'))
        data.update(state='COMMENTED', body=feedback.MARKER + '\nDone')
        self.assertIsNone(feedback.feedback_item('comment', data, 'alice'))
        data.update(body='Review', user={'type': 'Bot', 'login': 'robot'})
        self.assertIsNone(feedback.feedback_item('comment', data, 'alice'))

    def test_all_pages_of_feedback_are_used(self):
        with patch.object(feedback.subprocess, 'check_output', return_value='[[{"id":1}],[{"id":2}]]') as run:
            self.assertEqual([r['id'] for r in feedback.gh('repos/t/r/issues/1/comments', True)], [1, 2])
            self.assertIn('--paginate', run.call_args[0][0])

    def test_notion_query_filters_by_explicit_owner_before_creator(self):
        notion = object.__new__(feedback.Notion)
        notion.request = Mock(return_value={'results': [], 'has_more': False})
        list(notion.pages(CONFIG))
        filters = notion.request.call_args[0][2]['filter']['or']
        self.assertEqual(filters[0]['and'][1]['property'], '담당자')
        self.assertTrue(filters[1]['and'][1]['people']['is_empty'])
        self.assertIn('people', filters[1]['and'][2])

    def test_duplicate_machine_blocks_are_not_silently_chosen(self):
        notion = MemoryNotion()
        blocks = list(notion.children(PAGE)) * 2
        notion.children = lambda _: blocks
        with self.assertRaises(ValueError):
            feedback.state_read(notion, PAGE)


class DailyEntryTests(unittest.TestCase):
    def test_setup_command_dispatches_to_registration_function(self):
        argv = ['service', 'setup', '--repo', 'team/repo', '--owner', 'alice',
                '--notion-user-id', CONFIG['notion_user_id'],
                '--data-source-id', CONFIG['data_source_id'],
                '--notion-mcp-server', 'notion', '--app-executable', '/Applications/App']
        with patch.object(service, 'setup') as setup, patch('sys.argv', argv):
            service.main()
            setup.assert_called_once()
            self.assertEqual(setup.call_args.args[0].repo, 'team/repo')

    def test_daily_scan_runs_once_without_listener(self):
        with patch.object(service, 'config_load', return_value=CONFIG), \
             patch.object(service, 'Notion'), patch.object(service, 'scan', return_value=True) as scan, \
             patch('sys.argv', ['service', 'scan', '--config', '/tmp/personal.json']):
            service.main()
            scan.assert_called_once()
            self.assertFalse(scan.call_args.kwargs['dry_run'])

    def test_ci_rollup_does_not_expose_details(self):
        info = {'headRefOid': 'abc', 'statusCheckRollup': [
            {'conclusion': 'SUCCESS', 'detailsUrl': 'private'},
            {'conclusion': '', 'status': 'IN_PROGRESS'},
            {'state': 'FAILURE'},
        ]}
        with patch.object(service.subprocess, 'check_output', return_value=json.dumps(info)):
            self.assertEqual(service.ci_summary(CONFIG, 1), {
                'head': 'abc', 'checks': {'SUCCESS': 1, 'IN_PROGRESS': 1, 'FAILURE': 1}})

    def test_empty_pr_link_dry_run_does_not_write(self):
        page = {'id': PAGE, 'properties': {'PR': {'type': 'url', 'url': None}}}
        url = 'https://github.com/team/repo/pull/1'
        notion = Mock()
        with patch.object(service, 'gh', return_value={'html_url': url, 'user': {'login': 'alice'}}):
            service.fill_missing_pr_link(CONFIG, notion, page, [{'pr': 1}], True)
        notion.request.assert_not_called()

    def test_pr_link_skips_nonempty_ambiguous_and_wrong_author(self):
        page = {'id': PAGE, 'properties': {'PR': {'type': 'url', 'url': 'existing'}}}
        notion = Mock()
        with patch.object(service, 'gh') as gh:
            service.fill_missing_pr_link(CONFIG, notion, page, [{'pr': 1}], False)
            page['properties']['PR']['url'] = None
            service.fill_missing_pr_link(CONFIG, notion, page, [{'pr': 1}, {'pr': 2}], False)
            gh.assert_not_called()
            gh.return_value = {'html_url': 'https://github.com/team/repo/pull/1', 'user': {'login': 'other'}}
            with self.assertRaises(ValueError):
                service.fill_missing_pr_link(CONFIG, notion, page, [{'pr': 1}], False)
        notion.request.assert_not_called()


class MergeScanTests(unittest.TestCase):
    def scan_case(self, merged, *, related=(), dry_run=False, fail_save=False, verify_save=True,
                  rerun=False, stale_query=False):
        notion = Mock()
        page = {'id': PAGE, 'properties': {
            'PR': {'type': 'url', 'url': 'https://github.com/team/repo/pull/1'},
            '상태': {'status': {'name': '리뷰 대기 중'}},
            '담당자': {'people': [{'id': CONFIG['notion_user_id']}]},
            '생성자': {'people': []},
        }}
        targets = [{'repo': CONFIG['repo'], 'owner': CONFIG['owner'], 'pr': n, 'thread': THREAD}
                   for n in merged]
        def review_pages(_config):
            if stale_query or page['properties']['상태']['status']['name'] == '리뷰 대기 중':
                yield copy.deepcopy(page)

        notion.pages.side_effect = review_pages
        notion.children.return_value = ([
            {'id': PAGE, 'type': 'heading_3', 'heading_3': {'rich_text': [{'plain_text': '관련 PR'}]}},
            *[{'type': 'bulleted_list_item', 'bulleted_list_item': {'rich_text': [
                {'plain_text': f'PR #{n}', 'href': f'https://github.com/team/repo/pull/{n}'}
            ]}} for n in related],
            {'type': 'heading_3', 'heading_3': {'rich_text': [{'plain_text': '자동화 실행 기록'}]}},
        ] if related else [])

        def request(method, _path, body=None):
            if method == 'PATCH':
                if fail_save:
                    raise RuntimeError('Notion rejected write')
                if verify_save:
                    page['properties'].update(body['properties'])
            return copy.deepcopy(page)

        def gh(path):
            number = int(path.rsplit('/', 1)[1])
            return {'html_url': f'https://github.com/team/repo/pull/{number}',
                    'user': {'login': 'alice'}, 'merged_at': '2026-12-30T04:00:00Z' if merged[number] else None}

        notion.request.side_effect = request
        with patch.object(service, 'state_read', return_value=(None, {'targets': targets})), \
             patch.object(service, 'gh', side_effect=gh), \
             patch.object(service, 'reconcile') as reconcile, \
             patch.object(service, 'ci_summary', return_value={'head': 'abc', 'checks': {}}), \
             patch.object(service.listener, 'queue_feedback') as queue, \
             patch('builtins.print') as printed:
            reconcile.side_effect = lambda *args: {
                'decision': 'unchanged', 'pr': args[3], 'state': 'open'}
            result = service.scan(CONFIG, '/tmp/config', notion, dry_run)
            if rerun:
                result = service.scan(CONFIG, '/tmp/config', notion, dry_run) and result
        queue.assert_not_called()
        return result, page['properties']['상태']['status']['name'], notion, reconcile, printed

    def test_completed_before_returning_to_daily_count_without_chat(self):
        ok, status, notion, reconcile, printed = self.scan_case({1: True})
        self.assertTrue(ok)
        self.assertEqual(status, '완료됨')
        self.assertEqual([c.args[0] for c in notion.request.call_args_list], ['GET', 'PATCH', 'GET'])
        reconcile.assert_not_called()
        self.assertIn('completed_merged_qa', str(printed.call_args_list))

    def test_rerun_does_not_write_again_or_start_chat_even_with_stale_query(self):
        for stale in (False, True):
            with self.subTest(stale_query=stale):
                ok, status, notion, reconcile, printed = self.scan_case(
                    {1: True}, rerun=True, stale_query=stale)
                self.assertTrue(ok)
                self.assertEqual(status, '완료됨')
                self.assertEqual(notion.pages.call_count, 2)
                self.assertEqual([c.args[0] for c in notion.request.call_args_list].count('PATCH'), 1)
                self.assertEqual(str(printed.call_args_list).count('completed_merged_qa'), 1)
                reconcile.assert_not_called()

    def test_all_part_prs_need_to_merge(self):
        ok, status, notion, reconcile, _ = self.scan_case({1: True, 2: False}, related=(1, 2))
        self.assertTrue(ok)
        self.assertEqual(status, '리뷰 대기 중')
        notion.request.assert_not_called()
        self.assertEqual([c.args[3] for c in reconcile.call_args_list], [2])
        ok, status, _, reconcile, _ = self.scan_case({1: True, 2: True}, related=(1, 2))
        self.assertTrue(ok)
        self.assertEqual(status, '완료됨')
        reconcile.assert_not_called()

    def test_missing_registration_for_related_pr_leaves_page_pending(self):
        ok, status, notion, reconcile, _ = self.scan_case({1: True}, related=(1, 2))
        self.assertFalse(ok)
        self.assertEqual(status, '리뷰 대기 중')
        self.assertEqual([c.args[0] for c in notion.request.call_args_list], ['GET'])
        reconcile.assert_not_called()

    def test_write_failure_and_unverified_write_do_not_claim_completion(self):
        for kwargs in ({'fail_save': True}, {'verify_save': False}):
            with self.subTest(kwargs=kwargs):
                ok, status, _, reconcile, printed = self.scan_case({1: True}, **kwargs)
                self.assertFalse(ok)
                self.assertEqual(status, '리뷰 대기 중')
                self.assertNotIn('completed_merged_qa', str(printed.call_args_list))
                reconcile.assert_not_called()

    def test_dry_run_identifies_merge_without_write(self):
        ok, status, notion, reconcile, printed = self.scan_case({1: True}, dry_run=True)
        self.assertTrue(ok)
        self.assertEqual(status, '리뷰 대기 중')
        self.assertEqual([c.args[0] for c in notion.request.call_args_list], ['GET'])
        self.assertIn('would_complete_merged_qa', str(printed.call_args_list))
        reconcile.assert_not_called()


if __name__ == '__main__':
    unittest.main()
