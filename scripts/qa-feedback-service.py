#!/usr/bin/env python3
"""Compare QA feedback during daily runs; keep all QA checkpoints in Notion."""

import argparse
import hashlib
import importlib.util
import json
import re
from pathlib import Path
import subprocess
import sys
from uuid import UUID

from qa_feedback import (Notion, checkpoint, config_load, register, reconcile,
                         gh, page_lock, snapshot, state_read, target_validate)

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('qa_listener', ROOT / 'scripts/qa-feedback-listener.py')
listener = importlib.util.module_from_spec(spec)
spec.loader.exec_module(listener)


def fill_missing_pr_link(config, notion, page, targets, dry_run):
    """Only repair an empty URL for a verified single-PR mapping."""
    prop = page['properties'].get('PR', {})
    if prop.get('type') != 'url' or prop.get('url') is not None or len(targets) != 1:
        return
    number = targets[0]['pr']
    prefix = f'https://github.com/{config["repo"]}/pull/'
    url = prefix + str(number)
    pull = gh(f'repos/{config["repo"]}/pulls/{number}')
    if pull.get('html_url') != url or pull.get('user', {}).get('login', '').lower() != config['owner'].lower():
        raise ValueError('PR does not match the registered author and repository')
    if not dry_run:
        path = f'/pages/{page["id"]}'
        latest = notion.request('GET', path)['properties'].get('PR', {})
        if latest.get('type') != 'url' or latest.get('url') is not None:
            return
        notion.request('PATCH', path, {'properties': {'PR': {'url': url}}})
        if notion.request('GET', path)['properties']['PR'].get('url') != url:
            raise ValueError('PR link could not be verified after writing')
    print(json.dumps({'decision': 'would_fill_pr_link' if dry_run else 'filled_pr_link', 'pr': number}), flush=True)


def ci_summary(config, number):
    """Read the check rollup for the current head; never start a model for it."""
    raw = subprocess.check_output([
        'gh', 'pr', 'view', str(number), '--repo', config['repo'],
        '--json', 'headRefOid,statusCheckRollup',
    ], text=True, timeout=60)
    info = json.loads(raw)
    counts = {}
    for check in info['statusCheckRollup'] or []:
        state = check.get('conclusion') or check.get('state') or check.get('status') or 'UNKNOWN'
        counts[state] = counts.get(state, 0) + 1
    return {'head': info['headRefOid'], 'checks': counts}


WAITING = '리뷰 대기 중'
COMPLETE = '완료됨'


def is_owned_review_page(config, page):
    props = page['properties']
    user = UUID(config['notion_user_id'])
    assignees = props['담당자']['people']
    owners = assignees or props['생성자']['people']
    return (props['상태']['status']['name'] == WAITING
            and any(UUID(person['id']) == user for person in owners))


def linked_prs(config, notion, page):
    """Require agreement between the Notion page links and the registered targets."""
    pattern = re.compile(r'https://github\.com/' + re.escape(config['repo']) + r'/pull/([1-9]\d*)(?=$|[\s)>?#])')
    prop = page['properties']['PR']
    url = prop.get('url')
    primary = pattern.fullmatch(url) if prop['type'] == 'url' and url else None
    if not primary:
        raise ValueError('Missing or invalid representative PR')

    def fragments(block):
        value = block[block['type']]
        for rich in value.get('rich_text', []):
            raw = rich.get('text', {})
            yield rich.get('plain_text') or raw.get('content', '')
            yield rich.get('href') or (raw.get('link') or {}).get('url', '')
        yield value.get('url', '')

    def collect(block):
        numbers = {int(match) for part in fragments(block) for match in pattern.findall(part)}
        if block.get('has_children'):
            for child in notion.children(block['id']):
                numbers.update(collect(child))
        return numbers

    related = set()
    in_section = False
    found = False
    for block in notion.children(page['id']):
        kind = block['type']
        title = ''.join(part for part in fragments(block)).strip()
        if title.rstrip(':') == '관련 PR':
            if found:
                raise ValueError('Duplicate related PR section')
            found = in_section = True
            related.update(collect(block))
        elif kind.startswith('heading_') or title == '자동화 실행 기록' or kind == 'code':
            in_section = False
        elif in_section:
            related.update(collect(block))
    number = int(primary[1])
    if found and number not in related:
        raise ValueError('Related PR section does not include the representative PR')
    return related if found else {number}


def sync_merged_prs(config, notion, page, targets, dry_run=False):
    """Apply merged lifecycle state before counting, without scheduling Codex."""
    numbers = {target['pr'] for target in targets}
    merged = set()
    for number in sorted(numbers):
        pull = gh(f'repos/{config["repo"]}/pulls/{number}')
        if (pull.get('html_url') != f'https://github.com/{config["repo"]}/pull/{number}'
                or pull.get('user', {}).get('login', '').lower() != config['owner'].lower()):
            raise ValueError('PR no longer matches repository and author')
        if pull.get('merged_at'):
            merged.add(number)
    if not numbers or merged != numbers:
        return merged, None

    page_id = page['id']
    path = f'/pages/{page_id}'
    with page_lock(page_id):
        latest = notion.request('GET', path)
        if not is_owned_review_page(config, latest):
            return merged, None
        _, state = state_read(notion, page_id)
        for target in state['targets']:
            target_validate(config, target)
        if {target['pr'] for target in state['targets']} != numbers or linked_prs(config, notion, latest) != numbers:
            raise ValueError('Notion PR links and registered targets differ')
        if dry_run:
            return merged, 'would_complete_merged_qa'
        notion.request('PATCH', path, {'properties': {'상태': {'status': {'name': COMPLETE}}}})
        if notion.request('GET', path)['properties']['상태']['status']['name'] != COMPLETE:
            raise ValueError('QA completion could not be verified after writing')
    return merged, 'completed_merged_qa'


def scan(config, config_path, notion, dry_run=False):
    failed = False
    enqueue = lambda thread, pr, page, ids: listener.queue_feedback(
        thread, pr, page, ids, config_path=str(config_path))
    # Finish pagination before changing statuses used by the query filter.
    for page in list(notion.pages(config)):
        try:
            _, state = state_read(notion, page['id'])
            targets = state['targets']
            if not targets:
                print(f'Unregistered feedback state: {page["id"]}', flush=True)
                failed = True
                continue
            eligible = [t for t in targets if t.get('owner', '').lower() == config['owner'].lower()]
            for target in eligible:
                target_validate(config, target)
            merged = set()
            if len(eligible) == len(targets):
                fill_missing_pr_link(config, notion, page, eligible, dry_run)
                merged, decision = sync_merged_prs(config, notion, page, eligible, dry_run)
                if decision:
                    print(json.dumps({'decision': decision, 'page': page['id'], 'prs': sorted(merged)}), flush=True)
            for target in eligible:
                number = target['pr']
                if number in merged:
                    continue
                result = reconcile(config, notion, page['id'], number, enqueue, dry_run)
                try:
                    result['ci'] = ci_summary(config, number)
                except (subprocess.SubprocessError, ValueError, KeyError, OSError):
                    result['ci'] = {'error': 'unavailable'}
                    failed = True
                print(json.dumps(result, ensure_ascii=False), flush=True)
        except Exception as error:
            failed = True
            # Do not leak credentials or GitHub/Notion bodies in a background log.
            print(f'QA scan failed: {page["id"]} ({type(error).__name__}); will retry.', flush=True)
    return not failed


def setup(args):
    if sys.platform != 'darwin' or sys.version_info < (3, 11):
        raise ValueError('Requires macOS and Python >= 3.11')
    suffix = hashlib.sha256((args.repo + ':' + args.owner.lower()).encode()).hexdigest()[:12]
    directory = Path.home() / 'Library/Application Support/Rilog QA' / suffix
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    config_path = directory / 'config.json'
    desired = {'repo': args.repo, 'owner': args.owner, 'notion_user_id': args.notion_user_id,
               'data_source_id': args.data_source_id, 'notion_mcp_server': args.notion_mcp_server,
               'app_executable': args.app_executable, 'log_dir': str(directory),
               'delivery_retry_hours': 24}
    if config_path.exists() and json.loads(config_path.read_text()) != desired:
        raise ValueError('Existing personal settings differ; review the existing config before replacing')
    config_path.write_text(json.dumps(desired, ensure_ascii=False, indent=2) + '\n')
    config_path.chmod(0o600)
    config = config_load(config_path)
    # Verify access during registration; do not install an app-start or background job.
    notion = Notion(config)
    list(notion.pages(config))
    login = json.loads(subprocess.check_output(['gh', 'api', 'user'], text=True, timeout=30))['login']
    if login.lower() != config['owner'].lower():
        raise ValueError('gh authenticated login differs from the configured owner')
    for target in args.target:
        page, number, thread = target.split(':', 2)
        register(config, notion, page, int(number), thread)
    print(json.dumps({'config': str(config_path)}, ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    setup_parser = commands.add_parser('setup')
    for name in ['repo', 'owner', 'notion-user-id', 'data-source-id', 'notion-mcp-server', 'app-executable']:
        setup_parser.add_argument('--' + name, required=True)
    setup_parser.add_argument('--target', action='append', default=[], metavar='PAGE:PR:THREAD',
                       help='Migrate a verified existing QA mapping without marking feedback completed')
    for name in ['scan', 'register', 'inspect', 'checkpoint']:
        sub = commands.add_parser(name)
        sub.add_argument('--config', required=True, type=Path)
        if name in {'register', 'inspect', 'checkpoint'}:
            sub.add_argument('--page', required=True)
            sub.add_argument('--pr', required=True, type=int)
        if name == 'register':
            sub.add_argument('--thread', required=True)
        if name == 'scan':
            sub.add_argument('--dry-run', action='store_true')
        if name == 'checkpoint':
            sub.add_argument('--item', action='append', default=[], metavar='KEY=VERSION')
            sub.add_argument('--result', required=True, choices=['applied', 'no_change', 'test', 'declined'])
            sub.add_argument('--commit')
            sub.add_argument('--reason', required=True)
            sub.add_argument('--ack-state', choices=['open', 'closed', 'merged'])
    args = parser.parse_args()
    if args.command == 'setup':
        setup(args)
        return
    config = config_load(args.config)
    notion = Notion(config)
    if args.command == 'scan':
        if not scan(config, args.config, notion, dry_run=args.dry_run):
            raise RuntimeError('Some QA checks failed; see the log; not equivalent to no feedback')
    elif args.command == 'register':
        register(config, notion, args.page, args.pr, args.thread)
    elif args.command == 'inspect':
        print(json.dumps(snapshot(config, args.pr), ensure_ascii=False, indent=2))
    elif args.command == 'checkpoint':
        checkpoint(config, notion, args.page, args.pr,
                   dict(item.split('=', 1) for item in args.item), args.result,
                   args.commit, args.reason, args.ack_state)


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print(f'{type(error).__name__}: QA feedback command failed; no completion assumed.', file=sys.stderr)
        sys.exit(1)
