// @vitest-environment jsdom
import { BlockNoteEditor } from '@blocknote/core';
import { afterEach, expect, it } from 'vitest';

import type { PostWriteBlockNoteEditor } from './post-write-schema';

import { POST_WRITE_SCHEMA } from './post-write-schema';
import { preserveEditorEnter } from './preserve-editor-enter';

type InitialContent = NonNullable<Parameters<typeof BlockNoteEditor.create>[0]>['initialContent'];

let editor: PostWriteBlockNoteEditor;
const host = document.createElement('div');

function setup(initialContent: InitialContent) {
	document.body.append(host);
	editor = BlockNoteEditor.create({
		schema: POST_WRITE_SCHEMA,
		extensions: [preserveEditorEnter()],
		initialContent,
	});
	editor.mount(host);
}

function press(key: string) {
	editor.domElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

function selectTitle(id: string) {
	editor.setTextCursorPosition(id, 'start');
	editor.transact((tr) => {
		const { selection } = tr;
		const textSelection = selection.constructor as typeof selection.constructor & {
			create: (doc: typeof tr.doc, from: number, to: number) => typeof selection;
		};
		tr.setSelection(textSelection.create(tr.doc, selection.from, selection.from + 4));
	});
}

const child = { id: 'child', type: 'paragraph', content: 'child' } as const;

afterEach(() => {
	editor.unmount();
	host.remove();
	localStorage.clear();
});

it('시작 번호를 지정한 부모 목록을 분할하면 원래 항목에만 시작 번호가 남는다', () => {
	setup([
		{
			id: 'list',
			type: 'numberedListItem',
			props: { start: 7 },
			content: 'item',
			children: [{ id: 'child', type: 'numberedListItem', content: 'child' }],
		},
	]);
	editor.setTextCursorPosition('list', 'end');

	press('Enter');

	expect(editor.document).toHaveLength(2);
	expect(editor.document[0].props).toHaveProperty('start', 7);
	expect(editor.document[1].type).toBe('numberedListItem');
	expect(editor.document[1].props).not.toHaveProperty('start', 7);
	expect(editor.document[1].children.map(({ id }) => id)).toEqual(['child']);
});

it.each(['toggleListItem', 'bulletListItem'] as const)(
	'전체 제목을 선택한 %s에서 Enter를 눌러도 블록 유형이 유지된다',
	(type) => {
		setup([{ id: 'title', type, content: 'item', children: [child] }]);
		selectTitle('title');

		press('Enter');

		expect(editor.getBlock('title')?.type).toBe(type);
		expect(editor.getBlock('child')).toBeDefined();
	},
);

it.each(['paragraph', 'bulletListItem', 'numberedListItem', 'checkListItem'] as const)(
	'전체 선택 후 Enter에서 %s 유형은 유지하고 자식은 형제로 옮긴다',
	(type) => {
		setup([{ id: 'title', type, content: 'item', children: [child] }]);
		selectTitle('title');

		press('Enter');

		expect(editor.getBlock('title')).toMatchObject({ type, content: [], children: [] });
		expect(editor.document[1]).toMatchObject({ type, content: [], children: [{ id: 'child' }] });
		expect(editor.getTextCursorPosition().block.id).toBe(editor.document[1].id);
	},
);

it('범위에 완전히 포함된 닫힌 토글은 삭제하고 제목에 걸친 토글의 하위 블록은 보존한다', () => {
	setup([
		{ id: 'before', type: 'paragraph', content: 'before' },
		{ id: 'whole', type: 'toggleListItem', content: 'whole', children: [child] },
		{ id: 'edge', type: 'toggleListItem', content: 'edge', children: [{ ...child, id: 'hidden' }] },
	]);
	editor.setSelection('before', 'edge');

	press('Delete');

	expect(editor.getBlock('whole')).toBeUndefined();
	expect(editor.getBlock('edge')?.children.map(({ id }) => id)).toEqual(['hidden']);
});

it('보이는 자식이 모두 삭제된 부모에는 빈 자식을 추가하지 않는다', () => {
	setup([
		{ id: 'before', type: 'paragraph', content: 'before', children: [child] },
		{ id: 'edge', type: 'toggleListItem', content: 'edge', children: [{ ...child, id: 'hidden' }] },
	]);
	editor.setSelection('before', 'edge');

	press('Delete');

	expect(editor.getBlock('before')?.children).toEqual([]);
	expect(editor.getBlock('edge')?.children.map(({ id }) => id)).toEqual(['hidden']);
});
