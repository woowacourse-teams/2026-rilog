import { dehydrate, HydrationBoundary, QueryClient } from '@tanstack/react-query';
import Image from 'next/image';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';

import { buildFeedPageHref } from '@/features/post-feed/lib/feed-pagination';
import { POST_FEED_SCROLL_TARGET_ID } from '@/features/post-feed/lib/navigate-feed-filter';
import PostFeedGrid from '@/features/post-feed/ui/PostFeedGrid';
import PostFeedSkeleton from '@/features/post-feed/ui/PostFeedSkeleton';
import { prefetchFullFeedPostsQuery } from '@/shared/api/feeds/queries/full-feed-posts/prefetch-query';
import { fullFeedPostsQueryOptions } from '@/shared/api/feeds/queries/full-feed-posts/query-options';
import type { FullFeedPostsFilters } from '@/shared/api/feeds/types';
import { SITE_NAME } from '@/shared/seo/create-social-metadata';

import PostFeedHeader from './PostFeedHeader';

const POST_FEED_CATEGORIES_ID = 'post-feed-categories';

interface PostFeedProps {
	filters: FullFeedPostsFilters;
	initialPage?: number;
}

async function PostFeedContent({ filters, initialPage = 0 }: PostFeedProps) {
	const queryClient = new QueryClient();
	const queryOptions = fullFeedPostsQueryOptions({ ...filters, initialPage });

	await prefetchFullFeedPostsQuery(queryClient, { ...filters, initialPage });

	const initialRequestFailed = queryClient.getQueryState(queryOptions.queryKey)?.status === 'error';
	const firstPage = queryClient.getQueryData(queryOptions.queryKey)?.pages[0];
	if (initialPage > 0 && firstPage?.data?.posts.length === 0) notFound();

	return (
		<HydrationBoundary state={dehydrate(queryClient)}>
			<PostFeedGrid
				key={buildFeedPageHref(filters, initialPage + 1)}
				initialFilters={filters}
				initialPage={initialPage}
				initialRequestFailed={initialRequestFailed}
			/>
		</HydrationBoundary>
	);
}

export default function PostFeed({ filters, initialPage = 0 }: PostFeedProps) {
	return (
		<>
			<header className="flex min-h-72 items-center justify-center px-6 py-16 sm:min-h-96 md:py-24">
				<h1 className="sr-only">{SITE_NAME}</h1>
				<Image
					src="/brand/logo.svg"
					alt=""
					width={629}
					height={250}
					priority
					className="h-auto w-[clamp(14rem,42vw,36rem)]"
				/>
			</header>
			<div id={POST_FEED_SCROLL_TARGET_ID} aria-hidden="true" className="scroll-mt-16 sm:scroll-mt-0" />
			<PostFeedHeader id={POST_FEED_CATEGORIES_ID} />
			<div className="min-h-dvh">
				<Suspense fallback={<PostFeedSkeleton />}>
					<PostFeedContent filters={filters} initialPage={initialPage} />
				</Suspense>
			</div>
		</>
	);
}
