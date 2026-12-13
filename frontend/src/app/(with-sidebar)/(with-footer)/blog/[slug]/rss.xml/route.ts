import { parseBlogRouteSlug } from '@/features/blog-profile/lib/parse-blog-route-slug';
import { normalizeApiError } from '@/shared/api/api-error';
import { readBlogRssFeed } from '@/shared/api/blogs/api';
import { apiErrorReporter } from '@/shared/error-tracking/api-error-reporter-instance';
import { buildBlogHomePath } from '@/shared/routes/app-routes';
import { SITE_NAME } from '@/shared/seo/create-social-metadata';
import { buildRss, RSS_HEADERS } from '@/shared/seo/rss';

export const revalidate = 600;

interface BlogRssContext {
	params: Promise<{ slug: string }>;
}

export const GET = async (_request: Request, { params }: BlogRssContext) => {
	const slug = parseBlogRouteSlug((await params).slug);
	if (slug === null) return new Response('Blog not found', { status: 404 });

	let feed;
	try {
		feed = await readBlogRssFeed(slug);
	} catch (error) {
		const normalized = normalizeApiError(error);
		if (
			(normalized.type === 'api' || normalized.type === 'http') &&
			(normalized.response.status === 400 || normalized.response.status === 404)
		) {
			return new Response('Blog not found', { status: 404 });
		}
		apiErrorReporter.report(error, { operation: 'blog.rss.read', userImpact: 'load_failed' });
		return new Response('Feed unavailable', { status: 503 });
	}

	const path = buildBlogHomePath(slug);
	const xml = buildRss(
		feed.posts.filter((post) => post.visibility === 'PUBLIC'),
		{
			title: `${feed.name} | ${SITE_NAME}`,
			path,
			description: `${feed.name}의 ${SITE_NAME} 블로그입니다.`,
			feedPath: `${path}/rss.xml`,
		},
	);
	return new Response(xml, { headers: RSS_HEADERS });
};
