import importlib.util
from pathlib import Path
import subprocess
import unittest
from unittest.mock import patch


spec = importlib.util.spec_from_file_location('listener', Path(__file__).with_name('qa-feedback-listener.py'))
listener = importlib.util.module_from_spec(spec)
spec.loader.exec_module(listener)


class RoutingTests(unittest.TestCase):
    def event(self, url=None):
        return {
            'id': 'example-event', 'subject': 'pulls/965',
            'type': 'com.github.pull_request.comment.created.v1',
            'data': {'api_url': url or 'https://api.github.com/repositories/1321030326/issues/comments/123'},
        }

    def accept(self, event):
        return listener.accepted_event(event, 'woowacourse-teams/2026-rilog', 965, 'gustn99', 1321030326)

    def test_unrelated_or_spoofed_resource_never_fetches(self):
        with patch.object(listener, 'run_json') as fetch:
            for url in ['https://example.com/issues/comments/123',
                        'https://api.github.com/repos/other/repo/issues/comments/123',
                        'https://api.github.com/repositories/1321030326/issues/comments/123?token=x']:
                self.assertIsNone(self.accept(self.event(url)))
            event = self.event()
            event['subject'] = 'pulls/966'
            self.assertIsNone(self.accept(event))
            fetch.assert_not_called()

    def test_own_account_human_feedback_is_not_discarded(self):
        data = {'id': 123, 'updated_at': 'v1', 'body': 'Please fix the spacing.',
                'user': {'type': 'User', 'login': 'gustn99'}, 'author_association': 'NONE'}
        with patch.object(listener, 'run_json', return_value=data):
            self.assertIsNotNone(self.accept(self.event()))
            data['body'] = listener.AGENT_MARKER + '\nCompleted.'
            self.assertIsNone(self.accept(self.event()))

    def test_team_feedback_allowed_but_bots_and_outsiders_not_allowed(self):
        data = {'id': 123, 'body': 'Review feedback', 'user': {'type': 'User', 'login': 'teammate'},
                'author_association': 'MEMBER'}
        with patch.object(listener, 'run_json', return_value=data):
            self.assertIsNotNone(self.accept(self.event()))
            data['user']['type'] = 'Bot'
            self.assertIsNone(self.accept(self.event()))
            data['user']['type'] = 'User'
            data['author_association'] = 'NONE'
            self.assertIsNone(self.accept(self.event()))

    def test_comment_edits_have_distinct_deduplication_keys(self):
        data = {'id': 123, 'body': 'Feedback', 'updated_at': 'v1',
                'user': {'type': 'User', 'login': 'gustn99'}}
        with patch.object(listener, 'run_json', return_value=data):
            first = self.accept(self.event())
            self.assertEqual(first, self.accept(self.event()))
            data['updated_at'] = 'v2'
            self.assertNotEqual(first, self.accept(self.event()))

    def test_closed_pr_has_terminal_state(self):
        event = self.event('https://api.github.com/repositories/1321030326/pulls/965')
        event['type'] = 'com.github.pull_request.state.changed.v1'
        with patch.object(listener, 'run_json', return_value={'state': 'closed', 'merged_at': 'now'}):
            key = self.accept(event)
            self.assertEqual(key[:2], ('state', 'closed'))

    def test_queue_uses_exact_existing_thread_and_propagates_failure(self):
        with patch.object(listener.subprocess, 'run') as run:
            listener.queue_feedback('existing-uuid', 'https://github.com/o/r/pull/1', 'qa-page', ['event-id'])
            argv = run.call_args[0][0]
            self.assertEqual(argv[:5], ['codex', 'queue', '--thread', 'existing-uuid', '--message'])
            self.assertNotIn('--resume', argv)
            self.assertIn('git hash-object', argv[5])
            self.assertIn('같고 이 대화 맥락에 지침이 남아 있으면 다시 읽지', argv[5])
            self.assertIn('맥락 유실', argv[5])
            run.side_effect = subprocess.CalledProcessError(1, 'codex')
            with self.assertRaises(subprocess.CalledProcessError):
                listener.queue_feedback('existing-uuid', 'pr-url', 'qa-page', ['event-id'])


if __name__ == '__main__':
    unittest.main()
