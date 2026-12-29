import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { RECENT_CODE_LANGUAGE_KEY } from '../lib/recent-code-language';

import CodeLanguageDropdownController from './CodeLanguageDropdown';

vi.mock('@/shared/ui/mermaid-diagram/MermaidCodeBlockPreviewController', () => ({ default: () => null }));

afterEach(() => {
	cleanup();
	document.body.innerHTML = '';
	localStorage.clear();
});

function setup(initialLanguage = 'text') {
	const container = document.createElement('div');
	container.innerHTML =
		'<div class="bn-block-content" data-content-type="codeBlock"><div><select><option value="text">Plain Text</option><option value="javascript">JavaScript</option><option value="typescript">TypeScript</option><option value="c++">C Plus Plus</option></select></div></div>';
	const select = container.querySelector('select')!;
	select.value = initialLanguage;
	document.body.append(container);
	const focus = vi.fn();
	render(<CodeLanguageDropdownController editor={{ domElement: container, focus }} />);
	return { user: userEvent.setup(), focus, select };
}

it('표시명과 값을 대소문자 무시 부분 검색하고 빈 검색과 불일치를 표시한다', async () => {
	const { user } = setup();
	await user.click(await screen.findByRole('button', { name: '코드 언어: Plain Text' }));
	const search = screen.getByRole('textbox', { name: '코드 언어 검색' });
	expect(search).toHaveFocus();
	expect(screen.getAllByRole('option')).toHaveLength(4);
	await user.type(search, 'SCRIPT');
	expect(screen.getAllByRole('option')).toHaveLength(2);
	await user.clear(search);
	await user.type(search, 'c++');
	expect(screen.getByRole('option', { name: 'C Plus Plus' })).toBeVisible();
	await user.clear(search);
	await user.type(search, 'js');
	expect(screen.getByRole('status')).toHaveTextContent('검색 결과가 없습니다.');
	await user.clear(search);
	expect(screen.getAllByRole('option')).toHaveLength(4);
});

it('필터 결과 키보드 선택 후 native change, 최근 언어와 코드 포커스를 유지한다', async () => {
	const { user, focus, select } = setup();
	const change = vi.fn();
	select.addEventListener('change', change);
	await user.click(await screen.findByRole('button', { name: '코드 언어: Plain Text' }));
	await user.type(screen.getByRole('textbox'), 'script');
	await user.keyboard('{ArrowDown}{End}{Home}{ArrowDown}{Enter}');
	expect(select.value).toBe('typescript');
	expect(change).toHaveBeenCalledOnce();
	expect(localStorage.getItem(RECENT_CODE_LANGUAGE_KEY)).toBe('typescript');
	await waitFor(() => expect(focus).toHaveBeenCalledOnce());
	expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
});

it('검색어가 비어 있으면 Enter로 현재 언어와 최근 언어를 바꾸지 않는다', async () => {
	const { user, focus, select } = setup('typescript');
	localStorage.setItem(RECENT_CODE_LANGUAGE_KEY, 'typescript');
	const change = vi.fn();
	select.addEventListener('change', change);
	await user.click(await screen.findByRole('button', { name: '코드 언어: TypeScript' }));
	const search = screen.getByRole('textbox', { name: '코드 언어 검색' });

	await user.keyboard('{Enter}');
	expect(search).toHaveFocus();
	expect(select.value).toBe('typescript');

	await user.type(search, 'script');
	await user.clear(search);
	await user.keyboard('{Enter}');
	expect(search).toHaveFocus();
	expect(select.value).toBe('typescript');
	expect(localStorage.getItem(RECENT_CODE_LANGUAGE_KEY)).toBe('typescript');
	expect(change).not.toHaveBeenCalled();
	expect(focus).not.toHaveBeenCalled();
});

it('빈 결과 Enter는 선택하지 않고 Escape는 트리거로 복귀하며 재개방은 전체 목록이다', async () => {
	const { user, focus } = setup();
	const trigger = await screen.findByRole('button', { name: '코드 언어: Plain Text' });
	await user.click(trigger);
	await user.type(screen.getByRole('textbox'), 'missing');
	await user.keyboard('{Enter}');
	expect(focus).not.toHaveBeenCalled();
	await user.keyboard('{Escape}');
	expect(trigger).toHaveFocus();
	await user.keyboard('{ArrowDown}');
	expect(screen.getAllByRole('option')).toHaveLength(4);
	await user.click(screen.getByRole('option', { name: 'JavaScript' }));
	await waitFor(() => expect(focus).toHaveBeenCalledOnce());
});
