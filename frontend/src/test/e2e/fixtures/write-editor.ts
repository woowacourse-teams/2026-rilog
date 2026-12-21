import { expect } from '@playwright/test';

import type { JSHandle, Locator, Page } from '@playwright/test';

import type { PostWriteBlockNoteEditor } from '@/features/post-write/lib/post-write-schema';

import { enableWriteAccess, respond } from './write-access';

type EditorBlock = PostWriteBlockNoteEditor['document'][number];
export interface Block {
	id: string;
	type: EditorBlock['type'];
	content: EditorBlock['content'];
	props: Record<string, unknown>;
	children: Block[];
}
export type Fixture = Parameters<PostWriteBlockNoteEditor['replaceBlocks']>[1];
export type EditorHandle = JSHandle<PostWriteBlockNoteEditor>;

export const paragraph = (id: string, content = '') => ({ id, type: 'paragraph' as const, content });
export const plain = (text: string) => (text ? [{ type: 'text', text, styles: {} }] : []);

const serializeFixture = (blocks: Fixture): unknown[] =>
	blocks.map((block) => ({
		...block,
		props: { backgroundColor: 'default', textColor: 'default', textAlignment: 'left', ...block.props },
		content: typeof block.content === 'string' ? plain(block.content) : (block.content ?? []),
		children: serializeFixture(block.children ?? []),
	}));

export async function openDraft(page: Page, fixture: Fixture) {
	await enableWriteAccess(page);
	await page.route('**/v1/notifications/unread-count', (route) => respond(route, { unreadCount: 0 }));
	await page.route('**/v1/drafts/42', (route) =>
		respond(route, {
			draftId: 42,
			title: '키보드 편집 테스트',
			content: serializeFixture(fixture),
			status: 'DRAFT',
			publishedAt: '2026-08-27T10:42:11.852Z',
		}),
	);
	await page.route('https://api.rilog.test/*.png', (route) =>
		route.fulfill({
			contentType: 'image/svg+xml',
			body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180"/></svg>',
		}),
	);
	await page.goto('/write?draftId=42');
	return readWriteEditor(page.getByRole('textbox', { name: '게시글 내용' }));
}

export function readWriteEditor(editable: Locator) {
	// Tiptap exposes its editor on the editable DOM. Read BlockNote's document without a production test hook.
	return editable.evaluateHandle((element) => {
		const dom = element as HTMLElement & {
			editor: { state: { schema: { cached: { blockNoteEditor: PostWriteBlockNoteEditor } } } };
		};
		return dom.editor.state.schema.cached.blockNoteEditor;
	});
}

export async function setOpen(page: Page, open: boolean, id = 'target') {
	const wrapper = page.locator(`.bn-block[data-id="${id}"] > .bn-block-content .bn-toggle-wrapper`);
	if ((await wrapper.getAttribute('data-show-children')) !== String(open)) {
		await wrapper.locator('.bn-toggle-button').click();
	}
	await expect(wrapper).toHaveAttribute('data-show-children', String(open));
}

export async function select(editor: EditorHandle, offset: number, head = offset, blockId = 'target') {
	await editor.evaluate(
		(instance, position) => {
			instance.focus();
			instance.setTextCursorPosition(position.blockId, 'start');
			instance.transact((tr) => {
				const { selection } = tr;
				const textSelection = selection.constructor as typeof selection.constructor & {
					create: (doc: typeof tr.doc, anchor: number, head: number) => typeof selection;
				};
				tr.setSelection(textSelection.create(tr.doc, selection.from + position.offset, selection.from + position.head));
			});
		},
		{ blockId, offset, head },
	);
	const before = await snapshot(editor);
	expect(before).toMatchObject({ focus: true, cursor: blockId, offset: head, anchor: offset });
	return before;
}

export function snapshot(editor: EditorHandle) {
	return editor.evaluate((instance) => {
		function readBlock(block: EditorBlock): Block {
			const { id, type, content, children } = block;
			const props: Block['props'] = {};
			// Keep user-applied formatting and block-specific values exercised by the editing flows.
			for (const [name, value] of Object.entries(block.props)) {
				if (
					[
						'checked',
						'level',
						'isToggleable',
						'language',
						'width',
						'url',
						'name',
						'caption',
						'showPreview',
						'previewWidth',
					].includes(name) ||
					(['backgroundColor', 'textColor'].includes(name) && value !== 'default') ||
					(name === 'textAlignment' && value !== 'left')
				) {
					props[name] = value;
				}
			}
			return { id, type, content, props, children: children.map(readBlock) };
		}

		const { selection } = instance.prosemirrorState;
		const { $head, $anchor } = selection;
		const serialized: unknown = selection.toJSON();
		const selectionType =
			serialized && typeof serialized === 'object' && 'type' in serialized ? serialized.type : undefined;
		return {
			doc: instance.document.map(readBlock),
			focus: instance.isFocused(),
			cursor: instance.getTextCursorPosition().block.id,
			selection: selectionType,
			offset: $head.parentOffset,
			anchor: $anchor.parentOffset,
		};
	});
}
