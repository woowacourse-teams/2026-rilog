import { expect, test } from '@playwright/test';

import type { Fixture } from './fixtures/write-editor';

import { openDraft, paragraph, plain, select, setOpen, snapshot } from './fixtures/write-editor';

const toggle = (id: string, children: Fixture = []) => ({
	id,
	type: 'toggleListItem' as const,
	content: id,
	children,
});

const image = (id: string) => ({
	id,
	type: 'image' as const,
	props: {
		url: `https://api.rilog.test/${id}.png`,
		name: `${id}.png`,
		caption: `caption-${id}`,
		showPreview: true,
		previewWidth: 240,
	},
});

const row = (count: number): Fixture[number] => ({
	id: 'row',
	type: 'columnList',
	children: Array.from({ length: count }, (_, index) => ({
		id: `column-${index}`,
		type: 'column',
		props: { width: 1 },
		children: [image(`image-${index}`)],
	})),
});

const promoted = [
	{ ...paragraph('promoted', 'first'), children: [paragraph('grandchild', 'deep')] },
	paragraph('second', 'second'),
];

for (const mode of ['closed', 'nested-closed', 'open', 'open-empty'] as const) {
	test(`토글 뒤 문단 병합 시 보이는 제목 또는 마지막 블록을 사용하고 자식을 보존한다 (${mode})`, async ({ page }) => {
		const hidden = paragraph('hidden', 'hidden');
		const child = mode === 'nested-closed' ? toggle('child', [hidden]) : paragraph('child', 'child');
		const editor = await openDraft(page, [
			toggle('target', mode === 'open-empty' ? [] : [paragraph('first', 'first'), child]),
			{ ...paragraph('source', 'added'), children: promoted },
			paragraph('after', 'after'),
		]);
		const open = mode !== 'closed';
		await setOpen(page, open);
		if (mode === 'nested-closed') await setOpen(page, false, 'child');
		const before = await select(editor, 0, 0, 'source');
		const [target, source, after] = before.doc;
		const mergeIntoTitle = mode === 'closed' || mode === 'open-empty';
		const expected = mergeIntoTitle
			? { ...target, content: plain('targetadded') }
			: { ...target, children: [target.children[0], { ...target.children[1], content: plain('childadded') }] };

		await page.keyboard.press('Backspace');
		expect(await snapshot(editor)).toMatchObject({
			doc: [expected, ...source.children, after],
			focus: true,
			cursor: mergeIntoTitle ? 'target' : 'child',
			offset: mergeIntoTitle ? 6 : 5,
		});
		await expect(page.locator('[data-id="target"] > .bn-block-content .bn-toggle-wrapper')).toHaveAttribute(
			'data-show-children',
			String(open),
		);
		await page.keyboard.press('ControlOrMeta+z');
		expect((await snapshot(editor)).doc).toEqual(before.doc);
		await page.keyboard.press('ControlOrMeta+Shift+z');
		expect((await snapshot(editor)).doc).toEqual([expected, ...source.children, after]);
	});
}

for (const type of ['heading', 'toggleListItem', 'paragraph'] as const) {
	test(`자식이 있는 ${type}의 문단 변환과 병합에서 자식의 순서를 보존한다`, async ({ page }) => {
		const sourceBlock = { id: 'source', content: 'text', children: promoted };
		const fixture: Fixture[number] =
			type === 'heading' ? { ...sourceBlock, type, props: { isToggleable: true, level: 2 } } : { ...sourceBlock, type };
		const editor = await openDraft(page, [paragraph('previous', 'end'), fixture]);
		const before = await select(editor, 0, 0, 'source');
		const [previous, source] = before.doc;

		if (type !== 'paragraph') {
			await page.keyboard.press('Backspace');
			expect(await snapshot(editor)).toMatchObject({
				doc: [previous, { id: source.id, type: 'paragraph', content: source.content, children: source.children }],
				cursor: source.id,
				offset: 0,
			});
		}
		await page.keyboard.press('Backspace');
		expect(await snapshot(editor)).toMatchObject({
			doc: [{ ...previous, content: plain('endtext') }, ...source.children],
			cursor: previous.id,
			offset: 3,
			focus: true,
		});
	});
}

for (const [count, key, mode] of [
	[1, 'Backspace', 'text'],
	[1, 'Backspace', 'empty'],
	[1, 'Delete', 'text'],
	[2, 'Backspace', 'children'],
	[2, 'Backspace', 'empty'],
	[2, 'Delete', 'text'],
	[3, 'Backspace', 'text'],
	[3, 'Delete', 'text'],
] as const) {
	test(`${count}개 이미지 경계에서 ${key} 입력 시 선택한 뒤 한 장을 삭제한다 (${mode})`, async ({ page }) => {
		const editor = await openDraft(page, [
			paragraph('before', 'before'),
			count === 1 ? image('image-0') : row(count),
			{ ...paragraph('after', mode === 'text' ? 'after' : ''), children: mode === 'children' ? promoted : [] },
		]);
		const before = await select(
			editor,
			key === 'Backspace' ? 0 : 6,
			undefined,
			key === 'Backspace' ? 'after' : 'before',
		);
		const id = `image-${key === 'Backspace' ? count - 1 : 0}`;
		const expected = mode === 'empty' ? before.doc.slice(0, -1) : before.doc;

		await page.keyboard.press(key);
		expect(await snapshot(editor)).toMatchObject({ doc: expected, cursor: id, focus: true });

		await page.keyboard.press(key);
		const [previous, images, ...rest] = expected;
		const remaining = images.children.filter((column) => column.children[0].id !== id);
		const middle = count === 3 ? [{ ...images, children: remaining }] : remaining.flatMap((column) => column.children);
		const after = [previous, ...middle, ...rest];
		expect((await snapshot(editor)).doc).toEqual(after);

		await page.keyboard.press('ControlOrMeta+z');
		expect(await snapshot(editor)).toMatchObject({ doc: expected, selection: 'node', cursor: id, focus: true });
		if (mode === 'empty') {
			await page.keyboard.press('ControlOrMeta+z');
			expect((await snapshot(editor)).doc).toEqual(before.doc);
		}
		await page.keyboard.press('ControlOrMeta+Shift+z');
		if (mode === 'empty') await page.keyboard.press('ControlOrMeta+Shift+z');
		expect((await snapshot(editor)).doc).toEqual(after);
	});
}

test('닫힌 토글에서 Enter로 만든 블록을 문단으로 변환한 뒤 제목에 다시 병합한다', async ({ page }) => {
	const editor = await openDraft(page, [toggle('target', [paragraph('child', 'hidden')])]);
	await setOpen(page, false);
	const before = await select(editor, 6);
	await page.keyboard.press('Enter');
	const split = await snapshot(editor);
	const addedId = split.doc[1]?.id;
	if (!addedId) throw new Error('Enter로 새 토글이 만들어지지 않았습니다.');
	expect(split).toMatchObject({ cursor: addedId, offset: 0, focus: true });
	await page.keyboard.type('added');
	await select(editor, 0, 0, addedId);
	await page.keyboard.press('Backspace');
	expect((await snapshot(editor)).doc[1]).toMatchObject({ type: 'paragraph', content: plain('added') });
	await page.keyboard.press('Backspace');
	expect(await snapshot(editor)).toMatchObject({
		doc: [{ ...before.doc[0], content: plain('targetadded') }],
		cursor: 'target',
		offset: 6,
		focus: true,
	});
	await page.keyboard.press('ControlOrMeta+z');
	expect((await snapshot(editor)).doc[1]).toMatchObject({ type: 'paragraph', content: plain('added') });
});

test('열린 토글 제목 끝 Delete는 이미지 앞에서 첫 하위를 병합하고 한 번에 되돌린다', async ({ page }) => {
	const editor = await openDraft(page, [
		toggle('target', [paragraph('child', 'child'), paragraph('second', 'second')]),
		image('after'),
	]);
	await setOpen(page, true);
	const before = await select(editor, 6);
	const [target, nextImage] = before.doc;

	await page.keyboard.press('Delete');

	expect(await snapshot(editor)).toMatchObject({
		doc: [{ ...target, content: plain('targetchild'), children: target.children.slice(1) }, nextImage],
		cursor: 'target',
		offset: 6,
		selection: 'text',
		focus: true,
	});
	await page.keyboard.press('ControlOrMeta+z');
	expect((await snapshot(editor)).doc).toEqual(before.doc);
});

test('열린 토글의 마지막 이미지를 선택하고 삭제하면 뒤 문단을 보존하고 제목 끝으로 돌아간다', async ({ page }) => {
	const editor = await openDraft(page, [toggle('target', [image('nested-image')]), paragraph('after', 'after')]);
	await setOpen(page, true);
	const before = await select(editor, 0, 0, 'after');
	await page.keyboard.press('Backspace');
	expect(await snapshot(editor)).toMatchObject({ doc: before.doc, selection: 'node', cursor: 'nested-image' });

	await page.keyboard.press('Delete');
	expect(await snapshot(editor)).toMatchObject({
		doc: [{ ...before.doc[0], children: [] }, before.doc[1]],
		cursor: 'target',
		offset: 6,
		selection: 'text',
		focus: true,
	});
	await page.keyboard.press('ControlOrMeta+z');
	expect((await snapshot(editor)).doc).toEqual(before.doc);
});

for (const count of [1, 2]) {
	test(`이미지 선택에서 문자·화살표·Enter를 입력해도 ${count}장과 속성을 보존한다`, async ({ page }) => {
		const editor = await openDraft(page, [
			paragraph('before', 'before'),
			count === 1 ? image('image-0') : row(count),
			paragraph('after', 'after'),
		]);
		const before = await select(editor, 0, 0, 'after');
		await page.keyboard.press('Backspace');
		await page.keyboard.press('a');
		expect(await snapshot(editor)).toMatchObject({ doc: before.doc, selection: 'node', focus: true });
		for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) {
			await select(editor, 0, 0, 'after');
			await page.keyboard.press('Backspace');
			await page.keyboard.press(key);
			expect(await snapshot(editor)).toMatchObject({ doc: before.doc, focus: true });
		}
		await select(editor, 0, 0, 'after');
		await page.keyboard.press('Backspace');
		await page.keyboard.press('Enter');
		const [first, images, last] = before.doc;
		expect(await snapshot(editor)).toMatchObject({
			doc: [first, images, { type: 'paragraph', content: [], children: [] }, last],
			focus: true,
			offset: 0,
		});
	});
}

for (const key of ['Backspace', 'Delete'] as const) {
	test(`마지막 이미지에 ${key}를 입력하면 빈 문단 제거와 이미지 삭제를 각각 되돌린다`, async ({ page }) => {
		const editor = await openDraft(page, [image('image-0'), paragraph('after')]);
		const before = await select(editor, 0, 0, 'after');
		const [originalImage] = before.doc;

		await page.keyboard.press('Backspace');
		expect(await snapshot(editor)).toMatchObject({
			doc: [originalImage],
			selection: 'node',
			cursor: originalImage.id,
			focus: true,
		});

		await page.keyboard.press(key);
		const deleted = await snapshot(editor);
		expect(deleted).toMatchObject({
			doc: [{ type: 'paragraph', content: [], children: [] }],
			selection: 'text',
			offset: 0,
			focus: true,
		});

		await page.keyboard.press('ControlOrMeta+z');
		expect(await snapshot(editor)).toMatchObject({
			doc: [originalImage],
			selection: 'node',
			cursor: originalImage.id,
			focus: true,
		});
		await page.keyboard.press('ControlOrMeta+z');
		expect(await snapshot(editor)).toMatchObject({ doc: before.doc, cursor: 'after', offset: 0, focus: true });

		await page.keyboard.press('ControlOrMeta+Shift+z');
		expect(await snapshot(editor)).toMatchObject({ doc: [originalImage], focus: true });
		await page.keyboard.press('ControlOrMeta+Shift+z');
		expect(await snapshot(editor)).toMatchObject({ doc: deleted.doc, cursor: deleted.cursor, offset: 0, focus: true });
	});
}

test('이미지 첫 선택은 직전 타이핑과 삭제의 Undo 순서를 분리한다', async ({ page }) => {
	const editor = await openDraft(page, [image('image-0'), paragraph('after', 'after')]);
	const before = await select(editor, 0, 0, 'after');
	await page.keyboard.type('X');
	const typed = await select(editor, 0, 0, 'after');
	expect(typed.doc[1].content).toEqual(plain('Xafter'));
	await page.keyboard.press('Backspace');
	const selected = await snapshot(editor);
	expect(selected).toMatchObject({ cursor: 'image-0', selection: 'node' });
	await page.keyboard.press('Backspace');
	await page.keyboard.press('ControlOrMeta+z');
	expect((await snapshot(editor)).doc).toEqual(selected.doc);
	await page.keyboard.press('ControlOrMeta+z');
	expect((await snapshot(editor)).doc).toEqual(before.doc);
});

test('닫힌 제목 토글 뒤에서 Backspace를 누르면 인라인 서식을 보존한다', async ({ page }) => {
	const editor = await openDraft(page, [
		{ ...toggle('target', [paragraph('child', 'hidden')]), type: 'heading', props: { isToggleable: true, level: 2 } },
		{ id: 'source', type: 'paragraph', content: [{ type: 'text', text: 'bold', styles: { bold: true } }] },
	]);
	await setOpen(page, false);
	const before = await select(editor, 0, 0, 'source');
	await page.keyboard.press('Backspace');
	expect(await snapshot(editor)).toMatchObject({
		doc: [{ ...before.doc[0], content: [...plain('target'), { type: 'text', text: 'bold', styles: { bold: true } }] }],
		cursor: 'target',
		offset: 6,
	});
});

test('열린 토글의 마지막 코드 블록 뒤에서는 기존 Backspace 동작을 유지한다', async ({ page }) => {
	const editor = await openDraft(page, [
		toggle('target', [{ id: 'code', type: 'codeBlock', content: 'code', props: { language: 'text' } }]),
		paragraph('after', 'after'),
	]);
	await setOpen(page, true);
	const before = await select(editor, 0, 0, 'after');
	await page.keyboard.press('Backspace');
	expect((await snapshot(editor)).doc).toEqual(before.doc);
});

test('중첩 목록과 일반 제목 맨 앞의 Backspace는 문단으로 변환한다', async ({ page }) => {
	const editor = await openDraft(page, [
		{ ...paragraph('parent', 'parent'), children: [{ id: 'list', type: 'bulletListItem', content: 'list' }] },
		{ id: 'heading', type: 'heading', content: 'heading', props: { level: 2 } },
	]);
	await select(editor, 0, 0, 'list');
	await page.keyboard.press('Backspace');
	expect((await snapshot(editor)).doc[0].children).toMatchObject([
		{ id: 'list', type: 'paragraph', content: plain('list') },
	]);
	await select(editor, 0, 0, 'heading');
	await page.keyboard.press('Backspace');
	expect((await snapshot(editor)).doc[1]).toMatchObject({
		id: 'heading',
		type: 'paragraph',
		content: plain('heading'),
	});
});

test('이미지 뒤에서 텍스트를 선택하면 첫 Backspace가 선택 범위만 지운다', async ({ page }) => {
	const editor = await openDraft(page, [image('image-0'), paragraph('after', 'after')]);
	const before = await select(editor, 0, 2, 'after');
	await page.keyboard.press('Backspace');
	expect(await snapshot(editor)).toMatchObject({
		doc: [before.doc[0], { ...before.doc[1], content: plain('ter') }],
		cursor: 'after',
		offset: 0,
	});
});

test('이미지 뒤에서 한글 조합 중 Backspace가 이미지 선택을 시작하지 않는다', async ({ page }) => {
	const editor = await openDraft(page, [image('image-0'), paragraph('after')]);
	const before = await select(editor, 0, 0, 'after');
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Input.imeSetComposition', { text: '한', selectionStart: 1, selectionEnd: 1 });
	await expect.poll(() => editor.evaluate((instance) => instance.prosemirrorView.composing)).toBe(true);
	await page.keyboard.press('Backspace');
	await expect(page.locator('[data-id="after"] > .bn-block-content')).toHaveText('');
	const result = await snapshot(editor);
	expect(result).toMatchObject({ cursor: 'after', selection: 'text', focus: true });
	expect(result.doc[0]).toEqual(before.doc[0]);
});

test('키보드로 선택한 행 이미지를 드래그하면 선택한 이미지만 행 밖으로 이동한다', async ({ page }) => {
	const editor = await openDraft(page, [paragraph('before', 'before'), row(2), paragraph('after', 'after')]);
	const before = await select(editor, 0, 0, 'after');
	await page.keyboard.press('Backspace');
	expect(await snapshot(editor)).toMatchObject({ selection: 'node', cursor: 'image-1' });

	const source = page.locator('[data-id="image-1"] img');
	const target = page.locator('[data-id="before"] > .bn-block-content');
	const bounds = await target.boundingBox();
	expect(bounds).not.toBeNull();
	if (!bounds) return;
	await source.dragTo(target, { targetPosition: { x: bounds.width / 2, y: bounds.height * 0.2 }, steps: 10 });
	const [first, images, last] = before.doc;
	expect((await snapshot(editor)).doc).toEqual([
		images.children[1].children[0],
		first,
		images.children[0].children[0],
		last,
	]);
});

for (const key of ['Alt+Backspace', 'Meta+Backspace']) {
	test(`이미지 뒤에서 ${key}는 이미지 선택을 시작하지 않는다`, async ({ page }) => {
		const editor = await openDraft(page, [image('image-0'), paragraph('after', 'after')]);
		const before = await select(editor, 0, 0, 'after');
		await page.keyboard.press(key);
		expect(await snapshot(editor)).toMatchObject({ doc: before.doc, selection: 'text', cursor: 'after' });
	});
}

test('이미지 뒤의 여러 블록에 걸친 Delete는 선택 범위만 삭제한다', async ({ page }) => {
	const editor = await openDraft(page, [image('image-0'), paragraph('first', 'first'), paragraph('last', 'last')]);
	const before = await snapshot(editor);
	await editor.evaluate((instance) => {
		instance.focus();
		instance.setSelection('first', 'last');
	});
	await page.keyboard.press('Delete');
	expect((await snapshot(editor)).doc[0]).toEqual(before.doc[0]);
	expect((await snapshot(editor)).doc.slice(1)).toMatchObject([{ type: 'paragraph', content: [] }]);
});

for (const key of ['Backspace', 'Delete'] as const) {
	for (const stored of [null, 'false'] as const) {
		test(`R5 닫힌 토글에서 Enter와 ${key} 반복 (저장 상태 ${stored})`, async ({ page }) => {
			await page.addInitScript((value) => {
				if (value === null) localStorage.removeItem('toggle-target');
				else localStorage.setItem('toggle-target', value);
			}, stored);
			const editor = await openDraft(page, [toggle('target', [paragraph('child', 'hidden')])]);
			const targetWrapper = page.locator('.bn-block[data-id="target"] > .bn-block-content .bn-toggle-wrapper');
			const initial = await select(editor, 6);
			const storage = (id: string) => page.evaluate((blockId) => localStorage.getItem(`toggle-${blockId}`), id);
			for (let repeat = 0; repeat < 3; repeat++) {
				await select(editor, 6);
				await expect(targetWrapper).toHaveAttribute('data-show-children', 'false');
				expect(await storage('target')).toBe(stored);
				await page.keyboard.press('Enter');
				const entered = await snapshot(editor);
				const sibling = entered.doc[1];
				expect(entered).toMatchObject({
					doc: [initial.doc[0], { type: 'toggleListItem', children: [], content: [] }],
					cursor: sibling.id,
					offset: 0,
					focus: true,
				});
				const siblingWrapper = page.locator(
					`.bn-block[data-id="${sibling.id}"] > .bn-block-content .bn-toggle-wrapper`,
				);
				await expect(siblingWrapper).toHaveAttribute('data-show-children', 'false');
				expect(await storage(sibling.id)).toBeNull();
				if (key === 'Delete') await select(editor, 6);
				await page.keyboard.press(key);
				const converted = key === 'Backspace' ? await snapshot(editor) : undefined;
				if (converted) {
					expect(converted).toMatchObject({
						doc: [initial.doc[0], { id: sibling.id, type: 'paragraph', children: [], content: [] }],
						cursor: sibling.id,
						offset: 0,
						focus: true,
					});
					await expect(targetWrapper).toHaveAttribute('data-show-children', 'false');
					await page.keyboard.press('Backspace');
				}
				const removed = await snapshot(editor);
				expect.soft(removed).toMatchObject({ doc: initial.doc, cursor: 'target', offset: 6, focus: true });
				expect.soft(await targetWrapper.getAttribute('data-show-children')).toBe('false');
				expect.soft(await storage('target')).toBe(stored);

				await page.keyboard.press('ControlOrMeta+z');
				if (converted) {
					expect(await snapshot(editor)).toMatchObject({
						doc: converted.doc,
						cursor: sibling.id,
						offset: 0,
						focus: true,
					});
					await expect(targetWrapper).toHaveAttribute('data-show-children', 'false');
					await page.keyboard.press('ControlOrMeta+z');
				}
				expect((await snapshot(editor)).doc).toEqual(entered.doc);
				await expect(siblingWrapper).toHaveAttribute('data-show-children', 'false');
				await page.keyboard.press('ControlOrMeta+Shift+z');
				if (converted) {
					expect((await snapshot(editor)).doc).toEqual(converted.doc);
					await page.keyboard.press('ControlOrMeta+Shift+z');
				}
				expect((await snapshot(editor)).doc).toEqual(removed.doc);
				expect.soft(await targetWrapper.getAttribute('data-show-children')).toBe('false');
				expect.soft(await storage('target')).toBe(stored);
				if (
					repeat < 2 &&
					(removed.doc.length !== initial.doc.length || removed.cursor !== 'target' || removed.offset !== 6)
				) {
					await page.keyboard.press('ControlOrMeta+z');
					await page.keyboard.press('ControlOrMeta+z');
					await setOpen(page, false);
					await page.evaluate((value) => {
						if (value === null) localStorage.removeItem('toggle-target');
						else localStorage.setItem('toggle-target', value);
					}, stored);
				}
			}
		});
	}
}
