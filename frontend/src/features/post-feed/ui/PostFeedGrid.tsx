'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';

import ContentLoadFailureTracker from '@/features/analytics/ui/ContentLoadFailureTracker';
import FeedViewTracker from '@/features/analytics/ui/FeedViewTracker';
import { parseFeedFilters } from '@/features/post-feed/lib/feed-filter';
import { buildFeedPageHref, parseFeedPage } from '@/features/post-feed/lib/feed-pagination';
import { scrollToFeedTarget } from '@/features/post-feed/lib/navigate-feed-filter';
import type { FullFeedPostsFilters } from '@/shared/api/feeds/types';
import Button from '@/shared/ui/button/Button';
import CustomLink from '@/shared/ui/link/CustomLink';

import { usePostFeed } from '../hooks/use-post-feed';
import { deduplicatePostFeedItems } from '../lib/deduplicate-post-feed-items';

import PostFeedCard from './PostFeedCard';
import PostFeedSkeleton from './PostFeedSkeleton';

interface PostFeedGridProps {
	initialFilters: FullFeedPostsFilters;
	initialRequestFailed?: boolean;
	initialPage?: number;
}

const POST_FEED_CONTENT_ID = 'post-feed-content';

export default function PostFeedGrid({
	initialFilters,
	initialRequestFailed = false,
	initialPage = 0,
}: PostFeedGridProps) {
	const searchParams = useSearchParams();
	const filters = parseFeedFilters(searchParams);
	const page = parseFeedPage(searchParams) ?? 1;
	const hasExplicitPage = searchParams.has('page');
	const isInitialFilter =
		filters.category === initialFilters.category &&
		filters.blogType === initialFilters.blogType &&
		(filters.order ?? 'trending') === (initialFilters.order ?? 'trending') &&
		page - 1 === initialPage;
	const [isInitialQueryEnabled, setIsInitialQueryEnabled] = useState(!initialRequestFailed);
	const isQueryEnabled = isInitialQueryEnabled || !isInitialFilter;
	const sentinelRef = useRef<HTMLDivElement>(null);
	const query = usePostFeed({ isEnabled: isQueryEnabled, initialPage: page - 1, ...filters });
	const { fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError } = query;

	const posts = useMemo(
		() => deduplicatePostFeedItems(query.data?.pages.flatMap((feedPage) => feedPage.items) ?? []),
		[query.data?.pages],
	);

	const hasInitialError =
		(isInitialFilter && !isInitialQueryEnabled && initialRequestFailed) || (query.isError && posts.length === 0);
	const firstPage = query.data?.pages[0];
	const previousHref = page > 1 ? buildFeedPageHref(filters, page - 1) : undefined;
	const nextHref = firstPage?.hasNext ? buildFeedPageHref(filters, page + 1) : undefined;
	const pagination =
		previousHref || nextHref ? (
			<nav
				aria-label="피드 페이지"
				className={`absolute inset-x-6 bottom-full flex min-h-6 items-center justify-between gap-4 text-body-4 text-text-secondary md:inset-x-16 ${
					hasExplicitPage
						? ''
						: 'pointer-events-none opacity-0 has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:opacity-100'
				}`}
			>
				<span>{page}페이지부터</span>
				<div className="flex gap-4">
					{previousHref && (
						<CustomLink
							href={previousHref}
							prefetchType="none"
							scroll={false}
							onNavigate={() => scrollToFeedTarget()}
							className="inline-flex min-h-6 items-center rounded-sm underline hover:text-focus-ring focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring"
						>
							이전 페이지
						</CustomLink>
					)}
					{nextHref && (
						<CustomLink
							href={nextHref}
							prefetchType="none"
							scroll={false}
							onNavigate={() => scrollToFeedTarget()}
							className="inline-flex min-h-6 items-center rounded-sm underline hover:text-focus-ring focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring"
						>
							다음 페이지
						</CustomLink>
					)}
				</div>
			</nav>
		) : null;
	useEffect(() => {
		const sentinel = sentinelRef.current;

		if (sentinel === null || !hasNextPage || isFetchingNextPage || isFetchNextPageError) {
			return;
		}

		let hasRequestedNextPage = false;
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries[0]?.isIntersecting && !hasRequestedNextPage) {
					hasRequestedNextPage = true;
					observer.disconnect();
					void fetchNextPage();
				}
			},
			{ rootMargin: '300px 0px' },
		);

		observer.observe(sentinel);

		return () => {
			observer.disconnect();
		};
	}, [fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError]);

	const renderFeedContent = () => {
		if (hasInitialError) {
			return (
				<section
					id={POST_FEED_CONTENT_ID}
					className="relative mx-auto w-full max-w-7xl scroll-mt-8 px-6 pb-20 md:px-16"
					aria-labelledby="post-feed-heading"
				>
					<ContentLoadFailureTracker surface="feed" loadPhase="initial" error={query.error} />
					<h2 id="post-feed-heading" className="sr-only">
						최신 게시글
					</h2>
					{pagination}
					<div className="flex min-h-64 flex-col items-center justify-center gap-5 text-center" role="alert">
						<p className="text-body-3 text-text-secondary">피드를 불러오지 못했어요.</p>
						<Button
							variant="secondary"
							onClick={() => {
								if (!isQueryEnabled) {
									setIsInitialQueryEnabled(true);
									return;
								}

								void query.refetch();
							}}
						>
							다시 시도
						</Button>
					</div>
				</section>
			);
		}

		if (query.isPending) {
			return <PostFeedSkeleton />;
		}

		if (posts.length === 0) {
			return (
				<section
					id={POST_FEED_CONTENT_ID}
					className="relative mx-auto w-full max-w-7xl scroll-mt-8 px-6 pb-20 md:px-16"
					aria-labelledby="post-feed-heading"
				>
					<h2 id="post-feed-heading" className="sr-only">
						최신 게시글
					</h2>
					{pagination}
					<p
						className="flex min-h-64 items-center justify-center text-center text-body-3 text-text-secondary"
						role="status"
					>
						{page > 1 ? '이 페이지에는 게시글이 없어요.' : '아직 발행된 게시글이 없어요.'}
					</p>
				</section>
			);
		}

		return (
			<section
				id={POST_FEED_CONTENT_ID}
				className="relative mx-auto w-full max-w-7xl scroll-mt-8 px-6 pb-20 md:px-16"
				aria-labelledby="post-feed-heading"
			>
				<h2 id="post-feed-heading" className="sr-only">
					최신 게시글
				</h2>
				{pagination}
				<ul className="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
					{posts.map((post, index) => (
						<PostFeedCard key={post.id} post={post} position={index + 1} />
					))}
				</ul>

				<div ref={sentinelRef} aria-hidden="true" className="h-px" />
				{(query.isFetchingNextPage || query.isFetchNextPageError) && (
					<div className="mt-10 flex min-h-10 items-center justify-center text-center" aria-live="polite">
						{query.isFetchingNextPage && <p className="text-body-4 text-text-secondary">게시글을 더 불러오는 중...</p>}
						{query.isFetchNextPageError && (
							<div className="flex flex-col items-center gap-3">
								<ContentLoadFailureTracker surface="feed" loadPhase="pagination" error={query.error} />
								<p className="text-body-4 text-text-secondary">다음 게시글을 불러오지 못했어요.</p>
								<Button variant="secondary" onClick={() => void query.fetchNextPage()}>
									다시 시도
								</Button>
							</div>
						)}
					</div>
				)}
			</section>
		);
	};

	return (
		<>
			<FeedViewTracker
				feedScope={filters.blogType ?? 'ALL'}
				category={filters.category ?? 'ALL'}
				isVisible={query.isSuccess && !hasInitialError}
			/>
			{renderFeedContent()}
		</>
	);
}
