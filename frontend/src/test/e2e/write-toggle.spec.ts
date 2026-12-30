import { expect, test } from '@playwright/test';

import type { Page } from '@playwright/test';

import { createPostDetailResponseFixture } from '@/test/fixtures/post-detail';

import { enableWriteAccess, respond } from './fixtures/write-access';
import { openDraft, paragraph, plain, select, setOpen, snapshot } from './fixtures/write-editor';

const listLabel = '토글 목록';
const headingLabels = ['접을 수 있는 제목1', '접을 수 있는 제목2', '접을 수 있는 제목3', '접을 수 있는 제목4'];
const placeholderName = '비어 있는 토글입니다. 클릭하여 블록을 추가하세요.';
const toggleTypes = ['목록', '제목1', '제목2', '제목3', '제목4'];

function toggleTitle(page: Page, id: string) {
	return page.locator(`.bn-block[data-id="${id}"] > .bn-block-content`);
}

async function flattenToggleTitle(page: Page) {
	await page.evaluate(() => {
		const intermediate = document.querySelector(
			'.bn-block[data-id="target"] > .bn-block-content > div:has(> .bn-toggle-wrapper)',
		);
		if (!intermediate) throw new Error('한글 입력 전 토글 구조를 찾을 수 없습니다.');
		intermediate.replaceWith(...intermediate.childNodes);
	});
}

async function chooseSlashItem(page: Page, label: string, query = '/접을') {
	await page.keyboard.type(query);
	await page
		.getByRole('option')
		.filter({ has: page.getByText(label, { exact: true }) })
		.click();
}

test('빈 문단에서 > 다음에 공백을 입력하면 인용 블록을 작성한다', async ({ page }) => {
	const editor = await openDraft(page, [paragraph('target')]);
	await select(editor, 0);
	await page.keyboard.type('> ');
	await page.keyboard.type('quote');
	expect(await snapshot(editor)).toMatchObject({
		doc: [{ id: 'target', type: 'quote', content: plain('quote'), children: [] }],
		cursor: 'target',
		focus: true,
	});
});

for (const [level, label] of toggleTypes.slice(0, 2).entries()) {
	test(`펼친 토글 ${label}의 마지막 자식을 지워도 편집과 실행 취소 시 열림을 유지한다`, async ({ page }) => {
		const editor = await openDraft(page, [
			{
				id: 'target',
				...(level ? { type: 'heading', props: { level: 1, isToggleable: true } } : { type: 'toggleListItem' }),
				content: 'title',
				children: [paragraph('child', 'a')],
			},
		]);
		await setOpen(page, true);
		const guide = toggleTitle(page, 'target').getByRole('button', { name: placeholderName });
		await select(editor, 1, 1, 'child');
		await page.keyboard.press('Backspace');
		const before = await snapshot(editor);
		expect(before).toMatchObject({ cursor: 'child', offset: 0, focus: true });
		expect(before.doc[0].children).toMatchObject([{ id: 'child', content: [] }]);
		await page.keyboard.press('Backspace');
		const emptied = [{ ...before.doc[0], children: [] }];
		expect(await snapshot(editor)).toMatchObject({ doc: emptied, cursor: 'target', offset: 5, focus: true });
		await expect(guide).toBeVisible();

		await page.keyboard.press('ControlOrMeta+z');
		expect((await snapshot(editor)).doc).toEqual(before.doc);
		await expect(toggleTitle(page, 'child')).toBeVisible();
		await expect(guide).toHaveCount(0);
		await page.keyboard.press('ControlOrMeta+Shift+z');
		expect(await snapshot(editor)).toMatchObject({ doc: emptied, cursor: 'target', offset: 5, focus: true });
		await expect(guide).toBeVisible();

		await select(editor, 5);
		await page.keyboard.press('Backspace');
		await expect(toggleTitle(page, 'target')).toContainText('titl');
		await expect(guide).toBeVisible();
		await setOpen(page, false);
		await page.keyboard.press('Backspace');
		await expect(toggleTitle(page, 'target')).toContainText('tit');
		await expect(guide).toHaveCount(0);
		await page.keyboard.press('ControlOrMeta+z');
		await expect(guide).toHaveCount(0);
		await page.keyboard.press('ControlOrMeta+Shift+z');
		await expect(toggleTitle(page, 'target')).toContainText('tit');
		await expect(guide).toHaveCount(0);
	});
}

for (const [level, label] of toggleTypes.slice(0, 2).entries()) {
	test(`한글 입력 후 중간 div가 없어진 토글 ${label}은 버튼으로 하위를 숨기고 다시 보여 준다`, async ({ page }) => {
		await openDraft(page, [
			{
				id: 'target',
				...(level ? { type: 'heading', props: { level: 1, isToggleable: true } } : { type: 'toggleListItem' }),
				content: '토글 제목',
				children: [paragraph('child', '첫 하위'), paragraph('next-child', '둘째 하위')],
			},
		]);
		await setOpen(page, true);
		const title = toggleTitle(page, 'target');
		const group = page.locator('.bn-block[data-id="target"] > .bn-block-group');
		const button = title.getByRole('button', { name: '', exact: true });
		const wrapper = title.locator(':scope > .bn-toggle-wrapper');
		const measureLayout = () =>
			title.evaluate((element) => {
				const titleText = element.querySelector('.bn-inline-content');
				const childGroup = element.nextElementSibling;
				const nextChild = childGroup?.children[1];
				if (!titleText || !childGroup || !nextChild) throw new Error('토글 제목과 하위 문단을 찾을 수 없습니다.');
				return {
					titleIndent: titleText.getBoundingClientRect().left - element.getBoundingClientRect().left,
					childPadding: getComputedStyle(childGroup).paddingBlockStart,
					childGap: getComputedStyle(nextChild).marginBlockStart,
				};
			});
		await expect(group).toBeVisible();
		const layout = await measureLayout();

		await flattenToggleTitle(page);

		await expect(wrapper).toHaveAttribute('data-show-children', 'true');
		await button.click();
		await expect(wrapper).toHaveAttribute('data-show-children', 'false');
		await expect(group).toBeHidden();

		await button.click();
		await expect(wrapper).toHaveAttribute('data-show-children', 'true');
		await expect(group).toBeVisible();
		expect(await measureLayout()).toEqual(layout);
	});
}

test('한글 입력 후 중간 div가 없어진 빈 접을 수 있는 제목은 제목과 하위 추가 안내의 배치를 유지한다', async ({
	page,
}) => {
	await openDraft(page, [{ id: 'target', type: 'heading', props: { level: 1, isToggleable: true } }]);
	await setOpen(page, true);
	const title = toggleTitle(page, 'target');
	const guide = title.getByRole('button', { name: placeholderName });
	const button = title.getByRole('button', { name: '', exact: true });
	const measureLayout = () =>
		guide.evaluate((element) => {
			const content = element.closest('.bn-block-content');
			if (!content) throw new Error('토글 제목을 찾을 수 없습니다.');
			const { left, top } = element.getBoundingClientRect();
			const titleRect = content.getBoundingClientRect();
			const placeholder = getComputedStyle(content, '::after');
			return { left: left - titleRect.left, top: top - titleRect.top, placeholderColumn: placeholder.gridColumnStart };
		});
	await expect(guide).toBeVisible();
	const layout = await measureLayout();
	const color = await button.evaluate((element) => getComputedStyle(element).color);

	await flattenToggleTitle(page);

	await expect(title.locator(':scope > .bn-toggle-wrapper')).toHaveCount(1);
	await expect(guide).toBeVisible();
	expect(await measureLayout()).toEqual(layout);
	await expect(button).toHaveCSS('color', color);
});

for (const key of ['Backspace', 'Delete'] as const) {
	for (const withNext of key === 'Delete' ? [false, true] : [true]) {
		test(`펼친 토글의 빈 하위에서 ${key}를 눌러도 제목과 다음 블록을 보존한다 (다음 형제 ${withNext})`, async ({
			page,
		}) => {
			const editor = await openDraft(page, [
				{ id: 'target', type: 'toggleListItem', content: 'title', children: [paragraph('child')] },
				...(withNext ? [paragraph('next', 'after')] : []),
			]);
			await setOpen(page, true);
			const before = await select(editor, 0, 0, 'child');
			const guide = toggleTitle(page, 'target').getByRole('button', { name: placeholderName });

			await page.keyboard.press(key);

			expect(await snapshot(editor)).toMatchObject({
				doc: [{ ...before.doc[0], children: [] }, ...before.doc.slice(1)],
				cursor: 'target',
				offset: 5,
				focus: true,
			});
			await expect(guide).toBeVisible();
			await page.keyboard.press('ControlOrMeta+z');
			expect((await snapshot(editor)).doc).toEqual(before.doc);
			await expect(toggleTitle(page, 'child')).toBeVisible();
		});
	}
}

for (const [level, label] of toggleTypes.entries()) {
	test(`토글 ${label}의 버튼은 제목이 여러 줄로 늘어나도 첫 줄에 정렬된다`, async ({ page }) => {
		const editor = await openDraft(page, [
			{
				id: 'target',
				...(level ? { type: 'heading', props: { level, isToggleable: true } } : { type: 'toggleListItem' }),
				content: '첫 줄 제목',
			},
		]);
		await select(editor, '첫 줄 제목'.length);
		const title = toggleTitle(page, 'target');
		const measure = () =>
			title.getByRole('button', { name: '', exact: true }).evaluate((button) => {
				const text = button.parentElement?.querySelector('.bn-inline-content');
				if (!text) throw new Error('토글 제목을 찾을 수 없습니다.');
				const range = document.createRange();
				range.selectNodeContents(text);
				const lines = range.getClientRects();
				const { top, bottom } = button.getBoundingClientRect();
				return {
					buttonCenter: (top + bottom) / 2,
					firstLineTop: lines[0].top,
					firstLineBottom: lines[0].bottom,
					lastLineTop: lines[lines.length - 1].top,
				};
			});
		const single = await measure();
		expect(single.buttonCenter).toBeGreaterThan(single.firstLineTop);
		expect(single.buttonCenter).toBeLessThan(single.firstLineBottom);
		for (const line of ['둘째 줄', '셋째 줄', '넷째 줄']) {
			await page.keyboard.press('Shift+Enter');
			await page.keyboard.insertText(line);
		}
		const multiple = await measure();
		expect(multiple.lastLineTop).toBeGreaterThan(multiple.firstLineBottom);
		expect(multiple.buttonCenter).toBeGreaterThan(multiple.firstLineTop);
		expect(multiple.buttonCenter).toBeLessThan(multiple.firstLineBottom);
	});
}

for (const [index, label] of [listLabel, ...headingLabels].entries()) {
	test(`슬래시 메뉴의 ${label}은 새 블록을 펼치고 제목에 커서를 둔다`, async ({ page }) => {
		const editor = await openDraft(page, [paragraph('target')]);
		await select(editor, 0);
		await chooseSlashItem(page, label);
		const result = await snapshot(editor);
		expect(result.doc[0]).toMatchObject({
			id: 'target',
			children: [],
			...(index === 0 ? { type: 'toggleListItem' } : { type: 'heading', props: { level: index, isToggleable: true } }),
		});
		expect(result).toMatchObject({ cursor: 'target', focus: true, offset: 0 });
		await expect(toggleTitle(page, 'target').locator('.bn-toggle-wrapper')).toHaveAttribute(
			'data-show-children',
			'true',
		);
		await expect(toggleTitle(page, 'target').getByRole('button', { name: placeholderName })).toBeVisible();
	});
}

for (const withNext of [false, true]) {
	test(`블록 메뉴로 열린 토글의 하위를 모두 지우면 제목에 포커스가 돌아온다 (${withNext ? '다음 형제 있음' : '다음 형제 없음'})`, async ({
		page,
	}) => {
		const editor = await openDraft(page, [
			{
				id: 'target',
				...(withNext ? { type: 'heading', props: { level: 1, isToggleable: true } } : { type: 'toggleListItem' }),
				content: 'title',
				children: [paragraph('child', 'first'), ...(withNext ? [paragraph('last', 'last')] : [])],
			},
			...(withNext ? [paragraph('next', 'after')] : []),
		]);
		await setOpen(page, true);
		const before = await select(editor, 0, 0, 'child');
		if (withNext) {
			await editor.evaluate((instance) => {
				const { anchor } = instance.prosemirrorState.selection;
				instance.setTextCursorPosition('last', 'end');
				instance.transact((tr) => {
					const textSelection = tr.selection.constructor as typeof tr.selection.constructor & {
						create: (doc: typeof tr.doc, anchor: number, head: number) => typeof tr.selection;
					};
					tr.setSelection(textSelection.create(tr.doc, anchor, tr.selection.head));
				});
			});
			expect(await editor.evaluate((instance) => instance.getSelection()?.blocks.map(({ id }) => id))).toEqual([
				'child',
				'last',
			]);
		}
		await toggleTitle(page, 'child').hover();
		await page.getByRole('button', { name: '블록 메뉴 열기' }).click();
		const remove = page.getByRole('menuitem', { name: '삭제' });
		await remove.click();
		await expect(remove).toBeHidden();
		const [toggle, ...following] = before.doc;
		await expect
			.poll(() => snapshot(editor))
			.toMatchObject({
				doc: [{ ...toggle, children: [] }, ...following],
				cursor: 'target',
				offset: 5,
				focus: true,
			});
		await expect(toggleTitle(page, 'target').getByRole('button', { name: placeholderName })).toBeVisible();
		await page.keyboard.press('ControlOrMeta+z');
		expect((await snapshot(editor)).doc).toEqual(before.doc);
		await expect(toggleTitle(page, 'child')).toBeVisible();
	});
}

test('토글 버튼은 하위 블록을 추가하거나 모두 지우면 진하기가 바뀐다', async ({ page }) => {
	const editor = await openDraft(page, [paragraph('target')]);
	await select(editor, 0);
	await chooseSlashItem(page, listLabel, '/토글');
	const title = toggleTitle(page, 'target');
	await page.keyboard.insertText('title');
	const button = title.getByRole('button', { name: '', exact: true });
	const readColor = () => button.evaluate((element) => getComputedStyle(element).color);
	const emptyColor = await readColor();

	await setOpen(page, false);
	await expect(button).toHaveCSS('color', emptyColor);
	await setOpen(page, true);
	await title.getByRole('button', { name: placeholderName }).click();
	await expect(button).not.toHaveCSS('color', emptyColor);
	const filledColor = await readColor();

	await page.keyboard.insertText('child');
	await setOpen(page, false);
	await expect(button).toHaveCSS('color', filledColor);
	await setOpen(page, true);
	const child = (await snapshot(editor)).doc[0].children[0];
	await select(editor, 0, 'child'.length, child.id);
	await page.keyboard.press('Backspace');
	await expect(button).toHaveCSS('color', filledColor);
	await page.keyboard.press('Backspace');
	await expect(title.getByRole('button', { name: placeholderName })).toBeVisible();
	await expect(button).toHaveCSS('color', emptyColor);
});

test('내용이 있는 문단에서 슬래시 메뉴로 만든 다음 토글은 펼쳐지고 추가 버튼은 첫 자식에 커서를 둔다', async ({
	page,
}) => {
	const editor = await openDraft(page, [paragraph('target', 'before')]);
	const before = await select(editor, 6);
	await chooseSlashItem(page, listLabel);
	const opened = await snapshot(editor);
	const [, toggle] = opened.doc;
	expect(opened.doc[0]).toEqual(before.doc[0]);
	expect(toggle).toMatchObject({ type: 'toggleListItem', content: [], children: [] });
	expect(opened).toMatchObject({ cursor: toggle.id, focus: true, offset: 0 });
	const title = toggleTitle(page, toggle.id);
	await expect(title.locator('.bn-toggle-wrapper')).toHaveAttribute('data-show-children', 'true');
	const placeholder = title.getByRole('button', { name: placeholderName });
	await expect(placeholder).toBeVisible();
	await setOpen(page, false, toggle.id);
	await expect(placeholder).toHaveCount(0);
	await setOpen(page, true, toggle.id);
	await expect(placeholder).toBeVisible();
	expect((await snapshot(editor)).doc).toEqual(opened.doc);
	await placeholder.click();
	const added = await snapshot(editor);
	expect(added.doc).toEqual([
		before.doc[0],
		{ ...toggle, children: [expect.objectContaining({ type: 'paragraph', content: [], children: [] })] },
	]);
	expect(added).toMatchObject({ cursor: added.doc[1].children[0].id, focus: true, offset: 0 });
	await expect(placeholder).toHaveCount(0);
});

for (const text of ['', 'title']) {
	test(`슬래시 메뉴로 만든 토글의 ${text ? '제목 끝' : '빈 제목'}에서 Enter 하면 첫 자식 문단으로 이동한다`, async ({
		page,
	}) => {
		const editor = await openDraft(page, [paragraph('target')]);
		await select(editor, 0);
		await chooseSlashItem(page, listLabel, text ? '/토글' : '/togglelists');
		const created = await snapshot(editor);
		expect(created.doc[0]).toMatchObject({ id: 'target', type: 'toggleListItem', content: [], children: [] });
		expect(created).toMatchObject({ cursor: 'target', focus: true, offset: 0 });
		const title = toggleTitle(page, 'target');
		await expect(title.getByRole('button', { name: placeholderName })).toBeVisible();
		if (text) await page.keyboard.type(text);
		await page.keyboard.press('Enter');
		const entered = await snapshot(editor);
		expect(entered.doc).toEqual([
			{
				...created.doc[0],
				content: plain(text),
				children: [expect.objectContaining({ type: 'paragraph', content: [], children: [] })],
			},
		]);
		expect(entered).toMatchObject({ cursor: entered.doc[0].children[0].id, focus: true, offset: 0 });
		await expect(title.getByRole('button', { name: placeholderName })).toHaveCount(0);
	});
}

test('슬래시 뒤에 공백을 입력해도 메뉴를 유지하고 Enter로 펼친 토글을 만든다', async ({ page }) => {
	const editor = await openDraft(page, [paragraph('target')]);
	await select(editor, 0);
	const options = page.getByRole('option');
	await page.keyboard.type('/');
	await expect(options.first()).toBeVisible();
	const allOptionCount = await options.count();
	await page.keyboard.press('Space');
	await expect(options).toHaveCount(allOptionCount);
	await page.keyboard.insertText('토글');
	await expect.poll(() => options.count()).toBeLessThan(allOptionCount);
	const toggleOption = options.filter({ has: page.getByText(listLabel, { exact: true }) });
	await expect(toggleOption).toBeVisible();
	for (let index = 0, count = await options.count(); index < count; index += 1) {
		if ((await toggleOption.getAttribute('aria-selected')) === 'true') break;
		await page.keyboard.press('ArrowDown');
	}
	await expect(toggleOption).toHaveAttribute('aria-selected', 'true');
	await page.keyboard.press('Enter');
	await expect(options).toHaveCount(0);
	expect(await snapshot(editor)).toMatchObject({
		doc: [{ id: 'target', type: 'toggleListItem', content: [], children: [] }],
		cursor: 'target',
		focus: true,
		offset: 0,
	});
	await expect(toggleTitle(page, 'target').getByRole('button', { name: placeholderName })).toBeVisible();
});

for (const [index, label] of headingLabels.entries()) {
	test(`블록 타입을 바꿔 만든 ${label}은 펼쳐지고 Undo 한 번으로 기존 문단이 복원된다`, async ({ page }) => {
		const editor = await openDraft(page, [paragraph('target', 'title')]);
		const before = await select(editor, 0, 5);
		await page.getByRole('combobox').click();
		await page.getByRole('option', { name: label, exact: true }).click();
		await expect(page.getByRole('textbox', { name: '게시글 내용' })).toBeFocused();
		const converted = await snapshot(editor);
		expect(converted.doc).toEqual([
			{ ...before.doc[0], type: 'heading', props: { ...before.doc[0].props, level: index + 1, isToggleable: true } },
		]);
		expect(converted).toMatchObject({ cursor: 'target', focus: true });
		const title = toggleTitle(page, 'target');
		await expect(title.getByRole('button', { name: placeholderName })).toBeVisible();
		await page.keyboard.press('ControlOrMeta+z');
		expect(await snapshot(editor)).toMatchObject({ doc: before.doc, cursor: 'target', focus: true });
	});
}

test('자식이 있는 빈 문단을 슬래시 메뉴로 토글로 바꾸면 자식이 그대로 보인다', async ({ page }) => {
	const editor = await openDraft(page, [{ ...paragraph('target'), children: [paragraph('child', 'nested')] }]);
	const before = await select(editor, 0);
	await page.keyboard.press('ControlOrMeta+Shift+6');
	expect((await snapshot(editor)).doc).toEqual(before.doc);
	await chooseSlashItem(page, listLabel, '/토글');
	const converted = await snapshot(editor);
	expect(converted.doc).toEqual([{ ...before.doc[0], type: 'toggleListItem' }]);
	expect(converted).toMatchObject({ cursor: 'target', focus: true, offset: 0 });
	await expect(toggleTitle(page, 'target').locator('.bn-toggle-wrapper')).toHaveAttribute('data-show-children', 'true');
	await expect(toggleTitle(page, 'child')).toBeVisible();
	await page.keyboard.press('ControlOrMeta+z');
	expect(await snapshot(editor)).toMatchObject({ doc: before.doc, cursor: 'target', focus: true });
});

for (const end of [true, false]) {
	test(`닫힌 토글 제목 ${end ? '끝' : '중간'}의 Enter는 닫힌 형제 토글을 만든다`, async ({ page }) => {
		const editor = await openDraft(page, [
			{ id: 'target', type: 'toggleListItem', content: 'abcd', children: [paragraph('child', 'nested')] },
		]);
		const before = await select(editor, end ? 4 : 2);
		await page.keyboard.press('Enter');
		const result = await snapshot(editor);
		const original = before.doc[0];
		const [, sibling] = result.doc;
		expect(result.doc).toEqual([
			{ ...original, content: plain(end ? 'abcd' : 'ab') },
			{ ...original, id: expect.any(String), content: plain(end ? '' : 'cd'), children: [] },
		]);
		expect(result).toMatchObject({ cursor: sibling.id, focus: true, offset: 0 });
		await expect(toggleTitle(page, sibling.id).locator('.bn-toggle-wrapper')).toHaveAttribute(
			'data-show-children',
			'false',
		);
		await expect(toggleTitle(page, sibling.id).getByRole('button', { name: placeholderName })).toHaveCount(0);
	});
}

for (const source of ['슬래시로 만든', '기존'] as const) {
	test(`B12 버튼으로 접은 ${source} 토글 제목 끝에서 Enter 하면 하위 블록을 보존하고 형제 토글을 만든다`, async ({
		page,
	}) => {
		const text = 'siodfj';
		const childTexts = ['ㄴㅇㄹ', 'sdlff', 'df'];
		const isNew = source === '슬래시로 만든';
		const editor = await openDraft(
			page,
			isNew
				? [paragraph('target')]
				: [
						{
							id: 'target',
							type: 'toggleListItem',
							content: text,
							children: childTexts.map((childText, index) => paragraph(`child-${index}`, childText)),
						},
					],
		);
		if (isNew) {
			await select(editor, 0);
			await chooseSlashItem(page, listLabel, '/토글');
			await page.keyboard.insertText(text);
			for (const childText of childTexts) {
				await page.keyboard.press('Enter');
				await page.keyboard.insertText(childText);
			}
		} else {
			await setOpen(page, true);
		}

		const title = toggleTitle(page, 'target');
		const wrapper = title.locator('.bn-toggle-wrapper');
		const titleText = title.getByText(text, { exact: true });
		await expect(wrapper).toHaveAttribute('data-show-children', 'true');
		await title.getByRole('button', { name: '', exact: true }).click();
		await expect(wrapper).toHaveAttribute('data-show-children', 'false');
		const box = await titleText.boundingBox();
		if (!box) throw new Error('토글 제목을 찾을 수 없습니다.');
		await titleText.click({ position: { x: box.width - 1, y: box.height / 2 } });
		const before = await snapshot(editor);
		expect(before.doc[0].children.map((child) => child.content)).toEqual(childTexts.map(plain));

		await page.keyboard.press('Enter');

		await expect(wrapper).toHaveAttribute('data-show-children', 'false');
		const after = await snapshot(editor);
		expect(after.doc).toEqual([before.doc[0], { ...before.doc[0], id: expect.any(String), content: [], children: [] }]);
		expect(after).toMatchObject({ cursor: after.doc[1].id, offset: 0, focus: true });
	});
}

test('기존 토글의 저장 상태를 복원하고 빈 토글을 다시 펼치면 추가 버튼이 돌아온다', async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('toggle-saved', 'true'));
	const editor = await openDraft(page, [
		{ id: 'target', type: 'toggleListItem', content: 'closed' },
		{ id: 'saved', type: 'heading', props: { level: 2, isToggleable: true }, content: 'open' },
	]);
	const { doc } = await snapshot(editor);
	const closed = toggleTitle(page, 'target');
	const opened = toggleTitle(page, 'saved');
	await expect(closed.locator('.bn-toggle-wrapper')).toHaveAttribute('data-show-children', 'false');
	await expect(opened.locator('.bn-toggle-wrapper')).toHaveAttribute('data-show-children', 'true');
	await expect(opened.getByRole('button', { name: placeholderName })).toBeVisible();
	await setOpen(page, false, 'saved');
	await expect(opened.getByRole('button', { name: placeholderName })).toHaveCount(0);
	await setOpen(page, true, 'saved');
	await expect(opened.getByRole('button', { name: placeholderName })).toBeVisible();
	await expect(closed.locator('.bn-toggle-wrapper')).toHaveAttribute('data-show-children', 'false');
	expect((await snapshot(editor)).doc).toEqual(doc);
});

test('발행 글 편집 화면에서 기존 토글은 저장된 상태로 표시된다', async ({ page }) => {
	await enableWriteAccess(page);
	await page.addInitScript(() => localStorage.setItem('toggle-saved', 'true'));
	await page.route('**/v1/notifications/unread-count', (route) => respond(route, { unreadCount: 0 }));
	const props = { backgroundColor: 'default', textColor: 'default', textAlignment: 'left' } as const;
	await page.route('**/v1/blogs/author/posts/31', (route) =>
		respond(
			route,
			createPostDetailResponseFixture({
				content: ['target', 'saved'].map((id) => ({
					id,
					type: 'toggleListItem',
					props,
					content: [{ type: 'text', text: id, styles: {} }],
					children: [],
				})),
			}),
		),
	);
	await page.goto('/write?postId=31&slug=author');
	await expect(toggleTitle(page, 'target').locator('.bn-toggle-wrapper')).toHaveAttribute(
		'data-show-children',
		'false',
	);
	await expect(toggleTitle(page, 'saved').locator('.bn-toggle-wrapper')).toHaveAttribute('data-show-children', 'true');
});

async function placeholderBox(page: Page, id: string) {
	const cdp = await page.context().newCDPSession(page);
	try {
		const { root } = await cdp.send('DOM.getDocument');
		const { nodeId } = await cdp.send('DOM.querySelector', {
			nodeId: root.nodeId,
			selector: `.bn-block[data-id="${id}"] > .bn-block-content`,
		});
		const { node } = await cdp.send('DOM.describeNode', { nodeId });
		const after = node.pseudoElements?.find((pseudo) => pseudo.pseudoType === 'after');
		if (!after) throw new Error(`자리 표시가 없습니다 (${id})`);
		const { model } = await cdp.send('DOM.getBoxModel', { backendNodeId: after.backendNodeId });
		const [x, top, right, , , bottom] = model.content;
		return { x, top, right, bottom };
	} finally {
		await cdp.detach();
	}
}

async function textBox(locator: ReturnType<Page['locator']>) {
	return locator.evaluate((element) => {
		const range = element.ownerDocument.createRange();
		range.selectNodeContents(element);
		const { left: x, top, right, bottom } = range.getBoundingClientRect();
		return { x, top, right, bottom };
	});
}

type TextBox = Awaited<ReturnType<typeof textBox>>;

function expectAlignedStart(box: TextBox, reference: TextBox) {
	expect(Math.abs(box.x - reference.x)).toBeLessThan((reference.bottom - reference.top) / 2);
}

function expectNextLine(box: TextBox, previous: TextBox) {
	expect(box.top).toBeGreaterThanOrEqual(previous.bottom);
	expect(box.top - previous.bottom).toBeLessThan(box.bottom - box.top);
}

async function expectPlaceholderByCaret(page: Page, id: string) {
	const title = toggleTitle(page, id);
	const caret = await textBox(title.locator('.bn-inline-content'));
	const placeholder = await placeholderBox(page, id);
	expectAlignedStart(placeholder, caret);
	expect((placeholder.top + placeholder.bottom) / 2).toBeGreaterThan(caret.top);
	expect((placeholder.top + placeholder.bottom) / 2).toBeLessThan(caret.bottom);
	return { caret, placeholder };
}

for (const [index, label] of [listLabel, ...headingLabels].entries()) {
	test(`N8/N10 ${label}의 빈 제목 자리 표시가 커서에서 시작하고 입력하면 사라진다`, async ({ page }, testInfo) => {
		const editor = await openDraft(page, [paragraph('target'), paragraph('after', '다음 문단')]);
		await select(editor, 0);
		await chooseSlashItem(page, label);
		const title = toggleTitle(page, 'target');
		await expect(title.getByRole('button', { name: placeholderName })).toBeVisible();
		const screenshotDir = process.env.RILOG_TOGGLE_SCREENSHOT_DIR;
		if (screenshotDir) {
			await title.screenshot({ path: `${screenshotDir}/desktop-toggle-${index}.png`, caret: 'initial' });
		}
		const { caret, placeholder } = await expectPlaceholderByCaret(page, 'target');
		const guide = await textBox(title.getByRole('button', { name: placeholderName }));
		await testInfo.attach('자리 표시 위치', {
			body: JSON.stringify({ caretX: caret.x, placeholderX: placeholder.x, guideX: guide.x }),
			contentType: 'application/json',
		});
		expect(guide.top).toBeGreaterThanOrEqual(placeholder.bottom);
		await page.keyboard.type('title');
		await expect(title).toContainText('title');
		expect(await title.evaluate((element) => getComputedStyle(element, '::after').content)).toBe('none');
	});
}

test('N9 접힌 토글과 자식이 있는 토글에서도 빈 제목 자리 표시가 커서에 맞는다', async ({ page }) => {
	const editor = await openDraft(page, [
		{ id: 'target', type: 'toggleListItem', children: [paragraph('child', '자식 문단')] },
		{ id: 'empty', type: 'toggleListItem' },
	]);
	await select(editor, 0);
	await expectPlaceholderByCaret(page, 'target');
	await setOpen(page, true);
	await expect(toggleTitle(page, 'child')).toBeVisible();
	await expectPlaceholderByCaret(page, 'target');
	await select(editor, 0, 0, 'empty');
	await expect(toggleTitle(page, 'empty').locator('.bn-toggle-wrapper')).toHaveAttribute('data-show-children', 'false');
	await expectPlaceholderByCaret(page, 'empty');
});

test('토글 제목을 모두 지워도 제목 자리 표시와 안쪽 안내는 서로 다른 줄에 남는다', async ({ page }) => {
	const editor = await openDraft(page, [paragraph('target')]);
	await select(editor, 0);
	await chooseSlashItem(page, listLabel, '/토글');
	const title = toggleTitle(page, 'target');
	const guide = title.getByRole('button', { name: placeholderName });
	const inlineTitle = title.locator('.bn-inline-content');
	const expectEmptyTitleLayout = async () => {
		await expect(inlineTitle).toHaveText('');
		const { placeholder } = await expectPlaceholderByCaret(page, 'target');
		const guideBox = await textBox(guide);
		expectNextLine(guideBox, placeholder);
		return guideBox;
	};
	await expect(guide).toBeVisible();
	const text = '다시 입력';
	await page.keyboard.insertText(text);
	await expect(inlineTitle).toHaveText(text);
	// Put typing and deletion in separate history entries without relying on a typing delay.
	await editor.evaluate((instance) => instance.transact((tr) => void tr.setMeta('closeHistory$', true)));
	for (let index = 0; index < text.length; index += 1) await page.keyboard.press('Backspace');
	await expectEmptyTitleLayout();
	await page.keyboard.press('ControlOrMeta+z');
	await expect(inlineTitle).toHaveText(text);
	expectNextLine(await textBox(guide), await textBox(inlineTitle));
	await page.keyboard.press('ControlOrMeta+Shift+z');
	await expectEmptyTitleLayout();
	await setOpen(page, false);
	await expect(guide).toHaveCount(0);
	await setOpen(page, true);
	const guideBox = await expectEmptyTitleLayout();
	await guide.click();
	const { doc } = await snapshot(editor);
	expect(doc[0].children).toMatchObject([{ type: 'paragraph' }]);
	const child = toggleTitle(page, doc[0].children[0].id).locator('.bn-inline-content');
	await page.keyboard.insertText('자식');
	expectAlignedStart(await textBox(child), guideBox);
});

test('N9/N11 390px 중첩 토글의 안내는 첫 자식 줄에 고정되고 포커스와 클릭으로 접근할 수 있다', async ({
	page,
}, testInfo) => {
	// 좁은 데스크톱 창에서 작성 편집기 자체의 레이아웃을 측정한다.
	await page.addInitScript(() => Object.defineProperty(navigator, 'userAgentData', { value: { mobile: false } }));
	await page.setViewportSize({ width: 390, height: 844 });
	const editor = await openDraft(page, [
		{
			...paragraph('parent', '부모'),
			children: [paragraph('target')],
		},
	]);
	await select(editor, 0);
	await chooseSlashItem(page, listLabel, '/토글');
	const title = toggleTitle(page, 'target');
	const guide = title.getByRole('button', { name: placeholderName });
	await expect(guide).toBeVisible();
	const screenshotDir = process.env.RILOG_TOGGLE_SCREENSHOT_DIR;
	if (screenshotDir) {
		await title.screenshot({ path: `${screenshotDir}/narrow-nested-toggle.png`, caret: 'initial' });
	}
	const { caret, placeholder } = await expectPlaceholderByCaret(page, 'target');
	const empty = await textBox(guide);
	expectNextLine(empty, placeholder);
	// Range includes text hidden by ellipsis; constrain the visible, clickable button instead.
	const guideBounds = await guide.evaluate((element) => {
		const { x, right } = element.getBoundingClientRect();
		return { x, right };
	});
	const editorBounds = await page.getByRole('textbox', { name: '게시글 내용' }).evaluate((element) => {
		const { x, right } = element.getBoundingClientRect();
		return { x, right };
	});
	expect(guideBounds.x).toBeGreaterThanOrEqual(editorBounds.x);
	expect(guideBounds.right).toBeLessThanOrEqual(editorBounds.right);
	expect(guideBounds.x).toBeGreaterThanOrEqual(0);
	expect(guideBounds.right).toBeLessThanOrEqual(390);
	await expect(guide).toBeInViewport({ ratio: 1 });
	await guide.hover();
	await expect(guide).toBeInViewport({ ratio: 1 });
	await page.keyboard.type('title');
	const typed = await textBox(guide);
	expectNextLine(typed, await textBox(title.locator('.bn-inline-content')));
	expectAlignedStart(typed, empty);
	await guide.focus();
	await expect(guide).toBeFocused();
	await expect(guide).toBeInViewport({ ratio: 1 });
	await select(editor, 5);
	await guide.click();
	const result = await snapshot(editor);
	const [child] = result.doc[0].children[0].children;
	expect(result).toMatchObject({ cursor: child.id, focus: true });
	await page.keyboard.type('child');
	const childText = await textBox(toggleTitle(page, child.id).locator('.bn-inline-content'));
	expectAlignedStart(typed, childText);
	expect(typed.top).toBeLessThan(childText.bottom);
	expect(typed.bottom).toBeGreaterThan(childText.top);
	await testInfo.attach('자리 표시와 자식 줄 위치', {
		body: JSON.stringify({
			guideBounds,
			editorBounds,
			caretX: caret.x,
			placeholderX: placeholder.x,
			emptyGuideX: empty.x,
			typedGuideX: typed.x,
			childTextX: childText.x,
		}),
		contentType: 'application/json',
	});
});

test('일반 문단·제목·목록의 빈 자리 표시가 기존 커서 위치를 유지한다', async ({ page }) => {
	const editor = await openDraft(page, [
		paragraph('target'),
		{ id: 'heading', type: 'heading', props: { level: 2 } },
		{ id: 'bullet', type: 'bulletListItem' },
	]);
	for (const id of ['target', 'heading', 'bullet']) {
		await select(editor, 0, 0, id);
		await expectPlaceholderByCaret(page, id);
	}
});

async function toggleTextLines(locator: ReturnType<Page['locator']>) {
	return locator.evaluate((element) => {
		const range = document.createRange();
		range.selectNodeContents(element);
		const rects = Array.from(range.getClientRects()).filter((rect) => rect.width > 0);
		const style = getComputedStyle(element);

		// A zero-height inline box aligns to the baseline, including for title and child fonts of different sizes.
		const sample = document.createElement('span');
		sample.style.position = 'fixed';
		sample.style.visibility = 'hidden';
		sample.style.whiteSpace = 'nowrap';
		sample.style.font = style.font;
		const text = document.createTextNode(element.textContent?.trim().at(0) ?? '');
		const marker = document.createElement('span');
		marker.style.display = 'inline-block';
		marker.style.verticalAlign = 'baseline';
		sample.append(text, marker);
		document.body.append(sample);
		range.selectNode(text);
		const offset = marker.getBoundingClientRect().top - range.getBoundingClientRect().top;
		sample.remove();

		const lines = rects
			.map(({ top, bottom, left }) => ({ top, bottom, left, baseline: top + offset }))
			.filter((rect, index, values) => index === 0 || rect.top > values[index - 1].top);
		return {
			lines,
			fontSize: Number.parseFloat(style.fontSize),
			lineHeight: Number.parseFloat(style.lineHeight),
		};
	});
}

for (const viewport of ['desktop', '390px'] as const) {
	test(`여러 줄 토글 제목 ${viewport}에서 빈 안내와 하위 문단의 위치를 구분한다`, async ({ page }, testInfo) => {
		const narrow = viewport === '390px';
		if (narrow) {
			await page.addInitScript(() => Object.defineProperty(navigator, 'userAgentData', { value: { mobile: false } }));
			await page.setViewportSize({ width: 390, height: 844 });
		}
		const editor = await openDraft(page, [
			paragraph('target'),
			paragraph('after-list', '다음 문단'),
			...headingLabels.map((_, index) => ({
				id: `heading-${index + 1}`,
				type: 'heading' as const,
				props: { isToggleable: true, level: index + 1 },
			})),
			paragraph('next', '다음 블록'),
		]);
		const screenshotDir = process.env.RILOG_TOGGLE_SCREENSHOT_DIR;
		const ids = ['target', ...headingLabels.map((_, index) => `heading-${index + 1}`)];
		for (const id of ids) {
			await select(editor, 0, 0, id);
			if (id === 'target') await chooseSlashItem(page, listLabel, '/토글');
			else await setOpen(page, true, id);

			const title = toggleTitle(page, id);
			const titleText = title.locator('.bn-inline-content');
			const button = title.getByRole('button', { name: '', exact: true });
			const guide = title.getByRole('button', { name: placeholderName });
			const input = narrow
				? ['자동 줄바꿈이 일어나는 긴 제목을 작성합니다. 같은 제목 문장을 세 번 이어 씁니다. '.repeat(3)]
				: ['첫 줄 제목', '둘째 줄 제목', '마지막 제목 줄'];
			await page.keyboard.insertText(input[0]);
			for (const line of input.slice(1)) {
				await page.keyboard.press('Shift+Enter');
				await page.keyboard.insertText(line);
			}
			await title.scrollIntoViewIfNeeded();
			const geometry = await toggleTextLines(titleText);
			const [first, second] = geometry.lines;
			const last = geometry.lines[geometry.lines.length - 1];
			const buttonBox = await button.boundingBox();
			if (!buttonBox) throw new Error('토글 버튼이 보이지 않습니다.');
			const guideBox = await textBox(guide);
			const background = await guide.evaluate((element) => getComputedStyle(element).backgroundColor);
			await page.mouse.move(first.left + 5, (first.top + first.bottom) / 2);
			const handle = page.getByRole('button', { name: '블록 메뉴 열기' });
			let handleCenter: number | undefined;
			if (!narrow) {
				await expect(handle).toBeVisible();
				const box = await handle.boundingBox();
				if (!box) throw new Error('블록 드래그 핸들이 보이지 않습니다.');
				handleCenter = box.y + box.height / 2;
			}
			if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/multiline-${viewport}-${id}-open.png` });

			await page.mouse.click(first.left + 1, (first.top + first.bottom) / 2);
			await expect.poll(async () => snapshot(editor)).toMatchObject({ cursor: id, offset: 0 });
			await expect(guide).toBeVisible();
			await setOpen(page, false, id);
			const guideHidden = (await guide.count()) === 0;
			if (screenshotDir && id === 'target') {
				await page.screenshot({ path: `${screenshotDir}/multiline-${viewport}-${id}-closed.png` });
			}
			const followingId = id === 'target' ? 'after-list' : id === 'heading-4' ? 'next' : undefined;
			const following = followingId ? await textBox(toggleTitle(page, followingId)) : undefined;
			await setOpen(page, true, id);
			await guide.click();
			await page.keyboard.insertText('첫 자식 문단');
			await page.keyboard.press('Enter');
			await page.keyboard.insertText('둘째 자식 문단');
			const { doc } = await snapshot(editor);
			const children = doc.find((block) => block.id === id)?.children;
			if (children?.length !== 2) throw new Error('토글에 첫째·둘째 자식 문단이 없습니다.');
			const [firstChild, secondChild] = await Promise.all(
				children.map(async (child) => {
					const { lines } = await toggleTextLines(toggleTitle(page, child.id).locator('.bn-inline-content'));
					return lines[0];
				}),
			);
			const populatedTitle = await toggleTextLines(titleText);
			const titleLineGap = second.baseline - first.baseline;
			const titleToChild = firstChild.baseline - populatedTitle.lines[populatedTitle.lines.length - 1].baseline;
			const childToChild = secondChild.baseline - firstChild.baseline;
			if (!narrow && id === 'target') {
				for (const child of children) {
					const childText = toggleTitle(page, child.id).locator('.bn-inline-content');
					await childText.hover();
					const box = await textBox(childText);
					await expect(handle).toHaveCount(1);
					await expect
						.poll(async () => {
							const handleBox = await handle.boundingBox();
							if (!handleBox) return false;
							const center = handleBox.y + handleBox.height / 2;
							return center > box.top && center < box.bottom;
						})
						.toBe(true);
				}
			}
			if (screenshotDir) {
				await title.locator('..').screenshot({ path: `${screenshotDir}/multiline-${viewport}-${id}-children.png` });
			}
			await testInfo.attach(`geometry-${id}`, {
				body: JSON.stringify({
					...geometry,
					buttonBox,
					guideBox,
					background,
					guideHidden,
					handleCenter,
					following,
					firstChild,
					secondChild,
					titleLineGap,
					titleToChild,
					childToChild,
				}),
				contentType: 'application/json',
			});
			expect.soft(geometry.lines.length).toBeGreaterThanOrEqual(3);
			expect.soft(Math.abs(second.top - first.top - geometry.lineHeight)).toBeLessThan(1);
			expect.soft(buttonBox.y + buttonBox.height / 2).toBeGreaterThan(first.top);
			expect.soft(buttonBox.y + buttonBox.height / 2).toBeLessThan(first.bottom);
			if (handleCenter !== undefined) {
				expect.soft(handleCenter).toBeGreaterThan(first.top);
				expect.soft(handleCenter).toBeLessThan(first.bottom);
			}
			expect.soft(guideBox.top).toBeGreaterThanOrEqual(last.bottom);
			expect.soft(Math.abs(guideBox.x - first.left)).toBeLessThan(1);
			expect.soft(Math.abs(firstChild.left - guideBox.x)).toBeLessThan(1);
			expect.soft(Math.abs(secondChild.left - guideBox.x)).toBeLessThan(1);
			expect.soft(background).toBe('rgba(0, 0, 0, 0)');
			expect.soft(guideHidden).toBe(true);
			if (following) expect.soft(following.top - last.top).toBeGreaterThan(geometry.lineHeight + 1);
			expect.soft(titleLineGap, `${id} 제목 줄 간격`).toBeLessThan(titleToChild * 0.75 + 1);
			if (id === 'target') {
				expect.soft(titleLineGap / geometry.fontSize).toBeCloseTo(1.5, 1);
				expect.soft(titleToChild).toBeLessThan(childToChild);
			}
		}
	});
}

test('빈 토글 안내가 첫 하위 줄로 바뀔 때 토글과 다음 문단의 위치를 유지한다', async ({ page }, testInfo) => {
	await page.addInitScript(() => Object.defineProperty(navigator, 'userAgentData', { value: { mobile: false } }));

	for (const width of [1280, 520, 390, 320]) {
		await page.setViewportSize({ width, height: 844 });
		const editor = await openDraft(
			page,
			toggleTypes.flatMap((_, level) => [
				{
					id: `toggle-${level}`,
					...(level ? { type: 'heading', props: { level, isToggleable: true } } : { type: 'toggleListItem' }),
					content: '가나다라마바사',
				},
				paragraph(`next-${level}`, '다음 문단'),
			]),
		);
		await page.evaluate(() => document.fonts.ready);

		for (const [level, label] of toggleTypes.entries()) {
			const id = `toggle-${level}`;
			const title = toggleTitle(page, id);
			const guide = title.getByRole('button', { name: placeholderName });
			const block = title.locator('..');
			const next = toggleTitle(page, `next-${level}`);
			const measure = async (line = title.locator('.bn-inline-content')) => {
				const [blockBox, nextBox, lineBox] = await Promise.all([
					block.boundingBox(),
					next.boundingBox(),
					line.boundingBox(),
				]);
				if (!blockBox || !nextBox || !lineBox) throw new Error('토글 줄 위치를 측정할 수 없습니다.');
				return {
					blockHeight: blockBox.height,
					nextTop: nextBox.y - blockBox.y,
					lineTop: lineBox.y - blockBox.y,
					lineHeight: lineBox.height,
				};
			};

			await setOpen(page, false, id);
			await expect(guide).toHaveCount(0);
			const closedEmpty = await measure();

			await setOpen(page, true, id);
			const empty = await measure(guide);
			await guide.click();
			const { cursor, focus, offset } = await snapshot(editor);
			expect({ focus, offset }).toEqual({ focus: true, offset: 0 });
			const child = toggleTitle(page, cursor).locator('.bn-inline-content');
			const clicked = await measure(child);
			const placeholder = await placeholderBox(page, cursor);
			const placeholderHeight = placeholder.bottom - placeholder.top;

			await page.keyboard.insertText('첫 하위 문단');
			await expect(child).toHaveText('첫 하위 문단');
			const populated = await measure(child);

			await setOpen(page, false, id);
			await expect(guide).toHaveCount(0);
			await expect(child).toBeHidden();
			const closedPopulated = await measure();
			await testInfo.attach(`${width}px ${label} 줄 위치`, {
				body: JSON.stringify({ empty, clicked, populated, placeholderHeight, closedEmpty, closedPopulated }),
				contentType: 'application/json',
			});

			for (const metric of ['blockHeight', 'nextTop'] as const) {
				expect
					.soft(Math.abs(empty[metric] - clicked[metric]), `${width}px ${label} 클릭 직후 ${metric}`)
					.toBeLessThan(1);
			}
			expect
				.soft(Math.abs(placeholderHeight - populated.lineHeight), `${width}px ${label} 클릭 직후 자리 표시 높이`)
				.toBeLessThan(1);
			for (const metric of ['blockHeight', 'nextTop', 'lineTop', 'lineHeight'] as const) {
				expect.soft(Math.abs(empty[metric] - populated[metric]), `${width}px ${label} ${metric}`).toBeLessThan(1);
			}
			for (const metric of ['blockHeight', 'nextTop'] as const) {
				expect
					.soft(Math.abs(closedEmpty[metric] - closedPopulated[metric]), `${width}px ${label} 닫힘 ${metric}`)
					.toBeLessThan(1);
			}
		}
	}
});
