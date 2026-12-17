import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PostFeedItem, PostFeedPage } from '@/domains/post/model/post';
import { readFullFeedPosts } from '@/shared/api/feeds/api';
import { feedsQueryKeys } from '@/shared/api/feeds/queries/keys';
import type { FullFeedPostResponse, FullFeedPostsFilters, PostItemResponse } from '@/shared/api/feeds/types';
import type { ApiResponse } from '@/shared/api/shared.types';
import { createTestQueryClient } from '@/test/render-with-query';

import PostFeedGrid from './PostFeedGrid';

const analyticsMock = vi.hoisted(() => ({
	feedViewed: vi.fn(),
	contentLoadFailed: vi.fn(),
}));
vi.mock('@/features/analytics/model/events', () => ({ analytics: analyticsMock }));
vi.mock('@/shared/api/feeds/api', () => ({
	readFullFeedPosts: vi.fn(),
}));

const readFullFeedPostsMock = vi.mocked(readFullFeedPosts);

const route = vi.hoisted(() => ({ searchParams: new URLSearchParams() }));
vi.mock('next/navigation', () => ({
	useSearchParams: () => route.searchParams,
}));

const createPost = (id: number): PostFeedItem => ({
	id,
	chapterName: null,
	title: `게시글 ${id}`,
	thumbnailUrl: null,
	publishedAt: '2026-08-14T09:00:00',
	totalCommentsCount: 0,
	author: { id: 1, nickname: '작성자', slug: 'author', profileImageUrl: null },
	blog: { id, name: '작성자', slug: 'author', type: 'RILOG', profileImageUrl: null },
});

const createPosts = (startId: number, count: number) =>
	Array.from({ length: count }, (_, index) => createPost(startId + index));

const createPage = (items: PostFeedItem[], page = 0, hasNext = false): PostFeedPage => ({ items, page, hasNext });

const toApiPost = (post: PostFeedItem): PostItemResponse => ({
	postId: post.id,
	title: post.title,
	thumbnailImageUrl: post.thumbnailUrl ?? null,
	category: '기술',
	visibility: 'PUBLIC',
	publishedAt: post.publishedAt,
	totalCommentsCount: post.totalCommentsCount,
	author: {
		userId: post.author.id,
		nickname: post.author.nickname,
		slug: post.author.slug,
		profileImageUrl: post.author.profileImageUrl,
	},
	owner: {
		type: post.blog.type,
		blogId: post.blog.id,
		name: post.blog.name,
		slug: post.blog.slug,
		profileImageUrl: post.blog.profileImageUrl ?? null,
	},
});

const toApiResponse = (page: PostFeedPage): ApiResponse<FullFeedPostResponse> => ({
	status: 200,
	message: 'OK',
	data: {
		posts: page.items.map(toApiPost),
		page: page.page,
		size: 12,
		numberOfElements: page.items.length,
		hasNext: page.hasNext,
	},
});

const createDeferred = <T,>() => {
	let resolve: (value: T) => void = () => undefined;
	const promise = new Promise<T>((resolver) => {
		resolve = resolver;
	});

	return { promise, resolve };
};

interface RenderGridProps extends Omit<React.ComponentProps<typeof PostFeedGrid>, 'initialFilters' | 'initialPage'> {
	initialFilters?: FullFeedPostsFilters;
	initialPage?: PostFeedPage;
	startPage?: number;
}

const renderGrid = ({ initialPage, initialFilters = {}, startPage = 0, ...props }: RenderGridProps = {}) => {
	const queryClient = createTestQueryClient();

	if (initialPage !== undefined) {
		queryClient.setQueryData(feedsQueryKeys.fullFeedPosts({ size: 12, ...initialFilters, initialPage: startPage }), {
			pages: [toApiResponse(initialPage)],
			pageParams: [initialPage.page],
		});
	}

	return {
		queryClient,
		...render(
			<QueryClientProvider client={queryClient}>
				<PostFeedGrid initialFilters={initialFilters} initialPage={startPage} {...props} />
			</QueryClientProvider>,
		),
	};
};

describe('PostFeedGrid', () => {
	let observerCallback: IntersectionObserverCallback;

	beforeEach(() => {
		vi.clearAllMocks();
		route.searchParams = new URLSearchParams();
		readFullFeedPostsMock.mockReset();
		class IntersectionObserverMock {
			observe = vi.fn();
			disconnect = vi.fn();
			unobserve = vi.fn();
			root = null;
			rootMargin = '';
			thresholds = [];

			constructor(callback: IntersectionObserverCallback) {
				observerCallback = callback;
			}

			takeRecords = () => [];
		}

		vi.stubGlobal('IntersectionObserver', IntersectionObserverMock);
	});

	it.each([
		['', {}, 'ALL'],
		['blogType=personal', { blogType: 'RILOG' }, 'RILOG'],
		['blogType=colog', { blogType: 'COLOG' }, 'COLOG'],
	] as const)('URL %s의 피드 범위 표시를 한 번 기록한다', (searchParams, initialFilters, feedScope) => {
		route.searchParams = new URLSearchParams(searchParams);
		const view = renderGrid({ initialFilters, initialPage: createPage([]) });

		expect(analyticsMock.feedViewed).toHaveBeenCalledExactlyOnceWith({ feedScope, category: 'ALL' });

		view.rerender(
			<QueryClientProvider client={view.queryClient}>
				<PostFeedGrid initialFilters={initialFilters} />
			</QueryClientProvider>,
		);
		expect(analyticsMock.feedViewed).toHaveBeenCalledOnce();
	});

	it('같은 필터 조합의 재표시는 합치고 범위·카테고리 전환은 순서대로 기록한다', async () => {
		readFullFeedPostsMock.mockResolvedValue(toApiResponse(createPage([])));
		const view = renderGrid({ initialPage: createPage([]) });

		route.searchParams = new URLSearchParams('category=tech');
		view.rerender(
			<QueryClientProvider client={view.queryClient}>
				<PostFeedGrid initialFilters={{}} />
			</QueryClientProvider>,
		);
		await waitFor(() =>
			expect(readFullFeedPostsMock).toHaveBeenCalledWith({ page: 0, size: 12, category: 'TECH', order: 'trending' }),
		);
		await waitFor(() =>
			expect(analyticsMock.feedViewed).toHaveBeenLastCalledWith({ feedScope: 'ALL', category: 'TECH' }),
		);

		route.searchParams = new URLSearchParams('blogType=colog&category=tech');
		view.rerender(
			<QueryClientProvider client={view.queryClient}>
				<PostFeedGrid initialFilters={{}} />
			</QueryClientProvider>,
		);
		await waitFor(() =>
			expect(analyticsMock.feedViewed).toHaveBeenLastCalledWith({ feedScope: 'COLOG', category: 'TECH' }),
		);

		route.searchParams = new URLSearchParams();
		view.rerender(
			<QueryClientProvider client={view.queryClient}>
				<PostFeedGrid initialFilters={{}} />
			</QueryClientProvider>,
		);

		expect(analyticsMock.feedViewed).toHaveBeenNthCalledWith(1, { feedScope: 'ALL', category: 'ALL' });
		expect(analyticsMock.feedViewed).toHaveBeenNthCalledWith(2, { feedScope: 'ALL', category: 'TECH' });
		expect(analyticsMock.feedViewed).toHaveBeenNthCalledWith(3, { feedScope: 'COLOG', category: 'TECH' });
		expect(analyticsMock.feedViewed).toHaveBeenNthCalledWith(4, { feedScope: 'ALL', category: 'ALL' });
	});

	it('빈 첫 페이지에는 빈 상태를 표시한다', () => {
		renderGrid({ initialPage: createPage([]) });

		expect(screen.getByText('아직 발행된 게시글이 없어요.')).toBeInTheDocument();
		expect(readFullFeedPostsMock).not.toHaveBeenCalled();
	});

	it('필터가 바뀌면 새 결과의 첫 카드만 높은 이미지 우선순위를 갖는다', async () => {
		readFullFeedPostsMock.mockResolvedValue(toApiResponse(createPage(createPosts(3, 2))));
		const view = renderGrid({ initialPage: createPage(createPosts(1, 2)) });
		expect(screen.getByRole('img', { name: '게시글 1 썸네일' })).toHaveAttribute('fetchpriority', 'high');
		expect(screen.getByRole('img', { name: '게시글 2 썸네일' })).toHaveAttribute('loading', 'lazy');

		route.searchParams = new URLSearchParams('category=tech');
		view.rerender(
			<QueryClientProvider client={view.queryClient}>
				<PostFeedGrid initialFilters={{}} />
			</QueryClientProvider>,
		);

		expect(await screen.findByRole('img', { name: '게시글 3 썸네일' })).toHaveAttribute('loading', 'eager');
		expect(screen.getByRole('img', { name: '게시글 3 썸네일' })).toHaveAttribute('fetchpriority', 'high');
		expect(screen.getByRole('img', { name: '게시글 4 썸네일' })).toHaveAttribute('loading', 'lazy');
		expect(screen.getByRole('img', { name: '게시글 4 썸네일' })).toHaveAttribute('fetchpriority', 'auto');
	});

	it('첫 페이지의 HTML 탐색 링크는 추가 로딩 후에도 같은 다음 페이지를 가리킨다', async () => {
		readFullFeedPostsMock.mockResolvedValue(toApiResponse(createPage(createPosts(13, 12), 1, false)));
		renderGrid({ initialPage: createPage(createPosts(1, 12), 0, true) });

		expect(screen.getByRole('link', { name: '다음 페이지' })).toHaveAttribute('href', '/feeds?page=2');
		expect(screen.queryByRole('link', { name: '이전 페이지' })).not.toBeInTheDocument();
		act(() => {
			observerCallback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
		});
		expect(await screen.findByRole('link', { name: '게시글 24' })).toBeInTheDocument();
		expect(screen.getByRole('link', { name: '다음 페이지' })).toHaveAttribute('href', '/feeds?page=2');
	});

	it('후속 페이지의 SSR 캐시를 사용하고 마지막 페이지에서 이전 링크만 제공한다', () => {
		route.searchParams = new URLSearchParams('order=latest&page=2');
		renderGrid({
			initialFilters: { order: 'latest' },
			startPage: 1,
			initialPage: createPage(createPosts(13, 12), 1, false),
		});

		expect(screen.getByRole('link', { name: '게시글 13' })).toBeInTheDocument();
		expect(screen.getByRole('link', { name: '이전 페이지' })).toHaveAttribute('href', '/feeds?order=latest');
		expect(screen.queryByRole('link', { name: '다음 페이지' })).not.toBeInTheDocument();
		expect(readFullFeedPostsMock).not.toHaveBeenCalled();
	});

	it('후속 페이지 요청에 실패하면 이전 페이지 링크와 재시도를 제공한다', async () => {
		route.searchParams = new URLSearchParams('page=2');
		readFullFeedPostsMock.mockResolvedValue(toApiResponse(createPage([createPost(13)], 1, false)));
		renderGrid({ startPage: 1, initialRequestFailed: true });

		expect(screen.getByRole('alert')).toBeInTheDocument();
		expect(screen.getByRole('link', { name: '이전 페이지' })).toHaveAttribute('href', '/feeds');
		expect(screen.queryByRole('link', { name: '다음 페이지' })).not.toBeInTheDocument();
		expect(readFullFeedPostsMock).not.toHaveBeenCalled();
		await userEvent.setup().click(screen.getByRole('button', { name: '다시 시도' }));
		expect(await screen.findByRole('link', { name: '게시글 13' })).toBeInTheDocument();
		expect(readFullFeedPostsMock).toHaveBeenCalledWith({ page: 1, size: 12, order: 'trending' });
	});

	it('초기 서버 요청 실패 후 첫 페이지를 다시 요청한다', async () => {
		const user = userEvent.setup();
		readFullFeedPostsMock.mockResolvedValue(toApiResponse(createPage([createPost(1)])));
		renderGrid({ initialRequestFailed: true });

		expect(screen.getByText('피드를 불러오지 못했어요.')).toBeInTheDocument();
		expect(analyticsMock.feedViewed).not.toHaveBeenCalled();
		await user.click(screen.getByRole('button', { name: '다시 시도' }));

		expect(await screen.findByRole('link', { name: '게시글 1' })).toBeInTheDocument();
		expect(readFullFeedPostsMock).toHaveBeenCalledWith({ page: 0, size: 12, order: 'trending' });
		expect(analyticsMock.feedViewed).toHaveBeenCalledExactlyOnceWith({ feedScope: 'ALL', category: 'ALL' });
	});

	it('초기 서버 요청이 실패해도 다른 필터로 변경하면 해당 필터를 요청한다', async () => {
		readFullFeedPostsMock.mockResolvedValue(toApiResponse(createPage([createPost(2)])));
		const view = renderGrid({ initialRequestFailed: true });

		expect(screen.getByText('피드를 불러오지 못했어요.')).toBeInTheDocument();

		route.searchParams = new URLSearchParams('category=tech');
		view.rerender(
			<QueryClientProvider client={view.queryClient}>
				<PostFeedGrid initialFilters={{}} initialRequestFailed />
			</QueryClientProvider>,
		);

		expect(await screen.findByRole('link', { name: '게시글 2' })).toBeInTheDocument();
		expect(readFullFeedPostsMock).toHaveBeenCalledWith({ page: 0, size: 12, category: 'TECH', order: 'trending' });
	});

	it('캐시된 필터를 다시 방문하면 요청과 스켈레톤 없이 즉시 표시한다', async () => {
		readFullFeedPostsMock.mockResolvedValue(toApiResponse(createPage([createPost(2)])));
		const view = renderGrid({ initialPage: createPage([createPost(1)]) });

		route.searchParams = new URLSearchParams('category=tech');
		view.rerender(
			<QueryClientProvider client={view.queryClient}>
				<PostFeedGrid initialFilters={{}} />
			</QueryClientProvider>,
		);
		await screen.findByRole('link', { name: '게시글 2' });

		route.searchParams = new URLSearchParams();
		view.rerender(
			<QueryClientProvider client={view.queryClient}>
				<PostFeedGrid initialFilters={{}} />
			</QueryClientProvider>,
		);

		expect(screen.getByRole('link', { name: '게시글 1' })).toBeInTheDocument();
		expect(screen.queryByRole('status', { name: '피드를 불러오는 중' })).not.toBeInTheDocument();
		expect(readFullFeedPostsMock).toHaveBeenCalledTimes(1);
	});

	it('첫 12개를 표시하고 스크롤 진입마다 24개와 36개로 이어 붙인다', async () => {
		const firstNextPage = createDeferred<ApiResponse<FullFeedPostResponse>>();
		const lastPage = createDeferred<ApiResponse<FullFeedPostResponse>>();
		readFullFeedPostsMock.mockReturnValueOnce(firstNextPage.promise).mockReturnValueOnce(lastPage.promise);
		renderGrid({ initialPage: createPage(createPosts(1, 12), 0, true) });

		expect(screen.getAllByRole('link', { name: /^게시글 \d+$/ })).toHaveLength(12);
		const firstObserverCallback = observerCallback;

		act(() => {
			firstObserverCallback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
		});
		expect(await screen.findByText('게시글을 더 불러오는 중...')).toBeInTheDocument();
		act(() => {
			firstNextPage.resolve(toApiResponse(createPage(createPosts(13, 12), 1, true)));
		});
		await waitFor(() => expect(screen.getAllByRole('link', { name: /^게시글 \d+$/ })).toHaveLength(24));
		await waitFor(() => expect(observerCallback).not.toBe(firstObserverCallback));

		act(() => {
			observerCallback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
		});
		expect(await screen.findByText('게시글을 더 불러오는 중...')).toBeInTheDocument();
		act(() => {
			lastPage.resolve(toApiResponse(createPage(createPosts(25, 12), 2, false)));
		});
		await waitFor(() => expect(screen.getAllByRole('link', { name: /^게시글 \d+$/ })).toHaveLength(36));

		expect(readFullFeedPostsMock).toHaveBeenNthCalledWith(1, { page: 1, size: 12, order: 'trending' });
		expect(readFullFeedPostsMock).toHaveBeenNthCalledWith(2, { page: 2, size: 12, order: 'trending' });
	});

	it('sentinel이 보이면 다음 페이지를 한 번 추가하고 중복 게시글을 제거한다', async () => {
		readFullFeedPostsMock.mockResolvedValue(toApiResponse(createPage([createPost(1), createPost(2)], 1)));
		renderGrid({ initialPage: createPage([createPost(1)], 0, true) });

		act(() => {
			observerCallback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
			observerCallback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
		});

		expect(await screen.findByRole('link', { name: '게시글 2' })).toBeInTheDocument();
		expect(screen.getAllByRole('link', { name: '게시글 1' })).toHaveLength(1);
		expect(screen.getByRole('img', { name: '게시글 1 썸네일' })).toHaveAttribute('fetchpriority', 'high');
		expect(screen.getByRole('img', { name: '게시글 2 썸네일' })).toHaveAttribute('loading', 'lazy');
		expect(screen.getByRole('img', { name: '게시글 2 썸네일' })).toHaveAttribute('fetchpriority', 'auto');
		expect(readFullFeedPostsMock).toHaveBeenCalledTimes(1);
		expect(readFullFeedPostsMock).toHaveBeenCalledWith({ page: 1, size: 12, order: 'trending' });
	});

	it('다음 페이지 요청 실패 시 기존 글을 유지하고 실패한 페이지를 다시 요청한다', async () => {
		const user = userEvent.setup();
		readFullFeedPostsMock
			.mockRejectedValueOnce(new Error('network error'))
			.mockResolvedValueOnce(toApiResponse(createPage([createPost(2)], 1)));
		renderGrid({ initialPage: createPage([createPost(1)], 0, true) });

		act(() => {
			observerCallback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
		});

		expect(await screen.findByText('다음 게시글을 불러오지 못했어요.')).toBeInTheDocument();
		expect(screen.getByRole('link', { name: '게시글 1' })).toBeInTheDocument();

		await user.click(screen.getByRole('button', { name: '다시 시도' }));

		expect(await screen.findByRole('link', { name: '게시글 2' })).toBeInTheDocument();
		expect(readFullFeedPostsMock).toHaveBeenNthCalledWith(1, { page: 1, size: 12, order: 'trending' });
		expect(readFullFeedPostsMock).toHaveBeenNthCalledWith(2, { page: 1, size: 12, order: 'trending' });
	});
});
