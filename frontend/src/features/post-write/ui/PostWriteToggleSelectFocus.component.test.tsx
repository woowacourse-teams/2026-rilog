import { render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { expect, it, vi } from 'vitest';

import type { ComponentProps } from 'react';

import { toggleSelectFocus } from './post-write-toggle-select-focus';

vi.mock('@blocknote/react', () => ({
	useBlockNoteEditor: () => ({}),
}));

vi.mock('@blocknote/shadcn', () => ({
	ShadCNDefaultComponents: {
		Select: {
			SelectContent: ({ finalFocus }: { finalFocus: (interaction: 'keyboard') => unknown }) => (
				<output>{finalFocus('keyboard') === true ? '기본 포커스 복귀' : '사용자 지정 포커스 복귀'}</output>
			),
		},
	},
}));

it('SelectContent에 null이 전달되면 기본 포커스 복귀를 사용한다', () => {
	const { SelectContent: selectContent } = toggleSelectFocus.Select;
	const props: ComponentProps<typeof selectContent> = {};
	// A JavaScript caller can supply null even though Base UI's prop type omits it.
	Reflect.set(props, 'finalFocus', null);

	render(createElement(selectContent, props));

	expect(screen.getByRole('status')).toHaveTextContent('기본 포커스 복귀');
});
