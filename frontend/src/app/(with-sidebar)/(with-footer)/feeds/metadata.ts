import type { Metadata } from 'next';

import { buildFeedPageHref } from '@/features/post-feed/lib/feed-pagination';
import type { FullFeedPostsFilters } from '@/shared/api/feeds/types';
import {
	createSocialMetadata,
	DEFAULT_OG_IMAGE,
	SITE_DESCRIPTION,
	SITE_NAME,
} from '@/shared/seo/create-social-metadata';
import { withFeedAlternates } from '@/shared/seo/feed-alternates';

export const createFeedMetadata = (filters: FullFeedPostsFilters, page: number): Metadata => {
	const canonical = buildFeedPageHref(filters, page);
	const isAlternative = filters.order === 'latest' || filters.category !== undefined || filters.blogType !== undefined;

	return {
		alternates: withFeedAlternates({ canonical }),
		title: { absolute: SITE_NAME },
		...(isAlternative ? { robots: { index: false, follow: true } } : {}),
		...createSocialMetadata({
			description: SITE_DESCRIPTION,
			image: DEFAULT_OG_IMAGE,
			title: SITE_NAME,
			type: 'website',
			url: canonical,
		}),
	};
};
