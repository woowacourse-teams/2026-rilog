import { expect, test } from '@playwright/test';

import type { Page } from '@playwright/test';

import { RELEASE_NOTE_STORAGE_KEY } from '@/features/release-notes/model/release-note-storage';
import { getLatestReleaseNote, RELEASE_NOTES } from '@/features/release-notes/model/release-notes';

import { createFeedPaginationFixture } from '../../../test-harness/feed-pagination-fixture';

const prepareFeed = async (page: Page) => {
	const note = getLatestReleaseNote(RELEASE_NOTES);
	if (note) {
		await page.addInitScript(({ key, id }) => localStorage.setItem(key, id), {
			key: RELEASE_NOTE_STORAGE_KEY,
			id: note.id,
		});
	}
	const clientFeedPages: number[] = [];
	const unexpectedRequests: string[] = [];
	await page.route('https://api.rilog.test/**', async (route) => {
		const url = new URL(route.request().url());
		if (['/v1/feeds/posts', '/v1/feeds/trending/posts'].includes(url.pathname)) {
			clientFeedPages.push(Number(url.searchParams.get('page')));
			const fixture = createFeedPaginationFixture(url);
			await route.fulfill({ status: fixture.status, json: fixture.body });
		} else if (url.pathname === '/v1/posts/count') {
			await route.fulfill({ json: { status: 200, message: 'OK', data: { totalPostsCount: 27 } } });
		} else if (url.pathname === '/v1/auth/token/refresh') {
			await route.fulfill({ status: 401 });
		} else {
			unexpectedRequests.push(url.pathname);
			await route.abort();
		}
	});
	return { clientFeedPages, unexpectedRequests };
};

const focusNextFeedPage = async (page: Page) => {
	const next = page.getByRole('link', { name: '다음 페이지', exact: true });
	await page.locator('#post-feed-content article a').first().focus();
	await page.keyboard.press('Shift+Tab');
	await expect(next).toBeFocused();
	return next;
};

const expectMetadata = async (page: Page, canonicalPath: string, noindex = false) => {
	await expect
		.poll(() =>
			page.locator('link[rel="canonical"]').evaluateAll((links) => links.map((link) => link.getAttribute('href'))),
		)
		.toEqual([`https://www.rilog.kr${canonicalPath}`]);
	await expect
		.poll(() =>
			page
				.locator('meta[name="robots"]')
				.evaluateAll((elements) =>
					elements.some((element) => /\bnoindex\b/.test(element.getAttribute('content') ?? '')),
				),
		)
		.toBe(noindex);
};

test('JavaScript 없이 두 페이지의 SSR에서 서로 다른 글과 실제 다음 링크를 찾는다', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
	try {
		const page = await context.newPage();
		const firstResponse = await page.goto('/feeds');
		expect(firstResponse?.status()).toBe(200);
		const firstLinks = await page
			.locator('#post-feed-content article a[href*="/posts/"]')
			.evaluateAll((elements) => elements.map((element) => element.getAttribute('href')));
		expect(firstLinks).toHaveLength(12);
		const next = page.locator('#post-feed-content nav a').filter({ hasText: '다음 페이지' });
		await expect(next).toHaveAttribute('href', '/feeds?page=2');
		await expectMetadata(page, '/feeds');

		const secondResponse = await page.goto('/feeds?page=2');
		expect(secondResponse?.status()).toBe(200);
		const secondLinks = await page
			.locator('#post-feed-content article a[href*="/posts/"]')
			.evaluateAll((elements) => elements.map((element) => element.getAttribute('href')));
		expect(secondLinks).toHaveLength(12);
		expect(new Set([...firstLinks, ...secondLinks]).size).toBe(24);
		await expectMetadata(page, '/feeds?page=2');
		await expect(page.locator('#post-feed-content nav a').filter({ hasText: '이전 페이지' })).toHaveAttribute(
			'href',
			'/feeds',
		);

		await page.goto('/feeds?page=1&order=trending');
		await expectMetadata(page, '/feeds');
	} finally {
		await context.close();
	}
});

test('기본 피드의 탐색은 Tab 포커스에만 나타나고 글 카드의 위치를 바꾸지 않는다', async ({ page }) => {
	await prepareFeed(page);
	await page.goto('/feeds');
	const pagination = page.getByRole('navigation', { name: '피드 페이지' });
	const firstCard = page.locator('#post-feed-content article').first();
	await expect(pagination.getByRole('link', { name: '다음 페이지' })).toHaveAttribute('href', '/feeds?page=2');
	await expect
		.poll(() => pagination.evaluate((element) => element.checkVisibility({ opacityProperty: true })))
		.toBe(false);

	const cardTop = await firstCard.evaluate((element) => element.getBoundingClientRect().top + window.scrollY);
	await focusNextFeedPage(page);
	await expect
		.poll(() => pagination.evaluate((element) => element.checkVisibility({ opacityProperty: true })))
		.toBe(true);
	const focused = await pagination.boundingBox();
	const card = await firstCard.boundingBox();
	expect(focused?.height).toBeGreaterThan(1);
	if (!focused || !card) throw new Error('탐색과 첫 카드의 위치가 필요합니다.');
	expect(focused.y + focused.height).toBeLessThanOrEqual(card.y);
	expect(await firstCard.evaluate((element) => element.getBoundingClientRect().top + window.scrollY)).toBe(cardTop);

	await page.keyboard.press('Tab');
	await expect
		.poll(() => pagination.evaluate((element) => element.checkVisibility({ opacityProperty: true })))
		.toBe(false);
});

test('후속 페이지 직접 진입·다음·이전·history·새로고침에서 목록과 canonical이 일치한다', async ({ page }) => {
	const { clientFeedPages, unexpectedRequests } = await prepareFeed(page);
	await page.goto('/feeds?page=2');
	await expect(page.getByRole('heading', { name: '피드 글 13', exact: true })).toBeVisible();
	await expectMetadata(page, '/feeds?page=2');
	await page.getByRole('link', { name: '다음 페이지', exact: true }).click();
	await expect(page).toHaveURL('/feeds?page=3');
	await expect(page.getByRole('heading', { name: '피드 글 25', exact: true })).toBeVisible();
	await expectMetadata(page, '/feeds?page=3');
	await expect(page.getByRole('link', { name: '다음 페이지', exact: true })).toHaveCount(0);

	await page.goBack();
	await expect(page).toHaveURL('/feeds?page=2');
	await expect(page.getByRole('heading', { name: '피드 글 13', exact: true })).toBeVisible();
	await expectMetadata(page, '/feeds?page=2');
	await page.goForward();
	await expect(page).toHaveURL('/feeds?page=3');
	await expectMetadata(page, '/feeds?page=3');
	await page.getByRole('link', { name: '이전 페이지', exact: true }).click();
	await expect(page).toHaveURL('/feeds?page=2');
	await page.reload();
	await expect(page.getByRole('heading', { name: '피드 글 13', exact: true })).toBeVisible();
	await expectMetadata(page, '/feeds?page=2');
	expect(clientFeedPages).not.toContain(0);
	expect(unexpectedRequests).toEqual([]);
});

test('정렬·카테고리·사이드바 범위 변경은 page를 초기화하고 검색 메타데이터를 갱신한다', async ({ page }) => {
	const { unexpectedRequests } = await prepareFeed(page);
	await page.goto('/feeds?page=2');
	await expectMetadata(page, '/feeds?page=2');
	// 포인터가 사이드바에 있으면 펼쳐진 메뉴가 정렬 선택을 가린다.
	await page.mouse.move(await page.evaluate(() => window.innerWidth / 2), 0);
	await page.getByRole('combobox').click();
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL('/feeds?order=latest');
	await expect(page.getByRole('heading', { name: '피드 글 1001', exact: true })).toBeVisible();
	await expectMetadata(page, '/feeds?order=latest', true);
	await focusNextFeedPage(page);
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL('/feeds?order=latest&page=2');
	await expect(page.getByRole('heading', { name: '피드 글 1013', exact: true })).toBeVisible();
	await expectMetadata(page, '/feeds?order=latest&page=2', true);
	await page.getByRole('link', { name: '기술', exact: true }).click();
	await expect.poll(() => new URL(page.url()).searchParams.has('page')).toBe(false);
	await expect(page.getByRole('heading', { name: '피드 글 11001', exact: true })).toBeVisible();
	await expectMetadata(page, '/feeds?order=latest&category=tech', true);

	await focusNextFeedPage(page);
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL('/feeds?order=latest&category=tech&page=2');
	await expect(page.getByRole('heading', { name: '피드 글 11013', exact: true })).toBeVisible();
	await expectMetadata(page, '/feeds?order=latest&category=tech&page=2', true);
	await page.getByRole('link', { name: 'Personal', exact: true }).click();
	await expect.poll(() => new URL(page.url()).searchParams.has('page')).toBe(false);
	await expect.poll(() => new URL(page.url()).searchParams.has('category')).toBe(false);
	await expect(page.getByRole('heading', { name: '피드 글 21001', exact: true })).toBeVisible();
	await expectMetadata(page, '/feeds?order=latest&blogType=personal', true);

	await page.getByRole('link', { name: /^피드 글 \d+개$/ }).click();
	await expect(page).toHaveURL('/feeds?order=latest');
	await expect(page.getByRole('heading', { name: 'All.', exact: true })).toBeVisible();
	await expect(page.getByRole('heading', { name: '피드 글 1001', exact: true })).toBeVisible();
	await expectMetadata(page, '/feeds?order=latest', true);
	await page.getByRole('combobox').selectOption('trending');
	await expect(page.getByRole('heading', { name: '피드 글 1', exact: true })).toBeVisible();
	await expectMetadata(page, '/feeds');
	expect(unexpectedRequests).toEqual([]);
});

test('무한스크롤로 추가해도 글은 중복되지 않고 다음 링크의 시작 페이지는 고정된다', async ({ page }) => {
	const { unexpectedRequests } = await prepareFeed(page);
	await page.goto('/feeds');
	await expect(page.locator('#post-feed-content article')).toHaveCount(12);
	await page.locator('#post-feed-content article').last().scrollIntoViewIfNeeded();
	await expect(page.getByRole('heading', { name: '피드 글 24', exact: true })).toBeAttached();
	const links = await page
		.locator('#post-feed-content article a[href*="/posts/"]')
		.evaluateAll((elements) => elements.map((element) => element.getAttribute('href')));
	expect(new Set(links).size).toBe(links.length);
	await expect(page.getByRole('link', { name: '다음 페이지', exact: true })).toHaveAttribute('href', '/feeds?page=2');
	await expect(page).toHaveURL('/feeds');
	expect(unexpectedRequests).toEqual([]);
});

test('잘못된 page는 404이고 데이터가 없는 후속 페이지는 noindex다', async ({ page }) => {
	await prepareFeed(page);
	const invalid = await page.goto('/feeds?page=0');
	expect(invalid?.status()).toBe(404);
	await expect
		.poll(() =>
			page
				.locator('meta[name="robots"]')
				.evaluateAll((elements) =>
					elements.some((element) => (element.getAttribute('content') ?? '').includes('noindex')),
				),
		)
		.toBe(true);

	const empty = await page.goto('/feeds?page=4');
	expect([200, 404]).toContain(empty?.status());
	await expect
		.poll(() =>
			page
				.locator('meta[name="robots"]')
				.evaluateAll((elements) =>
					elements.some((element) => (element.getAttribute('content') ?? '').includes('noindex')),
				),
		)
		.toBe(true);
	await expect(page.locator('#post-feed-content article')).toHaveCount(0);
});

test('서버에서 후속 페이지를 읽지 못하면 이전 링크와 같은 페이지 재시도를 제공한다', async ({ page }) => {
	const { unexpectedRequests } = await prepareFeed(page);
	await page.goto('/feeds?page=98');
	await expect(page.locator('#post-feed-content').getByRole('alert')).toBeVisible();
	await expect(page.getByRole('link', { name: '이전 페이지', exact: true })).toHaveAttribute('href', '/feeds?page=97');
	await expect(page.getByRole('link', { name: '다음 페이지', exact: true })).toHaveCount(0);
	await page.route('https://api.rilog.test/v1/feeds/trending/posts?*', async (route) => {
		const url = new URL(route.request().url());
		expect(url.searchParams.get('page')).toBe('97');
		const fixture = createFeedPaginationFixture(url, { recoverError: true });
		await route.fulfill({ status: fixture.status, json: fixture.body });
	});
	await page.getByRole('button', { name: '다시 시도', exact: true }).click();
	await expect(page.getByRole('heading', { name: '피드 글 1165', exact: true })).toBeVisible();
	await expect(page).toHaveURL('/feeds?page=98');
	expect(unexpectedRequests).toEqual([]);
});

for (const width of [320, 390, 1280]) {
	test(`후속 페이지에서도 첫 카드의 위치를 유지하고 탐색이 필터와 겹치지 않는다 (${width})`, async ({ page }) => {
		await page.setViewportSize({ width, height: 844 });
		await prepareFeed(page);
		const firstCard = page.locator('#post-feed-content article').first();
		const cardTop = async () => firstCard.evaluate((element) => element.getBoundingClientRect().top + window.scrollY);
		await page.goto('/feeds');
		await expect(firstCard).toBeVisible();
		await page.evaluate(() => document.fonts.ready);
		const top = await cardTop();
		await page.goto('/feeds?page=2');
		await expect(firstCard).toBeVisible();
		await page.evaluate(() => document.fonts.ready);
		const navigation = page.getByRole('navigation', { name: '피드 페이지' });
		const filters = page.locator('#post-feed-categories');
		const nav = await navigation.boundingBox();
		const filter = await filters.boundingBox();
		if (!nav || !filter) throw new Error('탐색과 필터 위치가 필요합니다.');
		expect(nav.y).toBeGreaterThanOrEqual(filter.y + filter.height);
		expect(nav.y + nav.height).toBeLessThanOrEqual(await cardTop());
		expect(await cardTop()).toBe(top);
	});
}
