import { BlockNoteEditor } from '@blocknote/core';
import { SideMenuExtension } from '@blocknote/core/extensions';
import { BlockNoteView } from '@blocknote/shadcn';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { POST_WRITE_SCHEMA } from '../lib/post-write-schema';

import PostWriteSideMenu from './PostWriteSideMenu';

afterEach(() => localStorage.removeItem('toggle-target'));

it.each([false, true])(
	'블록 메뉴는 토글의 다른 하위가 남는지에 따라 삭제 후 커서를 유지한다 (%s)',
	async (hasOtherChild) => {
		localStorage.setItem('toggle-target', 'true');
		const editor = BlockNoteEditor.create({
			schema: POST_WRITE_SCHEMA,
			initialContent: [
				{
					id: 'target',
					type: 'toggleListItem',
					content: 'title',
					children: [
						{ id: 'child', type: 'paragraph', content: 'remove' },
						...(hasOtherChild ? [{ id: 'keep', type: 'paragraph' as const, content: 'keep' }] : []),
					],
				},
				{ id: 'next', type: 'paragraph', content: 'after' },
			],
		});
		const sideMenu = editor.getExtension(SideMenuExtension);
		const block = editor.getBlock('child');
		if (!sideMenu || !block) throw new Error('블록 메뉴 테스트를 준비할 수 없습니다.');
		// jsdom lacks the layout and hit-testing required to show a side menu by hovering.
		vi.spyOn(sideMenu, 'freezeMenu').mockImplementation(() => {});
		vi.spyOn(sideMenu, 'unfreezeMenu').mockImplementation(() => {});
		sideMenu.store.setState({ block, show: true, referencePos: new DOMRect() });
		render(
			<BlockNoteView editor={editor} sideMenu={false}>
				<PostWriteSideMenu />
			</BlockNoteView>,
		);
		editor.setTextCursorPosition('child', 'start');

		fireEvent.click(screen.getByRole('button', { name: 'Open block menu' }));
		fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));

		expect(editor.getBlock('child')).toBeUndefined();
		expect(editor.getBlock('target')?.children.map(({ id }) => id)).toEqual(hasOtherChild ? ['keep'] : []);
		expect(editor.getTextCursorPosition().block.id).toBe(hasOtherChild ? 'keep' : 'target');
		expect(editor.prosemirrorState.selection.$head.parentOffset).toBe(hasOtherChild ? 0 : 5);
	},
);
