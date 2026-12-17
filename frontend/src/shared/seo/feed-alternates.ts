import type { Metadata } from 'next';

const SITE_FEED_ALTERNATE_TYPES = {
	'application/rss+xml': '/rss.xml',
	'application/feed+json': '/feed.json',
};

export const withFeedAlternates = (alternates: NonNullable<Metadata['alternates']> = {}) => ({
	...alternates,
	types: { ...SITE_FEED_ALTERNATE_TYPES, ...alternates.types },
});
