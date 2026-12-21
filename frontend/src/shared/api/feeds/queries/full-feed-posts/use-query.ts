'use client';

import { useInfiniteQuery } from '@tanstack/react-query';

import type { InfiniteData } from '@tanstack/react-query';

import type { FullFeedPostResponse } from '@/shared/api/feeds/types';
import type { ApiResponse } from '@/shared/api/shared.types';

import { fullFeedPostsQueryOptions, type FullFeedPostsQueryOptions } from './query-options';

interface UseFullFeedPostsQueryOptions<TData> extends FullFeedPostsQueryOptions {
	isEnabled?: boolean;
	select?: (data: InfiniteData<ApiResponse<FullFeedPostResponse>, unknown>) => TData;
}

export const useFullFeedPostsQuery = <TData = InfiniteData<ApiResponse<FullFeedPostResponse>, unknown>>({
	size,
	category,
	blogType,
	order,
	initialPage,
	isEnabled = true,
	select,
}: UseFullFeedPostsQueryOptions<TData> = {}) =>
	useInfiniteQuery({
		...fullFeedPostsQueryOptions({ size, category, blogType, order, initialPage }),
		enabled: isEnabled,
		select,
	});
