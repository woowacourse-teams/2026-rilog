import { notFound } from 'next/navigation';

import type { Metadata } from 'next';

import AccessFeedback from '@/features/auth/ui/AccessFeedback';
import { parseFeedFilters } from '@/features/post-feed/lib/feed-filter';
import { parseFeedPage } from '@/features/post-feed/lib/feed-pagination';
import ReleaseNoteModal from '@/features/release-notes/ui/ReleaseNoteModal';
import { PROXY_AUTH_REQUIRED_NOTICE, PROXY_NOTICE_QUERY_KEY } from '@/shared/api/proxy/constants';
import { APP_ROUTES } from '@/shared/routes/app-routes';
import PostFeed from '@/widgets/post-feed/PostFeed';

import { createFeedMetadata } from './metadata';

export const dynamic = 'force-dynamic';

interface FeedsPageProps {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export async function generateMetadata({ searchParams }: FeedsPageProps): Promise<Metadata> {
	const query = await searchParams;
	const page = parseFeedPage(query);
	if (page === null) notFound();
	return createFeedMetadata(parseFeedFilters(query), page);
}

export default async function FeedsPage({ searchParams }: FeedsPageProps) {
	const query = await searchParams;
	const page = parseFeedPage(query);
	if (page === null) notFound();
	const notice = query[PROXY_NOTICE_QUERY_KEY];
	const isAuthRequired = (Array.isArray(notice) ? notice[0] : notice) === PROXY_AUTH_REQUIRED_NOTICE;
	const filters = parseFeedFilters(query);

	return (
		<main className="min-h-screen">
			<AccessFeedback isOpen={isAuthRequired} reason="auth-required" redirectPath={APP_ROUTES.feeds} />
			{!isAuthRequired && <ReleaseNoteModal />}
			<PostFeed filters={filters} initialPage={page - 1} />
		</main>
	);
}
