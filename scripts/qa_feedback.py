"""Notion-backed feedback checkpoints. No model calls until new work is queued."""

from contextlib import contextmanager
from datetime import datetime, timezone
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import UUID

SCHEMA = 'rilog-qa-feedback/v1'
MARKER = '<!-- rilog-qa-agent -->'
TERMINAL = {'applied', 'no_change', 'test', 'declined'}


def now():
    return datetime.now(timezone.utc).isoformat()


def config_load(path):
    config = json.loads(Path(path).read_text())
    if not re.fullmatch(r'[\w.-]+/[\w.-]+', config['repo']):
        raise ValueError('Invalid repository')
    UUID(config['notion_user_id'])
    UUID(config['data_source_id'])
    if not re.fullmatch(r'[\w-]+', config['owner']):
        raise ValueError('Invalid GitHub login')
    return config


class Notion:
    def __init__(self, config):
        import tomllib  # Python >= 3.11; credentials never leave this process.
        token = os.environ.get(config.get('notion_token_env', 'NOTION_TOKEN'))
        if not token:
            source = Path(config.get('codex_config', '~/.codex/config.toml')).expanduser()
            server = tomllib.loads(source.read_text())['mcp_servers'][config['notion_mcp_server']]
            token = server.get('env', {}).get('NOTION_TOKEN')
        if not token:
            raise ValueError('Notion credential unavailable; do not treat this as no feedback')
        self.token = token

    def request(self, method, path, body=None):
        if not path.startswith('/') or '..' in path:
            raise ValueError('Invalid Notion path')
        for attempt in range(4):
            request = Request('https://api.notion.com/v1' + path,
                              data=json.dumps(body).encode() if body is not None else None,
                              method=method, headers={
                                  'Authorization': 'Bearer ' + self.token,
                                  'Notion-Version': '2025-09-03',
                                  'Content-Type': 'application/json',
                              })
            try:
                with urlopen(request, timeout=30) as response:
                    return json.load(response)
            except HTTPError as error:
                if error.code != 429 or attempt == 3:
                    raise RuntimeError(f'Notion API failed ({error.code})') from None
                time.sleep(min(float(error.headers.get('Retry-After', 1)), 10))

    def children(self, block):
        UUID(block)
        cursor = None
        while True:
            suffix = '?page_size=100' + ('&start_cursor=' + cursor if cursor else '')
            data = self.request('GET', f'/blocks/{block}/children' + suffix)
            yield from data['results']
            if not data['has_more']:
                break
            cursor = data['next_cursor']

    def pages(self, config):
        # Explicit assignee wins over creator; never pick another person's QA.
        user = config['notion_user_id']
        waiting = {'property': '상태', 'status': {'equals': '리뷰 대기 중'}}
        # Notion permits two levels of compound filters; distribute the status condition.
        filters = {'or': [
            {'and': [waiting, {'property': '담당자', 'people': {'contains': user}}]},
            {'and': [waiting, {'property': '담당자', 'people': {'is_empty': True}},
                     {'property': '생성자', 'people': {'contains': user}}]},
        ]}
        cursor = None
        while True:
            body = {'filter': filters, 'page_size': 100}
            if cursor:
                body['start_cursor'] = cursor
            data = self.request('POST', f'/data_sources/{config["data_source_id"]}/query', body)
            yield from data['results']
            if not data['has_more']:
                break
            cursor = data['next_cursor']


def state_read(notion, page):
    matches = []

    def visit(parent):
        for block in notion.children(parent):
            kind = block['type']
            text = ''.join(r.get('plain_text', r.get('text', {}).get('content', ''))
                           for r in block.get(kind, {}).get('rich_text', []))
            if kind == 'code' and SCHEMA in text:
                value = json.loads(text)
                if value.get('schema') == SCHEMA:
                    matches.append((block['id'], value))
            elif block.get('has_children') and kind in {'toggle', 'heading_2', 'heading_3', 'bulleted_list_item'}:
                visit(block['id'])
    visit(page)
    if len(matches) > 1:
        raise ValueError('Duplicate feedback state blocks; repair before resuming')
    return matches[0] if matches else (None, {'schema': SCHEMA, 'targets': []})


def state_write(notion, page, block, state):
    text = json.dumps(state, ensure_ascii=False, indent=2)
    rich = [{'type': 'text', 'text': {'content': text[i:i + 1800]}}
            for i in range(0, len(text), 1800)]
    code = {'language': 'json', 'rich_text': rich}
    if block:
        notion.request('PATCH', f'/blocks/{block}', {'code': code})
    else:
        data = notion.request('PATCH', f'/blocks/{page}/children', {
            'children': [{'object': 'block', 'type': 'code', 'code': code}]})
        block = data['results'][0]['id']
    return block


@contextmanager
def target_lock(config, number):
    name = f'rilog-qa-state-{config["repo"].replace("/", "-")}-{number}.lock'
    with (Path(tempfile.gettempdir()) / name).open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def gh(path, paginate=False):
    command = ['gh', 'api', path]
    if paginate:
        command += ['--paginate', '--slurp']
    value = json.loads(subprocess.check_output(command, text=True, timeout=60))
    return [item for page in value for item in page] if paginate else value


def feedback_item(kind, data, owner):
    user = data.get('user', {})
    if user.get('type') != 'User':
        return None
    if user.get('login', '').lower() != owner.lower() and data.get('author_association') not in {
        'OWNER', 'MEMBER', 'COLLABORATOR',
    }:
        return None
    if (data.get('body') or '').lstrip().startswith(MARKER):
        return None
    if kind != 'review' and not (data.get('body') or '').strip():
        return None
    if kind == 'review' and data.get('state') == 'PENDING':
        return None
    material = {key: data.get(key) for key in [
        'id', 'body', 'updated_at', 'submitted_at', 'state', 'commit_id', 'in_reply_to_id',
    ]}
    version = hashlib.sha256(json.dumps(material, sort_keys=True).encode()).hexdigest()
    return {'key': f'{kind}:{data["id"]}', 'version': version,
            'updated_at': data.get('updated_at') or data.get('submitted_at'),
            'url': data['html_url']}


def snapshot(config, number):
    prefix = f'repos/{config["repo"]}'
    pull = gh(f'{prefix}/pulls/{number}')
    reviews = gh(f'{prefix}/pulls/{number}/reviews?per_page=100', True)
    submitted = {item['id'] for item in reviews if item.get('state') != 'PENDING'}
    rows = [('comment', row) for row in gh(f'{prefix}/issues/{number}/comments?per_page=100', True)]
    rows += [('review', row) for row in reviews]
    rows += [('review_comment', row)
             for row in gh(f'{prefix}/pulls/{number}/comments?per_page=100', True)
             if row.get('pull_request_review_id') in submitted]
    items = [item for kind, row in rows if (item := feedback_item(kind, row, config['owner']))]
    state = 'merged' if pull.get('merged_at') else pull['state']
    return {'state': state, 'items': items}


def new_items(target, current):
    processed = target.get('processed', {})
    return [item for item in current['items']
            if processed.get(item['key'], {}).get('version') != item['version']
            or processed.get(item['key'], {}).get('result') not in TERMINAL]


def target_validate(config, target):
    if target['repo'] != config['repo'] or target['owner'].lower() != config['owner'].lower():
        raise ValueError('Feedback target does not belong to this personal configuration')
    if type(target['pr']) is not int or target['pr'] <= 0:
        raise ValueError('Invalid PR number')
    UUID(target['thread'])


def reconcile(config, notion, page, number, enqueue, dry_run=False):
    """Reserve before enqueueing; delivery is never treated as completed work."""
    with target_lock(config, number):
        block, state = state_read(notion, page)
        target = next(t for t in state['targets'] if t['pr'] == number and t['repo'] == config['repo'])
        target_validate(config, target)
        current = snapshot(config, number)
        items = new_items(target, current)
        changed_state = target.get('pr_state') != current['state']
        if not items and not changed_state:
            return {'decision': 'unchanged', 'pr': number, 'state': current['state']}
        signature = {'items': sorted((i['key'], i['version']) for i in items), 'state': current['state']}
        fingerprint = hashlib.sha256(json.dumps(signature, sort_keys=True).encode()).hexdigest()
        delivery = target.get('delivery') or {}
        age = time.time() - datetime.fromisoformat(delivery.get('at', '1970-01-01T00:00:00+00:00')).timestamp()
        stale = config.get('delivery_retry_hours', 24) * 3600
        if delivery.get('fingerprint') == fingerprint and (
            delivery.get('status') == 'queued' and age < stale
            or delivery.get('status') == 'reserved' and age < 120
        ):
            return {'decision': 'already_queued', 'pr': number, 'state': current['state']}
        if dry_run:
            return {'decision': 'would_queue', 'pr': number, 'state': current['state'],
                    'items': [i['key'] for i in items]}
        target['delivery'] = {'fingerprint': fingerprint, 'status': 'reserved', 'at': now()}
        state_write(notion, page, block, state)
        try:
            enqueue(target['thread'], f'https://github.com/{config["repo"]}/pull/{number}',
                    page, [i['key'] for i in items] + (['state:' + current['state']] if changed_state else []))
        except Exception:
            target['delivery']['status'] = 'failed'
            state_write(notion, page, block, state)
            raise
        # Read again so an agent updating the block promptly is not overwritten.
        block, state = state_read(notion, page)
        target = next(t for t in state['targets'] if t['pr'] == number and t['repo'] == config['repo'])
        if (target.get('delivery') or {}).get('fingerprint') == fingerprint:
            target['delivery'].update(status='queued', at=now())
            state_write(notion, page, block, state)
        return {'decision': 'queued', 'pr': number, 'state': current['state']}


def register(config, notion, page, number, thread):
    UUID(page)
    UUID(thread)
    with target_lock(config, number):
        block, state = state_read(notion, page)
        target = next((t for t in state['targets'] if t['pr'] == number and t['repo'] == config['repo']), None)
        if target:
            target_validate(config, target)
            if target['thread'] != thread:
                raise ValueError('Existing QA thread differs; do not silently replace it')
            return
        state['targets'].append({'repo': config['repo'], 'pr': number, 'thread': thread,
                                 'owner': config['owner'], 'pr_state': 'open', 'processed': {},
                                 'delivery': None})
        state_write(notion, page, block, state)


def checkpoint(config, notion, page, number, items, result, commit, reason, ack_state=None):
    with target_lock(config, number):
        block, state = state_read(notion, page)
        target = next(t for t in state['targets'] if t['pr'] == number and t['repo'] == config['repo'])
        target_validate(config, target)
        current = snapshot(config, number)
        available = {item['key']: item for item in current['items']}
        if result not in TERMINAL:
            raise ValueError('Use a terminal outcome; pending feedback must remain unprocessed')
        if not reason.strip() or (result == 'applied' and not commit):
            raise ValueError('Completion needs a reason; applied feedback also needs a commit')
        for key, version in items.items():
            if key not in available or available[key]['version'] != version:
                raise ValueError('Feedback changed after reading; review it again before acknowledging')
        if ack_state is not None and ack_state != current['state']:
            raise ValueError('PR state changed after reading')
        for key, version in items.items():
            target.setdefault('processed', {})[key] = {
                'version': version, 'updated_at': available[key]['updated_at'], 'result': result,
                'commit': commit, 'reason': reason, 'completed_at': now(),
            }
        if ack_state is not None:
            target['pr_state'] = ack_state
        if not new_items(target, current) and target.get('pr_state') == current['state']:
            target['delivery'] = None
        state_write(notion, page, block, state)
