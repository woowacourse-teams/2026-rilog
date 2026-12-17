import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import EditPostActions from './EditPostActions';

it('수정 버튼은 재조회 중 진행 상태를 알리고 중복 요청을 막는다', async () => {
	const user = userEvent.setup();
	const pending = Promise.withResolvers<'DAILY'>();
	const prepareSettings = vi.fn(() => pending.promise);
	const editor = {
		isEditorReady: true,
		isDirty: true,
		prepareDocument: vi.fn(),
		markClean: vi.fn(),
		openPublishSettings: vi.fn(),
	};
	render(<EditPostActions editor={editor} prepareSettings={prepareSettings} />);

	await user.dblClick(screen.getByRole('button', { name: '수정' }));
	expect(prepareSettings).toHaveBeenCalledOnce();
	expect(screen.getByRole('button', { name: '분류 확인 중', busy: true })).toBeDisabled();
	expect(editor.openPublishSettings).not.toHaveBeenCalled();
	await act(async () => {
		pending.resolve('DAILY');
		await pending.promise;
	});
	expect(editor.openPublishSettings).toHaveBeenCalledExactlyOnceWith('DAILY');
	expect(screen.getByRole('button', { name: '수정' })).toBeEnabled();
});
