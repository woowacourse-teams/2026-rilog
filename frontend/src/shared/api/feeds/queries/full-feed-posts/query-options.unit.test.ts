import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

import { readFullFeedPosts } from '../../api';
import { feedsQueryKeys } from '../keys';

import { fullFeedPostsQueryOptions } from './query-options';

vi.mock('../../api', () => ({
	readFullFeedPosts: vi.fn(),
}));

describe('fullFeedPostsQueryOptions', () => {
	it('각 시작 페이지부터 조회하고 첫 페이지와 다른 시작 페이지의 결과를 따로 보관한다', async () => {
		const queryClient = new QueryClient();
		vi.mocked(readFullFeedPosts).mockClear();
		vi.mocked(readFullFeedPosts).mockImplementation(({ page }) =>
			Promise.resolve({
				status: 200,
				message: 'OK',
				data: { page, size: 12, numberOfElements: 0, hasNext: false, posts: [] },
			}),
		);

		try {
			const firstPage = await queryClient.fetchInfiniteQuery(fullFeedPostsQueryOptions());
			const secondPage = await queryClient.fetchInfiniteQuery(fullFeedPostsQueryOptions({ initialPage: 1 }));

			expect(firstPage.pages[0].data?.page).toBe(0);
			expect(secondPage.pages[0].data?.page).toBe(1);
			expect(secondPage.pageParams).toEqual([1]);
			expect(readFullFeedPosts).toHaveBeenNthCalledWith(1, {
				page: 0,
				size: 12,
				category: undefined,
				blogType: undefined,
				order: 'trending',
			});
			expect(readFullFeedPosts).toHaveBeenNthCalledWith(2, {
				page: 1,
				size: 12,
				category: undefined,
				blogType: undefined,
				order: 'trending',
			});
			expect(queryClient.getQueryData(feedsQueryKeys.fullFeedPosts({ size: 12 }))).toEqual(firstPage);
			expect(queryClient.getQueryData(feedsQueryKeys.fullFeedPosts({ size: 12, initialPage: 1 }))).toEqual(secondPage);
		} finally {
			queryClient.clear();
		}
	});

	it('query와 prefetch가 공유할 pagination 설정과 query key를 제공한다', async () => {
		vi.mocked(readFullFeedPosts).mockResolvedValue({
			status: 200,
			message: 'OK',
			data: { page: 0, size: 12, numberOfElements: 0, hasNext: false, posts: [] },
		});
		const options = fullFeedPostsQueryOptions({ category: 'DAILY', blogType: 'COLOG' });

		expect(options.queryKey).toEqual(feedsQueryKeys.fullFeedPosts({ size: 12, category: 'DAILY', blogType: 'COLOG' }));
		expect(options.initialPageParam).toBe(0);
		expect(options.staleTime).toBe(60_000);

		await options.queryFn?.({ pageParam: 0 } as never);
		expect(readFullFeedPosts).toHaveBeenCalledWith({
			page: 0,
			size: 12,
			category: 'DAILY',
			blogType: 'COLOG',
			order: 'trending',
		});
		expect(
			options.getNextPageParam?.(
				{ status: 200, message: 'OK', data: { page: 2, size: 12, numberOfElements: 0, posts: [], hasNext: true } },
				[],
				2,
				[],
			),
		).toBe(3);
		expect(
			options.getNextPageParam?.(
				{ status: 200, message: 'OK', data: { page: 2, size: 12, numberOfElements: 0, posts: [], hasNext: false } },
				[],
				2,
				[],
			),
		).toBeUndefined();
	});
});
