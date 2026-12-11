import { expect, test } from '@playwright/test';

import type { Locator } from '@playwright/test';

import { enableWriteAccess, respond } from './fixtures/write-access';
import { openDraft } from './fixtures/write-editor';

const pasteHtml = (editor: Locator, html: string) =>
	editor.evaluate((element, clipboardHtml) => {
		const clipboard = new DataTransfer();
		clipboard.setData('text/html', clipboardHtml);
		element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: clipboard }));
	}, html);

test.describe('제목 붙여넣기 실행 취소', () => {
	test.beforeEach(async ({ page }) => {
		await enableWriteAccess(page);
		await page.route('**/v1/notifications/unread-count', (route) => respond(route, { unreadCount: 0 }));
		await page.goto('/write');
	});

	for (const level of [5, 6]) {
		test(`빈 문서에 H${level} 제목을 붙여넣으면 한 번의 Undo로 빈 문단을 복원하고 Redo로 H4를 복원한다`, async ({
			page,
		}) => {
			const editor = page.getByRole('textbox', { name: '게시글 내용' });
			const heading = editor.getByRole('heading', { level: 4 });
			const unsupportedHeadings = editor.locator('h5, h6');
			await editor.click();
			await pasteHtml(editor, `<h${level}>붙여넣은 제목</h${level}>`);
			await expect(heading).toHaveText('붙여넣은 제목');
			await expect(unsupportedHeadings).toHaveCount(0);

			// 재현 조건인 1초를 넘겨 실행 취소한다.
			await page.waitForTimeout(1200);
			await page.keyboard.press('ControlOrMeta+z');
			await expect(unsupportedHeadings).toHaveCount(0);
			await expect(editor.locator('[data-content-type]')).toHaveCount(1);
			await expect(editor.locator('[data-content-type="paragraph"]')).toHaveText('');

			await page.keyboard.press('ControlOrMeta+Shift+z');
			await expect(heading).toHaveText('붙여넣은 제목');
			await expect(unsupportedHeadings).toHaveCount(0);

			if (level === 5) {
				await page.keyboard.press('ControlOrMeta+z');
				await expect(editor.locator('[data-content-type="paragraph"]')).toHaveText(['']);
				await pasteHtml(editor, '<h5>첫째 제목</h5><h6>둘째 제목</h6>');
				await expect(heading).toHaveText(['첫째 제목', '둘째 제목']);
				await expect(unsupportedHeadings).toHaveCount(0);
			}
		});
	}

	test('접을 수 있는 H4를 붙여넣으면 제목과 내부 블록을 함께 복원한다', async ({ page }) => {
		const editor = page.getByRole('textbox', { name: '게시글 내용' });
		await editor.click();
		await pasteHtml(editor, '<details><summary><h4>접는 제목</h4></summary><p>안쪽 본문</p></details>');
		await expect(editor.getByRole('heading', { level: 4 })).toHaveText('접는 제목');
		const text = editor.getByText('안쪽 본문', { exact: true });
		const toggle = editor.locator('.bn-toggle-button');
		await expect(toggle).toBeVisible();
		if (!(await text.isVisible())) await toggle.click();
		await expect(text).toBeVisible();
		await toggle.click();
		await expect(text).toBeHidden();
	});

	test('문단 중간에 H5와 H6 제목이 포함된 여러 블록을 붙여넣으면 Undo와 Redo에서도 본문과 제목 레벨을 보존한다', async ({
		page,
	}) => {
		const editor = page.getByRole('textbox', { name: '게시글 내용' });
		const paragraphs = editor.locator('[data-content-type="paragraph"]');
		const headings = editor.getByRole('heading', { level: 4 });
		const unsupportedHeadings = editor.locator('h5, h6');
		await editor.click();
		await page.keyboard.insertText('앞뒤');
		await page.keyboard.press('ArrowLeft');
		// 앞서 입력한 문단과 붙여넣기를 별도의 Undo 단계로 나눈다.
		await page.waitForTimeout(1200);
		await pasteHtml(editor, '<p>시작</p><h5><strong>첫째 제목</strong></h5><h6>둘째 제목</h6><p>끝</p>');
		const pastedParagraphs = ['앞시작', '끝뒤'];
		const pastedHeadings = ['첫째 제목', '둘째 제목'];
		await expect(paragraphs).toHaveText(pastedParagraphs);
		await expect(headings).toHaveText(pastedHeadings);
		await expect(headings.first().locator('strong')).toHaveText('첫째 제목');
		await expect(unsupportedHeadings).toHaveCount(0);

		await page.keyboard.press('ControlOrMeta+z');
		await expect(unsupportedHeadings).toHaveCount(0);
		await expect(paragraphs).toHaveText(['앞뒤']);
		await expect(headings).toHaveCount(0);

		await page.keyboard.press('ControlOrMeta+Shift+z');
		await expect(paragraphs).toHaveText(pastedParagraphs);
		await expect(headings).toHaveText(pastedHeadings);
		await expect(headings.first().locator('strong')).toHaveText('첫째 제목');
		await expect(unsupportedHeadings).toHaveCount(0);
	});
});

test('기존 초안의 H5와 중첩 H6을 불러오면 편집기에서 H4로 표시한다', async ({ page }) => {
	await openDraft(page, [
		{
			id: 'legacy-h5',
			type: 'heading',
			props: { level: 5 },
			content: '기존 첫째 제목',
			children: [{ id: 'legacy-h6', type: 'heading', props: { level: 6 }, content: '기존 둘째 제목' }],
		},
	]);

	const editor = page.getByRole('textbox', { name: '게시글 내용' });
	await expect(editor.getByRole('heading', { level: 4 })).toHaveText(['기존 첫째 제목', '기존 둘째 제목']);
	await expect(editor.locator('h5, h6')).toHaveCount(0);
});
