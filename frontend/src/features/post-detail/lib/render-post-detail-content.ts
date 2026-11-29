import { codeBlockOptions } from '@blocknote/code-block';
import { BlockNoteSchema, createCodeBlockSpec } from '@blocknote/core';
import { ServerBlockNoteEditor } from '@blocknote/server-util';
import { withMultiColumn } from '@blocknote/xl-multi-column';

import { removeEmptyUploadBlocks } from '@/domains/post/lib/remove-empty-upload-blocks';
import type { PostContentBlock } from '@/domains/post/model/post-content';
import { toSrcSet } from '@/shared/lib/image';

import { extractPostHeadingAnchors } from './extract-post-table-of-contents';
import { highlightPostCode } from './highlight-post-code';

interface ServerBlockNoteEditorWithDom {
	jsdom: {
		reconfigure: (settings: { url: string }) => void;
		window: {
			document: Document;
		};
	};
}

const POST_DETAIL_TOGGLE_BUTTON_SELECTOR = ':scope > .bn-toggle-button';
const POST_DETAIL_TOGGLE_CHILDREN_SELECTOR = ':scope > .bn-block-group';
const POST_DETAIL_HEADING_CONTENT_SELECTOR = '.bn-block-content[data-content-type="heading"]';
const POST_DETAIL_CODE_CONTENT_SELECTOR =
	'.bn-block-content[data-content-type="codeBlock"][data-language] > pre > code.bn-inline-content';
const POST_DETAIL_SCHEMA = withMultiColumn(
	BlockNoteSchema.create().extend({
		blockSpecs: {
			codeBlock: createCodeBlockSpec({ supportedLanguages: codeBlockOptions.supportedLanguages }),
		},
	}),
);
const INLINE_COMMENT_SUPPORTED_BLOCK_TYPES = new Set([
	'paragraph',
	'heading',
	'bulletListItem',
	'numberedListItem',
	'checkListItem',
	'quote',
	'toggleListItem',
	'codeBlock',
]);

const markInlineCommentRoots = (container: HTMLElement) => {
	container.querySelectorAll<HTMLElement>('.bn-block-content[data-content-type]').forEach((blockContent) => {
		const contentType = blockContent.dataset.contentType;
		if (contentType === undefined || !INLINE_COMMENT_SUPPORTED_BLOCK_TYPES.has(contentType)) {
			return;
		}
		if (contentType === 'codeBlock' && blockContent.dataset.language === 'mermaid') {
			return;
		}

		const block = blockContent.closest<HTMLElement>('.bn-block-outer[data-id]');
		const blockId = block?.dataset.id;
		if (blockId === undefined || blockId.length === 0) {
			return;
		}

		const inlineContents = blockContent.querySelectorAll<HTMLElement>('.bn-inline-content');
		if (inlineContents.length !== 1) {
			return;
		}

		const [inlineContent] = inlineContents;
		inlineContent.dataset.inlineCommentRoot = '';
		inlineContent.dataset.inlineCommentBlockId = blockId;
	});
};

// BlockNote는 언어 선택 상자의 값을 DOM property로만 지정해 정적 HTML 직렬화 시 선택 상태가 사라진다.
const markSelectedCodeLanguages = (container: HTMLElement) => {
	container
		.querySelectorAll<HTMLElement>('.bn-block-content[data-content-type="codeBlock"][data-language]')
		.forEach((codeBlock) => {
			const language = codeBlock.dataset.language;
			codeBlock.querySelectorAll<HTMLOptionElement>(':scope > div > select > option').forEach((option) => {
				option.toggleAttribute('selected', option.value === language);
			});
		});
};

const addImageSrcSet = (container: HTMLElement) => {
	container.querySelectorAll<HTMLImageElement>('.bn-block-content img').forEach((image) => {
		const srcset = toSrcSet(image.getAttribute('src') ?? '');
		if (srcset === undefined) {
			return;
		}
		image.setAttribute('srcset', srcset);
		image.setAttribute('sizes', '(min-width: 672px) 672px, 100vw');
		image.setAttribute('decoding', 'async');
		image.decoding = 'async';
	});
};

const enhancePostDetailHtml = async (
	html: string,
	document: Document,
	headingIdByBlockId: Map<string, string>,
): Promise<string> => {
	const container = document.createElement('div');
	container.innerHTML = html;

	const codeContents = Array.from(container.querySelectorAll<HTMLElement>(POST_DETAIL_CODE_CONTENT_SELECTOR));
	await Promise.all(
		codeContents.map(async (codeContent) => {
			const codeBlock = codeContent.closest<HTMLElement>('[data-content-type="codeBlock"][data-language]');
			const language = codeBlock?.dataset.language;
			if (language === undefined) {
				return;
			}

			const highlightedHtml = await highlightPostCode(codeContent.textContent ?? '', language);
			if (highlightedHtml === null) {
				return;
			}

			const highlightedContainer = document.createElement('div');
			highlightedContainer.innerHTML = highlightedHtml;
			const highlightedCode = highlightedContainer.querySelector('pre > code');
			if (highlightedCode === null) {
				return;
			}

			codeContent.innerHTML = highlightedCode.innerHTML;
			codeContent.dataset.postCodeHighlighted = '';
		}),
	);

	container.querySelectorAll<HTMLElement>(POST_DETAIL_HEADING_CONTENT_SELECTOR).forEach((headingContent) => {
		const headingBlock = headingContent.closest<HTMLElement>('.bn-block-outer[data-id]');
		if (headingBlock === null) {
			return;
		}

		const headingId = headingIdByBlockId.get(headingBlock.dataset.id ?? '');
		if (headingId !== undefined) {
			headingBlock.id = headingId;
		}
	});

	container.querySelectorAll<HTMLElement>('.bn-toggle-wrapper').forEach((toggleWrapper, index) => {
		const toggleButton = toggleWrapper.querySelector<HTMLButtonElement>(POST_DETAIL_TOGGLE_BUTTON_SELECTOR);
		if (toggleButton === null) {
			return;
		}

		toggleWrapper.dataset.showChildren = 'false';
		toggleButton.dataset.postDetailToggle = '';
		toggleButton.setAttribute('aria-expanded', 'false');
		toggleButton.setAttribute('aria-label', '하위 내용 펼치기');

		const childBlockGroup = toggleWrapper
			.closest<HTMLElement>('.bn-block')
			?.querySelector<HTMLElement>(POST_DETAIL_TOGGLE_CHILDREN_SELECTOR);
		if (childBlockGroup === null || childBlockGroup === undefined) {
			return;
		}

		const childBlockGroupId = `post-detail-toggle-content-${index}`;
		childBlockGroup.id = childBlockGroupId;
		toggleButton.setAttribute('aria-controls', childBlockGroupId);
	});

	markInlineCommentRoots(container);
	markSelectedCodeLanguages(container);
	addImageSrcSet(container);

	return container.innerHTML;
};

export const renderPostDetailContent = async (blocks: PostContentBlock[]): Promise<string> => {
	const content = removeEmptyUploadBlocks(blocks);
	const headingIdByBlockId = new Map(extractPostHeadingAnchors(content).map(({ blockId, id }) => [blockId, id]));
	const editor = ServerBlockNoteEditor.create({ schema: POST_DETAIL_SCHEMA });
	editor.editor.isEditable = false;

	// BlockNote 0.53은 URL 없는 JSDOM을 사용해 이미지 등 일부 블록 렌더링 중 localStorage 접근이 실패한다.
	// 서버 전용 가상 DOM에 origin만 부여하고 외부 네트워크 요청이나 브라우저 저장소는 사용하지 않는다.
	(editor as unknown as ServerBlockNoteEditorWithDom).jsdom.reconfigure({ url: 'https://server.rilog.local' });

	const html = await editor.blocksToFullHTML(content);
	const document = (editor as unknown as ServerBlockNoteEditorWithDom).jsdom.window.document;

	return enhancePostDetailHtml(html, document, headingIdByBlockId);
};
