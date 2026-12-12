import type { FullFeedPostsFilters } from '../types';

interface FullFeedPostsKeyOptions extends FullFeedPostsFilters {
	size: number;
	initialPage?: number;
}

export const feedsQueryKeys = {
	all: ['feeds'] as const,
	fullFeedPosts: ({ size, category, blogType, order = 'trending', initialPage = 0 }: FullFeedPostsKeyOptions) => {
		return [
			...feedsQueryKeys.all,
			'posts',
			'full',
			{
				size,
				order,
				...(initialPage === 0 ? {} : { initialPage }),
				...(blogType === undefined ? {} : { blogType }),
				...(category === undefined ? {} : { category }),
			},
		] as const;
	},
};
