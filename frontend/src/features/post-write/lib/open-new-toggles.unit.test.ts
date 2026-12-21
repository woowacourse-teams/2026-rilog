// @vitest-environment jsdom
import { BlockNoteEditor } from '@blocknote/core';
import { expect, it, vi } from 'vitest';

import { POST_WRITE_SCHEMA } from './post-write-schema';

it('토글마다 블록을 조회하지 않고 마지막 자식 삭제 후 기존 열림 상태를 유지한다', async () => {
	localStorage.setItem('toggle-open', 'true');
	const editor = BlockNoteEditor.create({
		schema: POST_WRITE_SCHEMA,
		initialContent: [
			{ id: 'open', type: 'toggleListItem', children: [{ id: 'visible', type: 'paragraph' }] },
			{ id: 'closed', type: 'heading', props: { isToggleable: true }, children: [{ id: 'hidden', type: 'paragraph' }] },
		],
	});
	const host = document.createElement('div');
	document.body.append(host);
	const getBlock = vi.spyOn(editor, 'getBlock');
	try {
		editor.mount(host);

		editor.updateBlock('visible', { content: 'edited' });

		// The native node views look up their blocks by object; our logic can read the document once.
		expect(getBlock).not.toHaveBeenCalledWith('open');
		expect(getBlock).not.toHaveBeenCalledWith('closed');

		editor.removeBlocks(['visible', 'hidden']);
		await Promise.resolve();

		const open = host.querySelector('[data-id="open"] .bn-toggle-wrapper');
		const closed = host.querySelector('[data-id="closed"] .bn-toggle-wrapper');
		expect(open?.getAttribute('data-show-children')).toBe('true');
		expect(closed?.getAttribute('data-show-children')).toBe('false');
	} finally {
		editor.unmount();
		host.remove();
		localStorage.clear();
	}
});
