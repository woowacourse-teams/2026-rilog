import type { FullFeedPostResponse } from '../src/shared/api/feeds/types';
import type { ApiResponse } from '../src/shared/api/shared.types';

interface FeedPaginationFixtureOptions {
	recoverError?: boolean;
}

interface FeedPaginationFixture {
	status: number;
	body: ApiResponse<FullFeedPostResponse>;
}

export function createFeedPaginationFixture(
	url: URL,
	{ recoverError = false }: FeedPaginationFixtureOptions = {},
): FeedPaginationFixture {
	const page = Number(url.searchParams.get('page') ?? '0');
	const size = Number(url.searchParams.get('size') ?? '12');
	if (page === 97 && !recoverError) {
		return { status: 503, body: { status: 503, message: 'Feed fixture temporarily unavailable' } };
	}

	const isLatest = url.pathname === '/v1/feeds/posts';
	const category = url.searchParams.get('category');
	const blogType = url.searchParams.get('blogType');
	const offset = (isLatest ? 1000 : 0) + (category ? 10000 : 0) + (blogType ? 20000 : 0);
	const count = page < 2 || recoverError ? size : page === 2 ? 3 : 0;
	const ownerType = blogType === 'COLOG' ? 'COLOG' : 'RILOG';
	return {
		status: 200,
		body: {
			status: 200,
			message: 'OK',
			data: {
				posts: Array.from({ length: count }, (_, index) => {
					const id = offset + page * size + index + 1;
					return {
						postId: id,
						title: `피드 글 ${id}`,
						thumbnailImageUrl: null,
						category: '기술',
						visibility: 'PUBLIC',
						publishedAt: '2026-12-01T00:00:00Z',
						totalCommentsCount: 0,
						author: { userId: 1, nickname: '페이지 작성자', slug: 'pagination_author', profileImageUrl: null },
						owner: {
							type: ownerType,
							blogId: 1,
							name: '페이지 탐색',
							slug: 'pagination_author',
							profileImageUrl: null,
						},
					};
				}),
				page,
				size,
				numberOfElements: count,
				hasNext: page < 2,
			},
		},
	};
}
