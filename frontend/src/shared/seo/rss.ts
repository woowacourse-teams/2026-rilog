import { parseApiUtcDate } from '@/shared/utils/parse-api-utc-date';

import { toAbsoluteSiteUrl } from './site-url';

interface RssItem {
	postId: number;
	title: string;
	category?: string | null;
	publishedAt: string;
	author: { nickname: string };
	owner: { slug: string };
}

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

const escapeXml = (value: string) =>
	value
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
			const link = toAbsoluteSiteUrl(`/@${encodeURIComponent(post.owner.slug)}/posts/${post.postId}`);
			const pubDate = parseApiUtcDate(post.publishedAt)?.toUTCString() ?? '';
			const title = escapeXml(post.title);
			const author = escapeXml(post.author.nickname);
			const category = post.category ? `<category>${escapeXml(post.category)}</category>` : '';
			const description = escapeXml(`${post.author.nickname}의 글 · ${post.category ?? ''}`.trim());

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
