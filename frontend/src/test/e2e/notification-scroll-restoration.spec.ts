import { expect, test } from '@playwright/test';

import type { Page } from '@playwright/test';

import { mockAuthenticatedAccess } from './fixtures/authenticated-access';

// Actual Next.js history and document height are required; this path is separate from writing flows.
test.use({ video: 'on' });

async function returnToNotifications(page: Page) {
	// Comment panels have their own history entry. Only assert the list once reached.
	for (let step = 0; step < 3 && new URL(page.url()).pathname !== '/notifications'; step += 1) {
		await page.goBack();
	}
	await expect(page).toHaveURL(/\/notifications$/);
}

for (const viewport of [
	{ width: 1440, height: 900 },
	{ width: 390, height: 844 },
]) {
	for (const targetId of [9, 29]) {
		test(`${viewport.width}px: ${targetId}번 알림 확인 후 뒤로가면 이전 위치에서 다음 알림을 확인한다`, async ({
			page,
		}, testInfo) => {
			await page.setViewportSize(viewport);
			const unexpectedRequests: string[] = [];
			const readIds = new Set<number>();
			await page.route('**/v1/**', (route) => {
				unexpectedRequests.push(new URL(route.request().url()).pathname);
				return route.abort();
			});
			await mockAuthenticatedAccess(page);
			await page.route('**/v1/notifications/unread-count', (route) =>
				route.fulfill({ json: { status: 200, message: 'OK', data: { unreadCount: 40 - readIds.size } } }),
			);
			await page.route('**/v1/notifications/*/read', (route) => {
				readIds.add(Number(new URL(route.request().url()).pathname.split('/')[3]));
				return route.fulfill({ json: { status: 200, message: 'OK', data: null } });
			});
			await page.route('**/v1/notifications?*', async (route) => {
				const pageNumber = Number(new URL(route.request().url()).searchParams.get('page'));
				const notifications = Array.from({ length: 20 }, (_, index) => {
					const id = pageNumber * 20 + index + 1;
					return {
						notificationId: id,
						type: 'POST_INLINE_COMMENT',
						read: readIds.has(id),
						readAt: null,
						createdAt: new Date(Date.UTC(2026, 11, 29, 0, 0, 60 - id)).toISOString(),
						sourceStatus: 'AVAILABLE',
						content: {
							post: { postId: 101, title: `스크롤 복원 ${id}`, blogId: 1, blogSlug: 'the_rilog' },
							selection: {
								selectionId: id,
								blockId: 'article-body',
								startOffset: 0,
								endOffset: 2,
								selectedText: '본문',
								status: 'ACTIVE',
							},
							commentAnchor: { commentAnchorId: id, content: `${id}번 알림 댓글` },
							actor: { userId: 2, nickname: `작성자 ${id}`, slug: 'commenter', profileImageUrl: null },
						},
					};
				});
				await route.fulfill({
					json: {
						status: 200,
						message: 'OK',
						data: { notifications, page: pageNumber, size: 20, numberOfElements: 20, hasNext: pageNumber === 0 },
					},
				});
			});
			await page.route('**/v1/posts/count', (route) =>
				route.fulfill({ json: { status: 200, message: 'OK', data: { totalPostsCount: 1 } } }),
			);
			await page.route('**/v1/posts/101/views', (route) => route.fulfill({ status: 204 }));
			await page.route('**/v1/posts/101/comment-anchors{,/sidebar}', (route) =>
				route.fulfill({
					json: {
						status: 200,
						message: 'OK',
						data: route.request().url().endsWith('/sidebar') ? { anchorGroups: [] } : { blocks: [] },
					},
				}),
			);
			await page.route('**/v1/users/me/cologs/overview', (route) =>
				route.fulfill({ json: { status: 200, message: 'OK', data: [] } }),
			);
			await page.route('**/v1/posts/101/history', (route) => route.fulfill({ status: 204 }));
			await page.route('**/v1/blogs/the_rilog/posts/101', (route) =>
				route.fulfill({
					json: {
						status: 200,
						message: 'OK',
						data: {
							title: '기업 기사',
							content: [
								{
									id: 'article-body',
									type: 'paragraph',
									props: { backgroundColor: 'default', textColor: 'default', textAlignment: 'left' },
									content: [{ type: 'text', text: '본문 테스트', styles: {} }],
									children: [],
								},
							],
							publishedAt: '2026-10-12T05:00:00',
							thumbnailImageUrl: null,
							category: '기술',
							chapter: null,
							author: { userId: 1, nickname: 'Rilog 편집부', slug: 'the_rilog', profileImageUrl: null },
							owner: { type: 'RILOG', blogId: 1, slug: 'the_rilog', name: 'The Rilog.', profileImageUrl: null },
							viewerPermissions: { canEdit: false, canDelete: false },
							viewCount: null,
							postType: 'ENTERPRISE_SPOTLIGHT',
							description: '기업 기사 요약',
							source: { sourceProfileName: '테스트 기업', sourceProfileImage: null },
						},
					},
				}),
			);
			await page.goto('/notifications');
			await expect(page.getByRole('heading', { name: '알림', exact: true })).toBeVisible();
			if (targetId > 20) {
				await page
					.getByRole('link', { name: '스크롤 복원 20 게시글의 댓글 보기', exact: true })
					.scrollIntoViewIfNeeded();
			}
			const target = page.getByRole('link', { name: `스크롤 복원 ${targetId} 게시글의 댓글 보기`, exact: true });
			await target.scrollIntoViewIfNeeded();
			const previousY = await page.evaluate(() => window.scrollY);
			expect(previousY).toBeGreaterThan(500);
			await page.screenshot({ path: testInfo.outputPath('list-before-navigation.png') });
			await target.click();
			await expect(page.getByRole('heading', { level: 1, name: '기업 기사' })).toBeVisible();
			await expect.poll(() => readIds.has(targetId)).toBe(true);
			await returnToNotifications(page);
			await expect(target).toBeAttached();
			await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - previousY)).toBeLessThan(5);
			await page.screenshot({ path: testInfo.outputPath('list-after-back.png') });
			await expect(target).toBeInViewport();
			await page.goForward();
			await expect(page.getByRole('heading', { level: 1, name: '기업 기사' })).toBeVisible();
			await returnToNotifications(page);
			await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - previousY)).toBeLessThan(5);
			await expect(target).toBeInViewport();
			await page.goForward();
			await expect(page.getByRole('heading', { level: 1, name: '기업 기사' })).toBeVisible();
			if (viewport.width < 640) {
				await expect(page.getByRole('dialog')).toBeVisible();
				await page.goBack();
				await expect(page.getByRole('dialog')).toHaveCount(0);
			}
			await page.getByRole('link', { name: /알림, 읽지 않은 알림/ }).click();
			await expect(page).toHaveURL(/\/notifications$/);
			await expect(page.getByRole('heading', { name: '알림', exact: true })).toBeInViewport();
			await expect(page.getByRole('link', { name: '스크롤 복원 1 게시글의 댓글 보기', exact: true })).toBeInViewport();
			expect(unexpectedRequests).toEqual([]);
		});
	}
}
