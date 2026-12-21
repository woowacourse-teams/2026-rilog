// @vitest-environment jsdom
import { BlockNoteEditor } from '@blocknote/core';
import { afterEach, expect, it } from 'vitest';

import type { PostWriteBlockNoteEditor } from './post-write-schema';

import { keepImageRowSingleImage } from './keep-image-row-single-image';
import { POST_WRITE_SCHEMA } from './post-write-schema';
import { preserveEditorDelete } from './preserve-editor-delete';

type InitialContent = NonNullable<NonNullable<Parameters<typeof BlockNoteEditor.create>[0]>['initialContent']>;
type InitialBlock = InitialContent[number];

let editor: PostWriteBlockNoteEditor;
let cleanupImageRow: () => void;
const host = document.createElement('div');

function setup(initialContent: InitialContent, open = true) {
	document.body.append(host);
	localStorage.setItem('toggle-toggle', String(open));
	editor = BlockNoteEditor.create({
		schema: POST_WRITE_SCHEMA,
		extensions: [preserveEditorDelete()],
		initialContent,
	});
	editor.mount(host);
	cleanupImageRow = keepImageRowSingleImage(editor);
}

function press(key: string) {
	editor.domElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

const child = { id: 'child', type: 'paragraph', content: 'child' } as const;
const image = { id: 'image', type: 'image', props: { url: 'https://example.com/image.png' } } as const;
const imageRow = {
	id: 'row',
	type: 'columnList' as const,
	children: [
		{ id: 'left', type: 'column' as const, props: { width: 1 }, children: [image] },
		{ id: 'right', type: 'column' as const, props: { width: 1 }, children: [{ ...image, id: 'image-right' }] },
	],
};

afterEach(() => {
	cleanupImageRow();
	editor.unmount();
	host.remove();
	localStorage.clear();
});

it.each([
	['열린 토글과 단독 이미지', 'toggleListItem', image, []],
	['열린 토글과 이미지 행', 'toggleListItem', imageRow, [{ ...child, id: 'second', content: 'second' }]],
	['열린 토글과 일반 문단', 'toggleListItem', { id: 'after', type: 'paragraph', content: 'after' }, []],
	['들여쓴 하위가 있는 문단과 단독 이미지', 'paragraph', image, []],
] as const)('%s 사이에서 Delete를 누르면 제목에 첫 하위를 병합한다', (_label, type, nextBlock, remaining) => {
	setup([{ id: 'toggle', type, content: 'title', children: [child, ...remaining] }, nextBlock]);
	const before = editor.document;
	editor.setTextCursorPosition('toggle', 'end');

	press('Delete');

	expect(editor.document).toEqual([
		{
			...before[0],
			content: [{ type: 'text', text: 'titlechild', styles: {} }],
			children: before[0].children.slice(1),
		},
		before[1],
	]);
	expect(editor.getBlock('child')).toBeUndefined();
	expect(editor.getTextCursorPosition().block.id).toBe('toggle');
	expect(editor.prosemirrorState.selection.$from.parentOffset).toBe(5);

	editor.undo();
	expect(editor.document).toEqual(before);
});

it('열린 토글 다음 문단에서 Backspace를 누르면 보이는 마지막 자손에 붙인다', () => {
	setup([
		{
			id: 'toggle',
			type: 'toggleListItem',
			content: 'title',
			children: [{ ...child, children: [{ ...child, id: 'last', content: 'last' }] }],
		},
		{ id: 'after', type: 'paragraph', content: 'after' },
	]);
	editor.setTextCursorPosition('after', 'start');

	press('Backspace');

	expect(editor.getTextCursorPosition().block.id).toBe('last');
	expect(editor.getBlock('last')?.content).toEqual([{ type: 'text', text: 'lastafter', styles: {} }]);
});

const closedToggle = {
	id: 'toggle',
	type: 'toggleListItem',
	content: 'title',
	children: [child],
} satisfies InitialBlock;
const after = { id: 'after', type: 'paragraph', content: 'after' } as const;

it('닫힌 토글 뒤 빈 토글에서 Backspace로 문단 변환과 제거를 각각 되돌릴 수 있다', () => {
	setup([closedToggle, { id: 'empty', type: 'toggleListItem' }], false);
	const before = editor.document;
	editor.setTextCursorPosition('empty', 'start');

	press('Backspace');
	const converted = editor.document;
	expect(converted).toMatchObject([before[0], { id: 'empty', type: 'paragraph', content: [], children: [] }]);
	expect(editor.getTextCursorPosition().block.id).toBe('empty');
	expect(editor.prosemirrorState.selection.$from.parentOffset).toBe(0);

	press('Backspace');
	expect(editor.document).toEqual([before[0]]);
	expect(editor.getTextCursorPosition().block.id).toBe('toggle');
	expect(editor.prosemirrorState.selection.$from.parentOffset).toBe(5);
	editor.undo();
	expect(editor.document).toEqual(converted);
	editor.undo();
	expect(editor.document).toEqual(before);
});

it.each([
	['D1 문단', closedToggle, after, 'titleafter'],
	['D2 빈 문단', closedToggle, { ...after, content: '' }, 'title'],
	['D3 다른 토글', closedToggle, { ...after, type: 'toggleListItem' }, 'titleafter'],
	['하위가 있는 다음 문단', closedToggle, { ...after, children: [{ ...child, id: 'promoted' }] }, 'titleafter'],
	[
		'접을 수 있는 제목',
		{ ...closedToggle, type: 'heading', props: { isToggleable: true, level: 2 } },
		after,
		'titleafter',
	],
] satisfies [string, InitialBlock, InitialBlock, string][])(
	'닫힌 제목 끝 Delete는 %s을 합치고 하위와 커서를 보존한다',
	(_label, target, next, merged) => {
		setup([target, next], false);
		const before = editor.document;
		editor.setTextCursorPosition('toggle', 'end');

		press('Delete');

		expect(editor.document).toEqual([
			{ ...before[0], content: [{ type: 'text', text: merged, styles: {} }] },
			...before[1].children,
		]);
		expect(editor.getTextCursorPosition().block.id).toBe('toggle');
		expect(editor.prosemirrorState.selection.$from.parentOffset).toBe(5);
		editor.undo();
		expect(editor.document).toEqual(before);
	},
);

it.each([image, imageRow])('D4 닫힌 제목 끝 Delete는 $id의 이미지를 선택한다', (next) => {
	setup([closedToggle, next], false);
	const before = editor.document;
	editor.setTextCursorPosition('toggle', 'end');

	press('Delete');

	expect(editor.document).toEqual(before);
	expect(editor.getTextCursorPosition().block.id).toBe('image');
	expect(editor.prosemirrorState.selection).toHaveProperty('node.type.name', 'image');
});

it.each([
	['D5 다음 블록 없음', []],
	['코드 블록', [{ id: 'code', type: 'codeBlock', content: 'code' }]],
	[
		'표',
		[
			{
				id: 'table',
				type: 'table',
				content: { type: 'tableContent', rows: [{ cells: [['셀']] }], columnWidths: [200] },
			},
		],
	],
] satisfies [string, InitialContent][])(
	'닫힌 제목 끝 Delete는 %s 경계에서 문서와 커서를 유지한다',
	(_label, following) => {
		setup([closedToggle, ...following], false);
		const before = editor.document;
		editor.setTextCursorPosition('toggle', 'end');

		press('Delete');

		expect(editor.document).toEqual(before);
		expect(editor.getTextCursorPosition().block.id).toBe('toggle');
		expect(editor.prosemirrorState.selection.$from.parentOffset).toBe(5);
	},
);

it('닫힌 중첩 제목 끝 Delete는 다음 형제가 없으면 상위의 다음 보이는 블록을 합친다', () => {
	setup([{ id: 'parent', type: 'paragraph', children: [closedToggle] }, after], false);
	const before = editor.document;
	editor.setTextCursorPosition('toggle', 'end');

	press('Delete');

	expect(editor.document).toEqual([
		{
			...before[0],
			children: [{ ...before[0].children[0], content: [{ type: 'text', text: 'titleafter', styles: {} }] }],
		},
	]);
	expect(editor.getTextCursorPosition().block.id).toBe('toggle');
	expect(editor.prosemirrorState.selection.$from.parentOffset).toBe(5);
	editor.undo();
	expect(editor.document).toEqual(before);
});

const emptyChild = { ...child, content: '' };

it.each([
	['Backspace', closedToggle, []],
	['Delete', closedToggle, [after]],
	['Backspace', { ...closedToggle, type: 'heading', props: { isToggleable: true, level: 1 } }, [after]],
	['Delete', { ...closedToggle, type: 'heading', props: { isToggleable: true, level: 1 } }, []],
] satisfies [string, InitialBlock, InitialContent][])(
	'열린 토글의 유일한 빈 하위에서 %s를 누르면 그룹이 사라지고 제목에 커서가 간다',
	(key, target, following) => {
		setup([{ ...target, children: [emptyChild] }, ...following]);
		const before = editor.document;
		editor.setTextCursorPosition('child', 'start');

		press(key);

		expect(editor.document).toEqual([{ ...before[0], children: [] }, ...before.slice(1)]);
		expect(editor.getTextCursorPosition().block.id).toBe('toggle');
		expect(editor.prosemirrorState.selection.$from.parentOffset).toBe(5);
		editor.undo();
		expect(editor.document).toEqual(before);
	},
);

it.each([
	[
		'Backspace',
		[
			{ ...child, content: '' },
			{ ...after, id: 'second' },
		],
		'second',
	],
	['Delete', [{ ...child, content: '', children: [{ ...after, id: 'grandchild' }] }], 'child'],
] satisfies [string, InitialContent, string][])(
	'열린 토글의 여러 하위나 자손이 있는 빈 문단에서 %s를 눌러도 토글 전체 하위를 제거하지 않는다',
	(key, children, remainingId) => {
		setup([{ ...closedToggle, children }]);
		editor.setTextCursorPosition('child', 'start');

		press(key);

		expect(editor.getBlock(remainingId)).toBeDefined();
	},
);

it.each(['Delete', 'Backspace'])('선택한 이미지를 %s로 지워도 들여쓴 문단은 남는다', (key) => {
	setup([{ id: 'before', type: 'paragraph', content: 'before' }, image, child]);
	editor.setTextCursorPosition('child', 'start');
	press('Tab');
	expect(editor.getTextCursorPosition().parentBlock?.id).toBe('image');
	const before = editor.document;
	editor.setTextCursorPosition('before', 'end');
	press('Delete');
	expect(editor.prosemirrorState.selection).toHaveProperty('node.type.name', 'image');

	press(key);

	expect(editor.getBlock('image')).toBeUndefined();
	expect(editor.getBlock('child')).toEqual(before[1].children[0]);
	editor.undo();
	expect(editor.document).toEqual(before);
});

it.each(['Delete', 'Backspace'])('열린 토글의 유일한 이미지를 %s로 삭제하면 커서가 제목 끝에 남는다', (key) => {
	setup([{ ...closedToggle, children: [image] }, after]);
	const before = editor.document;
	editor.setTextCursorPosition('after', 'start');
	press('Backspace');
	expect(editor.prosemirrorState.selection).toHaveProperty('node.type.name', 'image');

	press(key);

	expect(editor.document).toEqual([{ ...before[0], children: [] }, before[1]]);
	expect(editor.getTextCursorPosition().block.id).toBe('toggle');
	expect(editor.prosemirrorState.selection.$from.parentOffset).toBe(5);
	editor.undo();
	expect(editor.document).toEqual(before);
});
