'use client';

import { SuggestionMenu } from '@blocknote/core/extensions';
import { ko } from '@blocknote/core/locales';
import { FilePanelController, SuggestionMenuController, useCreateBlockNote } from '@blocknote/react';
import { BlockNoteView } from '@blocknote/shadcn';
import { useEffect, useImperativeHandle, useRef } from 'react';

import type { PostWriteBlockNoteEditor } from '../lib/post-write-schema';
import type { PostEditorProps } from '../model/post-editor';
import type { FloatingUIOptions } from '@blocknote/react';

import type { PostContentBlock } from '@/domains/post/model/post-content';

import '@blocknote/shadcn/style.css';
import { usePostWriteImageImport } from '../hooks/use-post-write-image-import';
import { usePostWriteTransferUpload } from '../hooks/use-post-write-transfer-upload';
import { usePostWriteUpload } from '../hooks/use-post-write-upload';
import {
	calculateSlashMenuLayout,
	clampSlashMenuCoordinate,
	SLASH_MENU_EDGE_PADDING,
	SLASH_MENU_GAP,
	SLASH_MENU_INITIAL_HEIGHT,
} from '../lib/calculate-slash-menu-layout';
import { constrainEditorDragSelection } from '../lib/constrain-editor-drag-selection';
import { isToggleOpen } from '../lib/editor-keyboard';
import { filterSlashMenuItems } from '../lib/filter-slash-menu-items';
import { getPostWriteSlashMenuItems } from '../lib/get-post-write-slash-menu-items';
import { installImageRowDrag } from '../lib/install-image-row-drag';
import { installTableExit } from '../lib/install-table-exit';
import { keepImageRowSingleImage } from '../lib/keep-image-row-single-image';
import { limitEditorHeadingLevels } from '../lib/limit-editor-heading-levels';
import { limitEditorHeadingTransactions } from '../lib/limit-editor-heading-transactions';
import { POST_WRITE_SCHEMA } from '../lib/post-write-schema';
import { preserveEditorDelete } from '../lib/preserve-editor-delete';
import { preserveEditorEnter } from '../lib/preserve-editor-enter';
import { preserveEditorTabFocus } from '../lib/preserve-editor-tab-focus';
import { getRecentCodeLanguage } from '../lib/recent-code-language';
import { showUploadBlockError } from '../lib/show-upload-block-error';
import { slashMenuDictionary } from '../lib/slash-menu-dictionary';
import { updateMediaUrlWithoutHistory } from '../lib/update-media-url-without-history';
import { isTransientMediaUrl } from '../lib/validate-post-media';
import '../styles/blocknote-theme.css';

import CodeLanguageDropdownController from './CodeLanguageDropdown';
import PostWriteFilePanel from './PostWriteFilePanel';
import PostWriteFormattingToolbar from './PostWriteFormattingToolbar';
import PostWriteSideMenuController from './PostWriteSideMenuController';

const CODE_GRAPHEME_SEGMENTER = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

const isExplicitMarkdownLanguage = (block: { content: unknown } | undefined): boolean => {
	if (block === undefined || !Array.isArray(block.content)) {
		return false;
	}

	const source = block.content
		.map((part: { type?: string; text?: string }) => (part.type === 'text' ? (part.text ?? '') : ''))
		.join('');
	return /^```\S+/.test(source);
};
const isClippingElement = (element: Element): boolean => {
	const ownerWindow = element.ownerDocument.defaultView ?? window;
	const { overflow, overflowX, overflowY } = ownerWindow.getComputedStyle(element);
	return [overflow, overflowX, overflowY].some((value) => /auto|scroll|hidden|clip/.test(value));
};

const intersectRects = (first: DOMRect, second: DOMRect): DOMRect => {
	const left = Math.max(first.left, second.left);
	const top = Math.max(first.top, second.top);
	const right = Math.max(left, Math.min(first.right, second.right));
	const bottom = Math.max(top, Math.min(first.bottom, second.bottom));

	return new DOMRect(left, top, right - left, bottom - top);
};

const getSlashMenuBoundary = (floatingElement: HTMLElement, referenceElement: Element | null): DOMRect => {
	const ownerWindow = floatingElement.ownerDocument.defaultView ?? window;
	const visualViewport = ownerWindow.visualViewport;
	let boundary = new DOMRect(
		visualViewport?.offsetLeft ?? 0,
		visualViewport?.offsetTop ?? 0,
		visualViewport?.width ?? ownerWindow.innerWidth,
		visualViewport?.height ?? ownerWindow.innerHeight,
	);

	for (
		let element = referenceElement?.parentElement;
		element !== null && element !== undefined;
		element = element.parentElement
	) {
		if (isClippingElement(element)) {
			boundary = intersectRects(boundary, element.getBoundingClientRect());
		}
	}

	return boundary;
};

const getReferenceElement = (reference: unknown): Element | null => {
	if (typeof reference !== 'object' || reference === null || !('contextElement' in reference)) {
		return null;
	}

	const contextElement = reference.contextElement;
	return contextElement instanceof Element ? contextElement : null;
};

const subscribeVisualViewportUpdates = (floatingElement: HTMLElement, update: () => void): (() => void) => {
	const visualViewport = floatingElement.ownerDocument.defaultView?.visualViewport;
	if (visualViewport === undefined || visualViewport === null) {
		return () => undefined;
	}

	visualViewport.addEventListener('resize', update);
	visualViewport.addEventListener('scroll', update);

	return () => {
		visualViewport.removeEventListener('resize', update);
		visualViewport.removeEventListener('scroll', update);
	};
};

const slashMenuFloatingUIOptions = {
	useFloatingOptions: {
		placement: 'bottom-start',
		strategy: 'fixed',
		whileElementsMounted: (_reference, floating, update) => subscribeVisualViewportUpdates(floating, update),
		middleware: [
			{
				name: 'rilogSlashMenuPosition',
				fn: ({ elements, placement, rects, x, y }) => {
					const boundary = getSlashMenuBoundary(elements.floating, getReferenceElement(elements.reference));
					const menuHeight = elements.floating.scrollHeight || rects.floating.height || SLASH_MENU_INITIAL_HEIGHT;
					const layout = calculateSlashMenuLayout({
						boundary,
						menuHeight,
						reference: { top: rects.reference.y, bottom: rects.reference.y + rects.reference.height },
					});
					const maxHeight = `${layout.maxHeight}px`;
					const maxWidth = `${layout.maxWidth}px`;
					const sizeChanged =
						elements.floating.style.maxHeight !== maxHeight || elements.floating.style.maxWidth !== maxWidth;

					elements.floating.style.maxHeight = maxHeight;
					elements.floating.style.maxWidth = maxWidth;

					if (placement !== layout.placement) {
						return { reset: { placement: layout.placement } };
					}

					if (sizeChanged) {
						return { reset: { rects: true } };
					}

					const offsetY = layout.placement === 'bottom-start' ? y + SLASH_MENU_GAP : y - SLASH_MENU_GAP;
					return {
						x: clampSlashMenuCoordinate(
							x,
							boundary.left + SLASH_MENU_EDGE_PADDING,
							boundary.right - rects.floating.width - SLASH_MENU_EDGE_PADDING,
						),
						y: clampSlashMenuCoordinate(
							offsetY,
							boundary.top + SLASH_MENU_EDGE_PADDING,
							boundary.bottom - rects.floating.height - SLASH_MENU_EDGE_PADDING,
						),
					};
				},
			},
		],
	},
} satisfies FloatingUIOptions;

const TRANSIENT_MEDIA_UPLOAD_ERROR =
	'붙여넣은 이미지 또는 파일에 저장할 수 없는 주소가 포함되어 있습니다. 파일로 다시 업로드해 주세요.';

export default function BlockNoteEditor({
	initialBlocks,
	onChange,
	onReady,
	onMediaImportingChange,
	uploadFile,
	ariaDescribedBy,
	ref,
}: PostEditorProps) {
	const codeBlockSlashItemInProgress = useRef(false);
	const onMediaImportingChangeRef = useRef(onMediaImportingChange);

	useEffect(() => {
		onMediaImportingChangeRef.current = onMediaImportingChange;
	}, [onMediaImportingChange]);

	const editorRef = useRef<PostWriteBlockNoteEditor | null>(null);

	const { handleImageImport, registerUploadedImageUrl, hasPendingImports } = usePostWriteImageImport({
		onImportSettled: () => {
			const current = editorRef.current;
			if (current !== null) {
				onMediaImportingChangeRef.current?.(hasPendingImports(current.document));
			}
		},
	});
	const { uploadFileWithFeedback, connectEditor } = usePostWriteUpload(uploadFile, registerUploadedImageUrl);

	useEffect(() => {
		if (initialBlocks === undefined) return;
		const registerBlocks = (blocks: PostContentBlock[]) => {
			for (const block of blocks) {
				if (block.type === 'image' && typeof block.props.url === 'string' && block.props.url !== '') {
					registerUploadedImageUrl(block.props.url);
				}
				if (block.children && block.children.length > 0) {
					registerBlocks(block.children);
				}
			}
		};
		registerBlocks(initialBlocks);
	}, [initialBlocks, registerUploadedImageUrl]);

	// 한국어 UI와 외부에서 주입한 이미지 uploader를 적용한 에디터
	const editor = useCreateBlockNote(
		{
			...(initialBlocks === undefined || initialBlocks.length === 0
				? {}
				: { initialContent: limitEditorHeadingLevels(initialBlocks) }),
			schema: POST_WRITE_SCHEMA,
			extensions: [
				preserveEditorEnter(),
				preserveEditorDelete(),
				preserveEditorTabFocus(),
				limitEditorHeadingTransactions(),
			],
			dictionary: {
				...ko,
				slash_menu: slashMenuDictionary,
				file_panel: {
					...ko.file_panel,
					upload: { ...ko.file_panel.upload, upload_error: '' },
				},
				placeholders: {
					...ko.placeholders,
					default: '마크다운 단축 문법을 사용할 수 있습니다. /를 입력하면 블록을 선택할 수 있습니다.',
				},
			},
			uploadFile: uploadFileWithFeedback,
		},
		[initialBlocks, uploadFileWithFeedback],
	);

	useEffect(() => {
		editorRef.current = editor;
	}, [editor]);

	useEffect(() => connectEditor(editor), [connectEditor, editor]);

	const newToggleIds = useRef(new Set<string>());
	useEffect(() => {
		const element = editor.domElement;
		if (!element) return;
		const enterToggleBody = (event: KeyboardEvent) => {
			if (
				event.key !== 'Enter' ||
				event.isComposing ||
				event.keyCode === 229 ||
				editor.getExtension(SuggestionMenu)?.shown() ||
				event.shiftKey ||
				event.ctrlKey ||
				event.metaKey ||
				event.altKey ||
				!(event.target instanceof Node) ||
				!element.contains(event.target)
			)
				return;
			const block = editor.getTextCursorPosition().block;
			if (block.type !== 'toggleListItem' || !newToggleIds.current.has(block.id)) return;
			const content = element.querySelector(`.bn-block[data-id="${CSS.escape(block.id)}"] > .bn-block-content`);
			if (!isToggleOpen(content, element.ownerDocument, block.id)) {
				newToggleIds.current.delete(block.id);
				return;
			}
			const child = block.children[0];
			const addBlock = content?.querySelector<HTMLButtonElement>('.bn-toggle-add-block-button');
			if (!child && !addBlock) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			newToggleIds.current.delete(block.id);
			if (child) {
				editor.setTextCursorPosition(child.id, 'start');
			} else {
				addBlock?.click();
			}
		};
		element.ownerDocument.addEventListener('keydown', enterToggleBody, true);
		return () => element.ownerDocument.removeEventListener('keydown', enterToggleBody, true);
	}, [editor]);
	usePostWriteTransferUpload(editor);
	useEffect(() => installImageRowDrag(editor), [editor]);
	useEffect(() => installTableExit(editor), [editor]);
	useEffect(() => keepImageRowSingleImage(editor), [editor]);

	useEffect(
		() =>
			editor.onChange((currentEditor, context) => {
				for (const change of context.getChanges()) {
					if (
						(change.block.type === 'image' ||
							change.block.type === 'file' ||
							change.block.type === 'video' ||
							change.block.type === 'audio') &&
						isTransientMediaUrl(change.block.props.url)
					) {
						updateMediaUrlWithoutHistory(currentEditor, change.block.id, '');
						window.setTimeout(
							() => showUploadBlockError(currentEditor, change.block.id, TRANSIENT_MEDIA_UPLOAD_ERROR),
							0,
						);
						continue;
					}

					if (change.block.type === 'image' && change.block.props.url !== '') {
						void handleImageImport(currentEditor, change.block.id, change.block.props.url);
					}

					if (change.source.type === 'undo' || change.source.type === 'redo') {
						continue;
					}

					if (
						change.source.type !== 'local' ||
						!(
							(change.type === 'insert' && codeBlockSlashItemInProgress.current) ||
							(change.type === 'update' && change.prevBlock.type !== 'codeBlock')
						) ||
						change.block.type !== 'codeBlock' ||
						(change.block.props.language !== 'text' && change.block.props.language !== '') ||
						isExplicitMarkdownLanguage(change.prevBlock) ||
						change.block.content.length !== 0
					) {
						continue;
					}

					const language = getRecentCodeLanguage();
					if (change.block.props.language !== language) {
						currentEditor.updateBlock(change.block, { props: { language } });
					}
				}
				onMediaImportingChangeRef.current?.(hasPendingImports(currentEditor.document));
			}),
		[editor, handleImageImport, hasPendingImports],
	);

	// 제목에서 Enter를 누르거나 검증에 실패했을 때 실제 에디터로 focus할 수 있도록 useImperativeHandle(리모콘 역할) 사용
	useImperativeHandle(ref, () => ({
		focus: () => editor.focus(),
	}));

	// 에디터 생성이 끝나면 초기 문서를 부모에 전달해 발행 가능 상태로 전환
	useEffect(() => {
		const document = [...editor.document];
		onReady(document);
		onMediaImportingChangeRef.current?.(hasPendingImports(document));
	}, [editor, hasPendingImports, onReady]);

	// BlockNote가 생성한 실제 editable element에 접근성 이름과 오류 메시지 연결
	useEffect(() => {
		const editorElement = editor.domElement;
		if (editorElement === undefined) {
			return;
		}

		editorElement.classList.add('ph-mask');
		editorElement.setAttribute('data-ph-sensitive-media', '');
		editorElement.setAttribute('aria-label', '게시글 내용');
		if (ariaDescribedBy === undefined) {
			editorElement.removeAttribute('aria-describedby');
		} else {
			editorElement.setAttribute('aria-describedby', ariaDescribedBy);
		}
	}, [ariaDescribedBy, editor]);

	useEffect(() => {
		const editorElement = editor.domElement;
		return editorElement === undefined ? undefined : constrainEditorDragSelection(editorElement);
	}, [editor]);

	useEffect(() => {
		const editorElement = editor.domElement;
		if (editorElement === undefined) {
			return;
		}

		const handleLastCodeCharacterDeletion = (event: KeyboardEvent) => {
			if (event.key !== 'Backspace' || event.isComposing || event.target !== editorElement) {
				return;
			}

			const { selection } = editor.prosemirrorState;
			const code = selection.$from.parent;
			const content = code.textContent;
			if (
				!selection.empty ||
				code.type.name !== 'codeBlock' ||
				selection.$from.parentOffset !== content.length ||
				[...CODE_GRAPHEME_SEGMENTER.segment(content)].length !== 1
			) {
				return;
			}

			event.preventDefault();
			event.stopPropagation();
			// Native deletion removes BlockNote's empty <code> contentDOM, so delete through ProseMirror instead.
			editor.transact((transaction) => transaction.delete(selection.from - content.length, selection.from));
		};

		editorElement.ownerDocument.addEventListener('keydown', handleLastCodeCharacterDeletion, true);
		return () => editorElement.ownerDocument.removeEventListener('keydown', handleLastCodeCharacterDeletion, true);
	}, [editor]);

	return (
		<div className="post-write-blocknote">
			<BlockNoteView
				editor={editor}
				theme="light"
				slashMenu={false}
				formattingToolbar={false}
				filePanel={false}
				sideMenu={false}
				onChange={() => {
					const document = [...editor.document];
					onChange(document);
					onMediaImportingChangeRef.current?.(hasPendingImports(document));
				}}
			>
				<PostWriteFormattingToolbar />
				<FilePanelController filePanel={PostWriteFilePanel} />
				<PostWriteSideMenuController />
				<SuggestionMenuController
					triggerCharacter="/"
					getItems={(query) => Promise.resolve(filterSlashMenuItems(getPostWriteSlashMenuItems(editor), query))}
					onItemClick={(item) => {
						if ('key' in item && item.key === 'toggle_list') {
							item.onItemClick();
							const block = editor.getTextCursorPosition().block;
							if (block.type === 'toggleListItem' && block.children.length === 0) {
								const content = `.bn-block[data-id="${CSS.escape(block.id)}"] > .bn-block-content`;
								const button = editor.domElement?.querySelector<HTMLButtonElement>(
									`${content} .bn-toggle-wrapper[data-show-children="false"] > .bn-toggle-button`,
								);
								// Open the toggle through BlockNote without inserting a child into the document.
								button?.click();
								newToggleIds.current.add(block.id);
							}
						} else if ('key' in item && item.key === 'code_block') {
							codeBlockSlashItemInProgress.current = true;
							try {
								item.onItemClick();
							} finally {
								codeBlockSlashItemInProgress.current = false;
							}
						} else {
							item.onItemClick();
						}
					}}
					shouldOpen={(state) => !state.selection.$from.parent.type.isInGroup('tableContent')}
					floatingUIOptions={slashMenuFloatingUIOptions}
				/>
			</BlockNoteView>
			<CodeLanguageDropdownController editor={editor} />
		</div>
	);
}
