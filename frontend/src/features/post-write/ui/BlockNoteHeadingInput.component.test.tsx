import { BlockNoteEditor } from '@blocknote/core';
import { fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type { PostWriteBlockNoteEditor } from '../lib/post-write-schema';

import { limitEditorHeadingTransactions } from '../lib/limit-editor-heading-transactions';
import { POST_WRITE_SCHEMA } from '../lib/post-write-schema';
import { updateMediaUrlWithoutHistory } from '../lib/update-media-url-without-history';

const BASE_BLOCK = { id: 'body', type: 'paragraph', content: '' } as const;
const HTML = '<h5>첫째</h5><h6>둘째</h6>';
const MARKDOWN = '##### 첫째\n\n###### 둘째';
const HEADINGS = [
	{ id: 'first-heading', type: 'heading', props: { level: 5 }, content: '첫째' },
	{ id: 'second-heading', type: 'heading', props: { level: 6 }, content: '둘째' },
] as const;

const getHeadingLevels = (blocks: PostWriteBlockNoteEditor['document']): number[] =>
	blocks.flatMap((block) => [
		...(block.type === 'heading' ? [block.props.level] : []),
		...getHeadingLevels(block.children),
	]);

interface HeadingInputCase {
	name: string;
	input: (editor: PostWriteBlockNoteEditor) => void;
}

const headingInputs: HeadingInputCase[] = [
	{ name: 'HTML 붙여넣기', input: (editor) => editor.pasteHTML(HTML) },
	{ name: 'Markdown 붙여넣기', input: (editor) => editor.pasteMarkdown(MARKDOWN) },
	{
		name: '외부 HTML 놓기',
		input: (editor) => {
			const view = editor.prosemirrorView;
			const position = view.state.selection.from;
			const hitTest = vi.spyOn(view, 'posAtCoords').mockReturnValue({ pos: position, inside: -1 });
			try {
				fireEvent.drop(view.dom, {
					dataTransfer: {
						files: [],
						types: ['text/html'],
						getData: (format: string) => (format === 'text/html' ? HTML : ''),
					},
				});
			} finally {
				hitTest.mockRestore();
			}
		},
	},
	{
		name: '외부 HTML 문서 블록 삽입',
		input: (editor) => {
			editor.insertBlocks(editor.tryParseHTMLToBlocks(HTML), BASE_BLOCK.id, 'after');
		},
	},
	{
		name: '외부 Markdown 문서 블록 교체',
		input: (editor) => {
			editor.replaceBlocks([BASE_BLOCK.id], editor.tryParseMarkdownToBlocks(MARKDOWN));
		},
	},
	{
		name: '프로그램으로 중첩 제목 삽입',
		input: (editor) => {
			editor.insertBlocks([{ ...HEADINGS[0], children: [HEADINGS[1]] }], BASE_BLOCK.id, 'after');
		},
	},
	{
		name: '프로그램으로 기존 문단을 제목으로 변경',
		input: (editor) => {
			editor.updateBlock(BASE_BLOCK.id, { type: 'heading', props: { level: 5 }, children: [HEADINGS[1]] });
		},
	},
	{
		name: '제목이 있는 Markdown의 이미지 URL 가져오기',
		input: (editor) => {
			editor.pasteMarkdown(`${MARKDOWN}\n\n![사진](https://external.test/photo.png)`);
			const image = editor.document.find((block) => block.type === 'image');
			expect(image).toBeDefined();
			if (image) {
				const url = 'https://images.rilog.test/photo.webp';
				updateMediaUrlWithoutHistory(editor, image.id, url);
				expect(editor.getBlock(image.id)).toMatchObject({ props: { url } });
			}
		},
	},
];

describe('글쓰기 편집기의 제목 레벨 제한', () => {
	beforeEach(() => {
		vi.stubGlobal('ClipboardEvent', Event);
	});
	afterEach(() => vi.unstubAllGlobals());

	test.each(headingInputs)('$name 뒤 H4만 남고 Undo 한 번으로 이전 문서를 복원한다', ({ input }) => {
		const { getByTestId } = render(<div data-testid="editor-mount" />);
		const editor = BlockNoteEditor.create({
			schema: POST_WRITE_SCHEMA,
			initialContent: [BASE_BLOCK],
			extensions: [limitEditorHeadingTransactions()],
		});
		editor.mount(getByTestId('editor-mount'));
		try {
			const before = editor.document;
			const observedLevels: number[][] = [];
			editor.onChange((instance) => observedLevels.push(getHeadingLevels(instance.document)));
			editor.prosemirrorView.setProps({ handleScrollToSelection: () => true });
			editor.setTextCursorPosition(BASE_BLOCK.id, 'end');
			input(editor);

			expect(getHeadingLevels(editor.document)).toEqual([4, 4]);
			expect(observedLevels).toContainEqual([4, 4]);
			expect(observedLevels.flat()).not.toContain(5);
			expect(observedLevels.flat()).not.toContain(6);
			expect(editor.undo()).toBe(true);
			expect(editor.document).toEqual(before);
			expect(editor.redo()).toBe(true);
			expect(getHeadingLevels(editor.document)).toEqual([4, 4]);
		} finally {
			editor.unmount();
		}
	});
});
