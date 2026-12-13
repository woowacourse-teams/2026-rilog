import { parseBlogRouteSlug } from '@/features/blog-profile/lib/parse-blog-route-slug';
import type { NormalizedApiError } from '@/shared/api/api-error';
import { normalizeApiError } from '@/shared/api/api-error';
import { readBlogPublicProfile, readPublicBlogPosts } from '@/shared/api/blogs/api';
import { rememberApiRequest } from '@/shared/api/request-diagnostics';
import { InvalidApiResponseError } from '@/shared/api/response-validation';
import { apiErrorReporter } from '@/shared/error-tracking/api-error-reporter-instance';
import { buildBlogHomePath } from '@/shared/routes/app-routes';
import { SITE_NAME } from '@/shared/seo/create-social-metadata';
import { buildRss, RSS_HEADERS } from '@/shared/seo/rss';

interface BlogRssContext {
	params: Promise<{ slug: string }>;
}

const captureResult = <T>(request: Promise<T>) =>
	request.then(
		(value) => ({ value }),
		(error: unknown) => ({ error: normalizeApiError(error) }),
	);

const isMissingBlog = (error: NormalizedApiError) =>
	(error.type === 'api' || error.type === 'http') && (error.response.status === 400 || error.response.status === 404);

const unavailableFeed = (error: NormalizedApiError) => {
	apiErrorReporter.report(error, { operation: 'blog.rss.read', userImpact: 'load_failed' });
	return new Response('Feed unavailable', { status: 503 });
};

const invalidFeedResponse = (operation: string, url: string) => {
	const error = new InvalidApiResponseError(operation);
	rememberApiRequest(error, 'GET', url, process.env.NEXT_PUBLIC_API_BASE_URL);
	return unavailableFeed(normalizeApiError(error));
};

export const GET = async (_request: Request, { params }: BlogRssContext) => {
	const slug = parseBlogRouteSlug((await params).slug);
	if (slug === null) return new Response('Blog not found', { status: 404 });

	const [postsResult, profileResult] = await Promise.all([
		captureResult(readPublicBlogPosts({ slug, page: 0, size: 50, filter: { type: 'all' } })),
		captureResult(readBlogPublicProfile({ slug })),
	]);

	if (
		('error' in postsResult && isMissingBlog(postsResult.error)) ||
		('error' in profileResult && isMissingBlog(profileResult.error))
	) {
		return new Response('Blog not found', { status: 404 });
	}

	if ('error' in postsResult) return unavailableFeed(postsResult.error);
	if ('error' in profileResult) return unavailableFeed(profileResult.error);

	const posts = postsResult.value?.data?.posts;
	const name = profileResult.value?.data?.name;
	const blogApiPath = `v1/blogs/${encodeURIComponent(slug)}`;
	if (!Array.isArray(posts) || posts.some((post) => post?.visibility !== 'PUBLIC' && post?.visibility !== 'PRIVATE'))
		return invalidFeedResponse('readPublicBlogPosts', `${blogApiPath}/posts`);
	if (typeof name !== 'string' || !name.trim()) return invalidFeedResponse('readBlogPublicProfile', blogApiPath);

	const path = buildBlogHomePath(slug);
	try {
		const xml = buildRss(
			posts.filter((post) => post.visibility === 'PUBLIC'),
			{
				title: `${name} | ${SITE_NAME}`,
				path,
				description: `${name}의 ${SITE_NAME} 블로그입니다.`,
				feedPath: `${path}/rss.xml`,
			},
		);
		return new Response(xml, { headers: RSS_HEADERS });
	} catch (error) {
		return unavailableFeed(normalizeApiError(error));
	}
};
