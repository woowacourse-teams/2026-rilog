// @vitest-environment jsdom
import { BlockNoteEditor } from '@blocknote/core';
import { afterEach, expect, it } from 'vitest';

import type { PostWriteBlockNoteEditor } from './post-write-schema';

import { keepImageRowSingleImage } from './keep-image-row-single-image';
import { POST_WRITE_SCHEMA } from './post-write-schema';
import { preserveEditorDelete } from './preserve-editor-delete';

type InitialContent = NonNullable<Parameters<typeof BlockNoteEditor.create>[0]>['initialContent'];

let editor: PostWriteBlockNoteEditor;
let cleanupImageRow: () => void;
const host = document.createElement('div');

function setup(initialContent: InitialContent) {
	document.body.append(host);
	localStorage.setItem('toggle-toggle', 'true');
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
