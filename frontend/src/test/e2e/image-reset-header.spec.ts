import { expect, test } from '@playwright/test';

import { mockAuthenticatedAccess } from './fixtures/authenticated-access';

const IMAGE = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
	'base64',
);

// Hit testing needs a browser: jsdom cannot observe stacking or sticky headers.
// These settings/upload routes are separate from the required writing flows.
for (const scenario of [
	{
		name: '회원가입 프로필',
		path: '/sign-up',
		input: '프로필 이미지 추가',
		reset: '프로필 이미지 기본 이미지로 되돌리기',
		sticky: false,
	},
	{
		name: '개인 설정 프로필',
		path: '/@e2e_user/settings?tab=profile',
		input: '프로필 이미지 추가',
		reset: '프로필 이미지 기본 이미지로 되돌리기',
		sticky: true,
	},
	{
		name: '팀 설정 로고',
		path: '/@qa_team/settings?tab=profile',
		input: '팀 로고 추가',
		reset: '팀 로고 기본 이미지로 되돌리기',
		sticky: true,
	},
	{
		name: '팀 설정 커버',
		path: '/@qa_team/settings?tab=profile',
		input: '커버 이미지 추가',
		reset: '커버 이미지 기본 이미지로 되돌리기',
		sticky: true,
	},
	{ name: '팀 생성 로고', path: '/colog/create', input: '팀 로고 변경', reset: '팀 로고 제거', sticky: true },
	{ name: '팀 생성 커버', path: '/colog/create', input: '커버 이미지 변경', reset: '커버 이미지 제거', sticky: true },
]) {
	test(`${scenario.name}: ${scenario.sticky ? '헤더가 삭제 버튼을 가리고 스크롤 복귀 후 키보드로 삭제된다' : '업로드 후 호버로 삭제 버튼을 표시하고 키보드로 삭제된다'}`, async ({
		page,
	}, testInfo) => {
		const isCreate = scenario.path === '/colog/create';
		await page.setViewportSize(isCreate ? { width: 390, height: 844 } : { width: 1280, height: 900 });
		await mockAuthenticatedAccess(page);
		await page.addInitScript(() => sessionStorage.setItem('rilog:sign-up-flow', 'pending'));
		const unexpectedRequests: string[] = [];
		await page.route('https://api.rilog.test/**', async (route) => {
			const path = new URL(route.request().url()).pathname;
			if (path === '/v1/auth/token/refresh') return route.fallback();
			let data: unknown;
			if (path === '/v1/users/me') {
				data = { id: 1, slug: 'e2e_user', nickname: 'E2E 사용자', profileImageUrl: null };
			} else if (path === '/v1/posts/count') {
				data = { totalPostsCount: 0 };
			} else if (path === '/v1/notifications/unread-count') {
				data = { unreadCount: 0 };
			} else if (path === '/v1/blogs/e2e_user' || path === '/v1/blogs/qa_team') {
				const isTeam = path.endsWith('qa_team');
				data = {
					id: 1,
					type: isTeam ? 'COLOG' : 'RILOG',
					slug: isTeam ? 'qa_team' : 'e2e_user',
					name: 'QA 이미지',
					introduction: null,
					profileImageUrl: null,
					coverImageUrl: null,
					serviceUrl: null,
					githubUrl: null,
				};
			} else if (path === '/v1/cologs/qa_team/members') {
				data = [
					{
						id: 1,
						userId: 1,
						nickname: 'E2E 사용자',
						slug: 'e2e_user',
						profileImageUrl: null,
						permission: 'OWNER',
						blogRole: '',
						joinedAt: '2026-01-01',
					},
				];
			} else if (
				path === '/v1/users/me/cologs/overview' ||
				path === '/v1/blogs/e2e_user/chapters' ||
				path === '/v1/blogs/qa_team/chapters'
			) {
				data = [];
			} else {
				unexpectedRequests.push(path);
				return route.abort();
			}
			await route.fulfill({ json: { status: 200, message: 'OK', data } });
		});
		await page.goto(scenario.path);
		await page
			.getByLabel(scenario.input, { exact: true })
			.setInputFiles({ name: 'qa.png', mimeType: 'image/png', buffer: IMAGE });
		const button = page.getByRole('button', { name: scenario.reset, exact: true });
		await button.scrollIntoViewIfNeeded();
		await button.locator('..').hover();
		await expect(button).toHaveCSS('opacity', '1');
		await button.focus();
		const initialScrollY = await page.evaluate(() => window.scrollY);
		if (scenario.sticky) {
			const header = isCreate
				? page.locator('[data-mobile-header]')
				: page.locator('header').filter({ has: page.getByRole('tablist') });
			const headerBox = await header.boundingBox();
			const buttonBox = await button.boundingBox();
			if (!headerBox || !buttonBox) throw new Error('헤더와 이미지 삭제 버튼이 필요합니다.');
			await page.evaluate(({ targetY, buttonY }) => window.scrollBy(0, buttonY - targetY), {
				targetY: headerBox.y + headerBox.height / 2,
				buttonY: buttonBox.y + buttonBox.height / 2,
			});
			const screenshot = testInfo.outputPath('header-overlap.png');
			await page.screenshot({ path: screenshot });
			await testInfo.attach('header-overlap', { path: screenshot, contentType: 'image/png' });
			await expect
				.poll(async () => {
					const box = await button.boundingBox();
					if (!box) return false;
					return header.evaluate((element, point) => element.contains(document.elementFromPoint(point.x, point.y)), {
						x: box.x + box.width / 2,
						y: box.y + box.height / 2,
					});
				})
				.toBe(true);
		}
		await page.evaluate((y) => window.scrollTo(0, y), initialScrollY);
		await button.focus();
		await page.keyboard.press('Enter');
		await expect(button).toHaveCount(0);
		expect(unexpectedRequests).toEqual([]);
	});
}
