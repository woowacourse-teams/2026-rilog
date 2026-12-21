import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import EditPostActions from './EditPostActions';

it('수정 버튼은 설정을 바로 연다', async () => {
	const user = userEvent.setup();
	const editor = {
		isEditorReady: true,
		isDirty: true,
		prepareDocument: vi.fn(),
		markClean: vi.fn(),
		openPublishSettings: vi.fn(),
	};
	render(<EditPostActions editor={editor} />);

	await user.click(screen.getByRole('button', { name: '수정' }));
	expect(editor.openPublishSettings).toHaveBeenCalledExactlyOnceWith();
});
