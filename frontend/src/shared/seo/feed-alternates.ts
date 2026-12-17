import type { Metadata } from 'next';

import { SITE_NAME } from './create-social-metadata';

const SITE_FEED_ALTERNATE_TYPES = {
	'application/rss+xml': '/rss.xml',
	'application/feed+json': '/feed.json',
};

interface BlogFeedAlternate {
	path: string;
	name: string;
}

export const withFeedAlternates = (alternates: NonNullable<Metadata['alternates']> = {}, blog?: BlogFeedAlternate) => ({
	...alternates,
	types: {
		...SITE_FEED_ALTERNATE_TYPES,
		...alternates.types,
		...(blog && {
			'application/rss+xml': [
				{ url: `${blog.path}/rss.xml`, title: `${blog.name} | ${SITE_NAME}` },
				{ url: SITE_FEED_ALTERNATE_TYPES['application/rss+xml'], title: SITE_NAME },
			],
		}),
	},
});
