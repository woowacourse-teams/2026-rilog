import { buildPostDetailPath } from '@/shared/routes/app-routes';
import { toAbsoluteSiteUrl } from '@/shared/seo/site-url';
import { parseApiUtcDate } from '@/shared/utils/parse-api-utc-date';

import { getVisiblePostCategoryLabel } from '../model/post';

import { resolvePostAuthorName } from './resolve-post-author-name';

interface RssItem {
	postId: number;
	title: string | null;
	category?: string | null;
	publishedAt: string;
	author?: { nickname?: string | null; name?: string | null } | null;
	owner: { slug: string };
}

export const toPublicRssItem = (post: RssItem): RssItem => ({
	...post,
	category: getVisiblePostCategoryLabel(post.category),
});

interface RssChannel {
	title: string;
	path: string;
	description: string;
	feedPath: string;
}

export const RSS_HEADERS = {
	'Content-Type': 'application/rss+xml; charset=utf-8',
	'Cache-Control': 'public, max-age=600, stale-while-revalidate=3600',
};

// XML 1.0에서 허용하는 문자 범위만 남긴다.
const escapeXml = (value: string) =>
	value
		.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&apos;');

export const buildRss = (posts: readonly RssItem[], channel: RssChannel) => {
	const lastBuildDate = posts[0]?.publishedAt
		? (parseApiUtcDate(posts[0].publishedAt)?.toUTCString() ?? new Date().toUTCString())
		: new Date().toUTCString();
	const channelUrl = toAbsoluteSiteUrl(channel.path);

	const items = posts
		.map((post) => {
			const link = toAbsoluteSiteUrl(buildPostDetailPath(post.owner.slug, String(post.postId)));
			const pubDate = parseApiUtcDate(post.publishedAt)?.toUTCString() ?? '';
			const title = escapeXml(post.title ?? '');
			const { nickname, hasName } = resolvePostAuthorName({
				nickname: post.author?.nickname?.trim(),
				name: post.author?.name?.trim(),
			});
			const author = hasName ? escapeXml(nickname) : '';
			const category = post.category ? `<category>${escapeXml(post.category)}</category>` : '';
			const attribution = hasName ? `${nickname}의 글` : '글';
			const description = escapeXml(post.category ? `${attribution} · ${post.category}` : attribution);

			return `  <item>
    <title>${title}</title>
    <link>${link}</link>
    <guid isPermaLink="true">${link}</guid>
    <pubDate>${pubDate}</pubDate>
    <dc:creator>${author}</dc:creator>
    ${category}
    <description>${description}</description>
  </item>`;
		})
		.join('\n');

	return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel>
  <title>${escapeXml(channel.title)}</title>
  <link>${channelUrl}</link>
  <description>${escapeXml(channel.description)}</description>
  <language>ko-KR</language>
  <lastBuildDate>${lastBuildDate}</lastBuildDate>
  <atom:link href="${toAbsoluteSiteUrl(channel.feedPath)}" rel="self" type="application/rss+xml" />
${items}
</channel>
</rss>`;
};
