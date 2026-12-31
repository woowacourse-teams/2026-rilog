import { expect, test } from '@playwright/test';

import { openDraft, paragraph, select, snapshot } from './fixtures/write-editor';

const code = 'const value = 1;\nconsole.log(value);';

// Native keyboard selection needs the real editor/DOM; publication smoke does not exercise code editing.
test('코드 안에서 전체 선택하면 현재 코드만 선택하고 교체·되돌리기 후 앞뒤 문단을 보존한다', async ({ page }) => {
	const editor = await openDraft(page, [
		paragraph('before', '코드 앞 문단'),
		{ id: 'target', type: 'codeBlock', props: { language: 'javascript' }, content: code },
		paragraph('after', '코드 뒤 문단'),
	]);
	const before = await select(editor, 6);
	await page.keyboard.press('ControlOrMeta+a');
	await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe(code);
	await page.keyboard.type('replacement');
	await expect
		.poll(async () => (await snapshot(editor)).doc)
		.toEqual([
			before.doc[0],
			{ ...before.doc[1], content: [{ type: 'text', text: 'replacement', styles: {} }] },
			before.doc[2],
		]);
	await page.keyboard.press('ControlOrMeta+z');
	await expect.poll(async () => (await snapshot(editor)).doc).toEqual(before.doc);
});

test('일반 문단의 전체 선택은 코드와 앞뒤 본문을 포함한다', async ({ page }) => {
	const editor = await openDraft(page, [
		paragraph('target', 'before'),
		{ id: 'code', type: 'codeBlock', props: { language: 'javascript' }, content: code },
		paragraph('after', 'after'),
	]);
	await select(editor, 2);
	await page.keyboard.press('ControlOrMeta+a');
	const selected = await page.evaluate(() => window.getSelection()?.toString());
	expect(selected).toContain('before');
	expect(selected).toContain(code);
	expect(selected).toContain('after');
});

// Chromium CDP drives native composition events; this does not emulate a physical OS IME.
for (const action of ['commit', 'cancel'] as const) {
	test(`코드 전체 선택 후 한글 조합을 ${action}하면 문서와 화면을 일치시키고 실행 취소한다`, async ({ page }) => {
		const editor = await openDraft(page, [
			paragraph('before', 'before'),
			{ id: 'target', type: 'codeBlock', props: { language: 'javascript' }, content: code },
			paragraph('after', 'after'),
		]);
		const before = await select(editor, 6);
		await page.keyboard.press('ControlOrMeta+a');
		const cdp = await page.context().newCDPSession(page);
		await cdp.send('Input.imeSetComposition', { text: 'ㄱ', selectionStart: 1, selectionEnd: 1 });
		await cdp.send('Input.imeSetComposition', { text: '가', selectionStart: 1, selectionEnd: 1 });
		if (action === 'commit') await cdp.send('Input.insertText', { text: '가' });
		else await cdp.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 });
		const content = action === 'commit' ? [{ type: 'text', text: '가', styles: {} }] : [];
		await expect
			.poll(async () => (await snapshot(editor)).doc)
			.toEqual([before.doc[0], { ...before.doc[1], content }, before.doc[2]]);
		await expect(page.locator('[data-id="target"] pre')).toHaveText(action === 'commit' ? '가' : '');
		await page.keyboard.press('ControlOrMeta+z');
		await expect.poll(async () => (await snapshot(editor)).doc).toEqual(before.doc);
		await cdp.detach();
	});
}
