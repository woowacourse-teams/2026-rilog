import { buildRss, RSS_HEADERS, toPublicRssItem } from '@/domains/post/lib/post-rss';
import { SITE_DESCRIPTION, SITE_NAME } from '@/shared/seo/create-social-metadata';
import { fetchPublicFeedPosts } from '@/shared/seo/fetch-public-feed';

export const revalidate = 600;
export const dynamic = 'force-dynamic';

export const GET = async () => {
	let posts;
	try {
		posts = await fetchPublicFeedPosts(50, 600);
	} catch {
		return new Response('Feed unavailable', { status: 503 });
	}
	const xml = buildRss(posts.map(toPublicRssItem), {
		title: SITE_NAME,
		path: '/feeds',
		description: SITE_DESCRIPTION,
		feedPath: '/rss.xml',
	});

	return new Response(xml, { headers: RSS_HEADERS });
};
