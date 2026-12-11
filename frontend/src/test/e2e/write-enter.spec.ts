import { expect, test } from '@playwright/test';

import type { Block, EditorHandle, Fixture } from './fixtures/write-editor';
import type { Page } from '@playwright/test';

import { openDraft, paragraph, plain, select, setOpen, snapshot } from './fixtures/write-editor';

const root = paragraph('root', 'before');
const after = paragraph('after', 'after');
const children = [
	paragraph('child-0', 'first'),
	{ id: 'child-1', type: 'toggleListItem' as const, content: 'nested', children: [paragraph('grandchild', 'deep')] },
	{ id: 'child-2', type: 'checkListItem' as const, content: 'done', props: { checked: true } },
];
const levels = [1, 2, 3] as const;
const toggleKinds = ['list', ...levels] as const;
const listTypes = ['bulletListItem', 'numberedListItem', 'checkListItem'] as const;
const listFixture = (type: (typeof listTypes)[number], childBlocks: Fixture) => {
	const item = { id: 'target', content: 'abcd', children: childBlocks };
	return type === 'checkListItem' ? { ...item, type, props: { checked: true } } : { ...item, type };
};

const toggle = (kind: (typeof toggleKinds)[number], content: string, childCount: number): Fixture[number] =>
	kind === 'list'
		? { id: 'target', type: 'toggleListItem', content, children: children.slice(0, childCount) }
		: {
				id: 'target',
				type: 'heading',
				props: { level: kind, isToggleable: true },
				content,
				children: children.slice(0, childCount),
			};

async function selectAcross(
	editor: EditorHandle,
	from: { id: string; offset: number },
	to: { id: string; offset: number },
) {
	await editor.evaluate(
		(instance, range) => {
			instance.focus();
			instance.setTextCursorPosition(range.from.id, 'start');
			const anchor = instance.prosemirrorState.selection.from + range.from.offset;
			instance.setTextCursorPosition(range.to.id, 'start');
			instance.transact((tr) => {
				const { selection } = tr;
				const textSelection = selection.constructor as typeof selection.constructor & {
					create: (doc: typeof tr.doc, anchor: number, head: number) => typeof selection;
				};
				tr.setSelection(textSelection.create(tr.doc, anchor, selection.from + range.to.offset));
			});
		},
		{ from, to },
	);
	return snapshot(editor);
}

const newBlock = (block: Block, content = '', props = block.props) => ({
	id: expect.any(String),
	type: block.type,
	props,
	content: plain(content),
	children: [],
});

async function enterAndUndo(
	page: Page,
	editor: EditorHandle,
	before: Awaited<ReturnType<typeof snapshot>>,
	expected: unknown[],
	cursor: string | ((doc: Block[]) => string),
	offset = 0,
) {
	await page.keyboard.press('Enter');
	const result = await snapshot(editor);
	expect(result.doc).toEqual(expected);
	expect(result).toMatchObject({
		focus: true,
		cursor: typeof cursor === 'string' ? cursor : cursor(result.doc),
		offset,
		anchor: offset,
	});
	await page.keyboard.press('ControlOrMeta+z');
	expect((await snapshot(editor)).doc).toEqual(before.doc);
}

for (const kind of toggleKinds) {
	for (const open of [false, true]) {
		for (const childCount of [0, 1, 3]) {
			const endCase = open ? 'B1' : 'B2';
			const middleCase = open ? 'B3' : 'B4';
			test(`${endCase}/${middleCase} 토글 ${kind}, 열림 ${open}, 자식 ${childCount}`, async ({ page }) => {
				const editor = await openDraft(page, [root, toggle(kind, 'abcd', childCount), after]);
				await setOpen(page, !open);
				await setOpen(page, open);
				for (const offset of [4, 2]) {
					await setOpen(page, open);
					const before = await select(editor, offset);
					const [first, target, last] = before.doc;
					const remainder = 'abcd'.slice(offset);
					const changed = { ...target, content: plain('abcd'.slice(0, offset)) };
					const expected = open
						? [first, { ...changed, children: [newBlock(first, remainder), ...target.children] }, last]
						: [first, changed, newBlock(target, remainder), last];
					await enterAndUndo(page, editor, before, expected, (doc) => (open ? doc[1].children[0].id : doc[2].id));
				}
			});
		}
	}

	for (const nested of [false, true]) {
		for (const childCount of [0, 3]) {
			test(`${childCount ? 'B6' : 'B5'} 빈 토글 ${kind}, 중첩 ${nested}, 자식 ${childCount}`, async ({ page }) => {
				const target = toggle(kind, '', childCount);
				const editor = await openDraft(page, nested ? [{ ...root, children: [target] }, after] : [root, target, after]);
				await setOpen(page, nested);
				const before = await select(editor, 0);
				const original = nested ? before.doc[0].children[0] : before.doc[1];
				const converted = { ...newBlock(before.doc.at(-1)!), id: original.id, children: original.children };
				const expected = nested
					? [{ ...before.doc[0], children: [converted] }, before.doc[1]]
					: [before.doc[0], converted, before.doc[2]];
				await enterAndUndo(page, editor, before, expected, 'target');
			});
		}
	}

	for (const open of [false, true]) {
		test(`B9/H5 토글 ${kind}, 열림 ${open}, 제목 맨 앞에서 원래 토글 유지`, async ({ page }) => {
			const editor = await openDraft(page, [root, toggle(kind, 'abcd', 3), after]);
			await setOpen(page, open);
			const before = await select(editor, 0);
			const [first, target, last] = before.doc;
			await enterAndUndo(
				page,
				editor,
				before,
				[first, newBlock(kind === 'list' ? target : first), target, last],
				'target',
			);
		});
	}
}

for (const type of listTypes) {
	test(`R1/R2 첫 자식이 같은 목록인 ${type} 끝·중간·맨 앞·선택`, async ({ page }) => {
		const targetFixture = listFixture(type, [{ ...listFixture(type, []), id: 'first-item' }, ...children]);
		const editor = await openDraft(page, [{ ...root, children: [targetFixture] }, after]);
		for (const [anchor, head] of [
			[4, 4],
			[2, 2],
			[0, 0],
			[2, 4],
			[4, 2],
			[0, 4],
			[4, 0],
		]) {
			const before = await select(editor, anchor, head);
			const offset = Math.min(anchor, head);
			const endsAtBlockEnd = Math.max(anchor, head) === 4;
			const [parent, last] = before.doc;
			const [target] = parent.children;
			const freshProps = type === 'checkListItem' ? { ...target.props, checked: false } : target.props;
			const expected = endsAtBlockEnd
				? [
						{ ...target, content: plain('abcd'.slice(0, offset)), children: [] },
						{ ...newBlock(target, '', freshProps), children: target.children },
					]
				: [newBlock(target, 'abcd'.slice(0, offset), freshProps), { ...target, content: plain('abcd'.slice(offset)) }];
			await enterAndUndo(page, editor, before, [{ ...parent, children: expected }, last], (doc) =>
				endsAtBlockEnd ? doc[0].children[1].id : 'target',
			);
		}
	});
}

for (const type of listTypes) {
	test(`B7b 첫 자식이 문단인 ${type} 끝 Enter`, async ({ page }) => {
		const parent = { ...root, children: [listFixture(type, children)] };
		const editor = await openDraft(page, [parent, after]);
		for (const [anchor, head] of [
			[4, 4],
			[4, 2],
		]) {
			const before = await select(editor, anchor, head);
			const [first, last] = before.doc;
			const [target] = first.children;
			const freshProps = type === 'checkListItem' ? { ...target.props, checked: false } : target.props;
			await enterAndUndo(
				page,
				editor,
				before,
				[
					{
						...first,
						children: [
							{ ...target, content: plain('abcd'.slice(0, head)), children: [] },
							{ ...newBlock(target, '', freshProps), children: target.children },
						],
					},
					last,
				],
				(doc) => doc[0].children[1].id,
			);
		}
	});
}

test('B7b 첫 자식이 다른 목록이면 새 형제로 자식을 옮긴다', async ({ page }) => {
	const editor = await openDraft(page, [
		root,
		listFixture('bulletListItem', [children[2], ...children.slice(0, 2)]),
		after,
	]);
	const before = await select(editor, 4);
	const [first, target, last] = before.doc;
	await enterAndUndo(
		page,
		editor,
		before,
		[first, { ...target, children: [] }, { ...newBlock(target), children: target.children }, last],
		(doc) => doc[2].id,
	);
});

for (const level of levels) {
	test(`H1/H2/H3/H4 제목 ${level} 끝·중간·맨 앞·역방향 선택`, async ({ page }) => {
		const editor = await openDraft(page, [
			root,
			{ id: 'target', type: 'heading', props: { level }, content: 'abcd' },
			after,
		]);
		for (const [anchor, head] of [
			[4, 4],
			[2, 2],
			[0, 0],
			[3, 1],
		]) {
			const before = await select(editor, anchor, head);
			const [first, target, last] = before.doc;
			const start = Math.min(anchor, head);
			const end = Math.max(anchor, head);
			const expected =
				start === 0
					? [first, newBlock(first), target, last]
					: [first, { ...target, content: plain('abcd'.slice(0, start)) }, newBlock(first, 'abcd'.slice(end)), last];
			await enterAndUndo(page, editor, before, expected, (doc) => (start === 0 ? 'target' : doc[2].id));
		}
	});
}

test('B10 열린 토글의 역방향 부분 선택과 전체 선택', async ({ page }) => {
	const editor = await openDraft(page, [root, toggle('list', 'abcd', 3), after]);
	await setOpen(page, true);
	const partial = await select(editor, 3, 1);
	const [first, target, last] = partial.doc;
	await enterAndUndo(
		page,
		editor,
		partial,
		[first, { ...target, content: plain('a'), children: [newBlock(first, 'd'), ...target.children] }, last],
		(doc) => doc[1].children[0].id,
	);
	const full = await select(editor, 0, 4);
	await enterAndUndo(
		page,
		editor,
		full,
		[first, { ...target, content: [], children: [newBlock(first), ...target.children] }, last],
		(doc) => doc[1].children[0].id,
	);
});

for (const kind of toggleKinds) {
	for (const open of kind === 'list' ? [false] : [false, true]) {
		test(`B10 토글 ${kind}, 열림 ${open}, 부분·전체·역방향 선택`, async ({ page }) => {
			const editor = await openDraft(page, [root, toggle(kind, 'abcd', 3), after]);
			for (const [anchor, head] of [
				[1, 3],
				[3, 1],
				[0, 4],
				[4, 0],
			]) {
				await setOpen(page, open);
				const before = await select(editor, anchor, head);
				const [first, target, last] = before.doc;
				const full = Math.abs(head - anchor) === 4;
				const trimmed = { ...target, content: plain(full ? '' : 'a') };
				const expected = open
					? [first, { ...trimmed, children: [newBlock(first, full ? '' : 'd'), ...target.children] }, last]
					: [first, trimmed, newBlock(target, full ? '' : 'd'), last];
				await enterAndUndo(page, editor, before, expected, (doc) => (open ? doc[1].children[0].id : doc[2].id));
			}
		});
	}
}

for (const type of listTypes) {
	test(`B10 자식 있는 ${type} 부분·전체·역방향 선택`, async ({ page }) => {
		const editor = await openDraft(page, [root, listFixture(type, children), after]);
		for (const [anchor, head] of [
			[1, 3],
			[3, 1],
			[0, 4],
			[4, 0],
		]) {
			const before = await select(editor, anchor, head);
			const [first, item, last] = before.doc;
			const freshProps = type === 'checkListItem' ? { ...item.props, checked: false } : item.props;
			const full = Math.abs(head - anchor) === 4;
			const expected = full
				? [
						first,
						{ ...item, content: [], children: [] },
						{ ...newBlock(item, '', freshProps), children: item.children },
						last,
					]
				: [first, newBlock(item, 'a', freshProps), { ...item, content: plain('d') }, last];
			await enterAndUndo(page, editor, before, expected, (doc) => (full ? doc[2].id : 'target'));
		}
	});
}

for (const key of ['Enter', 'Backspace', 'Delete']) {
	test(`B11 닫힌 토글에서 다음 문단까지 선택한 뒤 ${key}를 눌러도 숨은 자식 유지`, async ({ page }) => {
		const editor = await openDraft(page, [root, toggle('list', 'abcd', 1), after]);
		await setOpen(page, false);
		const before = await selectAcross(editor, { id: 'target', offset: 2 }, { id: 'after', offset: 2 });
		const [first, target, last] = before.doc;
		expect(before).toMatchObject({ focus: true, cursor: 'target', offset: 2, anchor: 2 });
		await page.keyboard.press(key);
		const result = await snapshot(editor);
		expect(result.doc.find((block) => block.id === target.id)?.children).toEqual(target.children);
		expect(result.doc).toEqual([
			first,
			{ ...target, content: plain('ab') },
			key === 'Enter'
				? { ...target, id: last.id, content: plain('ter'), children: [] }
				: { ...last, content: plain('ter') },
		]);
		if (key === 'Enter') await expectClosedToggle(page, last.id);
		expect(result).toMatchObject({
			focus: true,
			cursor: key === 'Enter' ? 'after' : 'target',
			offset: key === 'Enter' ? 0 : 2,
		});
		await page.keyboard.press('ControlOrMeta+z');
		expect((await snapshot(editor)).doc).toEqual(before.doc);
	});
}

test('B11 역방향 선택이 중첩된 닫힌 토글 전체를 지나도 제목과 자식의 계층을 유지한다', async ({ page }) => {
	const editor = await openDraft(page, [
		{ ...root, children: [paragraph('selected', 'visible'), toggle(2, 'abcd', 3)] },
		after,
	]);
	await setOpen(page, false);
	const before = await selectAcross(editor, { id: 'after', offset: 2 }, { id: 'root', offset: 2 });
	const [first, last] = before.doc;
	const [, target] = first.children;
	await enterAndUndo(
		page,
		editor,
		before,
		[
			{ ...first, content: plain('be'), children: [{ ...target, content: [] }] },
			{ ...last, content: plain('ter') },
		],
		'after',
	);
});

test('B11 닫힌 토글 제목에서 끝난 선택은 토글 ID와 숨은 자식을 유지한다', async ({ page }) => {
	const editor = await openDraft(page, [root, toggle('list', 'abcd', 1), after]);
	await setOpen(page, false);
	const before = await selectAcross(editor, { id: 'root', offset: 2 }, { id: 'target', offset: 2 });
	const [first, target, last] = before.doc;
	await enterAndUndo(
		page,
		editor,
		before,
		[{ ...first, content: plain('be') }, { ...target, content: plain('cd') }, last],
		'target',
	);
});

test('B11 코드에서 열 내부의 닫힌 토글을 가로질러도 숨은 자식과 열을 유지한다', async ({ page }) => {
	const editor = await openDraft(page, [
		{ id: 'code', type: 'codeBlock', props: { language: 'text' }, content: 'abcd' },
		{
			id: 'columns',
			type: 'columnList',
			children: [
				{ id: 'column-left', type: 'column', props: { width: 1 }, children: [toggle('list', 'abcd', 1)] },
				{
					id: 'column-right',
					type: 'column',
					props: { width: 1 },
					children: [paragraph('selected', 'visible')],
				},
			],
		},
		after,
	]);
	await setOpen(page, false);
	const before = await selectAcross(editor, { id: 'code', offset: 2 }, { id: 'after', offset: 2 });
	const [code, columns, last] = before.doc;
	const [left, right] = columns.children;
	const [target] = left.children;
	await enterAndUndo(
		page,
		editor,
		before,
		[
			{ ...code, content: plain('ab') },
			{
				...columns,
				children: [
					{ ...left, children: [{ ...target, content: [] }] },
					{ ...right, children: [newBlock(right.children[0])] },
				],
			},
			{ ...last, content: plain('ter') },
		],
		'after',
	);
});

test('B3/H5 제목 토글 분리에서 굵게와 링크 서식을 유지한다', async ({ page }) => {
	const marked = { type: 'text' as const, text: 'ab', styles: { bold: true as const } };
	const link = { type: 'link' as const, href: 'https://example.com', content: [{ ...marked, text: 'cd' }] };
	const editor = await openDraft(page, [
		root,
		{ id: 'target', type: 'heading', props: { isToggleable: true, level: 2 }, content: [marked, link], children },
		after,
	]);
	await setOpen(page, true);
	const before = await select(editor, 3);
	const [first, target, last] = before.doc;
	await enterAndUndo(
		page,
		editor,
		before,
		[
			first,
			{
				...target,
				content: [marked, { ...link, content: [{ ...marked, text: 'c' }] }],
				children: [
					{ ...newBlock(first), content: [{ ...link, content: [{ ...marked, text: 'd' }] }] },
					...target.children,
				],
			},
			last,
		],
		(doc) => doc[1].children[0].id,
	);
});

test('대상 토글 상태를 중첩 토글이나 오래된 저장값과 구분한다', async ({ page }) => {
	const editor = await openDraft(page, [root, toggle('list', 'abcd', 3), after]);
	await setOpen(page, true);
	await page.evaluate(() => localStorage.setItem('toggle-target', 'false'));
	const before = await select(editor, 4);
	const [first, target, last] = before.doc;
	await enterAndUndo(
		page,
		editor,
		before,
		[first, { ...target, children: [newBlock(first), ...target.children] }, last],
		(doc) => doc[1].children[0].id,
	);
});

for (const stored of [null, 'false', 'true']) {
	test(`렌더된 토글 상태를 읽을 수 없을 때 저장값 ${stored} 처리`, async ({ page }) => {
		const editor = await openDraft(page, [root, toggle('list', 'abcd', 3), after]);
		await setOpen(page, true);
		const before = await select(editor, 4);
		await editor.evaluate((instance, value) => {
			if (value === null) localStorage.removeItem('toggle-target');
			else localStorage.setItem('toggle-target', value);
			const view = instance.prosemirrorView;
			const nodeDOM = view.nodeDOM.bind(view);
			view.nodeDOM = (pos) => {
				const node = nodeDOM(pos);
				if (node instanceof HTMLElement && node.querySelector('.bn-toggle-wrapper')) {
					view.nodeDOM = nodeDOM;
					return null;
				}
				return node;
			};
		}, stored);
		const [first, target, last] = before.doc;
		const expected =
			stored === 'true'
				? [first, { ...target, children: [newBlock(first), ...target.children] }, last]
				: [first, target, newBlock(target), last];
		await enterAndUndo(page, editor, before, expected, (doc) =>
			stored === 'true' ? doc[1].children[0].id : doc[2].id,
		);
	});
}

test('추가 버튼으로 첫 자식을 만든 직후 열린 토글 안에 문단을 삽입한다', async ({ page }) => {
	const editor = await openDraft(page, [root, toggle('list', 'abcd', 0), after]);
	await setOpen(page, true);
	await page.locator('.bn-block[data-id="target"] .bn-toggle-add-block-button').click();
	const before = await select(editor, 4);
	const [first, target, last] = before.doc;
	expect(target.children).toHaveLength(1);
	await enterAndUndo(
		page,
		editor,
		before,
		[first, { ...target, children: [newBlock(first), ...target.children] }, last],
		(doc) => doc[1].children[0].id,
	);
});

test('마지막 자식 추가를 Undo한 뒤의 토글 상태로 다음 Enter를 처리한다', async ({ page }) => {
	const editor = await openDraft(page, [root, toggle('list', 'abcd', 0), after]);
	await setOpen(page, true);
	const before = await select(editor, 4);
	const [first, target, last] = before.doc;
	await enterAndUndo(
		page,
		editor,
		before,
		[first, { ...target, children: [newBlock(first)] }, last],
		(doc) => doc[1].children[0].id,
	);
	const wrapper = page.locator('.bn-block[data-id="target"] > .bn-block-content .bn-toggle-wrapper');
	await expect(wrapper).toHaveAttribute('data-show-children', 'false');
	const closed = await select(editor, 4);
	await enterAndUndo(page, editor, closed, [first, target, newBlock(target), last], (doc) => doc[2].id);
});

test('Enter 앞뒤의 연속 타이핑과 블록 분리를 한 단계씩 되돌린다', async ({ page }) => {
	const editor = await openDraft(page, [
		root,
		{ id: 'target', type: 'heading', props: { level: 2 }, content: 'ad' },
		after,
	]);
	const initial = await select(editor, 1);
	await page.keyboard.type('bc');
	const typed = await snapshot(editor);
	expect(typed.doc[1].content).toEqual(plain('abcd'));
	await page.keyboard.press('Enter');
	const entered = await snapshot(editor);
	expect(entered.doc[1].content).toEqual(plain('abc'));
	expect(entered.doc[2].content).toEqual(plain('d'));
	await page.keyboard.type('ef');
	expect((await snapshot(editor)).doc[2].content).toEqual(plain('efd'));
	for (const doc of [entered.doc, typed.doc, initial.doc]) {
		await page.keyboard.press('ControlOrMeta+z');
		expect((await snapshot(editor)).doc).toEqual(doc);
	}
});

for (const type of listTypes) {
	test(`자식 없는 ${type} 끝 Enter와 최상위 빈 항목 변환`, async ({ page }) => {
		const editor = await openDraft(page, [root, listFixture(type, []), after]);
		const before = await select(editor, 4);
		const [first, target, last] = before.doc;
		await page.keyboard.press('Enter');
		const split = await snapshot(editor);
		const newProps = type === 'checkListItem' ? { ...target.props, checked: false } : target.props;
		expect(split.doc).toEqual([first, target, newBlock(target, '', newProps), last]);
		expect(split).toMatchObject({ focus: true, cursor: split.doc[2].id, offset: 0 });
		await enterAndUndo(
			page,
			editor,
			split,
			[first, target, { ...newBlock(first), id: split.doc[2].id }, last],
			split.doc[2].id,
		);
		expect(await snapshot(editor)).toMatchObject({ focus: true, cursor: split.doc[2].id, offset: 0, anchor: 0 });
	});
}

test('이미지 행 앞뒤 문단의 Enter에서 열과 이미지 구조를 유지한다', async ({ page }) => {
	const imageRow: Fixture[number] = {
		id: 'images',
		type: 'columnList',
		children: ['left', 'right'].map((id) => ({
			id: `column-${id}`,
			type: 'column',
			props: { width: 1 },
			children: [
				{
					id: `image-${id}`,
					type: 'image',
					props: { name: id, url: '', caption: '', showPreview: true },
				},
			],
		})),
	};
	const editor = await openDraft(page, [root, imageRow, after]);
	const beforeRow = await select(editor, 6, 6, 'root');
	const [first, row, last] = beforeRow.doc;
	await enterAndUndo(page, editor, beforeRow, [first, newBlock(first), row, last], (doc) => doc[1].id);

	const afterRow = await select(editor, 0, 0, 'after');
	await enterAndUndo(page, editor, afterRow, [first, row, newBlock(first), last], 'after');
});

for (const offset of [0, 2, 4]) {
	test(`R1 Tab으로 들여쓴 문단의 Enter에서 자식 위치를 유지한다 (Enter 위치 ${offset})`, async ({ page }) => {
		const editor = await openDraft(page, [root, paragraph('target', 'abcd'), paragraph('child', 'child'), after]);
		await select(editor, 0, 0, 'child');
		await page.keyboard.press('Tab');
		const before = await select(editor, offset);
		const [first, target, last] = before.doc;
		expect(target.children.map((child) => child.id)).toEqual(['child']);

		const expected =
			offset === 4
				? [first, { ...target, children: [] }, { ...newBlock(target), children: target.children }, last]
				: [first, newBlock(target, 'abcd'.slice(0, offset)), { ...target, content: plain('abcd'.slice(offset)) }, last];
		await enterAndUndo(page, editor, before, expected, (doc) => (offset === 4 ? doc[2].id : target.id));
	});
}

async function expectClosedToggle(page: Page, id: string) {
	const wrapper = page.locator(`.bn-block[data-id="${id}"] > .bn-block-content .bn-toggle-wrapper`);
	await expect(wrapper).toHaveAttribute('data-show-children', 'false');
}

for (const layout of ['no-children', 'nested', 'columns'] as const) {
	test(`R3 닫힌 토글에서 시작한 역방향 선택의 오른쪽 끝을 형제 토글로 유지한다 (${layout})`, async ({ page }) => {
		const target = toggle(layout === 'nested' ? 2 : 'list', 'abcd', layout === 'no-children' ? 0 : 1);
		const fixture: Fixture =
			layout === 'columns'
				? [
						{
							id: 'columns',
							type: 'columnList',
							children: [
								{ id: 'left', type: 'column', props: { width: 1 }, children: [target] },
								{ id: 'right', type: 'column', props: { width: 1 }, children: [after, paragraph('keep', 'keep')] },
							],
						},
					]
				: layout === 'nested'
					? [{ ...root, children: [target] }, after]
					: [target, after];
		const editor = await openDraft(page, fixture);
		await setOpen(page, false);
		const before = await selectAcross(editor, { id: 'after', offset: 2 }, { id: 'target', offset: 2 });
		const [first] = before.doc;
		const original =
			layout === 'columns' ? first.children[0].children[0] : layout === 'nested' ? first.children[0] : first;
		const siblings = [
			{ ...original, content: plain('ab') },
			{ ...original, id: 'after', content: plain('ter'), children: [] },
		];
		const expected =
			layout === 'columns'
				? [
						{
							...first,
							children: [
								{ ...first.children[0], children: siblings },
								{ ...first.children[1], children: first.children[1].children.slice(1) },
							],
						},
					]
				: layout === 'nested'
					? [{ ...first, children: siblings }]
					: siblings;
		await page.keyboard.press('Enter');
		expect(await snapshot(editor)).toMatchObject({ doc: expected, cursor: 'after', offset: 0, focus: true });
		await expectClosedToggle(page, 'target');
		await expectClosedToggle(page, 'after');
		await page.keyboard.press('ControlOrMeta+z');
		expect((await snapshot(editor)).doc).toEqual(before.doc);
	});
}

test('R4 토글 하위 안내는 유일한 빈 문단에 표시되고 추가 빈 줄은 포커스될 때만 자리 표시를 보인다', async ({
	page,
}) => {
	const editor = await openDraft(page, [{ ...toggle('list', 'abcd', 0), children: [paragraph('empty')] }]);
	await setOpen(page, true);
	await select(editor, 4);
	const guideContent = (id: string) =>
		page
			.locator(`.bn-block[data-id="${id}"] > .bn-block-content`)
			.evaluate((element) => getComputedStyle(element, '::after').content);
	const guide = '마크다운 단축 문법을 사용할 수 있습니다.';
	expect(await guideContent('empty')).toContain(guide);
	await select(editor, 0, 0, 'empty');
	await page.keyboard.press('Enter');
	const { cursor } = await snapshot(editor);
	expect(cursor).not.toBe('empty');
	expect(await guideContent(cursor)).toContain(guide);
	await select(editor, 4);
	expect(await guideContent('empty')).not.toContain(guide);
	expect(await guideContent(cursor)).not.toContain(guide);
});

test('#920 자식 없는 문단 맨 앞 Enter는 원래 문단의 ID와 내용을 유지한다', async ({ page }) => {
	const editor = await openDraft(page, [root, paragraph('target', 'abcd'), after]);
	const before = await select(editor, 0);
	const [first, target, last] = before.doc;
	await enterAndUndo(page, editor, before, [first, newBlock(first), target, last], target.id);
});

test('#920 자식 있는 빈 문단의 Enter도 기존 자식의 부모를 유지한다', async ({ page }) => {
	const editor = await openDraft(page, [{ ...paragraph('target'), children }, after]);
	const before = await select(editor, 0);
	const [target, last] = before.doc;
	await enterAndUndo(
		page,
		editor,
		before,
		[{ ...target, children: [newBlock(last), ...target.children] }, last],
		(doc) => doc[0].children[0].id,
	);
});

const styledParagraph: Fixture[number] = {
	...paragraph('target'),
	props: { textAlignment: 'right', textColor: 'red', backgroundColor: 'yellow' },
	content: [
		{ type: 'text', text: 'ab', styles: { bold: true } },
		{ type: 'text', text: 'cd', styles: { italic: true } },
	],
	children,
};

for (const [anchor, head] of [
	[2, 2],
	[3, 1],
	[0, 2],
	[2, 4],
	[4, 2],
	[0, 4],
	[4, 0],
]) {
	test(`R1/R2 서식 있는 문단의 Enter가 자식과 남은 서식을 유지한다 (${anchor}→${head})`, async ({ page }) => {
		const editor = await openDraft(page, [{ ...root, children: [styledParagraph] }, after]);
		const before = await select(editor, anchor, head);
		const [parent, last] = before.doc;
		const [target] = parent.children;
		const from = Math.min(anchor, head);
		const to = Math.max(anchor, head);
		const prefix = from ? [{ type: 'text', text: 'ab'.slice(0, from), styles: { bold: true } }] : [];
		const suffix = to < 4 ? [{ type: 'text', text: 'cd'.slice(to - 2), styles: { italic: true } }] : [];
		const expected =
			to === 4
				? [
						{ ...target, content: prefix, children: [] },
						{ ...newBlock(parent), children: target.children },
					]
				: [from ? { ...newBlock(target), content: prefix } : newBlock(parent), { ...target, content: suffix }];
		await enterAndUndo(page, editor, before, [{ ...parent, children: expected }, last], (doc) =>
			to === 4 ? doc[0].children[1].id : target.id,
		);
	});
}

for (const offset of [0, 2, 4]) {
	test(`#920 인용에서 Enter가 원래 인용의 ID와 자식을 유지한다 (Enter 위치 ${offset})`, async ({ page }) => {
		const editor = await openDraft(page, [{ ...styledParagraph, type: 'quote' }, after]);
		const before = await select(editor, offset);
		const [target, last] = before.doc;
		const expected =
			offset === 4
				? [{ ...target, children: [newBlock(last), ...target.children] }, last]
				: [
						offset
							? { ...newBlock(target), content: [{ type: 'text', text: 'ab', styles: { bold: true } }] }
							: newBlock(last),
						offset ? { ...target, content: [{ type: 'text', text: 'cd', styles: { italic: true } }] } : target,
						last,
					];
		await enterAndUndo(page, editor, before, expected, (doc) => (offset === 4 ? doc[0].children[0].id : target.id));
	});
}

test('#920 자식 없는 인용 끝 Enter는 다음 형제 문단을 만든다', async ({ page }) => {
	const editor = await openDraft(page, [{ id: 'target', type: 'quote', content: 'abcd' }, after]);
	const before = await select(editor, 4);
	const [target, last] = before.doc;
	await enterAndUndo(page, editor, before, [target, newBlock(last), last], (doc) => doc[1].id);
});

test('문단 끝·중간 Enter와 코드 내 Enter의 기본 동작', async ({ page }) => {
	const editor = await openDraft(page, [
		root,
		paragraph('target', 'abcd'),
		{ id: 'code', type: 'codeBlock', props: { language: 'text' }, content: 'xy' },
	]);
	for (const offset of [4, 2]) {
		const before = await select(editor, offset);
		const [first, target, code] = before.doc;
		await enterAndUndo(
			page,
			editor,
			before,
			[first, { ...target, content: plain('abcd'.slice(0, offset)) }, newBlock(target, 'abcd'.slice(offset)), code],
			(doc) => doc[2].id,
		);
	}
	const before = await select(editor, 1, 1, 'code');
	const [first, target, code] = before.doc;
	await enterAndUndo(page, editor, before, [first, target, { ...code, content: plain('x\ny') }], 'code', 2);
});

test('제목 안 슬래시 메뉴 Enter는 메뉴 선택으로 처리한다', async ({ page }) => {
	const editor = await openDraft(page, [root, { id: 'target', type: 'heading', props: { level: 2 } }, after]);
	await select(editor, 0);
	await page.keyboard.type('/코드');
	await expect(page.getByRole('option', { name: /코드 블록/ })).toBeVisible();
	await page.keyboard.press('Enter');
	const result = await snapshot(editor);
	expect(result.doc.map((block) => block.type)).toEqual(['paragraph', 'codeBlock', 'paragraph']);
	expect(result).toMatchObject({ cursor: 'target', focus: true, offset: 0 });
});

test('제목 편집 중 한글 조합 Enter와 Shift+Enter를 유지한다', async ({ page }) => {
	const editor = await openDraft(page, [
		root,
		{ id: 'target', type: 'heading', props: { level: 2 }, content: 'a' },
		after,
	]);
	await select(editor, 1);
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Input.imeSetComposition', { text: '한', selectionStart: 1, selectionEnd: 1 });
	await expect.poll(() => editor.evaluate((instance) => instance.prosemirrorView.composing)).toBe(true);
	await page.keyboard.press('Enter');
	await cdp.send('Input.insertText', { text: '한' });
	await expect.poll(() => editor.evaluate((instance) => instance.prosemirrorView.composing)).toBe(false);
	const composed = await snapshot(editor);
	expect(composed.doc.map((block) => block.type)).toEqual(['paragraph', 'heading', 'paragraph']);
	expect(composed.doc[1].content).toEqual(plain('a한'));
	expect(composed).toMatchObject({ cursor: 'target', focus: true, offset: 2 });
	await page.keyboard.press('Shift+Enter');
	const softBreak = await snapshot(editor);
	expect(softBreak.doc.map((block) => block.type)).toEqual(['paragraph', 'heading', 'paragraph']);
	expect(softBreak.doc[1].content).toEqual(plain('a한\n'));
});

for (const kind of toggleKinds) {
	for (const hasFollowingChild of [false, true]) {
		const condition = hasFollowingChild ? 'E2 중간' : 'E1 마지막';
		test(`#913 ${condition} 빈 문단 Enter는 열린 토글 ${kind} 안에 다음 문단을 만든다`, async ({ page }) => {
			const editor = await openDraft(page, [
				root,
				{
					...toggle(kind, 'toggle', 0),
					children: [
						paragraph('previous', 'previous child'),
						paragraph('empty'),
						...(hasFollowingChild ? children : []),
					],
				},
				after,
			]);
			await setOpen(page, true);
			const before = await select(editor, 0, 0, 'empty');
			const [first, target, last] = before.doc;
			await enterAndUndo(
				page,
				editor,
				before,
				[
					first,
					{ ...target, children: [...target.children.slice(0, 2), newBlock(first), ...target.children.slice(2)] },
					last,
				],
				(doc) => doc[1].children[2].id,
			);
		});
	}

	test(`#913 E3 토글 ${kind} 안의 빈 문단에서 Shift+Tab은 한 단계 내어쓴다`, async ({ page }) => {
		const editor = await openDraft(page, [
			root,
			{ ...toggle(kind, 'toggle', 0), children: [paragraph('previous', 'previous child'), paragraph('empty')] },
			after,
		]);
		await setOpen(page, true);
		const before = await select(editor, 0, 0, 'empty');
		const [first, target, last] = before.doc;
		await page.keyboard.press('Shift+Tab');
		expect(await snapshot(editor)).toEqual({
			doc: [first, { ...target, children: target.children.slice(0, 1) }, target.children[1], last],
			focus: true,
			cursor: 'empty',
			selection: 'text',
			offset: 0,
			anchor: 0,
		});
		await page.keyboard.press('ControlOrMeta+z');
		expect((await snapshot(editor)).doc).toEqual(before.doc);
	});
}

for (const type of listTypes) {
	test(`#913 E4 빈 중첩 ${type} Enter는 같은 타입으로 한 단계 내어쓴다`, async ({ page }) => {
		const empty = { ...listFixture(type, []), id: 'empty', content: '' };
		const editor = await openDraft(page, [root, listFixture(type, [empty]), after]);
		const before = await select(editor, 0, 0, 'empty');
		const [first, target, last] = before.doc;
		await enterAndUndo(page, editor, before, [first, { ...target, children: [] }, target.children[0], last], 'empty');
	});

	test(`#913 E4 세 단계 빈 ${type} Enter는 자식과 뒤따르는 형제 순서를 보존한다`, async ({ page }) => {
		const empty = { ...listFixture(type, children), id: 'empty', content: '' };
		const editor = await openDraft(page, [
			{ ...root, children: [listFixture('bulletListItem', [paragraph('previous', 'previous'), empty, after])] },
			paragraph('last', 'last'),
		]);
		const before = await select(editor, 0, 0, 'empty');
		const [first, last] = before.doc;
		const [target] = first.children;
		const [previous, item, following] = target.children;
		await enterAndUndo(
			page,
			editor,
			before,
			[
				{
					...first,
					children: [
						{ ...target, children: [previous] },
						{ ...item, children: [...item.children, following] },
					],
				},
				last,
			],
			'empty',
		);
	});

	test(`#913 E5 최상위 빈 ${type} Enter는 같은 위치에서 문단으로 변환한다`, async ({ page }) => {
		const editor = await openDraft(page, [root, { ...listFixture(type, []), content: '' }, after]);
		const before = await select(editor, 0);
		const [first, target, last] = before.doc;
		await enterAndUndo(page, editor, before, [first, { ...newBlock(first), id: target.id }, last], 'target');
	});
}

test('#913 E6 목록 아래 유일한 빈 문단 Enter의 기존 내어쓰기를 유지한다', async ({ page }) => {
	const editor = await openDraft(page, [root, listFixture('bulletListItem', [paragraph('empty')]), after]);
	const before = await select(editor, 0, 0, 'empty');
	const [first, target, last] = before.doc;
	await enterAndUndo(page, editor, before, [first, { ...target, children: [] }, target.children[0], last], 'empty');
});

test('B12 하위 블록에서 버튼으로 토글을 접으면 제목 끝 Enter가 형제 토글을 만든다', async ({ page }) => {
	const editor = await openDraft(page, [toggle('list', 'abcd', 3)]);
	await setOpen(page, true);
	await select(editor, 1, 1, 'child-1');
	await setOpen(page, false);
	const before = await snapshot(editor);
	expect(before).toMatchObject({ cursor: 'target', offset: 4 });
	const [target] = before.doc;
	await enterAndUndo(page, editor, before, [target, newBlock(target)], (doc) => doc[1].id);
});
