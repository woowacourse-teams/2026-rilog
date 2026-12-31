// @vitest-environment jsdom
import { BlockNoteEditor } from '@blocknote/core';
import { TextSelection } from 'prosemirror-state';
import { afterEach, expect, it } from 'vitest';

import type { PostWriteBlockNoteEditor } from './post-write-schema';

import { POST_WRITE_SCHEMA } from './post-write-schema';
import { selectCodeBlock } from './select-code-block';

let editor: PostWriteBlockNoteEditor;
const host = document.createElement('div');
const code = 'const value = 1;\nconsole.log(value);';

function setup(content = code) {
	document.body.append(host);
	editor = BlockNoteEditor.create({
		schema: POST_WRITE_SCHEMA,
		extensions: [selectCodeBlock()],
		initialContent: [
			{ id: 'before', type: 'paragraph', content: 'before' },
			{ id: 'code', type: 'codeBlock', content },
			{ id: 'after', type: 'paragraph', content: 'after' },
		],
	});
	editor.mount(host);
	editor.setTextCursorPosition('code', 'start');
}

function pressSelectAll() {
	return editor.domElement?.dispatchEvent(
		new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true, cancelable: true }),
	);
}

afterEach(() => {
	editor.unmount();
	host.remove();
});

it('코드 블록에서 전체 선택하면 해당 코드만 선택하고 문서를 유지한다', () => {
	setup();
	const before = editor.document;
	pressSelectAll();
	const { selection, doc } = editor.prosemirrorState;
	expect(doc.textBetween(selection.from, selection.to, '\n')).toBe(code);
	expect(selection.$from.sameParent(selection.$to)).toBe(true);
	expect(editor.document).toEqual(before);
});

for (const [anchor, head] of [
	[4, 10],
	[10, 4],
	[0, code.length],
]) {
	it(`코드 내부 선택(${anchor}, ${head})에서 전체 선택을 반복해도 코드 범위를 유지한다`, () => {
		setup();
		editor.transact((tr) => {
			const start = tr.selection.$from.start();
			tr.setSelection(TextSelection.create(tr.doc, start + anchor, start + head));
		});
		pressSelectAll();
		pressSelectAll();
		const { selection, doc } = editor.prosemirrorState;
		expect(doc.textBetween(selection.from, selection.to, '\n')).toBe(code);
		expect(selection.$from.sameParent(selection.$to)).toBe(true);
	});
}

it('빈 코드에서 전체 선택 후 입력하면 앞뒤 문단을 유지한다', () => {
	setup('');
	const before = editor.document;
	pressSelectAll();
	editor.transact((tr) => tr.insertText('new code'));
	expect(editor.document).toEqual([
		before[0],
		{ ...before[1], content: [{ type: 'text', text: 'new code', styles: {} }] },
		before[2],
	]);
});

// jsdom does not perform the browser's native select-all default action.
it('일반 문단의 전체 선택은 브라우저 기본 동작에 맡긴다', () => {
	setup();
	editor.setTextCursorPosition('before', 'start');
	expect(pressSelectAll()).toBe(true);
});

it('여러 블록을 걸친 전체 선택은 브라우저 기본 동작에 맡긴다', () => {
	setup();
	editor.setSelection('code', 'after');
	expect(pressSelectAll()).toBe(true);
});

it('코드 전체 선택 후 텍스트를 입력하면 문서에 반영하고 실행 취소로 복원한다', () => {
	setup();
	const before = editor.document;
	pressSelectAll();
	const allowed = editor.domElement?.dispatchEvent(
		new InputEvent('beforeinput', {
			inputType: 'insertText',
			data: 'replacement',
			bubbles: true,
			cancelable: true,
		}),
	);
	expect(allowed).toBe(false);
	expect(editor.document).toEqual([
		before[0],
		{ ...before[1], content: [{ type: 'text', text: 'replacement', styles: {} }] },
		before[2],
	]);
	editor.undo();
	expect(editor.document).toEqual(before);
});

it.each([{ isComposing: true }, { cancelable: false }])(
	'조합 중이거나 취소할 수 없는 코드 입력은 가로채지 않는다 (%j)',
	(options) => {
		setup();
		pressSelectAll();
		const before = editor.document;
		const event = new InputEvent('beforeinput', {
			inputType: 'insertText',
			data: '가',
			bubbles: true,
			cancelable: true,
			...options,
		});
		editor.domElement?.dispatchEvent(event);
		expect(event.defaultPrevented).toBe(false);
		expect(editor.document).toEqual(before);
	},
);

it('코드가 전체 선택된 상태에서 언어 검색 입력은 본문을 바꾸지 않는다', () => {
	setup();
	pressSelectAll();
	const before = editor.document;
	const input = document.createElement('input');
	editor.domElement?.append(input);
	const event = new InputEvent('beforeinput', {
		inputType: 'insertText',
		data: 'java',
		bubbles: true,
		cancelable: true,
	});
	input.dispatchEvent(event);
	expect(event.defaultPrevented).toBe(false);
	expect(editor.document).toEqual(before);
});
