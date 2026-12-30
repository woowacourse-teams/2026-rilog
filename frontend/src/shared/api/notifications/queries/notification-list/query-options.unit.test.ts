import { InfiniteQueryObserver } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

import * as notificationsApi from '@/shared/api/notifications/api';
import { createTestQueryClient } from '@/test/render-with-query';

import { notificationsQueryKeys } from '../keys';

import { notificationListQueryOptions } from './query-options';

describe('notificationListQueryOptions', () => {
	it('알림 목록을 떠나도 로드한 페이지를 보존하고 재진입 시 읽음 상태를 재조회한다', async () => {
		vi.useFakeTimers();
		const client = createTestQueryClient();
		let isRead = false;
		const options = notificationListQueryOptions();
		vi.spyOn(notificationsApi, 'readNotifications').mockImplementation(({ page }) =>
			Promise.resolve({
				status: 200,
				message: 'OK',
				data: {
					notifications: [
						{
							notificationId: page + 1,
							type: 'POST_INLINE_COMMENT',
							read: isRead,
							readAt: null,
							createdAt: '2026-12-29T00:00:00Z',
							sourceStatus: 'AVAILABLE',
							content: null,
						},
					],
					page,
					size: 20,
					numberOfElements: 1,
					hasNext: page === 0,
				},
			}),
		);
		try {
			const observer = new InfiniteQueryObserver(client, options);
			const unsubscribe = observer.subscribe(() => undefined);
			await observer.refetch();
			await observer.fetchNextPage();
			unsubscribe();
			await vi.advanceTimersByTimeAsync(30 * 60 * 1_000);
			isRead = true;
			const returningObserver = new InfiniteQueryObserver(client, options);
			expect(returningObserver.getCurrentResult().data?.pages.map((page) => page.data?.page)).toEqual([0, 1]);
			const unsubscribeReturning = returningObserver.subscribe(() => undefined);
			const result = await returningObserver.refetch();
			expect(result.data?.pages.map((page) => page.data?.notifications[0]?.read)).toEqual([true, true]);
			unsubscribeReturning();
		} finally {
			client.clear();
			vi.useRealTimers();
			vi.restoreAllMocks();
		}
	});

	it('필터와 크기를 cache key에 포함하고 목록 실패의 작업명을 제공한다', () => {
		const options = notificationListQueryOptions({ filter: 'UNREAD', size: 10 });

		expect(options.queryKey).toEqual(notificationsQueryKeys.list('UNREAD', 10));
		expect(options.meta).toEqual({ errorOperation: 'notification.list' });
		expect(options.retry).toBe(false);
	});

	it('다음 페이지가 있으면 서버의 현재 페이지 다음 번호를 사용한다', () => {
		const options = notificationListQueryOptions();
		expect(
			options.getNextPageParam(
				{
					status: 200,
					message: 'OK',
					data: { notifications: [], page: 2, size: 20, numberOfElements: 0, hasNext: true },
				},
				[],
				2,
				[],
			),
		).toBe(3);
	});
});
